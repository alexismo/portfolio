import * as THREE from "three";
import { createPS1Material } from "../../ps1/ps1-material.js";
import { LANE_X } from "../entities/skater.js";
import { createPedestrianFactory } from "./pedestrians.js";
import { createCityTrafficFactory } from "./city-traffic.js";

export const SHANGHAI_LENGTH = 1550;
const CHUNK_LEN = 30;

/**
 * Pure elevation profile for Shanghai:
 *   0 .. -420m    Pudong elevated promenade (y = +4.0m)
 *  -420 .. -540m  Smooth cosine climb (+4.0m -> +11.5m)
 *  -540 .. -820m  Huangpu bridge arch (peaking at +14.0m)
 *  -820 .. -960m  Thrilling cosine descent (+11.5m -> 0.0m)
 *  -960 .. -1550m Nanjing Road boulevard (y = 0.0m)
 */
export function getShanghaiGroundHeight(z) {
  if (z >= -420) return 4.0;
  if (z >= -540) {
    const t = (z - -420) / (-540 - -420); // 0 -> 1
    return 4.0 + (11.5 - 4.0) * (0.5 - 0.5 * Math.cos(t * Math.PI));
  }
  if (z >= -820) {
    const t = (z - -540) / (-820 - -540);
    return 11.5 + 2.5 * Math.sin(t * Math.PI);
  }
  if (z >= -960) {
    const t = (z - -820) / (-960 - -820);
    return 11.5 * (0.5 + 0.5 * Math.cos(t * Math.PI));
  }
  return 0.0;
}

function createShanghaiRoadTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");

  // Dark twilight wet asphalt
  ctx.fillStyle = "#191c2b";
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 420; i += 1) {
    const x = (i * 37) % 128;
    const y = (i * 61) % 128;
    ctx.fillStyle = i % 3 === 0 ? "#24283e" : "#121420";
    ctx.fillRect(x, y, 2, 2);
  }
  // Neon cyan & magenta edge accents
  ctx.fillStyle = "#32e8ff";
  ctx.fillRect(2, 0, 4, 128);
  ctx.fillStyle = "#ff4aa8";
  ctx.fillRect(122, 0, 4, 128);
  // Crisp dashed lane dividers
  ctx.fillStyle = "#d8e4ff";
  for (let y = 8; y < 128; y += 32) {
    ctx.fillRect(42, y, 3, 18);
    ctx.fillRect(83, y, 3, 18);
  }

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

function createWaterTexture() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#0e1530";
  ctx.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 90; i += 1) {
    const x = (i * 19) % 64;
    const y = (i * 29) % 64;
    ctx.fillStyle = i % 4 === 0 ? "#ff52a8" : i % 3 === 0 ? "#28c8ff" : "#18244a";
    ctx.fillRect(x, y, 8, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 14);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function addRibbon(out, lane, zStart, zEnd, step = 6.5, baseY = 0.65) {
  for (let z = zStart; z >= zEnd; z -= step) {
    out.push({ x: LANE_X[lane], y: baseY, z });
  }
}

function addKickerArc(out, lane, lipZ, heightBoost = 1.0, count = 5) {
  const halfSpan = 7.5 * Math.sqrt(heightBoost);
  const peakY = 3.15 * heightBoost * heightBoost * 0.96;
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

// Hand-authored Shanghai kickers, grind rails, bus squeeze corridors, & moving Nanjing Road traffic
const AUTHORED_SPECS = [
  // Act 1: Pudong / Lujiazui Elevated Promenade (0..-420m, y = +4.0m flat)
  { kind: "low", meshName: "Sh_EScooter", lane: 0, worldZ: -68 },
  { kind: "low", meshName: "Sh_EScooter", lane: 2, worldZ: -102 },
  { kind: "rail", lane: 2, worldZ: -135, length: 20, height: 0.74 },
  { kind: "moving", meshName: "Sh_TrafficCar", lane: 0, worldZ: -175, moveSpeed: 4.8, ry: Math.PI, carColor: 0x20d6c7, taxi: true },
  { kind: "kicker", meshName: "Sh_PlazaKicker", lane: 0, worldZ: -195, stage2Trick: "kickflip", heightBoost: 1.06 },
  // Bus Squeeze Corridor #1 (Pudong): only center lane 1 open
  { kind: "full", meshName: "Sh_CityBus", lane: 0, worldZ: -242, halfZ: 3.1 },
  { kind: "full", meshName: "Sh_CityBus", lane: 2, worldZ: -242, halfZ: 3.1 },
  { kind: "rail", lane: 0, worldZ: -292, length: 20, height: 0.74 },
  { kind: "moving", meshName: "Sh_TrafficCar", lane: 2, worldZ: -310, moveSpeed: -4.2, ry: 0, carColor: 0xe8e8f0 },
  { kind: "kicker", meshName: "Sh_PlazaKicker", lane: 1, worldZ: -350, stage2Trick: "pop-shuvit", heightBoost: 1.08 }, // O!

  // Act 2: Huangpu River Bridge Crossing (-420..-960m, rising to y = +14.0m then dropping to 0m)
  { kind: "low", meshName: "Sh_EScooter", lane: 0, worldZ: -468 },
  { kind: "high", meshName: "Sh_NeonGantry", lane: 2, worldZ: -512 },
  { kind: "kicker", meshName: "Sh_PlazaKicker", lane: 1, worldZ: -580, stage2Trick: "360-flip", heightBoost: 1.25 }, // K! (2-finger Tre Flip)
  { kind: "moving", meshName: "Sh_TrafficCar", lane: 0, worldZ: -615, moveSpeed: 5.0, ry: Math.PI, carColor: 0x2e6bb0 },
  // Bus Squeeze Corridor #2 (Bridge crest): only left lane 0 open
  { kind: "full", meshName: "Sh_CityBus", lane: 1, worldZ: -680, halfZ: 3.1 },
  { kind: "full", meshName: "Sh_CityBus", lane: 2, worldZ: -680, halfZ: 3.1 },
  { kind: "kicker", meshName: "Sh_PlazaKicker", lane: 2, worldZ: -760, stage2Trick: "180-360-spin", heightBoost: 1.26 }, // E! (2-finger 360 Spin)
  { kind: "moving", meshName: "Sh_TrafficCar", lane: 0, worldZ: -815, moveSpeed: 5.2, ry: Math.PI, carColor: 0x20d6c7, taxi: true },
  { kind: "high", meshName: "Sh_NeonGantry", lane: 0, worldZ: -860 },
  { kind: "low", meshName: "Sh_EScooter", lane: 1, worldZ: -912 },

  // Act 3: Nanjing Road Finale (-960..-1550m, y = 0.0m flat)
  { kind: "full", meshName: "Sh_StreetFoodCart", lane: 0, worldZ: -1012 },
  { kind: "rail", lane: 2, worldZ: -1032, length: 20, height: 0.74 },
  { kind: "moving", meshName: "Sh_CityCarA", lane: 2, worldZ: -1095, moveSpeed: 5.0 },
  { kind: "high", meshName: "Sh_NeonGantry", lane: 1, worldZ: -1158 },
  // Bus Squeeze Corridor #3 (Nanjing Rd double-bus canyon): only right lane 2 open
  { kind: "full", meshName: "Sh_CityBus", lane: 0, worldZ: -1198, halfZ: 3.1 },
  { kind: "full", meshName: "Sh_CityBus", lane: 1, worldZ: -1198, halfZ: 3.1 },
  { kind: "full", meshName: "Sh_CityBus", lane: 0, worldZ: -1212, halfZ: 3.1 },
  { kind: "full", meshName: "Sh_CityBus", lane: 1, worldZ: -1212, halfZ: 3.1 },
  { kind: "moving", meshName: "Sh_CityCarB", lane: 0, worldZ: -1265, moveSpeed: 5.2 },
  { kind: "rail", lane: 0, worldZ: -1322, length: 22, height: 0.74 },
  { kind: "moving", meshName: "Sh_TrafficCar", lane: 2, worldZ: -1350, moveSpeed: -4.4, ry: 0, carColor: 0xd9382e },
  { kind: "kicker", meshName: "Sh_PlazaKicker", lane: 1, worldZ: -1385, stage2Trick: "signature-special", heightBoost: 1.32 }, // N! (5-point ★)
  { kind: "low", meshName: "Sh_EScooter", lane: 0, worldZ: -1468 },
  { kind: "low", meshName: "Sh_EScooter", lane: 2, worldZ: -1498 },
];

function buildPickups() {
  const out = [];
  // Act 1
  addRibbon(out, 1, -35, -80, 6.5);
  addRibbon(out, 1, -92, -118, 6.8);
  addRailRibbon(out, 2, -135, 20);
  addRibbon(out, 1, -168, -182, 6.8);
  addKickerArc(out, 0, -195, 1.06, 5);
  addRibbon(out, 1, -225, -268, 6.8); // guides through bus squeeze #1
  addRailRibbon(out, 0, -292, 20);
  addRibbon(out, 1, -315, -340, 6.5);
  addKickerArc(out, 1, -350, 1.08, 5);
  addRibbon(out, 1, -384, -412, 6.8);

  // Act 2 over the bridge
  addRibbon(out, 1, -432, -498, 7.2);
  addRibbon(out, 1, -520, -568, 7.0);
  addKickerArc(out, 1, -580, 1.25, 5);
  addRibbon(out, 0, -648, -718, 7.0); // guides through bridge bus squeeze #2
  addRibbon(out, 2, -728, -748, 6.8);
  addKickerArc(out, 2, -760, 1.26, 5);
  addRibbon(out, 1, -798, -898, 7.2);
  addRibbon(out, 1, -922, -952, 6.8);

  // Act 3 down neon Nanjing Road
  addRibbon(out, 1, -975, -1012, 6.8);
  addRailRibbon(out, 2, -1032, 20);
  addRibbon(out, 1, -1062, -1152, 7.0);
  addRibbon(out, 2, -1178, -1245, 7.0); // guides through double bus squeeze #3
  addRibbon(out, 1, -1260, -1302, 7.0);
  addRailRibbon(out, 0, -1322, 22);
  addRibbon(out, 1, -1344, -1374, 6.8);
  addKickerArc(out, 1, -1385, 1.32, 5);
  addRibbon(out, 1, -1422, -1525, 6.5);

  return out;
}

// Exact 5 letters spelling "TOKEN" (y is relative to local getGroundHeight(z)!)
const WORD_LETTERS = [
  { index: 0, char: "T", x: LANE_X[1], y: 1.05, z: -155 },   // Pudong sprint beneath Oriental Pearl
  { index: 1, char: "O", x: LANE_X[1], y: 4.20, z: -359 },   // pop-shuvit kicker (-350, boost 1.08)
  { index: 2, char: "K", x: LANE_X[1], y: 5.35, z: -591 },   // 360-flip mega-kicker (-580, boost 1.25)
  { index: 3, char: "E", x: LANE_X[2], y: 5.45, z: -771 },   // 180-360-spin mega-kicker (-760, boost 1.26)
  { index: 4, char: "N", x: LANE_X[1], y: 5.95, z: -1397 },  // signature-special ★ finale (-1385, boost 1.32)
];

function cloneTemplate(templateMap, name) {
  const proto = templateMap.get(name);
  if (!proto) return null;
  return proto.clone(true);
}

export const SHANGHAI_LEVEL = {
  id: "shanghai",
  name: "Shanghai, China",
  subtitle: "Pudong → Huangpu Bridge → Nanjing Rd",
  loadingTitle: "Crossing into Shanghai…",
  trackLength: SHANGHAI_LENGTH,
  landmarksUrl: "/game/landmarks_shanghai.glb",
  pickupMeshName: "Collectible_Shengjianbao",
  pickupLabel: "Dumplings",
  word: "TOKEN",
  wordLetters: WORD_LETTERS,
  pickups: buildPickups(),
  hasElevation: true,
  environment: {
    skyId: "shanghai",
    skyTop: 0x0e1026,
    skyHorizon: 0x351d54,
    fogColor: 0x22183f,
    fogNear: 48,
    fogFar: 126,
    sunColor: 0xb8c8ff,
    sunDir: [18, 28, -22],
    hemiSky: 0x6f7ec2,
    hemiGround: 0x221730,
    rimColor: 0xff66aa,
    rimDir: [-20, 14, 18],
  },
  getGroundHeight: getShanghaiGroundHeight,
  createRoadTexture: createShanghaiRoadTexture,

  getChunkSpecs(chunkIndex) {
    const startZ = -chunkIndex * CHUNK_LEN;
    const endZ = startZ - CHUNK_LEN;
    const out = [];
    for (let i = 0; i < AUTHORED_SPECS.length; i += 1) {
      const s = AUTHORED_SPECS[i];
      if (s.worldZ <= startZ && s.worldZ > endZ) {
        out.push({
          id: `sh-${i}`,
          kind: s.kind,
          meshName: s.meshName,
          lane: s.lane,
          x: LANE_X[s.lane],
          worldZ: s.worldZ,
          localZ: s.worldZ - startZ,
          length: s.length,
          height: s.height,
          halfZ: s.halfZ,
          launchVy: 12.2 * (s.heightBoost || 1.0),
          stage2Trick: s.stage2Trick ?? null,
          heightBoost: s.heightBoost ?? 1.0,
          moveSpeed: s.moveSpeed || 0,
          carColor: s.carColor,
          taxi: Boolean(s.taxi),
          ry: s.ry ?? 0,
          triggerLead: 7.5,
          triggered: false,
          hit: false,
        });
      }
    }
    return out;
  },

  buildObstacleMesh(spec, templateMap, fallbackFactory, sharedMats) {
    if (spec.meshName === "Sh_CityBus" && sharedMats?.traffic) {
      return sharedMats.traffic.buildCityBus({ livery: "shanghai" });
    }
    if (spec.meshName === "Sh_TrafficCar" && sharedMats?.traffic) {
      const car = sharedMats.traffic.buildCar({
        color: spec.carColor ?? 0x20d6c7,
        taxi: Boolean(spec.taxi),
      });
      if (spec.ry) car.rotation.y = spec.ry;
      return car;
    }
    const mesh = cloneTemplate(templateMap, spec.meshName);
    if (mesh) return mesh;
    return fallbackFactory.buildMesh(spec.kind, spec);
  },

  buildChunkScenery(index, chunkGroup, templateMap, worldUniforms, sharedMats, elev) {
    const zStart = -index * CHUNK_LEN;
    const isAct1 = zStart > -420;
    const isAct2 = zStart <= -420 && zStart > -960;

    if (isAct1) {
      // Elevated Pudong marble promenade flanks + glowing deck rails
      const flankL = new THREE.Mesh(sharedMats.flankGeo, sharedMats.pudongMat);
      flankL.position.set(-17.2, 0, 0);
      const flankR = new THREE.Mesh(sharedMats.flankGeo, sharedMats.pudongMat);
      flankR.position.set(17.2, 0, 0);
      chunkGroup.add(flankL, flankR);

      const rail = cloneTemplate(templateMap, "Sh_BridgeCables");
      if (rail) chunkGroup.add(rail);

      // Lively Pudong promenade 3D walkers & outer-lane delivery scooters
      if (sharedMats.peds) {
        const walkers = sharedMats.peds.spawnCrowd(chunkGroup, [
          { x: -5.1, z: -11, minZ: -14, maxZ: 14, speed: 1.0, dir: -1, variant: (index * 3) % 12 },
          { x: -5.8, z: -1, minZ: -14, maxZ: 14, speed: 1.15, dir: 1, variant: (index * 5 + 2) % 12 },
          { x: -5.3, z: 9, minZ: -14, maxZ: 14, speed: 0.9, dir: -1, variant: (index * 7 + 4) % 12 },
          { x: 5.1, z: -8, minZ: -14, maxZ: 14, speed: 1.05, dir: 1, variant: (index * 2 + 1) % 12 },
          { x: 5.8, z: 2, minZ: -14, maxZ: 14, speed: 0.95, dir: -1, variant: (index * 4 + 6) % 12 },
          { x: 5.3, z: 10, minZ: -14, maxZ: 14, speed: 1.1, dir: 1, variant: (index * 6 + 9) % 12 },
        ]);
        elev?.addWalkers?.(walkers);
      }
      if (sharedMats.traffic) {
        const scoot = sharedMats.traffic.buildScooter({
          deliveryColor: index % 2 === 0 ? 0xffc400 : 0x00a8ff,
          riderJacket: index % 2 === 0 ? 0xffb700 : 0x0090e6,
        });
        scoot.position.set(index % 2 === 0 ? 3.3 : -3.3, 0, -2);
        if (index % 2 === 1) scoot.rotation.y = Math.PI;
        chunkGroup.add(scoot);
        elev?.addAmbientMovers?.([
          {
            mesh: scoot,
            minZ: -14,
            maxZ: 14,
            speed: 5.8,
            dir: index % 2 === 0 ? -1 : 1,
            offset: (index * 9) % 28,
            sway: true,
          },
        ]);
      }
    } else if (isAct2) {
      // Open-air Huangpu River Bridge crossing! Sloped glowing cable deck edges + H-frame pylons
      const cables = cloneTemplate(templateMap, "Sh_BridgeCables");
      if (cables) {
        if (elev) {
          const pitch = Math.atan2(
            elev.getGroundHeight(elev.centerZ - 12) - elev.getGroundHeight(elev.centerZ + 12),
            24.0
          );
          cables.rotation.x = pitch;
        }
        chunkGroup.add(cables);
      }
      if (index % 3 === 0) {
        const pylon = cloneTemplate(templateMap, "Sh_BridgePylon");
        if (pylon) {
          pylon.position.set(0, 0, 0);
          chunkGroup.add(pylon);
        }
      }
    } else {
      // Act 3: Dense glowing Nanjing Road canyon!
      const flankL = new THREE.Mesh(sharedMats.flankGeo, sharedMats.nanjingMat);
      flankL.position.set(-17.2, 0, 0);
      const flankR = new THREE.Mesh(sharedMats.flankGeo, sharedMats.nanjingMat);
      flankR.position.set(17.2, 0, 0);
      chunkGroup.add(flankL, flankR);

      for (const side of [-1, 1]) {
        const b = cloneTemplate(
          templateMap,
          (index + (side > 0 ? 1 : 0)) % 2 === 0 ? "Sh_NanjingBldgA" : "Sh_NanjingBldgB"
        );
        if (b) {
          b.position.set(side * 8.4, 0, side > 0 ? 2 : -2);
          if (side > 0) b.rotation.y = Math.PI;
          b.scale.set(1.0, 0.9 + (index % 3) * 0.16, 1.0);
          chunkGroup.add(b);
        }
        // Multi-colored real Chinese vertical neon signs projecting into Nanjing Road canyon!
        const signs = cloneTemplate(
          templateMap,
          (index + (side > 0 ? 1 : 0)) % 2 === 0 ? "Sh_NeonSignClusterA" : "Sh_NeonSignClusterB"
        );
        if (signs) {
          signs.position.set(side * 4.8, 0, side > 0 ? 1 : -1);
          if (side > 0) signs.rotation.y = Math.PI;
          chunkGroup.add(signs);
        }
      }

      // Bustling Nanjing Road 3D walking crowd + constant cars & electric delivery scooters!
      if (sharedMats.peds) {
        const walkers = sharedMats.peds.spawnCrowd(chunkGroup, [
          { x: -4.95, z: -12, minZ: -14, maxZ: 14, speed: 1.0, dir: -1, variant: (index * 3) % 12 },
          { x: -5.5, z: -6, minZ: -14, maxZ: 14, speed: 1.15, dir: 1, variant: (index * 5 + 1) % 12 },
          { x: -6.1, z: 0, minZ: -14, maxZ: 14, speed: 0.92, dir: -1, variant: (index * 2 + 4) % 12 },
          { x: -5.2, z: 6, minZ: -14, maxZ: 14, speed: 1.08, dir: 1, variant: (index * 7 + 8) % 12 },
          { x: -5.9, z: 11, minZ: -14, maxZ: 14, speed: 0.85, dir: -1, variant: (index * 4 + 10) % 12 },
          { x: 4.95, z: -10, minZ: -14, maxZ: 14, speed: 1.05, dir: 1, variant: (index * 6 + 2) % 12 },
          { x: 5.5, z: -4, minZ: -14, maxZ: 14, speed: 0.94, dir: -1, variant: (index * 3 + 5) % 12 },
          { x: 6.1, z: 2, minZ: -14, maxZ: 14, speed: 1.12, dir: 1, variant: (index * 5 + 7) % 12 },
          { x: 5.2, z: 8, minZ: -14, maxZ: 14, speed: 0.96, dir: -1, variant: (index * 2 + 9) % 12 },
          { x: 5.8, z: 12, minZ: -14, maxZ: 14, speed: 1.02, dir: 1, variant: (index + 11) % 12 },
        ]);
        elev?.addWalkers?.(walkers);
      }
      if (sharedMats.traffic) {
        const ambient = [];
        const scootA = sharedMats.traffic.buildScooter({
          deliveryColor: index % 2 === 0 ? 0xffc400 : 0x00a8ff,
          riderJacket: index % 2 === 0 ? 0xffb700 : 0x0090e6,
        });
        scootA.position.set(3.3, 0, -5);
        chunkGroup.add(scootA);
        ambient.push({ mesh: scootA, minZ: -14, maxZ: 14, speed: 6.0, dir: -1, offset: (index * 7) % 28, sway: true });

        const scootB = sharedMats.traffic.buildScooter({
          deliveryColor: index % 2 === 0 ? 0x00a8ff : 0xffc400,
          riderJacket: index % 2 === 0 ? 0x0090e6 : 0xffb700,
        });
        scootB.position.set(-3.3, 0, 6);
        scootB.rotation.y = Math.PI;
        chunkGroup.add(scootB);
        ambient.push({ mesh: scootB, minZ: -14, maxZ: 14, speed: 5.6, dir: 1, offset: (index * 13) % 28, sway: true });
        elev?.addAmbientMovers?.(ambient);
      }
    }
  },

  buildFinishArch(templateMap) {
    return cloneTemplate(templateMap, "Sh_FinishArch");
  },

  buildDistantVista(scene, templateMap, worldUniforms) {
    const group = new THREE.Group();
    const matCache = [];
    const makeNoFog = (obj) => {
      obj.traverse((child) => {
        if (!child.isMesh) return;
        child.frustumCulled = false;
        const src = Array.isArray(child.material) ? child.material[0] : child.material;
        const m = createPS1Material(src, worldUniforms, {
          fog: false,
          color: 0xffffff,
          emissive: 0xffffff,
          emissiveMap: src?.emissiveMap || src?.map || null,
          emissiveIntensity: 0.65,
        });
        child.material = m;
        matCache.push(m);
      });
    };

    const trio = new THREE.Group();
    const pearl = cloneTemplate(templateMap, "Sh_OrientalPearl");
    const opener = cloneTemplate(templateMap, "Sh_BottleOpener");
    const twisty = cloneTemplate(templateMap, "Sh_TwistyTower");
    if (pearl) {
      makeNoFog(pearl);
      pearl.position.set(-22, 0, 0);
      trio.add(pearl);
    }
    if (opener) {
      makeNoFog(opener);
      opener.position.set(0, 0, -6);
      trio.add(opener);
    }
    if (twisty) {
      makeNoFog(twisty);
      twisty.position.set(22, 0, -4);
      trio.add(twisty);
    }
    const backSky = cloneTemplate(templateMap, "Sh_PudongBackSkyline");
    if (backSky) {
      makeNoFog(backSky);
      backSky.position.set(0, -1, -24);
      backSky.scale.setScalar(1.08);
      trio.add(backSky);
    }
    trio.scale.setScalar(1.05);
    trio.position.set(0, 2, -135);
    group.add(trio);

    // Huangpu River shimmering water plane under the bridge (-380..-1020m)
    const waterTex = createWaterTexture();
    const waterGeo = new THREE.PlaneGeometry(240, 660, 4, 8);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = createPS1Material(null, worldUniforms, {
      map: waterTex,
      side: THREE.FrontSide,
      emissive: 0x16244a,
      emissiveIntensity: 0.45,
    });
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.set(0, -3.5, -700);
    group.add(waterMesh);

    // 3 illuminated river barges gliding below the bridge
    const barges = [];
    const bargeSpecs = [
      { z: -560, dir: 1, speed: 6.5, offset: -40 },
      { z: -690, dir: -1, speed: 5.2, offset: 35 },
      { z: -810, dir: 1, speed: 7.0, offset: -10 },
    ];
    for (const bs of bargeSpecs) {
      const b = cloneTemplate(templateMap, "Sh_RiverBarge");
      if (!b) continue;
      makeNoFog(b);
      b.position.set(bs.offset, -3.4, bs.z);
      group.add(b);
      barges.push({ mesh: b, ...bs });
    }

    scene.add(group);

    return {
      mesh: group,
      update: (skaterZ, trackLength, elapsed = 0) => {
        const p = Math.min(1, Math.max(0, -skaterZ / Math.max(trackLength, 1)));
        // Trio starts front-and-center in view, gracefully receding toward the left/rear past the bridge
        trio.position.z = skaterZ - (122 + p * 22);
        trio.position.y = Math.max(-2, 4.0 * (1 - p * 1.15) - 1.5);
        trio.position.x = -p * 14;

        waterTex.offset.y = (elapsed * 0.08) % 1;
        for (const br of barges) {
          const span = 180;
          const raw = (br.offset + br.dir * elapsed * br.speed + span * 0.5) % span;
          br.mesh.position.x = (raw < 0 ? raw + span : raw) - span * 0.5;
        }
      },
      dispose: () => {
        scene.remove(group);
        waterGeo.dispose();
        waterTex.dispose();
        waterMat.dispose();
        for (const m of matCache) m.dispose();
      },
    };
  },

  createSharedMats(worldUniforms) {
    const flankGeo = new THREE.PlaneGeometry(24, CHUNK_LEN, 2, 6);
    flankGeo.rotateX(-Math.PI / 2);
    const pudongMat = createPS1Material(null, worldUniforms, { color: 0x222638, side: THREE.FrontSide });
    const nanjingMat = createPS1Material(null, worldUniforms, { color: 0x1a1c2e, side: THREE.FrontSide });
    const peds = createPedestrianFactory(worldUniforms);
    const traffic = createCityTrafficFactory(worldUniforms);
    return {
      flankGeo,
      pudongMat,
      nanjingMat,
      peds,
      traffic,
      dispose: () => {
        flankGeo.dispose();
        pudongMat.dispose();
        nanjingMat.dispose();
        peds.dispose();
        traffic.dispose();
      },
    };
  },

  buildHeroScene(templateMap, worldUniforms) {
    const group = new THREE.Group();
    group.name = "ShanghaiHeroScene";
    const localGeos = [];
    const localMats = [];
    const localTex = [];
    const peds = createPedestrianFactory(worldUniforms);
    const traffic = createCityTrafficFactory(worldUniforms);

    const roadTex = createShanghaiRoadTexture();
    roadTex.repeat.set(1, 11);
    const waterTex = createWaterTexture();
    waterTex.repeat.set(6, 4);
    localTex.push(roadTex, waterTex);

    const roadMat = createPS1Material(null, worldUniforms, { map: roadTex, side: THREE.FrontSide });
    const curbMat = createPS1Material(null, worldUniforms, { color: 0x2c324a, side: THREE.FrontSide });
    const sidewalkMat = createPS1Material(null, worldUniforms, { color: 0x24283b, side: THREE.FrontSide });
    const waterMat = createPS1Material(null, worldUniforms, {
      map: waterTex,
      side: THREE.FrontSide,
      emissive: 0x16244a,
      emissiveIntensity: 0.45,
    });
    localMats.push(roadMat, curbMat, sidewalkMat, waterMat);

    // Elevated Nanjing/Pudong street deck sitting at y = 0 so skater stands grounded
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

    // Wide neon sidewalks flanking the street so diverse pedestrians pack the scene!
    const flankGeo = new THREE.PlaneGeometry(14, 130, 2, 14);
    flankGeo.rotateX(-Math.PI / 2);
    const flankL = new THREE.Mesh(flankGeo, sidewalkMat);
    flankL.position.set(-12.2, 0.02, -47);
    const flankR = new THREE.Mesh(flankGeo, sidewalkMat);
    flankR.position.set(12.2, 0.02, -47);
    group.add(flankL, flankR);

    // Shimmering Huangpu water plane beyond the promenade
    const waterGeo = new THREE.PlaneGeometry(200, 100, 4, 4);
    waterGeo.rotateX(-Math.PI / 2);
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.position.set(0, -3.2, -62);
    group.add(water);
    localGeos.push(roadGeo, curbGeo, flankGeo, waterGeo);

    const makeNoFog = (obj) => {
      obj.traverse((child) => {
        if (!child.isMesh) return;
        const src = Array.isArray(child.material) ? child.material[0] : child.material;
        const isSign = src?.name?.toLowerCase().includes("sign");
        const m = createPS1Material(src, worldUniforms, {
          fog: false,
          color: 0xffffff,
          emissive: 0xffffff,
          emissiveMap: src?.emissiveMap || src?.map || null,
          emissiveIntensity: isSign ? 0.96 : 0.72,
        });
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

    // Open Nanjing Road street edges so sidewalk pedestrians stand in full view

    // Flanking neon Nanjing Road towers + multi-colored REAL Chinese vertical neon signs!
    add("Sh_NanjingBldgA", -11.4, -0.5, -13);
    add("Sh_NanjingBldgB", -11.6, -0.5, -28);
    add("Sh_NanjingBldgB", 11.4, -0.5, -16, Math.PI);
    add("Sh_NanjingBldgA", 11.6, -0.5, -31, Math.PI);
    add("Sh_NeonSignClusterA", -6.2, 0, -11, 0, 1.0, true);
    add("Sh_NeonSignClusterB", -6.4, 0, -24, 0, 1.0, true);
    add("Sh_NeonSignClusterB", 6.2, 0, -13, Math.PI, 1.0, true);
    add("Sh_NeonSignClusterA", 6.4, 0, -26, Math.PI, 1.0, true);

    // Plaza kicker centered behind Alexis so outer driving lanes remain unobstructed
    add("Sh_PlazaKicker", 0.0, 0, -16.5);

    // Gliding illuminated Huangpu River barge
    const barge = add("Sh_RiverBarge", -12, -3.1, -50, 0, 1, true);

    // Pudong Supertall Trio + dense glowing back-skyline behind them!
    add("Sh_OrientalPearl", -19, 1.0, -78, 0, 0.96, true);
    add("Sh_BottleOpener", 0, 1.0, -82, 0, 0.94, true);
    add("Sh_TwistyTower", 19, 1.0, -78, 0, 0.94, true);
    add("Sh_PudongBackSkyline", 0, -1.5, -102, 0, 1.12, true);

    // Dense Shanghai cars, taxis & electric delivery scooters in both right-hand lanes
    const movers = [];
    const carDefs = [
      { x: 2.25, ry: 0, speed: 7.0, dir: -1, offset: 14, color: 0x20d6c7, taxi: true },
      { x: 2.25, ry: 0, speed: 7.0, dir: -1, offset: 54, color: 0xe6e8f0, taxi: false },
      { x: 2.25, ry: 0, speed: 7.0, dir: -1, offset: 94, color: 0xd9382e, taxi: false },
      { x: -2.25, ry: Math.PI, speed: 6.6, dir: 1, offset: 24, color: 0x264888, taxi: false },
      { x: -2.25, ry: Math.PI, speed: 6.6, dir: 1, offset: 64, color: 0xf0f4f8, taxi: true },
      { x: -2.25, ry: Math.PI, speed: 6.6, dir: 1, offset: 102, color: 0x3b4458, taxi: false },
    ];
    for (const cd of carDefs) {
      const car = traffic.buildCar({ color: cd.color, taxi: cd.taxi });
      car.position.set(cd.x, 0, -108 + cd.offset);
      car.rotation.y = cd.ry;
      group.add(car);
      movers.push({ mesh: car, minZ: -108, maxZ: 14, speed: cd.speed, dir: cd.dir, offset: cd.offset });
    }

    const scootDefs = [
      { x: 3.3, ry: 0, speed: 5.4, dir: -1, offset: 8, dc: 0xffc400, j: 0xffb700 },
      { x: 3.3, ry: 0, speed: 5.4, dir: -1, offset: 38, dc: 0x00a8ff, j: 0x0090e6 },
      { x: 3.3, ry: 0, speed: 5.4, dir: -1, offset: 68, dc: 0xffc400, j: 0xffb700 },
      { x: 3.3, ry: 0, speed: 5.4, dir: -1, offset: 98, dc: 0x00a8ff, j: 0x0090e6 },
      { x: -3.3, ry: Math.PI, speed: 5.2, dir: 1, offset: 18, dc: 0x00a8ff, j: 0x0090e6 },
      { x: -3.3, ry: Math.PI, speed: 5.2, dir: 1, offset: 48, dc: 0xffc400, j: 0xffb700 },
      { x: -3.3, ry: Math.PI, speed: 5.2, dir: 1, offset: 78, dc: 0x00a8ff, j: 0x0090e6 },
      { x: -3.3, ry: Math.PI, speed: 5.2, dir: 1, offset: 108, dc: 0xffc400, j: 0xffb700 },
    ];
    for (const sd of scootDefs) {
      const sc = traffic.buildScooter({ deliveryColor: sd.dc, riderJacket: sd.j });
      sc.position.set(sd.x, 0, -108 + sd.offset);
      sc.rotation.y = sd.ry;
      group.add(sc);
      movers.push({ mesh: sc, minZ: -108, maxZ: 14, speed: sd.speed, dir: sd.dir, offset: sd.offset, bob: true });
    }

    // 34 articulated 3D walking pedestrians packing Nanjing Road sidewalks!
    const walkerSpecs = [];
    for (let i = 0; i < 17; i += 1) {
      walkerSpecs.push({
        x: i % 3 === 0 ? -5.05 : i % 3 === 1 ? -5.7 : -6.35,
        z: 8 - i * 5.8,
        minZ: -92,
        maxZ: 12,
        speed: 0.85 + (i % 5) * 0.08,
        dir: i % 2 === 0 ? -1 : 1,
        variant: i % 12,
      });
      walkerSpecs.push({
        x: i % 3 === 0 ? 5.05 : i % 3 === 1 ? 5.7 : 6.35,
        z: 10 - i * 5.8,
        minZ: -92,
        maxZ: 12,
        speed: 0.9 + ((i + 2) % 5) * 0.08,
        dir: i % 2 === 0 ? 1 : -1,
        variant: (i + 6) % 12,
      });
    }
    const walkers = peds.spawnCrowd(group, walkerSpecs);

    return {
      group,
      update: (elapsed = 0) => {
        waterTex.offset.y = (elapsed * 0.08) % 1;
        if (barge) {
          barge.position.x = Math.sin(elapsed * 0.22) * 28;
        }
        for (const m of movers) {
          const span = m.maxZ - m.minZ;
          const raw = (m.offset + m.dir * elapsed * m.speed) % span;
          const wrapped = raw < 0 ? raw + span : raw;
          m.mesh.position.z = m.minZ + wrapped;
          if (m.bob) {
            m.mesh.rotation.z = Math.sin(elapsed * 6.0 + m.offset) * 0.04;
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
