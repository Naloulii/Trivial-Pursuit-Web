// Hybrid transport: GitHub Pages frontend -> Render Socket.IO backend (+ Local in-memory mode).
import { createGameEngine, makeRoomCode } from "./engine.js";

// Remplacez par votre URL exacte Render si Render ajoute un suffixe (ex. -xxxx).
const RENDER_SERVER_URL = "https://trivial-pursuit-3d.onrender.com";

const SERVER_EVENTS = [
  "state_update",
  "dice_rolled",
  "pawn_moved",
  "answer_result",
  "duel_result"
];

function resolveServerUrl() {
  const params = new URLSearchParams(window.location.search);
  const override = params.get("server");
  if (override) return override.replace(/\/+$/, "");

  const host = window.location.hostname;
  if (host.endsWith("github.io")) {
    return RENDER_SERVER_URL;
  }
  return window.location.origin;
}

export function createNetClient() {
  const listeners = new Map();
  let mode = "none"; // "none" | "local" | "online"
  let engine = null;
  let ioSocket = null;
  const serverUrl = resolveServerUrl();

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

  // Wake up Render free-tier backend proactively when opening GitHub Pages
  if (window.location.hostname.endsWith("github.io")) {
    fetch(`${serverUrl}/health`, { mode: "cors" }).catch(() => {});
  }

  function ensureSocket() {
    if (ioSocket) return ioSocket;
    if (typeof globalThis.io !== "function") {
      throw new Error("Module réseau indisponible. Vérifiez votre connexion Internet.");
    }

    ioSocket = globalThis.io(serverUrl, {
      transports: ["websocket", "polling"],
      timeout: 45000,
      reconnection: true,
      reconnectionAttempts: 12,
      reconnectionDelay: 1200
    });

    for (const ev of SERVER_EVENTS) {
      ioSocket.on(ev, (data) => trigger(ev, data));
    }

    ioSocket.on("connect", () => trigger("connect"));
    ioSocket.on("connect_error", (err) => {
      console.warn("[net] connect_error:", err?.message || err);
    });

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

  function emitWithTimeout(sock, event, payload, cb, ms = 45000) {
    let done = false;
    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        mode = "none";
        cb?.({
          ok: false,
          error: "Le serveur met trop de temps à répondre (il se réveille peut-être). Réessayez dans quelques secondes."
        });
      }
    }, ms);

    sock.emit(event, payload, (res) => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        if (!res?.ok) mode = "none";
        cb?.(res);
      }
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
        emitWithTimeout(sock, "create_room", payload, cb);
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
        emitWithTimeout(sock, "join_room", payload, cb);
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

  async function checkSession(code, token) {
    if (!code || !token) return { valid: false };
    try {
      const url = `${serverUrl}/api/session?code=${encodeURIComponent(code)}&token=${encodeURIComponent(token)}`;
      const res = await fetch(url, { mode: "cors" });
      if (!res.ok) return { unknown: true };
      return await res.json();
    } catch {
      return { unknown: true };
    }
  }

  queueMicrotask(() => trigger("connect"));

  return {
    on,
    emit,
    checkSession,
    getMode: () => mode,
    getServerUrl: () => serverUrl
  };
}
