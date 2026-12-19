import {
  DEFAULT_CATEGORIES,
  THEME_PRESETS,
  getContrastTextColor
} from "/shared/board.js";
import { createBoardScene } from "/js/scene3d.js";
import { createCardController } from "/js/card.js";

const SESSION_KEY = "tp3d_session";
const SVG_NS = "http://www.w3.org/2000/svg";

// ============================================================
// State & Socket Setup
// ============================================================

const socket = io();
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

function saveSession(code, playerId, token) {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({ code, playerId, token }));
  } catch {
    // Ignore storage issues
  }
}

function loadSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function clearSession() {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore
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

const cardCtrl = createCardController({
  onSubmitAnswer(choiceIndex) {
    socket.emit("submit_answer", { choiceIndex });
  },
  onOralReveal() {
    socket.emit("reveal_oral");
  },
  onOralResolve(correct) {
    socket.emit("resolve_oral", { correct });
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
const lobbyRoom = document.getElementById("lobby-room");
const lobbyError = document.getElementById("lobby-error");
const gameHud = document.getElementById("game-hud");

function showLobbyError(msg) {
  lobbyError.textContent = msg;
  lobbyError.classList.remove("hidden");
}

function clearLobbyError() {
  lobbyError.classList.add("hidden");
  lobbyError.textContent = "";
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

// Pre-fill room code from URL query
const urlParams = new URLSearchParams(window.location.search);
const urlRoom = urlParams.get("room");
if (urlRoom) {
  document.getElementById("input-room-code").value = urlRoom.toUpperCase().slice(0, 6);
}

function createRoom(mode) {
  clearLobbyError();
  const playerName = document.getElementById("input-player-name").value.trim() || "Joueur 1";
  const playerColor = document.getElementById("input-player-color").value;
  socket.emit("create_room", { playerName, playerColor, mode }, (res) => {
    if (!res || !res.ok) {
      showLobbyError(res?.error || "Impossible de créer le salon.");
      return;
    }
    myPlayerId = res.playerId;
    myToken = res.token;
    saveSession(res.code, res.playerId, res.token);
    if (mode === "online") {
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
  const playerName = document.getElementById("input-player-name").value.trim() || "Joueur";
  const playerColor = document.getElementById("input-player-color").value;
  socket.emit("join_room", { code: cleanCode, playerName, playerColor, token }, (res) => {
    if (!res || !res.ok) {
      if (token) clearSession();
      showLobbyError(res?.error || "Impossible de rejoindre ce salon.");
      return;
    }
    myPlayerId = res.playerId;
    myToken = res.token;
    saveSession(res.code, res.playerId, res.token);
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
document.getElementById("btn-hud-copy-code").addEventListener("click", copyInviteLink);

function leaveRoom() {
  socket.emit("leave_room");
  clearSession();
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
  if (!roomState || roomState.phase !== "ROLL" || !canControlTurn()) return;
  socket.emit("roll_dice");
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

// Keyboard shortcut: Space to roll die
document.addEventListener("keydown", (e) => {
  const tag = (e.target?.tagName || "").toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return;
  if (e.key === "Escape") {
    closeColorsModal();
    return;
  }
  if (e.code === "Space" && roomState && roomState.phase === "ROLL" && canControlTurn()) {
    e.preventDefault();
    socket.emit("roll_dice");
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
  if (host && roomState.players.length < 6) {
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

  document.getElementById("hud-room-code").textContent = roomState.code;
  document.getElementById("btn-hud-restart").classList.toggle("hidden", !host);

  const turnDot = document.getElementById("hud-turn-dot");
  const turnText = document.getElementById("hud-turn-text");
  if (act) {
    turnDot.style.background = act.color;
    if (roomState.phase === "ROLL") {
      turnText.textContent = mine
        ? `À vous de lancer le dé (${act.name}) !`
        : `Tour de ${act.name} — lancer du dé…`;
    } else if (roomState.phase === "MOVE") {
      turnText.textContent = mine
        ? `${act.name} : avancez de ${roomState.lastRoll} case${roomState.lastRoll > 1 ? "s" : ""}`
        : `${act.name} choisit une case (${roomState.lastRoll})…`;
    } else if (roomState.phase === "CHOOSE_CATEGORY") {
      turnText.textContent = `${act.name} choisit une catégorie au centre`;
    } else if (roomState.phase === "CARD") {
      turnText.textContent = `Question pour ${act.name}`;
    } else if (roomState.phase === "VICTORY") {
      const winner = roomState.players.find((p) => p.id === roomState.winnerId);
      turnText.textContent = `🏆 Victoire de ${winner ? winner.name : act.name} !`;
    }
  }

  // Notice pill
  const noticeEl = document.getElementById("hud-notice");
  if (roomState.notice && roomState.phase !== "CARD") {
    noticeEl.textContent = roomState.notice;
    noticeEl.classList.remove("hidden");
  } else {
    noticeEl.classList.add("hidden");
  }

  // Mini die + Roll button
  document.getElementById("mini-die").textContent = String(roomState.lastRoll || lastRollDisplay || 1);
  const rollBtn = document.getElementById("btn-roll-dice");
  rollBtn.disabled = !(roomState.phase === "ROLL" && mine);
  rollBtn.innerHTML = roomState.phase === "ROLL" && mine
    ? `Lancer le dé <kbd>Espace</kbd>`
    : roomState.phase === "MOVE" && mine
      ? `Cliquez une case brillante`
      : act?.isBot
        ? `${act.name} joue…`
        : `Tour de ${act ? act.name : "…"}`;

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
    nm.textContent = `${p.name}${p.id === myPlayerId && roomState.mode === "online" ? " (vous)" : ""}${p.isBot ? " 🤖" : ""}`;
    const meta = document.createElement("div");
    meta.className = "hud-player-meta";
    meta.textContent = `${wedgeCount(p)} / 6 camemberts${!p.connected ? " · hors ligne" : ""}`;
    info.appendChild(nm);
    info.appendChild(meta);
    top.appendChild(info);
    card.appendChild(top);

    const wRow = document.createElement("div");
    wRow.className = "hud-wedge-row";
    roomState.categories.forEach((cat, cIdx) => {
      const dot = document.createElement("button");
      dot.type = "button";
      dot.className = `hud-wedge-dot ${p.wedges[cIdx] ? "owned" : ""}`;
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
    lobbyEntry.classList.remove("hidden");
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
    lobbyRoom.classList.remove("hidden");
    gameHud.classList.add("hidden");
    cardCtrl.hide();
    document.getElementById("category-modal").classList.remove("open");
    document.getElementById("victory-modal").classList.remove("open");
    renderLobbyRoom();
  } else {
    lobbyOverlay.classList.add("hidden");
    gameHud.classList.remove("hidden");
    renderHUD();
    renderCenterCategoryModal();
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
  roomState = newState;
  renderAll();
  if (prevPhase === "LOBBY" && newState.phase === "ROLL") {
    scene3d.setCameraPreset("iso");
  }
});

socket.on("dice_rolled", ({ value }) => {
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
});

socket.on("answer_result", (result) => {
  cardCtrl.showResult(result);
});

socket.on("connect", () => {
  // Attempt seamless reconnection if user refreshes mid-game
  const saved = loadSession();
  if (saved && saved.code && saved.token && !roomState) {
    socket.emit("join_room", { code: saved.code, token: saved.token }, (res) => {
      if (res && res.ok) {
        myPlayerId = res.playerId;
        myToken = res.token;
        roomState = res.state;
        renderAll();
        showToast(`Reconnecté au salon ${res.code}`);
      } else {
        clearSession();
      }
    });
  }
});

renderAll();
