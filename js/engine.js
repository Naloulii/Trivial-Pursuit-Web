// Pure browser ESM game engine for Trivial Pursuit 3D (works both in-memory Local & PeerJS Host).
import {
  DEFAULT_CATEGORIES,
  DEFAULT_PLAYER_COLORS,
  createBoardGraph,
  computeReachableNodes,
  findPath
} from "../shared/board.js";
import { drawQuestion } from "../data/questions.js";

const BOT_NAMES = ["Atlas", "Nova", "Orphée", "Zéphyr", "Lumi", "Orion"];

function makeId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function makeToken() {
  return `${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`.slice(0, 20);
}

export function makeRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
}

function sanitizeText(str, maxLen = 28) {
  if (typeof str !== "string") return "";
  return str.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function isValidHexColor(str) {
  return typeof str === "string" && /^#[0-9a-fA-F]{6}$/.test(str);
}

function wedgeCount(player) {
  return player.wedges.filter(Boolean).length;
}

function normalizeAudience(aud) {
  return aud === "kid" ? "kid" : "adult";
}

export function createGameEngine({
  code,
  mode = "online",
  hostPeerId = "host",
  hostName = "Joueur 1",
  hostColor = DEFAULT_PLAYER_COLORS[0],
  hostAudience = "adult",
  onBroadcast
}) {
  const BOARD = createBoardGraph();

  const hostPlayerId = makeId();
  const hostToken = makeToken();

  const room = {
    code: (code || makeRoomCode()).toUpperCase(),
    hostId: hostPlayerId,
    hostPeerId,
    mode: mode === "local" ? "local" : "online",
    answerMode: "qcm",
    timerSeconds: 25,
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    players: [
      {
        id: hostPlayerId,
        token: hostToken,
        peerId: hostPeerId,
        name: sanitizeText(hostName, 20) || "Joueur 1",
        color: isValidHexColor(hostColor) ? hostColor : DEFAULT_PLAYER_COLORS[0],
        audience: normalizeAudience(hostAudience),
        nodeId: "center",
        wedges: [false, false, false, false, false, false],
        isBot: false
      }
    ],
    currentPlayerIndex: 0,
    phase: "LOBBY", // LOBBY | ORDER_ROLL | ROLL | MOVE | CHOOSE_CATEGORY | CARD | DUEL_SETUP | DUEL_CARD | VICTORY
    lastRoll: null,
    reachable: [],
    activeCard: null,
    orderState: null,
    duel: null,
    usedQuestionIds: new Set(),
    winnerId: null,
    notice: null,
    chatLog: [],
    cardTimer: null,
    botTimer: null,
    resolveDelayTimer: null,
    orderTimer: null,
    duelTimer: null,
    duelBotTimers: []
  };

  if (room.mode === "local") {
    room.players.push({
      id: makeId(),
      token: makeToken(),
      peerId: null,
      name: "Joueur 2",
      color: DEFAULT_PLAYER_COLORS[1],
      audience: "adult",
      nodeId: "center",
      wedges: [false, false, false, false, false, false],
      isBot: false
    });
  }

  function hslToHex(h, s, l) {
    s /= 100;
    l /= 100;
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    const toHex = (x) => Math.round(255 * x).toString(16).padStart(2, "0");
    return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
  }

  function nextAvailableColor() {
    const used = new Set(room.players.map((p) => p.color.toLowerCase()));
    const freeDefault = DEFAULT_PLAYER_COLORS.find((c) => !used.has(c.toLowerCase()));
    if (freeDefault) return freeDefault;
    // Generate distinct vibrant colors via golden angle for 7+ players
    const hue = Math.round((room.players.length * 137.508) % 360);
    return hslToHex(hue, 78, 56);
  }

  function addLog(text, type = "system", sender = null) {
    room.chatLog.push({
      id: makeId(),
      type,
      sender,
      text,
      ts: Date.now()
    });
    if (room.chatLog.length > 80) {
      room.chatLog.splice(0, room.chatLog.length - 80);
    }
  }

  function emit(event, data) {
    if (typeof onBroadcast === "function") {
      onBroadcast(event, data);
    }
  }

  function clearTimers() {
    if (room.cardTimer) { clearTimeout(room.cardTimer); room.cardTimer = null; }
    if (room.botTimer) { clearTimeout(room.botTimer); room.botTimer = null; }
    if (room.resolveDelayTimer) { clearTimeout(room.resolveDelayTimer); room.resolveDelayTimer = null; }
    if (room.orderTimer) { clearTimeout(room.orderTimer); room.orderTimer = null; }
    if (room.duelTimer) { clearTimeout(room.duelTimer); room.duelTimer = null; }
    if (Array.isArray(room.duelBotTimers)) {
      room.duelBotTimers.forEach((t) => clearTimeout(t));
      room.duelBotTimers = [];
    }
  }

  function serializeCard(card) {
    if (!card) return null;
    return {
      id: card.id,
      categoryIndex: card.categoryIndex,
      audience: card.audience || "adult",
      q: card.q,
      choices: card.shuffledChoices,
      isHQ: card.isHQ,
      isCenter: card.isCenter,
      isFinal: card.isFinal,
      deadline: card.deadline,
      durationSeconds: card.durationSeconds,
      revealed: card.revealed,
      answerMode: card.answerMode,
      correctIndex: card.revealed ? card.correctIndex : null,
      chosenIndex: card.chosenIndex,
      wasCorrect: card.wasCorrect,
      info: card.revealed ? card.info : null
    };
  }

  function serializeDuel(duel) {
    if (!duel) return null;
    return {
      challengerId: duel.challengerId,
      opponentId: duel.opponentId,
      categoryIndex: duel.categoryIndex,
      stealPossible: Boolean(duel.stealPossible),
      round: duel.round || 1,
      turn: duel.turn || "challenger",
      scores: {
        challenger: duel.scores ? duel.scores.challenger : null,
        opponent: duel.scores ? duel.scores.opponent : null
      },
      answerMode: duel.answerMode || "qcm",
      deadline: duel.deadline || null,
      durationSeconds: duel.durationSeconds || 0,
      revealed: Boolean(duel.revealed),
      chosenIndex: duel.chosenIndex !== undefined ? duel.chosenIndex : null,
      wasCorrect: duel.wasCorrect !== undefined ? duel.wasCorrect : null,
      turnFeedback: duel.turnFeedback || null,
      result: duel.result || null,
      card: duel.card
        ? {
            id: duel.card.id,
            categoryIndex: duel.card.categoryIndex,
            audience: duel.card.audience || "adult",
            q: duel.card.q,
            choices: duel.card.shuffledChoices,
            correctIndex: duel.revealed ? duel.card.correctIndex : null,
            info: duel.revealed ? duel.card.info : null
          }
        : null
    };
  }

  function serializeOrderState(os) {
    if (!os) return null;
    return {
      candidates: [...os.candidates],
      currentIdx: os.currentIdx,
      currentPlayerId: os.candidates[os.currentIdx] || null,
      round: os.round,
      rolls: { ...os.rolls },
      round1Rolls: { ...os.round1Rolls },
      summary: os.summary ? [...os.summary] : null
    };
  }

  function getState() {
    return {
      code: room.code,
      hostId: room.hostId,
      mode: room.mode,
      answerMode: room.answerMode,
      timerSeconds: room.timerSeconds,
      categories: room.categories.map((c) => ({ name: c.name, color: c.color })),
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        audience: p.audience || "adult",
        nodeId: p.nodeId,
        wedges: [...p.wedges],
        isBot: p.isBot,
        connected: p.isBot ? true : Boolean(p.peerId)
      })),
      currentPlayerIndex: room.currentPlayerIndex,
      phase: room.phase,
      lastRoll: room.lastRoll,
      reachable: [...room.reachable],
      activeCard: serializeCard(room.activeCard),
      orderState: serializeOrderState(room.orderState),
      duel: serializeDuel(room.duel),
      winnerId: room.winnerId,
      notice: room.notice,
      chatLog: room.chatLog.slice(-50)
    };
  }

  function broadcastState() {
    emit("state_update", getState());
  }

  function activePlayer() {
    return room.players[room.currentPlayerIndex] || null;
  }

  function findPlayerByPeer(peerId) {
    return room.players.find((p) => p.peerId === peerId) || null;
  }

  function isHost(peerId) {
    return room.hostPeerId === peerId;
  }

  function canControlPlayer(playerId, peerId) {
    const p = room.players.find((x) => x.id === playerId);
    if (!p || p.isBot) return false;
    if (room.mode === "local") return room.hostPeerId === peerId;
    return p.peerId === peerId;
  }

  function canControlActiveTurn(peerId) {
    const act = activePlayer();
    if (!act || act.isBot) return false;
    if (room.mode === "local") return room.hostPeerId === peerId;
    return act.peerId === peerId;
  }

  // ============================================================
  // Turn Order Roll (ORDER_ROLL)
  // ============================================================

  function beginOrderRoll(introLog = null) {
    clearTimers();
    room.activeCard = null;
    room.duel = null;
    room.reachable = [];
    room.lastRoll = null;
    room.winnerId = null;

    if (room.players.length < 2) {
      room.orderState = null;
      room.currentPlayerIndex = 0;
      room.phase = "ROLL";
      room.notice = `À ${room.players[0].name} de jouer !`;
      if (introLog) addLog(introLog, "system");
      broadcastState();
      scheduleBotIfNeeded();
      return;
    }

    room.orderState = {
      candidates: room.players.map((p) => p.id),
      currentIdx: 0,
      round: 1,
      rolls: {},
      round1Rolls: {},
      tiebreakRolls: {},
      summary: null
    };
    room.currentPlayerIndex = 0;
    room.phase = "ORDER_ROLL";
    room.notice = `Tirage de l'ordre : à ${room.players[0].name} de lancer le dé !`;
    if (introLog) addLog(introLog, "system");
    addLog("🎲 Tirage au dé pour déterminer l'ordre de jeu !", "system");

    broadcastState();
    scheduleBotIfNeeded();
  }

  function executeOrderRoll() {
    if (room.phase !== "ORDER_ROLL" || !room.orderState || room.orderState.summary) return;
    const os = room.orderState;
    const pid = os.candidates[os.currentIdx];
    const player = room.players.find((p) => p.id === pid);
    if (!player) return;

    const value = Math.floor(Math.random() * 6) + 1;
    room.lastRoll = value;
    os.rolls[pid] = value;
    if (os.round === 1) os.round1Rolls[pid] = value;
    else os.tiebreakRolls[pid] = value;

    addLog(`🎲 [Ordre] ${player.name} obtient ${value}.`, "system");
    emit("dice_rolled", { playerId: player.id, value, reachable: [] });

    os.currentIdx++;
    if (os.currentIdx < os.candidates.length) {
      const nextId = os.candidates[os.currentIdx];
      const nextIdx = room.players.findIndex((p) => p.id === nextId);
      if (nextIdx >= 0) room.currentPlayerIndex = nextIdx;
      const nextP = room.players.find((p) => p.id === nextId);
      room.notice = `Tirage de l'ordre : à ${nextP.name} de lancer le dé !`;
      broadcastState();
      scheduleBotIfNeeded();
      return;
    }

    let maxRoll = 0;
    for (const cid of os.candidates) {
      if ((os.rolls[cid] || 0) > maxRoll) maxRoll = os.rolls[cid];
    }
    const tied = os.candidates.filter((cid) => os.rolls[cid] === maxRoll);

    if (tied.length > 1 && os.round < 4) {
      os.round++;
      os.candidates = tied;
      os.currentIdx = 0;
      os.rolls = {};
      const firstTiedIdx = room.players.findIndex((p) => p.id === tied[0]);
      if (firstTiedIdx >= 0) room.currentPlayerIndex = firstTiedIdx;
      const tiedNames = tied.map((id) => room.players.find((p) => p.id === id)?.name).filter(Boolean).join(", ");
      room.notice = `Égalité à ${maxRoll} ! Départage entre ${tiedNames}.`;
      addLog(`⚖️ Égalité à ${maxRoll} ! Relance entre ${tiedNames}.`, "system");
      broadcastState();
      scheduleBotIfNeeded();
      return;
    }

    const origIdx = new Map(room.players.map((p, idx) => [p.id, idx]));
    room.players.sort((a, b) => {
      const r1Diff = (os.round1Rolls[b.id] || 0) - (os.round1Rolls[a.id] || 0);
      if (r1Diff !== 0) return r1Diff;
      const tbDiff = (os.tiebreakRolls[b.id] || 0) - (os.tiebreakRolls[a.id] || 0);
      if (tbDiff !== 0) return tbDiff;
      return (origIdx.get(a.id) || 0) - (origIdx.get(b.id) || 0);
    });

    os.summary = room.players.map((p, i) => ({
      rank: i + 1,
      playerId: p.id,
      name: p.name,
      color: p.color,
      roll: os.round1Rolls[p.id] || os.rolls[p.id] || 0,
      tiebreak: os.tiebreakRolls[p.id] || null
    }));
    room.currentPlayerIndex = 0;
    room.notice = `${room.players[0].name} commence la partie !`;
    addLog(`🏁 Ordre : ${os.summary.map((s) => `${s.rank}. ${s.name} (${s.roll})`).join(" · ")}`, "system");
    broadcastState();

    clearTimeout(room.orderTimer);
    room.orderTimer = setTimeout(() => {
      room.orderTimer = null;
      if (room.phase !== "ORDER_ROLL") return;
      room.orderState = null;
      room.lastRoll = null;
      room.phase = "ROLL";
      room.notice = `À ${room.players[0].name} de commencer !`;
      broadcastState();
      scheduleBotIfNeeded();
    }, 2600);
  }

  // ============================================================
  // Standard Cards (CARD)
  // ============================================================

  function startCardForCategory(categoryIndex, { isHQ = false, isCenter = false } = {}) {
    clearTimeout(room.cardTimer);
    room.cardTimer = null;

    const act = activePlayer();
    const isFinal = isCenter && wedgeCount(act) === 6;
    const drawn = drawQuestion(categoryIndex, room.usedQuestionIds, act.audience || "adult");
    const durationSeconds = room.answerMode === "qcm" && room.timerSeconds > 0 ? room.timerSeconds : 0;
    const deadline = durationSeconds > 0 ? Date.now() + durationSeconds * 1000 : null;

    room.activeCard = {
      ...drawn,
      isHQ,
      isCenter,
      isFinal,
      answerMode: room.answerMode,
      durationSeconds,
      deadline,
      revealed: false,
      chosenIndex: null,
      wasCorrect: null
    };
    room.phase = "CARD";
    room.notice = null;

    emit("card_drawn", serializeCard(room.activeCard));
    broadcastState();

    if (durationSeconds > 0 && !act.isBot) {
      room.cardTimer = setTimeout(() => {
        if (room.phase === "CARD" && room.activeCard && !room.activeCard.revealed) {
          resolveActiveCard({ correct: false, chosenIndex: null, timedOut: true });
        }
      }, durationSeconds * 1000 + 250);
    }

    scheduleBotIfNeeded();
  }

  function resolveActiveCard({ correct, chosenIndex = null, timedOut = false }) {
    if (room.phase !== "CARD" || !room.activeCard || room.activeCard.revealed) return;
    clearTimeout(room.cardTimer);
    room.cardTimer = null;

    const act = activePlayer();
    const card = room.activeCard;
    card.revealed = true;
    card.chosenIndex = chosenIndex;
    card.wasCorrect = Boolean(correct);

    let gainedWedge = false;
    let victory = false;
    const catName = room.categories[card.categoryIndex]?.name || "Catégorie";

    if (correct) {
      if (card.isFinal) {
        victory = true;
        room.winnerId = act.id;
        addLog(`🏆 ${act.name} remporte la partie avec la question finale (${catName}) !`, "system");
      } else if (card.isHQ && !act.wedges[card.categoryIndex]) {
        act.wedges[card.categoryIndex] = true;
        gainedWedge = true;
        addLog(`★ ${act.name} gagne le camembert « ${catName} » et rejoue !`, "system");
      } else {
        addLog(`✓ Bonne réponse de ${act.name} (${catName}) ! Il rejoue.`, "system");
      }
    } else if (timedOut) {
      addLog(`⏱ Temps écoulé pour ${act.name} (${catName}). Tour suivant.`, "system");
    } else {
      addLog(`✕ Mauvaise réponse de ${act.name} (${catName}). Tour suivant.`, "system");
    }

    emit("answer_result", {
      playerId: act.id,
      playerName: act.name,
      correct: Boolean(correct),
      chosenIndex,
      correctIndex: card.correctIndex,
      info: card.info,
      gainedWedge,
      categoryIndex: card.categoryIndex,
      victory,
      timedOut
    });
    broadcastState();

    const delayMs = room.answerMode === "oral" ? 900 : 2800;
    clearTimeout(room.resolveDelayTimer);
    room.resolveDelayTimer = setTimeout(() => {
      room.resolveDelayTimer = null;
      if (room.phase !== "CARD" || !room.activeCard?.revealed) return;
      room.activeCard = null;
      room.lastRoll = null;
      room.reachable = [];

      if (victory) {
        room.phase = "VICTORY";
        room.notice = `${act.name} a gagné la partie !`;
      } else if (correct) {
        room.phase = "ROLL";
        room.notice = gainedWedge
          ? `Camembert « ${catName} » gagné ! ${act.name} rejoue.`
          : `Bonne réponse ! ${act.name} rejoue.`;
      } else {
        room.currentPlayerIndex = (room.currentPlayerIndex + 1) % room.players.length;
        room.phase = "ROLL";
        room.notice = `Au tour de ${activePlayer().name}.`;
      }
      broadcastState();
      scheduleBotIfNeeded();
    }, delayMs);
  }

  // ============================================================
  // Duel System (turn-by-turn, distinct question per player)
  // ============================================================

  function beginDuelSetup(challenger) {
    room.duel = {
      challengerId: challenger.id,
      opponentId: null,
      categoryIndex: null,
      stealPossible: false,
      round: 1,
      turn: "challenger",
      scores: { challenger: null, opponent: null },
      answerMode: room.answerMode,
      card: null,
      deadline: null,
      durationSeconds: 0,
      revealed: false,
      chosenIndex: null,
      wasCorrect: null,
      turnFeedback: null,
      result: null
    };
    room.phase = "DUEL_SETUP";
    room.notice = `⚔️ Case Duel ! ${challenger.name} choisit son adversaire et une catégorie.`;
    addLog(`⚔️ ${challenger.name} tombe sur une case Duel !`, "system");
    broadcastState();
    scheduleBotIfNeeded();
  }

  function drawDuelTurnCard(turnRole) {
    if (!room.duel) return;
    clearTimeout(room.duelTimer);
    room.duelTimer = null;
    if (Array.isArray(room.duelBotTimers)) {
      room.duelBotTimers.forEach((t) => clearTimeout(t));
      room.duelBotTimers = [];
    }

    const duel = room.duel;
    duel.turn = turnRole;
    const currentPlayerId = turnRole === "challenger" ? duel.challengerId : duel.opponentId;
    const currentPlayer = room.players.find((p) => p.id === currentPlayerId);
    const catName = room.categories[duel.categoryIndex]?.name || "Catégorie";

    duel.card = drawQuestion(duel.categoryIndex, room.usedQuestionIds, currentPlayer?.audience || "adult");
    duel.revealed = false;
    duel.chosenIndex = null;
    duel.wasCorrect = null;
    duel.turnFeedback = null;

    const durationSeconds = duel.answerMode === "qcm" && room.timerSeconds > 0 ? room.timerSeconds : 0;
    duel.durationSeconds = durationSeconds;
    duel.deadline = durationSeconds > 0 ? Date.now() + durationSeconds * 1000 : null;

    const roundLabel = duel.round > 1 ? ` (Mort subite #${duel.round - 1})` : "";
    room.notice = `⚔️ Duel${roundLabel} — Question pour ${currentPlayer?.name || "…"} (${catName})`;
    broadcastState();

    if (durationSeconds > 0 && currentPlayer && !currentPlayer.isBot) {
      room.duelTimer = setTimeout(() => {
        if (room.phase === "DUEL_CARD" && room.duel && !room.duel.revealed && room.duel.turn === turnRole) {
          resolveDuelTurn({ correct: false, chosenIndex: null, timedOut: true });
        }
      }, durationSeconds * 1000 + 250);
    }

    if (currentPlayer && currentPlayer.isBot) {
      const t = setTimeout(() => {
        if (room.phase !== "DUEL_CARD" || !room.duel || room.duel.revealed || room.duel.turn !== turnRole) return;
        const isCorrect = Math.random() < 0.62;
        let choiceIndex = room.duel.card.correctIndex;
        if (!isCorrect) {
          const wrongs = [0, 1, 2, 3].filter((i) => i !== room.duel.card.correctIndex);
          choiceIndex = wrongs[Math.floor(Math.random() * wrongs.length)];
        }
        resolveDuelTurn({ correct: isCorrect, chosenIndex: choiceIndex });
      }, 1900);
      room.duelBotTimers.push(t);
    }
  }

  function startDuel(opponentId, categoryIndex) {
    if (room.phase !== "DUEL_SETUP" || !room.duel) return false;
    const challenger = room.players.find((p) => p.id === room.duel.challengerId);
    const opponent = room.players.find((p) => p.id === opponentId);
    if (!challenger || !opponent || challenger.id === opponent.id) return false;
    if (!Number.isInteger(categoryIndex) || categoryIndex < 0 || categoryIndex > 5) return false;

    const stealPossible = Boolean(opponent.wedges[categoryIndex] && !challenger.wedges[categoryIndex]);
    room.duel = {
      challengerId: challenger.id,
      opponentId: opponent.id,
      categoryIndex,
      stealPossible,
      round: 1,
      turn: "challenger",
      scores: { challenger: null, opponent: null },
      answerMode: room.answerMode,
      card: null,
      deadline: null,
      durationSeconds: 0,
      revealed: false,
      chosenIndex: null,
      wasCorrect: null,
      turnFeedback: null,
      result: null
    };
    room.phase = "DUEL_CARD";
    const catName = room.categories[categoryIndex]?.name || "Catégorie";
    addLog(
      `⚔️ Duel : ${challenger.name} défie ${opponent.name} en « ${catName} » (chacun sa question${stealPossible ? ", vol de camembert en jeu !" : ""}) !`,
      "system"
    );

    drawDuelTurnCard("challenger");
    return true;
  }

  function resolveDuelTurn({ correct, chosenIndex = null, timedOut = false }) {
    if (room.phase !== "DUEL_CARD" || !room.duel || room.duel.revealed) return;
    clearTimeout(room.duelTimer);
    room.duelTimer = null;
    if (Array.isArray(room.duelBotTimers)) {
      room.duelBotTimers.forEach((t) => clearTimeout(t));
      room.duelBotTimers = [];
    }

    const duel = room.duel;
    const turnRole = duel.turn;
    const challenger = room.players.find((p) => p.id === duel.challengerId);
    const opponent = room.players.find((p) => p.id === duel.opponentId);
    const current = turnRole === "challenger" ? challenger : opponent;
    const other = turnRole === "challenger" ? opponent : challenger;

    duel.revealed = true;
    duel.chosenIndex = chosenIndex;
    duel.wasCorrect = Boolean(correct);
    duel.scores[turnRole] = Boolean(correct);

    if (turnRole === "challenger") {
      duel.turnFeedback = timedOut
        ? `⏱ Temps écoulé pour ${current.name} ! Au tour de ${other.name}…`
        : correct
          ? `✓ Bonne réponse de ${current.name} ! Au tour de ${other.name}…`
          : `✕ Mauvaise réponse de ${current.name}. Au tour de ${other.name}…`;
    } else {
      duel.turnFeedback = timedOut
        ? `⏱ Temps écoulé pour ${current.name} !`
        : correct
          ? `✓ Bonne réponse de ${current.name} !`
          : `✕ Mauvaise réponse de ${current.name}.`;
    }

    addLog(`⚔️ ${duel.turnFeedback}`, "system");
    broadcastState();

    const delayMs = duel.answerMode === "oral" ? 1100 : 2100;
    clearTimeout(room.resolveDelayTimer);
    room.resolveDelayTimer = setTimeout(() => {
      room.resolveDelayTimer = null;
      if (room.phase !== "DUEL_CARD" || !room.duel?.revealed) return;

      if (turnRole === "challenger") {
        drawDuelTurnCard("opponent");
        return;
      }

      const cOk = Boolean(duel.scores.challenger);
      const oOk = Boolean(duel.scores.opponent);

      if (cOk && !oOk) {
        finalizeDuel("challenger");
      } else if (!cOk && oOk) {
        finalizeDuel("opponent");
      } else if (cOk && oOk && duel.round < 4) {
        duel.round++;
        duel.scores = { challenger: null, opponent: null };
        addLog(`⚖️ Égalité ! Mort subite (Manche ${duel.round}) !`, "system");
        drawDuelTurnCard("challenger");
      } else {
        finalizeDuel("none");
      }
    }, delayMs);
  }

  function finalizeDuel(winnerRole) {
    if (!room.duel) return;
    const duel = room.duel;
    const challenger = room.players.find((p) => p.id === duel.challengerId);
    const opponent = room.players.find((p) => p.id === duel.opponentId);
    const catName = room.categories[duel.categoryIndex]?.name || "Catégorie";

    let stolenWedge = false;
    let winnerName = null;
    let reason = "";

    if (winnerRole === "challenger") {
      winnerName = challenger.name;
      reason = `${challenger.name} remporte le duel face à ${opponent.name} !`;
      if (opponent.wedges[duel.categoryIndex] && !challenger.wedges[duel.categoryIndex]) {
        opponent.wedges[duel.categoryIndex] = false;
        challenger.wedges[duel.categoryIndex] = true;
        stolenWedge = true;
        addLog(`⚔️ ${challenger.name} bat ${opponent.name} et lui vole le camembert « ${catName} » !`, "system");
      } else {
        addLog(`⚔️ ${challenger.name} remporte le duel face à ${opponent.name} et rejoue !`, "system");
      }
    } else if (winnerRole === "opponent") {
      winnerName = opponent.name;
      reason = `${opponent.name} remporte le duel défensif et prend la main !`;
      addLog(`⚔️ ${opponent.name} remporte le duel défensif et prend la main !`, "system");
    } else {
      reason = duel.scores.challenger && duel.scores.opponent
        ? "Égalité parfaite après mort subite."
        : "Aucune bonne réponse — personne ne remporte le duel.";
      addLog(`⚔️ Duel nul (${catName}). Tour suivant.`, "system");
    }

    duel.result = {
      winnerRole,
      winnerId: winnerRole === "challenger" ? challenger.id : winnerRole === "opponent" ? opponent.id : null,
      winnerName,
      stolenWedge,
      categoryIndex: duel.categoryIndex,
      reason,
      info: duel.card?.info || ""
    };

    emit("duel_result", duel.result);
    broadcastState();

    clearTimeout(room.resolveDelayTimer);
    room.resolveDelayTimer = setTimeout(() => {
      room.resolveDelayTimer = null;
      if (room.phase !== "DUEL_CARD" || !room.duel) return;

      const cIdx = room.players.findIndex((p) => p.id === challenger.id);
      const oIdx = room.players.findIndex((p) => p.id === opponent.id);
      room.duel = null;
      room.lastRoll = null;
      room.reachable = [];
      room.phase = "ROLL";

      if (winnerRole === "challenger") {
        room.currentPlayerIndex = cIdx >= 0 ? cIdx : 0;
        room.notice = stolenWedge
          ? `Camembert « ${catName} » volé ! ${challenger.name} rejoue.`
          : `${challenger.name} gagne le duel et rejoue !`;
      } else if (winnerRole === "opponent") {
        room.currentPlayerIndex = oIdx >= 0 ? oIdx : 0;
        room.notice = `${opponent.name} gagne le duel et prend le tour !`;
      } else {
        room.currentPlayerIndex = ((cIdx >= 0 ? cIdx : 0) + 1) % room.players.length;
        room.notice = `Duel nul — au tour de ${activePlayer().name}.`;
      }

      broadcastState();
      scheduleBotIfNeeded();
    }, 2800);
  }

  // ============================================================
  // Dice & Movement
  // ============================================================

  function executeRoll() {
    if (room.phase !== "ROLL") return;
    const act = activePlayer();
    const value = Math.floor(Math.random() * 6) + 1;
    const reachable = computeReachableNodes(BOARD, act.nodeId, value);

    room.lastRoll = value;
    room.reachable = reachable;
    room.phase = "MOVE";
    room.notice = `${act.name} a fait ${value}.`;
    addLog(`🎲 ${act.name} lance le dé et obtient ${value}.`, "system");

    emit("dice_rolled", { playerId: act.id, value, reachable });
    broadcastState();
    scheduleBotIfNeeded();
  }

  function executeMove(nodeId) {
    if (room.phase !== "MOVE" || !room.reachable.includes(nodeId)) return false;
    const act = activePlayer();
    const fromNodeId = act.nodeId;
    const node = BOARD[nodeId];
    const pathNodes = findPath(BOARD, fromNodeId, nodeId, room.lastRoll);

    act.nodeId = nodeId;
    room.reachable = [];

    emit("pawn_moved", { playerId: act.id, fromNodeId, toNodeId: nodeId, path: pathNodes });

    if (node.type === "roll_again") {
      room.phase = "ROLL";
      room.notice = `Case Rejouer ! ${act.name} relance le dé.`;
      addLog(`↻ ${act.name} tombe sur une case Rejouer !`, "system");
      broadcastState();
      scheduleBotIfNeeded();
      return true;
    }

    if (node.type === "duel") {
      if (room.players.length < 2) {
        room.phase = "ROLL";
        room.notice = `Case Duel (solo) : ${act.name} relance le dé.`;
        broadcastState();
        scheduleBotIfNeeded();
        return true;
      }
      broadcastState();
      const hopDelay = Math.min(1150, Math.max(420, (pathNodes.length - 1) * 190));
      clearTimeout(room.botTimer);
      room.botTimer = setTimeout(() => {
        room.botTimer = null;
        if (room.phase === "MOVE" && act.nodeId === nodeId) {
          beginDuelSetup(act);
        }
      }, hopDelay);
      return true;
    }

    if (node.type === "center") {
      room.phase = "CHOOSE_CATEGORY";
      room.notice = wedgeCount(act) === 6
        ? `${act.name} est au centre pour la question finale !`
        : `${act.name} choisit une catégorie au centre.`;
      addLog(`⭐ ${act.name} rejoint le centre du plateau.`, "system");
      broadcastState();
      scheduleBotIfNeeded();
      return true;
    }

    broadcastState();
    const hopDelay = Math.min(1150, Math.max(420, (pathNodes.length - 1) * 190));
    clearTimeout(room.botTimer);
    room.botTimer = setTimeout(() => {
      room.botTimer = null;
      if (room.phase === "MOVE" && act.nodeId === nodeId) {
        startCardForCategory(node.colorIndex, { isHQ: Boolean(node.isHQ), isCenter: false });
      }
    }, hopDelay);
    return true;
  }

  // ============================================================
  // Bot AI
  // ============================================================

  function pickBestBotNode(bot, reachable) {
    let bestScore = -Infinity;
    let bestNodes = [];
    const hasAll = wedgeCount(bot) === 6;

    for (const id of reachable) {
      const node = BOARD[id];
      let score = Math.random() * 2;
      if (hasAll && node.type === "center") score += 100;
      else if (node.isHQ && !bot.wedges[node.colorIndex]) score += 50;
      else if (node.type === "duel") {
        const canSteal = room.players.some((p) => p.id !== bot.id && p.wedges.some((w, idx) => w && !bot.wedges[idx]));
        score += canSteal ? 24 : 10;
      } else if (node.type === "roll_again") score += 20;
      else if (node.isHQ) score += 6;
      else if (node.id.startsWith("spoke-")) score += 4;

      if (score > bestScore) {
        bestScore = score;
        bestNodes = [id];
      } else if (Math.abs(score - bestScore) < 0.01) {
        bestNodes.push(id);
      }
    }
    return bestNodes[Math.floor(Math.random() * bestNodes.length)];
  }

  function scheduleBotIfNeeded() {
    if (room.phase === "LOBBY" || room.phase === "VICTORY") return;

    if (room.phase === "ORDER_ROLL" && room.orderState && !room.orderState.summary) {
      const pid = room.orderState.candidates[room.orderState.currentIdx];
      const roller = room.players.find((p) => p.id === pid);
      if (roller && roller.isBot) {
        clearTimeout(room.botTimer);
        room.botTimer = setTimeout(() => {
          if (room.phase === "ORDER_ROLL" && room.orderState && !room.orderState.summary) {
            if (room.orderState.candidates[room.orderState.currentIdx] === roller.id) executeOrderRoll();
          }
        }, 950);
      }
      return;
    }

    const act = activePlayer();
    if (!act || !act.isBot) return;

    if (room.phase === "ROLL") {
      clearTimeout(room.botTimer);
      room.botTimer = setTimeout(() => {
        if (activePlayer()?.isBot && room.phase === "ROLL") executeRoll();
      }, 1150);
    } else if (room.phase === "MOVE" && room.reachable.length > 0) {
      clearTimeout(room.botTimer);
      room.botTimer = setTimeout(() => {
        if (activePlayer()?.isBot && room.phase === "MOVE" && room.reachable.length > 0) {
          const target = pickBestBotNode(act, room.reachable);
          if (target) executeMove(target);
        }
      }, 1350);
    } else if (room.phase === "DUEL_SETUP" && room.duel?.challengerId === act.id) {
      clearTimeout(room.botTimer);
      room.botTimer = setTimeout(() => {
        if (room.phase !== "DUEL_SETUP" || !room.duel || room.duel.challengerId !== act.id) return;
        const opps = room.players.filter((p) => p.id !== act.id);
        if (!opps.length) return;
        let chosenOpp = opps[Math.floor(Math.random() * opps.length)];
        let chosenCat = Math.floor(Math.random() * 6);
        for (const opp of opps) {
          const stealable = opp.wedges.map((w, i) => (w && !act.wedges[i] ? i : -1)).filter((i) => i >= 0);
          if (stealable.length > 0) {
            chosenOpp = opp;
            chosenCat = stealable[Math.floor(Math.random() * stealable.length)];
            break;
          }
        }
        startDuel(chosenOpp.id, chosenCat);
      }, 1250);
    } else if (room.phase === "CHOOSE_CATEGORY") {
      clearTimeout(room.botTimer);
      room.botTimer = setTimeout(() => {
        if (activePlayer()?.isBot && room.phase === "CHOOSE_CATEGORY") {
          const missing = act.wedges.map((w, i) => (w ? -1 : i)).filter((i) => i >= 0);
          const catIdx = missing.length > 0
            ? missing[Math.floor(Math.random() * missing.length)]
            : Math.floor(Math.random() * 6);
          startCardForCategory(catIdx, { isHQ: false, isCenter: true });
        }
      }, 1100);
    } else if (room.phase === "CARD" && room.activeCard && !room.activeCard.revealed) {
      clearTimeout(room.botTimer);
      room.botTimer = setTimeout(() => {
        if (activePlayer()?.isBot && room.phase === "CARD" && room.activeCard && !room.activeCard.revealed) {
          const card = room.activeCard;
          const isCorrect = Math.random() < 0.65;
          let chosenIndex = card.correctIndex;
          if (!isCorrect) {
            const wrongs = [0, 1, 2, 3].filter((i) => i !== card.correctIndex);
            chosenIndex = wrongs[Math.floor(Math.random() * wrongs.length)];
          }
          resolveActiveCard({ correct: isCorrect, chosenIndex });
        }
      }, 2200);
    }
  }

  // ============================================================
  // Action Dispatcher (called by Host tab OR incoming PeerJS msg)
  // ============================================================

  function handleAction(peerId, event, payload = {}, cb = null) {
    const reply = (res) => { if (typeof cb === "function") cb(res); };

    if (event === "join_room") {
      if (payload.token) {
        const existing = room.players.find((p) => p.token === payload.token && !p.isBot);
        if (existing) {
          existing.peerId = peerId;
          if (existing.id === room.hostId) {
            room.hostPeerId = peerId;
          }
          addLog(`${existing.name} s'est reconnecté.`, "system");
          reply({ ok: true, code: room.code, playerId: existing.id, token: existing.token, state: getState() });
          broadcastState();
          return;
        }
      }
      if (room.mode === "local") {
        reply({ ok: false, error: "Ce salon est en mode local." });
        return;
      }
      if (room.phase !== "LOBBY") {
        reply({ ok: false, error: "La partie a déjà commencé." });
        return;
      }

      const playerName = sanitizeText(payload.playerName, 20) || `Joueur ${room.players.length + 1}`;
      const color = isValidHexColor(payload.playerColor) ? payload.playerColor : nextAvailableColor();
      const audience = normalizeAudience(payload.audience);
      const playerId = makeId();
      const token = makeToken();

      room.players.push({
        id: playerId,
        token,
        peerId,
        name: playerName,
        color,
        audience,
        nodeId: "center",
        wedges: [false, false, false, false, false, false],
        isBot: false
      });

      addLog(`${playerName} (${audience === "kid" ? "Enfant" : "Adulte"}) a rejoint le salon.`, "system");
      reply({ ok: true, code: room.code, playerId, token, state: getState() });
      broadcastState();
      return;
    }

    if (event === "update_settings") {
      if (!isHost(peerId)) return;
      if (payload.answerMode === "qcm" || payload.answerMode === "oral") room.answerMode = payload.answerMode;
      if (payload.timerSeconds !== undefined && [0, 15, 25, 40].includes(Number(payload.timerSeconds))) {
        room.timerSeconds = Number(payload.timerSeconds);
      }
      if (Array.isArray(payload.categories) && payload.categories.length === 6) {
        room.categories = payload.categories.map((c, idx) => ({
          name: sanitizeText(c?.name, 26) || DEFAULT_CATEGORIES[idx].name,
          color: isValidHexColor(c?.color) ? c.color : DEFAULT_CATEGORIES[idx].color
        }));
      }
      broadcastState();
      return;
    }

    if (event === "update_player") {
      const caller = findPlayerByPeer(peerId);
      const targetId = payload.playerId || caller?.id;
      const player = room.players.find((p) => p.id === targetId);
      if (!player) return;
      const allowed = player.peerId === peerId || (room.mode === "local" && isHost(peerId)) || (player.isBot && isHost(peerId));
      if (!allowed) return;
      if (payload.name !== undefined) {
        const clean = sanitizeText(payload.name, 20);
        if (clean) player.name = clean;
      }
      if (isValidHexColor(payload.color)) player.color = payload.color;
      if (payload.audience === "adult" || payload.audience === "kid") {
        player.audience = payload.audience;
      }
      broadcastState();
      return;
    }

    if (event === "add_bot") {
      if (!isHost(peerId) || room.phase !== "LOBBY") return;
      const usedNames = new Set(room.players.map((p) => p.name));
      const botName = BOT_NAMES.find((n) => !usedNames.has(`Bot ${n}`)) || `Bot ${room.players.length + 1}`;
      room.players.push({
        id: makeId(),
        token: makeToken(),
        peerId: null,
        name: room.mode === "local" ? `Joueur ${room.players.length + 1}` : `Bot ${botName}`,
        color: nextAvailableColor(),
        audience: normalizeAudience(payload.audience),
        nodeId: "center",
        wedges: [false, false, false, false, false, false],
        isBot: room.mode !== "local"
      });
      addLog(`${room.players[room.players.length - 1].name} ajouté à la partie.`, "system");
      broadcastState();
      return;
    }

    if (event === "add_local_bot") {
      if (!isHost(peerId) || room.phase !== "LOBBY") return;
      const usedNames = new Set(room.players.map((p) => p.name));
      const botName = BOT_NAMES.find((n) => !usedNames.has(`Bot ${n}`)) || `Bot ${room.players.length + 1}`;
      room.players.push({
        id: makeId(),
        token: makeToken(),
        peerId: null,
        name: `Bot ${botName}`,
        color: nextAvailableColor(),
        audience: normalizeAudience(payload.audience),
        nodeId: "center",
        wedges: [false, false, false, false, false, false],
        isBot: true
      });
      addLog(`Bot ${botName} ajouté à la partie.`, "system");
      broadcastState();
      return;
    }

    if (event === "remove_player") {
      if (!isHost(peerId) || room.phase !== "LOBBY" || room.players.length <= 1) return;
      const idx = room.players.findIndex((p) => p.id === payload.playerId);
      if (idx === -1 || room.players[idx].id === room.hostId) return;
      const [removed] = room.players.splice(idx, 1);
      if (room.currentPlayerIndex >= room.players.length) room.currentPlayerIndex = 0;
      addLog(`${removed.name} a été retiré du salon.`, "system");
      broadcastState();
      return;
    }

    if (event === "start_game" || event === "restart_game") {
      if (!isHost(peerId)) return;
      clearTimers();
      room.players.forEach((p) => {
        p.nodeId = "center";
        p.wedges = [false, false, false, false, false, false];
      });
      room.usedQuestionIds.clear();
      beginOrderRoll(event === "start_game" ? `🎮 La partie commence (${room.players.length} joueurs) !` : "🔄 Nouvelle partie lancée !");
      return;
    }

    if (event === "roll_dice" || event === "roll_order_dice") {
      if (room.phase === "ORDER_ROLL" && room.orderState && !room.orderState.summary) {
        const pid = room.orderState.candidates[room.orderState.currentIdx];
        if (!canControlPlayer(pid, peerId)) return;
        executeOrderRoll();
        return;
      }
      if (!canControlActiveTurn(peerId)) return;
      executeRoll();
      return;
    }

    if (event === "move_pawn") {
      if (!canControlActiveTurn(peerId) || typeof payload.nodeId !== "string") return;
      executeMove(payload.nodeId);
      return;
    }

    if (event === "choose_category") {
      if (room.phase !== "CHOOSE_CATEGORY" || !canControlActiveTurn(peerId)) return;
      const catIdx = Number(payload.categoryIndex);
      if (!Number.isInteger(catIdx) || catIdx < 0 || catIdx > 5) return;
      startCardForCategory(catIdx, { isHQ: false, isCenter: true });
      return;
    }

    if (event === "submit_answer") {
      if (room.phase !== "CARD" || !room.activeCard || room.activeCard.revealed) return;
      if (room.activeCard.answerMode !== "qcm" || !canControlActiveTurn(peerId)) return;
      const choiceIndex = Number(payload.choiceIndex);
      if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex > 3) return;
      resolveActiveCard({ correct: choiceIndex === room.activeCard.correctIndex, chosenIndex: choiceIndex });
      return;
    }

    if (event === "reveal_oral") {
      if (room.phase !== "CARD" || !room.activeCard || room.activeCard.answerMode !== "oral") return;
      if (!canControlActiveTurn(peerId) && !isHost(peerId)) return;
      room.activeCard.revealed = true;
      broadcastState();
      return;
    }

    if (event === "resolve_oral") {
      if (room.phase !== "CARD" || !room.activeCard || room.activeCard.answerMode !== "oral") return;
      if (!canControlActiveTurn(peerId) && !isHost(peerId)) return;
      room.activeCard.revealed = false;
      resolveActiveCard({ correct: Boolean(payload.correct), chosenIndex: null });
      return;
    }

    if (event === "start_duel") {
      if (room.phase !== "DUEL_SETUP" || !room.duel) return;
      if (!canControlPlayer(room.duel.challengerId, peerId)) return;
      startDuel(payload.opponentId, Number(payload.categoryIndex));
      return;
    }

    if (event === "submit_duel_answer") {
      if (room.phase !== "DUEL_CARD" || !room.duel || room.duel.revealed || room.duel.answerMode !== "qcm") return;
      const currentId = room.duel.turn === "challenger" ? room.duel.challengerId : room.duel.opponentId;
      if (!canControlPlayer(currentId, peerId)) return;
      const choiceIndex = Number(payload.choiceIndex);
      if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex > 3) return;
      resolveDuelTurn({ correct: choiceIndex === room.duel.card.correctIndex, chosenIndex: choiceIndex });
      return;
    }

    if (event === "reveal_duel_oral") {
      if (room.phase !== "DUEL_CARD" || !room.duel || room.duel.answerMode !== "oral") return;
      const currentId = room.duel.turn === "challenger" ? room.duel.challengerId : room.duel.opponentId;
      if (!isHost(peerId) && !canControlPlayer(currentId, peerId)) return;
      room.duel.revealed = true;
      broadcastState();
      return;
    }

    if (event === "resolve_duel_oral") {
      if (room.phase !== "DUEL_CARD" || !room.duel || room.duel.answerMode !== "oral") return;
      const currentId = room.duel.turn === "challenger" ? room.duel.challengerId : room.duel.opponentId;
      if (!isHost(peerId) && !canControlPlayer(currentId, peerId)) return;
      room.duel.revealed = false;
      resolveDuelTurn({ correct: Boolean(payload.correct), chosenIndex: null });
      return;
    }

    if (event === "toggle_wedge") {
      if (!isHost(peerId)) return;
      const player = room.players.find((p) => p.id === payload.playerId);
      const catIdx = Number(payload.categoryIndex);
      if (!player || !Number.isInteger(catIdx) || catIdx < 0 || catIdx > 5) return;
      player.wedges[catIdx] = !player.wedges[catIdx];
      broadcastState();
      return;
    }

    if (event === "skip_turn") {
      if (!isHost(peerId) && !canControlActiveTurn(peerId)) return;
      if (room.phase === "LOBBY" || room.phase === "VICTORY") return;
      clearTimers();
      room.activeCard = null;
      room.orderState = null;
      room.duel = null;
      room.reachable = [];
      room.lastRoll = null;
      room.currentPlayerIndex = (room.currentPlayerIndex + 1) % room.players.length;
      room.phase = "ROLL";
      room.notice = `Tour passé — à ${activePlayer().name} de jouer.`;
      addLog(`⏭ Tour passé : à ${activePlayer().name}.`, "system");
      broadcastState();
      scheduleBotIfNeeded();
      return;
    }

    if (event === "return_to_lobby") {
      if (!isHost(peerId)) return;
      clearTimers();
      room.phase = "LOBBY";
      room.lastRoll = null;
      room.reachable = [];
      room.activeCard = null;
      room.orderState = null;
      room.duel = null;
      room.winnerId = null;
      room.notice = null;
      broadcastState();
      return;
    }

    if (event === "send_chat") {
      const text = sanitizeText(payload.text, 220);
      if (!text) return;
      const sender = findPlayerByPeer(peerId);
      addLog(text, "chat", sender ? sender.name : "Invité");
      broadcastState();
      return;
    }
  }

  function handlePeerDisconnect(peerId) {
    const p = findPlayerByPeer(peerId);
    if (!p) return;
    p.peerId = null;
    if (room.phase === "LOBBY" && p.id !== room.hostId) {
      room.players = room.players.filter((x) => x.id !== p.id);
    }
    addLog(`${p.name} s'est déconnecté.`, "system");
    broadcastState();
  }

  function canRejoin(token) {
    if (!token) return { valid: false };
    const existing = room.players.find((p) => p.token === token && !p.isBot);
    if (!existing) return { valid: false };
    return {
      valid: true,
      code: room.code,
      phase: room.phase,
      playerName: existing.name,
      playerCount: room.players.length
    };
  }

  addLog(room.mode === "local" ? "Partie locale créée." : `Salon ${room.code} créé par ${room.players[0].name}.`, "system");

  return {
    code: room.code,
    hostPlayerId,
    hostToken,
    getState,
    canRejoin,
    handleAction,
    handlePeerDisconnect,
    destroy: clearTimers
  };
}
