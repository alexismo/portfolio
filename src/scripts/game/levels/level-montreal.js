import * as THREE from "three";
import { createPS1Material } from "../../ps1/ps1-material.js";
import { LANE_X } from "../entities/skater.js";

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

// Hand-authored Montréal kickers & obstacles across 3 acts (52 chunks x 30m = 1560m)
const AUTHORED_SPECS = [
  // Act 1: Mile End / Fairmount (0..450m)
  { kind: "low", meshName: "Mtl_OrangeCone", lane: 0, worldZ: -66 },
  { kind: "low", meshName: "Mtl_Sawhorse", lane: 2, worldZ: -118 },
  { kind: "low", meshName: "Mtl_OrangeCone", lane: 1, worldZ: -154 },
  { kind: "kicker", meshName: "Mtl_RoadworkKicker", lane: 1, worldZ: -195, stage2Trick: null, heightBoost: 1.0 }, // Ollie tutorial #1 (N!)
  { kind: "full", meshName: "Mtl_StmBus", lane: 0, worldZ: -195 },
  { kind: "low", meshName: "Mtl_Sawhorse", lane: 1, worldZ: -250 },
  { kind: "low", meshName: "Mtl_OrangeCone", lane: 0, worldZ: -285 },
  { kind: "kicker", meshName: "Mtl_RoadworkKicker", lane: 2, worldZ: -330, stage2Trick: null, heightBoost: 1.0 }, // Ollie tutorial #2
  { kind: "high", meshName: "Mtl_Scaffolding", lane: 0, worldZ: -368 },
  { kind: "low", meshName: "Mtl_OrangeCone", lane: 1, worldZ: -418 },

  // Act 2: Mont-Royal & Jeanne-Mance (450..1050m)
  { kind: "full", meshName: "Mtl_StmBus", lane: 2, worldZ: -485 },
  { kind: "low", meshName: "Mtl_Sawhorse", lane: 0, worldZ: -492 },
  { kind: "kicker", meshName: "Mtl_RoadworkKicker", lane: 1, worldZ: -540, stage2Trick: "pop-shuvit", heightBoost: 1.05 }, // R!
  { kind: "high", meshName: "Mtl_Scaffolding", lane: 1, worldZ: -612 },
  { kind: "low", meshName: "Mtl_OrangeCone", lane: 0, worldZ: -640 },
  { kind: "kicker", meshName: "Mtl_RoadworkKicker", lane: 2, worldZ: -690, stage2Trick: "kickflip", heightBoost: 1.08 }, // A!
  { kind: "full", meshName: "Mtl_StmBus", lane: 0, worldZ: -745 },
  { kind: "low", meshName: "Mtl_Sawhorse", lane: 2, worldZ: -788 },
  { kind: "kicker", meshName: "Mtl_RoadworkKicker", lane: 1, worldZ: -840, stage2Trick: "heelflip", heightBoost: 1.08 }, // C!
  { kind: "high", meshName: "Mtl_Scaffolding", lane: 0, worldZ: -910 },
  { kind: "high", meshName: "Mtl_Scaffolding", lane: 2, worldZ: -910 },
  { kind: "kicker", meshName: "Mtl_RoadworkKicker", lane: 1, worldZ: -975, stage2Trick: "indy-grab", heightBoost: 1.08 }, // T!

  // Act 3: Lower Parc & Downtown Approach (1050..1550m)
  { kind: "full", meshName: "Mtl_StmBus", lane: 1, worldZ: -1075 },
  { kind: "low", meshName: "Mtl_Sawhorse", lane: 0, worldZ: -1110 },
  { kind: "full", meshName: "Mtl_StmBus", lane: 0, worldZ: -1140 },
  { kind: "low", meshName: "Mtl_OrangeCone", lane: 1, worldZ: -1188 },
  { kind: "high", meshName: "Mtl_Scaffolding", lane: 2, worldZ: -1225 },
  { kind: "low", meshName: "Mtl_Sawhorse", lane: 1, worldZ: -1265 },
  { kind: "kicker", meshName: "Mtl_RoadworkKicker", lane: 1, worldZ: -1320, stage2Trick: "kickflip", heightBoost: 1.1 }, // O!
  { kind: "full", meshName: "Mtl_StmBus", lane: 2, worldZ: -1372 },
  { kind: "low", meshName: "Mtl_OrangeCone", lane: 0, worldZ: -1392 },
  { kind: "kicker", meshName: "Mtl_RoadworkKicker", lane: 0, worldZ: -1418, stage2Trick: "heelflip", heightBoost: 1.08 },
  { kind: "low", meshName: "Mtl_Sawhorse", lane: 2, worldZ: -1495 },
];

function buildPickups() {
  const out = [];
  // Act 1 (~65 bagels)
  addRibbon(out, 1, -35, -75, 6.5);
  addRibbon(out, 2, -85, -110, 6.5);
  addRibbon(out, 1, -125, -182, 7.0);
  addKickerArc(out, 1, -195, 1.0, 5);
  addRibbon(out, 2, -225, -275, 6.5);
  addRibbon(out, 1, -295, -318, 6.5);
  addKickerArc(out, 2, -330, 1.0, 5);
  addRibbon(out, 0, -350, -405, 7.0);
  addRibbon(out, 2, -415, -455, 6.5);

  // Act 2 (~85 bagels)
  addRibbon(out, 1, -468, -525, 7.0);
  addKickerArc(out, 1, -540, 1.05, 5);
  addRibbon(out, 0, -565, -600, 6.5);
  addRibbon(out, 2, -622, -678, 7.0);
  addKickerArc(out, 2, -690, 1.08, 5);
  addRibbon(out, 1, -720, -780, 6.8);
  addRibbon(out, 1, -792, -826, 6.8);
  addKickerArc(out, 1, -840, 1.08, 5);
  addRibbon(out, 1, -870, -960, 7.2);
  addKickerArc(out, 1, -975, 1.08, 5);
  addRibbon(out, 1, -1005, -1042, 7.0);

  // Act 3 (~60 bagels)
  addRibbon(out, 2, -1055, -1125, 7.0);
  addRibbon(out, 2, -1148, -1208, 7.0);
  addRibbon(out, 1, -1218, -1255, 7.2);
  addRibbon(out, 1, -1278, -1308, 6.8);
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

  buildObstacleMesh(spec, templateMap, fallbackFactory) {
    const mesh = cloneTemplate(templateMap, spec.meshName);
    if (mesh) return mesh;
    return fallbackFactory.buildMesh(spec.kind);
  },

  buildChunkScenery(index, chunkGroup, templateMap, worldUniforms, sharedMats) {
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
      // Mount Royal slope & trees on right (west/SW, x = -22..+X); keep park trees light
      const ridge = cloneTemplate(templateMap, "Mtl_MountRoyalRidge");
      if (ridge) {
        ridge.position.set(-22, 0, 0);
        chunkGroup.add(ridge);
      }
      for (const tz of [-9, 8]) {
        const treeL = cloneTemplate(templateMap, "Mtl_ParkTree");
        if (treeL) {
          treeL.position.set(-6.4, 0, tz);
          treeL.scale.setScalar(0.95 + (index % 3) * 0.14);
          chunkGroup.add(treeL);
        }
      }
      const treeR = cloneTemplate(templateMap, "Mtl_ParkTree");
      if (treeR) {
        treeR.position.set(6.5, 0, -3);
        treeR.scale.setScalar(1.0 + (index % 2) * 0.18);
        chunkGroup.add(treeR);
      }
      if (index === 25) {
        const cross = cloneTemplate(templateMap, "Mtl_MountRoyalCross");
        if (cross) {
          cross.position.set(-28, 12, 0);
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
  },

  buildFinishArch(templateMap) {
    return cloneTemplate(templateMap, "Mtl_FinishArch");
  },

  buildDistantVista(scene, templateMap, worldUniforms) {
    const skyline = cloneTemplate(templateMap, "Mtl_DowntownSkyline");
    if (!skyline) return null;
    skyline.traverse((obj) => {
      if (!obj.isMesh) return;
      const src = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      obj.material = createPS1Material(src, worldUniforms, {
        fog: false,
        color: 0xffffff,
      });
    });
    skyline.position.set(0, -1, -135);
    skyline.scale.setScalar(1.35);
    scene.add(skyline);
    return {
      mesh: skyline,
      update: (skaterZ, trackLength) => {
        const p = Math.min(1, Math.max(0, -skaterZ / Math.max(trackLength, 1)));
        // Grows closer as player descends Parc Ave toward downtown!
        skyline.position.z = skaterZ - (125 - p * 48);
        skyline.position.y = -2 + p * 2.5;
      },
      dispose: () => {
        scene.remove(skyline);
      },
    };
  },

  createSharedMats(worldUniforms) {
    const flankGeo = new THREE.PlaneGeometry(24, CHUNK_LEN, 2, 6);
    flankGeo.rotateX(-Math.PI / 2);
    const parkMat = createPS1Material(null, worldUniforms, { color: 0x3b5932, side: THREE.FrontSide });
    const sidewalkMat = createPS1Material(null, worldUniforms, { color: 0x565450, side: THREE.FrontSide });
    return {
      flankGeo,
      parkMat,
      sidewalkMat,
      dispose: () => {
        flankGeo.dispose();
        parkMat.dispose();
        sidewalkMat.dispose();
      },
    };
  },

  buildHeroScene(templateMap, worldUniforms) {
    const group = new THREE.Group();
    group.name = "MontrealHeroScene";
    const localGeos = [];
    const localMats = [];
    const localTex = [];

    const roadTex = createMontrealRoadTexture();
    roadTex.repeat.set(1, 5);
    localTex.push(roadTex);
    const roadMat = createPS1Material(null, worldUniforms, { map: roadTex, side: THREE.FrontSide });
    const curbMat = createPS1Material(null, worldUniforms, { color: 0x6f7480, side: THREE.FrontSide });
    const sidewalkMat = createPS1Material(null, worldUniforms, { color: 0x565450, side: THREE.FrontSide });
    localMats.push(roadMat, curbMat, sidewalkMat);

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

    const flankGeo = new THREE.PlaneGeometry(24, 48, 2, 6);
    flankGeo.rotateX(-Math.PI / 2);
    const flankL = new THREE.Mesh(flankGeo, sidewalkMat);
    flankL.position.set(-17.2, 0, -18);
    const flankR = new THREE.Mesh(flankGeo, sidewalkMat);
    flankR.position.set(17.2, 0, -18);
    group.add(flankL, flankR);
    localGeos.push(roadGeo, curbGeo, flankGeo);

    const add = (name, x, y, z, ry = 0, s = 1) => {
      const m = cloneTemplate(templateMap, name);
      if (!m) return null;
      m.position.set(x, y, z);
      m.rotation.y = ry;
      if (s !== 1) m.scale.setScalar(s);
      group.add(m);
      return m;
    };

    // Left (Mile End brick triplexes, spiral stairs, bagel shop, orange cone)
    add("Mtl_TriplexA", -7.8, 0, -10);
    add("Mtl_SpiralStairs", -4.9, 0, -10);
    add("Mtl_BagelShop", -7.8, 0, -21);
    add("Mtl_OrangeCone", -2.3, 0, -5.8);
    add("Mtl_RoadworkKicker", -2.0, 0, -13);

    // Right (STM bus, park trees, BIXI rack)
    add("Mtl_StmBus", 3.1, 0, -11, -0.18);
    add("Mtl_ParkTree", 6.8, 0, -16, 0.4, 1.15);
    add("Mtl_ParkTree", 7.4, 0, -27, 1.2, 1.25);
    add("Mtl_BixiRack", 5.2, 0, -6);

    // Mount Royal ridge + glowing cross + fog-free downtown skyline
    add("Mtl_MountRoyalRidge", -20, 0, -34, 0.08);
    add("Mtl_MountRoyalCross", -20, 10, -42, 0.12);

    const skyline = add("Mtl_DowntownSkyline", 10, -1, -72, 0, 0.95);
    if (skyline) {
      skyline.traverse((obj) => {
        if (!obj.isMesh) return;
        const src = Array.isArray(obj.material) ? obj.material[0] : obj.material;
        const m = createPS1Material(src, worldUniforms, { fog: false, color: 0xffffff });
        obj.material = m;
        localMats.push(m);
      });
    }

    return {
      group,
      update: () => {},
      dispose: () => {
        for (const g of localGeos) g.dispose();
        for (const t of localTex) t.dispose();
        for (const m of localMats) m.dispose();
      },
    };
  },
};
