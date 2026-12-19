// PeerJS (WebRTC) + Local in-memory transport with a Socket.IO-like API.
// Includes TURN relays, JSON serialization, host send-queueing (fixes conn.open race),
// and automatic signaling reconnection so mobile <-> desktop joins work reliably.
import { createGameEngine, makeRoomCode } from "./engine.js";

const PEER_PREFIX = "tp3d-naloulii-";
const PEER_CONFIG = {
  debug: 0,
  config: {
    iceCandidatePoolSize: 10,
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:stun1.l.google.com:19302" },
      { urls: "stun:stun2.l.google.com:19302" },
      { urls: "stun:global.stun.twilio.com:3478" },
      {
        urls: "turn:openrelay.metered.ca:80",
        username: "openrelayproject",
        credential: "openrelayproject"
      },
      {
        urls: "turn:openrelay.metered.ca:443",
        username: "openrelayproject",
        credential: "openrelayproject"
      },
      {
        urls: "turn:openrelay.metered.ca:443?transport=tcp",
        username: "openrelayproject",
        credential: "openrelayproject"
      }
    ]
  }
};

function normalizeRoomCode(raw) {
  return String(raw || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
}

export function createNetClient() {
  const listeners = new Map();
  let mode = "none"; // "none" | "local" | "host" | "guest"
  let engine = null;
  let peer = null;
  let hostConn = null;
  const guestConns = new Map(); // peerId -> DataConnection
  const connQueues = new WeakMap(); // DataConnection -> Array<object>
  const pendingCbs = new Map();
  let reqCounter = 0;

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

  // Safely send over a PeerJS DataConnection, queueing if conn.open is not yet true
  // (fixes the classic race where the host receives "data" before its "open" flag flips).
  function safeSend(conn, message) {
    if (!conn) return;
    if (conn.open) {
      try {
        conn.send(message);
        return;
      } catch (err) {
        console.warn("[net] send failed, queueing:", err);
      }
    }
    let queue = connQueues.get(conn);
    if (!queue) {
      queue = [];
      connQueues.set(conn, queue);
    }
    queue.push(message);
  }

  function flushQueue(conn) {
    const queue = connQueues.get(conn);
    if (!queue || queue.length === 0 || !conn.open) return;
    while (queue.length > 0 && conn.open) {
      const msg = queue.shift();
      try {
        conn.send(msg);
      } catch (err) {
        console.warn("[net] flush send failed:", err);
        break;
      }
    }
  }

  function destroyPeer() {
    if (engine) {
      engine.destroy();
      engine = null;
    }
    guestConns.forEach((conn) => {
      try { conn.close(); } catch { /* ignore */ }
    });
    guestConns.clear();
    if (hostConn) {
      try { hostConn.close(); } catch { /* ignore */ }
      hostConn = null;
    }
    if (peer) {
      try { peer.destroy(); } catch { /* ignore */ }
      peer = null;
    }
    pendingCbs.clear();
    mode = "none";
  }

  function broadcastToAll(event, data) {
    trigger(event, data);
    if (mode === "host") {
      for (const conn of guestConns.values()) {
        safeSend(conn, { kind: "event", event, data });
      }
    }
  }

  function ensurePeerJS() {
    if (typeof globalThis.Peer !== "function") {
      throw new Error("Module réseau indisponible. Vérifiez votre connexion Internet.");
    }
    return globalThis.Peer;
  }

  function startLocalRoom(payload, cb) {
    destroyPeer();
    mode = "local";
    const code = makeRoomCode();
    engine = createGameEngine({
      code,
      mode: "local",
      hostPeerId: "host",
      hostName: payload.playerName,
      hostColor: payload.playerColor,
      hostAudience: payload.audience || "adult",
      onBroadcast: broadcastToAll
    });
    cb?.({
      ok: true,
      code,
      playerId: engine.hostPlayerId,
      token: engine.hostToken,
      state: engine.getState()
    });
  }

  function startOnlineHost(payload, cb, attempt = 0) {
    destroyPeer();
    let PeerCtor;
    try {
      PeerCtor = ensurePeerJS();
    } catch (err) {
      cb?.({ ok: false, error: err.message });
      return;
    }

    const code = makeRoomCode();
    const peerId = `${PEER_PREFIX}${code}`;
    let settled = false;

    const p = new PeerCtor(peerId, PEER_CONFIG);
    peer = p;

    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        destroyPeer();
        cb?.({ ok: false, error: "Impossible de créer le salon pour le moment. Réessayez." });
      }
    }, 18000);

    // Keep signaling socket alive if mobile tab momentarily disconnects
    p.on("disconnected", () => {
      if (peer === p && !p.destroyed && mode === "host") {
        setTimeout(() => {
          try {
            if (!p.destroyed && p.disconnected) p.reconnect();
          } catch { /* ignore */ }
        }, 800);
      }
    });

    p.on("open", () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      mode = "host";

      engine = createGameEngine({
        code,
        mode: "online",
        hostPeerId: "host",
        hostName: payload.playerName,
        hostColor: payload.playerColor,
        hostAudience: payload.audience || "adult",
        onBroadcast: broadcastToAll
      });

      p.on("connection", (conn) => {
        const guestPeerId = conn.peer;
        guestConns.set(guestPeerId, conn);

        conn.on("open", () => {
          flushQueue(conn);
        });

        conn.on("data", (msg) => {
          if (!msg || msg.kind !== "action" || !engine) return;
          engine.handleAction(guestPeerId, msg.event, msg.payload || {}, (res) => {
            if (msg.reqId) {
              safeSend(conn, { kind: "ack", reqId: msg.reqId, res });
            }
          });
        });

        conn.on("close", () => {
          guestConns.delete(guestPeerId);
          engine?.handlePeerDisconnect(guestPeerId);
        });

        conn.on("error", (err) => {
          console.warn("[net] guest conn error:", err);
          if (!conn.open) {
            guestConns.delete(guestPeerId);
            engine?.handlePeerDisconnect(guestPeerId);
          }
        });

        if (conn.open) flushQueue(conn);
      });

      cb?.({
        ok: true,
        code,
        playerId: engine.hostPlayerId,
        token: engine.hostToken,
        state: engine.getState()
      });
    });

    p.on("error", (err) => {
      if (!settled) {
        clearTimeout(timeout);
        if (err?.type === "unavailable-id" && attempt < 3) {
          startOnlineHost(payload, cb, attempt + 1);
          return;
        }
        settled = true;
        destroyPeer();
        cb?.({
          ok: false,
          error: `Impossible de créer le salon (${err?.type || err?.message || "erreur réseau"}).`
        });
      }
    });
  }

  function joinOnlineRoom(payload, cb) {
    destroyPeer();
    let PeerCtor;
    try {
      PeerCtor = ensurePeerJS();
    } catch (err) {
      cb?.({ ok: false, error: err.message });
      return;
    }

    const code = normalizeRoomCode(payload.code);
    if (code.length < 4) {
      cb?.({ ok: false, error: "Entrez un code de salon valide (6 caractères)." });
      return;
    }

    const targetPeerId = `${PEER_PREFIX}${code}`;
    let settled = false;
    const p = new PeerCtor(PEER_CONFIG);
    peer = p;

    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        destroyPeer();
        cb?.({
          ok: false,
          error: "Délai dépassé : vérifiez le code et que l'hôte a bien son onglet ouvert."
        });
      }
    }, 20000);

    let joinSent = false;
    function sendJoin(conn) {
      if (joinSent) return;
      joinSent = true;
      const reqId = `req-${++reqCounter}`;
      pendingCbs.set(reqId, (res) => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          if (!res?.ok) destroyPeer();
          cb?.(res);
        }
      });
      safeSend(conn, {
        kind: "action",
        event: "join_room",
        payload: {
          code,
          playerName: payload.playerName,
          playerColor: payload.playerColor,
          audience: payload.audience || "adult",
          token: payload.token || null
        },
        reqId
      });
    }

    p.on("open", () => {
      const conn = p.connect(targetPeerId, {
        reliable: true,
        serialization: "json"
      });
      hostConn = conn;

      conn.on("open", () => {
        mode = "guest";
        flushQueue(conn);
        sendJoin(conn);
      });

      // Fallback in case the underlying DataChannel opens with a slight delay
      if (conn.open) {
        mode = "guest";
        sendJoin(conn);
      }

      conn.on("data", (msg) => {
        if (!msg) return;
        if (msg.kind === "ack" && msg.reqId && pendingCbs.has(msg.reqId)) {
          const fn = pendingCbs.get(msg.reqId);
          pendingCbs.delete(msg.reqId);
          fn(msg.res);
          return;
        }
        if (msg.kind === "event" && msg.event) {
          trigger(msg.event, msg.data);
        }
      });

      conn.on("close", () => {
        if (settled && mode === "guest") {
          trigger("host_disconnected", {
            message: "L'hôte a fermé le salon."
          });
          destroyPeer();
        }
      });

      conn.on("error", () => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          destroyPeer();
          cb?.({ ok: false, error: "Connexion au salon impossible. Réessayez." });
        }
      });
    });

    p.on("error", (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        destroyPeer();
        cb?.({
          ok: false,
          error: err?.type === "peer-unavailable"
            ? "Salon introuvable : vérifiez le code et que l'hôte est en ligne."
            : `Erreur de connexion (${err?.type || err?.message || "inconnue"}).`
        });
      }
    });
  }

  function emit(event, payload = {}, cb = null) {
    if (event === "create_room") {
      if (payload.mode === "local") startLocalRoom(payload, cb);
      else startOnlineHost(payload, cb);
      return;
    }

    if (event === "join_room") {
      joinOnlineRoom(payload, cb);
      return;
    }

    if (event === "leave_room") {
      destroyPeer();
      return;
    }

    if (mode === "local" || mode === "host") {
      engine?.handleAction("host", event, payload, cb);
      return;
    }

    if (mode === "guest" && hostConn) {
      const reqId = typeof cb === "function" ? `req-${++reqCounter}` : null;
      if (reqId) pendingCbs.set(reqId, cb);
      safeSend(hostConn, { kind: "action", event, payload, reqId });
    }
  }

  queueMicrotask(() => trigger("connect"));

  return {
    on,
    emit,
    getMode: () => mode
  };
}
