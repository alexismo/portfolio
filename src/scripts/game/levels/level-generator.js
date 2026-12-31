import {
  LANE_X,
  MOVING_ACTIVATE_DIST,
  DEFAULT_CHUNK_LENGTH,
} from "../constants.js";

const KICKER_HEIGHT_BOOST = 1.15;
const KICKER_LAUNCH_VY = 12.2 * KICKER_HEIGHT_BOOST;
const KICKER_LANDING_CLEAR = 38;
const KICKER_APEX_Y = 4.45;
const KICKER_APEX_OFFSET_Z = -9.5;
const DEFAULT_RAIL_HEIGHT = 0.74;

/**
 * Deterministic Mulberry32 PRNG returning floats in [0, 1).
 */
export function createSeededRng(seed = 1) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createRandomSeed() {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] >>> 0;
  }
  return ((Math.random() * 0x100000000) >>> 0) ^ (Date.now() >>> 0);
}

function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

function randRange(rng, min, max) {
  return min + rng() * (max - min);
}

function pickOne(rng, list) {
  return list[Math.floor(rng() * list.length)];
}

function pickWeighted(rng, list) {
  let total = 0;
  for (const item of list) total += item.weight || 1;
  let roll = rng() * total;
  for (const item of list) {
    roll -= item.weight || 1;
    if (roll <= 0) return item;
  }
  return list[list.length - 1];
}

function shuffleArray(arr, rng) {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function makeMiniBag(items, rng) {
  let bag = [];
  let last = null;
  return () => {
    if (bag.length === 0) {
      bag = [...items];
      shuffleArray(bag, rng);
      if (bag.length > 1 && last !== null && bag[bag.length - 1] === last) {
        const swapIdx = Math.floor(rng() * (bag.length - 1));
        [bag[bag.length - 1], bag[swapIdx]] = [bag[swapIdx], bag[bag.length - 1]];
      }
    }
    last = bag.pop();
    return last;
  };
}

export function addRibbon(out, lane, zStart, zEnd, step = 6.5, baseY = 0.65) {
  for (let z = zStart; z >= zEnd; z -= step) {
    out.push({ x: LANE_X[lane], y: baseY, z });
  }
}

export function addKickerArc(out, lane, lipZ, heightBoost = 1.0, count = 5) {
  const halfSpan = 7.5 * Math.sqrt(heightBoost);
  const peakY = 3.15 * heightBoost * heightBoost * 0.96;
  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    const z = lipZ - 0.5 - t * (halfSpan * 2);
    const arc = Math.sin(t * Math.PI);
    out.push({ x: LANE_X[lane], y: 0.85 + arc * peakY, z });
  }
}

export function addRailRibbon(
  out,
  lane,
  centerZ,
  length,
  railHeight = DEFAULT_RAIL_HEIGHT,
  step = 4.0
) {
  for (let z = centerZ + length * 0.42; z >= centerZ - length * 0.42; z -= step) {
    out.push({ x: LANE_X[lane], y: railHeight + 0.65, z });
  }
}

/**
 * Predicts where a moving vehicle meets the player after activating at
 * MOVING_ACTIVATE_DIST meters ahead.
 */
export function predictEncounterZ(spec) {
  if (spec.kind !== "moving" || !spec.moveSpeed) return spec.worldZ;
  const relSpeed = Math.max(8, 17.5 + spec.moveSpeed);
  const dt = MOVING_ACTIVATE_DIST / relSpeed;
  return spec.worldZ + spec.moveSpeed * dt;
}

function getActAtDist(acts, dist) {
  for (let i = 0; i < acts.length; i += 1) {
    if (dist >= acts[i].startDist && dist < acts[i].endDist) {
      return { act: acts[i], actIndex: i };
    }
  }
  return { act: acts[acts.length - 1], actIndex: acts.length - 1 };
}

function getSpecTravelSpan(spec) {
  if (spec.kind === "rail") {
    const half = (spec.length || 20) * 0.5;
    return { zMax: spec.worldZ + half + 4, zMin: spec.worldZ - half - 4 };
  }
  if (spec.kind === "kicker") {
    return { zMax: spec.worldZ + 8, zMin: spec.worldZ - KICKER_LANDING_CLEAR };
  }
  if (spec.kind === "moving") {
    const encZ = predictEncounterZ(spec);
    const half = (spec.halfZ ?? 1.8) + 4.5;
    return {
      zMax: Math.max(spec.worldZ, encZ) + half,
      zMin: Math.min(spec.worldZ, encZ) - half,
    };
  }
  const half = (spec.halfZ ?? 1.8) + 3.2;
  return { zMax: spec.worldZ + half, zMin: spec.worldZ - half };
}

function canPlaceSpec(specs, squeezeZones, candidate) {
  const { lane, kind, worldZ } = candidate;
  const candSpan = getSpecTravelSpan(candidate);

  // Protect bus squeeze corridors (never block open lane, never clip buses)
  for (const sq of squeezeZones) {
    if (kind === "kicker") {
      if (candSpan.zMin <= sq.zMax + 10 && candSpan.zMax >= sq.zMin - 10) {
        return false;
      }
    } else if (kind === "moving") {
      if (lane === sq.openLane && candSpan.zMin <= sq.zMax + 14 && candSpan.zMax >= sq.zMin - 14) {
        return false;
      }
      if (candSpan.zMin <= sq.zMax + 6 && candSpan.zMax >= sq.zMin - 6) {
        return false;
      }
    } else {
      if (lane === sq.openLane && worldZ <= sq.zMax + 14 && worldZ >= sq.zMin - 14) {
        return false;
      }
      if (worldZ <= sq.zMax + 6 && worldZ >= sq.zMin - 6) {
        return false;
      }
    }
  }

  // Same-lane travel-band collision check
  for (const s of specs) {
    if (s.lane !== lane) continue;
    const sp = getSpecTravelSpan(s);
    if (candSpan.zMin <= sp.zMax && candSpan.zMax >= sp.zMin) {
      return false;
    }
  }

  // Never allow all 3 lanes to be blocked by full/moving obstacles within 14m
  // at either initial spawn Z or predicted encounter Z (of candidate or nearby movers).
  if (kind === "full" || kind === "moving") {
    const checkPoints =
      kind === "moving" ? [worldZ, predictEncounterZ(candidate)] : [worldZ];

    for (const s of specs) {
      if (s.kind !== "full" && s.kind !== "moving") continue;
      if (Math.abs(s.worldZ - worldZ) <= 28) checkPoints.push(s.worldZ);
      if (s.kind === "moving") {
        const sEnc = predictEncounterZ(s);
        if (Math.abs(sEnc - worldZ) <= 28) checkPoints.push(sEnc);
        if (kind === "moving" && Math.abs(sEnc - predictEncounterZ(candidate)) <= 28) {
          checkPoints.push(sEnc);
        }
      }
    }

    for (const cz of checkPoints) {
      const blockedAtZ = new Set();
      if (Math.abs(worldZ - cz) <= 14) blockedAtZ.add(lane);
      if (kind === "moving" && Math.abs(predictEncounterZ(candidate) - cz) <= 14) {
        blockedAtZ.add(lane);
      }
      for (const s of specs) {
        if (s.kind !== "full" && s.kind !== "moving") continue;
        if (Math.abs(s.worldZ - cz) <= 14) blockedAtZ.add(s.lane);
        if (s.kind === "moving" && Math.abs(predictEncounterZ(s) - cz) <= 14) {
          blockedAtZ.add(s.lane);
        }
      }
      if (blockedAtZ.size >= 3) return false;
    }
  }

  return true;
}

function getFullMeshChoices(config, act) {
  if (Array.isArray(act?.fullMeshes) && act.fullMeshes.length > 0) return act.fullMeshes;
  if (Array.isArray(config.fullMeshes) && config.fullMeshes.length > 0) return config.fullMeshes;
  return config.busMesh ? [config.busMesh] : [];
}

function chooseSafeLane(rng, currentLane, blocked = []) {
  const options = [0, 1, 2].filter((l) => !blocked.includes(l));
  if (options.length === 0) return 1;
  if (options.length === 1) return options[0];
  const adjacent = options.filter((l) => Math.abs(l - currentLane) <= 1);
  return adjacent.length > 0 && rng() < 0.78 ? pickOne(rng, adjacent) : pickOne(rng, options);
}

function buildMovingSpec(config, rng, lane, worldZ) {
  const pool = config.traffic?.vehicles || [];
  if (pool.length === 0) return null;
  const v = pickWeighted(rng, pool);
  const isOncoming = lane === 0;
  const range = isOncoming ? v.speedRange || [5.2, 7.2] : v.recedingRange || [3.8, 5.2];
  const speedMag = randRange(rng, range[0], range[1]);
  const moveSpeed = Number((isOncoming ? speedMag : -speedMag).toFixed(2));
  const ry = isOncoming ? Math.PI : 0;
  const carColor = v.colors?.length ? pickOne(rng, v.colors) : undefined;
  const taxi = Boolean(v.allowTaxi && rng() < 0.34);

  return {
    kind: "moving",
    meshName: v.meshName,
    lane,
    worldZ,
    halfZ: v.halfZ ?? 1.75,
    halfX: v.halfX ?? 0.78,
    colliderMaxY: v.maxY ?? 2.05,
    moveSpeed,
    ry,
    carColor,
    taxi,
  };
}

/**
 * Attach chunk lookup helper onto a plain serializable run object
 * (returned either synchronously or from the Web Worker).
 */
export function attachChunkLookup(rawRun, chunkLength = DEFAULT_CHUNK_LENGTH) {
  const specs = rawRun?.specs || [];
  const getChunkSpecs = (chunkIndex) => {
    const startZ = -chunkIndex * chunkLength;
    const endZ = startZ - chunkLength;
    const out = [];
    for (let i = 0; i < specs.length; i += 1) {
      const s = specs[i];
      if (s.worldZ <= startZ && s.worldZ > endZ) {
        out.push({
          ...s,
          localZ: s.worldZ - startZ,
          triggered: false,
          hit: false,
          bellPlayed: false,
        });
      }
    }
    return out;
  };
  return {
    seed: rawRun.seed,
    specs,
    pickups: rawRun.pickups || [],
    wordLetters: rawRun.wordLetters || [],
    getChunkSpecs,
  };
}

/**
 * High-energy, zero-DOM procedural level generator for a city run.
 * Produces plain JSON-serializable `{ seed, specs, pickups, wordLetters }`
 * plus `getChunkSpecs` (stripped automatically when postMessage'd from Worker).
 */
export function generateProceduralRun(config, { seed } = {}) {
  const runSeed = Number.isFinite(seed) ? seed >>> 0 : createRandomSeed();
  const rng = createSeededRng(runSeed);
  const chunkLen = config.chunkLength ?? DEFAULT_CHUNK_LENGTH;
  const trackLength = config.trackLength;
  const acts = config.acts || [{ startDist: 0, endDist: trackLength }];
  const idPrefix = config.id || "lvl";

  const specs = [];
  const squeezeZones = [];
  const railEntries = [];
  const kickerEntries = [];
  const movingEntries = [];
  const flowSegments = [];

  let nextId = 0;
  let safeLane = 1;

  const pushSpec = (raw) => {
    const spec = {
      id: `${idPrefix}-${nextId}`,
      kind: raw.kind,
      meshName: raw.meshName,
      lane: raw.lane,
      x: LANE_X[raw.lane],
      worldZ: raw.worldZ,
      length: raw.length,
      height: raw.height,
      halfZ: raw.halfZ,
      halfX: raw.halfX,
      colliderMaxY: raw.colliderMaxY,
      moveSpeed: raw.moveSpeed || 0,
      carColor: raw.carColor,
      taxi: Boolean(raw.taxi),
      ry: raw.ry ?? 0,
      launchVy: raw.kind === "kicker" ? KICKER_LAUNCH_VY : undefined,
      stage2Trick: null, // drawn live from trickBag when Stage 1 Ollie succeeds
      heightBoost: raw.kind === "kicker" ? KICKER_HEIGHT_BOOST : undefined,
      triggerLead: 7.5,
    };
    nextId += 1;
    specs.push(spec);
    if (spec.kind === "kicker") kickerEntries.push(spec);
    if (spec.kind === "rail") railEntries.push(spec);
    if (spec.kind === "moving") movingEntries.push(spec);
    return spec;
  };

  // Helper: place a bus squeeze corridor (blocks 2 of 3 lanes)
  const placeSqueeze = (dist, act) => {
    const worldZ = -Math.round(dist);
    const openLane = pickOne(rng, [0, 1, 2]);
    const blockedLanes = [0, 1, 2].filter((l) => l !== openLane);
    const isDouble = Boolean(act?.allowDoubleSqueeze && dist + 14 < trackLength - 70);
    const zMin = isDouble ? worldZ - 17.5 : worldZ - 3.5;
    const zMax = worldZ + 3.5;

    for (const lane of blockedLanes) {
      pushSpec({
        kind: "full",
        meshName: config.busMesh,
        lane,
        worldZ,
        halfZ: 3.1,
      });
      if (isDouble) {
        pushSpec({
          kind: "full",
          meshName: config.busMesh,
          lane,
          worldZ: worldZ - 14,
          halfZ: 3.1,
        });
      }
    }

    squeezeZones.push({ openLane, zMax, zMin });
    safeLane = openLane;

    // Optional post-squeeze reflex hop/duck in Acts 2 & 3
    if (act && act.startDist >= 400 && zMin - 24 > -(trackLength - 80) && rng() < 0.55) {
      const followZ = Math.round(zMin - 24);
      const useHigh = config.highMeshes?.length && rng() < 0.5;
      const mesh = useHigh ? pickOne(rng, config.highMeshes) : pickOne(rng, config.lowMeshes);
      const cand = {
        kind: useHigh ? "high" : "low",
        meshName: mesh,
        lane: openLane,
        worldZ: followZ,
        halfZ: 1.5,
      };
      if (canPlaceSpec(specs, squeezeZones, cand)) pushSpec(cand);
    }

    return isDouble ? 48 : 34;
  };

  // Helper: place moving vehicle strictly obeying right-hand traffic (lane 0 oncoming, lane 2 receding)
  const tryPlaceTraffic = (worldZ, preferredLane = null) => {
    if (!config.traffic?.vehicles?.length) return null;
    const laneOrder =
      preferredLane === 0
        ? [0, 2]
        : preferredLane === 2
          ? [2, 0]
          : shuffleArray([0, 2], rng);
    for (const lane of laneOrder) {
      const cand = buildMovingSpec(config, rng, lane, worldZ);
      if (cand && canPlaceSpec(specs, squeezeZones, cand)) {
        return pushSpec(cand);
      }
    }
    return null;
  };

  const tryPlaceKicker = (worldZ, act) => {
    const lanes = shuffleArray([0, 1, 2], rng);
    let placed = null;
    for (const lane of lanes) {
      const cand = { kind: "kicker", meshName: config.kickerMesh, lane, worldZ };
      if (canPlaceSpec(specs, squeezeZones, cand)) {
        placed = pushSpec(cand);
        break;
      }
    }
    if (!placed) return null;

    // Companion static blocker or live moving vehicle in the far lane
    const farLane = placed.lane === 0 ? 2 : placed.lane === 2 ? 0 : pickOne(rng, [0, 2]);
    if (config.traffic && rng() < 0.5) {
      tryPlaceTraffic(worldZ - 6, farLane);
    } else {
      const fullChoices = getFullMeshChoices(config, act);
      if (fullChoices.length > 0 && rng() < 0.72) {
        const comp = {
          kind: "full",
          meshName: pickOne(rng, fullChoices),
          lane: farLane,
          worldZ,
          halfZ: 3.1,
        };
        if (canPlaceSpec(specs, squeezeZones, comp)) pushSpec(comp);
      } else if (config.lowMeshes?.length && rng() < 0.65) {
        const comp = {
          kind: "low",
          meshName: pickOne(rng, config.lowMeshes),
          lane: farLane,
          worldZ,
          halfZ: 1.4,
        };
        if (canPlaceSpec(specs, squeezeZones, comp)) pushSpec(comp);
      }
    }

    flowSegments.push({ lane: placed.lane, zStart: worldZ + 18, zEnd: worldZ + 6 });
    safeLane = placed.lane;
    return placed;
  };

  const tryPlaceRail = (worldZ) => {
    const railLen = pickOne(rng, [18, 20, 22]);
    const centerZ = worldZ - Math.round(railLen * 0.25);
    const preferredLane = chooseSafeLane(rng, safeLane);
    const laneOrder = [
      preferredLane,
      ...shuffleArray([0, 1, 2].filter((l) => l !== preferredLane), rng),
    ];
    let placed = null;
    for (const lane of laneOrder) {
      const cand = {
        kind: "rail",
        lane,
        worldZ: centerZ,
        length: railLen,
        height: DEFAULT_RAIL_HEIGHT,
      };
      if (canPlaceSpec(specs, squeezeZones, cand)) {
        placed = pushSpec(cand);
        break;
      }
    }
    if (!placed) return null;

    // Companion traffic or low hazard in another lane for cinematic rail-grinding
    const otherTrafficLane = [0, 2].find((l) => l !== placed.lane);
    if (otherTrafficLane !== undefined && rng() < 0.6) {
      tryPlaceTraffic(centerZ - 4, otherTrafficLane);
    }

    flowSegments.push({
      lane: placed.lane,
      zStart: centerZ + railLen * 0.5 + 14,
      zEnd: centerZ + railLen * 0.5 + 5,
    });
    safeLane = placed.lane;
    return placed;
  };

  // Safe starter runway: 0..-52m (opening ribbon -30..-48m)
  flowSegments.push({ lane: 1, zStart: -30, zEnd: -48 });

  const startDist = 56;
  const endDist = trackLength - 62;

  // Step 1: Anchor 1 bus squeeze corridor inside each act first
  const squeezeDists = [];
  for (let a = 0; a < acts.length; a += 1) {
    const act = acts[a];
    const d = Math.round(
      randRange(
        rng,
        Math.max(startDist + 85, act.startDist + (act.endDist - act.startDist) * 0.36),
        Math.min(endDist - 55, act.startDist + (act.endDist - act.startDist) * 0.68)
      )
    );
    placeSqueeze(d, act);
    squeezeDists.push(d);
  }

  // Step 2: Anchor 9 kickers (or 8 on shorter tracks) evenly spaced across the run
  const targetKickers = trackLength >= 1500 ? 9 : 8;
  const kickerSpan = endDist - 38 - startDist;
  for (let k = 0; k < targetKickers; k += 1) {
    const baseD = startDist + ((k + 0.5) / targetKickers) * kickerSpan;
    const { act } = getActAtDist(acts, baseD);
    let placed = null;
    for (const shift of [0, 14, -14, 28, -28, 42, -42, 56, -56]) {
      const testD = Math.round(baseD + shift);
      if (testD < startDist || testD > endDist - 38) continue;
      placed = tryPlaceKicker(-testD, act);
      if (placed) break;
    }
  }

  // Step 3: Anchor 5 grind rails evenly spaced across remaining bands
  const targetRails = 5;
  for (let r = 0; r < targetRails; r += 1) {
    const baseD = startDist + 20 + ((r + 0.35) / targetRails) * (endDist - startDist - 40);
    for (const shift of [0, 18, -18, 34, -34, 52, -52, 68, -68]) {
      const testD = Math.round(baseD + shift);
      if (testD < startDist || testD > endDist - 18) continue;
      if (tryPlaceRail(-testD)) break;
    }
  }

  // Step 4: Sweep high-energy set-pieces along entire track, escalating density Act 1 -> 2 -> 3
  const setPieceBag = makeMiniBag(
    [
      "moving-convoy",
      "traffic-weave",
      "chicane",
      "hop-duck-combo",
      "double-wall",
      "duck-gate",
      "moving-convoy",
      "express-slalom",
      "traffic-weave",
    ],
    rng
  );

  let cursor = startDist;
  while (cursor <= endDist) {
    const { act, actIndex } = getActAtDist(acts, cursor);
    const beatStep =
      actIndex === 0
        ? randInt(rng, 24, 30)
        : actIndex === 1
          ? randInt(rng, 20, 26)
          : randInt(rng, 17, 23);

    const worldZ = -Math.round(cursor);
    const piece = setPieceBag();

    if (piece === "moving-convoy") {
      const first = tryPlaceTraffic(worldZ, pickOne(rng, [0, 2]));
      if (first) {
        const secondLane = first.lane === 0 ? 2 : 0;
        tryPlaceTraffic(worldZ - randInt(rng, 20, 28), secondLane);
        flowSegments.push({ lane: 1, zStart: worldZ + 12, zEnd: worldZ - 18 });
        safeLane = 1;
      }
      cursor += beatStep + 8;
      continue;
    }

    if (piece === "traffic-weave") {
      const car = tryPlaceTraffic(worldZ, pickOne(rng, [0, 2]));
      if (config.lowMeshes?.length) {
        const useHigh = config.highMeshes?.length && rng() < 0.45;
        const mesh = useHigh ? pickOne(rng, config.highMeshes) : pickOne(rng, config.lowMeshes);
        const cand = {
          kind: useHigh ? "high" : "low",
          meshName: mesh,
          lane: 1,
          worldZ: worldZ - randInt(rng, 12, 16),
          halfZ: 1.4,
        };
        if (canPlaceSpec(specs, squeezeZones, cand)) pushSpec(cand);
      }
      if (car) {
        const openLane = car.lane === 0 ? 2 : 0;
        flowSegments.push({ lane: openLane, zStart: worldZ + 10, zEnd: worldZ - 18 });
        safeLane = openLane;
      }
      cursor += beatStep + 4;
      continue;
    }

    if (piece === "chicane") {
      const order = rng() < 0.5 ? [0, 1, 2] : [2, 1, 0];
      const stepZ = randInt(rng, 14, 17);
      for (let i = 0; i < 3; i += 1) {
        const cz = worldZ - i * stepZ;
        if (-cz > endDist) break;
        const cand = {
          kind: "low",
          meshName: pickOne(rng, config.lowMeshes),
          lane: order[i],
          worldZ: cz,
          halfZ: 1.35,
        };
        if (canPlaceSpec(specs, squeezeZones, cand)) pushSpec(cand);
      }
      flowSegments.push({ lane: order[2], zStart: worldZ + 8, zEnd: worldZ - stepZ * 2 });
      safeLane = order[2];
      cursor += stepZ * 2 + Math.round(beatStep * 0.55);
      continue;
    }

    if (piece === "hop-duck-combo" && config.highMeshes?.length && config.lowMeshes?.length) {
      const rLane = pickOne(rng, [0, 1, 2]);
      const lowFirst = rng() < 0.55;
      const gap = randInt(rng, 16, 19);
      const firstCand = {
        kind: lowFirst ? "low" : "high",
        meshName: lowFirst ? pickOne(rng, config.lowMeshes) : pickOne(rng, config.highMeshes),
        lane: rLane,
        worldZ,
        halfZ: 1.4,
      };
      const secondCand = {
        kind: lowFirst ? "high" : "low",
        meshName: lowFirst ? pickOne(rng, config.highMeshes) : pickOne(rng, config.lowMeshes),
        lane: rLane,
        worldZ: worldZ - gap,
        halfZ: 1.4,
      };
      if (canPlaceSpec(specs, squeezeZones, firstCand)) pushSpec(firstCand);
      if (-secondCand.worldZ <= endDist && canPlaceSpec(specs, squeezeZones, secondCand)) {
        pushSpec(secondCand);
      }
      // Flank one side so rhythm lane feels focused
      const flankLane = rLane === 0 ? 2 : rLane === 2 ? 0 : pickOne(rng, [0, 2]);
      const fullChoices = getFullMeshChoices(config, act);
      if (fullChoices.length > 0 && rng() < 0.65) {
        const flank = {
          kind: "full",
          meshName: pickOne(rng, fullChoices),
          lane: flankLane,
          worldZ: worldZ - 6,
          halfZ: 3.1,
        };
        if (canPlaceSpec(specs, squeezeZones, flank)) pushSpec(flank);
      }
      flowSegments.push({ lane: rLane, zStart: worldZ + 10, zEnd: worldZ - gap - 6 });
      safeLane = rLane;
      cursor += gap + Math.round(beatStep * 0.65);
      continue;
    }

    if (piece === "double-wall") {
      const lanes = shuffleArray([0, 1, 2], rng);
      const openLane = lanes[0];
      const fullChoices = getFullMeshChoices(config, act);
      if (fullChoices.length > 0) {
        const wall1 = {
          kind: "full",
          meshName: pickOne(rng, fullChoices),
          lane: lanes[1],
          worldZ,
          halfZ: 3.1,
        };
        if (canPlaceSpec(specs, squeezeZones, wall1)) pushSpec(wall1);
      }
      const useHigh = config.highMeshes?.length && rng() < 0.5;
      const wall2 = {
        kind: useHigh ? "high" : "low",
        meshName: useHigh ? pickOne(rng, config.highMeshes) : pickOne(rng, config.lowMeshes),
        lane: lanes[2],
        worldZ,
        halfZ: 1.4,
      };
      if (canPlaceSpec(specs, squeezeZones, wall2)) pushSpec(wall2);
      flowSegments.push({ lane: openLane, zStart: worldZ + 12, zEnd: worldZ - 12 });
      safeLane = openLane;
      cursor += beatStep;
      continue;
    }

    if (piece === "duck-gate" && config.highMeshes?.length) {
      const highMesh = pickOne(rng, config.highMeshes);
      const lanes = shuffleArray([0, 1, 2], rng);
      // Full 3-lane duck gate is 100% fair and thrilling!
      const count = rng() < 0.35 ? 3 : 2;
      for (let g = 0; g < count; g += 1) {
        const cand = { kind: "high", meshName: highMesh, lane: lanes[g], worldZ, halfZ: 1.5 };
        if (canPlaceSpec(specs, squeezeZones, cand)) pushSpec(cand);
      }
      const openLane = count < 3 ? lanes[2] : safeLane;
      flowSegments.push({ lane: openLane, zStart: worldZ + 10, zEnd: worldZ - 12 });
      safeLane = openLane;
      cursor += beatStep;
      continue;
    }

    // express-slalom fallback
    const lanes = shuffleArray([0, 1, 2], rng);
    const gap = randInt(rng, 13, 16);
    const c1 = {
      kind: "low",
      meshName: pickOne(rng, config.lowMeshes),
      lane: lanes[0],
      worldZ,
      halfZ: 1.35,
    };
    const c2 = {
      kind: "low",
      meshName: pickOne(rng, config.lowMeshes),
      lane: lanes[1],
      worldZ: worldZ - gap,
      halfZ: 1.35,
    };
    if (canPlaceSpec(specs, squeezeZones, c1)) pushSpec(c1);
    if (-c2.worldZ <= endDist && canPlaceSpec(specs, squeezeZones, c2)) pushSpec(c2);
    flowSegments.push({ lane: lanes[2], zStart: worldZ + 8, zEnd: worldZ - gap - 6 });
    safeLane = lanes[2];
    cursor += beatStep + 6;
  }

  // Step 5: Guarantee plenty of moving road vehicles across the whole track
  const minMoving = trackLength >= 1500 ? 12 : 10;
  let attempts = 0;
  while (movingEntries.length < minMoving && attempts < 80) {
    attempts += 1;
    const dist = randInt(rng, startDist + 16, endDist - 12);
    tryPlaceTraffic(-dist, pickOne(rng, [0, 2]));
  }

  // Sort front-to-back (worldZ descending)
  specs.sort((a, b) => b.worldZ - a.worldZ);
  kickerEntries.sort((a, b) => b.worldZ - a.worldZ);
  railEntries.sort((a, b) => b.worldZ - a.worldZ);
  movingEntries.sort((a, b) => b.worldZ - a.worldZ);

  // --- Procedural Pickups ---
  const rawPickups = [];

  addRibbon(rawPickups, 1, -30, -48, 6.0);
  for (const k of kickerEntries) {
    addKickerArc(rawPickups, k.lane, k.worldZ, KICKER_HEIGHT_BOOST, 5);
  }
  for (const r of railEntries) {
    addRailRibbon(
      rawPickups,
      r.lane,
      r.worldZ,
      r.length || 20,
      r.height || DEFAULT_RAIL_HEIGHT,
      4.0
    );
  }
  for (const sq of squeezeZones) {
    addRibbon(rawPickups, sq.openLane, sq.zMax + 18, sq.zMin - 14, 6.4);
  }
  for (const seg of flowSegments) {
    addRibbon(rawPickups, seg.lane, seg.zStart, seg.zEnd, 6.8);
  }
  addRibbon(rawPickups, 1, -(trackLength - 56), -(trackLength - 18), 6.0);

  const isPickupClear = (p) => {
    for (const s of specs) {
      if (Math.abs(p.x - s.x) > 0.65) continue;
      if (s.kind === "full" || s.kind === "moving") {
        const half = (s.halfZ ?? 3.1) + 2.0;
        if (Math.abs(p.z - s.worldZ) <= half) return false;
      } else if (s.kind === "kicker") {
        if (p.y < 0.8 && Math.abs(p.z - s.worldZ) <= 4.8) return false;
      }
    }
    return true;
  };

  const pickups = [];
  for (const p of rawPickups) {
    if (p.z > -20 || p.z < -(trackLength - 10)) continue;
    if (!isPickupClear(p)) continue;
    const dup = pickups.some(
      (q) => Math.abs(q.x - p.x) < 0.4 && Math.abs(q.z - p.z) < 2.2 && Math.abs(q.y - p.y) < 0.8
    );
    if (!dup) pickups.push(p);
  }

  // --- Procedural Word Letters ---
  const word = (config.word || "").toUpperCase();
  const wordLetters = [];
  if (word.length > 0) {
    const firstDist = 85;
    const lastDist = trackLength - 82;
    const usedKickers = new Set();
    const usedRails = new Set();
    let prevZ = 0;

    const minSpacing = Math.min(44, Math.floor((lastDist - firstDist) / Math.max(1, word.length)));
    const airTarget = Math.ceil(word.length * 0.55);
    let airPlaced = 0;

    for (let i = 0; i < word.length; i += 1) {
      const frac = word.length === 1 ? 0.5 : i / (word.length - 1);
      const targetZ = -(firstDist + frac * (lastDist - firstDist));
      const maxAllowedZ = i === 0 ? -70 : prevZ - Math.max(30, minSpacing * 0.68);
      const remaining = word.length - 1 - i;
      const minAllowedZ = -(lastDist - remaining * 28);

      let placed = null;

      if (airPlaced < airTarget || kickerEntries.length - usedKickers.size >= remaining) {
        let bestK = null;
        let bestDelta = Infinity;
        for (const k of kickerEntries) {
          if (usedKickers.has(k.id)) continue;
          const lz = k.worldZ + KICKER_APEX_OFFSET_Z;
          if (lz > maxAllowedZ || lz < minAllowedZ) continue;
          const d = Math.abs(lz - targetZ);
          if (d <= 95 && d < bestDelta) {
            bestDelta = d;
            bestK = k;
          }
        }
        if (bestK) {
          usedKickers.add(bestK.id);
          airPlaced += 1;
          placed = {
            index: i,
            char: word[i],
            x: LANE_X[bestK.lane],
            y: KICKER_APEX_Y,
            z: bestK.worldZ + KICKER_APEX_OFFSET_Z,
          };
        }
      }

      if (!placed) {
        let bestR = null;
        let bestDelta = Infinity;
        for (const r of railEntries) {
          if (usedRails.has(r.id)) continue;
          if (r.worldZ > maxAllowedZ || r.worldZ < minAllowedZ) continue;
          const d = Math.abs(r.worldZ - targetZ);
          if (d <= 65 && d < bestDelta) {
            bestDelta = d;
            bestR = r;
          }
        }
        if (bestR) {
          usedRails.add(bestR.id);
          placed = {
            index: i,
            char: word[i],
            x: LANE_X[bestR.lane],
            y: (bestR.height || DEFAULT_RAIL_HEIGHT) + 1.05,
            z: bestR.worldZ,
          };
        }
      }

      if (!placed) {
        let z = Math.min(maxAllowedZ, Math.max(minAllowedZ, Math.round(targetZ)));
        let chosenLane = 1;
        let bestClear = -1;
        for (const shift of [0, -8, 8, -16, 16, -24, 24]) {
          const testZ = Math.round(z + shift);
          if (testZ > maxAllowedZ || testZ < minAllowedZ) continue;
          for (const lane of [1, 0, 2]) {
            let minDist = Infinity;
            for (const s of specs) {
              if (s.lane !== lane) continue;
              const half = s.kind === "rail" ? (s.length || 20) * 0.5 : (s.halfZ ?? 2.2);
              const d = Math.abs(s.worldZ - testZ) - half;
              if (d < minDist) minDist = d;
            }
            if (minDist > bestClear) {
              bestClear = minDist;
              chosenLane = lane;
              z = testZ;
            }
            if (bestClear >= 14) break;
          }
          if (bestClear >= 14) break;
        }

        for (const sq of squeezeZones) {
          if (z <= sq.zMax + 12 && z >= sq.zMin - 12) {
            chosenLane = sq.openLane;
            break;
          }
        }

        placed = {
          index: i,
          char: word[i],
          x: LANE_X[chosenLane],
          y: 1.05,
          z,
        };
      }

      prevZ = placed.z;
      wordLetters.push(placed);
    }
  }

  return attachChunkLookup({ seed: runSeed, specs, pickups, wordLetters }, chunkLen);
}
