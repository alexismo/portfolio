import * as THREE from "three";
import { createPS1Material } from "../../ps1/ps1-material.js";
import { LANE_X } from "../entities/skater.js";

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

// Hand-authored Shanghai kickers, obstacles, & moving Nanjing Road trams
const AUTHORED_SPECS = [
  // Act 1: Pudong / Lujiazui Elevated Promenade (0..-420m, y = +4.0m)
  { kind: "low", meshName: "Sh_EScooter", lane: 0, worldZ: -68 },
  { kind: "low", meshName: "Sh_EScooter", lane: 2, worldZ: -116 },
  { kind: "kicker", meshName: "Sh_PlazaKicker", lane: 0, worldZ: -195, stage2Trick: "kickflip", heightBoost: 1.06 },
  { kind: "full", meshName: "Sh_StreetFoodCart", lane: 2, worldZ: -242 },
  { kind: "low", meshName: "Sh_EScooter", lane: 1, worldZ: -292 },
  { kind: "kicker", meshName: "Sh_PlazaKicker", lane: 1, worldZ: -350, stage2Trick: "pop-shuvit", heightBoost: 1.08 }, // O!

  // Act 2: Huangpu River Bridge Crossing (-420..-960m, rising to y = +14.0m then dropping to 0m)
  { kind: "low", meshName: "Sh_EScooter", lane: 0, worldZ: -468 },
  { kind: "high", meshName: "Sh_NeonGantry", lane: 2, worldZ: -512 },
  { kind: "kicker", meshName: "Sh_PlazaKicker", lane: 1, worldZ: -580, stage2Trick: "360-flip", heightBoost: 1.25 }, // K! (2-finger Tre Flip)
  { kind: "low", meshName: "Sh_EScooter", lane: 0, worldZ: -658 },
  { kind: "low", meshName: "Sh_EScooter", lane: 2, worldZ: -704 },
  { kind: "kicker", meshName: "Sh_PlazaKicker", lane: 2, worldZ: -760, stage2Trick: "180-360-spin", heightBoost: 1.26 }, // E! (2-finger 360 Spin)
  { kind: "high", meshName: "Sh_NeonGantry", lane: 0, worldZ: -860 },
  { kind: "low", meshName: "Sh_EScooter", lane: 1, worldZ: -912 },

  // Act 3: Nanjing Road Finale (-960..-1550m, y = 0.0m)
  { kind: "full", meshName: "Sh_StreetFoodCart", lane: 0, worldZ: -1012 },
  { kind: "moving", meshName: "Sh_SightseeingTram", lane: 2, worldZ: -1095, moveSpeed: 4.2 }, // Approaching mini-tram #1
  { kind: "high", meshName: "Sh_NeonGantry", lane: 1, worldZ: -1165 },
  { kind: "low", meshName: "Sh_EScooter", lane: 2, worldZ: -1202 },
  { kind: "moving", meshName: "Sh_SightseeingTram", lane: 0, worldZ: -1265, moveSpeed: 4.2 }, // Approaching mini-tram #2
  { kind: "low", meshName: "Sh_EScooter", lane: 1, worldZ: -1332 },
  { kind: "kicker", meshName: "Sh_PlazaKicker", lane: 1, worldZ: -1385, stage2Trick: "signature-special", heightBoost: 1.32 }, // N! (5-point ★)
  { kind: "low", meshName: "Sh_EScooter", lane: 0, worldZ: -1468 },
  { kind: "low", meshName: "Sh_EScooter", lane: 2, worldZ: -1498 },
];

function buildPickups() {
  const out = [];
  // Act 1 (~66 dumplings)
  addRibbon(out, 1, -35, -80, 6.5);
  addRibbon(out, 1, -92, -142, 6.8);
  addRibbon(out, 1, -168, -182, 6.8);
  addKickerArc(out, 0, -195, 1.06, 5);
  addRibbon(out, 1, -225, -278, 6.8);
  addRibbon(out, 1, -308, -340, 6.5);
  addKickerArc(out, 1, -350, 1.08, 5);
  addRibbon(out, 1, -384, -412, 6.8);

  // Act 2 (~76 dumplings over the bridge)
  addRibbon(out, 1, -432, -498, 7.2);
  addRibbon(out, 1, -520, -568, 7.0);
  addKickerArc(out, 1, -580, 1.25, 5);
  addRibbon(out, 1, -618, -692, 7.2);
  addRibbon(out, 2, -714, -748, 6.8);
  addKickerArc(out, 2, -760, 1.26, 5);
  addRibbon(out, 1, -798, -898, 7.2);
  addRibbon(out, 1, -922, -952, 6.8);

  // Act 3 (~72 dumplings down neon Nanjing Road)
  addRibbon(out, 1, -975, -1042, 6.8);
  addRibbon(out, 1, -1062, -1152, 7.0);
  addRibbon(out, 1, -1180, -1248, 7.0);
  addRibbon(out, 2, -1260, -1318, 7.0);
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
          launchVy: 12.2 * (s.heightBoost || 1.0),
          stage2Trick: s.stage2Trick ?? null,
          heightBoost: s.heightBoost ?? 1.0,
          moveSpeed: s.moveSpeed || 0,
          triggerLead: 7.5,
          triggered: false,
          hit: false,
        });
      }
    }
    return out;
  },

  buildObstacleMesh(spec, templateMap, fallbackFactory) {
    const mesh = cloneTemplate(templateMap, spec.meshName);
    if (mesh) return mesh;
    return fallbackFactory.buildMesh(spec.kind);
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
    return {
      flankGeo,
      pudongMat,
      nanjingMat,
      dispose: () => {
        flankGeo.dispose();
        pudongMat.dispose();
        nanjingMat.dispose();
      },
    };
  },

  buildHeroScene(templateMap, worldUniforms) {
    const group = new THREE.Group();
    group.name = "ShanghaiHeroScene";
    const localGeos = [];
    const localMats = [];
    const localTex = [];

    const roadTex = createShanghaiRoadTexture();
    roadTex.repeat.set(1, 5);
    const waterTex = createWaterTexture();
    waterTex.repeat.set(6, 4);
    localTex.push(roadTex, waterTex);

    const roadMat = createPS1Material(null, worldUniforms, { map: roadTex, side: THREE.FrontSide });
    const curbMat = createPS1Material(null, worldUniforms, { color: 0x2c324a, side: THREE.FrontSide });
    const waterMat = createPS1Material(null, worldUniforms, {
      map: waterTex,
      side: THREE.FrontSide,
      emissive: 0x16244a,
      emissiveIntensity: 0.45,
    });
    localMats.push(roadMat, curbMat, waterMat);

    // Elevated Pudong promenade deck sitting at y = 0 so skater stands grounded
    const roadGeo = new THREE.PlaneGeometry(7.2, 48, 2, 6);
    roadGeo.rotateX(-Math.PI / 2);
    const road = new THREE.Mesh(roadGeo, roadMat);
    road.position.set(0, 0, -18);
    group.add(road);

    const curbGeo = new THREE.BoxGeometry(1.6, 0.24, 48, 1, 1, 6);
    const curbL = new THREE.Mesh(curbGeo, curbMat);
    curbL.position.set(-4.4, 0.12, -18);
    const curbR = new THREE.Mesh(curbGeo, curbMat);
    curbR.position.set(4.4, 0.12, -18);
    group.add(curbL, curbR);

    // Shimmering Huangpu water plane beyond the promenade
    const waterGeo = new THREE.PlaneGeometry(180, 90, 4, 4);
    waterGeo.rotateX(-Math.PI / 2);
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.position.set(0, -3.2, -55);
    group.add(water);
    localGeos.push(roadGeo, curbGeo, waterGeo);

    const makeNoFog = (obj) => {
      obj.traverse((child) => {
        if (!child.isMesh) return;
        const src = Array.isArray(child.material) ? child.material[0] : child.material;
        const m = createPS1Material(src, worldUniforms, {
          fog: false,
          color: 0xffffff,
          emissive: 0xffffff,
          emissiveMap: src?.emissiveMap || src?.map || null,
          emissiveIntensity: 0.65,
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

    // Bridge rails & pylon framing
    add("Sh_BridgeCables", 0, 0, -10);
    add("Sh_BridgePylon", 0, 0, -18);

    // Flanking neon Nanjing Road towers
    add("Sh_NanjingBldgA", -11.0, -0.5, -14);
    add("Sh_NanjingBldgB", 11.0, -0.5, -20, Math.PI);

    // Iconic foreground props
    add("Sh_SightseeingTram", 2.6, 0, -9, -0.06);
    add("Sh_PlazaKicker", -2.35, 0, -6);

    // Gliding illuminated Huangpu River barge
    const barge = add("Sh_RiverBarge", -12, -3.1, -46, 0, 1, true);

    // Pudong Supertall Trio glowing vividly behind Alexis!
    add("Sh_OrientalPearl", -19, 1.5, -78, 0, 1.0, true);
    add("Sh_BottleOpener", 0, 1.5, -82, 0, 1.0, true);
    add("Sh_TwistyTower", 19, 1.5, -78, 0, 1.0, true);

    return {
      group,
      update: (elapsed = 0) => {
        waterTex.offset.y = (elapsed * 0.08) % 1;
        if (barge) {
          barge.position.x = Math.sin(elapsed * 0.22) * 28;
        }
      },
      dispose: () => {
        for (const g of localGeos) g.dispose();
        for (const t of localTex) t.dispose();
        for (const m of localMats) m.dispose();
      },
    };
  },
};
