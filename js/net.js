// PeerJS (WebRTC P2P) + Local in-memory transport with a Socket.IO-like API.
import { createGameEngine, makeRoomCode } from "./engine.js";

const PEER_PREFIX = "tp3d-naloulii-";
const PEER_CONFIG = {
  debug: 0,
  config: {
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:stun1.l.google.com:19302" }
    ]
  }
};

export function createNetClient() {
  const listeners = new Map();
  let mode = "none"; // "none" | "local" | "host" | "guest"
  let engine = null;
  let peer = null;
  let hostConn = null;
  const guestConns = new Map(); // peerId -> DataConnection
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
        if (conn.open) {
          try {
            conn.send({ kind: "event", event, data });
          } catch {
            // ignore broken pipe
          }
        }
      }
    }
  }

  function ensurePeerJS() {
    if (typeof globalThis.Peer !== "function") {
      throw new Error("PeerJS n'est pas chargé. Vérifiez votre connexion Internet.");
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
        cb?.({ ok: false, error: "Impossible de joindre le serveur de signalisation PeerJS." });
      }
    }, 12000);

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

        conn.on("data", (msg) => {
          if (!msg || msg.kind !== "action" || !engine) return;
          engine.handleAction(guestPeerId, msg.event, msg.payload || {}, (res) => {
            if (msg.reqId && conn.open) {
              conn.send({ kind: "ack", reqId: msg.reqId, res });
            }
          });
        });

        conn.on("close", () => {
          guestConns.delete(guestPeerId);
          engine?.handlePeerDisconnect(guestPeerId);
        });

        conn.on("error", () => {
          guestConns.delete(guestPeerId);
          engine?.handlePeerDisconnect(guestPeerId);
        });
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
          error: `Erreur PeerJS : ${err?.type || err?.message || "connexion impossible"}`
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

    const code = String(payload.code || "").trim().toUpperCase();
    if (!code) {
      cb?.({ ok: false, error: "Entrez un code de salon valide." });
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
          error: "Salon introuvable ou hôte hors ligne (vérifiez le code)."
        });
      }
    }, 12000);

    p.on("open", () => {
      const conn = p.connect(targetPeerId, { reliable: true });
      hostConn = conn;

      conn.on("open", () => {
        mode = "guest";
        const reqId = `req-${++reqCounter}`;
        pendingCbs.set(reqId, (res) => {
          if (!settled) {
            settled = true;
            clearTimeout(timeout);
            if (!res?.ok) destroyPeer();
            cb?.(res);
          }
        });
        conn.send({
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
      });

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
          cb?.({ ok: false, error: "Connexion P2P au salon impossible." });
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
            ? "Salon introuvable (code invalide ou hôte déconnecté)."
            : `Erreur réseau P2P : ${err?.type || err?.message || "inconnue"}`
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

    if (mode === "guest" && hostConn && hostConn.open) {
      const reqId = typeof cb === "function" ? `req-${++reqCounter}` : null;
      if (reqId) pendingCbs.set(reqId, cb);
      hostConn.send({ kind: "action", event, payload, reqId });
    }
  }

  // Trigger async "connect" once ready (matching Socket.IO behavior)
  queueMicrotask(() => trigger("connect"));

  return {
    on,
    emit,
    getMode: () => mode
  };
}
