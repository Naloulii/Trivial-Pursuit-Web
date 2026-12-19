// Socket.IO (Render/Node server) + Local in-memory transport with a unified API.
import { createGameEngine, makeRoomCode } from "./engine.js";

const SERVER_EVENTS = [
  "state_update",
  "dice_rolled",
  "pawn_moved",
  "answer_result",
  "duel_result"
];

export function createNetClient() {
  const listeners = new Map();
  let mode = "none"; // "none" | "local" | "online"
  let engine = null;
  let ioSocket = null;

  function trigger(event, data) {
    const list = listeners.get(event);
    if (!list) return;
    for (const fn of list) {
      try {
        fn(data);
      } catch (err) {
        console.error(`[net] error in listener for ${event}:`, err);
      }
    }
  }

  function on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, []);
    listeners.get(event).push(fn);
  }

  function ensureSocket() {
    if (ioSocket) return ioSocket;
    if (typeof globalThis.io !== "function") {
      throw new Error("Serveur de jeu indisponible. Ouvrez le jeu depuis l'adresse Render.");
    }

    const params = new URLSearchParams(window.location.search);
    const serverOverride = params.get("server");
    const targetUrl = serverOverride || window.location.origin;

    ioSocket = globalThis.io(targetUrl, {
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000
    });

    for (const ev of SERVER_EVENTS) {
      ioSocket.on(ev, (data) => trigger(ev, data));
    }

    ioSocket.on("connect", () => trigger("connect"));

    return ioSocket;
  }

  function destroyActive() {
    if (engine) {
      engine.destroy();
      engine = null;
    }
    mode = "none";
  }

  function startLocalRoom(payload, cb) {
    destroyActive();
    mode = "local";
    const code = makeRoomCode();
    engine = createGameEngine({
      code,
      mode: "local",
      hostPeerId: "host",
      hostName: payload.playerName,
      hostColor: payload.playerColor,
      hostAudience: payload.audience || "adult",
      onBroadcast: (event, data) => trigger(event, data)
    });
    cb?.({
      ok: true,
      code,
      playerId: engine.hostPlayerId,
      token: engine.hostToken,
      state: engine.getState()
    });
  }

  function emit(event, payload = {}, cb = null) {
    if (event === "create_room") {
      if (payload.mode === "local") {
        startLocalRoom(payload, cb);
        return;
      }
      destroyActive();
      try {
        const sock = ensureSocket();
        mode = "online";
        sock.emit("create_room", payload, (res) => {
          if (!res?.ok) mode = "none";
          cb?.(res);
        });
      } catch (err) {
        cb?.({ ok: false, error: err.message });
      }
      return;
    }

    if (event === "join_room") {
      destroyActive();
      try {
        const sock = ensureSocket();
        mode = "online";
        sock.emit("join_room", payload, (res) => {
          if (!res?.ok) mode = "none";
          cb?.(res);
        });
      } catch (err) {
        cb?.({ ok: false, error: err.message });
      }
      return;
    }

    if (event === "leave_room") {
      if (mode === "online" && ioSocket) {
        ioSocket.emit("leave_room");
      }
      destroyActive();
      return;
    }

    if (mode === "local") {
      engine?.handleAction("host", event, payload, cb);
      return;
    }

    if (mode === "online" && ioSocket) {
      if (typeof cb === "function") {
        ioSocket.emit(event, payload, cb);
      } else {
        ioSocket.emit(event, payload);
      }
    }
  }

  // Trigger connect if session exists (allows instant reconnection on Render)
  try {
    if (typeof globalThis.io === "function" && sessionStorage.getItem("tp3d_session")) {
      ensureSocket();
    } else {
      queueMicrotask(() => trigger("connect"));
    }
  } catch {
    queueMicrotask(() => trigger("connect"));
  }

  return {
    on,
    emit,
    getMode: () => mode
  };
}
