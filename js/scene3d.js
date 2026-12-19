import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import {
  BOARD_CONSTANTS,
  DEFAULT_CATEGORIES,
  createBoardGraph,
  degToRad,
  polarXZ,
  getContrastTextColor
} from "../shared/board.js";

const DIE_ROTATIONS = {
  1: { x: 0, y: 0, z: 0 },
  6: { x: Math.PI, y: 0, z: 0 },
  2: { x: -Math.PI / 2, y: 0, z: 0 },
  5: { x: Math.PI / 2, y: 0, z: 0 },
  3: { x: 0, y: 0, z: Math.PI / 2 },
  4: { x: 0, y: 0, z: -Math.PI / 2 }
};

const TABLE_THEMES = {
  sky: {
    bg: "#D9E8F7",
    fog: "#E8EFF6",
    baseColor: "#F4F7FB",
    innerColor: "#E6EFF8",
    haloColor: "#FF7A59",
    hemiSky: "#FFFFFF",
    hemiGround: "#F3C6A5"
  },
  wood: {
    bg: "#EAD6C2",
    fog: "#ECDCCB",
    baseColor: "#F6ECE2",
    innerColor: "#EEDBC8",
    haloColor: "#FF7A59",
    hemiSky: "#FFF8F0",
    hemiGround: "#D4A378"
  },
  casino: {
    bg: "#3B5534",
    fog: "#3B5534",
    baseColor: "#F3E5D8",
    innerColor: "#2F4529",
    haloColor: "#F3C6A5",
    hemiSky: "#FFFFFF",
    hemiGround: "#3B5534"
  }
};

const TABLE_THEMES_DARK = {
  sky: {
    bg: "#0F172A",
    fog: "#0F172A",
    baseColor: "#1E293B",
    innerColor: "#162032",
    haloColor: "#87B7E8",
    hemiSky: "#94A3B8",
    hemiGround: "#1E293B"
  },
  wood: {
    bg: "#1A1410",
    fog: "#1A1410",
    baseColor: "#2B211B",
    innerColor: "#211914",
    haloColor: "#FF7A59",
    hemiSky: "#E2C9B0",
    hemiGround: "#2A1C12"
  },
  casino: {
    bg: "#101D14",
    fog: "#101D14",
    baseColor: "#1B2A1E",
    innerColor: "#152318",
    haloColor: "#F3C6A5",
    hemiSky: "#C7E0C4",
    hemiGround: "#132215"
  }
};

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

// #1 & #19: Procedural PBR tabletop textures for the 3 ambiances (light & dark)
function createTableTextures(themeKey, isDark = false) {
  const size = 512;
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext("2d");

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext("2d");
  bCtx.fillStyle = "#808080";
  bCtx.fillRect(0, 0, size, size);

  if (themeKey === "wood") {
    if (isDark) {
      ctx.fillStyle = "#3A2618";
      ctx.fillRect(0, 0, size, size);
      for (let y = 0; y < size; y++) {
        const wave = Math.sin(y * 0.05) * 14 + Math.sin(y * 0.13) * 6;
        const tone = 58 + Math.floor(Math.sin((y + wave) * 0.09) * 12 + (Math.random() - 0.5) * 4);
        ctx.fillStyle = `rgb(${tone + 14}, ${Math.floor(tone * 0.72)}, ${Math.floor(tone * 0.48)})`;
        ctx.fillRect(0, y, size, 1);

        const bv = 115 + Math.floor(Math.sin((y + wave) * 0.12) * 24);
        bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
        bCtx.fillRect(0, y, size, 1);
      }
      ctx.strokeStyle = "rgba(18, 10, 6, 0.45)";
      ctx.lineWidth = 2;
      for (let y = 0; y < size; y += 128) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(size, y); ctx.stroke();
      }
    } else {
      ctx.fillStyle = "#D8A47B";
      ctx.fillRect(0, 0, size, size);
      for (let y = 0; y < size; y++) {
        const wave = Math.sin(y * 0.05) * 14 + Math.sin(y * 0.13) * 6;
        const tone = 186 + Math.floor(Math.sin((y + wave) * 0.09) * 18 + (Math.random() - 0.5) * 5);
        ctx.fillStyle = `rgb(${tone + 22}, ${Math.floor(tone * 0.78)}, ${Math.floor(tone * 0.58)})`;
        ctx.fillRect(0, y, size, 1);

        const bv = 115 + Math.floor(Math.sin((y + wave) * 0.12) * 24);
        bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
        bCtx.fillRect(0, y, size, 1);
      }
      ctx.strokeStyle = "rgba(140, 88, 52, 0.22)";
      ctx.lineWidth = 2;
      for (let y = 0; y < size; y += 128) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(size, y); ctx.stroke();
      }
    }
  } else if (themeKey === "casino") {
    ctx.fillStyle = isDark ? "#182B1B" : "#3B5534";
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 16000; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const alpha = Math.random() * (isDark ? 0.08 : 0.1);
      ctx.fillStyle = Math.random() > 0.5
        ? `rgba(255,255,255,${alpha})`
        : `rgba(${isDark ? "8,18,10" : "30,48,26"},${alpha * 1.4})`;
      ctx.fillRect(x, y, 2, 2);
      const bv = 105 + Math.floor(Math.random() * 48);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(x, y, 2, 2);
    }
  } else if (isDark) {
    // Nocturnal slate-indigo studio surface with subtle frost speckles
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, "#0F172A");
    grad.addColorStop(0.52, "#162238");
    grad.addColorStop(1, "#1E293B");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 5000; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      ctx.fillStyle = `rgba(186,214,245,${Math.random() * 0.08})`;
      ctx.fillRect(x, y, 2, 2);
    }
  } else {
    // Sky Liquid Glass studio surface (#87B7E8 -> #FFFFFF -> #F3C6A5)
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, "#87B7E8");
    grad.addColorStop(0.52, "#F7FAFE");
    grad.addColorStop(1, "#F3C6A5");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 6000; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.14})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(themeKey === "space" ? 2 : 3, themeKey === "space" ? 2 : 3);
  map.colorSpace = THREE.SRGBColorSpace;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.copy(map.repeat);

  return { map, bumpMap };
}

// Classic Trivial Pursuit colored inner pie sectors with duotone themed art & category labels
function createInnerBoardTexture(themeKey, categoriesList) {
  const cats = Array.isArray(categoriesList) && categoriesList.length === 6
    ? categoriesList
    : DEFAULT_CATEGORIES;

  const size = 1024;
  const cx = size / 2;
  const cy = size / 2;
  const R = size / 2; // maps to world r = 10.72
  const worldToPx = (wr) => (wr / 10.72) * R;

  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  const baseColor = themeKey === "casino"
    ? "#2C4227"
    : "#FFFFFF";
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(cx, cy);

  function drawArcText(text, radiusPx, centerAngle, maxSpreadRad, fontSizePx, color, flipBottom = false) {
    const label = String(text || "").toUpperCase();
    if (!label) return;
    const chars = Array.from(label);
    ctx.save();
    ctx.font = `900 ${fontSizePx}px Inter, -apple-system, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // Fit spread nicely inside the slice width
    const desiredSpread = Math.min(maxSpreadRad, Math.max(0.16, chars.length * 0.044));
    const step = chars.length > 1 ? desiredSpread / (chars.length - 1) : 0;

    ctx.shadowColor = color === "#ffffff" ? "rgba(0,0,0,0.45)" : "rgba(255,255,255,0.5)";
    ctx.shadowBlur = 5;
    ctx.fillStyle = color;

    chars.forEach((ch, idx) => {
      const a = flipBottom
        ? centerAngle + desiredSpread / 2 - idx * step
        : centerAngle - desiredSpread / 2 + idx * step;
      ctx.save();
      ctx.rotate(a);
      ctx.translate(radiusPx, 0);
      ctx.rotate(flipBottom ? -Math.PI / 2 : Math.PI / 2);
      ctx.fillText(ch, 0, 0);
      ctx.restore();
    });
    ctx.restore();
  }

  function drawDuotoneMotif(catIndex, x, y, r, lightCol, rotation = 0) {
    ctx.save();
    ctx.translate(x, y);
    if (rotation) ctx.rotate(rotation);
    ctx.strokeStyle = lightCol;
    ctx.fillStyle = lightCol;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Background sunburst glow behind motif
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.save();
      ctx.globalAlpha = 0.11;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r * 1.65, a - 0.1, a + 0.1);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.lineWidth = Math.max(3, r * 0.065);
    if (catIndex === 0) {
      // Géographie: globe + meridians + mountain peaks + compass
      ctx.beginPath(); ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, 0, r * 0.34, r * 0.72, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-r * 0.72, 0); ctx.lineTo(r * 0.72, 0); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-r * 0.62, -r * 0.34); ctx.lineTo(r * 0.62, -r * 0.34); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-r * 0.62, r * 0.34); ctx.lineTo(r * 0.62, r * 0.34); ctx.stroke();
      ctx.globalAlpha *= 0.65;
      ctx.beginPath();
      ctx.moveTo(-r * 1.1, r * 0.75); ctx.lineTo(-r * 0.65, r * 0.2); ctx.lineTo(-r * 0.25, r * 0.75);
      ctx.moveTo(r * 0.25, r * 0.75); ctx.lineTo(r * 0.72, r * 0.1); ctx.lineTo(r * 1.12, r * 0.75);
      ctx.stroke();
    } else if (catIndex === 1) {
      // Divertissement: clapperboard + stars + film dots
      ctx.save();
      ctx.rotate(-0.1);
      ctx.beginPath(); ctx.roundRect(-r * 0.68, -r * 0.3, r * 1.36, r * 0.92, 12); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-r * 0.68, -r * 0.02); ctx.lineTo(r * 0.68, -r * 0.02); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-r * 0.68, -r * 0.35); ctx.lineTo(r * 0.62, -r * 0.66); ctx.stroke();
      for (const sx of [-0.36, 0, 0.36]) {
        ctx.beginPath(); ctx.moveTo(r * sx, -r * 0.42); ctx.lineTo(r * (sx + 0.12), -r * 0.14); ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(-r * 0.28, r * 0.28, r * 0.1, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(r * 0.28, r * 0.28, r * 0.1, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      // Sparkle star
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const sr = i % 2 === 0 ? r * 0.26 : r * 0.11;
        const sa = (i * Math.PI) / 5 - Math.PI / 2;
        if (i === 0) ctx.moveTo(r * 0.78 + Math.cos(sa) * sr, -r * 0.62 + Math.sin(sa) * sr);
        else ctx.lineTo(r * 0.78 + Math.cos(sa) * sr, -r * 0.62 + Math.sin(sa) * sr);
      }
      ctx.closePath(); ctx.fill();
    } else if (catIndex === 2) {
      // Histoire: classical temple pediment + columns + hourglass
      ctx.beginPath();
      ctx.moveTo(-r * 0.78, -r * 0.22);
      ctx.lineTo(0, -r * 0.72);
      ctx.lineTo(r * 0.78, -r * 0.22);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-r * 0.84, r * 0.66); ctx.lineTo(r * 0.84, r * 0.66); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-r * 0.76, r * 0.52); ctx.lineTo(r * 0.76, r * 0.52); ctx.stroke();
      for (const cxOff of [-0.52, -0.18, 0.18, 0.52]) {
        ctx.beginPath(); ctx.moveTo(r * cxOff, -r * 0.18); ctx.lineTo(r * cxOff, r * 0.52); ctx.stroke();
      }
    } else if (catIndex === 3) {
      // Arts & Littérature: open book + quill feather
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.18);
      ctx.quadraticCurveTo(-r * 0.45, -r * 0.42, -r * 0.82, -r * 0.22);
      ctx.lineTo(-r * 0.82, r * 0.46);
      ctx.quadraticCurveTo(-r * 0.42, r * 0.28, 0, r * 0.54);
      ctx.quadraticCurveTo(r * 0.42, r * 0.28, r * 0.82, r * 0.46);
      ctx.lineTo(r * 0.82, -r * 0.22);
      ctx.quadraticCurveTo(r * 0.45, -r * 0.42, 0, -r * 0.18);
      ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -r * 0.18); ctx.lineTo(0, r * 0.54); ctx.stroke();
      // Feather quill
      ctx.beginPath();
      ctx.moveTo(-r * 0.12, r * 0.15);
      ctx.quadraticCurveTo(r * 0.08, -r * 0.58, r * 0.66, -r * 0.78);
      ctx.quadraticCurveTo(r * 0.48, -r * 0.22, -r * 0.12, r * 0.15);
      ctx.stroke();
    } else if (catIndex === 4) {
      // Sciences & Nature: atom orbits + central nucleus + leaves
      for (const ang of [0, Math.PI / 3, -Math.PI / 3]) {
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 0.82, r * 0.3, ang, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(0, 0, r * 0.15, 0, Math.PI * 2); ctx.fill();
      // Subtle electrons
      ctx.beginPath(); ctx.arc(r * 0.82, 0, r * 0.07, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(-r * 0.41, r * 0.71, r * 0.07, 0, Math.PI * 2); ctx.fill();
    } else {
      // Sports & Loisirs: trophy cup + laurels + ball lines
      ctx.beginPath();
      ctx.moveTo(-r * 0.46, -r * 0.58);
      ctx.lineTo(r * 0.46, -r * 0.58);
      ctx.quadraticCurveTo(r * 0.46, r * 0.14, 0, r * 0.22);
      ctx.quadraticCurveTo(-r * 0.46, r * 0.14, -r * 0.46, -r * 0.58);
      ctx.stroke();
      // Handles
      ctx.beginPath();
      ctx.arc(-r * 0.52, -r * 0.26, r * 0.2, Math.PI * 0.5, Math.PI * 1.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(r * 0.52, -r * 0.26, r * 0.2, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.stroke();
      // Pedestal
      ctx.beginPath(); ctx.moveTo(0, r * 0.22); ctx.lineTo(0, r * 0.58); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-r * 0.4, r * 0.62); ctx.lineTo(r * 0.4, r * 0.62); ctx.stroke();
    }

    ctx.restore();
  }

  // Exact parallel-border geometry so the white gap matches the straight spoke tiles everywhere
  // Spoke half-width is 0.83 world units; d = 1.09 gives a constant 0.26 world-unit white margin.
  const spokeOffset = 1.09;
  const rInWorld = 3.24;
  const rOutWorld = 10.32;
  const innerR = worldToPx(rInWorld);
  const outerR = worldToPx(rOutWorld);
  const midR = worldToPx(6.7);
  const deltaIn = Math.asin(spokeOffset / rInWorld);
  const deltaOut = Math.asin(spokeOffset / rOutWorld);

  for (let s = 0; s < 6; s++) {
    const cat = cats[s] || DEFAULT_CATEGORIES[s];
    const centerDeg = s * 60 - 60;
    const centerRad = degToRad(centerDeg);
    const aLeft = degToRad(s * 60 - 90);
    const aRight = degToRad((s + 1) * 60 - 90);
    const a0Out = aLeft + deltaOut;
    const a1Out = aRight - deltaOut;
    const a0In = aLeft + deltaIn;
    const a1In = aRight - deltaIn;

    const isBright = getContrastTextColor(cat.color) === "#0f172a";
    const motifCol = isBright ? "rgba(15, 23, 42, 0.24)" : "rgba(255, 255, 255, 0.38)";
    const labelCol = isBright ? "#1f2937" : "#ffffff";

    // Draw clipped colored pie wedge with straight sides strictly parallel to adjacent spokes
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, outerR, a0Out, a1Out);
    ctx.arc(0, 0, innerR, a1In, a0In, true);
    ctx.closePath();

    const wGrad = ctx.createRadialGradient(
      Math.cos(centerRad) * midR,
      Math.sin(centerRad) * midR,
      worldToPx(0.8),
      Math.cos(centerRad) * midR,
      Math.sin(centerRad) * midR,
      worldToPx(5.2)
    );
    wGrad.addColorStop(0, cat.color);
    wGrad.addColorStop(1, cat.color);
    ctx.fillStyle = wGrad;
    ctx.fill();

    // Subtle white translucent sheen across center of wedge
    ctx.clip();
    const sheen = ctx.createRadialGradient(
      Math.cos(centerRad) * worldToPx(6.8),
      Math.sin(centerRad) * worldToPx(6.8),
      10,
      Math.cos(centerRad) * worldToPx(6.8),
      Math.sin(centerRad) * worldToPx(6.8),
      worldToPx(4.8)
    );
    sheen.addColorStop(0, "rgba(255,255,255,0.28)");
    sheen.addColorStop(1, "rgba(0,0,0,0.14)");
    ctx.fillStyle = sheen;
    ctx.fillRect(-R, -R, size, size);

    // Duotone illustration watermark inside wedge (oriented toward the center)
    drawDuotoneMotif(
      s,
      Math.cos(centerRad) * worldToPx(6.7),
      Math.sin(centerRad) * worldToPx(6.7),
      worldToPx(1.85),
      motifCol,
      centerRad + Math.PI / 2
    );

    // Curved category name right on its color (always oriented toward the center)
    const catName = cat.name || DEFAULT_CATEGORIES[s].name;
    const fontSize = catName.length > 14 ? 22 : catName.length > 10 ? 25 : 28;
    drawArcText(
      catName,
      worldToPx(9.35),
      centerRad,
      0.56,
      fontSize,
      labelCol,
      false
    );

    ctx.restore();

    // On dark casino felt, add a crisp uniform white border around each wedge
    if (themeKey === "casino") {
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 6.5;
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.arc(0, 0, outerR, a0Out, a1Out);
      ctx.arc(0, 0, innerR, a1In, a0In, true);
      ctx.closePath();
      ctx.stroke();
    }
  }

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createRollAgainTexture() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#f1f5f9";
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 10;
  roundRect(ctx, 42, 42, 172, 172, 30);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#0f172a";
  for (const [x, y] of [[92, 92], [164, 92], [128, 128], [92, 164], [164, 164]]) {
    ctx.beginPath();
    ctx.arc(x, y, 16, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// #2: Engraved category icon decals for HQ tiles & center hub
function createCategoryIconTexture(catIndex) {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = "rgba(15, 23, 42, 0.42)";
  ctx.beginPath();
  ctx.arc(64, 64, 52, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#fef08a";
  ctx.fillStyle = "#fef08a";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (catIndex === 0) {
    // Globe
    ctx.beginPath(); ctx.arc(64, 64, 30, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(64, 64, 14, 30, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(34, 64); ctx.lineTo(94, 64); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(40, 48); ctx.lineTo(88, 48); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(40, 80); ctx.lineTo(88, 80); ctx.stroke();
  } else if (catIndex === 1) {
    // Clapperboard / Entertainment
    roundRect(ctx, 34, 50, 60, 42, 6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(34, 62); ctx.lineTo(94, 62); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(34, 48); ctx.lineTo(90, 34); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(48, 44); ctx.lineTo(54, 56); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(68, 40); ctx.lineTo(74, 52); ctx.stroke();
  } else if (catIndex === 2) {
    // Hourglass / History
    ctx.beginPath();
    ctx.moveTo(44, 34); ctx.lineTo(84, 34);
    ctx.lineTo(64, 64); ctx.lineTo(84, 94);
    ctx.lineTo(44, 94); ctx.lineTo(64, 64);
    ctx.closePath();
    ctx.stroke();
  } else if (catIndex === 3) {
    // Feather Quill / Arts & Literature
    ctx.beginPath();
    ctx.moveTo(40, 92);
    ctx.quadraticCurveTo(44, 46, 88, 34);
    ctx.quadraticCurveTo(78, 66, 40, 92);
    ctx.stroke();
    ctx.beginPath(); ctx.moveTo(40, 92); ctx.lineTo(78, 44); ctx.stroke();
  } else if (catIndex === 4) {
    // Atom / Sciences & Nature
    ctx.beginPath(); ctx.ellipse(64, 64, 32, 13, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(64, 64, 32, 13, Math.PI / 3, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(64, 64, 32, 13, -Math.PI / 3, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(64, 64, 6, 0, Math.PI * 2); ctx.fill();
  } else {
    // Trophy / Sports
    ctx.beginPath();
    ctx.moveTo(46, 36); ctx.lineTo(82, 36);
    ctx.quadraticCurveTo(82, 68, 64, 72);
    ctx.quadraticCurveTo(46, 68, 46, 36);
    ctx.stroke();
    ctx.beginPath(); ctx.moveTo(64, 72); ctx.lineTo(64, 88); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(48, 90); ctx.lineTo(80, 90); ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDieFaceTexture(value) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  const grad = ctx.createRadialGradient(size * 0.4, size * 0.35, 18, size / 2, size / 2, size * 0.72);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(1, "#e2e8f0");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = "rgba(15, 23, 42, 0.14)";
  ctx.lineWidth = 8;
  roundRect(ctx, 14, 14, size - 28, size - 28, 34);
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
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.beginPath();
    ctx.arc(x, y + 3, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pipColor;
    ctx.beginPath();
    ctx.arc(x, y, 20, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// #9: Floating 3D player name sprite
function createNameSprite(name, color, audience) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 72;
  const ctx = canvas.getContext("2d");

  ctx.clearRect(0, 0, 256, 72);
  ctx.fillStyle = "rgba(15, 23, 42, 0.86)";
  ctx.strokeStyle = audience === "kid" ? "#34d399" : color;
  ctx.lineWidth = 4;
  roundRect(ctx, 10, 12, 236, 48, 24);
  ctx.fill();
  ctx.stroke();

  const label = (name || "Joueur").slice(0, 14);
  ctx.fillStyle = "#f8fafc";
  ctx.font = "800 22px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(audience === "kid" ? `★ ${label}` : label, 128, 37);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.55, 0.72, 1);
  sprite.position.y = 1.48;
  sprite.renderOrder = 20;
  return { sprite, canvas, ctx, tex, lastKey: `${name}|${color}|${audience}` };
}

function updateNameSprite(holder, name, color, audience) {
  const key = `${name}|${color}|${audience}`;
  if (holder.lastKey === key) return;
  holder.lastKey = key;
  const ctx = holder.ctx;
  ctx.clearRect(0, 0, 256, 72);
  ctx.fillStyle = "rgba(15, 23, 42, 0.86)";
  ctx.strokeStyle = audience === "kid" ? "#34d399" : color;
  ctx.lineWidth = 4;
  roundRect(ctx, 10, 12, 236, 48, 24);
  ctx.fill();
  ctx.stroke();

  const label = (name || "Joueur").slice(0, 14);
  ctx.fillStyle = "#f8fafc";
  ctx.font = "800 22px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(audience === "kid" ? `★ ${label}` : label, 128, 37);
  holder.tex.needsUpdate = true;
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
    shape.lineTo(rIn * Math.cos(a), rIn * Math.sin(a));
  }
  shape.closePath();

  return new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.038,
    bevelSegments: 2
  });
}

function buildPieWedgeGeometry(rIn, rOut, aStartDeg, aEndDeg, height) {
  const shape = new THREE.Shape();
  const segments = 12;
  if (rIn <= 0.001) {
    shape.moveTo(0, 0);
  } else {
    for (let i = 0; i <= segments; i++) {
      const a = degToRad(aStartDeg + ((aEndDeg - aStartDeg) * i) / segments);
      if (i === 0) shape.moveTo(rIn * Math.cos(a), rIn * Math.sin(a));
      else shape.lineTo(rIn * Math.cos(a), rIn * Math.sin(a));
    }
  }
  for (let i = rIn <= 0.001 ? 0 : segments; i <= segments && i >= 0; i = rIn <= 0.001 ? i + 1 : i - 1) {
    const a = degToRad(aStartDeg + ((aEndDeg - aStartDeg) * i) / segments);
    shape.lineTo(rOut * Math.cos(a), rOut * Math.sin(a));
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

// #5: 3D crossed swords emblem
function createCrossedSwords3D(goldMat, steelMat) {
  const group = new THREE.Group();
  for (const angle of [-Math.PI / 4, Math.PI / 4]) {
    const sword = new THREE.Group();
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.07, 1.05), steelMat);
    blade.position.z = -0.18;
    blade.castShadow = true;
    sword.add(blade);

    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.09, 0.09), goldMat);
    guard.position.z = 0.3;
    sword.add(guard);

    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.28, 8), goldMat);
    grip.rotation.x = Math.PI / 2;
    grip.position.z = 0.45;
    sword.add(grip);

    sword.rotation.y = angle;
    group.add(sword);
  }
  return group;
}

// #10: 3D golden leader crown
function createCrownMesh(goldMat) {
  const crown = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.24, 0.14, 12, 1, false), goldMat);
  crown.add(base);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.22, 6), goldMat);
    spike.position.set(Math.cos(a) * 0.22, 0.15, Math.sin(a) * 0.22);
    crown.add(spike);
  }
  crown.position.y = 0.92;
  crown.visible = false;
  return crown;
}

export function createBoardScene(containerEl, { onTileClick } = {}) {
  const BOARD = createBoardGraph();
  let categories = DEFAULT_CATEGORIES.map((c) => ({ ...c }));
  let latestState = null;
  let autoCameraEnabled = true;

  // Renderer
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.28;
  renderer.setSize(containerEl.clientWidth || 800, containerEl.clientHeight || 600);
  containerEl.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(TABLE_THEMES.sky.bg);
  scene.fog = new THREE.FogExp2(TABLE_THEMES.sky.fog, 0.008);

  // #15: RoomEnvironment PMREM for crisp metallic reflections
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  pmremGenerator.dispose();

  const camera = new THREE.PerspectiveCamera(
    42,
    (containerEl.clientWidth || 800) / (containerEl.clientHeight || 600),
    0.5,
    180
  );
  camera.position.set(0, 21.5, 22.5);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.maxPolarAngle = Math.PI * 0.455;
  controls.minPolarAngle = 0.08;
  controls.minDistance = 9.5;
  controls.maxDistance = 42;
  controls.target.set(0, 0.3, 0);
  controls.update();

  let cameraGoal = null;
  let followPawnId = null;
  let orbitPawnId = null;
  let orbitAngle = 0;

  // Bright, balanced global illumination
  const ambientLight = new THREE.AmbientLight("#ffffff", 0.58);
  scene.add(ambientLight);

  const hemiLight = new THREE.HemisphereLight("#ffffff", "#f3c6a5", 1.45);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight("#fffaf0", 2.05);
  keyLight.position.set(16, 30, 14);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.width = 2048;
  keyLight.shadow.mapSize.height = 2048;
  keyLight.shadow.camera.near = 6;
  keyLight.shadow.camera.far = 75;
  keyLight.shadow.camera.left = -24;
  keyLight.shadow.camera.right = 24;
  keyLight.shadow.camera.top = 24;
  keyLight.shadow.camera.bottom = -24;
  keyLight.shadow.bias = -0.0004;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight("#e0f2fe", 0.9);
  fillLight.position.set(-18, 22, -12);
  scene.add(fillLight);

  const rimLight = new THREE.PointLight("#87B7E8", 1.25, 65);
  rimLight.position.set(-18, 13, -16);
  scene.add(rimLight);
  const rimTargetColor = new THREE.Color("#87B7E8");

  const warmFill = new THREE.PointLight("#F3C6A5", 1.0, 62);
  warmFill.position.set(14, 12, -14);
  scene.add(warmFill);

  // Tabletop Surface
  const initialTex = createTableTextures("sky");
  const tableMat = new THREE.MeshStandardMaterial({
    map: initialTex.map,
    bumpMap: initialTex.bumpMap,
    bumpScale: 0.05,
    roughness: 0.72,
    metalness: 0.05
  });
  const tableMesh = new THREE.Mesh(new THREE.CylinderGeometry(54, 54, 1, 72), tableMat);
  tableMesh.position.y = -0.9;
  tableMesh.receiveShadow = true;
  scene.add(tableMesh);

  const haloMat = new THREE.MeshBasicMaterial({
    color: TABLE_THEMES.sky.haloColor,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide
  });
  const haloMesh = new THREE.Mesh(new THREE.RingGeometry(15.25, 15.48, 96), haloMat);
  haloMesh.rotation.x = -Math.PI / 2;
  haloMesh.position.y = -0.37;
  scene.add(haloMesh);

  // Board Base
  const boardGroup = new THREE.Group();
  scene.add(boardGroup);

  const baseMat = new THREE.MeshStandardMaterial({
    color: TABLE_THEMES.sky.baseColor,
    roughness: 0.32,
    metalness: 0.14
  });
  const baseDisc = new THREE.Mesh(new THREE.CylinderGeometry(14.55, 15.15, 0.82, 84), baseMat);
  baseDisc.position.y = -0.02;
  baseDisc.receiveShadow = true;
  baseDisc.castShadow = true;
  boardGroup.add(baseDisc);

  const innerPlateMat = new THREE.MeshStandardMaterial({
    color: TABLE_THEMES.sky.innerColor,
    roughness: 0.45,
    metalness: 0.12
  });
  const innerPlate = new THREE.Mesh(
    new THREE.CylinderGeometry(10.75, 10.75, 0.08, 64),
    innerPlateMat
  );
  innerPlate.position.y = 0.37;
  innerPlate.receiveShadow = true;
  boardGroup.add(innerPlate);

  // Classic colored inner wedges disc (sits cleanly flush on top of innerPlate)
  let currentThemeKey = "sky";
  let isDarkMode = false;
  const initialInnerTex = createInnerBoardTexture(currentThemeKey, categories);
  const innerArtMat = new THREE.MeshStandardMaterial({
    map: initialInnerTex,
    roughness: 0.42,
    metalness: 0.08
  });
  const innerArtDisc = new THREE.Mesh(new THREE.CircleGeometry(10.72, 96), innerArtMat);
  innerArtDisc.rotation.x = -Math.PI / 2;
  innerArtDisc.position.y = 0.415;
  innerArtDisc.receiveShadow = true;
  boardGroup.add(innerArtDisc);

  const goldMat = new THREE.MeshStandardMaterial({ color: "#eab308", roughness: 0.22, metalness: 0.9 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: "#e2e8f0", roughness: 0.18, metalness: 0.92 });
  const steelMat = new THREE.MeshStandardMaterial({ color: "#cbd5e1", roughness: 0.22, metalness: 0.88 });

  // Outer 3D metallic gold inlay ring framing all 6 colored sectors cleanly
  const outerInlay = new THREE.Mesh(new THREE.TorusGeometry(10.52, 0.036, 10, 96), goldMat);
  outerInlay.rotation.x = Math.PI / 2;
  outerInlay.position.y = 0.422;
  boardGroup.add(outerInlay);

  const trimTorus = new THREE.Mesh(new THREE.TorusGeometry(14.28, 0.18, 16, 96), goldMat);
  trimTorus.rotation.x = Math.PI / 2;
  trimTorus.position.y = 0.44;
  trimTorus.castShadow = true;
  boardGroup.add(trimTorus);

  // #3: Thin metallic gold separators between outer ring sectors
  const { RING_COUNT, SPOKE_COUNT, SPOKE_LEN, HUB_RADIUS, RING_INNER, RING_OUTER } = BOARD_CONSTANTS;
  const stepAngle = 360 / RING_COUNT;
  for (let k = 0; k < RING_COUNT; k++) {
    const a = k * stepAngle - 90 - stepAngle / 2;
    const mid = polarXZ((RING_INNER + RING_OUTER) / 2, a);
    const sep = new THREE.Mesh(new THREE.BoxGeometry(RING_OUTER - RING_INNER + 0.12, 0.1, 0.04), goldMat);
    sep.position.set(mid.x, 0.52, mid.z);
    sep.rotation.y = -degToRad(a);
    boardGroup.add(sep);
  }

  // ============================================================
  // Interactive 73 Tiles
  // ============================================================
  const tileMeshes = new Map();
  const pickableMeshes = [];
  const centerWedgeMeshes = [];
  const duelHalos = [];
  const tileFlashTimers = new Map(); // nodeId -> remaining 0..1

  const rollAgainTex = createRollAgainTexture();
  const catIconTextures = [0, 1, 2, 3, 4, 5].map((i) => createCategoryIconTexture(i));

  // Outer ring (42 tiles)
  for (let k = 0; k < RING_COUNT; k++) {
    const node = BOARD[`ring-${k}`];
    const height = node.isHQ ? 0.44 : node.type === "duel" ? 0.34 : 0.26;
    const gap = 0.34;
    const geo = buildRingSectorGeometry(node.rIn, node.rOut, node.aStart + gap, node.aEnd - gap, height);

    const mat = node.type === "roll_again"
      ? new THREE.MeshStandardMaterial({ color: "#e2e8f0", roughness: 0.35, metalness: 0.15 })
      : node.type === "duel"
        ? new THREE.MeshStandardMaterial({ color: "#7c3aed", roughness: 0.26, metalness: 0.38, emissive: "#3b0764", emissiveIntensity: 0.35 })
        : new THREE.MeshStandardMaterial({
            color: categories[node.colorIndex].color,
            roughness: node.isHQ ? 0.24 : 0.34,
            metalness: node.isHQ ? 0.28 : 0.14
          });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = Math.PI / 2;
    const topY = node.isHQ ? 0.74 : node.type === "duel" ? 0.64 : 0.56;
    mesh.position.y = topY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.nodeId = node.id;
    boardGroup.add(mesh);
    pickableMeshes.push(mesh);

    if (node.type === "roll_again") {
      const iconPlane = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.05, 0.95),
        new THREE.MeshStandardMaterial({ map: rollAgainTex, roughness: 0.32 })
      );
      iconPlane.position.set(node.x, topY + 0.05, node.z);
      iconPlane.rotation.y = -degToRad(node.angle);
      boardGroup.add(iconPlane);
    } else if (node.type === "duel") {
      // #5: 3D relief crossed swords + pulsing violet halo
      const swords = createCrossedSwords3D(goldMat, steelMat);
      swords.position.set(node.x, topY + 0.1, node.z);
      swords.rotation.y = -degToRad(node.angle);
      boardGroup.add(swords);

      const dHalo = new THREE.Mesh(
        new THREE.RingGeometry(0.7, 1.05, 28),
        new THREE.MeshBasicMaterial({ color: "#c084fc", transparent: true, opacity: 0.55, side: THREE.DoubleSide })
      );
      dHalo.rotation.x = -Math.PI / 2;
      dHalo.position.set(node.x, topY + 0.06, node.z);
      boardGroup.add(dHalo);
      duelHalos.push(dHalo);
    } else if (node.isHQ) {
      // #2 & #3: Chamfered gold HQ ring + engraved category icon decal
      const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.075, 10, 32), goldMat);
      bezel.rotation.x = Math.PI / 2;
      bezel.position.set(node.x, topY + 0.08, node.z);
      boardGroup.add(bezel);

      const decal = new THREE.Mesh(
        new THREE.CircleGeometry(0.72, 32),
        new THREE.MeshBasicMaterial({ map: catIconTextures[node.colorIndex], transparent: true })
      );
      decal.rotation.x = -Math.PI / 2;
      decal.position.set(node.x, topY + 0.09, node.z);
      boardGroup.add(decal);
    }

    // #13: Glowing vertical beacon pillar + ring for reachable tiles
    const beaconGroup = new THREE.Group();
    beaconGroup.position.set(node.x, topY + 0.1, node.z);
    const bRing = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.86, 28),
      new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.92, side: THREE.DoubleSide })
    );
    bRing.rotation.x = -Math.PI / 2;
    beaconGroup.add(bRing);

    const bPillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.72, 1.35, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: "#fef08a", transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false })
    );
    bPillar.position.y = 0.68;
    beaconGroup.add(bPillar);
    beaconGroup.visible = false;
    scene.add(beaconGroup);

    tileMeshes.set(node.id, {
      mesh,
      baseY: topY,
      colorIndex: node.colorIndex,
      type: node.type,
      isHQ: node.isHQ,
      beacon: beaconGroup,
      bRing,
      bPillar
    });
  }

  // 6 Spokes × 5 tiles
  for (let s = 0; s < SPOKE_COUNT; s++) {
    for (let i = 0; i < SPOKE_LEN; i++) {
      const node = BOARD[`spoke-${s}-${i}`];
      const len = node.rOut - node.rIn - 0.14;
      const geo = new RoundedBoxGeometry(len, 0.25, 1.66, 2, 0.04);
      const mat = new THREE.MeshStandardMaterial({
        color: categories[node.colorIndex].color,
        roughness: 0.3,
        metalness: 0.18
      });
      const mesh = new THREE.Mesh(geo, mat);
      const topY = 0.49;
      mesh.position.set(node.x, topY - 0.125, node.z);
      mesh.rotation.y = -degToRad(node.angle);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.nodeId = node.id;
      boardGroup.add(mesh);
      pickableMeshes.push(mesh);

      const beaconGroup = new THREE.Group();
      beaconGroup.position.set(node.x, topY + 0.09, node.z);
      const bRing = new THREE.Mesh(
        new THREE.RingGeometry(0.48, 0.78, 28),
        new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.92, side: THREE.DoubleSide })
      );
      bRing.rotation.x = -Math.PI / 2;
      beaconGroup.add(bRing);
      const bPillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.48, 0.64, 1.2, 24, 1, true),
        new THREE.MeshBasicMaterial({ color: "#fef08a", transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false })
      );
      bPillar.position.y = 0.6;
      beaconGroup.add(bPillar);
      beaconGroup.visible = false;
      scene.add(beaconGroup);

      tileMeshes.set(node.id, {
        mesh,
        baseY: topY - 0.125,
        colorIndex: node.colorIndex,
        type: node.type,
        isHQ: false,
        beacon: beaconGroup,
        bRing,
        bPillar
      });
    }
  }

  // #4: Sculpted multi-tier 3D Center Hub medallion
  const hubGroup = new THREE.Group();
  boardGroup.add(hubGroup);

  const hubRim = new THREE.Mesh(new THREE.TorusGeometry(HUB_RADIUS + 0.08, 0.14, 16, 64), goldMat);
  hubRim.rotation.x = Math.PI / 2;
  hubRim.position.y = 0.56;
  hubGroup.add(hubRim);

  for (let i = 0; i < 6; i++) {
    const aStart = i * 60 - 90 + 1.4;
    const aEnd = i * 60 - 30 - 1.4;
    const wedgeGeo = buildPieWedgeGeometry(0.01, HUB_RADIUS - 0.08, aStart, aEnd, 0.34);
    const wMat = new THREE.MeshStandardMaterial({
      color: categories[i].color,
      roughness: 0.25,
      metalness: 0.24
    });
    const wMesh = new THREE.Mesh(wedgeGeo, wMat);
    wMesh.rotation.x = Math.PI / 2;
    wMesh.position.y = 0.66;
    wMesh.castShadow = true;
    wMesh.receiveShadow = true;
    hubGroup.add(wMesh);
    centerWedgeMeshes.push(wMesh);

    const mid = polarXZ(HUB_RADIUS * 0.62, i * 60 - 60);
    const hubIcon = new THREE.Mesh(
      new THREE.CircleGeometry(0.45, 24),
      new THREE.MeshBasicMaterial({ map: catIconTextures[i], transparent: true })
    );
    hubIcon.rotation.x = -Math.PI / 2;
    hubIcon.position.set(mid.x, 0.72, mid.z);
    hubGroup.add(hubIcon);
  }

  const centerTier = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.24, 0.2, 12), chromeMat);
  centerTier.position.y = 0.68;
  hubGroup.add(centerTier);

  const centerCap = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.94, 0.22, 6), goldMat);
  centerCap.position.y = 0.76;
  centerCap.castShadow = true;
  hubGroup.add(centerCap);

  const centerHit = new THREE.Mesh(
    new THREE.CylinderGeometry(HUB_RADIUS, HUB_RADIUS, 0.36, 32),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  centerHit.position.y = 0.56;
  centerHit.userData.nodeId = "center";
  boardGroup.add(centerHit);
  pickableMeshes.push(centerHit);

  const centerBeacon = new THREE.Group();
  centerBeacon.position.set(0, 0.78, 0);
  const cRing = new THREE.Mesh(
    new THREE.RingGeometry(HUB_RADIUS - 0.3, HUB_RADIUS + 0.14, 48),
    new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.92, side: THREE.DoubleSide })
  );
  cRing.rotation.x = -Math.PI / 2;
  centerBeacon.add(cRing);
  const cPillar = new THREE.Mesh(
    new THREE.CylinderGeometry(HUB_RADIUS - 0.2, HUB_RADIUS, 1.35, 36, 1, true),
    new THREE.MeshBasicMaterial({ color: "#fef08a", transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false })
  );
  cPillar.position.y = 0.68;
  centerBeacon.add(cPillar);
  centerBeacon.visible = false;
  scene.add(centerBeacon);

  tileMeshes.set("center", {
    mesh: centerCap,
    baseY: 0.76,
    colorIndex: null,
    type: "center",
    isHQ: false,
    beacon: centerBeacon,
    bRing: cRing,
    bPillar: cPillar
  });

  // ============================================================
  // #6 & #7: RoundedBoxGeometry 3D Die + Shockwave Impact Ring
  // ============================================================
  const dieMaterials = [
    new THREE.MeshStandardMaterial({ map: createDieFaceTexture(3), roughness: 0.18, metalness: 0.08 }),
    new THREE.MeshStandardMaterial({ map: createDieFaceTexture(4), roughness: 0.18, metalness: 0.08 }),
    new THREE.MeshStandardMaterial({ map: createDieFaceTexture(1), roughness: 0.18, metalness: 0.08 }),
    new THREE.MeshStandardMaterial({ map: createDieFaceTexture(6), roughness: 0.18, metalness: 0.08 }),
    new THREE.MeshStandardMaterial({ map: createDieFaceTexture(2), roughness: 0.18, metalness: 0.08 }),
    new THREE.MeshStandardMaterial({ map: createDieFaceTexture(5), roughness: 0.18, metalness: 0.08 })
  ];
  const dieMesh = new THREE.Mesh(new RoundedBoxGeometry(1.62, 1.62, 1.62, 4, 0.24), dieMaterials);
  dieMesh.castShadow = true;
  dieMesh.receiveShadow = true;
  const DIE_REST_POS = new THREE.Vector3(16.9, 0.44, 8.8);
  dieMesh.position.copy(DIE_REST_POS);
  scene.add(dieMesh);

  const diePad = new THREE.Mesh(
    new THREE.CylinderGeometry(2.2, 2.45, 0.24, 36),
    new THREE.MeshStandardMaterial({ color: "#1e293b", roughness: 0.45, metalness: 0.4 })
  );
  diePad.position.set(DIE_REST_POS.x, -0.48, DIE_REST_POS.z);
  diePad.receiveShadow = true;
  scene.add(diePad);
  const diePadRing = new THREE.Mesh(new THREE.TorusGeometry(2.15, 0.07, 10, 48), goldMat);
  diePadRing.rotation.x = Math.PI / 2;
  diePadRing.position.set(DIE_REST_POS.x, -0.35, DIE_REST_POS.z);
  scene.add(diePadRing);

  const shockwave = new THREE.Mesh(
    new THREE.RingGeometry(0.9, 1.25, 36),
    new THREE.MeshBasicMaterial({ color: "#fef08a", transparent: true, opacity: 0, side: THREE.DoubleSide })
  );
  shockwave.rotation.x = -Math.PI / 2;
  shockwave.position.set(DIE_REST_POS.x, -0.32, DIE_REST_POS.z);
  scene.add(shockwave);
  let shockwaveAnim = null;

  let dieAnim = null;
  function animateDiceRoll(targetValue) {
    const val = Math.max(1, Math.min(6, Number(targetValue) || 1));
    const endRot = DIE_ROTATIONS[val];
    dieAnim = {
      start: performance.now(),
      duration: 880,
      startRot: { x: dieMesh.rotation.x, y: dieMesh.rotation.y, z: dieMesh.rotation.z },
      endRot: {
        x: endRot.x + Math.PI * 2 * (2 + Math.floor(Math.random() * 2)),
        y: endRot.y + Math.PI * 2 * (1 + Math.floor(Math.random() * 2)),
        z: endRot.z + Math.PI * 2
      },
      targetValue: val,
      didImpact: false
    };
    if (autoCameraEnabled) {
      cameraGoal = {
        pos: new THREE.Vector3(DIE_REST_POS.x - 4, 11.5, DIE_REST_POS.z + 11.5),
        target: new THREE.Vector3(DIE_REST_POS.x * 0.55, 0.6, DIE_REST_POS.z * 0.55)
      };
    }
  }

  // ============================================================
  // #11 & #12: 3D Confetti & Trail Particles
  // ============================================================
  const particles = [];
  const particleGeo = new THREE.BoxGeometry(0.22, 0.08, 0.22);

  function spawnConfettiBurst(origin, count = 42, palette = null) {
    const colors = palette || categories.map((c) => c.color);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: colors[Math.floor(Math.random() * colors.length)],
        transparent: true,
        opacity: 1
      });
      const m = new THREE.Mesh(particleGeo, mat);
      m.position.copy(origin);
      m.position.y += 0.6;
      const angle = Math.random() * Math.PI * 2;
      const speed = 2.2 + Math.random() * 5.2;
      scene.add(m);
      particles.push({
        mesh: m,
        vx: Math.cos(angle) * speed,
        vy: 5.5 + Math.random() * 6.5,
        vz: Math.sin(angle) * speed,
        rotSpeed: (Math.random() - 0.5) * 10,
        life: 1.5 + Math.random() * 0.9,
        age: 0,
        gravity: 12
      });
    }
  }

  function spawnTrailSparkle(pos, color) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 });
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), mat);
    m.position.copy(pos);
    m.position.y += 0.35;
    scene.add(m);
    particles.push({
      mesh: m,
      vx: (Math.random() - 0.5) * 0.8,
      vy: 0.8 + Math.random() * 1.1,
      vz: (Math.random() - 0.5) * 0.8,
      rotSpeed: 0,
      life: 0.45,
      age: 0,
      gravity: 1.5
    });
  }

  // ============================================================
  // #8, #9, #10: 3D Camembert Pawns + Wedge Drop + Crown + Name Sprite
  // ============================================================
  const pawnEntries = new Map();
  const wedgeGeo = buildPieWedgeGeometry(0.01, 0.56, 0, 56, 0.32);

  function getNodeSurfaceY(nodeId) {
    const node = BOARD[nodeId];
    if (!node) return 0.56;
    if (node.type === "center") return 0.72;
    if (node.isHQ) return 0.78;
    if (node.type === "duel") return 0.68;
    if (node.id.startsWith("spoke-")) return 0.52;
    return 0.6;
  }

  function createPawnMesh(player) {
    const group = new THREE.Group();

    const ringMat = new THREE.MeshStandardMaterial({
      color: player.color,
      roughness: 0.24,
      metalness: 0.48
    });

    // Beveled chrome lower skirt
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.82, 0.08, 32), chromeMat);
    skirt.position.y = 0.04;
    skirt.castShadow = true;
    group.add(skirt);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.74, 0.26, 32), ringMat);
    base.position.y = 0.16;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);

    const interior = new THREE.Mesh(
      new THREE.CylinderGeometry(0.58, 0.58, 0.27, 32),
      new THREE.MeshStandardMaterial({ color: "#0f172a", roughness: 0.6 })
    );
    interior.position.y = 0.17;
    group.add(interior);

    const wedges = [];
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: categories[i].color,
        roughness: 0.22,
        metalness: 0.24
      });
      const wMesh = new THREE.Mesh(wedgeGeo, mat);
      wMesh.rotation.x = Math.PI / 2;
      wMesh.rotation.z = degToRad(i * 60 - 90 + 2);
      wMesh.position.y = 0.56;
      wMesh.castShadow = true;
      wMesh.visible = Boolean(player.wedges[i]);
      group.add(wMesh);
      wedges.push({ mesh: wMesh, mat, dropAnim: null, restY: 0.56 });
    }

    const capMat = new THREE.MeshStandardMaterial({ color: player.color, roughness: 0.2, metalness: 0.6 });
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.48, 16), capMat);
    knob.position.y = 0.42;
    knob.castShadow = true;
    group.add(knob);

    const crown = createCrownMesh(goldMat);
    group.add(crown);

    const nameSprite = createNameSprite(player.name, player.color, player.audience || "adult");
    group.add(nameSprite.sprite);

    const activeHalo = new THREE.Mesh(
      new THREE.RingGeometry(0.84, 1.1, 36),
      new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.85, side: THREE.DoubleSide })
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
      crown,
      nameSprite,
      activeHalo,
      anim: null,
      prevWedges: [...player.wedges],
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
          if (nodeId === "center") {
            // Arrange in concentric rings so 7+ players never overlap
            const ringCap = 6;
            const ringIdx = Math.floor(idx / ringCap);
            const posInRing = idx % ringCap;
            const itemsInRing = Math.min(ringCap, count - ringIdx * ringCap);
            const spread = ringIdx === 0
              ? Math.min(1.65, 0.95 + Math.min(count, ringCap) * 0.12)
              : Math.min(2.55, 1.85 + ringIdx * 0.65);
            const off = polarXZ(spread, (posInRing / itemsInRing) * 360 - 90 + ringIdx * 30);
            ox = off.x;
            oz = off.z;
          } else {
            const ringCap = 6;
            const ringIdx = Math.floor(idx / ringCap);
            const posInRing = idx % ringCap;
            const itemsInRing = Math.min(ringCap, count - ringIdx * ringCap);
            const spread = 0.58 + ringIdx * 0.42;
            const off = polarXZ(spread, (posInRing / itemsInRing) * 360 - 90 + ringIdx * 30);
            ox = off.x;
            oz = off.z;
          }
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
      return { id, pos: new THREE.Vector3(node.x, getNodeSurfaceY(id), node.z) };
    });
    entry.anim = {
      waypoints,
      segIndex: 0,
      segStart: performance.now(),
      segDuration: 195,
      lastSparkle: 0
    };
    if (autoCameraEnabled) {
      followPawnId = playerId;
    }
  }

  function refreshInnerBoardTexture() {
    const newInnerTex = createInnerBoardTexture(currentThemeKey, categories);
    if (innerArtMat.map) innerArtMat.map.dispose();
    innerArtMat.map = newInnerTex;
    innerArtMat.needsUpdate = true;
  }

  let lastCatsKey = JSON.stringify(categories);
  function updateCategoryColors(newCategories) {
    if (!Array.isArray(newCategories) || newCategories.length !== 6) return;
    const nextKey = JSON.stringify(newCategories);
    categories = newCategories.map((c) => ({ ...c }));
    for (const tile of tileMeshes.values()) {
      if (tile.type === "color" && tile.colorIndex !== null) {
        tile.mesh.material.color.set(categories[tile.colorIndex].color);
      }
    }
    for (let i = 0; i < 6; i++) {
      if (centerWedgeMeshes[i]) centerWedgeMeshes[i].material.color.set(categories[i].color);
    }
    for (const entry of pawnEntries.values()) {
      for (let i = 0; i < 6; i++) entry.wedges[i].mat.color.set(categories[i].color);
    }
    if (nextKey !== lastCatsKey) {
      lastCatsKey = nextKey;
      refreshInnerBoardTexture();
    }
  }

  function setTableTheme(themeKey) {
    const key = TABLE_THEMES[themeKey] ? themeKey : "sky";
    currentThemeKey = key;
    const palette = isDarkMode ? TABLE_THEMES_DARK : TABLE_THEMES;
    const theme = palette[key];
    scene.background.set(theme.bg);
    scene.fog.color.set(theme.fog);
    baseMat.color.set(theme.baseColor);
    innerPlateMat.color.set(theme.innerColor);
    haloMat.color.set(theme.haloColor);
    hemiLight.color.set(theme.hemiSky);
    hemiLight.groundColor.set(theme.hemiGround);

    renderer.toneMappingExposure = isDarkMode ? 1.04 : 1.28;
    ambientLight.intensity = isDarkMode ? 0.42 : 0.58;
    hemiLight.intensity = isDarkMode ? 0.95 : 1.45;
    keyLight.intensity = isDarkMode ? 1.75 : 2.05;

    const newTex = createTableTextures(key, isDarkMode);
    if (tableMat.map) tableMat.map.dispose();
    if (tableMat.bumpMap) tableMat.bumpMap.dispose();
    tableMat.map = newTex.map;
    tableMat.bumpMap = newTex.bumpMap;
    tableMat.needsUpdate = true;

    refreshInnerBoardTexture();
  }

  function setDarkMode(enabled) {
    isDarkMode = Boolean(enabled);
    setTableTheme(currentThemeKey);
  }

  function setAutoCamera(enabled) {
    autoCameraEnabled = Boolean(enabled);
    if (!autoCameraEnabled) {
      followPawnId = null;
      orbitPawnId = null;
      cameraGoal = null;
    }
  }

  function startPawnOrbit(playerId) {
    if (!playerId) return;
    orbitPawnId = playerId;
    followPawnId = null;
    cameraGoal = null;
    const entry = pawnEntries.get(playerId);
    if (entry) {
      const p = entry.group.position;
      orbitAngle = Math.atan2(camera.position.x - p.x, camera.position.z - p.z);
    }
  }

  function stopPawnOrbit() {
    if (!orbitPawnId) return;
    orbitPawnId = null;
    if (autoCameraEnabled && latestState?.phase !== "LOBBY") {
      cameraGoal = { pos: new THREE.Vector3(0, 21.5, 22.5), target: new THREE.Vector3(0, 0.3, 0) };
    }
  }

  function celebrateWinner() {
    spawnConfettiBurst(new THREE.Vector3(0, 1.8, 0), 95);
    setTimeout(() => spawnConfettiBurst(new THREE.Vector3(6, 2.2, 4), 45), 400);
    setTimeout(() => spawnConfettiBurst(new THREE.Vector3(-6, 2.2, -4), 45), 750);
  }

  let reachableSet = new Set();
  let hoveredNodeId = null;
  let canClickBoard = false;

  function syncState(state, { canInteract = false } = {}) {
    latestState = state;
    canClickBoard = Boolean(canInteract);

    if (state.categories) updateCategoryColors(state.categories);

    // #15: Dynamic lighting tint based on active card / duel / active turn
    if (state.phase === "DUEL_SETUP" || state.phase === "DUEL_CARD") {
      rimTargetColor.set("#a855f7");
    } else if (state.phase === "CARD" && state.activeCard) {
      const cat = categories[state.activeCard.categoryIndex];
      if (cat) rimTargetColor.set(cat.color);
    } else {
      rimTargetColor.set("#87B7E8");
    }

    reachableSet = new Set(canInteract && state.phase === "MOVE" ? state.reachable || [] : []);
    for (const [nodeId, tile] of tileMeshes.entries()) {
      tile.beacon.visible = reachableSet.has(nodeId);
    }

    const activeIds = new Set(state.players.map((p) => p.id));
    for (const [pid, entry] of pawnEntries.entries()) {
      if (!activeIds.has(pid)) {
        scene.remove(entry.group);
        pawnEntries.delete(pid);
      }
    }

    const worldPositions = computePlayerWorldPositions(state);
    const activePlayerObj = state.players[state.currentPlayerIndex];
    const maxWedges = state.players.reduce((m, p) => Math.max(m, p.wedges.filter(Boolean).length), 0);

    for (const p of state.players) {
      let entry = pawnEntries.get(p.id);
      if (!entry) {
        entry = createPawnMesh(p);
        entry.group.position.copy(worldPositions.get(p.id) || new THREE.Vector3(0, 0.72, 0));
        pawnEntries.set(p.id, entry);
      }

      entry.ringMat.color.set(p.color);
      entry.capMat.color.set(p.color);
      updateNameSprite(entry.nameSprite, p.name, p.color, p.audience || "adult");

      // #10: Leader crown
      const pCount = p.wedges.filter(Boolean).length;
      entry.crown.visible = maxWedges > 0 && pCount === maxWedges && state.phase !== "LOBBY";

      // #8: Detect newly gained wedges -> animated 3D drop + confetti burst!
      for (let i = 0; i < 6; i++) {
        const wasOwned = Boolean(entry.prevWedges[i]);
        const isOwned = Boolean(p.wedges[i]);
        entry.wedges[i].mesh.visible = isOwned;
        if (!wasOwned && isOwned) {
          entry.wedges[i].dropAnim = { start: performance.now(), duration: 680 };
          spawnConfettiBurst(entry.group.position, 28, [categories[i].color, "#facc15", "#ffffff"]);
        }
      }
      entry.prevWedges = [...p.wedges];

      const isActive = activePlayerObj && p.id === activePlayerObj.id && state.phase !== "LOBBY";
      entry.activeHalo.visible = isActive;
      entry.targetPos.copy(worldPositions.get(p.id) || new THREE.Vector3(0, 0.72, 0));

      if (!entry.anim && entry.group.position.distanceTo(entry.targetPos) > 0.01) {
        entry.group.position.copy(entry.targetPos);
      }
    }

    if (state.phase === "VICTORY") {
      celebrateWinner();
    }
  }

  function setCameraPreset(preset) {
    followPawnId = null;
    orbitPawnId = null;
    if (preset === "top") {
      cameraGoal = { pos: new THREE.Vector3(0, 32, 0.01), target: new THREE.Vector3(0, 0.4, 0) };
    } else if (preset === "focus" && latestState) {
      const act = latestState.players[latestState.currentPlayerIndex];
      const node = act ? BOARD[act.nodeId] || BOARD["center"] : BOARD["center"];
      cameraGoal = {
        pos: new THREE.Vector3(node.x * 0.65 + 4, 11.5, node.z * 0.65 + 10.5),
        target: new THREE.Vector3(node.x, 0.6, node.z)
      };
    } else {
      cameraGoal = { pos: new THREE.Vector3(0, 21.5, 22.5), target: new THREE.Vector3(0, 0.3, 0) };
    }
  }

  // Raycasting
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
    followPawnId = null;
  });

  renderer.domElement.addEventListener("pointerup", (e) => {
    if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 6) return;
    if (!canClickBoard) return;
    updatePointer(e);
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(pickableMeshes, false);
    if (!hits.length) return;
    const nodeId = hits[0].object.userData.nodeId;
    if (nodeId && reachableSet.has(nodeId) && typeof onTileClick === "function") {
      onTileClick(nodeId);
    }
  });

  const resizeObserver = new ResizeObserver(() => {
    const w = containerEl.clientWidth || 1;
    const h = containerEl.clientHeight || 1;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  });
  resizeObserver.observe(containerEl);

  // Animation loop
  let rafId = null;
  let lastFrameTime = performance.now();

  function animate(now) {
    rafId = requestAnimationFrame(animate);
    const dt = Math.min(0.05, (now - lastFrameTime) * 0.001);
    lastFrameTime = now;
    const t = now * 0.001;

    // Smooth dynamic rim light tint
    rimLight.color.lerp(rimTargetColor, 0.06);

    // Gentle orbit in lobby
    if (latestState?.phase === "LOBBY" && !cameraGoal) {
      camera.position.x = Math.sin(t * 0.14) * 24;
      camera.position.z = Math.cos(t * 0.14) * 24;
      camera.position.y = 19.5;
      controls.target.set(0, 0.3, 0);
    }

    // Cinematic orbit around a pawn (e.g. Duel landing intro)
    if (orbitPawnId) {
      const oEntry = pawnEntries.get(orbitPawnId);
      if (oEntry) {
        const pPos = oEntry.group.position;
        orbitAngle += dt * 1.45;
        const radius = 8.2;
        controls.target.lerp(new THREE.Vector3(pPos.x, 0.75, pPos.z), 0.14);
        camera.position.lerp(
          new THREE.Vector3(pPos.x + Math.sin(orbitAngle) * radius, 6.8, pPos.z + Math.cos(orbitAngle) * radius),
          0.12
        );
      } else {
        orbitPawnId = null;
      }
    }

    // Cinematic pawn follow during hops
    if (autoCameraEnabled && followPawnId && !orbitPawnId) {
      const fEntry = pawnEntries.get(followPawnId);
      if (fEntry && fEntry.anim) {
        const pPos = fEntry.group.position;
        controls.target.lerp(new THREE.Vector3(pPos.x, 0.6, pPos.z), 0.1);
        camera.position.lerp(new THREE.Vector3(pPos.x * 0.72 + 4, 15.5, pPos.z * 0.72 + 15), 0.06);
      } else {
        followPawnId = null;
      }
    }

    if (cameraGoal) {
      camera.position.lerp(cameraGoal.pos, 0.075);
      controls.target.lerp(cameraGoal.target, 0.075);
      if (camera.position.distanceTo(cameraGoal.pos) < 0.09) cameraGoal = null;
    }

    controls.update();

    // Pulsing duel halos
    const duelPulse = 0.94 + Math.sin(t * 3.8) * 0.1;
    for (const h of duelHalos) {
      h.scale.set(duelPulse, duelPulse, 1);
      h.material.opacity = 0.38 + Math.sin(t * 3.8) * 0.22;
    }

    // Beacons + hover lift + trail flash
    const pulse = 0.92 + Math.sin(t * 5.2) * 0.14;
    for (const [nodeId, tile] of tileMeshes.entries()) {
      if (reachableSet.has(nodeId)) {
        tile.bRing.scale.set(pulse, pulse, 1);
        tile.bPillar.material.opacity = 0.12 + Math.sin(t * 5.2) * 0.08;
      }

      let flash = tileFlashTimers.get(nodeId) || 0;
      if (flash > 0) {
        flash = Math.max(0, flash - dt * 2.2);
        tileFlashTimers.set(nodeId, flash);
      }

      if (nodeId !== "center") {
        const desiredY = tile.baseY + (hoveredNodeId === nodeId ? 0.18 : reachableSet.has(nodeId) ? 0.06 : 0) + flash * 0.12;
        tile.mesh.position.y += (desiredY - tile.mesh.position.y) * 0.22;
      }
    }

    // Pawn hops, wedge drops, crown spin
    for (const entry of pawnEntries.values()) {
      if (entry.activeHalo.visible) {
        const s = 1 + Math.sin(t * 4.5) * 0.1;
        entry.activeHalo.scale.set(s, s, 1);
      }
      if (entry.crown.visible) {
        entry.crown.rotation.y += dt * 1.4;
        entry.crown.position.y = 0.92 + Math.sin(t * 3.4) * 0.07;
      }
      for (const w of entry.wedges) {
        if (w.dropAnim) {
          const p = Math.min(1, (now - w.dropAnim.start) / w.dropAnim.duration);
          const bounce = 1 - Math.abs(Math.cos(p * Math.PI * 1.5)) * (1 - p);
          w.mesh.position.y = w.restY + (1 - bounce) * 2.2;
          if (p >= 1) {
            w.mesh.position.y = w.restY;
            w.dropAnim = null;
          }
        }
      }
      if (entry.anim) {
        const a = entry.anim;
        const p = Math.min(1, (now - a.segStart) / a.segDuration);
        const from = a.waypoints[a.segIndex];
        const to = a.waypoints[a.segIndex + 1];
        entry.group.position.lerpVectors(from.pos, to.pos, p);
        entry.group.position.y += Math.sin(p * Math.PI) * 1.55;

        if (now - a.lastSparkle > 45) {
          a.lastSparkle = now;
          spawnTrailSparkle(entry.group.position, entry.ringMat.color);
        }

        if (p >= 1) {
          tileFlashTimers.set(to.id, 1);
          a.segIndex++;
          a.segStart = now;
          if (a.segIndex >= a.waypoints.length - 1) {
            entry.anim = null;
            entry.group.position.copy(entry.targetPos);
            if (autoCameraEnabled) {
              setTimeout(() => {
                if (followPawnId === null && orbitPawnId === null && latestState?.phase !== "LOBBY") {
                  cameraGoal = { pos: new THREE.Vector3(0, 21.5, 22.5), target: new THREE.Vector3(0, 0.3, 0) };
                }
              }, 350);
            }
          }
        }
      }
    }

    // Die roll + impact shockwave
    if (dieAnim) {
      const p = Math.min(1, (now - dieAnim.start) / dieAnim.duration);
      const ease = 1 - Math.pow(1 - p, 3);
      dieMesh.rotation.x = THREE.MathUtils.lerp(dieAnim.startRot.x, dieAnim.endRot.x, ease);
      dieMesh.rotation.y = THREE.MathUtils.lerp(dieAnim.startRot.y, dieAnim.endRot.y, ease);
      dieMesh.rotation.z = THREE.MathUtils.lerp(dieAnim.startRot.z, dieAnim.endRot.z, ease);
      const bounce = Math.abs(Math.sin(p * Math.PI * 2.5)) * (1 - p) * 4.5;
      dieMesh.position.y = DIE_REST_POS.y + bounce;

      if (p > 0.72 && !dieAnim.didImpact) {
        dieAnim.didImpact = true;
        shockwaveAnim = { start: now, duration: 550 };
      }
      if (p >= 1) {
        const finalRot = DIE_ROTATIONS[dieAnim.targetValue];
        dieMesh.rotation.set(finalRot.x, finalRot.y, finalRot.z);
        dieMesh.position.copy(DIE_REST_POS);
        dieAnim = null;
      }
    }

    if (shockwaveAnim) {
      const sp = Math.min(1, (now - shockwaveAnim.start) / shockwaveAnim.duration);
      const scale = 1 + sp * 3.4;
      shockwave.scale.set(scale, scale, 1);
      shockwave.material.opacity = (1 - sp) * 0.85;
      if (sp >= 1) {
        shockwave.material.opacity = 0;
        shockwaveAnim = null;
      }
    }

    // Update particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.age += dt;
      if (pt.age >= pt.life) {
        scene.remove(pt.mesh);
        pt.mesh.material.dispose();
        particles.splice(i, 1);
        continue;
      }
      pt.vy -= pt.gravity * dt;
      pt.mesh.position.x += pt.vx * dt;
      pt.mesh.position.y += pt.vy * dt;
      pt.mesh.position.z += pt.vz * dt;
      pt.mesh.rotation.x += pt.rotSpeed * dt;
      pt.mesh.rotation.y += pt.rotSpeed * 0.7 * dt;
      pt.mesh.material.opacity = 1 - pt.age / pt.life;
    }

    renderer.render(scene, camera);
  }
  rafId = requestAnimationFrame(animate);

  return {
    syncState,
    animateDiceRoll,
    animatePawnMove,
    updateCategoryColors,
    setTableTheme,
    setDarkMode,
    setAutoCamera,
    startPawnOrbit,
    stopPawnOrbit,
    setCameraPreset,
    celebrateWinner,
    dispose() {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.dispose();
      renderer.dispose();
      envTex.dispose();
      if (renderer.domElement.parentNode === containerEl) {
        containerEl.removeChild(renderer.domElement);
      }
    }
  };
}
