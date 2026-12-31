/**
 * Registry of all 6 rail grind & slide tricks with shared board kinematics,
 * exact truck/deck rail contact math, pre-grind priming wind-up poses, and
 * dramatic VX1000-style grind/slide camera profiles.
 *
 * Board coordinate convention (Three.js BoardPivot local space):
 *   -Z = nose (front truck at z = -0.215)
 *   +Z = tail (back truck at z = +0.215)
 *   +X = toeside / skater chest in regular stance
 *   -X = heelside / skater back in regular stance
 *   +Y = up (truck hanger bottom y = 0.024, deck underside y = 0.076, deck top y = 0.092)
 *
 * Euler order 'YXZ':
 *   pitchX > 0 = nose UP, tail DOWN
 *   yawY   > 0 = counter-clockwise from above (nose -> -X, chest -> forward -Z)
 *   rollZ  > 0 = toeside edge (+X) UP
 */

export const RAIL_CONTACT_Y = 0.034;

/**
 * Rotate a 3D point by Three.js Euler(pitchX, yawY, rollZ, 'YXZ') without requiring THREE.
 */
export function rotateYXZ(v, pitchX, yawY, rollZ) {
  const cr = Math.cos(rollZ);
  const sr = Math.sin(rollZ);
  const x1 = v[0] * cr - v[1] * sr;
  const y1 = v[0] * sr + v[1] * cr;
  const z1 = v[2];

  const cp = Math.cos(pitchX);
  const sp = Math.sin(pitchX);
  const x2 = x1;
  const y2 = y1 * cp - z1 * sp;
  const z2 = y1 * sp + z1 * cp;

  const cy = Math.cos(yawY);
  const sy = Math.sin(yawY);
  return [
    x2 * cy + z2 * sy,
    y2,
    -x2 * sy + z2 * cy,
  ];
}

/**
 * Compute BoardPivot translation (x, y, z) so `contactLocal` locks dead-center
 * onto the top of the rail at (x = 0, y = RAIL_CONTACT_Y).
 */
export function computeGrindBoardOffset(pitchX, yawY, rollZ, contactLocal) {
  const [rx, ry] = rotateYXZ(contactLocal, pitchX, yawY, rollZ);
  return {
    x: -rx,
    y: RAIL_CONTACT_Y - ry,
    z: 0,
  };
}

function defineGrindTrick(def) {
  const { pitchX, yawY, rollZ } = def.boardPose;
  const offset = computeGrindBoardOffset(pitchX, yawY, rollZ, def.contactLocal);
  return {
    ...def,
    boardOffset: offset,
    sampleGrindPose(balance = 0) {
      const b = Math.max(-1, Math.min(1, balance));
      const dynPitch = pitchX + (def.balancePitch || 0) * b;
      const dynYaw = yawY + (def.balanceYaw || 0.05) * b;
      const dynRoll = rollZ + (def.balanceRoll || 0.1) * b;
      const dynOff = computeGrindBoardOffset(dynPitch, dynYaw, dynRoll, def.contactLocal);
      return {
        pitchX: dynPitch,
        yawY: dynYaw,
        rollZ: dynRoll,
        bodyYawY: yawY,
        boardX: dynOff.x,
        boardY: dynOff.y,
        boardZ: dynOff.z,
      };
    },
  };
}

export const GRIND_TRICKS = [
  defineGrindTrick({
    id: "50-50",
    name: "50-50 Grind",
    shortLabel: "50-50 GRIND",
    clip: "Grind5050",
    isSlide: false,
    basePoints: 300,
    tickRate: 180,
    contactLocal: [0, 0.024, 0],
    sparkOffsetsZ: [-0.215, 0.215],
    boardPose: { pitchX: 0.0, yawY: 0.0, rollZ: 0.0 },
    balancePitch: 0.0,
    balanceYaw: 0.04,
    balanceRoll: 0.12,
    primeLeadPose: { pitchX: 0.04, yawY: 0.0, rollZ: 0.0 },
    camera: {
      sideX: 2.65,
      offY: 0.48,
      offZ: 2.85,
      lookY: 0.84,
      lookZ: -1.65,
      fov: 48,
      roll: 0.09,
      sweepZ: -0.55,
      preferredSide: 1,
    },
  }),
  defineGrindTrick({
    id: "5-0",
    name: "5-0 Grind",
    shortLabel: "5-0 GRIND",
    clip: "Grind50",
    isSlide: false,
    basePoints: 350,
    tickRate: 200,
    contactLocal: [0, 0.024, 0.215],
    sparkOffsetsZ: [0.215],
    boardPose: { pitchX: 0.36, yawY: 0.0, rollZ: 0.0 },
    balancePitch: 0.04,
    balanceYaw: 0.04,
    balanceRoll: 0.11,
    primeLeadPose: { pitchX: 0.22, yawY: 0.0, rollZ: 0.0 },
    camera: {
      sideX: 2.75,
      offY: 0.42,
      offZ: 2.75,
      lookY: 0.86,
      lookZ: -1.5,
      fov: 47,
      roll: 0.10,
      sweepZ: -0.58,
      preferredSide: 1,
    },
  }),
  defineGrindTrick({
    id: "nosegrind",
    name: "Nosegrind",
    shortLabel: "NOSEGRIND",
    clip: "GrindNose",
    isSlide: false,
    basePoints: 350,
    tickRate: 200,
    contactLocal: [0, 0.024, -0.215],
    sparkOffsetsZ: [-0.215],
    boardPose: { pitchX: -0.36, yawY: 0.0, rollZ: 0.0 },
    balancePitch: -0.04,
    balanceYaw: 0.04,
    balanceRoll: 0.11,
    primeLeadPose: { pitchX: -0.22, yawY: 0.0, rollZ: 0.0 },
    camera: {
      sideX: 2.75,
      offY: 0.44,
      offZ: 2.68,
      lookY: 0.84,
      lookZ: -1.6,
      fov: 47,
      roll: 0.105,
      sweepZ: -0.62,
      preferredSide: 1,
    },
  }),
  defineGrindTrick({
    id: "crooked-grind",
    name: "Crooked Grind",
    shortLabel: "CROOKED GRIND",
    clip: "GrindCrook",
    isSlide: false,
    basePoints: 425,
    tickRate: 220,
    contactLocal: [0, 0.024, -0.215],
    sparkOffsetsZ: [-0.215],
    boardPose: { pitchX: -0.32, yawY: -0.52, rollZ: -0.18 },
    balancePitch: -0.03,
    balanceYaw: 0.05,
    balanceRoll: 0.09,
    primeLeadPose: { pitchX: -0.18, yawY: -0.3, rollZ: -0.1 },
    camera: {
      sideX: 2.85,
      offY: 0.42,
      offZ: 2.55,
      lookY: 0.82,
      lookZ: -1.45,
      fov: 46,
      roll: 0.115,
      sweepZ: -0.68,
      preferredSide: 1,
    },
  }),
  defineGrindTrick({
    id: "smith-grind",
    name: "Smith Grind",
    shortLabel: "SMITH GRIND",
    clip: "GrindSmith",
    isSlide: false,
    basePoints: 450,
    tickRate: 230,
    contactLocal: [0, 0.018, 0.215],
    sparkOffsetsZ: [0.215],
    boardPose: { pitchX: -0.44, yawY: -0.58, rollZ: 0.28 },
    balancePitch: -0.03,
    balanceYaw: 0.05,
    balanceRoll: 0.09,
    primeLeadPose: { pitchX: -0.24, yawY: -0.32, rollZ: 0.14 },
    camera: {
      sideX: 2.85,
      offY: 0.46,
      offZ: 2.55,
      lookY: 0.80,
      lookZ: -1.45,
      fov: 46,
      roll: 0.11,
      sweepZ: -0.62,
      preferredSide: 1,
    },
  }),
  defineGrindTrick({
    id: "bs-boardslide",
    name: "Backside Boardslide",
    shortLabel: "BS BOARDSLIDE",
    clip: "GrindBoardslide",
    isSlide: true,
    basePoints: 400,
    tickRate: 215,
    contactLocal: [0, 0.076, 0],
    sparkOffsetsZ: [0],
    boardPose: { pitchX: 0.0, yawY: Math.PI * 0.5, rollZ: 0.04 },
    balancePitch: 0.0,
    balanceYaw: 0.06,
    balanceRoll: 0.1,
    primeLeadPose: { pitchX: 0.02, yawY: Math.PI * 0.28, rollZ: 0.02 },
    camera: {
      sideX: 2.95,
      offY: 0.42,
      offZ: 2.45,
      lookY: 0.82,
      lookZ: -1.25,
      fov: 47,
      roll: 0.125,
      sweepZ: -1.35,
      preferredSide: 1,
    },
  }),
];

export const GRIND_TRICK_BY_ID = Object.fromEntries(GRIND_TRICKS.map((t) => [t.id, t]));
export const GRIND_TRICK_IDS = GRIND_TRICKS.map((t) => t.id);
