import * as THREE from "three";

const easeOutCubic = (x) => 1 - Math.pow(1 - x, 3);
const easeInQuad = (x) => x * x;

/**
 * Find a bone inside the loaded GLTF model root, tolerating Blender dot names
 * ("Hand.L") vs sanitized Three.js names ("HandL").
 */
function findBone(root, name) {
  let found = null;
  const sanitized = name.replace(/\./g, "");
  root.traverse((obj) => {
    if (found) return;
    if (obj.isBone && (obj.name === name || obj.name === sanitized)) {
      found = obj;
    }
  });
  return found;
}

/**
 * Create a transparent PS1-styled prop material that shares the character's
 * GTE vertex snapping uniforms so props feel natively rendered on PS1 hardware.
 */
function createPS1PropMaterial(opts, sharedUniforms) {
  const {
    color = 0xffffff,
    map = null,
    opacity = 1.0,
    unlit = false,
    side = THREE.FrontSide,
    blending = THREE.NormalBlending,
    depthWrite = true,
  } = opts;

  if (map) {
    map.magFilter = THREE.NearestFilter;
    map.minFilter = THREE.NearestFilter;
    map.generateMipmaps = false;
    map.colorSpace = THREE.SRGBColorSpace;
    map.needsUpdate = true;
  }

  const MatClass = unlit ? THREE.MeshBasicMaterial : THREE.MeshLambertMaterial;
  const mat = new MatClass({
    color,
    map,
    transparent: true,
    opacity,
    side,
    blending,
    depthWrite,
  });
  mat.userData.baseOpacity = opacity;
  mat.userData.defaultDepthWrite = depthWrite;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSnapGrid = sharedUniforms.uSnapGrid;
    shader.uniforms.uSnapEnabled = sharedUniforms.uSnapEnabled;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
uniform vec2 uSnapGrid;
uniform float uSnapEnabled;`
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
if ( uSnapEnabled > 0.5 ) {
  vec4 ps1Clip = gl_Position;
  float invW = 1.0 / max( abs( ps1Clip.w ), 0.0001 );
  vec3 ndc = ps1Clip.xyz * invW;
  ndc.xy = floor( uSnapGrid * ndc.xy + 0.5 ) / uSnapGrid;
  gl_Position.xyz = ndc * ps1Clip.w;
}`
      );
  };
  mat.customProgramCacheKey = () => `ps1-prop-${unlit ? "basic" : "lambert"}-v1`;
  return mat;
}

function collectMaterials(group) {
  const mats = new Set();
  group.traverse((obj) => {
    if (!obj.isMesh && !obj.isLineSegments && !obj.isPoints) return;
    const arr = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of arr) {
      if (m) mats.add(m);
    }
  });
  return Array.from(mats);
}

// ---------------------------------------------------------------------------
// 1. Dashboard Props: Magnifying Glass + Floating 3D Bar-Chart Dashboard
// ---------------------------------------------------------------------------
function buildMagnifyingGlass(sharedUniforms) {
  const g = new THREE.Group();
  g.name = "Prop_MagnifyingGlass";

  const woodMat = createPS1PropMaterial({ color: 0x5c3621 }, sharedUniforms);
  const rimMat = createPS1PropMaterial({ color: 0xb8c4cc }, sharedUniforms);
  const lensMat = createPS1PropMaterial(
    { color: 0x9ef0ff, opacity: 0.42, unlit: true, side: THREE.DoubleSide, depthWrite: false },
    sharedUniforms
  );

  // Handle extending along +Y from origin (grip point)
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.019, 0.17, 6), woodMat);
  handle.position.y = 0.06;
  g.add(handle);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.020, 0.025, 6), rimMat);
  collar.position.y = 0.145;
  g.add(collar);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.014, 5, 10), rimMat);
  rim.position.y = 0.24;
  g.add(rim);

  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.078, 10), lensMat);
  lens.position.y = 0.24;
  g.add(lens);

  // Subtle retro specular diagonal glint strip on the lens
  const glintMat = createPS1PropMaterial(
    { color: 0xffffff, opacity: 0.65, unlit: true, side: THREE.DoubleSide, depthWrite: false },
    sharedUniforms
  );
  const glint = new THREE.Mesh(new THREE.PlaneGeometry(0.016, 0.095), glintMat);
  glint.position.set(-0.026, 0.252, 0.004);
  glint.rotation.z = -0.55;
  g.add(glint);

  return g;
}

function buildDataDashboard(sharedUniforms) {
  const g = new THREE.Group();
  g.name = "Prop_DataDashboard";

  const panelW = 0.68;
  const panelH = 0.44;

  // Translucent dark-teal retro glass back panel
  const glassMat = createPS1PropMaterial(
    { color: 0x0b2e36, opacity: 0.44, unlit: true, side: THREE.DoubleSide, depthWrite: false },
    sharedUniforms
  );
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(panelW, panelH), glassMat);
  g.add(panel);

  // Crisp glowing cyan frame border
  const frameMat = createPS1PropMaterial(
    { color: 0x5ef2ff, opacity: 0.92, unlit: true, depthWrite: false },
    sharedUniforms
  );
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(panelW, panelH, 0.016)),
    new THREE.LineBasicMaterial({ color: 0x5ef2ff, transparent: true, opacity: 0.92 })
  );
  edges.material.userData.baseOpacity = 0.92;
  edges.material.userData.defaultDepthWrite = false;
  g.add(edges);

  // Subtle header strip bar (retro UI chrome)
  const headerBar = new THREE.Mesh(new THREE.PlaneGeometry(panelW - 0.04, 0.036), frameMat);
  headerBar.position.set(0, panelH * 0.5 - 0.04, 0.012);
  g.add(headerBar);

  // 3 horizontal chart gridlines
  const gridMat = createPS1PropMaterial(
    { color: 0x7ef7ff, opacity: 0.32, unlit: true, side: THREE.DoubleSide, depthWrite: false },
    sharedUniforms
  );
  for (let i = 0; i < 3; i++) {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(panelW - 0.10, 0.006), gridMat);
    line.position.set(0, -0.14 + i * 0.11, 0.010);
    g.add(line);
  }

  // 6 colorful low-poly 3D floating bar-chart columns
  const barColors = [0x38bdf8, 0xfb7185, 0xfbbf24, 0x34d399, 0x60a5fa, 0xfde047];
  const baseHeights = [0.16, 0.25, 0.19, 0.29, 0.22, 0.27];
  const bars = [];
  const baseY = -0.165;
  for (let i = 0; i < 6; i++) {
    const bMat = createPS1PropMaterial({ color: barColors[i], opacity: 0.96, unlit: true }, sharedUniforms);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.068, 1.0, 0.038), bMat);
    const bx = -0.225 + i * 0.090;
    bar.position.set(bx, baseY + baseHeights[i] * 0.5, 0.030);
    bar.scale.y = baseHeights[i];
    g.add(bar);
    bars.push({ mesh: bar, baseH: baseHeights[i], phase: i * 1.1 });
  }

  g.userData.updateDashboard = (elapsed) => {
    for (const b of bars) {
      const h = b.baseH * (0.78 + 0.28 * Math.sin(elapsed * 2.6 + b.phase));
      b.mesh.scale.y = h;
      b.mesh.position.y = baseY + h * 0.5;
    }
    g.position.y += Math.sin(elapsed * 2.1) * 0.014;
  };

  return g;
}

// ---------------------------------------------------------------------------
// 2. Aha! Prop: Glowing Faceted Lightbulb + Sparkle Rays
// ---------------------------------------------------------------------------
function buildLightbulb(sharedUniforms) {
  const g = new THREE.Group();
  g.name = "Prop_AhaLightbulb";

  const bulbMat = createPS1PropMaterial(
    { color: 0xfff078, opacity: 0.98, unlit: true },
    sharedUniforms
  );
  const glowMat = createPS1PropMaterial(
    { color: 0xffe066, opacity: 0.28, unlit: true, depthWrite: false },
    sharedUniforms
  );
  const baseMat = createPS1PropMaterial({ color: 0xc2934b }, sharedUniforms);

  const bulb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.090, 0), bulbMat);
  bulb.position.y = 0.07;
  g.add(bulb);

  const halo = new THREE.Mesh(new THREE.IcosahedronGeometry(0.145, 0), glowMat);
  halo.position.y = 0.07;
  g.add(halo);

  const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.030, 0.055, 6), baseMat);
  screw.position.y = -0.025;
  g.add(screw);

  // 6 tiny radiating sparkle rays
  const rayMat = createPS1PropMaterial(
    { color: 0xffffff, opacity: 0.95, unlit: true, depthWrite: false },
    sharedUniforms
  );
  const rayGroup = new THREE.Group();
  rayGroup.position.y = 0.07;
  const rayAngles = [0, 60, 120, 180, 240, 300];
  for (const deg of rayAngles) {
    const rad = THREE.MathUtils.degToRad(deg);
    const ray = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.070, 0.012), rayMat);
    const dist = 0.175;
    ray.position.set(Math.cos(rad) * dist, Math.sin(rad) * dist, 0);
    ray.rotation.z = rad - Math.PI * 0.5;
    rayGroup.add(ray);
  }
  g.add(rayGroup);

  g.userData.updateAha = (elapsed, normTime) => {
    // Pulse strongly during the AHA hold (t in 0.28..0.86)
    const active = normTime >= 0.24 && normTime <= 0.88 ? 1.0 : 0.35;
    const pulse = 0.92 + 0.14 * Math.sin(elapsed * 9.0);
    halo.scale.setScalar(pulse * (0.75 + 0.35 * active));
    rayGroup.rotation.z = elapsed * 0.9;
    rayGroup.scale.setScalar(0.85 + 0.22 * active + 0.10 * Math.sin(elapsed * 10.0));
  };

  return g;
}

// ---------------------------------------------------------------------------
// 3. Notes Props: Open Notebook + Yellow Pencil
// ---------------------------------------------------------------------------
function buildNotebook(sharedUniforms) {
  const g = new THREE.Group();
  g.name = "Prop_Notebook";

  // Crisp 64x48 NearestFilter notebook pages texture
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 48;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#f4ebd8";
  ctx.fillRect(0, 0, 64, 48);
  // Subtle margin line
  ctx.fillStyle = "#d99a9a";
  ctx.fillRect(9, 0, 1, 48);
  // Retro note lines & bullet dots
  for (let y = 7; y < 44; y += 6) {
    ctx.fillStyle = "#b8c7d4";
    ctx.fillRect(4, y + 3, 56, 1);
    if (y <= 32) {
      ctx.fillStyle = "#334155";
      ctx.fillRect(5, y, 2, 2);
      const len = 18 + ((y * 13) % 28);
      ctx.fillRect(11, y, len, 2);
    }
  }
  const pageTex = new THREE.CanvasTexture(canvas);

  const coverMat = createPS1PropMaterial({ color: 0x1e3a5f }, sharedUniforms);
  const pageMat = createPS1PropMaterial({ map: pageTex }, sharedUniforms);
  const wireMat = createPS1PropMaterial({ color: 0x9ca3af }, sharedUniforms);

  // Left and right slightly angled open pages
  const leftCover = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.014, 0.22), coverMat);
  leftCover.position.set(-0.082, -0.008, 0);
  leftCover.rotation.z = 0.14;
  g.add(leftCover);

  const leftPage = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.012, 0.20), pageMat);
  leftPage.position.set(-0.078, 0.004, 0);
  leftPage.rotation.z = 0.14;
  g.add(leftPage);

  const rightCover = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.014, 0.22), coverMat);
  rightCover.position.set(0.082, -0.008, 0);
  rightCover.rotation.z = -0.14;
  g.add(rightCover);

  const rightPage = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.012, 0.20), pageMat);
  rightPage.position.set(0.078, 0.004, 0);
  rightPage.rotation.z = -0.14;
  g.add(rightPage);

  // Spine rings
  for (let i = -2; i <= 2; i++) {
    const ring = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.018, 0.010), wireMat);
    ring.position.set(0, 0.004, i * 0.036);
    g.add(ring);
  }

  return g;
}

function buildPencil(sharedUniforms) {
  const g = new THREE.Group();
  g.name = "Prop_Pencil";

  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.011, 0.011, 0.19, 6),
    createPS1PropMaterial({ color: 0xfacc15 }, sharedUniforms)
  );
  shaft.position.y = 0.02;
  g.add(shaft);

  const ferrule = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.012, 0.020, 6),
    createPS1PropMaterial({ color: 0xcbd5e1 }, sharedUniforms)
  );
  ferrule.position.y = 0.12;
  g.add(ferrule);

  const eraser = new THREE.Mesh(
    new THREE.CylinderGeometry(0.011, 0.011, 0.022, 6),
    createPS1PropMaterial({ color: 0xf472b6 }, sharedUniforms)
  );
  eraser.position.y = 0.14;
  g.add(eraser);

  const cone = new THREE.Mesh(
    new THREE.ConeGeometry(0.011, 0.038, 6),
    createPS1PropMaterial({ color: 0xe6c39c }, sharedUniforms)
  );
  cone.position.y = -0.092;
  cone.rotation.x = Math.PI;
  g.add(cone);

  const tip = new THREE.Mesh(
    new THREE.ConeGeometry(0.004, 0.014, 6),
    createPS1PropMaterial({ color: 0x1e293b }, sharedUniforms)
  );
  tip.position.y = -0.110;
  tip.rotation.x = Math.PI;
  g.add(tip);

  return g;
}

// ---------------------------------------------------------------------------
// 4. Whiteboard Props: Stand + Progressive Flow Diagram Canvas + Marker
// ---------------------------------------------------------------------------
function drawFlowDiagram(ctx, W, H, p) {
  // Clean off-white dry-erase surface with faint dot grid
  ctx.fillStyle = "#f4f6f8";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#dfe5ec";
  for (let x = 8; x < W; x += 12) {
    for (let y = 8; y < H; y += 12) {
      ctx.fillRect(x, y, 1, 1);
    }
  }

  const drawBox = (x, y, w, h, fill, stroke, label) => {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
    if (label) {
      ctx.fillStyle = stroke;
      ctx.fillRect(x + 5, y + Math.floor(h / 2) - 1, w - 10, 2);
    }
  };

  const drawArrow = (x0, y0, x1, y1, color = "#334155") => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    // Crisp retro arrowhead
    const ang = Math.atan2(y1 - y0, x1 - x0);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 - 5 * Math.cos(ang - 0.6), y1 - 5 * Math.sin(ang - 0.6));
    ctx.lineTo(x1 - 5 * Math.cos(ang + 0.6), y1 - 5 * Math.sin(ang + 0.6));
    ctx.closePath();
    ctx.fill();
  };

  if (p < 0.01) {
    // Brief spark doodle during the idea beat
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, 6, 0, Math.PI * 2);
    ctx.stroke();
    return;
  }

  // Stage 1: Teal Start box (0.01..0.16)
  if (p >= 0.04) drawBox(10, 12, 34, 18, "#ccf2f4", "#0e7490", true);
  // Arrow 1 -> Diamond (0.16..0.28)
  if (p >= 0.18) drawArrow(44, 21, 56, 21, "#0e7490");
  // Stage 2: Orange Decision Diamond (0.28..0.44)
  if (p >= 0.28) {
    ctx.fillStyle = "#ffedd5";
    ctx.strokeStyle = "#ea580c";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(72, 8);
    ctx.lineTo(88, 21);
    ctx.lineTo(72, 34);
    ctx.lineTo(56, 21);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  // Branching arrows (0.44..0.56)
  if (p >= 0.44) {
    drawArrow(72, 34, 42, 48, "#ea580c");
    drawArrow(82, 29, 92, 48, "#ea580c");
  }
  // Stage 3: Two Blue Process Boxes (0.56..0.72)
  if (p >= 0.54) drawBox(14, 48, 38, 16, "#dbeafe", "#1d4ed8", true);
  if (p >= 0.64) drawBox(74, 48, 38, 16, "#dbeafe", "#1d4ed8", true);
  // Converging arrows (0.72..0.84)
  if (p >= 0.74) {
    drawArrow(33, 64, 54, 75, "#1d4ed8");
    drawArrow(93, 64, 74, 75, "#1d4ed8");
  }
  // Stage 4: Gold Goal Box (0.84..1.0)
  if (p >= 0.84) {
    drawBox(44, 73, 40, 16, "#fef3c7", "#b45309", true);
    ctx.fillStyle = "#eab308";
    ctx.fillRect(62, 78, 4, 6);
    ctx.fillRect(61, 79, 6, 4);
  }
}

function buildWhiteboard(sharedUniforms) {
  const g = new THREE.Group();
  g.name = "Prop_Whiteboard";

  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  drawFlowDiagram(ctx, 128, 96, 1.0);
  const boardTex = new THREE.CanvasTexture(canvas);

  const boardW = 0.72;
  const boardH = 0.54;
  const boardCenterY = 0.0;

  const frameMat = createPS1PropMaterial({ color: 0x94a3b8 }, sharedUniforms);
  const legMat = createPS1PropMaterial({ color: 0x334155 }, sharedUniforms);
  const faceMat = createPS1PropMaterial({ map: boardTex, unlit: true }, sharedUniforms);

  const bezel = 0.025;
  const coreDepth = 0.028;
  const bezelDepth = 0.034;

  // Single multi-material board core: +Z face renders canvas directly (zero coplanar backing z-fighting)
  const boardCore = new THREE.Mesh(
    new THREE.BoxGeometry(boardW, boardH, coreDepth),
    [frameMat, frameMat, frameMat, frameMat, faceMat, frameMat]
  );
  boardCore.position.set(0, boardCenterY, 0);
  g.add(boardCore);

  // Non-overlapping perimeter bezel bars around the board edges
  for (const sy of [-1, 1]) {
    const hBar = new THREE.Mesh(
      new THREE.BoxGeometry(boardW + bezel * 2, bezel, bezelDepth),
      frameMat
    );
    hBar.position.set(0, boardCenterY + sy * (boardH * 0.5 + bezel * 0.5), 0);
    g.add(hBar);
  }
  for (const sx of [-1, 1]) {
    const vBar = new THREE.Mesh(
      new THREE.BoxGeometry(bezel, boardH, bezelDepth),
      frameMat
    );
    vBar.position.set(sx * (boardW * 0.5 + bezel * 0.5), boardCenterY, 0);
    g.add(vBar);
  }

  // Marker tray flush against the front face of the bottom bezel bar
  const trayDepth = 0.054;
  const tray = new THREE.Mesh(
    new THREE.BoxGeometry(boardW * 0.75, 0.022, trayDepth),
    frameMat
  );
  tray.position.set(0, boardCenterY - (boardH * 0.5 + bezel * 0.5), bezelDepth * 0.5 + trayDepth * 0.5);
  g.add(tray);

  // Two easel stand legs extending down to floor (since board sits at y=1.22, legs reach -1.22)
  for (const sx of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 1.02, 5), legMat);
    leg.position.set(sx * (boardW * 0.42), -0.74, -0.01);
    g.add(leg);

    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.026, 0.28), legMat);
    foot.position.set(sx * (boardW * 0.42), -1.23, 0.0);
    g.add(foot);
  }

  let lastQuantized = -1;
  g.userData.updateWhiteboard = (normTime) => {
    let p = 0.0;
    if (normTime < 0.20) {
      p = 0.0;
    } else if (normTime < 0.90) {
      p = (normTime - 0.20) / 0.70;
    } else {
      p = 1.0;
    }
    const q = Math.round(p * 24);
    if (q !== lastQuantized) {
      lastQuantized = q;
      drawFlowDiagram(ctx, 128, 96, p);
      boardTex.needsUpdate = true;
    }
  };

  return g;
}

function buildMarker(sharedUniforms) {
  const g = new THREE.Group();
  g.name = "Prop_Marker";

  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.012, 0.14, 6),
    createPS1PropMaterial({ color: 0xf1f5f9 }, sharedUniforms)
  );
  barrel.position.y = 0.02;
  g.add(barrel);

  const grip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.013, 0.013, 0.036, 6),
    createPS1PropMaterial({ color: 0x0284c7 }, sharedUniforms)
  );
  grip.position.y = -0.055;
  g.add(grip);

  const tip = new THREE.Mesh(
    new THREE.ConeGeometry(0.008, 0.024, 5),
    createPS1PropMaterial({ color: 0x0f172a }, sharedUniforms)
  );
  tip.position.y = -0.082;
  tip.rotation.x = Math.PI;
  g.add(tip);

  return g;
}

// ---------------------------------------------------------------------------
// 5. Magic Prop: Flowing Core Orb + 120 White-Yellow Converging Particles
// ---------------------------------------------------------------------------
function buildMagicSystem(sharedUniforms) {
  const root = new THREE.Group();
  root.name = "Prop_MagicSystem";

  // Flowing center orb (white hot core + warm yellow outer glow)
  const coreGroup = new THREE.Group();
  const coreMat = createPS1PropMaterial(
    { color: 0xffffff, opacity: 0.95, unlit: true, blending: THREE.AdditiveBlending, depthWrite: false },
    sharedUniforms
  );
  const outerMat = createPS1PropMaterial(
    { color: 0xffe45e, opacity: 0.42, unlit: true, blending: THREE.AdditiveBlending, depthWrite: false },
    sharedUniforms
  );
  const coreMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.058, 0), coreMat);
  const outerMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.115, 0), outerMat);
  coreGroup.add(coreMesh, outerMesh);
  root.add(coreGroup);

  // 120 magical glowing particles streaming from both hands into the flowing center!
  const COUNT = 120;
  const positions = new Float32Array(COUNT * 3);
  const colors = new Float32Array(COUNT * 3);
  const sizes = new Float32Array(COUNT);
  const ages = new Float32Array(COUNT);
  const lifetimes = new Float32Array(COUNT);
  const seeds = new Float32Array(COUNT * 3);
  const origins = new Float32Array(COUNT * 3);

  const resetParticle = (i, originVec, preAge = 0) => {
    ages[i] = preAge;
    lifetimes[i] = 0.75 + Math.random() * 0.65;
    origins[i * 3] = originVec.x + (Math.random() - 0.5) * 0.08;
    origins[i * 3 + 1] = originVec.y + (Math.random() - 0.5) * 0.08;
    origins[i * 3 + 2] = originVec.z + (Math.random() - 0.5) * 0.08;
    seeds[i * 3] = Math.random() * Math.PI * 2;
    seeds[i * 3 + 1] = 0.08 + Math.random() * 0.14; // spiral radius
    seeds[i * 3 + 2] = Math.random() < 0.5 ? 1 : -1; // swirl dir
  };

  const defaultOrigin = new THREE.Vector3(0, 1.25, 0.45);
  for (let i = 0; i < COUNT; i++) {
    resetParticle(i, defaultOrigin, Math.random() * 1.1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));

  const pMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uGlobalOpacity: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      varying vec3 vColor;
      void main() {
        vColor = aColor;
        vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
        gl_PointSize = clamp( aSize * ( 28.0 / max( -mvPosition.z, 0.4 ) ), 1.0, 26.0 );
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uGlobalOpacity;
      varying vec3 vColor;
      void main() {
        vec2 p = gl_PointCoord - vec2( 0.5 );
        float d = length( p );
        // Crisp retro diamond/star glow kernel
        float star = max( 0.0, 1.0 - ( abs( p.x ) + abs( p.y ) ) * 2.1 );
        float core = smoothstep( 0.50, 0.08, d );
        float glow = max( core * 0.85, star * 1.15 );
        if ( glow < 0.05 ) discard;
        gl_FragColor = vec4( vColor * ( 1.15 * glow ), glow * uGlobalOpacity );
      }
    `,
  });

  const points = new THREE.Points(geo, pMat);
  points.frustumCulled = false;
  root.add(points);

  const tmpCenter = new THREE.Vector3();
  const tmpL = new THREE.Vector3();
  const tmpR = new THREE.Vector3();
  const tmpColWhite = new THREE.Color(0xffffff);
  const tmpColYellow = new THREE.Color(0xfff078);
  const tmpColAmber = new THREE.Color(0xffbe3b);
  const tmpCol = new THREE.Color();

  const updateMagic = (dt, elapsed, fade, handLBone, handRBone) => {
    const active = fade > 0.005;
    root.visible = active;
    if (!active) return;

    const e = easeOutCubic(fade);
    // Flowing figure-8 center point in front of Alexis's chest
    tmpCenter.set(
      0.08 * Math.sin(elapsed * 2.0),
      1.28 + 0.07 * Math.sin(elapsed * 3.0),
      0.52 + 0.05 * Math.cos(elapsed * 2.0)
    );
    coreGroup.position.copy(tmpCenter);
    coreGroup.rotation.set(elapsed * 1.8, elapsed * 2.4, 0);
    const orbPulse = 0.88 + 0.22 * Math.sin(elapsed * 8.0);
    coreGroup.scale.setScalar(e * orbPulse);
    coreMat.opacity = 0.95 * e;
    outerMat.opacity = 0.42 * e;
    pMat.uniforms.uGlobalOpacity.value = e;

    if (handLBone) handLBone.getWorldPosition(tmpL);
    else tmpL.set(0.32, 1.24, 0.44);
    if (handRBone) handRBone.getWorldPosition(tmpR);
    else tmpR.set(-0.32, 1.24, 0.44);

    for (let i = 0; i < COUNT; i++) {
      ages[i] += dt;
      if (ages[i] >= lifetimes[i]) {
        const origin = i % 2 === 0 ? tmpL : tmpR;
        resetParticle(i, origin, 0);
      }
      const u = Math.min(1.0, ages[i] / lifetimes[i]);
      const pull = easeInQuad(u);
      const angle = seeds[i * 3] + u * 5.2 * seeds[i * 3 + 2];
      const rad = seeds[i * 3 + 1] * (1.0 - pull) * Math.sin(u * Math.PI);

      // Trail from live hand origin into the flowing center point!
      const ox = origins[i * 3];
      const oy = origins[i * 3 + 1];
      const oz = origins[i * 3 + 2];
      positions[i * 3] = ox + (tmpCenter.x - ox) * pull + Math.cos(angle) * rad;
      positions[i * 3 + 1] = oy + (tmpCenter.y - oy) * pull + Math.sin(angle * 0.8) * rad;
      positions[i * 3 + 2] = oz + (tmpCenter.z - oz) * pull + Math.sin(angle) * rad;

      // White -> lemon yellow -> warm golden amber as particles converge
      if (u < 0.45) {
        tmpCol.lerpColors(tmpColWhite, tmpColYellow, u / 0.45);
      } else {
        tmpCol.lerpColors(tmpColYellow, tmpColAmber, (u - 0.45) / 0.55);
      }
      const twinkle = 0.82 + 0.28 * Math.sin(elapsed * 18.0 + seeds[i * 3]);
      colors[i * 3] = tmpCol.r * twinkle;
      colors[i * 3 + 1] = tmpCol.g * twinkle;
      colors[i * 3 + 2] = tmpCol.b * twinkle;
      sizes[i] = (1.0 - u * 0.55) * (0.9 + 0.6 * Math.sin(u * Math.PI)) * 1.15;
    }

    geo.attributes.position.needsUpdate = true;
    geo.attributes.aColor.needsUpdate = true;
    geo.attributes.aSize.needsUpdate = true;
  };

  return { root, updateMagic };
}

// ---------------------------------------------------------------------------
// 6. Talk Props: Handheld Microphone + Slide Clicker
// ---------------------------------------------------------------------------
function buildMicrophone(sharedUniforms) {
  const g = new THREE.Group();
  g.name = "Prop_Microphone";

  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.020, 0.015, 0.165, 7),
    createPS1PropMaterial({ color: 0x262930 }, sharedUniforms)
  );
  body.position.y = 0.0;
  g.add(body);

  const ring = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.024, 0.016, 7),
    createPS1PropMaterial({ color: 0xcbd5e1 }, sharedUniforms)
  );
  ring.position.y = 0.085;
  g.add(ring);

  const grille = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.042, 0),
    createPS1PropMaterial({ color: 0xa1a8b3 }, sharedUniforms)
  );
  grille.position.y = 0.125;
  g.add(grille);

  const led = new THREE.Mesh(
    new THREE.BoxGeometry(0.008, 0.008, 0.008),
    createPS1PropMaterial({ color: 0xef4444, unlit: true }, sharedUniforms)
  );
  led.position.set(0, 0.04, 0.020);
  g.add(led);

  return g;
}

function buildSlideClicker(sharedUniforms) {
  const g = new THREE.Group();
  g.name = "Prop_SlideClicker";

  // Oriented along local +Y (Hand.R bone/palm axis) so lower half is clasped in hand and front/LED extend clearly
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.032, 0.135, 0.026),
    createPS1PropMaterial({ color: 0x1e2028 }, sharedUniforms)
  );
  body.position.set(0, 0.028, 0);
  g.add(body);

  const btnMat = createPS1PropMaterial({ color: 0x94a3b8 }, sharedUniforms);
  const nextBtn = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.022, 0.008), btnMat);
  nextBtn.position.set(0, 0.054, 0.015);
  g.add(nextBtn);

  const backBtn = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, 0.008), btnMat);
  backBtn.position.set(0, 0.024, 0.015);
  g.add(backBtn);

  const ledMat = createPS1PropMaterial({ color: 0x22c55e, unlit: true }, sharedUniforms);
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.010, 0.010), ledMat);
  led.position.set(0, 0.094, 0.005);
  g.add(led);

  g.userData.updateClicker = (normTime) => {
    const c1 = Math.exp(-Math.pow((normTime - 0.35) / 0.045, 2));
    const c2 = Math.exp(-Math.pow((normTime - 0.78) / 0.045, 2));
    const flash = Math.min(1, c1 + c2);
    ledMat.color.setHex(flash > 0.35 ? 0x86efac : 0x15803d);
  };

  return g;
}

// ---------------------------------------------------------------------------
// Prop Manager: Outward-Slide + Opacity-Fade Lifecycle for All 6 Prop Sets
// ---------------------------------------------------------------------------
export function createPS1PropManager({ scene, modelRoot, sharedUniforms }) {
  const handL = findBone(modelRoot, "Hand.L");
  const handR = findBone(modelRoot, "Hand.R");
  const head = findBone(modelRoot, "Head");

  const props = [];

  const registerProp = ({
    group,
    animName,
    anchorBone = null,
    worldPos = null,
    worldEuler = null,
    localOffset = new THREE.Vector3(),
    localEuler = new THREE.Euler(),
    outwardOffset = new THREE.Vector3(0, 0.15, 0.30),
    onUpdate = null,
  }) => {
    group.visible = false;
    scene.add(group);
    props.push({
      group,
      animName,
      anchorBone,
      worldPos,
      worldEuler,
      localOffset,
      localEuler,
      outwardOffset,
      materials: collectMaterials(group),
      fade: 0,
      onUpdate,
    });
  };

  // 1. Dashboard: Magnifying Glass (Hand.R) + Floating Data Dashboard (world)
  const magGlass = buildMagnifyingGlass(sharedUniforms);
  registerProp({
    group: magGlass,
    animName: "Dashboard",
    anchorBone: handR,
    localOffset: new THREE.Vector3(0.01, 0.06, 0.02),
    localEuler: new THREE.Euler(0.18, 0.0, 0.0),
    outwardOffset: new THREE.Vector3(-0.36, 0.12, 0.25),
  });

  const dashboard = buildDataDashboard(sharedUniforms);
  registerProp({
    group: dashboard,
    animName: "Dashboard",
    worldPos: new THREE.Vector3(-0.56, 1.18, 0.56),
    worldEuler: new THREE.Euler(0, 0.36, 0),
    outwardOffset: new THREE.Vector3(-0.42, 0.14, 0.36),
    onUpdate: (elapsed) => dashboard.userData.updateDashboard(elapsed),
  });

  // 2. Aha!: Glowing Lightbulb floating above Head
  const lightbulb = buildLightbulb(sharedUniforms);
  registerProp({
    group: lightbulb,
    animName: "Aha",
    anchorBone: head,
    localOffset: new THREE.Vector3(0, 0.42, 0.02),
    localEuler: new THREE.Euler(0, 0, 0),
    outwardOffset: new THREE.Vector3(0, 0.36, 0.08),
    onUpdate: (elapsed, normTime) => lightbulb.userData.updateAha(elapsed, normTime),
  });

  // 3. Notes: Open Notebook (Hand.L, tilted up & toward face) + Pencil (Hand.R, tip aimed onto page)
  const upAxis = new THREE.Vector3(0, 1, 0);
  const notebook = buildNotebook(sharedUniforms);
  registerProp({
    group: notebook,
    animName: "Notes",
    anchorBone: handL,
    localOffset: new THREE.Vector3(-0.02, 0.06, 0.03),
    localEuler: new THREE.Euler(0, 0, 0),
    outwardOffset: new THREE.Vector3(0.40, 0.08, 0.24),
    onUpdate: () => {
      // Nudge slightly up/forward so left palm cradles cleanly underneath the cover
      notebook.position.x -= 0.02;
      notebook.position.y += 0.036;
      notebook.position.z += 0.045;
      // Override Hand.L bone roll so open pages (+Y normal) always face up & toward Alexis's face (-Z)
      notebook.rotation.set(-0.34, 0.08, 0.0);
    },
  });

  const pencil = buildPencil(sharedUniforms);
  const pencilUpDir = new THREE.Vector3(-0.52, 0.78, 0.34).normalize();
  registerProp({
    group: pencil,
    animName: "Notes",
    anchorBone: handR,
    localOffset: new THREE.Vector3(0.0, 0.055, 0.01),
    localEuler: new THREE.Euler(0, 0, 0),
    outwardOffset: new THREE.Vector3(-0.40, 0.10, 0.24),
    onUpdate: () => {
      // Nudge tip up/inward so graphite stays cleanly on the open cream page during scribble stroke
      pencil.position.x += 0.015;
      pencil.position.y += 0.048;
      pencil.position.z -= 0.015;
      // Graphite tip is on local -Y, eraser on +Y: aims tip neatly onto the right open notebook page
      pencil.quaternion.setFromUnitVectors(upAxis, pencilUpDir);
    },
  });

  // 4. Whiteboard: Easel with live Flow Diagram (world left) + Marker (Hand.R)
  const whiteboard = buildWhiteboard(sharedUniforms);
  registerProp({
    group: whiteboard,
    animName: "Whiteboard",
    worldPos: new THREE.Vector3(-0.66, 1.24, 0.22),
    worldEuler: new THREE.Euler(0, 0.50, 0),
    outwardOffset: new THREE.Vector3(-0.56, 0.04, 0.18),
    onUpdate: (_elapsed, normTime) => whiteboard.userData.updateWhiteboard(normTime),
  });

  const marker = buildMarker(sharedUniforms);
  registerProp({
    group: marker,
    animName: "Whiteboard",
    anchorBone: handR,
    localOffset: new THREE.Vector3(0.0, 0.06, 0.02),
    localEuler: new THREE.Euler(0.45, 0.0, -0.30),
    outwardOffset: new THREE.Vector3(-0.34, 0.08, 0.22),
  });

  // 5. Magic: Flowing Core Orb + 120 Converging White-Yellow Particles
  const magicSys = buildMagicSystem(sharedUniforms);
  scene.add(magicSys.root);
  let magicFade = 0;

  // 6. Talk: Microphone (Hand.L, aimed directly toward mouth/face) + Slide Clicker (Hand.R, seated inside grip)
  const mic = buildMicrophone(sharedUniforms);
  const tmpMouth = new THREE.Vector3();
  const tmpDirToMouth = new THREE.Vector3();
  registerProp({
    group: mic,
    animName: "Talk",
    anchorBone: handL,
    localOffset: new THREE.Vector3(0.0, 0.065, 0.0),
    localEuler: new THREE.Euler(0, 0, 0),
    outwardOffset: new THREE.Vector3(0.40, 0.08, 0.22),
    onUpdate: () => {
      if (!head) return;
      head.getWorldPosition(tmpMouth);
      tmpMouth.x += 0.0;
      tmpMouth.y += 0.06;
      tmpMouth.z += 0.09;
      tmpDirToMouth.subVectors(tmpMouth, mic.position);
      if (tmpDirToMouth.lengthSq() > 1e-5) {
        tmpDirToMouth.normalize();
        mic.quaternion.setFromUnitVectors(upAxis, tmpDirToMouth);
      }
    },
  });

  const clicker = buildSlideClicker(sharedUniforms);
  registerProp({
    group: clicker,
    animName: "Talk",
    anchorBone: handR,
    localOffset: new THREE.Vector3(0.014, 0.084, 0.016),
    localEuler: new THREE.Euler(0, 0, 0),
    outwardOffset: new THREE.Vector3(-0.40, 0.08, 0.24),
    onUpdate: (_elapsed, normTime) => clicker.userData.updateClicker(normTime),
  });

  let activeAnim = null;
  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpOffsetWorld = new THREE.Vector3();
  const localQuat = new THREE.Quaternion();

  const setAnimation = (name) => {
    activeAnim = name;
  };

  const update = (dt, elapsed, animTime = 0, animDuration = 1) => {
    const normTime = animDuration > 0 ? (animTime % animDuration) / animDuration : 0;

    for (const p of props) {
      const target = activeAnim === p.animName ? 1 : 0;
      const rate = target > p.fade ? dt / 0.45 : dt / 0.28;
      if (target > p.fade) p.fade = Math.min(1, p.fade + rate);
      else if (target < p.fade) p.fade = Math.max(0, p.fade - rate);

      if (p.fade <= 0.005) {
        p.group.visible = false;
        continue;
      }

      p.group.visible = true;
      const e = target >= 1 || p.fade > 0.5 ? easeOutCubic(p.fade) : easeInQuad(p.fade);
      const slideInv = 1 - e;

      if (p.anchorBone) {
        p.anchorBone.getWorldPosition(tmpPos);
        p.anchorBone.getWorldQuaternion(tmpQuat);
        tmpOffsetWorld.copy(p.localOffset).applyQuaternion(tmpQuat);
        p.group.position.copy(tmpPos).add(tmpOffsetWorld);
        p.group.position.addScaledVector(p.outwardOffset, slideInv);
        localQuat.setFromEuler(p.localEuler);
        p.group.quaternion.copy(tmpQuat).multiply(localQuat);
      } else if (p.worldPos) {
        p.group.position.copy(p.worldPos).addScaledVector(p.outwardOffset, slideInv);
        if (p.worldEuler) p.group.rotation.copy(p.worldEuler);
      }

      p.group.scale.setScalar(0.86 + 0.14 * e);

      if (p.onUpdate) {
        p.onUpdate(elapsed, normTime, e);
      }

      for (const m of p.materials) {
        const base = typeof m.userData.baseOpacity === "number" ? m.userData.baseOpacity : 1.0;
        m.opacity = base * e;
        if (m.userData.defaultDepthWrite) {
          m.depthWrite = e > 0.82;
        }
      }
    }

    // Update magic particles & core orb
    const magicTarget = activeAnim === "Magic" ? 1 : 0;
    const magicRate = magicTarget > magicFade ? dt / 0.45 : dt / 0.30;
    if (magicTarget > magicFade) magicFade = Math.min(1, magicFade + magicRate);
    else if (magicTarget < magicFade) magicFade = Math.max(0, magicFade - magicRate);
    magicSys.updateMagic(dt, elapsed, magicFade, handL, handR);
  };

  const dispose = () => {
    const geos = new Set();
    const mats = new Set();
    const texs = new Set();
    const cleanGroup = (grp) => {
      scene.remove(grp);
      grp.traverse((obj) => {
        if (obj.geometry && !geos.has(obj.geometry)) {
          geos.add(obj.geometry);
          obj.geometry.dispose();
        }
        const mArr = obj.material ? (Array.isArray(obj.material) ? obj.material : [obj.material]) : [];
        for (const m of mArr) {
          if (!mats.has(m)) {
            mats.add(m);
            if (m.map && !texs.has(m.map)) {
              texs.add(m.map);
              m.map.dispose();
            }
            m.dispose();
          }
        }
      });
    };
    for (const p of props) cleanGroup(p.group);
    cleanGroup(magicSys.root);
  };

  return { setAnimation, update, dispose };
}
