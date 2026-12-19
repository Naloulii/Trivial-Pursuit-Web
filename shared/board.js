// Pure ESM board graph & 3D coordinate layout shared between server and client.

export const BOARD_CONSTANTS = {
  HUB_RADIUS: 2.8,
  SPOKE_INNER: 3.05,
  SPOKE_OUTER: 10.55,
  RING_INNER: 10.65,
  RING_OUTER: 13.85,
  RING_COUNT: 42,
  SPOKE_COUNT: 6,
  SPOKE_LEN: 5,
  BOARD_SURFACE_Y: 0.48
};

export const DEFAULT_CATEGORIES = [
  { name: "Géographie", color: "#2563eb" },
  { name: "Divertissement", color: "#ec4899" },
  { name: "Histoire", color: "#eab308" },
  { name: "Arts & Littérature", color: "#92400e" },
  { name: "Sciences & Nature", color: "#16a34a" },
  { name: "Sports & Loisirs", color: "#f97316" }
];

export const THEME_PRESETS = {
  classic: {
    label: "Classique FR",
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c }))
  },
  pastel: {
    label: "Pastel",
    categories: [
      { name: "Géographie", color: "#7dd3fc" },
      { name: "Divertissement", color: "#f9a8d4" },
      { name: "Histoire", color: "#fde047" },
      { name: "Arts & Littérature", color: "#c4b5fd" },
      { name: "Sciences & Nature", color: "#86efac" },
      { name: "Sports & Loisirs", color: "#fdba74" }
    ]
  },
  neon: {
    label: "Néon",
    categories: [
      { name: "Géographie", color: "#00d4ff" },
      { name: "Divertissement", color: "#ff2a9d" },
      { name: "Histoire", color: "#f6ff00" },
      { name: "Arts & Littérature", color: "#a855f7" },
      { name: "Sciences & Nature", color: "#00ff87" },
      { name: "Sports & Loisirs", color: "#ff6b00" }
    ]
  },
  highContrast: {
    label: "Contraste élevé",
    categories: [
      { name: "Géographie", color: "#0072B2" },
      { name: "Divertissement", color: "#CC79A7" },
      { name: "Histoire", color: "#F0E442" },
      { name: "Arts & Littérature", color: "#56B4E9" },
      { name: "Sciences & Nature", color: "#009E73" },
      { name: "Sports & Loisirs", color: "#D55E00" }
    ]
  }
};

export const DEFAULT_PLAYER_COLORS = [
  "#38bdf8",
  "#f43f5e",
  "#facc15",
  "#4ade80",
  "#c084fc",
  "#fb923c"
];

export function degToRad(deg) {
  return (deg * Math.PI) / 180;
}

export function polarXZ(r, angleDeg) {
  const rad = degToRad(angleDeg);
  return {
    x: r * Math.cos(rad),
    z: r * Math.sin(rad)
  };
}

export function createBoardGraph() {
  const { RING_COUNT, SPOKE_COUNT, SPOKE_LEN, RING_INNER, RING_OUTER, SPOKE_INNER, SPOKE_OUTER } = BOARD_CONSTANTS;
  const nodes = {};

  const addEdge = (a, b) => {
    if (!nodes[a].neighbors.includes(b)) nodes[a].neighbors.push(b);
    if (!nodes[b].neighbors.includes(a)) nodes[b].neighbors.push(a);
  };

  // Center hub
  nodes["center"] = {
    id: "center",
    type: "center",
    colorIndex: null,
    isHQ: false,
    x: 0,
    z: 0,
    angle: 0,
    neighbors: []
  };

  // Outer ring (42 spaces)
  const step = 360 / RING_COUNT;
  const ringMidR = (RING_INNER + RING_OUTER) / 2;
  const offsetColorMap = { 1: 2, 3: 3, 4: 4, 6: 5 };

  for (let k = 0; k < RING_COUNT; k++) {
    const s = Math.floor(k / 7);
    const off = k % 7;
    const angle = k * step - 90;
    const { x, z } = polarXZ(ringMidR, angle);
    const id = `ring-${k}`;

    if (off === 0) {
      nodes[id] = {
        id,
        type: "color",
        colorIndex: s,
        isHQ: true,
        ringIndex: k,
        angle,
        aStart: angle - step / 2,
        aEnd: angle + step / 2,
        rIn: RING_INNER,
        rOut: RING_OUTER,
        x,
        z,
        neighbors: []
      };
    } else if (off === 2) {
      nodes[id] = {
        id,
        type: "roll_again",
        colorIndex: null,
        isHQ: false,
        ringIndex: k,
        angle,
        aStart: angle - step / 2,
        aEnd: angle + step / 2,
        rIn: RING_INNER,
        rOut: RING_OUTER,
        x,
        z,
        neighbors: []
      };
    } else if (off === 5) {
      nodes[id] = {
        id,
        type: "duel",
        colorIndex: null,
        isHQ: false,
        ringIndex: k,
        angle,
        aStart: angle - step / 2,
        aEnd: angle + step / 2,
        rIn: RING_INNER,
        rOut: RING_OUTER,
        x,
        z,
        neighbors: []
      };
    } else {
      nodes[id] = {
        id,
        type: "color",
        colorIndex: (s + offsetColorMap[off]) % 6,
        isHQ: false,
        ringIndex: k,
        angle,
        aStart: angle - step / 2,
        aEnd: angle + step / 2,
        rIn: RING_INNER,
        rOut: RING_OUTER,
        x,
        z,
        neighbors: []
      };
    }
  }

  for (let k = 0; k < RING_COUNT; k++) {
    addEdge(`ring-${k}`, `ring-${(k + 1) % RING_COUNT}`);
  }

  // 6 Spokes, 5 spaces each (inner -> outer)
  const spokeStep = (SPOKE_OUTER - SPOKE_INNER) / SPOKE_LEN;
  for (let s = 0; s < SPOKE_COUNT; s++) {
    const angle = s * 60 - 90;
    for (let i = 0; i < SPOKE_LEN; i++) {
      const id = `spoke-${s}-${i}`;
      const rIn = SPOKE_INNER + i * spokeStep;
      const rOut = rIn + spokeStep;
      const rMid = (rIn + rOut) / 2;
      const { x, z } = polarXZ(rMid, angle);

      nodes[id] = {
        id,
        type: "color",
        colorIndex: (s + 1 + i) % 6,
        isHQ: false,
        spokeIndex: s,
        spokePos: i,
        angle,
        rIn,
        rOut,
        x,
        z,
        neighbors: []
      };
    }

    addEdge("center", `spoke-${s}-0`);
    for (let i = 0; i < SPOKE_LEN - 1; i++) {
      addEdge(`spoke-${s}-${i}`, `spoke-${s}-${i + 1}`);
    }
    addEdge(`spoke-${s}-${SPOKE_LEN - 1}`, `ring-${s * 7}`);
  }

  return nodes;
}

/**
 * Exact-distance DFS without immediately reversing along the edge just traversed.
 */
export function computeReachableNodes(board, startId, steps) {
  const reachable = new Set();
  if (!board[startId] || !Number.isInteger(steps) || steps <= 0) return [];

  function dfs(currId, prevId, remaining) {
    if (remaining === 0) {
      reachable.add(currId);
      return;
    }
    const node = board[currId];
    for (const nextId of node.neighbors) {
      if (nextId === prevId) continue;
      dfs(nextId, currId, remaining - 1);
    }
  }

  dfs(startId, null, steps);
  return Array.from(reachable);
}

/**
 * Finds an exact-length path (no immediate backtracking) if steps is provided,
 * otherwise returns BFS shortest path. Used for smooth step-by-step 3D pawn hops.
 */
export function findPath(board, startId, targetId, exactSteps = null) {
  if (!board[startId] || !board[targetId]) return [startId, targetId];
  if (startId === targetId) return [startId];

  if (Number.isInteger(exactSteps) && exactSteps > 0) {
    let found = null;
    function dfs(currId, prevId, remaining, path) {
      if (found) return;
      if (remaining === 0) {
        if (currId === targetId) found = path.slice();
        return;
      }
      for (const nextId of board[currId].neighbors) {
        if (nextId === prevId) continue;
        path.push(nextId);
        dfs(nextId, currId, remaining - 1, path);
        path.pop();
      }
    }
    dfs(startId, null, exactSteps, [startId]);
    if (found) return found;
  }

  // Fallback BFS shortest path
  const queue = [[startId]];
  const visited = new Set([startId]);
  while (queue.length > 0) {
    const path = queue.shift();
    const curr = path[path.length - 1];
    if (curr === targetId) return path;
    for (const nextId of board[curr].neighbors) {
      if (visited.has(nextId)) continue;
      visited.add(nextId);
      queue.push([...path, nextId]);
    }
  }
  return [startId, targetId];
}

export function getContrastTextColor(hex) {
  if (typeof hex !== "string") return "#ffffff";
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return "#ffffff";
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.57 ? "#0f172a" : "#ffffff";
}
