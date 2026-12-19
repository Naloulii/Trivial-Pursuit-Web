import express from "express";
import http from "http";
import os from "os";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { Server } from "socket.io";
import {
  DEFAULT_CATEGORIES,
  DEFAULT_PLAYER_COLORS,
  createBoardGraph,
  computeReachableNodes,
  findPath
} from "./shared/board.js";
import { drawQuestion } from "./data/questions.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const BOARD = createBoardGraph();

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" }
});

// Static routes
app.use(express.static(path.join(__dirname, "public")));
app.use("/shared", express.static(path.join(__dirname, "shared")));
app.use("/vendor/three", express.static(path.join(__dirname, "node_modules", "three")));

app.get("/health", (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

// ============================================================
// Room Storage & Helpers
// ============================================================

const rooms = new Map();
const BOT_NAMES = ["Atlas", "Nova", "Orphée", "Zéphyr", "Lumi", "Orion"];

function makeRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  do {
    code = Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
  } while (rooms.has(code));
  return code;
}

function makeToken() {
  return crypto.randomBytes(12).toString("hex");
}

function sanitizeText(str, maxLen = 28) {
  if (typeof str !== "string") return "";
  return str.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function isValidHexColor(str) {
  return typeof str === "string" && /^#[0-9a-fA-F]{6}$/.test(str);
}

function nextAvailableColor(room) {
  const used = new Set(room.players.map((p) => p.color.toLowerCase()));
  return (
    DEFAULT_PLAYER_COLORS.find((c) => !used.has(c.toLowerCase())) ||
    DEFAULT_PLAYER_COLORS[room.players.length % DEFAULT_PLAYER_COLORS.length]
  );
}

function wedgeCount(player) {
  return player.wedges.filter(Boolean).length;
}

function addLog(room, text, type = "system", sender = null) {
  room.chatLog.push({
    id: crypto.randomUUID(),
    type,
    sender,
    text,
    ts: Date.now()
  });
  if (room.chatLog.length > 80) {
    room.chatLog.splice(0, room.chatLog.length - 80);
  }
}

function clearRoomTimers(room) {
  if (room.cardTimer) {
    clearTimeout(room.cardTimer);
    room.cardTimer = null;
  }
  if (room.botTimer) {
    clearTimeout(room.botTimer);
    room.botTimer = null;
  }
  if (room.resolveDelayTimer) {
    clearTimeout(room.resolveDelayTimer);
    room.resolveDelayTimer = null;
  }
}

function serializeCard(card) {
  if (!card) return null;
  return {
    id: card.id,
    categoryIndex: card.categoryIndex,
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

function serializeState(room) {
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
      nodeId: p.nodeId,
      wedges: [...p.wedges],
      isBot: p.isBot,
      connected: p.isBot ? true : Boolean(p.socketId)
    })),
    currentPlayerIndex: room.currentPlayerIndex,
    phase: room.phase, // LOBBY | ROLL | MOVE | CHOOSE_CATEGORY | CARD | VICTORY
    lastRoll: room.lastRoll,
    reachable: [...room.reachable],
    activeCard: serializeCard(room.activeCard),
    winnerId: room.winnerId,
    notice: room.notice,
    chatLog: room.chatLog.slice(-50)
  };
}

function broadcastState(room) {
  io.to(room.code).emit("state_update", serializeState(room));
}

function findPlayerBySocket(room, socketId) {
  return room.players.find((p) => p.socketId === socketId) || null;
}

function activePlayer(room) {
  return room.players[room.currentPlayerIndex] || null;
}

function canControlActiveTurn(room, socketId) {
  const act = activePlayer(room);
  if (!act || act.isBot) return false;
  if (room.mode === "local") {
    return room.hostSocketId === socketId;
  }
  return act.socketId === socketId;
}

function isHost(room, socketId) {
  return room.hostSocketId === socketId;
}

// ============================================================
// Authoritative Game Transitions
// ============================================================

function startCardForCategory(room, categoryIndex, { isHQ = false, isCenter = false } = {}) {
  clearTimeout(room.cardTimer);
  room.cardTimer = null;

  const act = activePlayer(room);
  const isFinal = isCenter && wedgeCount(act) === 6;
  const drawn = drawQuestion(categoryIndex, room.usedQuestionIds);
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

  io.to(room.code).emit("card_drawn", serializeCard(room.activeCard));
  broadcastState(room);

  if (durationSeconds > 0 && !act.isBot) {
    room.cardTimer = setTimeout(() => {
      if (room.phase === "CARD" && room.activeCard && !room.activeCard.revealed) {
        resolveActiveCard(room, { correct: false, chosenIndex: null, timedOut: true });
      }
    }, durationSeconds * 1000 + 250);
  }

  scheduleBotIfNeeded(room);
}

function resolveActiveCard(room, { correct, chosenIndex = null, timedOut = false }) {
  if (room.phase !== "CARD" || !room.activeCard || room.activeCard.revealed) return;

  clearTimeout(room.cardTimer);
  room.cardTimer = null;

  const act = activePlayer(room);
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
      addLog(room, `🏆 ${act.name} remporte la partie avec la question finale (${catName}) !`, "system");
    } else if (card.isHQ && !act.wedges[card.categoryIndex]) {
      act.wedges[card.categoryIndex] = true;
      gainedWedge = true;
      addLog(room, `★ ${act.name} gagne le camembert « ${catName} » et rejoue !`, "system");
    } else {
      addLog(room, `✓ Bonne réponse de ${act.name} (${catName}) ! Il rejoue.`, "system");
    }
  } else if (timedOut) {
    addLog(room, `⏱ Temps écoulé pour ${act.name} (${catName}). Tour suivant.`, "system");
  } else {
    addLog(room, `✕ Mauvaise réponse de ${act.name} (${catName}). Tour suivant.`, "system");
  }

  const payload = {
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
  };

  io.to(room.code).emit("answer_result", payload);
  broadcastState(room);

  // Brief pause so players see the card reveal & explanation before moving on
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
      const next = activePlayer(room);
      room.notice = `Au tour de ${next.name}.`;
    }

    broadcastState(room);
    scheduleBotIfNeeded(room);
  }, delayMs);
}

function executeRoll(room) {
  if (room.phase !== "ROLL") return;
  const act = activePlayer(room);
  const value = Math.floor(Math.random() * 6) + 1;
  const reachable = computeReachableNodes(BOARD, act.nodeId, value);

  room.lastRoll = value;
  room.reachable = reachable;
  room.phase = "MOVE";
  room.notice = `${act.name} a fait ${value}.`;
  addLog(room, `🎲 ${act.name} lance le dé et obtient ${value}.`, "system");

  io.to(room.code).emit("dice_rolled", {
    playerId: act.id,
    value,
    reachable
  });
  broadcastState(room);
  scheduleBotIfNeeded(room);
}

function executeMove(room, nodeId) {
  if (room.phase !== "MOVE") return false;
  if (!room.reachable.includes(nodeId)) return false;

  const act = activePlayer(room);
  const fromNodeId = act.nodeId;
  const node = BOARD[nodeId];
  const pathNodes = findPath(BOARD, fromNodeId, nodeId, room.lastRoll);

  act.nodeId = nodeId;
  room.reachable = [];

  io.to(room.code).emit("pawn_moved", {
    playerId: act.id,
    fromNodeId,
    toNodeId: nodeId,
    path: pathNodes
  });

  if (node.type === "roll_again") {
    room.phase = "ROLL";
    room.notice = `Case Rejouer ! ${act.name} relance le dé.`;
    addLog(room, `↻ ${act.name} tombe sur une case Rejouer !`, "system");
    broadcastState(room);
    scheduleBotIfNeeded(room);
    return true;
  }

  if (node.type === "center") {
    room.phase = "CHOOSE_CATEGORY";
    room.notice = wedgeCount(act) === 6
      ? `${act.name} est au centre pour la question finale !`
      : `${act.name} choisit une catégorie au centre.`;
    addLog(room, `⭐ ${act.name} rejoint le centre du plateau.`, "system");
    broadcastState(room);
    scheduleBotIfNeeded(room);
    return true;
  }

  // Colored or HQ space -> wait briefly for hop animation then draw card
  broadcastState(room);
  const hopDelay = Math.min(1150, Math.max(420, (pathNodes.length - 1) * 190));
  clearTimeout(room.botTimer);
  room.botTimer = setTimeout(() => {
    room.botTimer = null;
    if (room.phase === "MOVE" && act.nodeId === nodeId) {
      startCardForCategory(room, node.colorIndex, { isHQ: Boolean(node.isHQ), isCenter: false });
    }
  }, hopDelay);

  // Set phase guard? Keep phase MOVE until hop ends, but disable duplicate moves via empty reachable.
  return true;
}

// ============================================================
// Bot AI Runner
// ============================================================

function pickBestBotNode(room, bot, reachable) {
  if (reachable.length === 0) return null;
  const hasAll = wedgeCount(bot) === 6;

  let bestScore = -Infinity;
  let bestNodes = [];

  for (const id of reachable) {
    const node = BOARD[id];
    let score = Math.random() * 2;
    if (hasAll && node.type === "center") {
      score += 100;
    } else if (node.isHQ && !bot.wedges[node.colorIndex]) {
      score += 50;
    } else if (node.type === "roll_again") {
      score += 20;
    } else if (node.isHQ) {
      score += 6;
    } else if (node.id.startsWith("spoke-")) {
      score += 4;
    }
    if (score > bestScore) {
      bestScore = score;
      bestNodes = [id];
    } else if (Math.abs(score - bestScore) < 0.01) {
      bestNodes.push(id);
    }
  }

  return bestNodes[Math.floor(Math.random() * bestNodes.length)];
}

function scheduleBotIfNeeded(room) {
  const act = activePlayer(room);
  if (!act || !act.isBot) return;
  if (room.phase === "LOBBY" || room.phase === "VICTORY") return;

  if (room.phase === "ROLL") {
    clearTimeout(room.botTimer);
    room.botTimer = setTimeout(() => {
      if (activePlayer(room)?.isBot && room.phase === "ROLL") {
        executeRoll(room);
      }
    }, 1150);
  } else if (room.phase === "MOVE" && room.reachable.length > 0) {
    clearTimeout(room.botTimer);
    room.botTimer = setTimeout(() => {
      if (activePlayer(room)?.isBot && room.phase === "MOVE" && room.reachable.length > 0) {
        const target = pickBestBotNode(room, act, room.reachable);
        if (target) executeMove(room, target);
      }
    }, 1350);
  } else if (room.phase === "CHOOSE_CATEGORY") {
    clearTimeout(room.botTimer);
    room.botTimer = setTimeout(() => {
      if (activePlayer(room)?.isBot && room.phase === "CHOOSE_CATEGORY") {
        const missing = act.wedges.map((w, i) => (w ? -1 : i)).filter((i) => i >= 0);
        const catIdx = missing.length > 0
          ? missing[Math.floor(Math.random() * missing.length)]
          : Math.floor(Math.random() * 6);
        startCardForCategory(room, catIdx, { isHQ: false, isCenter: true });
      }
    }, 1100);
  } else if (room.phase === "CARD" && room.activeCard && !room.activeCard.revealed) {
    clearTimeout(room.botTimer);
    room.botTimer = setTimeout(() => {
      if (activePlayer(room)?.isBot && room.phase === "CARD" && room.activeCard && !room.activeCard.revealed) {
        const card = room.activeCard;
        const isCorrect = Math.random() < 0.65;
        let chosenIndex = card.correctIndex;
        if (!isCorrect) {
          const wrongs = [0, 1, 2, 3].filter((i) => i !== card.correctIndex);
          chosenIndex = wrongs[Math.floor(Math.random() * wrongs.length)];
        }
        resolveActiveCard(room, { correct: isCorrect, chosenIndex });
      }
    }, 2200);
  }
}

// ============================================================
// Socket.IO Event Handlers
// ============================================================

io.on("connection", (socket) => {
  let joinedRoomCode = null;
  let joinedPlayerId = null;

  function currentRoom() {
    return joinedRoomCode ? rooms.get(joinedRoomCode) : null;
  }

  socket.on("create_room", (payload = {}, cb) => {
    try {
      const mode = payload.mode === "local" ? "local" : "online";
      const playerName = sanitizeText(payload.playerName, 20) || "Joueur 1";
      const playerColor = isValidHexColor(payload.playerColor)
        ? payload.playerColor
        : DEFAULT_PLAYER_COLORS[0];

      const code = makeRoomCode();
      const playerId = crypto.randomUUID();
      const token = makeToken();

      const room = {
        code,
        hostId: playerId,
        hostSocketId: socket.id,
        mode,
        answerMode: "qcm",
        timerSeconds: 25,
        categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
        players: [
          {
            id: playerId,
            token,
            socketId: socket.id,
            name: playerName,
            color: playerColor,
            nodeId: "center",
            wedges: [false, false, false, false, false, false],
            isBot: false
          }
        ],
        currentPlayerIndex: 0,
        phase: "LOBBY",
        lastRoll: null,
        reachable: [],
        activeCard: null,
        usedQuestionIds: new Set(),
        winnerId: null,
        notice: null,
        chatLog: [],
        cardTimer: null,
        botTimer: null,
        resolveDelayTimer: null
      };

      if (mode === "local") {
        room.players.push({
          id: crypto.randomUUID(),
          token: makeToken(),
          socketId: null,
          name: "Joueur 2",
          color: DEFAULT_PLAYER_COLORS[1],
          nodeId: "center",
          wedges: [false, false, false, false, false, false],
          isBot: false
        });
      }

      rooms.set(code, room);
      joinedRoomCode = code;
      joinedPlayerId = playerId;
      socket.join(code);

      addLog(room, mode === "local" ? "Partie locale créée." : `Salon ${code} créé par ${playerName}.`, "system");
      if (typeof cb === "function") {
        cb({ ok: true, code, playerId, token, state: serializeState(room) });
      }
      broadcastState(room);
    } catch (err) {
      if (typeof cb === "function") cb({ ok: false, error: err.message });
    }
  });

  socket.on("join_room", (payload = {}, cb) => {
    try {
      const code = sanitizeText(payload.code, 10).toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        if (typeof cb === "function") cb({ ok: false, error: "Salon introuvable. Vérifiez le code." });
        return;
      }

      // Attempt reconnection via token
      if (payload.token) {
        const existing = room.players.find((p) => p.token === payload.token && !p.isBot);
        if (existing) {
          existing.socketId = socket.id;
          if (room.hostId === existing.id) {
            room.hostSocketId = socket.id;
          }
          joinedRoomCode = code;
          joinedPlayerId = existing.id;
          socket.join(code);
          addLog(room, `${existing.name} s'est reconnecté.`, "system");
          if (typeof cb === "function") {
            cb({ ok: true, code, playerId: existing.id, token: existing.token, state: serializeState(room) });
          }
          broadcastState(room);
          return;
        }
      }

      if (room.mode === "local") {
        if (typeof cb === "function") cb({ ok: false, error: "Ce salon est en mode local." });
        return;
      }

      if (room.phase !== "LOBBY") {
        if (typeof cb === "function") cb({ ok: false, error: "La partie a déjà commencé." });
        return;
      }

      if (room.players.length >= 6) {
        if (typeof cb === "function") cb({ ok: false, error: "Ce salon est complet (6 joueurs max)." });
        return;
      }

      const playerName = sanitizeText(payload.playerName, 20) || `Joueur ${room.players.length + 1}`;
      const requestedColor = isValidHexColor(payload.playerColor) ? payload.playerColor : null;
      const color = requestedColor || nextAvailableColor(room);
      const playerId = crypto.randomUUID();
      const token = makeToken();

      room.players.push({
        id: playerId,
        token,
        socketId: socket.id,
        name: playerName,
        color,
        nodeId: "center",
        wedges: [false, false, false, false, false, false],
        isBot: false
      });

      joinedRoomCode = code;
      joinedPlayerId = playerId;
      socket.join(code);

      addLog(room, `${playerName} a rejoint le salon.`, "system");
      if (typeof cb === "function") {
        cb({ ok: true, code, playerId, token, state: serializeState(room) });
      }
      broadcastState(room);
    } catch (err) {
      if (typeof cb === "function") cb({ ok: false, error: err.message });
    }
  });

  socket.on("update_settings", (payload = {}) => {
    const room = currentRoom();
    if (!room || !isHost(room, socket.id)) return;

    if (payload.answerMode === "qcm" || payload.answerMode === "oral") {
      room.answerMode = payload.answerMode;
    }
    if (payload.timerSeconds !== undefined) {
      const allowed = [0, 15, 25, 40];
      const num = Number(payload.timerSeconds);
      if (allowed.includes(num)) room.timerSeconds = num;
    }
    if (Array.isArray(payload.categories) && payload.categories.length === 6) {
      room.categories = payload.categories.map((c, idx) => ({
        name: sanitizeText(c?.name, 26) || DEFAULT_CATEGORIES[idx].name,
        color: isValidHexColor(c?.color) ? c.color : DEFAULT_CATEGORIES[idx].color
      }));
    }

    broadcastState(room);
  });

  socket.on("update_player", (payload = {}) => {
    const room = currentRoom();
    if (!room) return;

    const targetId = payload.playerId || joinedPlayerId;
    const player = room.players.find((p) => p.id === targetId);
    if (!player) return;

    const allowed =
      player.id === joinedPlayerId ||
      (room.mode === "local" && isHost(room, socket.id)) ||
      (player.isBot && isHost(room, socket.id));
    if (!allowed) return;

    if (payload.name !== undefined) {
      const clean = sanitizeText(payload.name, 20);
      if (clean) player.name = clean;
    }
    if (isValidHexColor(payload.color)) {
      player.color = payload.color;
    }

    broadcastState(room);
  });

  socket.on("add_bot", () => {
    const room = currentRoom();
    if (!room || !isHost(room, socket.id) || room.phase !== "LOBBY") return;
    if (room.players.length >= 6) return;

    const usedNames = new Set(room.players.map((p) => p.name));
    const botName = BOT_NAMES.find((n) => !usedNames.has(`Bot ${n}`)) || `Bot ${room.players.length + 1}`;
    room.players.push({
      id: crypto.randomUUID(),
      token: makeToken(),
      socketId: null,
      name: room.mode === "local" ? `Joueur ${room.players.length + 1}` : `Bot ${botName}`,
      color: nextAvailableColor(room),
      nodeId: "center",
      wedges: [false, false, false, false, false, false],
      isBot: room.mode !== "local"
    });

    addLog(room, `${room.players[room.players.length - 1].name} ajouté à la partie.`, "system");
    broadcastState(room);
  });

  socket.on("add_local_bot", () => {
    const room = currentRoom();
    if (!room || !isHost(room, socket.id) || room.phase !== "LOBBY") return;
    if (room.players.length >= 6) return;

    const usedNames = new Set(room.players.map((p) => p.name));
    const botName = BOT_NAMES.find((n) => !usedNames.has(`Bot ${n}`)) || `Bot ${room.players.length + 1}`;
    room.players.push({
      id: crypto.randomUUID(),
      token: makeToken(),
      socketId: null,
      name: `Bot ${botName}`,
      color: nextAvailableColor(room),
      nodeId: "center",
      wedges: [false, false, false, false, false, false],
      isBot: true
    });

    addLog(room, `Bot ${botName} ajouté à la partie.`, "system");
    broadcastState(room);
  });

  socket.on("remove_player", (payload = {}) => {
    const room = currentRoom();
    if (!room || !isHost(room, socket.id) || room.phase !== "LOBBY") return;
    if (room.players.length <= 1) return;

    const idx = room.players.findIndex((p) => p.id === payload.playerId);
    if (idx === -1 || room.players[idx].id === room.hostId) return;

    const [removed] = room.players.splice(idx, 1);
    if (room.currentPlayerIndex >= room.players.length) room.currentPlayerIndex = 0;
    addLog(room, `${removed.name} a été retiré du salon.`, "system");
    broadcastState(room);
  });

  socket.on("start_game", () => {
    const room = currentRoom();
    if (!room || !isHost(room, socket.id)) return;
    if (room.players.length < 1) return;

    clearRoomTimers(room);
    room.players.forEach((p) => {
      p.nodeId = "center";
      p.wedges = [false, false, false, false, false, false];
    });
    room.currentPlayerIndex = 0;
    room.phase = "ROLL";
    room.lastRoll = null;
    room.reachable = [];
    room.activeCard = null;
    room.winnerId = null;
    room.usedQuestionIds.clear();
    room.notice = `La partie commence ! À ${room.players[0].name} de jouer.`;
    addLog(room, `🎮 La partie commence (${room.players.length} joueurs) !`, "system");

    broadcastState(room);
    scheduleBotIfNeeded(room);
  });

  socket.on("roll_dice", () => {
    const room = currentRoom();
    if (!room || !canControlActiveTurn(room, socket.id)) return;
    executeRoll(room);
  });

  socket.on("move_pawn", (payload = {}) => {
    const room = currentRoom();
    if (!room || !canControlActiveTurn(room, socket.id)) return;
    if (typeof payload.nodeId !== "string") return;
    executeMove(room, payload.nodeId);
  });

  socket.on("choose_category", (payload = {}) => {
    const room = currentRoom();
    if (!room || room.phase !== "CHOOSE_CATEGORY" || !canControlActiveTurn(room, socket.id)) return;
    const catIdx = Number(payload.categoryIndex);
    if (!Number.isInteger(catIdx) || catIdx < 0 || catIdx > 5) return;
    startCardForCategory(room, catIdx, { isHQ: false, isCenter: true });
  });

  socket.on("submit_answer", (payload = {}) => {
    const room = currentRoom();
    if (!room || room.phase !== "CARD" || !room.activeCard || room.activeCard.revealed) return;
    if (room.activeCard.answerMode !== "qcm") return;
    if (!canControlActiveTurn(room, socket.id)) return;

    const choiceIndex = Number(payload.choiceIndex);
    if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex > 3) return;
    const isCorrect = choiceIndex === room.activeCard.correctIndex;
    resolveActiveCard(room, { correct: isCorrect, chosenIndex: choiceIndex });
  });

  socket.on("reveal_oral", () => {
    const room = currentRoom();
    if (!room || room.phase !== "CARD" || !room.activeCard) return;
    if (room.activeCard.answerMode !== "oral") return;
    if (!canControlActiveTurn(room, socket.id) && !isHost(room, socket.id)) return;

    room.activeCard.revealed = true;
    broadcastState(room);
  });

  socket.on("resolve_oral", (payload = {}) => {
    const room = currentRoom();
    if (!room || room.phase !== "CARD" || !room.activeCard) return;
    if (room.activeCard.answerMode !== "oral") return;
    if (!canControlActiveTurn(room, socket.id) && !isHost(room, socket.id)) return;

    // For oral mode, allow resolving even if reveal_oral was already triggered
    room.activeCard.revealed = false;
    resolveActiveCard(room, { correct: Boolean(payload.correct), chosenIndex: null });
  });

  socket.on("toggle_wedge", (payload = {}) => {
    const room = currentRoom();
    if (!room) return;
    if (!isHost(room, socket.id)) return;
    const player = room.players.find((p) => p.id === payload.playerId);
    const catIdx = Number(payload.categoryIndex);
    if (!player || !Number.isInteger(catIdx) || catIdx < 0 || catIdx > 5) return;
    player.wedges[catIdx] = !player.wedges[catIdx];
    broadcastState(room);
  });

  socket.on("skip_turn", () => {
    const room = currentRoom();
    if (!room || (!isHost(room, socket.id) && !canControlActiveTurn(room, socket.id))) return;
    if (room.phase === "LOBBY" || room.phase === "VICTORY") return;
    clearRoomTimers(room);
    room.activeCard = null;
    room.reachable = [];
    room.lastRoll = null;
    room.currentPlayerIndex = (room.currentPlayerIndex + 1) % room.players.length;
    room.phase = "ROLL";
    const next = activePlayer(room);
    room.notice = `Tour passé — à ${next.name} de jouer.`;
    addLog(room, `⏭ Tour passé : à ${next.name}.`, "system");
    broadcastState(room);
    scheduleBotIfNeeded(room);
  });

  socket.on("restart_game", () => {
    const room = currentRoom();
    if (!room || !isHost(room, socket.id)) return;
    clearRoomTimers(room);
    room.players.forEach((p) => {
      p.nodeId = "center";
      p.wedges = [false, false, false, false, false, false];
    });
    room.currentPlayerIndex = 0;
    room.phase = "ROLL";
    room.lastRoll = null;
    room.reachable = [];
    room.activeCard = null;
    room.winnerId = null;
    room.usedQuestionIds.clear();
    room.notice = `Nouvelle manche ! À ${room.players[0].name} de jouer.`;
    addLog(room, "🔄 Nouvelle partie lancée.", "system");
    broadcastState(room);
    scheduleBotIfNeeded(room);
  });

  socket.on("return_to_lobby", () => {
    const room = currentRoom();
    if (!room || !isHost(room, socket.id)) return;
    clearRoomTimers(room);
    room.phase = "LOBBY";
    room.lastRoll = null;
    room.reachable = [];
    room.activeCard = null;
    room.winnerId = null;
    room.notice = null;
    broadcastState(room);
  });

  socket.on("send_chat", (payload = {}) => {
    const room = currentRoom();
    if (!room) return;
    const text = sanitizeText(payload.text, 220);
    if (!text) return;
    const sender = findPlayerBySocket(room, socket.id);
    addLog(room, text, "chat", sender ? sender.name : "Invité");
    broadcastState(room);
  });

  socket.on("leave_room", () => {
    if (!joinedRoomCode) return;
    const room = rooms.get(joinedRoomCode);
    if (room) {
      const p = findPlayerBySocket(room, socket.id);
      if (p) {
        p.socketId = null;
        if (room.phase === "LOBBY" && p.id !== room.hostId) {
          room.players = room.players.filter((x) => x.id !== p.id);
        }
        addLog(room, `${p.name} a quitté le salon.`, "system");
        broadcastState(room);
      }
      // Clean up empty rooms after leaving
      if (!room.players.some((pl) => pl.socketId)) {
        clearRoomTimers(room);
        rooms.delete(room.code);
      }
    }
    socket.leave(joinedRoomCode);
    joinedRoomCode = null;
    joinedPlayerId = null;
  });

  socket.on("disconnect", () => {
    const room = currentRoom();
    if (!room) return;
    const p = findPlayerBySocket(room, socket.id);
    if (p) {
      p.socketId = null;
      addLog(room, `${p.name} s'est déconnecté.`, "system");

      // Reassign host if another human player is connected
      if (room.hostSocketId === socket.id) {
        const nextHuman = room.players.find((pl) => !pl.isBot && pl.socketId);
        if (nextHuman) {
          room.hostId = nextHuman.id;
          room.hostSocketId = nextHuman.socketId;
          addLog(room, `${nextHuman.name} devient l'hôte du salon.`, "system");
        }
      }
      broadcastState(room);
    }

    // Remove abandoned rooms after 5 minutes if nobody reconnects
    if (!room.players.some((pl) => pl.socketId)) {
      setTimeout(() => {
        const check = rooms.get(room.code);
        if (check && !check.players.some((pl) => pl.socketId)) {
          clearRoomTimers(check);
          rooms.delete(check.code);
        }
      }, 5 * 60 * 1000);
    }
  });
});

// ============================================================
// Startup & Network URLs
// ============================================================

function getLanUrls(port) {
  const urls = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === "IPv4" && !net.internal) {
        urls.push(`http://${net.address}:${port}`);
      }
    }
  }
  return urls;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`\n🎲 Trivial Pursuit 3D démarré !`);
    console.log(`   Local   : http://localhost:${PORT}`);
    for (const lan of getLanUrls(PORT)) {
      console.log(`   Réseau  : ${lan}`);
    }
    console.log("");
  });
}

export { app, server, io, rooms };
