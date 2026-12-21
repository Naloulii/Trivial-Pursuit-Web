import {
  DEFAULT_CATEGORIES,
  DEFAULT_PLAYER_COLORS,
  THEME_PRESETS,
  getContrastTextColor
} from "../shared/board.js";
import { createBoardScene } from "./scene3d.js";
import { createCardController } from "./card.js";
import { createNetClient } from "./net.js";
import { createAudioEngine } from "./audio.js";

const SESSION_KEY = "tp3d_session";
const DARK_MODE_KEY = "tp3d_dark_mode";
const SVG_NS = "http://www.w3.org/2000/svg";

let isDarkMode = false;
try {
  isDarkMode = localStorage.getItem(DARK_MODE_KEY) === "1";
} catch {
  // Ignore storage issues
}

// ============================================================
// Audio Engine (SFX + Adaptive Music)
// ============================================================

const audio = createAudioEngine();

function syncAudioUI() {
  const p = audio.getPrefs();
  const anyOn = p.music || p.sfx;
  const icon = anyOn ? "🔊" : "🔇";
  const bLobby = document.getElementById("btn-lobby-audio");
  const bHud = document.getElementById("btn-hud-audio");
  if (bLobby) bLobby.textContent = icon;
  if (bHud) bHud.textContent = icon;

  const mToggle = document.getElementById("audio-music-toggle");
  const sToggle = document.getElementById("audio-sfx-toggle");
  const mVol = document.getElementById("audio-music-vol");
  const sVol = document.getElementById("audio-sfx-vol");
  const muteAllBtn = document.getElementById("btn-audio-mute-all");

  if (mToggle) mToggle.checked = p.music;
  if (sToggle) sToggle.checked = p.sfx;
  if (mVol) mVol.value = String(Math.round(p.musicVol * 100));
  if (sVol) sVol.value = String(Math.round(p.sfxVol * 100));
  if (muteAllBtn) muteAllBtn.textContent = anyOn ? "Tout couper" : "Tout activer";
}

function openAudioModal() {
  audio.unlock();
  syncAudioUI();
  document.getElementById("audio-modal").classList.add("open");
}

function closeAudioModal() {
  document.getElementById("audio-modal").classList.remove("open");
}

// Unlock Web Audio on first user interaction (autoplay policy)
document.addEventListener("pointerdown", () => audio.unlock(), { once: true });
document.addEventListener("keydown", () => audio.unlock(), { once: true });

// Subtle glossy click SFX on buttons
document.addEventListener("click", (e) => {
  if (e.target && e.target.closest && e.target.closest("button")) {
    audio.unlock();
    audio.playClick();
  }
});

// ============================================================
// State & Network Setup (PeerJS WebRTC P2P + Local)
// ============================================================

const socket = createNetClient();
let roomState = null;
let myPlayerId = null;
let myToken = null;
let lastRollDisplay = 1;
let toastTimer = null;

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

function saveSession(code, playerId, token, isGuest = false, playerName = "") {
  try {
    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ code, playerId, token, isGuest, playerName, savedAt: Date.now() })
    );
  } catch {
    // Ignore storage issues
  }
}

function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function clearSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore
  }
}

function hideRejoinBanner() {
  const banner = document.getElementById("rejoin-banner");
  if (banner) banner.classList.add("hidden");
}

function showRejoinBanner(info, saved) {
  const banner = document.getElementById("rejoin-banner");
  const titleEl = document.getElementById("rejoin-title");
  const descEl = document.getElementById("rejoin-desc");
  if (!banner || !titleEl || !descEl) return;

  const code = info.code || saved.code;
  const name = info.playerName || saved.playerName || "Joueur";
  const count = info.playerCount;
  const isLobby = info.phase === "LOBBY";

  titleEl.textContent = isLobby ? "Salon en attente détecté" : "Partie en cours détectée";
  if (info.unknown) {
    descEl.textContent = `Vous étiez dans la partie (${code}) en tant que ${name}. Voulez-vous y revenir ?`;
  } else if (isLobby) {
    descEl.textContent = `Vous étiez en attente dans le salon (${code}) en tant que ${name}${count ? ` (${count} joueurs)` : ""}. Voulez-vous y revenir ?`;
  } else {
    descEl.textContent = `Vous étiez dans la partie (${code}) en tant que ${name}${count ? ` (${count} joueurs)` : ""}. Voulez-vous y revenir ?`;
  }
  banner.classList.remove("hidden");
}

async function checkPendingRejoin() {
  const saved = loadSession();
  if (!saved || !saved.code || !saved.token || roomState) return;
  if (saved.savedAt && Date.now() - saved.savedAt > 2 * 60 * 60 * 1000) {
    clearSession();
    return;
  }

  const res = await socket.checkSession(saved.code, saved.token);
  if (roomState) return;

  if (res && res.valid === true) {
    showRejoinBanner(res, saved);
  } else if (res && res.valid === false) {
    clearSession();
    hideRejoinBanner();
  } else if (!saved.savedAt || Date.now() - saved.savedAt < 20 * 60 * 1000) {
    // Graceful fallback while Render server wakes up
    showRejoinBanner({ code: saved.code, playerName: saved.playerName || "Joueur", unknown: true }, saved);
  }
}

function isHost() {
  return Boolean(roomState && myPlayerId && roomState.hostId === myPlayerId);
}

function activePlayer() {
  if (!roomState || !roomState.players.length) return null;
  return roomState.players[roomState.currentPlayerIndex] || null;
}

function canControlTurn() {
  const act = activePlayer();
  if (!roomState || !act || act.isBot) return false;
  if (roomState.mode === "local") return isHost();
  return act.id === myPlayerId;
}

function canControlOrderRoll() {
  if (!roomState || roomState.phase !== "ORDER_ROLL" || !roomState.orderState || roomState.orderState.summary) {
    return false;
  }
  const pid = roomState.orderState.currentPlayerId;
  const p = roomState.players.find((x) => x.id === pid);
  if (!p || p.isBot) return false;
  if (roomState.mode === "local") return isHost();
  return p.id === myPlayerId;
}

function canControlDuelSetup() {
  if (!roomState || roomState.phase !== "DUEL_SETUP" || !roomState.duel) return false;
  const c = roomState.players.find((x) => x.id === roomState.duel.challengerId);
  if (!c || c.isBot) return false;
  if (roomState.mode === "local") return isHost();
  return c.id === myPlayerId;
}

let selectedDuelOpponentId = null;
let selectedDuelCategoryIndex = null;
let duelTimerInterval = null;
let duelLocalSubmitted = false;
let lastDuelCardId = null;

const DUEL_RING_CIRCUMFERENCE = 2 * Math.PI * 16;
let selectedLobbyAudience = "adult"; // Adulte par défaut
let lastDuelSplashKey = null;
let duelSplashTimer = null;
const prevPlayerWedgesMap = new Map();

function audienceLabel(aud) {
  return aud === "kid" ? "Enfant" : "Adulte";
}

function makeAudienceBadgeEl(aud) {
  const span = document.createElement("span");
  const isKid = aud === "kid";
  span.className = `aud-badge ${isKid ? "kid" : "adult"}`;
  span.textContent = isKid ? "Enfant" : "Adulte";
  return span;
}

function audBadgeHtml(aud) {
  const isKid = aud === "kid";
  return `<span class="aud-badge ${isKid ? "kid" : "adult"}">${isKid ? "Enfant" : "Adulte"}</span>`;
}

function showDuelSplash(challenger, opponent, cat) {
  audio.playDuelStart();
  const el = document.getElementById("duel-splash");
  document.getElementById("splash-name-c").textContent = challenger?.name || "A";
  document.getElementById("splash-name-o").textContent = opponent?.name || "B";
  document.getElementById("splash-cat").textContent = cat?.name || "Duel";
  el.classList.remove("hidden");
  el.style.animation = "none";
  void el.offsetWidth;
  el.style.animation = "";
  clearTimeout(duelSplashTimer);
  duelSplashTimer = setTimeout(() => el.classList.add("hidden"), 1600);
}

function stopDuelTimer() {
  if (duelTimerInterval) {
    clearInterval(duelTimerInterval);
    duelTimerInterval = null;
  }
}

function startDuelTimer(deadline, durationSeconds) {
  stopDuelTimer();
  const wrap = document.getElementById("duel-ring-timer");
  const fg = document.getElementById("duel-rt-fg");
  const txt = document.getElementById("duel-rt-text");
  fg.style.strokeDasharray = `${DUEL_RING_CIRCUMFERENCE}`;
  if (!deadline || !durationSeconds) {
    wrap.classList.add("hidden");
    return;
  }
  wrap.classList.remove("hidden");
  const totalMs = durationSeconds * 1000;
  let lastSec = null;
  const tick = () => {
    const rem = Math.max(0, deadline - Date.now());
    const frac = Math.max(0, Math.min(1, rem / totalMs));
    fg.style.strokeDashoffset = `${DUEL_RING_CIRCUMFERENCE * (1 - frac)}`;
    const secs = Math.ceil(rem / 1000);
    txt.textContent = String(secs);
    wrap.classList.toggle("urgent", secs <= 5 && secs > 0);
    if (secs <= 5 && secs > 0 && secs !== lastSec) {
      lastSec = secs;
      audio.playTimerTick();
    }
    if (rem <= 0) stopDuelTimer();
  };
  tick();
  duelTimerInterval = setInterval(tick, 100);
}

function wedgeCount(player) {
  return player ? player.wedges.filter(Boolean).length : 0;
}

// ============================================================
// Mini SVG Camembert Helper
// ============================================================

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function piePath(cx, cy, r, aStartDeg, aEndDeg) {
  const r1 = (aStartDeg * Math.PI) / 180;
  const r2 = (aEndDeg * Math.PI) / 180;
  const x1 = cx + r * Math.cos(r1);
  const y1 = cy + r * Math.sin(r1);
  const x2 = cx + r * Math.cos(r2);
  const y2 = cy + r * Math.sin(r2);
  return `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
}

function createCamembertSVG(wedges, tokenColor, categories, sizeClass = "hud-cam-svg") {
  const svg = svgEl("svg", { viewBox: "0 0 60 60", class: sizeClass });
  svg.appendChild(svgEl("circle", {
    cx: 30,
    cy: 30,
    r: 28,
    fill: "#0f172a",
    stroke: tokenColor,
    "stroke-width": 4
  }));
  const cats = categories || DEFAULT_CATEGORIES;
  for (let i = 0; i < 6; i++) {
    const aStart = i * 60 - 90;
    svg.appendChild(svgEl("path", {
      d: piePath(30, 30, 23, aStart, aStart + 60),
      fill: wedges[i] ? cats[i].color : "#1e293b",
      stroke: "#0f172a",
      "stroke-width": 1.6
    }));
  }
  svg.appendChild(svgEl("circle", {
    cx: 30,
    cy: 30,
    r: 5,
    fill: tokenColor,
    stroke: "#0f172a",
    "stroke-width": 1.3
  }));
  return svg;
}

// ============================================================
// 3D Scene & Question Card Controllers
// ============================================================

const scene3d = createBoardScene(document.getElementById("scene-container"), {
  onTileClick(nodeId) {
    if (!roomState || roomState.phase !== "MOVE" || !canControlTurn()) return;
    socket.emit("move_pawn", { nodeId });
  }
});

function applyDarkMode(dark) {
  isDarkMode = Boolean(dark);
  document.documentElement.dataset.theme = isDarkMode ? "dark" : "light";
  try {
    localStorage.setItem(DARK_MODE_KEY, isDarkMode ? "1" : "0");
  } catch {
    // Ignore storage issues
  }
  const icon = isDarkMode ? "☀️" : "🌙";
  const label = isDarkMode ? "Mode clair" : "Mode sombre";
  for (const id of ["btn-lobby-theme", "btn-hud-theme"]) {
    const btn = document.getElementById(id);
    if (btn) {
      btn.textContent = icon;
      btn.title = label;
      btn.setAttribute("aria-label", label);
    }
  }
  scene3d.setDarkMode(isDarkMode);
}
applyDarkMode(isDarkMode);

const cardCtrl = createCardController({
  onSubmitAnswer(choiceIndex) {
    socket.emit("submit_answer", { choiceIndex });
  },
  onOralReveal() {
    socket.emit("reveal_oral");
  },
  onOralResolve(correct) {
    socket.emit("resolve_oral", { correct });
  },
  onCardFlip() {
    audio.playCardFlip();
  },
  onUrgentTick() {
    audio.playTimerTick();
  }
});

// Brand logos
document.getElementById("lobby-brand-icon").appendChild(
  createCamembertSVG([true, true, true, true, true, true], "#f8fafc", DEFAULT_CATEGORIES, "")
);
document.getElementById("card-back-logo").appendChild(
  createCamembertSVG([true, true, true, true, true, true], "#facc15", DEFAULT_CATEGORIES, "")
);

// ============================================================
// Lobby Logic
// ============================================================

const lobbyOverlay = document.getElementById("lobby-overlay");
const lobbyEntry = document.getElementById("lobby-entry");
const invitePanel = document.getElementById("invite-panel");
const inviteError = document.getElementById("invite-error");
const lobbyRoom = document.getElementById("lobby-room");
const lobbyError = document.getElementById("lobby-error");
const gameHud = document.getElementById("game-hud");
let activeInviteCode = null;

function showLobbyError(msg) {
  lobbyError.textContent = msg;
  lobbyError.classList.remove("hidden");
  if (inviteError) {
    inviteError.textContent = msg;
    inviteError.classList.remove("hidden");
  }
}

function clearLobbyError() {
  lobbyError.classList.add("hidden");
  lobbyError.textContent = "";
  if (inviteError) {
    inviteError.classList.add("hidden");
    inviteError.textContent = "";
  }
}

// Mode tabs
document.querySelectorAll(".mode-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".mode-tab").forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    const target = tab.dataset.tab;
    document.getElementById("tab-online-panel").classList.toggle("hidden", target !== "online");
    document.getElementById("tab-local-panel").classList.toggle("hidden", target !== "local");
    clearLobbyError();
  });
});

// Direct Invite Mode when opening a shared ?room=XXXXXX link
const urlParams = new URLSearchParams(window.location.search);
const urlRoom = urlParams.get("room");
if (urlRoom) {
  const cleanUrlRoom = urlRoom.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
  const codeInput = document.getElementById("input-room-code");
  codeInput.value = cleanUrlRoom;
  if (cleanUrlRoom.length >= 4) {
    activeInviteCode = cleanUrlRoom;
    document.getElementById("invite-room-code").textContent = cleanUrlRoom;
    const savedName = (() => {
      try { return localStorage.getItem("tp3d_player_name") || ""; } catch { return ""; }
    })();
    const invInput = document.getElementById("input-invite-name");
    invInput.value = savedName;
    lobbyEntry.classList.add("hidden");
    invitePanel.classList.remove("hidden");
    setTimeout(() => invInput.focus(), 80);

    const submitInviteJoin = () => {
      const name = invInput.value.trim();
      if (name) {
        document.getElementById("input-player-name").value = name;
        try { localStorage.setItem("tp3d_player_name", name); } catch {}
      }
      joinRoom(activeInviteCode);
    };
    document.getElementById("btn-invite-join").addEventListener("click", submitInviteJoin);
    invInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); submitInviteJoin(); }
    });
    document.getElementById("btn-invite-full-menu").addEventListener("click", () => {
      activeInviteCode = null;
      invitePanel.classList.add("hidden");
      lobbyEntry.classList.remove("hidden");
      clearLobbyError();
      const u = new URL(window.location.href);
      u.searchParams.delete("room");
      history.replaceState(null, "", u.pathname + u.search);
    });
  }
}

// Quick color swatches in lobby
const swatchRow = document.getElementById("lobby-color-swatches");
const colorPickerEl = document.getElementById("input-player-color");
function renderLobbySwatches() {
  swatchRow.innerHTML = "";
  const paletteSwatches = ["#FF7A59", "#87B7E8", "#3B5534", "#F3C6A5", "#ec4899", "#eab308"];
  paletteSwatches.forEach((hex) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `swatch-btn ${colorPickerEl.value.toLowerCase() === hex.toLowerCase() ? "active" : ""}`;
    b.style.background = hex;
    b.title = hex;
    b.addEventListener("click", () => {
      colorPickerEl.value = hex;
      renderLobbySwatches();
    });
    swatchRow.appendChild(b);
  });
}
colorPickerEl.addEventListener("input", renderLobbySwatches);
renderLobbySwatches();

// Adulte / Enfant switch (Adulte by default)
document.querySelectorAll("#lobby-audience-switch .aud-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    selectedLobbyAudience = btn.dataset.aud === "kid" ? "kid" : "adult";
    document.querySelectorAll("#lobby-audience-switch .aud-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.aud === selectedLobbyAudience);
    });
  });
});

// Table ambiance preview cards (lobby + HUD)
function applyTableTheme(themeKey) {
  scene3d.setTableTheme(themeKey);
  document.querySelectorAll("#lobby-ambiance-btns .amb-preview-card").forEach((b) => {
    const isAct = b.dataset.theme === themeKey;
    b.classList.toggle("active", isAct);
    b.setAttribute("aria-pressed", String(isAct));
  });
  const sel = document.getElementById("hud-theme-select");
  if (sel) sel.value = themeKey;
}
document.querySelectorAll("#lobby-ambiance-btns .amb-preview-card").forEach((btn) => {
  btn.addEventListener("click", () => applyTableTheme(btn.dataset.theme));
});
document.getElementById("hud-theme-select").addEventListener("change", (e) => {
  applyTableTheme(e.target.value);
});

// Auto camera toggle
let autoCamOn = true;
document.getElementById("btn-auto-cam").addEventListener("click", (e) => {
  autoCamOn = !autoCamOn;
  scene3d.setAutoCamera(autoCamOn);
  e.currentTarget.classList.toggle("active-toggle", autoCamOn);
  e.currentTarget.textContent = autoCamOn ? "Cam auto" : "Cam libre";
});

function createRoom(mode) {
  clearLobbyError();
  const btn = document.getElementById(mode === "online" ? "btn-create-online" : "btn-create-local");
  const prevLabel = btn.textContent;
  btn.disabled = true;
  if (mode === "online") btn.textContent = "Connexion…";

  const playerName = document.getElementById("input-player-name").value.trim() || "Joueur 1";
  const playerColor = document.getElementById("input-player-color").value;
  socket.emit("create_room", { playerName, playerColor, audience: selectedLobbyAudience, mode }, (res) => {
    btn.disabled = false;
    btn.textContent = prevLabel;
    if (!res || !res.ok) {
      showLobbyError(res?.error || "Impossible de créer le salon.");
      return;
    }
    myPlayerId = res.playerId;
    myToken = res.token;
    hideRejoinBanner();
    if (mode === "online") {
      saveSession(res.code, res.playerId, res.token, false, playerName);
      history.replaceState(null, "", `?room=${res.code}`);
    }
    roomState = res.state;
    renderAll();
  });
}

function joinRoom(code, token = null) {
  clearLobbyError();
  const cleanCode = (code || "").trim().toUpperCase();
  if (!cleanCode) {
    showLobbyError("Entrez un code de salon valide.");
    return;
  }
  const btn = activeInviteCode ? document.getElementById("btn-invite-join") : document.getElementById("btn-join-online");
  const prevLabel = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Connexion…";

  const playerName = document.getElementById("input-player-name").value.trim() || "Joueur";
  const playerColor = document.getElementById("input-player-color").value;
  socket.emit("join_room", { code: cleanCode, playerName, playerColor, audience: selectedLobbyAudience, token }, (res) => {
    btn.disabled = false;
    btn.textContent = prevLabel;
    if (!res || !res.ok) {
      if (token) clearSession();
      showLobbyError(res?.error || "Impossible de rejoindre ce salon.");
      return;
    }
    myPlayerId = res.playerId;
    myToken = res.token;
    hideRejoinBanner();
    const joinedPlayer = res.state?.players?.find((p) => p.id === res.playerId);
    const joinedName = joinedPlayer?.name || playerName;
    const isGuestPlayer = res.state?.hostId !== res.playerId;
    saveSession(res.code, res.playerId, res.token, isGuestPlayer, joinedName);
    history.replaceState(null, "", `?room=${res.code}`);
    roomState = res.state;
    renderAll();
  });
}

document.getElementById("btn-create-online").addEventListener("click", () => createRoom("online"));
document.getElementById("btn-create-local").addEventListener("click", () => createRoom("local"));
document.getElementById("btn-join-online").addEventListener("click", () => {
  joinRoom(document.getElementById("input-room-code").value);
});
document.getElementById("input-room-code").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    joinRoom(document.getElementById("input-room-code").value);
  }
});

// Copy invite link
function copyInviteLink() {
  if (!roomState) return;
  const link = `${window.location.origin}${window.location.pathname}?room=${roomState.code}`;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(link).then(
      () => showToast(`Lien copié : ${roomState.code}`),
      () => showToast(`Code du salon : ${roomState.code}`)
    );
  } else {
    showToast(`Code du salon : ${roomState.code}`);
  }
}

document.getElementById("btn-copy-link").addEventListener("click", copyInviteLink);

document.getElementById("btn-rejoin-accept").addEventListener("click", () => {
  const saved = loadSession();
  if (!saved || !saved.code || !saved.token) {
    hideRejoinBanner();
    return;
  }
  const btn = document.getElementById("btn-rejoin-accept");
  const prevLabel = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Reconnexion…";

  socket.emit("join_room", { code: saved.code, token: saved.token }, (res) => {
    btn.disabled = false;
    btn.textContent = prevLabel;
    if (res && res.ok) {
      myPlayerId = res.playerId;
      myToken = res.token;
      roomState = res.state;
      const joinedPlayer = res.state?.players?.find((p) => p.id === res.playerId);
      const joinedName = joinedPlayer?.name || saved.playerName || "Joueur";
      const isGuestPlayer = res.state?.hostId !== res.playerId;
      saveSession(res.code, res.playerId, res.token, isGuestPlayer, joinedName);
      history.replaceState(null, "", `?room=${res.code}`);
      hideRejoinBanner();
      renderAll();
      showToast("De retour dans la partie !");
    } else {
      clearSession();
      hideRejoinBanner();
      showToast("La partie n'est plus disponible.");
    }
  });
});

document.getElementById("btn-rejoin-dismiss").addEventListener("click", () => {
  clearSession();
  hideRejoinBanner();
});

function leaveRoom() {
  socket.emit("leave_room");
  clearSession();
  hideRejoinBanner();
  roomState = null;
  myPlayerId = null;
  myToken = null;
  cardCtrl.hide();
  document.getElementById("victory-modal").classList.remove("open");
  document.getElementById("category-modal").classList.remove("open");
  history.replaceState(null, "", window.location.pathname);
  renderAll();
}

document.getElementById("btn-leave-lobby").addEventListener("click", leaveRoom);
document.getElementById("btn-hud-leave").addEventListener("click", () => {
  if (confirm("Quitter la partie en cours ?")) leaveRoom();
});

document.getElementById("btn-add-bot").addEventListener("click", () => {
  if (!roomState) return;
  if (roomState.mode === "local") {
    // Button adds another human in local, separate button adds AI bot
    socket.emit("add_bot");
  } else {
    socket.emit("add_bot");
  }
});

document.getElementById("btn-start-game").addEventListener("click", () => {
  socket.emit("start_game");
});

document.getElementById("select-answer-mode").addEventListener("change", (e) => {
  socket.emit("update_settings", { answerMode: e.target.value });
});

document.getElementById("select-timer").addEventListener("change", (e) => {
  socket.emit("update_settings", { timerSeconds: Number(e.target.value) });
});

// ============================================================
// HUD & In-Game Controls
// ============================================================

document.getElementById("btn-roll-dice").addEventListener("click", () => {
  if (!roomState) return;
  if (roomState.phase === "ORDER_ROLL" && canControlOrderRoll()) {
    socket.emit("roll_dice");
    return;
  }
  if (roomState.phase === "ROLL" && canControlTurn()) {
    socket.emit("roll_dice");
  }
});

document.getElementById("btn-launch-duel").addEventListener("click", () => {
  if (!roomState || roomState.phase !== "DUEL_SETUP" || !canControlDuelSetup()) return;
  if (!selectedDuelOpponentId || selectedDuelCategoryIndex === null) return;
  socket.emit("start_duel", {
    opponentId: selectedDuelOpponentId,
    categoryIndex: selectedDuelCategoryIndex
  });
});

document.getElementById("btn-duel-reveal").addEventListener("click", () => {
  socket.emit("reveal_duel_oral");
});
document.getElementById("btn-duel-oral-right").addEventListener("click", () => {
  socket.emit("resolve_duel_oral", { correct: true });
});
document.getElementById("btn-duel-oral-wrong").addEventListener("click", () => {
  socket.emit("resolve_duel_oral", { correct: false });
});

document.getElementById("btn-skip-turn").addEventListener("click", () => {
  socket.emit("skip_turn");
});

document.getElementById("btn-hud-restart").addEventListener("click", () => {
  if (confirm("Recommencer une nouvelle partie avec les mêmes joueurs ?")) {
    socket.emit("restart_game");
  }
});

document.getElementById("btn-toggle-sidebar").addEventListener("click", () => {
  document.getElementById("hud-sidebar").classList.toggle("collapsed");
});

document.querySelectorAll("[data-cam]").forEach((btn) => {
  btn.addEventListener("click", () => {
    scene3d.setCameraPreset(btn.dataset.cam);
  });
});

// Sidebar tabs (Players / Chat)
document.querySelectorAll(".sidebar-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".sidebar-tab").forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    const side = tab.dataset.side;
    document.getElementById("side-players-panel").classList.toggle("hidden", side !== "players");
    document.getElementById("side-chat-panel").classList.toggle("hidden", side !== "chat");
  });
});

// Chat send
document.getElementById("chat-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = document.getElementById("chat-input");
  const text = input.value.trim();
  if (!text) return;
  socket.emit("send_chat", { text });
  input.value = "";
});

// Victory buttons
document.getElementById("btn-victory-lobby").addEventListener("click", () => {
  document.getElementById("victory-modal").classList.remove("open");
  socket.emit("return_to_lobby");
});
document.getElementById("btn-victory-restart").addEventListener("click", () => {
  document.getElementById("victory-modal").classList.remove("open");
  socket.emit("restart_game");
});

// Colors modal
function renderColorsModal() {
  const cats = roomState ? roomState.categories : DEFAULT_CATEGORIES;
  const presetRow = document.getElementById("preset-buttons");
  presetRow.innerHTML = "";
  Object.values(THEME_PRESETS).forEach((preset) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "preset-btn";
    const dots = document.createElement("span");
    dots.className = "preset-dots";
    preset.categories.forEach((c) => {
      const i = document.createElement("i");
      i.style.background = c.color;
      dots.appendChild(i);
    });
    const label = document.createElement("span");
    label.textContent = preset.label;
    btn.appendChild(dots);
    btn.appendChild(label);
    btn.disabled = roomState && !isHost();
    btn.addEventListener("click", () => {
      if (!roomState || !isHost()) return;
      socket.emit("update_settings", { categories: preset.categories });
      showToast(`Thème « ${preset.label} » appliqué !`);
    });
    presetRow.appendChild(btn);
  });

  const list = document.getElementById("cat-editor-list");
  list.innerHTML = "";
  cats.forEach((cat, idx) => {
    const row = document.createElement("div");
    row.className = "cat-editor-row";

    const colorInput = document.createElement("input");
    colorInput.type = "color";
    colorInput.value = cat.color;
    colorInput.disabled = roomState && !isHost();

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.value = cat.name;
    nameInput.maxLength = 26;
    nameInput.disabled = roomState && !isHost();

    const preview = document.createElement("div");
    preview.className = "cat-preview-pill";
    preview.style.background = cat.color;
    preview.style.color = getContrastTextColor(cat.color);
    preview.textContent = `#${idx + 1}`;

    const emitUpdate = () => {
      if (!roomState || !isHost()) return;
      const updated = roomState.categories.map((c, i) =>
        i === idx ? { name: nameInput.value.trim() || c.name, color: colorInput.value } : c
      );
      preview.style.background = colorInput.value;
      preview.style.color = getContrastTextColor(colorInput.value);
      socket.emit("update_settings", { categories: updated });
    };

    colorInput.addEventListener("input", emitUpdate);
    nameInput.addEventListener("change", emitUpdate);

    row.appendChild(colorInput);
    row.appendChild(nameInput);
    row.appendChild(preview);
    list.appendChild(row);
  });
}

function openColorsModal() {
  renderColorsModal();
  document.getElementById("colors-modal").classList.add("open");
}

function closeColorsModal() {
  document.getElementById("colors-modal").classList.remove("open");
}

document.getElementById("btn-open-colors").addEventListener("click", openColorsModal);
document.getElementById("btn-lobby-colors").addEventListener("click", openColorsModal);
document.getElementById("btn-close-colors").addEventListener("click", closeColorsModal);
document.getElementById("btn-done-colors").addEventListener("click", closeColorsModal);

// Dark mode toggle listeners
document.getElementById("btn-lobby-theme").addEventListener("click", () => applyDarkMode(!isDarkMode));
document.getElementById("btn-hud-theme").addEventListener("click", () => applyDarkMode(!isDarkMode));

// Audio modal listeners
document.getElementById("btn-lobby-audio").addEventListener("click", openAudioModal);
document.getElementById("btn-hud-audio").addEventListener("click", openAudioModal);
document.getElementById("btn-close-audio").addEventListener("click", closeAudioModal);
document.getElementById("btn-done-audio").addEventListener("click", closeAudioModal);
document.getElementById("audio-modal").addEventListener("click", (e) => {
  if (e.target.id === "audio-modal") closeAudioModal();
});
document.getElementById("audio-music-toggle").addEventListener("change", (e) => {
  audio.setPref("music", e.target.checked);
  syncAudioUI();
});
document.getElementById("audio-sfx-toggle").addEventListener("change", (e) => {
  audio.setPref("sfx", e.target.checked);
  syncAudioUI();
});
document.getElementById("audio-music-vol").addEventListener("input", (e) => {
  audio.setPref("musicVol", Number(e.target.value) / 100);
});
document.getElementById("audio-sfx-vol").addEventListener("input", (e) => {
  audio.setPref("sfxVol", Number(e.target.value) / 100);
});
document.getElementById("btn-audio-mute-all").addEventListener("click", () => {
  audio.toggleAllMute();
  syncAudioUI();
});
syncAudioUI();

// Keyboard shortcut: Space to roll die
document.addEventListener("keydown", (e) => {
  const tag = (e.target?.tagName || "").toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return;
  if (e.key === "Escape") {
    closeColorsModal();
    return;
  }
  if (e.code === "Space" && roomState) {
    if (roomState.phase === "ORDER_ROLL" && canControlOrderRoll()) {
      e.preventDefault();
      socket.emit("roll_dice");
    } else if (roomState.phase === "ROLL" && canControlTurn()) {
      e.preventDefault();
      socket.emit("roll_dice");
    }
  }
});

// ============================================================
// Render Functions
// ============================================================

function renderLobbyRoom() {
  const host = isHost();
  const isLocal = roomState.mode === "local";

  document.getElementById("room-mode-label").textContent = isLocal ? "PARTIE LOCALE" : "SALON EN LIGNE";
  document.getElementById("lobby-room-code").textContent = roomState.code;
  document.getElementById("btn-copy-link").classList.toggle("hidden", isLocal);
  document.getElementById("lobby-player-count").textContent = String(roomState.players.length);

  // Add buttons
  const addWrap = document.getElementById("lobby-add-actions");
  addWrap.innerHTML = "";
  if (host) {
    if (isLocal) {
      const addHuman = document.createElement("button");
      addHuman.type = "button";
      addHuman.className = "btn btn-sm btn-primary";
      addHuman.textContent = "+ Joueur";
      addHuman.addEventListener("click", () => socket.emit("add_bot"));
      addWrap.appendChild(addHuman);

      const addBot = document.createElement("button");
      addBot.type = "button";
      addBot.className = "btn btn-sm";
      addBot.textContent = "+ Bot IA";
      addBot.addEventListener("click", () => socket.emit("add_local_bot"));
      addWrap.appendChild(addBot);
    } else {
      const addBot = document.createElement("button");
      addBot.type = "button";
      addBot.className = "btn btn-sm";
      addBot.textContent = "+ Bot IA";
      addBot.addEventListener("click", () => socket.emit("add_bot"));
      addWrap.appendChild(addBot);
    }
  }

  // Players list
  const list = document.getElementById("lobby-players-list");
  list.innerHTML = "";
  roomState.players.forEach((p) => {
    const row = document.createElement("div");
    row.className = "lobby-player-row";
    const canEdit = p.id === myPlayerId || (isLocal && host) || (p.isBot && host);

    const colorInput = document.createElement("input");
    colorInput.type = "color";
    colorInput.className = "lobby-player-color";
    colorInput.value = p.color;
    colorInput.disabled = !canEdit;
    colorInput.addEventListener("change", () => {
      socket.emit("update_player", { playerId: p.id, color: colorInput.value });
    });

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "lobby-player-name";
    nameInput.value = p.name;
    nameInput.maxLength = 20;
    nameInput.disabled = !canEdit;
    nameInput.addEventListener("change", () => {
      socket.emit("update_player", { playerId: p.id, name: nameInput.value });
    });

    row.appendChild(colorInput);
    row.appendChild(nameInput);

    // Adulte / Enfant badge (clickable toggle for self / local / bot)
    const audBtn = document.createElement("button");
    const pAud = p.audience === "kid" ? "kid" : "adult";
    audBtn.type = "button";
    audBtn.className = `aud-toggle-chip ${pAud}`;
    audBtn.textContent = audienceLabel(pAud);
    audBtn.disabled = !canEdit;
    audBtn.title = canEdit ? "Cliquer pour basculer Adulte / Enfant" : audienceLabel(pAud);
    audBtn.addEventListener("click", () => {
      socket.emit("update_player", {
        playerId: p.id,
        audience: pAud === "kid" ? "adult" : "kid"
      });
    });
    row.appendChild(audBtn);

    if (p.id === roomState.hostId) {
      const tag = document.createElement("span");
      tag.className = "badge-tag";
      tag.textContent = "HÔTE";
      row.appendChild(tag);
    } else if (p.isBot) {
      const tag = document.createElement("span");
      tag.className = "badge-tag bot";
      tag.textContent = "IA";
      row.appendChild(tag);
    }

    if (host && p.id !== roomState.hostId) {
      const del = document.createElement("button");
      del.type = "button";
      del.className = "icon-btn danger";
      del.textContent = "✕";
      del.addEventListener("click", () => socket.emit("remove_player", { playerId: p.id }));
      row.appendChild(del);
    }

    list.appendChild(row);
  });

  // Settings
  const modeSel = document.getElementById("select-answer-mode");
  const timerSel = document.getElementById("select-timer");
  modeSel.value = roomState.answerMode;
  modeSel.disabled = !host;
  timerSel.value = String(roomState.timerSeconds);
  timerSel.disabled = !host;
  document.getElementById("timer-setting-row").classList.toggle("hidden", roomState.answerMode !== "qcm");

  document.getElementById("btn-start-game").classList.toggle("hidden", !host);
  document.getElementById("lobby-wait-note").classList.toggle("hidden", host);
}

function renderHUD() {
  const act = activePlayer();
  const mine = canControlTurn();
  const host = isHost();

  document.getElementById("btn-hud-restart").classList.toggle("hidden", !host);

  const turnDot = document.getElementById("hud-turn-dot");
  const turnText = document.getElementById("hud-turn-text");
  if (act) {
    turnDot.style.background = act.color;
    if (roomState.phase === "ORDER_ROLL") {
      const os = roomState.orderState;
      const roller = os ? roomState.players.find((p) => p.id === os.currentPlayerId) : null;
      if (os?.summary) {
        turnText.textContent = `${roomState.players[0].name} commence la partie !`;
      } else if (canControlOrderRoll()) {
        turnText.textContent = `Ordre de jeu : à vous de lancer (${roller?.name || act.name}) !`;
      } else {
        turnText.textContent = `Ordre de jeu : ${roller?.name || act.name} lance le dé…`;
      }
    } else if (roomState.phase === "ROLL") {
      turnText.textContent = mine
        ? `À vous de lancer le dé (${act.name}) !`
        : `Tour de ${act.name} — lancer du dé…`;
    } else if (roomState.phase === "MOVE") {
      turnText.textContent = mine
        ? `${act.name} : avancez de ${roomState.lastRoll} case${roomState.lastRoll > 1 ? "s" : ""}`
        : `${act.name} choisit une case (${roomState.lastRoll})…`;
    } else if (roomState.phase === "DUEL_SETUP") {
      turnText.textContent = `⚔️ Case Duel ! ${act.name} choisit son adversaire…`;
    } else if (roomState.phase === "DUEL_CARD") {
      turnText.textContent = `⚔️ Duel en cours !`;
    } else if (roomState.phase === "CHOOSE_CATEGORY") {
      turnText.textContent = `${act.name} choisit une catégorie au centre`;
    } else if (roomState.phase === "CARD") {
      turnText.textContent = `Question pour ${act.name}`;
    } else if (roomState.phase === "VICTORY") {
      const winner = roomState.players.find((p) => p.id === roomState.winnerId);
      turnText.textContent = `🏆 Victoire de ${winner ? winner.name : act.name} !`;
    }
  }

  // Order Roll Panel
  renderOrderRollPanel();

  // Notice pill
  const noticeEl = document.getElementById("hud-notice");
  if (roomState.notice && roomState.phase !== "CARD" && roomState.phase !== "DUEL_CARD" && roomState.phase !== "ORDER_ROLL") {
    noticeEl.textContent = roomState.notice;
    noticeEl.classList.remove("hidden");
  } else {
    noticeEl.classList.add("hidden");
  }

  // Mini die + Roll button
  document.getElementById("mini-die").textContent = String(roomState.lastRoll || lastRollDisplay || 1);
  const rollBtn = document.getElementById("btn-roll-dice");
  const canRollNow =
    (roomState.phase === "ORDER_ROLL" && canControlOrderRoll()) ||
    (roomState.phase === "ROLL" && mine);
  rollBtn.disabled = !canRollNow;
  if (roomState.phase === "ORDER_ROLL") {
    rollBtn.innerHTML = canRollNow
      ? `Tirer au dé <kbd>Espace</kbd>`
      : roomState.orderState?.summary
        ? `Ordre défini !`
        : `Tirage en cours…`;
  } else {
    rollBtn.innerHTML = canRollNow
      ? `Lancer le dé <kbd>Espace</kbd>`
      : roomState.phase === "MOVE" && mine
        ? `Cliquez une case brillante`
        : roomState.phase === "DUEL_SETUP"
          ? `Préparation du duel…`
          : roomState.phase === "DUEL_CARD"
            ? `⚔️ Duel en cours…`
            : act?.isBot
              ? `${act.name} joue…`
              : `Tour de ${act ? act.name : "…"}`;
  }

  const skipBtn = document.getElementById("btn-skip-turn");
  skipBtn.classList.toggle("hidden", !(host && roomState.phase !== "VICTORY"));

  // Sidebar players
  const pList = document.getElementById("hud-players-list");
  pList.innerHTML = "";
  roomState.players.forEach((p, idx) => {
    const isAct = idx === roomState.currentPlayerIndex;
    const card = document.createElement("div");
    card.className = `hud-player-card ${isAct ? "active" : ""}`;

    const top = document.createElement("div");
    top.className = "hud-player-top";
    top.appendChild(createCamembertSVG(p.wedges, p.color, roomState.categories));

    const info = document.createElement("div");
    info.className = "hud-player-info";
    const nm = document.createElement("div");
    nm.className = "hud-player-name";
    nm.style.display = "flex";
    nm.style.alignItems = "center";
    nm.style.gap = "5px";
    const nmTxt = document.createElement("span");
    nmTxt.style.overflow = "hidden";
    nmTxt.style.textOverflow = "ellipsis";
    nmTxt.textContent = `${p.name}${p.id === myPlayerId && roomState.mode === "online" ? " (vous)" : ""}${p.isBot ? " 🤖" : ""}`;
    nm.appendChild(nmTxt);
    nm.appendChild(makeAudienceBadgeEl(p.audience));

    const meta = document.createElement("div");
    meta.className = "hud-player-meta";
    meta.textContent = `${wedgeCount(p)} / 6 camemberts${!p.connected ? " · hors ligne" : ""}`;
    info.appendChild(nm);
    info.appendChild(meta);
    top.appendChild(info);
    card.appendChild(top);

    const prevW = prevPlayerWedgesMap.get(p.id) || [];
    const wRow = document.createElement("div");
    wRow.className = "hud-wedge-row";
    roomState.categories.forEach((cat, cIdx) => {
      const dot = document.createElement("button");
      dot.type = "button";
      const gainedNow = Boolean(p.wedges[cIdx]) && prevW.length === 6 && !prevW[cIdx];
      dot.className = `hud-wedge-dot ${p.wedges[cIdx] ? "owned" : ""} ${gainedNow ? "pop" : ""}`;
      dot.style.setProperty("--cat-color", cat.color);
      dot.title = host
        ? `${cat.name} (cliquer pour basculer)`
        : cat.name;
      dot.disabled = !host;
      dot.addEventListener("click", () => {
        socket.emit("toggle_wedge", { playerId: p.id, categoryIndex: cIdx });
      });
      wRow.appendChild(dot);
    });
    prevPlayerWedgesMap.set(p.id, [...p.wedges]);
    card.appendChild(wRow);
    pList.appendChild(card);
  });

  // Legend
  const legend = document.getElementById("hud-legend");
  legend.innerHTML = "";
  roomState.categories.forEach((cat) => {
    const item = document.createElement("div");
    item.className = "hud-legend-item";
    const dot = document.createElement("span");
    dot.className = "hud-legend-dot";
    dot.style.background = cat.color;
    const span = document.createElement("span");
    span.textContent = cat.name;
    item.appendChild(dot);
    item.appendChild(span);
    legend.appendChild(item);
  });
  // Special tiles legend
  [
    { label: "Duel (vol)", color: "#7c3aed" },
    { label: "Rejouer", color: "#e2e8f0" }
  ].forEach((sp) => {
    const item = document.createElement("div");
    item.className = "hud-legend-item";
    const dot = document.createElement("span");
    dot.className = "hud-legend-dot";
    dot.style.background = sp.color;
    const span = document.createElement("span");
    span.textContent = sp.label;
    item.appendChild(dot);
    item.appendChild(span);
    legend.appendChild(item);
  });

  // Chat / Event Log
  const chatBox = document.getElementById("chat-messages");
  const atBottom = chatBox.scrollHeight - chatBox.scrollTop - chatBox.clientHeight < 60;
  chatBox.innerHTML = "";
  (roomState.chatLog || []).forEach((entry) => {
    const div = document.createElement("div");
    div.className = `chat-msg ${entry.type === "system" ? "system" : ""}`;
    if (entry.type === "chat" && entry.sender) {
      const s = document.createElement("span");
      s.className = "sender";
      s.textContent = `${entry.sender}:`;
      div.appendChild(s);
      div.appendChild(document.createTextNode(" " + entry.text));
    } else {
      div.textContent = entry.text;
    }
    chatBox.appendChild(div);
  });
  if (atBottom) chatBox.scrollTop = chatBox.scrollHeight;
}

function renderCenterCategoryModal() {
  const modal = document.getElementById("category-modal");
  if (!roomState || roomState.phase !== "CHOOSE_CATEGORY") {
    modal.classList.remove("open");
    return;
  }

  const act = activePlayer();
  const mine = canControlTurn();
  const isFinal = wedgeCount(act) === 6;

  document.getElementById("cat-modal-title").textContent = isFinal
    ? "🏆 Question finale — Choisissez la catégorie"
    : "Centre du plateau — Choisissez une catégorie";
  document.getElementById("cat-modal-sub").textContent = mine
    ? "Cliquez sur la couleur de votre choix."
    : `En attente du choix de ${act ? act.name : "…"}.`;

  const grid = document.getElementById("cat-picker-grid");
  grid.innerHTML = "";
  roomState.categories.forEach((cat, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cat-pick-card";
    btn.style.background = cat.color;
    btn.style.color = getContrastTextColor(cat.color);
    btn.textContent = cat.name;
    btn.disabled = !mine;
    btn.addEventListener("click", () => {
      socket.emit("choose_category", { categoryIndex: idx });
    });
    grid.appendChild(btn);
  });

  modal.classList.add("open");
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderOrderRollPanel() {
  const panel = document.getElementById("order-roll-panel");
  const list = document.getElementById("order-roll-list");
  const badge = document.getElementById("order-round-badge");

  if (!roomState || roomState.phase !== "ORDER_ROLL" || !roomState.orderState) {
    panel.classList.add("hidden");
    return;
  }

  panel.classList.remove("hidden");
  const os = roomState.orderState;
  badge.classList.toggle("hidden", os.round <= 1 || Boolean(os.summary));
  if (os.round > 1) {
    badge.textContent = `Départage #${os.round - 1}`;
  }

  list.innerHTML = "";
  if (os.summary) {
    os.summary.forEach((s) => {
      const row = document.createElement("div");
      row.className = `order-roll-row ${s.rank === 1 ? "active" : ""}`;
      row.innerHTML = `
        <span class="order-roll-rank">${s.rank}.</span>
        <span class="order-roll-dot" style="background:${s.color}"></span>
        <span class="order-roll-name">${escapeHtml(s.name)} ${audBadgeHtml(roomState.players.find((x) => x.id === s.playerId)?.audience)}</span>
        <span class="order-roll-val rolled">${s.tiebreak ? `${s.roll} (+${s.tiebreak})` : s.roll}</span>
      `;
      list.appendChild(row);
    });
    return;
  }

  roomState.players.forEach((p) => {
    const isCurrent = p.id === os.currentPlayerId;
    const isCandidate = os.candidates.includes(p.id);
    const val = os.round === 1 ? os.rolls[p.id] : os.rolls[p.id] ?? os.round1Rolls[p.id];
    const hasRolledThisRound = os.rolls[p.id] !== undefined;

    const row = document.createElement("div");
    row.className = `order-roll-row ${isCurrent ? "active" : ""}`;
    row.innerHTML = `
      <span class="order-roll-rank">${isCurrent ? "▶" : isCandidate ? "•" : ""}</span>
      <span class="order-roll-dot" style="background:${p.color}"></span>
      <span class="order-roll-name">${escapeHtml(p.name)}${p.isBot ? " 🤖" : ""} ${audBadgeHtml(p.audience)}</span>
      <span class="order-roll-val ${hasRolledThisRound ? "rolled" : ""}">${val !== undefined ? val : "—"}</span>
    `;
    list.appendChild(row);
  });
}

let duelIntroPending = false;

function renderDuelSetupModal() {
  const modal = document.getElementById("duel-setup-modal");
  if (!roomState || roomState.phase !== "DUEL_SETUP" || !roomState.duel || duelIntroPending) {
    modal.classList.remove("open");
    if (!roomState || roomState.phase !== "DUEL_SETUP") {
      selectedDuelOpponentId = null;
      selectedDuelCategoryIndex = null;
    }
    return;
  }

  const challenger = roomState.players.find((p) => p.id === roomState.duel.challengerId);
  const canPick = canControlDuelSetup();
  const opponents = roomState.players.filter((p) => p.id !== roomState.duel.challengerId);

  if (!selectedDuelOpponentId || !opponents.some((o) => o.id === selectedDuelOpponentId)) {
    selectedDuelOpponentId = opponents[0]?.id || null;
  }

  document.getElementById("duel-setup-title").textContent = `⚔️ Duel — ${challenger ? challenger.name : "Joueur"}`;
  document.getElementById("duel-setup-sub").textContent = canPick
    ? "Choisissez votre adversaire et la catégorie de la question."
    : `En attente du choix de ${challenger ? challenger.name : "…"}.`;

  const oppGrid = document.getElementById("duel-opponent-grid");
  oppGrid.innerHTML = "";
  opponents.forEach((opp) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `duel-opp-btn ${opp.id === selectedDuelOpponentId ? "selected" : ""}`;
    btn.disabled = !canPick;
    btn.innerHTML = `<span class="order-roll-dot" style="background:${opp.color}"></span><span>${escapeHtml(opp.name)}${opp.isBot ? " 🤖" : ""} ${audBadgeHtml(opp.audience)}</span>`;
    btn.addEventListener("click", () => {
      selectedDuelOpponentId = opp.id;
      renderDuelSetupModal();
    });
    oppGrid.appendChild(btn);
  });

  const selectedOpp = opponents.find((o) => o.id === selectedDuelOpponentId);
  const catGrid = document.getElementById("duel-cat-grid");
  catGrid.innerHTML = "";
  roomState.categories.forEach((cat, idx) => {
    const canSteal = Boolean(
      selectedOpp && challenger && selectedOpp.wedges[idx] && !challenger.wedges[idx]
    );
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `cat-pick-card ${idx === selectedDuelCategoryIndex ? "selected" : ""}`;
    btn.style.background = cat.color;
    btn.style.color = getContrastTextColor(cat.color);
    btn.disabled = !canPick;
    btn.textContent = canSteal ? `★ ${cat.name}` : cat.name;
    btn.addEventListener("click", () => {
      selectedDuelCategoryIndex = idx;
      renderDuelSetupModal();
    });
    catGrid.appendChild(btn);
  });

  const stakeNote = document.getElementById("duel-stake-note");
  if (selectedOpp && challenger && selectedDuelCategoryIndex !== null) {
    const steal = selectedOpp.wedges[selectedDuelCategoryIndex] && !challenger.wedges[selectedDuelCategoryIndex];
    stakeNote.textContent = steal
      ? `★ Vol du camembert « ${roomState.categories[selectedDuelCategoryIndex].name} » en jeu !`
      : "Le gagnant prend ou conserve la main.";
  } else {
    stakeNote.textContent = "";
  }

  const launchBtn = document.getElementById("btn-launch-duel");
  launchBtn.disabled = !(canPick && selectedDuelOpponentId && selectedDuelCategoryIndex !== null);
  launchBtn.classList.toggle("hidden", !canPick);
  modal.classList.add("open");
}

function canControlDuelTurn() {
  if (!roomState || roomState.phase !== "DUEL_CARD" || !roomState.duel) return false;
  const duel = roomState.duel;
  const currentId = duel.turn === "challenger" ? duel.challengerId : duel.opponentId;
  const p = roomState.players.find((x) => x.id === currentId);
  if (!p || p.isBot) return false;
  if (roomState.mode === "local") return isHost();
  return p.id === myPlayerId;
}

function renderDuelCardModal() {
  const modal = document.getElementById("duel-card-modal");
  const duel = roomState?.duel;
  if (!roomState || roomState.phase !== "DUEL_CARD" || !duel || !duel.card) {
    stopDuelTimer();
    lastDuelCardId = null;
    lastDuelSplashKey = null;
    duelLocalSubmitted = false;
    modal.classList.remove("open");
    return;
  }

  const challenger = roomState.players.find((p) => p.id === duel.challengerId);
  const opponent = roomState.players.find((p) => p.id === duel.opponentId);
  const currentFighter = duel.turn === "challenger" ? challenger : opponent;
  const cat = roomState.categories[duel.categoryIndex] || { name: "Duel", color: "#7c3aed" };
  const turnKey = `${duel.round}-${duel.turn}-${duel.card.id}`;
  const isNew = lastDuelCardId !== turnKey;
  if (isNew) {
    lastDuelCardId = turnKey;
    duelLocalSubmitted = false;
  }

  // #17: Duel intro splash once per new duel
  const splashKey = `${duel.challengerId}-${duel.opponentId}-${duel.categoryIndex}`;
  if (duel.round === 1 && duel.turn === "challenger" && !duel.revealed && lastDuelSplashKey !== splashKey) {
    lastDuelSplashKey = splashKey;
    showDuelSplash(challenger, opponent, cat);
  }

  // Fighters bar
  document.getElementById("duel-dot-c").style.background = challenger?.color || "#fff";
  document.getElementById("duel-name-c").innerHTML = `${escapeHtml(challenger?.name || "A")} ${audBadgeHtml(challenger?.audience)}`;
  document.getElementById("duel-dot-o").style.background = opponent?.color || "#fff";
  document.getElementById("duel-name-o").innerHTML = `${escapeHtml(opponent?.name || "B")} ${audBadgeHtml(opponent?.audience)}`;

  const duelAudEl = document.getElementById("duel-aud-badge");
  const cardAud = duel.card.audience === "kid" ? "kid" : "adult";
  duelAudEl.textContent = audienceLabel(cardAud);
  duelAudEl.className = `aud-badge ${cardAud}`;

  // #20: Shake / glow feedback on duel box
  const duelBox = document.getElementById("duel-card-box");
  if (duel.revealed && isNew === false) {
    duelBox.classList.toggle("glow-ok", Boolean(duel.wasCorrect || (duel.result && duel.result.winnerRole !== "none")));
    duelBox.classList.toggle("shake", duel.wasCorrect === false && !duel.result);
  } else {
    duelBox.classList.remove("glow-ok", "shake");
  }

  document.getElementById("duel-fighter-c").classList.toggle("active", !duel.result && duel.turn === "challenger");
  document.getElementById("duel-fighter-o").classList.toggle("active", !duel.result && duel.turn === "opponent");

  const statusC = document.getElementById("duel-status-c");
  const statusO = document.getElementById("duel-status-o");
  const updateFighterStatus = (el, role) => {
    el.classList.remove("ready", "ko");
    const sc = duel.scores ? duel.scores[role] : null;
    if (sc === true) {
      el.textContent = "✓ Réussi";
      el.classList.add("ready");
    } else if (sc === false) {
      el.textContent = "✕ Raté";
      el.classList.add("ko");
    } else if (duel.turn === role) {
      el.textContent = "À son tour";
    } else {
      el.textContent = "En attente";
    }
  };
  updateFighterStatus(statusC, "challenger");
  updateFighterStatus(statusO, "opponent");

  const catStrip = document.getElementById("duel-cat-strip");
  catStrip.style.background = cat.color;
  catStrip.style.color = getContrastTextColor(cat.color);
  document.getElementById("duel-cat-label").textContent = cat.name;
  const qNum = duel.turn === "challenger" ? "1/2" : "2/2";
  document.getElementById("duel-turn-badge").textContent = duel.round > 1
    ? `Mort subite #${duel.round - 1} · Question ${qNum}`
    : `Tour de ${currentFighter?.name || "…"} · Question ${qNum}`;
  document.getElementById("duel-steal-pill").classList.toggle("hidden", !duel.stealPossible);

  document.getElementById("duel-question").textContent = duel.card.q;

  const choicesEl = document.getElementById("duel-choices");
  const manualEl = document.getElementById("duel-manual");
  const waitHint = document.getElementById("duel-wait-hint");
  const fbEl = document.getElementById("duel-feedback");
  const canAnswer = canControlDuelTurn();

  if (duel.answerMode === "oral") {
    stopDuelTimer();
    document.getElementById("duel-ring-timer").classList.add("hidden");
    choicesEl.classList.add("hidden");
    waitHint.classList.add("hidden");
    manualEl.classList.remove("hidden");

    const canMod = isHost() || canAnswer;
    document.getElementById("duel-oral-answer-box").classList.toggle("hidden", !duel.revealed);
    document.getElementById("btn-duel-reveal").classList.toggle("hidden", duel.revealed || !canMod);
    document.getElementById("duel-manual-btns").classList.toggle("hidden", !duel.revealed || Boolean(duel.result) || !canMod);

    if (duel.revealed && duel.card.correctIndex !== null) {
      document.getElementById("duel-oral-answer-text").textContent = duel.card.choices[duel.card.correctIndex];
    }
  } else {
    manualEl.classList.add("hidden");
    choicesEl.classList.remove("hidden");

    if (!duel.revealed) {
      startDuelTimer(duel.deadline, duel.durationSeconds);
    } else {
      stopDuelTimer();
      document.getElementById("duel-ring-timer").classList.add("hidden");
    }

    const activeCanClick = canAnswer && !duelLocalSubmitted && !duel.revealed;
    const LETTERS = ["A", "B", "C", "D"];
    choicesEl.innerHTML = "";
    duel.card.choices.forEach((text, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "choice-btn";
      btn.disabled = !activeCanClick;

      if (duel.revealed) {
        if (idx === duel.card.correctIndex) {
          btn.classList.add("correct");
        } else if (idx === duel.chosenIndex && idx !== duel.card.correctIndex) {
          btn.classList.add("wrong");
        }
      }

      const lSpan = document.createElement("span");
      lSpan.className = "choice-letter";
      lSpan.textContent = LETTERS[idx] || String(idx + 1);
      const tSpan = document.createElement("span");
      tSpan.textContent = text;
      btn.appendChild(lSpan);
      btn.appendChild(tSpan);

      btn.addEventListener("click", () => {
        if (!activeCanClick) return;
        duelLocalSubmitted = true;
        choicesEl.querySelectorAll("button").forEach((b) => (b.disabled = true));
        socket.emit("submit_duel_answer", { choiceIndex: idx });
      });
      choicesEl.appendChild(btn);
    });

    if (!duel.revealed && !canAnswer) {
      waitHint.textContent = currentFighter?.isBot
        ? `${currentFighter.name} réfléchit à sa question…`
        : `En attente de la réponse de ${currentFighter?.name || "…"}…`;
      waitHint.classList.remove("hidden");
    } else {
      waitHint.classList.add("hidden");
    }
  }

  if (duel.result) {
    fbEl.classList.remove("hidden", "ok", "ko");
    fbEl.classList.add(duel.result.winnerRole === "none" ? "ko" : "ok");
    document.getElementById("duel-feedback-headline").textContent = duel.result.stolenWedge
      ? `★ ${duel.result.winnerName} vole le camembert !`
      : duel.result.winnerName
        ? `🏆 ${duel.result.winnerName} remporte le duel !`
        : "⚖️ Duel nul !";
    document.getElementById("duel-feedback-info").textContent =
      `${duel.result.reason}${duel.result.info ? " — " + duel.result.info : ""}`;
  } else if (duel.revealed && duel.turnFeedback) {
    fbEl.classList.remove("hidden", "ok", "ko");
    fbEl.classList.add(duel.wasCorrect ? "ok" : "ko");
    document.getElementById("duel-feedback-headline").textContent = duel.turnFeedback;
    document.getElementById("duel-feedback-info").textContent = duel.card.info || "";
  } else {
    fbEl.classList.add("hidden");
  }

  modal.classList.add("open");
}

function renderVictoryModal() {
  const modal = document.getElementById("victory-modal");
  if (!roomState || roomState.phase !== "VICTORY") {
    modal.classList.remove("open");
    return;
  }
  const winner = roomState.players.find((p) => p.id === roomState.winnerId) || activePlayer();
  if (!winner) return;

  document.getElementById("victory-title").textContent = `Bravo ${winner.name} !`;
  document.getElementById("victory-sub").textContent =
    `${winner.name} a réuni les 6 camemberts et remporté la question finale !`;
  const camWrap = document.getElementById("victory-camembert");
  camWrap.innerHTML = "";
  camWrap.appendChild(createCamembertSVG([true, true, true, true, true, true], winner.color, roomState.categories, ""));

  document.getElementById("btn-victory-lobby").classList.toggle("hidden", !isHost());
  document.getElementById("btn-victory-restart").classList.toggle("hidden", !isHost());
  modal.classList.add("open");
}

function renderAll() {
  if (!roomState) {
    lobbyOverlay.classList.remove("hidden");
    const showInv = Boolean(activeInviteCode);
    lobbyEntry.classList.toggle("hidden", showInv);
    invitePanel.classList.toggle("hidden", !showInv);
    lobbyRoom.classList.add("hidden");
    gameHud.classList.add("hidden");
    cardCtrl.hide();
    scene3d.syncState({
      categories: DEFAULT_CATEGORIES,
      players: [],
      currentPlayerIndex: 0,
      phase: "LOBBY",
      reachable: []
    }, { canInteract: false });
    return;
  }

  scene3d.syncState(roomState, { canInteract: canControlTurn() });

  if (roomState.phase === "LOBBY") {
    lobbyOverlay.classList.remove("hidden");
    lobbyEntry.classList.add("hidden");
    invitePanel.classList.add("hidden");
    lobbyRoom.classList.remove("hidden");
    gameHud.classList.add("hidden");
    cardCtrl.hide();
    document.getElementById("category-modal").classList.remove("open");
    document.getElementById("duel-setup-modal").classList.remove("open");
    document.getElementById("duel-card-modal").classList.remove("open");
    document.getElementById("order-roll-panel").classList.add("hidden");
    document.getElementById("victory-modal").classList.remove("open");
    renderLobbyRoom();
  } else {
    lobbyOverlay.classList.add("hidden");
    gameHud.classList.remove("hidden");
    renderHUD();
    renderCenterCategoryModal();
    renderDuelSetupModal();
    renderDuelCardModal();
    renderVictoryModal();

    if (roomState.phase === "CARD" && roomState.activeCard) {
      const act = activePlayer();
      cardCtrl.showCard(roomState.activeCard, {
        categories: roomState.categories,
        activePlayerName: act ? act.name : "",
        canAnswer: canControlTurn(),
        isHost: isHost()
      });
    } else {
      cardCtrl.hide();
    }
  }

  // Keep colors modal synced if open
  if (document.getElementById("colors-modal").classList.contains("open")) {
    renderColorsModal();
  }
}

// ============================================================
// Socket Events
// ============================================================

socket.on("state_update", (newState) => {
  const prevPhase = roomState?.phase;
  const prevCount = roomState?.players?.length || 0;
  roomState = newState;

  // Adaptive music mood (lounge vs duel)
  audio.setDuelMode(newState.phase === "DUEL_SETUP" || newState.phase === "DUEL_CARD");

  // Join chime when a new player enters lobby
  if (prevPhase === "LOBBY" && newState.phase === "LOBBY" && newState.players.length > prevCount) {
    audio.playJoin();
  }
  // Custom sound + camera orbit around the challenger when landing on a Duel space
  if (prevPhase !== "DUEL_SETUP" && newState.phase === "DUEL_SETUP") {
    duelIntroPending = true;
    const challengerId = newState.duel?.challengerId || newState.players[newState.currentPlayerIndex]?.id;
    scene3d.startPawnOrbit(challengerId);
    audio.playDuelLand(() => {
      duelIntroPending = false;
      scene3d.stopPawnOrbit();
      renderDuelSetupModal();
    });
  } else if (newState.phase !== "DUEL_SETUP" && duelIntroPending) {
    duelIntroPending = false;
    scene3d.stopPawnOrbit();
  }
  // Roll-again playful chime
  if (prevPhase === "MOVE" && newState.phase === "ROLL" && String(newState.notice || "").includes("Rejouer")) {
    audio.playRollAgain();
  }
  // Victory fanfare
  if (prevPhase !== "VICTORY" && newState.phase === "VICTORY") {
    audio.playVictory();
  }

  renderAll();
  if (prevPhase === "LOBBY" && (newState.phase === "ORDER_ROLL" || newState.phase === "ROLL")) {
    scene3d.setCameraPreset("iso");
    if (window.innerWidth <= 900) {
      document.getElementById("hud-sidebar").classList.add("collapsed");
    }
  }
});

socket.on("duel_result", (res) => {
  if (res?.winnerRole && res.winnerRole !== "none") {
    if (res.stolenWedge) audio.playWedgeGain();
    else audio.playDuelWin();
  } else {
    audio.playWrong();
  }
  if (res?.stolenWedge) {
    showToast(`⚔️ Camembert volé par ${res.winnerName} !`);
  }
});

socket.on("dice_rolled", ({ value }) => {
  audio.playDiceRoll();
  lastRollDisplay = value;
  const miniDie = document.getElementById("mini-die");
  miniDie.classList.add("rolling");
  setTimeout(() => {
    miniDie.classList.remove("rolling");
    miniDie.textContent = String(value);
  }, 650);
  scene3d.animateDiceRoll(value);
});

socket.on("pawn_moved", ({ playerId, path }) => {
  scene3d.animatePawnMove(playerId, path);
  // Sync ascending marimba hop SFX per tile
  const steps = Math.max(0, (path?.length || 1) - 1);
  for (let i = 0; i < steps; i++) {
    setTimeout(() => audio.playPawnHop(i), i * 195);
  }
});

socket.on("answer_result", (result) => {
  if (result?.victory) audio.playVictory();
  else if (result?.gainedWedge) audio.playWedgeGain();
  else if (result?.correct) audio.playCorrect();
  else audio.playWrong();
  cardCtrl.showResult(result);
});

socket.on("host_disconnected", ({ message }) => {
  showToast(message || "L'hôte a fermé le salon.");
  clearSession();
  roomState = null;
  myPlayerId = null;
  myToken = null;
  cardCtrl.hide();
  document.getElementById("victory-modal").classList.remove("open");
  document.getElementById("category-modal").classList.remove("open");
  document.getElementById("duel-setup-modal").classList.remove("open");
  document.getElementById("duel-card-modal").classList.remove("open");
  document.getElementById("order-roll-panel").classList.add("hidden");
  history.replaceState(null, "", window.location.pathname);
  renderAll();
});

socket.on("connect", () => {
  // Only silently re-bind socket if already inside an active online game
  if (roomState && myToken && socket.getMode() === "online") {
    socket.emit("join_room", { code: roomState.code, token: myToken }, (res) => {
      if (res && res.ok) {
        roomState = res.state;
        renderAll();
      }
    });
  }
});

// Auto-collapse sidebar on narrow mobile screens at startup
if (window.innerWidth <= 900) {
  document.getElementById("hud-sidebar").classList.add("collapsed");
}

renderAll();
checkPendingRejoin();
