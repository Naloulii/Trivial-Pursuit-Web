import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  BOARD_CONSTANTS,
  DEFAULT_CATEGORIES,
  createBoardGraph,
  degToRad,
  polarXZ
} from "../shared/board.js";

const DIE_ROTATIONS = {
  1: { x: 0, y: 0, z: 0 },
  6: { x: Math.PI, y: 0, z: 0 },
  2: { x: -Math.PI / 2, y: 0, z: 0 },
  5: { x: Math.PI / 2, y: 0, z: 0 },
  3: { x: 0, y: 0, z: Math.PI / 2 },
  4: { x: 0, y: 0, z: -Math.PI / 2 }
};

function createRollAgainTexture() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#f1f5f9";
  ctx.fillRect(0, 0, size, size);

  // Inner die card
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 10;
  roundRect(ctx, 48, 48, 160, 160, 28);
  ctx.fill();
  ctx.stroke();

  // 5 pips
  ctx.fillStyle = "#0f172a";
  const pips = [
    [92, 92],
    [164, 92],
    [128, 128],
    [92, 164],
    [164, 164]
  ];
  for (const [x, y] of pips) {
    ctx.beginPath();
    ctx.arc(x, y, 16, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createDuelTexture() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  const grad = ctx.createRadialGradient(size / 2, size / 2, 16, size / 2, size / 2, size * 0.65);
  grad.addColorStop(0, "#9333ea");
  grad.addColorStop(1, "#4c1d95");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = "#facc15";
  ctx.lineWidth = 12;
  roundRect(ctx, 18, 18, size - 36, size - 36, 36);
  ctx.stroke();

  // Crossed swords icon
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  for (const angle of [-Math.PI / 4, Math.PI / 4]) {
    ctx.save();
    ctx.rotate(angle);
    // Blade
    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 16;
    ctx.beginPath();
    ctx.moveTo(0, 44);
    ctx.lineTo(0, -68);
    ctx.stroke();
    // Crossguard
    ctx.strokeStyle = "#facc15";
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(-26, 26);
    ctx.lineTo(26, 26);
    ctx.stroke();
    // Handle
    ctx.strokeStyle = "#fbbf24";
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(0, 32);
    ctx.lineTo(0, 62);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createDieFaceTexture(value) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  // Ivory glossy face
  const grad = ctx.createRadialGradient(size * 0.4, size * 0.35, 20, size / 2, size / 2, size * 0.72);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(1, "#e2e8f0");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle rim border
  ctx.strokeStyle = "rgba(15, 23, 42, 0.18)";
  ctx.lineWidth = 10;
  roundRect(ctx, 10, 10, size - 20, size - 20, 32);
  ctx.stroke();

  const coords = {
    1: [[128, 128]],
    2: [[72, 72], [184, 184]],
    3: [[72, 72], [128, 128], [184, 184]],
    4: [[72, 72], [184, 72], [72, 184], [184, 184]],
    5: [[72, 72], [184, 72], [128, 128], [72, 184], [184, 184]],
    6: [[72, 64], [184, 64], [72, 128], [184, 128], [72, 192], [184, 192]]
  };

  const pipColor = value === 1 ? "#dc2626" : "#0f172a";
  for (const [x, y] of coords[value]) {
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    ctx.beginPath();
    ctx.arc(x, y + 3, 22, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = pipColor;
    ctx.beginPath();
    ctx.arc(x, y, 21, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function buildRingSectorGeometry(rIn, rOut, aStartDeg, aEndDeg, height) {
  const shape = new THREE.Shape();
  const segments = 10;
  for (let i = 0; i <= segments; i++) {
    const a = degToRad(aStartDeg + ((aEndDeg - aStartDeg) * i) / segments);
    const x = rOut * Math.cos(a);
    const y = rOut * Math.sin(a);
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  for (let i = segments; i >= 0; i--) {
    const a = degToRad(aStartDeg + ((aEndDeg - aStartDeg) * i) / segments);
    const x = rIn * Math.cos(a);
    const y = rIn * Math.sin(a);
    shape.lineTo(x, y);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.035,
    bevelSegments: 2
  });
  return geo;
}

function buildPieWedgeGeometry(rIn, rOut, aStartDeg, aEndDeg, height) {
  const shape = new THREE.Shape();
  const segments = 12;
  if (rIn <= 0.001) {
    shape.moveTo(0, 0);
  } else {
    for (let i = 0; i <= segments; i++) {
      const a = degToRad(aStartDeg + ((aEndDeg - aStartDeg) * i) / segments);
      const x = rIn * Math.cos(a);
      const y = rIn * Math.sin(a);
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
  }
  for (let i = rIn <= 0.001 ? 0 : segments; i <= segments && i >= 0; i = rIn <= 0.001 ? i + 1 : i - 1) {
    const a = degToRad(
      rIn <= 0.001
        ? aStartDeg + ((aEndDeg - aStartDeg) * i) / segments
        : aStartDeg + ((aEndDeg - aStartDeg) * i) / segments
    );
    const x = rOut * Math.cos(a);
    const y = rOut * Math.sin(a);
    shape.lineTo(x, y);
    if (rIn > 0.001 && i === 0) break;
  }
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.02,
    bevelSegments: 1
  });
}

function buildStarGeometry(outerR, innerR, points, depth) {
  const shape = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i * Math.PI) / points - Math.PI / 2;
    const x = r * Math.cos(a);
    const y = r * Math.sin(a);
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.02,
    bevelSegments: 2
  });
}

export function createBoardScene(containerEl, { onTileClick } = {}) {
  const BOARD = createBoardGraph();
  let categories = DEFAULT_CATEGORIES.map((c) => ({ ...c }));
  let latestState = null;

  // Renderer
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.setSize(containerEl.clientWidth || 800, containerEl.clientHeight || 600);
  containerEl.appendChild(renderer.domElement);

  // Scene & Fog
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#0b1220");
  scene.fog = new THREE.FogExp2("#0b1220", 0.012);

  // Camera
  const camera = new THREE.PerspectiveCamera(
    42,
    (containerEl.clientWidth || 800) / (containerEl.clientHeight || 600),
    0.5,
    160
  );
  camera.position.set(0, 21.5, 22.5);

  // Controls
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.maxPolarAngle = Math.PI * 0.455;
  controls.minPolarAngle = 0.08;
  controls.minDistance = 10;
  controls.maxDistance = 42;
  controls.target.set(0, 0.3, 0);
  controls.update();

  // Camera tween target
  let cameraGoal = null;

  // Lighting
  const hemiLight = new THREE.HemisphereLight("#dbeafe", "#1e293b", 0.85);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight("#fff7ed", 1.65);
  keyLight.position.set(16, 28, 14);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.width = 2048;
  keyLight.shadow.mapSize.height = 2048;
  keyLight.shadow.camera.near = 6;
  keyLight.shadow.camera.far = 70;
  keyLight.shadow.camera.left = -22;
  keyLight.shadow.camera.right = 22;
  keyLight.shadow.camera.top = 22;
  keyLight.shadow.camera.bottom = -22;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const rimLight = new THREE.PointLight("#38bdf8", 1.1, 60);
  rimLight.position.set(-18, 12, -16);
  scene.add(rimLight);

  const warmFill = new THREE.PointLight("#fbbf24", 0.55, 55);
  warmFill.position.set(14, 10, -14);
  scene.add(warmFill);

  // Tabletop Surface
  const tableGeo = new THREE.CylinderGeometry(48, 48, 1, 64);
  const tableMat = new THREE.MeshStandardMaterial({
    color: "#0f172a",
    roughness: 0.9,
    metalness: 0.1
  });
  const tableMesh = new THREE.Mesh(tableGeo, tableMat);
  tableMesh.position.y = -0.9;
  tableMesh.receiveShadow = true;
  scene.add(tableMesh);

  // Subtle decorative glowing halo ring on table
  const haloMesh = new THREE.Mesh(
    new THREE.RingGeometry(15.2, 15.38, 96),
    new THREE.MeshBasicMaterial({
      color: "#38bdf8",
      transparent: true,
      opacity: 0.25,
      side: THREE.DoubleSide
    })
  );
  haloMesh.rotation.x = -Math.PI / 2;
  haloMesh.position.y = -0.38;
  scene.add(haloMesh);

  // Sculpted 3D Board Base
  const boardGroup = new THREE.Group();
  scene.add(boardGroup);

  const baseDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(14.5, 15.05, 0.78, 84),
    new THREE.MeshStandardMaterial({
      color: "#1e293b",
      roughness: 0.52,
      metalness: 0.25
    })
  );
  baseDisc.position.y = -0.02;
  baseDisc.receiveShadow = true;
  baseDisc.castShadow = true;
  boardGroup.add(baseDisc);

  // Dark inner recess surface under spokes
  const innerPlate = new THREE.Mesh(
    new THREE.CylinderGeometry(10.75, 10.75, 0.08, 64),
    new THREE.MeshStandardMaterial({
      color: "#0f172a",
      roughness: 0.65,
      metalness: 0.2
    })
  );
  innerPlate.position.y = 0.37;
  innerPlate.receiveShadow = true;
  boardGroup.add(innerPlate);

  // Gold Outer Trim Ring
  const goldMat = new THREE.MeshStandardMaterial({
    color: "#eab308",
    roughness: 0.26,
    metalness: 0.82
  });
  const trimTorus = new THREE.Mesh(new THREE.TorusGeometry(14.25, 0.16, 16, 96), goldMat);
  trimTorus.rotation.x = Math.PI / 2;
  trimTorus.position.y = 0.42;
  trimTorus.castShadow = true;
  boardGroup.add(trimTorus);

  // Subtle inner gold ring
  const innerTrim = new THREE.Mesh(new THREE.TorusGeometry(2.92, 0.09, 12, 64), goldMat);
  innerTrim.rotation.x = Math.PI / 2;
  innerTrim.position.y = 0.46;
  boardGroup.add(innerTrim);

  // ============================================================
  // Build Interactive 73 Board Tiles
  // ============================================================

  const tileMeshes = new Map(); // nodeId -> { mesh, baseY, colorIndex, type, beacon, isHQ }
  const pickableMeshes = [];
  const centerWedgeMeshes = [];
  const rollAgainTex = createRollAgainTexture();
  const duelTex = createDuelTexture();
  const starGeo = buildStarGeometry(0.68, 0.3, 5, 0.14);

  const { RING_COUNT, SPOKE_COUNT, SPOKE_LEN, HUB_RADIUS } = BOARD_CONSTANTS;

  // Outer Ring (42 extruded annular sectors)
  for (let k = 0; k < RING_COUNT; k++) {
    const node = BOARD[`ring-${k}`];
    const height = node.isHQ ? 0.42 : node.type === "duel" ? 0.32 : 0.26;
    const gap = 0.32;
    const geo = buildRingSectorGeometry(node.rIn, node.rOut, node.aStart + gap, node.aEnd - gap, height);

    const mat = node.type === "roll_again"
      ? new THREE.MeshStandardMaterial({
          color: "#e2e8f0",
          roughness: 0.4,
          metalness: 0.1
        })
      : node.type === "duel"
        ? new THREE.MeshStandardMaterial({
            color: "#7c3aed",
            roughness: 0.3,
            metalness: 0.32
          })
        : new THREE.MeshStandardMaterial({
            color: categories[node.colorIndex].color,
            roughness: node.isHQ ? 0.3 : 0.38,
            metalness: node.isHQ ? 0.22 : 0.1
          });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = Math.PI / 2;
    const topY = node.isHQ ? 0.72 : node.type === "duel" ? 0.62 : 0.56;
    mesh.position.y = topY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.nodeId = node.id;
    boardGroup.add(mesh);
    pickableMeshes.push(mesh);

    // Extra icon badge on tile
    if (node.type === "roll_again") {
      const iconPlane = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.05, 0.95),
        new THREE.MeshStandardMaterial({
          map: rollAgainTex,
          roughness: 0.35
        })
      );
      iconPlane.position.set(node.x, topY + 0.05, node.z);
      iconPlane.rotation.y = -degToRad(node.angle);
      boardGroup.add(iconPlane);
    } else if (node.type === "duel") {
      const iconPlane = new THREE.Mesh(
        new THREE.BoxGeometry(1.12, 0.06, 1.12),
        new THREE.MeshStandardMaterial({
          map: duelTex,
          roughness: 0.28,
          metalness: 0.2
        })
      );
      iconPlane.position.set(node.x, topY + 0.055, node.z);
      iconPlane.rotation.y = -degToRad(node.angle);
      iconPlane.castShadow = true;
      boardGroup.add(iconPlane);
    } else if (node.isHQ) {
      const star = new THREE.Mesh(starGeo, goldMat);
      star.rotation.x = Math.PI / 2;
      star.position.set(node.x, topY + 0.18, node.z);
      star.castShadow = true;
      boardGroup.add(star);
    }

    // Beacon ring for reachable highlight
    const beacon = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.85, 28),
      new THREE.MeshBasicMaterial({
        color: "#ffffff",
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide
      })
    );
    beacon.rotation.x = -Math.PI / 2;
    beacon.position.set(node.x, topY + 0.14, node.z);
    beacon.visible = false;
    scene.add(beacon);

    tileMeshes.set(node.id, {
      mesh,
      baseY: topY,
      colorIndex: node.colorIndex,
      type: node.type,
      isHQ: node.isHQ,
      beacon,
      baseEmissive: new THREE.Color(0x000000)
    });
  }

  // 6 Spokes × 5 tiles
  for (let s = 0; s < SPOKE_COUNT; s++) {
    for (let i = 0; i < SPOKE_LEN; i++) {
      const node = BOARD[`spoke-${s}-${i}`];
      const len = node.rOut - node.rIn - 0.14;
      const width = 1.65;
      const height = 0.24;
      const geo = new THREE.BoxGeometry(len, height, width);
      const mat = new THREE.MeshStandardMaterial({
        color: categories[node.colorIndex].color,
        roughness: 0.36,
        metalness: 0.12
      });
      const mesh = new THREE.Mesh(geo, mat);
      const topY = 0.48;
      mesh.position.set(node.x, topY - height / 2, node.z);
      mesh.rotation.y = -degToRad(node.angle);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.nodeId = node.id;
      boardGroup.add(mesh);
      pickableMeshes.push(mesh);

      const beacon = new THREE.Mesh(
        new THREE.RingGeometry(0.5, 0.78, 28),
        new THREE.MeshBasicMaterial({
          color: "#ffffff",
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide
        })
      );
      beacon.rotation.x = -Math.PI / 2;
      beacon.position.set(node.x, topY + 0.14, node.z);
      beacon.visible = false;
      scene.add(beacon);

      tileMeshes.set(node.id, {
        mesh,
        baseY: topY - height / 2,
        colorIndex: node.colorIndex,
        type: node.type,
        isHQ: false,
        beacon,
        baseEmissive: new THREE.Color(0x000000)
      });
    }
  }

  // Center Hub (6 colored pie wedges + central gold medallion + invisible hit cylinder)
  const hubGroup = new THREE.Group();
  boardGroup.add(hubGroup);

  for (let i = 0; i < 6; i++) {
    const aStart = i * 60 - 90 + 1.2;
    const aEnd = i * 60 - 30 - 1.2;
    const wedgeGeo = buildPieWedgeGeometry(0.01, HUB_RADIUS - 0.1, aStart, aEnd, 0.32);
    const wedgeMat = new THREE.MeshStandardMaterial({
      color: categories[i].color,
      roughness: 0.32,
      metalness: 0.16
    });
    const wMesh = new THREE.Mesh(wedgeGeo, wedgeMat);
    wMesh.rotation.x = Math.PI / 2;
    wMesh.position.y = 0.64;
    wMesh.castShadow = true;
    wMesh.receiveShadow = true;
    hubGroup.add(wMesh);
    centerWedgeMeshes.push(wMesh);
  }

  const centerCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.88, 0.98, 0.18, 6),
    goldMat
  );
  centerCap.position.y = 0.66;
  centerCap.castShadow = true;
  hubGroup.add(centerCap);

  const centerHit = new THREE.Mesh(
    new THREE.CylinderGeometry(HUB_RADIUS, HUB_RADIUS, 0.35, 32),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  centerHit.position.y = 0.56;
  centerHit.userData.nodeId = "center";
  boardGroup.add(centerHit);
  pickableMeshes.push(centerHit);

  const centerBeacon = new THREE.Mesh(
    new THREE.RingGeometry(HUB_RADIUS - 0.35, HUB_RADIUS + 0.08, 48),
    new THREE.MeshBasicMaterial({
      color: "#ffffff",
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide
    })
  );
  centerBeacon.rotation.x = -Math.PI / 2;
  centerBeacon.position.set(0, 0.78, 0);
  centerBeacon.visible = false;
  scene.add(centerBeacon);

  tileMeshes.set("center", {
    mesh: centerCap,
    baseY: 0.66,
    colorIndex: null,
    type: "center",
    isHQ: false,
    beacon: centerBeacon,
    baseEmissive: new THREE.Color(0x000000)
  });

  // ============================================================
  // 3D Die (resting near top-right off board center or floating above)
  // ============================================================

  const dieMaterials = [
    new THREE.MeshStandardMaterial({ map: createDieFaceTexture(3), roughness: 0.25, metalness: 0.05 }), // +X
    new THREE.MeshStandardMaterial({ map: createDieFaceTexture(4), roughness: 0.25, metalness: 0.05 }), // -X
    new THREE.MeshStandardMaterial({ map: createDieFaceTexture(1), roughness: 0.25, metalness: 0.05 }), // +Y
    new THREE.MeshStandardMaterial({ map: createDieFaceTexture(6), roughness: 0.25, metalness: 0.05 }), // -Y
    new THREE.MeshStandardMaterial({ map: createDieFaceTexture(2), roughness: 0.25, metalness: 0.05 }), // +Z
    new THREE.MeshStandardMaterial({ map: createDieFaceTexture(5), roughness: 0.25, metalness: 0.05 })  // -Z
  ];

  const dieGeo = new THREE.BoxGeometry(1.55, 1.55, 1.55);
  const dieMesh = new THREE.Mesh(dieGeo, dieMaterials);
  dieMesh.castShadow = true;
  dieMesh.receiveShadow = true;
  const DIE_REST_POS = new THREE.Vector3(16.8, 0.4, 8.8);
  dieMesh.position.copy(DIE_REST_POS);
  scene.add(dieMesh);

  // Little pedestal coaster for the die
  const diePad = new THREE.Mesh(
    new THREE.CylinderGeometry(2.15, 2.35, 0.22, 36),
    new THREE.MeshStandardMaterial({ color: "#1e293b", roughness: 0.5, metalness: 0.3 })
  );
  diePad.position.set(DIE_REST_POS.x, -0.49, DIE_REST_POS.z);
  diePad.receiveShadow = true;
  scene.add(diePad);

  const diePadRing = new THREE.Mesh(
    new THREE.TorusGeometry(2.1, 0.06, 10, 48),
    goldMat
  );
  diePadRing.rotation.x = Math.PI / 2;
  diePadRing.position.set(DIE_REST_POS.x, -0.37, DIE_REST_POS.z);
  scene.add(diePadRing);

  let dieAnim = null;

  function animateDiceRoll(targetValue) {
    const val = Math.max(1, Math.min(6, Number(targetValue) || 1));
    const endRot = DIE_ROTATIONS[val];
    dieAnim = {
      start: performance.now(),
      duration: 850,
      startRot: { x: dieMesh.rotation.x, y: dieMesh.rotation.y, z: dieMesh.rotation.z },
      endRot: {
        x: endRot.x + Math.PI * 2 * (2 + Math.floor(Math.random() * 2)),
        y: endRot.y + Math.PI * 2 * (1 + Math.floor(Math.random() * 2)),
        z: endRot.z + Math.PI * 2 * 1
      },
      targetValue: val
    };
  }

  // ============================================================
  // 3D Camembert Pawns
  // ============================================================

  const pawnEntries = new Map(); // playerId -> { group, ringMat, capMat, wedges, activeHalo, anim, currentPos }
  const wedgeGeo = buildPieWedgeGeometry(0.01, 0.56, 0, 56, 0.32);

  function getNodeSurfaceY(nodeId) {
    const node = BOARD[nodeId];
    if (!node) return 0.56;
    if (node.type === "center") return 0.72;
    if (node.isHQ) return 0.76;
    if (node.type === "duel") return 0.66;
    if (node.id.startsWith("spoke-")) return 0.52;
    return 0.6;
  }

  function createPawnMesh(player) {
    const group = new THREE.Group();

    const ringMat = new THREE.MeshStandardMaterial({
      color: player.color,
      roughness: 0.32,
      metalness: 0.35
    });

    // Outer camembert tray base
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.74, 0.24, 32), ringMat);
    base.position.y = 0.12;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);

    // Dark recessed interior
    const interior = new THREE.Mesh(
      new THREE.CylinderGeometry(0.58, 0.58, 0.26, 32),
      new THREE.MeshStandardMaterial({ color: "#0f172a", roughness: 0.65 })
    );
    interior.position.y = 0.13;
    group.add(interior);

    // 6 physical 3D pie wedges
    const wedges = [];
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: categories[i].color,
        roughness: 0.28,
        metalness: 0.18
      });
      const wMesh = new THREE.Mesh(wedgeGeo, mat);
      wMesh.rotation.x = Math.PI / 2;
      wMesh.rotation.z = degToRad(i * 60 - 90 + 2);
      wMesh.position.y = 0.52;
      wMesh.castShadow = true;
      wMesh.visible = Boolean(player.wedges[i]);
      group.add(wMesh);
      wedges.push({ mesh: wMesh, mat });
    }

    // Center knob
    const capMat = new THREE.MeshStandardMaterial({
      color: player.color,
      roughness: 0.25,
      metalness: 0.5
    });
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.44, 16), capMat);
    knob.position.y = 0.38;
    knob.castShadow = true;
    group.add(knob);

    // Active turn glowing halo on the board under the pawn
    const activeHalo = new THREE.Mesh(
      new THREE.RingGeometry(0.82, 1.06, 36),
      new THREE.MeshBasicMaterial({
        color: "#ffffff",
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide
      })
    );
    activeHalo.rotation.x = -Math.PI / 2;
    activeHalo.position.y = 0.05;
    activeHalo.visible = false;
    group.add(activeHalo);

    scene.add(group);
    return {
      group,
      ringMat,
      capMat,
      wedges,
      activeHalo,
      anim: null,
      targetPos: new THREE.Vector3(0, getNodeSurfaceY(player.nodeId), 0)
    };
  }

  function computePlayerWorldPositions(state) {
    const occupants = new Map();
    for (const p of state.players) {
      if (!occupants.has(p.nodeId)) occupants.set(p.nodeId, []);
      occupants.get(p.nodeId).push(p);
    }

    const result = new Map();
    for (const [nodeId, list] of occupants.entries()) {
      const node = BOARD[nodeId] || BOARD["center"];
      const y = getNodeSurfaceY(nodeId);
      const count = list.length;
      list.forEach((p, idx) => {
        let ox = 0;
        let oz = 0;
        if (count > 1) {
          const spread = nodeId === "center" ? Math.min(1.65, 0.95 + count * 0.12) : 0.62;
          const off = polarXZ(spread, (idx / count) * 360 - 90);
          ox = off.x;
          oz = off.z;
        }
        result.set(p.id, new THREE.Vector3(node.x + ox, y, node.z + oz));
      });
    }
    return result;
  }

  function animatePawnMove(playerId, pathNodeIds) {
    const entry = pawnEntries.get(playerId);
    if (!entry || !Array.isArray(pathNodeIds) || pathNodeIds.length < 2) return;

    const waypoints = pathNodeIds.map((id) => {
      const node = BOARD[id] || BOARD["center"];
      return new THREE.Vector3(node.x, getNodeSurfaceY(id), node.z);
    });

    entry.anim = {
      waypoints,
      segIndex: 0,
      segStart: performance.now(),
      segDuration: 185
    };
  }

  function updateCategoryColors(newCategories) {
    if (!Array.isArray(newCategories) || newCategories.length !== 6) return;
    categories = newCategories.map((c) => ({ ...c }));

    for (const tile of tileMeshes.values()) {
      if (tile.type === "color" && tile.colorIndex !== null) {
        tile.mesh.material.color.set(categories[tile.colorIndex].color);
      }
    }
    for (let i = 0; i < 6; i++) {
      if (centerWedgeMeshes[i]) {
        centerWedgeMeshes[i].material.color.set(categories[i].color);
      }
    }
    for (const entry of pawnEntries.values()) {
      for (let i = 0; i < 6; i++) {
        entry.wedges[i].mat.color.set(categories[i].color);
      }
    }
  }

  // Reachable set & hover state
  let reachableSet = new Set();
  let hoveredNodeId = null;
  let canClickBoard = false;

  function syncState(state, { canInteract = false } = {}) {
    latestState = state;
    canClickBoard = Boolean(canInteract);

    if (state.categories) {
      updateCategoryColors(state.categories);
    }

    reachableSet = new Set(canInteract && state.phase === "MOVE" ? state.reachable || [] : []);

    for (const [nodeId, tile] of tileMeshes.entries()) {
      const isReach = reachableSet.has(nodeId);
      tile.beacon.visible = isReach;
    }

    // Add/update/remove pawns
    const activeIds = new Set(state.players.map((p) => p.id));
    for (const [pid, entry] of pawnEntries.entries()) {
      if (!activeIds.has(pid)) {
        scene.remove(entry.group);
        pawnEntries.delete(pid);
      }
    }

    const worldPositions = computePlayerWorldPositions(state);
    const activePlayerObj = state.players[state.currentPlayerIndex];

    for (const p of state.players) {
      let entry = pawnEntries.get(p.id);
      if (!entry) {
        entry = createPawnMesh(p);
        const startPos = worldPositions.get(p.id) || new THREE.Vector3(0, 0.72, 0);
        entry.group.position.copy(startPos);
        pawnEntries.set(p.id, entry);
      }

      entry.ringMat.color.set(p.color);
      entry.capMat.color.set(p.color);
      for (let i = 0; i < 6; i++) {
        entry.wedges[i].mesh.visible = Boolean(p.wedges[i]);
      }
      const isActive = activePlayerObj && p.id === activePlayerObj.id && state.phase !== "LOBBY";
      entry.activeHalo.visible = isActive;
      entry.targetPos.copy(worldPositions.get(p.id) || new THREE.Vector3(0, 0.72, 0));

      if (!entry.anim && entry.group.position.distanceTo(entry.targetPos) > 0.01) {
        entry.group.position.lerp(entry.targetPos, 1);
      }
    }
  }

  function setCameraPreset(preset) {
    if (preset === "top") {
      cameraGoal = {
        pos: new THREE.Vector3(0, 31, 0.01),
        target: new THREE.Vector3(0, 0.4, 0)
      };
    } else if (preset === "focus" && latestState) {
      const act = latestState.players[latestState.currentPlayerIndex];
      const node = act ? BOARD[act.nodeId] || BOARD["center"] : BOARD["center"];
      const dist = 10.5;
      cameraGoal = {
        pos: new THREE.Vector3(node.x * 0.65 + 4, 11.5, node.z * 0.65 + dist),
        target: new THREE.Vector3(node.x, 0.6, node.z)
      };
    } else {
      cameraGoal = {
        pos: new THREE.Vector3(0, 21.5, 22.5),
        target: new THREE.Vector3(0, 0.3, 0)
      };
    }
  }

  // ============================================================
  // Raycasting Hover & Click
  // ============================================================

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let pointerDownPos = { x: 0, y: 0 };

  function updatePointer(e) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  renderer.domElement.addEventListener("pointermove", (e) => {
    updatePointer(e);
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(pickableMeshes, false);
    const hitId = hits.length > 0 ? hits[0].object.userData.nodeId : null;
    hoveredNodeId = hitId && reachableSet.has(hitId) ? hitId : null;
    renderer.domElement.style.cursor = hoveredNodeId ? "pointer" : "grab";
  });

  renderer.domElement.addEventListener("pointerdown", (e) => {
    pointerDownPos = { x: e.clientX, y: e.clientY };
    cameraGoal = null;
  });

  renderer.domElement.addEventListener("pointerup", (e) => {
    const dx = e.clientX - pointerDownPos.x;
    const dy = e.clientY - pointerDownPos.y;
    if (Math.hypot(dx, dy) > 6) return; // drag/orbit, not click

    if (!canClickBoard) return;
    updatePointer(e);
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(pickableMeshes, false);
    if (hits.length === 0) return;
    const nodeId = hits[0].object.userData.nodeId;
    if (nodeId && reachableSet.has(nodeId) && typeof onTileClick === "function") {
      onTileClick(nodeId);
    }
  });

  // Resize observer
  const resizeObserver = new ResizeObserver(() => {
    const w = containerEl.clientWidth || 1;
    const h = containerEl.clientHeight || 1;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  });
  resizeObserver.observe(containerEl);

  // ============================================================
  // Animation Loop
  // ============================================================

  let rafId = null;
  function animate(now) {
    rafId = requestAnimationFrame(animate);
    const t = now * 0.001;

    // Gentle orbit during lobby
    if (latestState?.phase === "LOBBY" && !cameraGoal) {
      camera.position.x = Math.sin(t * 0.14) * 24;
      camera.position.z = Math.cos(t * 0.14) * 24;
      camera.position.y = 19.5;
      controls.target.set(0, 0.3, 0);
    }

    // Smooth camera preset transitions
    if (cameraGoal) {
      camera.position.lerp(cameraGoal.pos, 0.08);
      controls.target.lerp(cameraGoal.target, 0.08);
      if (camera.position.distanceTo(cameraGoal.pos) < 0.08) {
        cameraGoal = null;
      }
    }

    controls.update();

    // Pulse beacons & hover lift
    const pulse = 0.92 + Math.sin(t * 5.2) * 0.14;
    for (const [nodeId, tile] of tileMeshes.entries()) {
      const isReach = reachableSet.has(nodeId);
      if (isReach) {
        tile.beacon.scale.set(pulse, pulse, 1);
        tile.beacon.material.opacity = 0.65 + Math.sin(t * 5.2) * 0.3;
      }
      if (nodeId !== "center") {
        const desiredY = tile.baseY + (hoveredNodeId === nodeId ? 0.16 : isReach ? 0.06 : 0);
        tile.mesh.position.y += (desiredY - tile.mesh.position.y) * 0.2;
      }
    }

    // Pawn hop animations & active halo pulse
    for (const entry of pawnEntries.values()) {
      if (entry.activeHalo.visible) {
        const s = 1 + Math.sin(t * 4.5) * 0.09;
        entry.activeHalo.scale.set(s, s, 1);
      }

      if (entry.anim) {
        const a = entry.anim;
        const p = Math.min(1, (now - a.segStart) / a.segDuration);
        const from = a.waypoints[a.segIndex];
        const to = a.waypoints[a.segIndex + 1];
        entry.group.position.lerpVectors(from, to, p);
        entry.group.position.y += Math.sin(p * Math.PI) * 1.45;

        if (p >= 1) {
          a.segIndex++;
          a.segStart = now;
          if (a.segIndex >= a.waypoints.length - 1) {
            entry.anim = null;
            entry.group.position.copy(entry.targetPos);
          }
        }
      }
    }

    // 3D Die roll animation
    if (dieAnim) {
      const p = Math.min(1, (now - dieAnim.start) / dieAnim.duration);
      const ease = 1 - Math.pow(1 - p, 3);
      dieMesh.rotation.x = THREE.MathUtils.lerp(dieAnim.startRot.x, dieAnim.endRot.x, ease);
      dieMesh.rotation.y = THREE.MathUtils.lerp(dieAnim.startRot.y, dieAnim.endRot.y, ease);
      dieMesh.rotation.z = THREE.MathUtils.lerp(dieAnim.startRot.z, dieAnim.endRot.z, ease);

      // Bounce arc over the die coaster
      const bounce = Math.abs(Math.sin(p * Math.PI * 2.5)) * (1 - p) * 4.2;
      dieMesh.position.y = DIE_REST_POS.y + bounce;

      if (p >= 1) {
        const finalRot = DIE_ROTATIONS[dieAnim.targetValue];
        dieMesh.rotation.set(finalRot.x, finalRot.y, finalRot.z);
        dieMesh.position.copy(DIE_REST_POS);
        dieAnim = null;
      }
    }

    renderer.render(scene, camera);
  }
  rafId = requestAnimationFrame(animate);

  return {
    syncState,
    animateDiceRoll,
    animatePawnMove,
    updateCategoryColors,
    setCameraPreset,
    dispose() {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === containerEl) {
        containerEl.removeChild(renderer.domElement);
      }
    }
  };
}
