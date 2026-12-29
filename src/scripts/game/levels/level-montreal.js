import * as THREE from "three";
import { createPS1Material } from "../../ps1/ps1-material.js";
import { LANE_X } from "../entities/skater.js";
import { createPedestrianFactory } from "./pedestrians.js";
import { createCityTrafficFactory } from "./city-traffic.js";

export const MONTREAL_LENGTH = 1550;
const CHUNK_LEN = 30;

function createMontrealRoadTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");

  // Weathered dark Montréal asphalt
  ctx.fillStyle = "#292b32";
  ctx.fillRect(0, 0, 128, 128);

  // Subtle aggregate & pothole patch grit
  for (let i = 0; i < 520; i += 1) {
    const x = (i * 37) % 128;
    const y = (i * 61) % 128;
    ctx.fillStyle = i % 3 === 0 ? "#343740" : "#212329";
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.fillStyle = "#1f2026";
  ctx.fillRect(18, 44, 16, 10);
  ctx.fillRect(88, 92, 14, 12);

  // White edge lines
  ctx.fillStyle = "#cfd2d8";
  ctx.fillRect(3, 0, 4, 128);
  ctx.fillRect(121, 0, 4, 128);

  // Dashed lane lines
  ctx.fillStyle = "#e6e8ec";
  for (let y = 8; y < 128; y += 32) {
    ctx.fillRect(42, y, 3, 18);
    ctx.fillRect(83, y, 3, 18);
  }

  // Subtle warm yellow curb line hint on center-left edge
  ctx.fillStyle = "#d9a63a";
  ctx.fillRect(0, 0, 2, 128);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Helper to build bagel ribbons cleanly
function addRibbon(out, lane, zStart, zEnd, step = 6.5, baseY = 0.65) {
  for (let z = zStart; z >= zEnd; z -= step) {
    out.push({ x: LANE_X[lane], y: baseY, z });
  }
}

function addKickerArc(out, lane, lipZ, heightBoost = 1.0, count = 5) {
  const halfSpan = 7.5;
  const peakY = 3.15 * heightBoost;
  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    const z = lipZ - 0.5 - t * (halfSpan * 2);
    const arc = Math.sin(t * Math.PI);
    out.push({ x: LANE_X[lane], y: 0.85 + arc * peakY, z });
  }
}

function addRailRibbon(out, lane, centerZ, length, railHeight = 0.74, step = 4.0) {
  for (let z = centerZ + length * 0.42; z >= centerZ - length * 0.42; z -= step) {
    out.push({ x: LANE_X[lane], y: railHeight + 0.65, z });
  }
}

// Hand-authored Montréal kickers, grind rails, bus squeeze corridors & obstacles
const AUTHORED_SPECS = [
  // Act 1: Mile End / Fairmount (0..450m)
  { kind: "low", meshName: "Mtl_OrangeCone", lane: 0, worldZ: -66 },
  { kind: "rail", lane: 2, worldZ: -95, length: 18, height: 0.74 },
  { kind: "low", meshName: "Mtl_Sawhorse", lane: 0, worldZ: -128 },
  { kind: "moving", meshName: "Mtl_TrafficCar", lane: 2, worldZ: -140, moveSpeed: -4.0, ry: 0, carColor: 0x2e6bb0 },
  { kind: "low", meshName: "Mtl_OrangeCone", lane: 1, worldZ: -154 },
  { kind: "kicker", meshName: "Mtl_RoadworkKicker", lane: 1, worldZ: -195, stage2Trick: null, heightBoost: 1.0 }, // Ollie tutorial #1 (N!)
  { kind: "full", meshName: "Mtl_StmBus", lane: 0, worldZ: -195, halfZ: 3.1 },
  // Bus Squeeze Corridor #1: only center lane 1 open
  { kind: "full", meshName: "Mtl_StmBus", lane: 0, worldZ: -260, halfZ: 3.1 },
  { kind: "full", meshName: "Mtl_StmBus", lane: 2, worldZ: -260, halfZ: 3.1 },
  { kind: "low", meshName: "Mtl_OrangeCone", lane: 0, worldZ: -292 },
  { kind: "kicker", meshName: "Mtl_RoadworkKicker", lane: 2, worldZ: -330, stage2Trick: null, heightBoost: 1.0 }, // Ollie tutorial #2
  { kind: "moving", meshName: "Mtl_TrafficCar", lane: 0, worldZ: -352, moveSpeed: 4.6, ry: Math.PI, carColor: 0xf4f4f6, taxi: true },
  { kind: "high", meshName: "Mtl_Scaffolding", lane: 0, worldZ: -368 },
  { kind: "low", meshName: "Mtl_OrangeCone", lane: 1, worldZ: -414 },
  { kind: "rail", lane: 0, worldZ: -440, length: 20, height: 0.74 },

  // Act 2: Mont-Royal & Jeanne-Mance (450..1050m)
  { kind: "full", meshName: "Mtl_StmBus", lane: 2, worldZ: -485, halfZ: 3.1 },
  { kind: "low", meshName: "Mtl_Sawhorse", lane: 0, worldZ: -492 },
  { kind: "kicker", meshName: "Mtl_RoadworkKicker", lane: 1, worldZ: -540, stage2Trick: "pop-shuvit", heightBoost: 1.05 }, // R!
  { kind: "moving", meshName: "Mtl_TrafficCar", lane: 0, worldZ: -575, moveSpeed: 5.0, ry: Math.PI, carColor: 0x9e322e },
  // Bus Squeeze Corridor #2: only right lane 2 open
  { kind: "full", meshName: "Mtl_StmBus", lane: 0, worldZ: -625, halfZ: 3.1 },
  { kind: "full", meshName: "Mtl_StmBus", lane: 1, worldZ: -625, halfZ: 3.1 },
  { kind: "kicker", meshName: "Mtl_RoadworkKicker", lane: 2, worldZ: -690, stage2Trick: "kickflip", heightBoost: 1.08 }, // A!
  { kind: "full", meshName: "Mtl_StmBus", lane: 0, worldZ: -745, halfZ: 3.1 },
  { kind: "rail", lane: 2, worldZ: -790, length: 20, height: 0.74 },
  { kind: "kicker", meshName: "Mtl_RoadworkKicker", lane: 1, worldZ: -840, stage2Trick: "heelflip", heightBoost: 1.08 }, // C!
  { kind: "moving", meshName: "Mtl_TrafficCar", lane: 0, worldZ: -865, moveSpeed: 5.2, ry: Math.PI, carColor: 0x264b3c },
  { kind: "high", meshName: "Mtl_Scaffolding", lane: 0, worldZ: -910 },
  { kind: "high", meshName: "Mtl_Scaffolding", lane: 2, worldZ: -910 },
  { kind: "kicker", meshName: "Mtl_RoadworkKicker", lane: 1, worldZ: -975, stage2Trick: "indy-grab", heightBoost: 1.08 }, // T!

  // Act 3: Lower Parc & Downtown Approach (1050..1550m)
  { kind: "moving", meshName: "Mtl_TrafficCar", lane: 0, worldZ: -1035, moveSpeed: 5.4, ry: Math.PI, carColor: 0xf4f4f6, taxi: true },
  { kind: "full", meshName: "Mtl_StmBus", lane: 1, worldZ: -1075, halfZ: 3.1 },
  // Bus Squeeze Corridor #3: double-length STM bus canyon, only right lane 2 open (letter I!)
  { kind: "full", meshName: "Mtl_StmBus", lane: 0, worldZ: -1132, halfZ: 3.1 },
  { kind: "full", meshName: "Mtl_StmBus", lane: 1, worldZ: -1132, halfZ: 3.1 },
  { kind: "full", meshName: "Mtl_StmBus", lane: 0, worldZ: -1146, halfZ: 3.1 },
  { kind: "full", meshName: "Mtl_StmBus", lane: 1, worldZ: -1146, halfZ: 3.1 },
  { kind: "low", meshName: "Mtl_OrangeCone", lane: 1, worldZ: -1192 },
  { kind: "high", meshName: "Mtl_Scaffolding", lane: 2, worldZ: -1225 },
  { kind: "rail", lane: 1, worldZ: -1265, length: 22, height: 0.74 },
  { kind: "moving", meshName: "Mtl_TrafficCar", lane: 2, worldZ: -1275, moveSpeed: -4.2, ry: 0, carColor: 0x2e6bb0 },
  { kind: "kicker", meshName: "Mtl_RoadworkKicker", lane: 1, worldZ: -1320, stage2Trick: "kickflip", heightBoost: 1.1 }, // O!
  { kind: "full", meshName: "Mtl_StmBus", lane: 2, worldZ: -1372, halfZ: 3.1 },
  { kind: "low", meshName: "Mtl_OrangeCone", lane: 0, worldZ: -1392 },
  { kind: "kicker", meshName: "Mtl_RoadworkKicker", lane: 0, worldZ: -1418, stage2Trick: "heelflip", heightBoost: 1.08 },
  { kind: "low", meshName: "Mtl_Sawhorse", lane: 2, worldZ: -1495 },
];

function buildPickups() {
  const out = [];
  // Act 1
  addRibbon(out, 1, -35, -75, 6.5);
  addRailRibbon(out, 2, -95, 18);
  addRibbon(out, 1, -125, -182, 7.0);
  addKickerArc(out, 1, -195, 1.0, 5);
  addRibbon(out, 1, -238, -280, 6.5); // guides through STM squeeze #1
  addRibbon(out, 1, -295, -318, 6.5);
  addKickerArc(out, 2, -330, 1.0, 5);
  addRibbon(out, 0, -350, -405, 7.0);
  addRailRibbon(out, 0, -440, 20);

  // Act 2
  addRibbon(out, 1, -468, -525, 7.0);
  addKickerArc(out, 1, -540, 1.05, 5);
  addRibbon(out, 2, -595, -660, 6.8); // guides through STM squeeze #2
  addKickerArc(out, 2, -690, 1.08, 5);
  addRibbon(out, 1, -720, -770, 6.8);
  addRailRibbon(out, 2, -790, 20);
  addKickerArc(out, 1, -840, 1.08, 5);
  addRibbon(out, 1, -870, -960, 7.2);
  addKickerArc(out, 1, -975, 1.08, 5);
  addRibbon(out, 1, -1005, -1042, 7.0);

  // Act 3
  addRibbon(out, 2, -1055, -1195, 7.0); // guides through double STM squeeze #3
  addRibbon(out, 1, -1218, -1245, 7.2);
  addRailRibbon(out, 1, -1265, 22);
  addKickerArc(out, 1, -1320, 1.1, 5);
  addRibbon(out, 0, -1350, -1382, 6.8);
  addKickerArc(out, 0, -1418, 1.08, 5);
  addRibbon(out, 1, -1445, -1530, 6.5);

  return out;
}

// Exact 11 letters spelling "INTERACTION" (kicker letters matched to real Ollie apex: 3.65m–4.30m)
const WORD_LETTERS = [
  { index: 0, char: "I", x: LANE_X[1], y: 1.05, z: -90 },
  { index: 1, char: "N", x: LANE_X[1], y: 3.65, z: -202 },   // above Ollie tutorial #1
  { index: 2, char: "T", x: LANE_X[2], y: 1.05, z: -285 },
  { index: 3, char: "E", x: LANE_X[0], y: 1.05, z: -380 },   // after scaffolding duck
  { index: 4, char: "R", x: LANE_X[1], y: 4.00, z: -548 },   // above Pop Shuvit kicker
  { index: 5, char: "A", x: LANE_X[2], y: 4.20, z: -698 },   // above Kickflip kicker
  { index: 6, char: "C", x: LANE_X[1], y: 4.20, z: -848 },   // above Heelflip kicker
  { index: 7, char: "T", x: LANE_X[1], y: 4.20, z: -984 },   // above Indy Grab kicker (frames Cross!)
  { index: 8, char: "I", x: LANE_X[2], y: 1.05, z: -1140 },  // beside STM bus
  { index: 9, char: "O", x: LANE_X[1], y: 4.30, z: -1329 },  // above roadwork Kickflip kicker
  { index: 10, char: "N", x: LANE_X[1], y: 1.05, z: -1468 }, // final downtown sprint
];

function cloneTemplate(templateMap, name) {
  const proto = templateMap.get(name);
  if (!proto) return null;
  return proto.clone(true);
}

export const MONTREAL_LEVEL = {
  id: "montreal",
  name: "Montréal, QC",
  subtitle: "Avenue du Parc · NW → SE",
  loadingTitle: "Heading down Avenue du Parc…",
  trackLength: MONTREAL_LENGTH,
  landmarksUrl: "/game/landmarks_montreal.glb",
  pickupMeshName: "Collectible_Bagel",
  pickupLabel: "Bagels",
  word: "INTERACTION",
  wordLetters: WORD_LETTERS,
  pickups: buildPickups(),
  environment: {
    skyId: "montreal",
    skyTop: 0x3b6190,
    skyHorizon: 0xdfa372,
    fogColor: 0xdca06f,
    fogNear: 45,
    fogFar: 118,
    sunColor: 0xffdca8,
    sunDir: [28, 26, -12],
    hemiSky: 0xa9c4e6,
    hemiGround: 0x3d3028,
    rimColor: 0x7ab8e8,
    rimDir: [-18, 16, 16],
  },
  getGroundHeight: () => 0,
  createRoadTexture: createMontrealRoadTexture,

  getChunkSpecs(chunkIndex) {
    const startZ = -chunkIndex * CHUNK_LEN;
    const endZ = startZ - CHUNK_LEN;
    const out = [];
    for (let i = 0; i < AUTHORED_SPECS.length; i += 1) {
      const s = AUTHORED_SPECS[i];
      if (s.worldZ <= startZ && s.worldZ > endZ) {
        out.push({
          id: `mtl-${i}`,
          kind: s.kind,
          meshName: s.meshName,
          lane: s.lane,
          x: LANE_X[s.lane],
          worldZ: s.worldZ,
          localZ: s.worldZ - startZ,
          length: s.length,
          height: s.height,
          halfZ: s.halfZ,
          moveSpeed: s.moveSpeed || 0,
          carColor: s.carColor,
          taxi: Boolean(s.taxi),
          ry: s.ry ?? 0,
          launchVy: 12.2 * (s.heightBoost || 1.0),
          stage2Trick: s.stage2Trick ?? null,
          heightBoost: s.heightBoost ?? 1.0,
          triggerLead: 7.5,
          triggered: false,
          hit: false,
        });
      }
    }
    return out;
  },

  buildObstacleMesh(spec, templateMap, fallbackFactory, sharedMats) {
    if (spec.meshName === "Mtl_TrafficCar" && sharedMats?.traffic) {
      const car = sharedMats.traffic.buildCar({
        color: spec.carColor ?? 0x2e6bb0,
        taxi: Boolean(spec.taxi),
      });
      if (spec.ry) car.rotation.y = spec.ry;
      return car;
    }
    const mesh = cloneTemplate(templateMap, spec.meshName);
    if (mesh) return mesh;
    return fallbackFactory.buildMesh(spec.kind);
  },

  buildChunkScenery(index, chunkGroup, templateMap, worldUniforms, sharedMats, ctx) {
    const zStart = -index * CHUNK_LEN;
    const isAct1 = zStart > -450;
    const isAct2 = zStart <= -450 && zStart > -1050;

    // Ground lawn / plaza strips strictly outside the curbs (no overlap under road)
    const flankMat = isAct2 ? sharedMats.parkMat : sharedMats.sidewalkMat;
    const flankL = new THREE.Mesh(sharedMats.flankGeo, flankMat);
    flankL.position.set(-17.2, 0, 0);
    const flankR = new THREE.Mesh(sharedMats.flankGeo, flankMat);
    flankR.position.set(17.2, 0, 0);
    chunkGroup.add(flankL, flankR);

    if (isAct1) {
      // Mile End / Fairmount: brick triplexes + spiral stairs on left (east, x = +8)
      const triA = cloneTemplate(templateMap, index % 2 === 0 ? "Mtl_TriplexA" : "Mtl_TriplexB");
      if (triA) {
        triA.position.set(-7.8, 0, -4);
        chunkGroup.add(triA);
      }
      if (index === 4) {
        const bagelShop = cloneTemplate(templateMap, "Mtl_BagelShop");
        if (bagelShop) {
          bagelShop.position.set(-7.8, 0, 8);
          chunkGroup.add(bagelShop);
        }
      } else {
        const triR = cloneTemplate(templateMap, index % 2 === 0 ? "Mtl_TriplexB" : "Mtl_TriplexA");
        if (triR) {
          triR.position.set(7.8, 0, 2);
          triR.rotation.y = Math.PI;
          chunkGroup.add(triR);
        }
      }
      if (index % 2 === 0) {
        const stairs = cloneTemplate(templateMap, "Mtl_SpiralStairs");
        if (stairs) {
          stairs.position.set(-4.9, 0, -4);
          chunkGroup.add(stairs);
        }
      }
      if (index % 3 === 1) {
        const bixi = cloneTemplate(templateMap, "Mtl_BixiRack");
        if (bixi) {
          bixi.position.set(4.5, 0, -7);
          chunkGroup.add(bixi);
        }
      }
    } else if (isAct2) {
      // Mount Royal slope & trees on RIGHT side (+X) framing Parc Ave!
      const ridge = cloneTemplate(templateMap, "Mtl_MountRoyalRidge");
      if (ridge) {
        ridge.position.set(22, 0, 0);
        ridge.rotation.y = Math.PI;
        chunkGroup.add(ridge);
      }
      for (const tz of [-9, 8]) {
        const treeR = cloneTemplate(templateMap, "Mtl_ParkTree");
        if (treeR) {
          treeR.position.set(6.4, 0, tz);
          treeR.scale.setScalar(0.95 + (index % 3) * 0.14);
          chunkGroup.add(treeR);
        }
      }
      const treeL = cloneTemplate(templateMap, "Mtl_ParkTree");
      if (treeL) {
        treeL.position.set(-6.5, 0, -3);
        treeL.scale.setScalar(1.0 + (index % 2) * 0.18);
        chunkGroup.add(treeL);
      }
      if (index === 25) {
        const cross = cloneTemplate(templateMap, "Mtl_MountRoyalCross");
        if (cross) {
          cross.position.set(28, 12, 0);
          chunkGroup.add(cross);
        }
      }
    } else {
      // Act 3: Lower Parc & Downtown Approach
      for (const side of [-1, 1]) {
        const b = cloneTemplate(templateMap, (index + (side > 0 ? 1 : 0)) % 2 === 0 ? "Mtl_TriplexA" : "Mtl_TriplexB");
        if (b) {
          b.position.set(side * 8.1, 0, side > 0 ? 3 : -4);
          if (side > 0) b.rotation.y = Math.PI;
          b.scale.set(1.05, 1.35 + (index % 3) * 0.25, 1.0);
          chunkGroup.add(b);
        }
      }
      if (index % 4 === 0) {
        const shelter = cloneTemplate(templateMap, "Mtl_StmShelter");
        if (shelter) {
          shelter.position.set(4.8, 0, -8);
          chunkGroup.add(shelter);
        }
      }
    }

    // Dense lively 3D walking pedestrians & ambient cyclists/cars across ALL 3 acts!
    if (sharedMats.peds) {
      const pedSpecs = isAct2
        ? [
            { x: -5.4, z: -10, minZ: -14, maxZ: 14, speed: 1.05, dir: -1, variant: (index * 3) % 12 },
            { x: -6.0, z: 3, minZ: -14, maxZ: 14, speed: 1.55, dir: 1, variant: (index * 5 + 2) % 12 },
            { x: 5.2, z: -7, minZ: -14, maxZ: 14, speed: 1.2, dir: -1, variant: (index * 7 + 1) % 12 },
            { x: 5.9, z: 6, minZ: -14, maxZ: 14, speed: 0.9, dir: 1, variant: (index * 2 + 4) % 12 },
            { x: 5.5, z: -1, minZ: -14, maxZ: 14, speed: 0, yaw: -Math.PI * 0.45, variant: (index + 9) % 12 },
          ]
        : [
            { x: -5.2, z: -11, minZ: -14, maxZ: 14, speed: 1.05, dir: -1, variant: (index * 3) % 12 },
            { x: -5.9, z: -2, minZ: -14, maxZ: 14, speed: 0.95, dir: 1, variant: (index * 4 + 1) % 12 },
            { x: -5.4, z: 8, minZ: -14, maxZ: 14, speed: 1.15, dir: -1, variant: (index * 7 + 3) % 12 },
            { x: 5.2, z: -9, minZ: -14, maxZ: 14, speed: 1.0, dir: 1, variant: (index * 5 + 2) % 12 },
            { x: 5.9, z: 1, minZ: -14, maxZ: 14, speed: 1.1, dir: -1, variant: (index * 6 + 5) % 12 },
            { x: 5.4, z: 10, minZ: -14, maxZ: 14, speed: 0.92, dir: 1, variant: (index * 2 + 8) % 12 },
          ];
      const walkers = sharedMats.peds.spawnCrowd(chunkGroup, pedSpecs);
      ctx?.addWalkers?.(walkers);
    }

    if (sharedMats.traffic) {
      const ambient = [];
      // Outer bike-lane cyclists gliding smoothly beside the Avenue du Parc curb
      const rider = sharedMats.traffic.buildCyclist({
        frameColor: index % 2 === 0 ? 0xd9382e : 0x2a6fb0,
        jacketColor: [0x2e648e, 0xd4a428, 0x3b7a57, 0xb84a39][index % 4],
      });
      rider.position.set(index % 2 === 0 ? 3.3 : -3.3, 0, -4);
      if (index % 2 === 1) rider.rotation.y = Math.PI;
      chunkGroup.add(rider);
      ambient.push({
        mesh: rider,
        minZ: -14,
        maxZ: 14,
        speed: 4.4,
        dir: index % 2 === 0 ? -1 : 1,
        offset: (index * 7) % 28,
        sway: true,
      });
      ctx?.addAmbientMovers?.(ambient);
    }
  },

  buildFinishArch(templateMap) {
    return cloneTemplate(templateMap, "Mtl_FinishArch");
  },

  buildDistantVista(scene, templateMap, worldUniforms) {
    const group = new THREE.Group();
    const skyline = cloneTemplate(templateMap, "Mtl_DowntownSkyline");
    const backSkyline = cloneTemplate(templateMap, "Mtl_BackSkyline");
    const makeNoFog = (obj) => {
      if (!obj) return;
      obj.traverse((child) => {
        if (!child.isMesh) return;
        child.frustumCulled = false;
        const src = Array.isArray(child.material) ? child.material[0] : child.material;
        child.material = createPS1Material(src, worldUniforms, {
          fog: false,
          color: 0xffffff,
        });
      });
    };
    if (skyline) {
      makeNoFog(skyline);
      skyline.scale.setScalar(1.3);
      group.add(skyline);
    }
    if (backSkyline) {
      makeNoFog(backSkyline);
      backSkyline.position.set(0, -1, -24);
      backSkyline.scale.setScalar(1.35);
      group.add(backSkyline);
    }
    group.position.set(0, -1, -135);
    scene.add(group);
    return {
      mesh: group,
      update: (skaterZ, trackLength) => {
        const p = Math.min(1, Math.max(0, -skaterZ / Math.max(trackLength, 1)));
        // Grows closer as player descends Parc Ave toward downtown!
        group.position.z = skaterZ - (125 - p * 48);
        group.position.y = -2 + p * 2.5;
      },
      dispose: () => {
        scene.remove(group);
      },
    };
  },

  createSharedMats(worldUniforms) {
    const flankGeo = new THREE.PlaneGeometry(24, CHUNK_LEN, 2, 6);
    flankGeo.rotateX(-Math.PI / 2);
    const parkMat = createPS1Material(null, worldUniforms, { color: 0x3b5932, side: THREE.FrontSide });
    const sidewalkMat = createPS1Material(null, worldUniforms, { color: 0x565450, side: THREE.FrontSide });
    const peds = createPedestrianFactory(worldUniforms);
    const traffic = createCityTrafficFactory(worldUniforms);
    return {
      flankGeo,
      parkMat,
      sidewalkMat,
      peds,
      traffic,
      dispose: () => {
        flankGeo.dispose();
        parkMat.dispose();
        sidewalkMat.dispose();
        peds.dispose();
        traffic.dispose();
      },
    };
  },

  buildHeroScene(templateMap, worldUniforms) {
    const group = new THREE.Group();
    group.name = "MontrealHeroScene";
    const localGeos = [];
    const localMats = [];
    const localTex = [];
    const peds = createPedestrianFactory(worldUniforms);
    const traffic = createCityTrafficFactory(worldUniforms);

    const roadTex = createMontrealRoadTexture();
    roadTex.repeat.set(1, 11);
    localTex.push(roadTex);
    const roadMat = createPS1Material(null, worldUniforms, { map: roadTex, side: THREE.FrontSide });
    const curbMat = createPS1Material(null, worldUniforms, { color: 0x6f7480, side: THREE.FrontSide });
    const sidewalkMat = createPS1Material(null, worldUniforms, { color: 0x565450, side: THREE.FrontSide });
    const parkMat = createPS1Material(null, worldUniforms, { color: 0x3b5932, side: THREE.FrontSide });
    localMats.push(roadMat, curbMat, sidewalkMat, parkMat);

    const roadGeo = new THREE.PlaneGeometry(7.2, 130, 2, 16);
    roadGeo.rotateX(-Math.PI / 2);
    const road = new THREE.Mesh(roadGeo, roadMat);
    road.position.set(0, 0, -47);
    group.add(road);

    const curbGeo = new THREE.BoxGeometry(1.6, 0.24, 130, 1, 1, 16);
    const curbL = new THREE.Mesh(curbGeo, curbMat);
    curbL.position.set(-4.4, 0.12, -47);
    const curbR = new THREE.Mesh(curbGeo, curbMat);
    curbR.position.set(4.4, 0.12, -47);
    group.add(curbL, curbR);

    const flankGeo = new THREE.PlaneGeometry(34, 130, 2, 14);
    flankGeo.rotateX(-Math.PI / 2);
    const flankL = new THREE.Mesh(flankGeo, sidewalkMat);
    flankL.position.set(-22.2, 0, -47);
    const flankR = new THREE.Mesh(flankGeo, parkMat);
    flankR.position.set(22.2, 0, -47);
    group.add(flankL, flankR);
    localGeos.push(roadGeo, curbGeo, flankGeo);

    const makeNoFog = (obj) => {
      if (!obj) return;
      obj.traverse((child) => {
        if (!child.isMesh) return;
        const src = Array.isArray(child.material) ? child.material[0] : child.material;
        const m = createPS1Material(src, worldUniforms, { fog: false, color: 0xffffff });
        child.material = m;
        localMats.push(m);
      });
    };

    const add = (name, x, y, z, ry = 0, s = 1, noFog = false) => {
      const m = cloneTemplate(templateMap, name);
      if (!m) return null;
      m.position.set(x, y, z);
      m.rotation.y = ry;
      if (s !== 1) m.scale.setScalar(s);
      if (noFog) makeNoFog(m);
      group.add(m);
      return m;
    };

    // Left: Mile End brick triplexes, spiral stairs, bagel shop, orange cone, kicker
    add("Mtl_TriplexA", -7.8, 0, -10);
    add("Mtl_SpiralStairs", -4.9, 0, -10);
    add("Mtl_BagelShop", -7.8, 0, -21);
    add("Mtl_TriplexB", -8.0, 0, -33);
    add("Mtl_OrangeCone", -3.8, 0, -5.8);
    add("Mtl_RoadworkKicker", 0.0, 0, -16.5);

    // Right: Mount Royal ridge, illuminated Cross, lush park trees, BIXI station & STM shelter
    add("Mtl_BixiRack", 5.2, 0, -6.5);
    add("Mtl_StmShelter", 5.4, 0, -15.5, 0);
    add("Mtl_ParkTree", 7.4, 0, -11, 0.2, 1.15);
    add("Mtl_ParkTree", 7.8, 0, -22, 0.9, 1.25);
    add("Mtl_ParkTree", 9.6, 0, -32, 1.7, 1.38);
    add("Mtl_ParkTree", 12.2, 0, -18, 2.4, 1.45);
    add("Mtl_TriplexA", 11.4, 0, -40, Math.PI, 1.0);
    add("Mtl_MountRoyalRidge", 22, 0, -34, Math.PI - 0.12, 1.15, true);
    add("Mtl_MountRoyalCross", 20, 10.5, -40, Math.PI - 0.18, 1.1, true);

    // Layered downtown skyline + deep Jacques Cartier Bridge back-skyline
    add("Mtl_DowntownSkyline", 2, -1, -72, 0, 0.95, true);
    add("Mtl_BackSkyline", 0, -1.5, -96, 0, 1.08, true);

    // Animated STM buses & Montreal cars/taxis following right-hand traffic (full off-screen/fog wrap -108..+14!)
    const movers = [];
    const bus1 = add("Mtl_StmBus", 2.25, 0, -18, Math.PI); // right lane, receding (-Z)
    if (bus1) movers.push({ mesh: bus1, minZ: -108, maxZ: 14, speed: 6.4, dir: -1, offset: 18 });
    const bus2 = add("Mtl_StmBus", 2.25, 0, -78, Math.PI); // right lane, receding (-Z)
    if (bus2) movers.push({ mesh: bus2, minZ: -108, maxZ: 14, speed: 6.4, dir: -1, offset: 58 });
    const busOncoming = add("Mtl_StmBus", -2.25, 0, -56, 0); // left lane, oncoming (+Z, front 40-205 visible!)
    if (busOncoming) movers.push({ mesh: busOncoming, minZ: -108, maxZ: 14, speed: 6.6, dir: 1, offset: 58 });

    // Animated BIXI cyclists following right-hand traffic inside the asphalt edge (±3.3)
    const riderSpecs = [
      { x: 3.3, ry: 0, minZ: -108, maxZ: 14, speed: 4.5, dir: -1, offset: 6 },
      { x: 3.3, ry: 0, minZ: -108, maxZ: 14, speed: 4.1, dir: -1, offset: 30 },
      { x: 3.3, ry: 0, minZ: -108, maxZ: 14, speed: 4.7, dir: -1, offset: 58 },
      { x: 3.3, ry: 0, minZ: -108, maxZ: 14, speed: 4.3, dir: -1, offset: 84 },
      { x: 3.3, ry: 0, minZ: -108, maxZ: 14, speed: 4.6, dir: -1, offset: 108 },
      { x: -3.3, ry: Math.PI, minZ: -108, maxZ: 14, speed: 4.2, dir: 1, offset: 22 },
    ];
    for (const rs of riderSpecs) {
      const r =
        add("Mtl_BixiRider", rs.x, 0, rs.minZ + rs.offset, rs.ry) ||
        (() => {
          const c = traffic.buildCyclist({ frameColor: 0xc8372d, jacketColor: 0x2e648e });
          c.position.set(rs.x, 0, rs.minZ + rs.offset);
          c.rotation.y = rs.ry;
          group.add(c);
          return c;
        })();
      movers.push({ mesh: r, ...rs, sway: true });
    }

    const carSpecs = [
      { x: 2.25, ry: 0, minZ: -108, maxZ: 14, speed: 6.4, dir: -1, offset: 96, color: 0xf4f4f6, taxi: true },
      { x: -2.25, ry: Math.PI, minZ: -108, maxZ: 14, speed: 6.6, dir: 1, offset: 96, color: 0x9e322e, taxi: false },
      { x: -2.25, ry: Math.PI, minZ: -108, maxZ: 14, speed: 6.6, dir: 1, offset: 18, color: 0x2d5e8c, taxi: false },
    ];
    for (const cs of carSpecs) {
      const car = traffic.buildCar({ color: cs.color, taxi: cs.taxi });
      car.position.set(cs.x, 0, cs.minZ + cs.offset);
      car.rotation.y = cs.ry;
      group.add(car);
      movers.push({ mesh: car, ...cs });
    }

    // 24 articulated 3D walking pedestrians filling both sidewalks
    const walkerSpecs = [];
    for (let i = 0; i < 12; i += 1) {
      walkerSpecs.push({
        x: i % 2 === 0 ? -5.15 : -5.95,
        z: 8 - i * 8.2,
        minZ: -92,
        maxZ: 12,
        speed: 0.88 + (i % 4) * 0.1,
        dir: i % 2 === 0 ? -1 : 1,
        variant: i,
      });
      walkerSpecs.push({
        x: i % 2 === 0 ? 5.15 : 5.95,
        z: 6 - i * 8.2,
        minZ: -92,
        maxZ: 12,
        speed: 0.92 + ((i + 2) % 4) * 0.1,
        dir: i % 2 === 0 ? 1 : -1,
        variant: (i + 5) % 12,
      });
    }
    const walkers = peds.spawnCrowd(group, walkerSpecs);

    return {
      group,
      update: (elapsed = 0) => {
        for (const m of movers) {
          const span = m.maxZ - m.minZ;
          const raw = (m.offset + m.dir * elapsed * m.speed) % span;
          const wrapped = raw < 0 ? raw + span : raw;
          m.mesh.position.z = m.minZ + wrapped;
          if (m.sway) {
            m.mesh.rotation.z = Math.sin(elapsed * 5.2 + m.offset) * 0.045;
          }
        }
        peds.updateWalkers(walkers, elapsed);
      },
      dispose: () => {
        peds.dispose();
        traffic.dispose();
        for (const g of localGeos) g.dispose();
        for (const t of localTex) t.dispose();
        for (const m of localMats) m.dispose();
      },
    };
  },
};
