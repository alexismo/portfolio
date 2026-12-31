import * as THREE from "three/webgpu";

const SKY_CACHE = new Map();

function hash2D(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function clamp(v, lo = 0, hi = 1) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function hexToRgb(hex) {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

function mixRgb(c1, c2, t) {
  const k = clamp(t);
  return [
    Math.round(lerp(c1[0], c2[0], k)),
    Math.round(lerp(c1[1], c2[1], k)),
    Math.round(lerp(c1[2], c2[2], k)),
  ];
}

// 4x4 Bayer matrix for authentic subtle PS1 sky dithering
const BAYER4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

function drawCloudBank(ctx, w, h, clouds, bodyHex, topHex, rimHex) {
  for (const cl of clouds) {
    const { cx, cy, rx, ry, puffs } = cl;
    for (let i = 0; i < puffs; i += 1) {
      const t = puffs === 1 ? 0.5 : i / (puffs - 1);
      const px = cx + (t - 0.5) * rx * 1.45;
      const py = cy + Math.sin(t * Math.PI) * -ry * 0.42;
      const pr = ry * (0.68 + Math.sin(t * Math.PI) * 0.48);

      // Soft bottom rim light
      ctx.fillStyle = rimHex;
      ctx.beginPath();
      ctx.ellipse(px, py + pr * 0.22, pr * 1.25, pr * 0.58, 0, 0, Math.PI * 2);
      ctx.fill();

      // Main painted puff body
      ctx.fillStyle = bodyHex;
      ctx.beginPath();
      ctx.ellipse(px, py, pr * 1.22, pr * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();

      // Upper highlight crest
      ctx.fillStyle = topHex;
      ctx.beginPath();
      ctx.ellipse(px, py - pr * 0.18, pr * 0.92, pr * 0.38, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function applyPS1Dither(ctx, w, h, amp = 7) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let y = 0; y < h; y += 1) {
    const rowOff = (y & 3) * 4;
    for (let x = 0; x < w; x += 1) {
      const idx = (y * w + x) * 4;
      const b = (BAYER4[rowOff + (x & 3)] / 16 - 0.5) * amp;
      d[idx] = clamp(d[idx] + b, 0, 255);
      d[idx + 1] = clamp(d[idx + 1] + b, 0, 255);
      d[idx + 2] = clamp(d[idx + 2] + b, 0, 255);
    }
  }
  ctx.putImageData(img, 0, 0);
}

function paintBaseGradient(ctx, w, h, stops) {
  for (let y = 0; y < h; y += 1) {
    const t = y / (h - 1); // 0 = zenith, 1 = nadir
    let c = stops[stops.length - 1].color;
    for (let i = 0; i < stops.length - 1; i += 1) {
      const s0 = stops[i];
      const s1 = stops[i + 1];
      if (t >= s0.at && t <= s1.at) {
        const local = (t - s0.at) / Math.max(0.0001, s1.at - s0.at);
        c = mixRgb(s0.color, s1.color, local);
        break;
      }
    }
    ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
    ctx.fillRect(0, y, w, 1);
  }
}

function paintMontreal(ctx, w, h) {
  // Golden-hour Parc Ave dusk sky: cobalt zenith -> dusty violet -> coral -> warm gold horizon
  paintBaseGradient(ctx, w, h, [
    { at: 0.0, color: hexToRgb(0x1f3664) },
    { at: 0.24, color: hexToRgb(0x3a5d92) },
    { at: 0.41, color: hexToRgb(0x9a6d7b) },
    { at: 0.52, color: hexToRgb(0xe89a64) },
    { at: 0.60, color: hexToRgb(0xf7c57c) },
    { at: 1.0, color: hexToRgb(0x523b32) },
  ]);

  // Low golden sun glow on horizon (wraps across back/forward camera view)
  for (const sx of [w * 0.25, w * 0.72]) {
    const gr = ctx.createRadialGradient(sx, h * 0.52, 4, sx, h * 0.52, 82);
    gr.addColorStop(0, "rgba(255, 240, 190, 0.78)");
    gr.addColorStop(0.35, "rgba(255, 186, 108, 0.34)");
    gr.addColorStop(1, "rgba(255, 150, 88, 0)");
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, w, h);
  }

  // Painted sunset cumulus clouds wrapping around sky
  const clouds = [
    { cx: 64, cy: 96, rx: 46, ry: 18, puffs: 5 },
    { cx: 168, cy: 82, rx: 58, ry: 22, puffs: 6 },
    { cx: 280, cy: 102, rx: 50, ry: 17, puffs: 5 },
    { cx: 382, cy: 86, rx: 60, ry: 20, puffs: 6 },
    { cx: 472, cy: 98, rx: 42, ry: 16, puffs: 4 },
    { cx: 120, cy: 118, rx: 48, ry: 11, puffs: 5 },
    { cx: 332, cy: 122, rx: 52, ry: 10, puffs: 5 },
  ];
  drawCloudBank(ctx, w, h, clouds, "rgba(182, 114, 108, 0.72)", "rgba(246, 192, 134, 0.78)", "rgba(255, 224, 146, 0.85)");

  // Soft purple-blue far Laurentian ridge band along horizon
  ctx.fillStyle = "rgba(86, 72, 102, 0.55)";
  ctx.beginPath();
  ctx.moveTo(0, h * 0.58);
  for (let x = 0; x <= w; x += 8) {
    const hill = Math.sin(x * 0.025) * 6 + Math.cos(x * 0.062) * 3;
    ctx.lineTo(x, h * 0.545 - hill);
  }
  ctx.lineTo(w, h * 0.62);
  ctx.lineTo(0, h * 0.62);
  ctx.closePath();
  ctx.fill();

  applyPS1Dither(ctx, w, h, 8);
}

function paintUmea(ctx, w, h) {
  // Crisp Nordic twilight blue -> lavender-rose horizon with gentle aurora wisps
  paintBaseGradient(ctx, w, h, [
    { at: 0.0, color: hexToRgb(0x162646) },
    { at: 0.28, color: hexToRgb(0x2a4572) },
    { at: 0.46, color: hexToRgb(0x7c84a8) },
    { at: 0.56, color: hexToRgb(0xcab0b8) },
    { at: 0.62, color: hexToRgb(0xe2c8c0) },
    { at: 1.0, color: hexToRgb(0x3b404d) },
  ]);

  // Subtle painted pale mint/teal northern aurora ribbons high in the sky
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  const bands = [
    { y0: 44, amp: 14, freq: 0.018, phase: 0.4, color: "rgba(96, 232, 186, 0.26)" },
    { y0: 62, amp: 10, freq: 0.024, phase: 2.0, color: "rgba(128, 224, 245, 0.20)" },
  ];
  for (const b of bands) {
    ctx.fillStyle = b.color;
    ctx.beginPath();
    ctx.moveTo(0, b.y0 + 24);
    for (let x = 0; x <= w; x += 8) {
      const y = b.y0 + Math.sin(x * b.freq + b.phase) * b.amp;
      ctx.lineTo(x, y);
    }
    for (let x = w; x >= 0; x -= 8) {
      const y = b.y0 + 18 + Math.sin(x * b.freq + b.phase + 0.5) * (b.amp * 0.6);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Crisp scattered Nordic stars in upper sky
  for (let i = 0; i < 60; i += 1) {
    const sx = Math.floor(hash2D(i, 1.3) * w);
    const sy = Math.floor(hash2D(i, 4.7) * h * 0.34);
    ctx.fillStyle = i % 3 === 0 ? "rgba(220,248,255,0.85)" : "rgba(255,255,255,0.65)";
    ctx.fillRect(sx, sy, i % 9 === 0 ? 2 : 1, i % 9 === 0 ? 2 : 1);
  }

  // Painted cool wispy northern clouds
  const clouds = [
    { cx: 78, cy: 106, rx: 56, ry: 12, puffs: 6 },
    { cx: 212, cy: 96, rx: 64, ry: 14, puffs: 6 },
    { cx: 344, cy: 108, rx: 58, ry: 12, puffs: 5 },
    { cx: 458, cy: 98, rx: 48, ry: 11, puffs: 5 },
  ];
  drawCloudBank(ctx, w, h, clouds, "rgba(130, 146, 178, 0.58)", "rgba(224, 212, 224, 0.72)", "rgba(246, 206, 198, 0.70)");

  // Low Nordic sun glow near the horizon
  const gr = ctx.createRadialGradient(w * 0.5, h * 0.55, 6, w * 0.5, h * 0.55, 96);
  gr.addColorStop(0, "rgba(255, 232, 204, 0.52)");
  gr.addColorStop(1, "rgba(255, 210, 190, 0)");
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, w, h);

  applyPS1Dither(ctx, w, h, 7);
}

function paintShanghai(ctx, w, h) {
  // Deep midnight indigo -> neon purple -> magenta-cyan urban twilight glow
  paintBaseGradient(ctx, w, h, [
    { at: 0.0, color: hexToRgb(0x07081a) },
    { at: 0.25, color: hexToRgb(0x131438) },
    { at: 0.42, color: hexToRgb(0x2f1954) },
    { at: 0.52, color: hexToRgb(0x5e236f) },
    { at: 0.58, color: hexToRgb(0x382868) },
    { at: 1.0, color: hexToRgb(0x0c0e22) },
  ]);

  // Neon horizon bloom (cyan + magenta city light pollution)
  for (const [sx, color] of [
    [w * 0.26, "rgba(255, 64, 168, 0.34)"],
    [w * 0.50, "rgba(64, 216, 255, 0.28)"],
    [w * 0.76, "rgba(255, 76, 176, 0.32)"],
  ]) {
    const gr = ctx.createRadialGradient(sx, h * 0.54, 6, sx, h * 0.54, 98);
    gr.addColorStop(0, color);
    gr.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, w, h);
  }

  // Crisp pixel stars in upper night sky
  for (let i = 0; i < 85; i += 1) {
    const sx = Math.floor(hash2D(i, 2.9) * w);
    const sy = Math.floor(hash2D(i, 7.1) * h * 0.36);
    const bright = hash2D(i, 9.4) > 0.7;
    ctx.fillStyle = bright
      ? i % 2 === 0
        ? "rgba(180,248,255,0.92)"
        : "rgba(255,204,240,0.88)"
      : "rgba(255,255,255,0.6)";
    ctx.fillRect(sx, sy, bright ? 2 : 1, bright ? 2 : 1);
  }

  // Dramatic night clouds underlit by neon pink/cyan city glow
  const clouds = [
    { cx: 68, cy: 96, rx: 54, ry: 15, puffs: 5 },
    { cx: 192, cy: 84, rx: 62, ry: 17, puffs: 6 },
    { cx: 318, cy: 100, rx: 58, ry: 15, puffs: 5 },
    { cx: 438, cy: 88, rx: 52, ry: 16, puffs: 5 },
  ];
  drawCloudBank(ctx, w, h, clouds, "rgba(42, 26, 76, 0.78)", "rgba(86, 62, 134, 0.72)", "rgba(255, 76, 178, 0.56)");

  // Subtle cyan lower highlight clouds
  drawCloudBank(
    ctx,
    w,
    h,
    [
      { cx: 132, cy: 120, rx: 46, ry: 9, puffs: 5 },
      { cx: 374, cy: 118, rx: 48, ry: 9, puffs: 5 },
    ],
    "rgba(32, 30, 68, 0.7)",
    "rgba(66, 98, 168, 0.55)",
    "rgba(64, 224, 255, 0.45)"
  );

  applyPS1Dither(ctx, w, h, 8);
}

/**
 * Create (or retrieve cached) PS1 painted equirectangular skybox texture.
 */
export function createPaintedSkyTexture(cityId) {
  const key = String(cityId || "montreal");
  if (SKY_CACHE.has(key)) return SKY_CACHE.get(key);

  const w = 512;
  const h = 256;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");

  if (key === "umea") paintUmea(ctx, w, h);
  else if (key === "shanghai") paintShanghai(ctx, w, h);
  else paintMontreal(ctx, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  SKY_CACHE.set(key, tex);
  return tex;
}

export function disposePaintedSkies() {
  for (const tex of SKY_CACHE.values()) {
    tex.dispose();
  }
  SKY_CACHE.clear();
}
