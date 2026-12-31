const RESAMPLE_COUNT = 32;

/**
 * Sample a smooth cubic Bezier segment into polyline points.
 */
function sampleCubic(p0, p1, p2, p3, steps = 16) {
  const pts = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const mt = 1 - t;
    const x =
      mt * mt * mt * p0[0] +
      3 * mt * mt * t * p1[0] +
      3 * mt * t * t * p2[0] +
      t * t * t * p3[0];
    const y =
      mt * mt * mt * p0[1] +
      3 * mt * mt * t * p1[1] +
      3 * mt * t * t * p2[1] +
      t * t * t * p3[1];
    pts.push([x, y]);
  }
  return pts;
}

/**
 * Sample a circular arc in degrees (0° = +X, 90° = +Y down in screen space).
 */
function sampleArc(cx, cy, r, startDeg, endDeg, steps = 20) {
  const pts = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const a = ((startDeg + (endDeg - startDeg) * t) * Math.PI) / 180;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

function sampleLine(p0, p1, steps = 10) {
  const pts = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    pts.push([p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t]);
  }
  return pts;
}

function concatPolylines(...segments) {
  const out = [];
  for (const seg of segments) {
    for (let i = 0; i < seg.length; i += 1) {
      const pt = seg[i];
      if (out.length > 0) {
        const prev = out[out.length - 1];
        if (Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) < 1e-4) continue;
      }
      out.push(pt);
    }
  }
  return out;
}

export function pathLength(points) {
  let len = 0;
  for (let i = 1; i < points.length; i += 1) {
    len += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  return len;
}

/**
 * Resample any polyline to `n` equidistant points.
 */
export function resample(points, n = RESAMPLE_COUNT) {
  if (!points || points.length === 0) return [];
  if (points.length === 1) return Array.from({ length: n }, () => [points[0][0], points[0][1]]);

  const total = pathLength(points);
  if (total < 1e-6) {
    return Array.from({ length: n }, () => [points[0][0], points[0][1]]);
  }

  const step = total / (n - 1);
  const out = [[points[0][0], points[0][1]]];
  let acc = 0;
  let i = 1;
  let prev = [points[0][0], points[0][1]];

  while (i < points.length && out.length < n) {
    const curr = points[i];
    const d = Math.hypot(curr[0] - prev[0], curr[1] - prev[1]);
    if (acc + d >= step) {
      const t = d > 1e-6 ? (step - acc) / d : 0;
      const nx = prev[0] + t * (curr[0] - prev[0]);
      const ny = prev[1] + t * (curr[1] - prev[1]);
      out.push([nx, ny]);
      prev = [nx, ny];
      acc = 0;
    } else {
      acc += d;
      prev = [curr[0], curr[1]];
      i += 1;
    }
  }

  while (out.length < n) {
    const last = points[points.length - 1];
    out.push([last[0], last[1]]);
  }
  return out;
}

/**
 * Center centroid at (0, 0) and scale uniformly by the larger bounding-box
 * axis so vertical strokes (Ollie, Kickflip, Heelflip) preserve aspect ratio.
 */
export function normalizePreserveAspect(points) {
  if (!points || points.length === 0) return [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let sumX = 0;
  let sumY = 0;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    sumX += x;
    sumY += y;
  }
  const cx = sumX / points.length;
  const cy = sumY / points.length;
  const scale = Math.max(maxX - minX, maxY - minY, 1e-4) * 0.5;
  return points.map(([x, y]) => [(x - cx) / scale, (y - cy) / scale]);
}

function toSvgPathD(points) {
  if (!points.length) return "";
  const map = (v) => ((v + 1) * 50).toFixed(1);
  let d = `M ${map(points[0][0])} ${map(points[0][1])}`;
  for (let i = 1; i < points.length; i += 1) {
    d += ` L ${map(points[i][0])} ${map(points[i][1])}`;
  }
  return d;
}

function smooth(x) {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
}

/**
 * Shared Ollie board pitch (rad, +nose up) & vertical lift (m) matching
 * build_skate_assets.py ollie_board_curve(t) so boots stay glued to deck.
 */
export function ollieBoardCurve(u) {
  const t = Math.max(0, Math.min(1, u));
  let pitchX = 0;
  if (t < 0.16) {
    pitchX = 0.72 * Math.sin((t / 0.16) * (Math.PI * 0.5));
  } else if (t < 0.5) {
    pitchX = 0.72 * (1 - smooth((t - 0.16) / 0.34));
  } else if (t < 0.72) {
    pitchX = -0.15 * Math.sin(((t - 0.5) / 0.22) * (Math.PI * 0.5));
  } else if (t < 0.94) {
    pitchX = -0.15 * (1 - smooth((t - 0.72) / 0.22));
  }
  const liftY = t > 0 && t < 1 ? 0.25 * Math.pow(Math.sin(t * Math.PI), 0.72) : 0;
  return { pitchX, liftY };
}

/**
 * Shared Indy Grab board pitch (rad, +nose up), roll (rad, +toeside edge up),
 * and vertical lift (m) matching build_skate_assets.py indy_grab_board_curve(t)
 * so both boot soles and the grabbing back hand stay locked to the deck.
 */
export function indyGrabBoardCurve(u) {
  const t = Math.max(0, Math.min(1, u));
  let tuck = 1;
  if (t < 0.22) {
    tuck = smooth(t / 0.22);
  } else if (t > 0.74) {
    tuck = 1 - smooth((t - 0.74) / 0.26);
  }
  return {
    pitchX: 0.16 * tuck,
    rollZ: 0.14 * tuck,
    liftY: 0.30 * tuck,
  };
}

// --- Cleaned-up geometric paths derived from skate/gestures/*.png ---

// 1. Ollie (1 finger, top -> down -> rounded turn -> straight back up)
const OLLIE_RAW = concatPolylines(
  sampleLine([-0.08, -0.82], [-0.08, 0.72], 12),
  sampleArc(0.0, 0.72, 0.08, 180, 0, 10),
  sampleLine([0.08, 0.72], [0.08, -0.82], 12)
);

// 2. Pop Shuvit (1 finger, smooth lower-left curved scoop sweeping down-right)
const POP_SHUVIT_RAW = sampleArc(0.18, 0.02, 0.72, 168, 72, 22);

// 3. Kickflip (1 finger, vertical stem up + symmetrical left-side kite loop)
const KICKFLIP_STEM = sampleLine([0.22, 0.80], [0.22, -0.10], 10);
const KICKFLIP_LOOP = concatPolylines(
  sampleCubic([0.22, -0.10], [0.22, -0.45], [-0.14, -0.68], [-0.42, -0.80], 10),
  sampleCubic([-0.42, -0.80], [-0.62, -0.42], [-0.56, 0.02], [-0.26, 0.22], 10),
  sampleCubic([-0.26, 0.22], [-0.02, 0.02], [0.16, -0.14], [0.28, -0.22], 8)
);
const KICKFLIP_RAW = concatPolylines(KICKFLIP_STEM, KICKFLIP_LOOP);

// 4. Heelflip (1 finger, exact horizontal mirror of Kickflip)
const HEELFLIP_RAW = KICKFLIP_RAW.map(([x, y]) => [-x, y]);

// 5. Indy / Melon Grab (1 finger, crisp horizontal right + rounded hook down-left)
const INDY_GRAB_RAW = concatPolylines(
  sampleLine([-0.48, -0.18], [0.42, -0.18], 10),
  sampleArc(0.42, -0.02, 0.16, -90, 12, 8),
  sampleCubic([0.57, 0.01], [0.48, 0.36], [0.18, 0.56], [-0.18, 0.72], 12)
);

// 6. 180 / 360 Spin (2 fingers simultaneous, opposing concentric circular arcs)
const SPIN_PATH_A = sampleArc(0.0, 0.0, 0.72, 188, 92, 20);
const SPIN_PATH_B = sampleArc(0.0, 0.0, 0.72, 8, -88, 20);

// 7. 360 Flip / Tre Flip (2 fingers simultaneous, left angled flick + lower-right tail scoop)
const TRE_PATH_A = concatPolylines(
  sampleCubic([-0.64, -0.58], [-0.36, -0.42], [-0.12, -0.24], [-0.18, -0.04], 10),
  sampleCubic([-0.18, -0.04], [-0.24, 0.18], [-0.12, 0.38], [-0.04, 0.58], 10)
);
const TRE_PATH_B = sampleArc(-0.18, -0.08, 0.74, -4, 92, 20);

// 8. Signature Special (1 finger, upright regular 5-point continuous star)
const starVerts = [126, -90, 54, 198, -18, 126].map((deg) => {
  const a = (deg * Math.PI) / 180;
  return [Math.cos(a) * 0.80, Math.sin(a) * 0.80];
});
const STAR_RAW = concatPolylines(
  ...starVerts.slice(0, -1).map((p, idx) => sampleLine(p, starVerts[idx + 1], 8))
);

function buildTrickDef(def) {
  const rawPaths = def.rawPaths;
  const resampledPaths = rawPaths.map((p) => resample(p, RESAMPLE_COUNT));
  const normalizedPaths = resampledPaths.map((p) => normalizePreserveAspect(p));
  const svgPaths = rawPaths.map((p) => toSvgPathD(p));

  return {
    id: def.id,
    name: def.name,
    shortLabel: def.shortLabel || def.name.toUpperCase(),
    fingers: rawPaths.length,
    stage: def.stage,
    tier: def.tier,
    basePoints: def.basePoints,
    clip: def.clip,
    threshold: def.threshold ?? 0.60,
    keySeq: def.keySeq || [],
    gamepad: def.gamepad || null,
    rawPaths,
    resampledPaths,
    normalizedPaths,
    svgPaths,
    sampleBoardPose: def.sampleBoardPose,
  };
}

export const TRICKS = [
  buildTrickDef({
    id: "ollie",
    name: "Ollie",
    fingers: 1,
    stage: 1,
    tier: 1,
    basePoints: 250,
    clip: "TrickOllie",
    threshold: 0.56,
    keySeq: ["down", "up"],
    gamepad: { type: "stick", stick: "left", steps: [[0, 1], [0, -1]], stepLabels: ["↓", "↑"], badge: "LEFT STICK" },
    rawPaths: [OLLIE_RAW],
    sampleBoardPose: (u) => {
      const { pitchX, liftY } = ollieBoardCurve(u);
      return {
        pitchX,
        yawY: 0,
        rollZ: 0,
        liftY,
        bodyYawY: 0,
      };
    },
  }),
  buildTrickDef({
    id: "pop-shuvit",
    name: "Pop Shuvit",
    shortLabel: "POP SHUVIT",
    stage: 2,
    tier: 1,
    basePoints: 350,
    clip: "TrickFlip",
    threshold: 0.58,
    keySeq: ["left", "down", "right"],
    gamepad: { type: "stick", stick: "left", steps: [[-1, 0], [0, 1], [1, 0]], stepLabels: ["←", "↓", "→"], badge: "LEFT STICK" },
    rawPaths: [POP_SHUVIT_RAW],
    sampleBoardPose: (u) => {
      const s = smooth(Math.min(1, u / 0.82));
      return {
        pitchX: Math.sin(u * Math.PI) * 0.14,
        yawY: Math.PI * s,
        rollZ: 0,
        liftY: Math.sin(u * Math.PI) * 0.08,
        bodyYawY: 0,
      };
    },
  }),
  buildTrickDef({
    id: "kickflip",
    name: "Kickflip",
    stage: 2,
    tier: 2,
    basePoints: 500,
    clip: "TrickFlip",
    threshold: 0.56,
    keySeq: ["up", "left", "down"],
    gamepad: { type: "stick", stick: "left", steps: [[0, 1], [-1, 0], [0, -1]], stepLabels: ["↓", "←", "↑"], badge: "LEFT STICK" },
    rawPaths: [KICKFLIP_RAW],
    sampleBoardPose: (u) => {
      const s = smooth(Math.min(1, u / 0.84));
      return {
        pitchX: Math.sin(u * Math.PI) * 0.16,
        yawY: 0,
        rollZ: Math.PI * 2 * s,
        liftY: Math.sin(u * Math.PI) * 0.09,
        bodyYawY: 0,
      };
    },
  }),
  buildTrickDef({
    id: "heelflip",
    name: "Heelflip",
    stage: 2,
    tier: 2,
    basePoints: 500,
    clip: "TrickFlip",
    threshold: 0.56,
    keySeq: ["up", "right", "down"],
    gamepad: { type: "stick", stick: "left", steps: [[0, 1], [1, 0], [0, -1]], stepLabels: ["↓", "→", "↑"], badge: "LEFT STICK" },
    rawPaths: [HEELFLIP_RAW],
    sampleBoardPose: (u) => {
      const s = smooth(Math.min(1, u / 0.84));
      return {
        pitchX: Math.sin(u * Math.PI) * 0.16,
        yawY: 0,
        rollZ: -Math.PI * 2 * s,
        liftY: Math.sin(u * Math.PI) * 0.09,
        bodyYawY: 0,
      };
    },
  }),
  buildTrickDef({
    id: "indy-grab",
    name: "Indy Grab",
    shortLabel: "INDY GRAB",
    stage: 2,
    tier: 2,
    basePoints: 450,
    clip: "TrickGrab",
    threshold: 0.58,
    keySeq: ["right", "down", "left"],
    gamepad: { type: "stick", stick: "left", steps: [[1, 0], [0, 1], [-0.707, 0.707]], stepLabels: ["→", "↓", "↙"], badge: "LEFT STICK" },
    rawPaths: [INDY_GRAB_RAW],
    sampleBoardPose: (u) => {
      const { pitchX, rollZ, liftY } = indyGrabBoardCurve(u);
      return {
        pitchX,
        yawY: 0,
        rollZ,
        liftY,
        bodyYawY: 0,
      };
    },
  }),
  buildTrickDef({
    id: "180-360-spin",
    name: "180 / 360 Spin",
    shortLabel: "360 SPIN",
    stage: 2,
    tier: 3,
    basePoints: 650,
    clip: "TrickSpin",
    threshold: 0.56,
    keySeq: ["left", "right", "left", "right"],
    gamepad: {
      type: "dual-stick",
      left: { steps: [[-1, 0], [-0.707, 0.707], [0, 1]], stepLabels: ["←", "↙", "↓"] },
      right: { steps: [[1, 0], [0.707, -0.707], [0, -1]], stepLabels: ["→", "↗", "↑"] },
      badge: "LEFT + RIGHT STICK",
    },
    rawPaths: [SPIN_PATH_A, SPIN_PATH_B],
    sampleBoardPose: (u, heightBoost = 1) => {
      const s = smooth(Math.min(1, u / 0.88));
      const fullTurn = heightBoost >= 1.2 ? Math.PI * 2 : Math.PI;
      return {
        pitchX: 0,
        yawY: 0,
        rollZ: 0,
        liftY: 0,
        bodyYawY: -fullTurn * s,
      };
    },
  }),
  buildTrickDef({
    id: "360-flip",
    name: "360 Flip",
    shortLabel: "360 FLIP",
    stage: 2,
    tier: 3,
    basePoints: 750,
    clip: "TrickFlip",
    threshold: 0.54,
    keySeq: ["down", "left", "up", "right"],
    gamepad: {
      type: "dual-stick",
      left: { steps: [[-1, 0], [-0.707, -0.707], [0, -1]], stepLabels: ["←", "↖", "↑"] },
      right: { steps: [[1, 0], [0, 1], [-1, 0]], stepLabels: ["→", "↓", "←"] },
      badge: "LEFT + RIGHT STICK",
    },
    rawPaths: [TRE_PATH_A, TRE_PATH_B],
    sampleBoardPose: (u) => {
      const s = smooth(Math.min(1, u / 0.86));
      return {
        pitchX: Math.sin(u * Math.PI) * 0.18,
        yawY: Math.PI * 2 * s,
        rollZ: Math.PI * 2 * s,
        liftY: Math.sin(u * Math.PI) * 0.12,
        bodyYawY: 0,
      };
    },
  }),
  buildTrickDef({
    id: "signature-special",
    name: "Star Special",
    shortLabel: "STAR SPECIAL",
    stage: 2,
    tier: 3,
    basePoints: 1000,
    clip: "TrickSpecial",
    threshold: 0.52,
    keySeq: ["up", "right", "down", "left", "up"],
    gamepad: {
      type: "dual-stick",
      left: { steps: [[0, -1], [1, 0], [0, 1], [-1, 0]], stepLabels: ["↑", "→", "↓", "←"] },
      right: { steps: [[0, -1], [-1, 0], [0, 1], [1, 0]], stepLabels: ["↑", "←", "↓", "→"] },
      badge: "DUAL 360° SPIN",
    },
    rawPaths: [STAR_RAW],
    sampleBoardPose: (u) => {
      const s = smooth(Math.min(1, u / 0.88));
      return {
        pitchX: Math.sin(u * Math.PI) * 0.25,
        yawY: Math.PI * 2 * s,
        rollZ: Math.sin(u * Math.PI * 2) * 0.45,
        liftY: Math.sin(u * Math.PI) * 0.14,
        bodyYawY: 0,
      };
    },
  }),
];

export const TRICK_BY_ID = Object.fromEntries(TRICKS.map((t) => [t.id, t]));

export const AIR_TRICK_IDS = [
  "pop-shuvit",
  "kickflip",
  "heelflip",
  "indy-grab",
  "180-360-spin",
  "360-flip",
  "signature-special",
];

export { RESAMPLE_COUNT };
