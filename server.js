import express from "express";
import http from "http";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { Server } from "socket.io";
import { createGameEngine, makeRoomCode } from "./js/engine.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;

export const app = express();
export const server = http.createServer(app);
export const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] }
});

app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }
  next();
});

app.use(express.static(__dirname));

const rooms = new Map(); // code -> { engine, sockets: Set<string>, cleanupTimer }

const GAME_EVENTS = [
  "update_settings",
  "update_player",
  "add_bot",
  "add_local_bot",
  "remove_player",
  "start_game",
  "restart_game",
  "roll_dice",
  "roll_order_dice",
  "move_pawn",
  "choose_category",
  "submit_answer",
  "reveal_oral",
  "resolve_oral",
  "start_duel",
  "submit_duel_answer",
  "reveal_duel_oral",
  "resolve_duel_oral",
  "toggle_wedge",
  "skip_turn",
  "return_to_lobby",
  "send_chat"
];

function normalizeCode(raw) {
  return String(raw || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
}

function uniqueRoomCode() {
  let code = makeRoomCode();
  while (rooms.has(code)) {
    code = makeRoomCode();
  }
  return code;
}

function scheduleCleanupIfEmpty(roomCode) {
  const entry = rooms.get(roomCode);
  if (!entry || entry.sockets.size > 0) return;
  clearTimeout(entry.cleanupTimer);
  entry.cleanupTimer = setTimeout(() => {
    const check = rooms.get(roomCode);
    if (check && check.sockets.size === 0) {
      check.engine.destroy();
      rooms.delete(roomCode);
    }
  }, 10 * 60 * 1000);
}

app.get("/health", (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

app.get("/api/session", (req, res) => {
  const code = normalizeCode(req.query.code);
  const token = typeof req.query.token === "string" ? req.query.token.trim() : "";
  const entry = rooms.get(code);
  if (!entry || !token) {
    res.json({ valid: false });
    return;
  }
  res.json(entry.engine.canRejoin(token));
});

io.on("connection", (socket) => {
  let joinedCode = null;

  function detachFromCurrentRoom({ immediateCleanup = false } = {}) {
    if (!joinedCode) return;
    const code = joinedCode;
    const entry = rooms.get(code);
    socket.leave(code);
    joinedCode = null;
    if (!entry) return;
    entry.sockets.delete(socket.id);
    entry.engine.handlePeerDisconnect(socket.id);
    if (immediateCleanup && entry.sockets.size === 0) {
      clearTimeout(entry.cleanupTimer);
      entry.engine.destroy();
      rooms.delete(code);
    } else {
      scheduleCleanupIfEmpty(code);
    }
  }

  socket.on("create_room", (payload = {}, cb) => {
    try {
      detachFromCurrentRoom();
      const code = uniqueRoomCode();
      const engine = createGameEngine({
        code,
        mode: "online",
        hostPeerId: socket.id,
        hostName: payload.playerName,
        hostColor: payload.playerColor,
        hostAudience: payload.audience || "adult",
        onBroadcast: (event, data) => {
          io.to(code).emit(event, data);
        }
      });

      rooms.set(code, {
        engine,
        sockets: new Set([socket.id]),
        cleanupTimer: null
      });
      joinedCode = code;
      socket.join(code);

      if (typeof cb === "function") {
        cb({
          ok: true,
          code,
          playerId: engine.hostPlayerId,
          token: engine.hostToken,
          state: engine.getState()
        });
      }
    } catch (err) {
      if (typeof cb === "function") {
        cb({ ok: false, error: err?.message || "Impossible de créer le salon." });
      }
    }
  });

  socket.on("join_room", (payload = {}, cb) => {
    try {
      const code = normalizeCode(payload.code);
      const entry = rooms.get(code);
      if (!entry) {
        if (typeof cb === "function") {
          cb({ ok: false, error: "Salon introuvable. Vérifiez le code." });
        }
        return;
      }

      if (joinedCode && joinedCode !== code) {
        detachFromCurrentRoom();
      }

      clearTimeout(entry.cleanupTimer);
      entry.cleanupTimer = null;

      entry.engine.handleAction(socket.id, "join_room", { ...payload, code }, (res) => {
        if (res && res.ok) {
          entry.sockets.add(socket.id);
          joinedCode = code;
          socket.join(code);
        }
        if (typeof cb === "function") cb(res);
      });
    } catch (err) {
      if (typeof cb === "function") {
        cb({ ok: false, error: err?.message || "Impossible de rejoindre le salon." });
      }
    }
  });

  for (const eventName of GAME_EVENTS) {
    socket.on(eventName, (payload = {}, cb) => {
      if (!joinedCode) return;
      const entry = rooms.get(joinedCode);
      if (!entry) return;
      entry.engine.handleAction(socket.id, eventName, payload, cb);
    });
  }

  socket.on("leave_room", () => {
    detachFromCurrentRoom({ immediateCleanup: true });
  });

  socket.on("disconnect", () => {
    detachFromCurrentRoom();
  });
});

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
    console.log(`\n🎲 Trivial Pursuit serveur démarré !`);
    console.log(`   Local  : http://localhost:${PORT}`);
    for (const lan of getLanUrls(PORT)) {
      console.log(`   Réseau : ${lan}`);
    }
    console.log("");
  });
}
