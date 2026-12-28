import * as THREE from "three";
import { createPS1Material } from "../../ps1/ps1-material.js";
import { LANE_X } from "../entities/skater.js";

export const UMEA_LENGTH = 1450;
const CHUNK_LEN = 30;

function createUmeaRoadTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");

  // Pale Nordic granite/cobblestone pedestrian boulevard
  ctx.fillStyle = "#6e737d";
  ctx.fillRect(0, 0, 128, 128);

  // Subtle paver grid
  ctx.fillStyle = "#7a7f89";
  for (let y = 0; y < 128; y += 16) {
    const offset = (y / 16) % 2 === 0 ? 0 : 8;
    for (let x = -8; x < 128; x += 16) {
      ctx.fillRect(x + offset + 1, y + 1, 14, 14);
    }
  }
  // Faint granite variation
  for (let i = 0; i < 360; i += 1) {
    const x = (i * 41) % 128;
    const y = (i * 53) % 128;
    ctx.fillStyle = i % 2 === 0 ? "#858b96" : "#5e636c";
    ctx.fillRect(x, y, 2, 2);
  }

  // Crisp Nordic stone edge strips & lane dividers
  ctx.fillStyle = "#e2e6ec";
  ctx.fillRect(3, 0, 4, 128);
  ctx.fillRect(121, 0, 4, 128);

  ctx.fillStyle = "#dce1ea";
  for (let y = 6; y < 128; y += 32) {
    ctx.fillRect(42, y, 2, 18);
    ctx.fillRect(84, y, 2, 18);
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

// Hand-authored Umeå obstacles & kickers across 3 acts (49 chunks x 30m)
const AUTHORED_SPECS = [
  // Act 1: East Kungsgatan (0..450m)
  { kind: "low", meshName: "Umea_GraniteBollard", lane: 0, worldZ: -64 },
  { kind: "low", meshName: "Umea_CafePlanter", lane: 2, worldZ: -112 },
  { kind: "low", meshName: "Umea_GraniteBollard", lane: 1, worldZ: -148 },
  { kind: "kicker", meshName: "Umea_TimberKicker", lane: 0, worldZ: -235, stage2Trick: "indy-grab", heightBoost: 1.05 },
  { kind: "full", meshName: "Umea_DeliveryVan", lane: 2, worldZ: -286 },
  { kind: "low", meshName: "Umea_CafePlanter", lane: 0, worldZ: -312 },
  { kind: "kicker", meshName: "Umea_TimberKicker", lane: 1, worldZ: -360, stage2Trick: "pop-shuvit", heightBoost: 1.05 }, // E!
  { kind: "high", meshName: "Umea_LightCableArch", lane: 2, worldZ: -416 },

  // Act 2: Central Kungsgatan / Galleria (450..1000m)
  { kind: "full", meshName: "Umea_DeliveryVan", lane: 0, worldZ: -486 },
  { kind: "low", meshName: "Umea_GraniteBollard", lane: 2, worldZ: -518 },
  { kind: "kicker", meshName: "Umea_TimberKicker", lane: 2, worldZ: -572, stage2Trick: "kickflip", heightBoost: 1.08 }, // S!
  { kind: "low", meshName: "Umea_CafePlanter", lane: 1, worldZ: -632 },
  { kind: "full", meshName: "Umea_DeliveryVan", lane: 0, worldZ: -668 },
  { kind: "kicker", meshName: "Umea_TimberKicker", lane: 1, worldZ: -720, stage2Trick: "180-360-spin", heightBoost: 1.24 }, // First 2-finger spin!
  { kind: "high", meshName: "Umea_LightCableArch", lane: 1, worldZ: -802 }, // I right after!
  { kind: "low", meshName: "Umea_GraniteBollard", lane: 0, worldZ: -855 },
  { kind: "kicker", meshName: "Umea_TimberKicker", lane: 0, worldZ: -915, stage2Trick: "180-360-spin", heightBoost: 1.26 },
  { kind: "full", meshName: "Umea_DeliveryVan", lane: 2, worldZ: -956 },

  // Act 3: Rådhusesplanaden Approach (1000..1450m)
  { kind: "low", meshName: "Umea_CafePlanter", lane: 1, worldZ: -1028 },
  { kind: "high", meshName: "Umea_LightCableArch", lane: 0, worldZ: -1068 },
  { kind: "high", meshName: "Umea_LightCableArch", lane: 2, worldZ: -1068 },
  { kind: "kicker", meshName: "Umea_TimberKicker", lane: 1, worldZ: -1132, stage2Trick: "180-360-spin", heightBoost: 1.26 }, // G framing Rådhuset!
  { kind: "full", meshName: "Umea_DeliveryVan", lane: 0, worldZ: -1205 },
  { kind: "low", meshName: "Umea_GraniteBollard", lane: 2, worldZ: -1228 },
  { kind: "kicker", meshName: "Umea_TimberKicker", lane: 2, worldZ: -1275, stage2Trick: "heelflip", heightBoost: 1.08 },
  { kind: "low", meshName: "Umea_CafePlanter", lane: 0, worldZ: -1382 },
];

function buildPickups() {
  const out = [];
  // Act 1 (~64 crowns)
  addRibbon(out, 1, -35, -75, 6.5);
  addRibbon(out, 2, -84, -104, 6.5);
  addRibbon(out, 1, -122, -138, 6.5);
  addRibbon(out, 1, -182, -220, 7.0);
  addKickerArc(out, 0, -235, 1.05, 5);
  addRibbon(out, 1, -264, -304, 6.8);
  addRibbon(out, 1, -318, -348, 6.5);
  addKickerArc(out, 1, -360, 1.05, 5);
  addRibbon(out, 0, -390, -445, 7.0);

  // Act 2 (~72 crowns)
  addRibbon(out, 2, -460, -504, 6.8);
  addRibbon(out, 2, -530, -560, 6.8);
  addKickerArc(out, 2, -572, 1.08, 5);
  addRibbon(out, 1, -604, -622, 6.5);
  addRibbon(out, 1, -646, -708, 7.0);
  addKickerArc(out, 1, -720, 1.24, 5);
  addRibbon(out, 1, -758, -792, 6.8);
  addRibbon(out, 1, -826, -892, 7.0);
  addKickerArc(out, 0, -915, 1.26, 5);
  addRibbon(out, 1, -950, -996, 6.8);

  // Act 3 (~56 crowns)
  addRibbon(out, 1, -1040, -1120, 7.0);
  addKickerArc(out, 1, -1132, 1.26, 5);
  addRibbon(out, 2, -1172, -1216, 6.8);
  addRibbon(out, 2, -1240, -1264, 6.5);
  addKickerArc(out, 2, -1275, 1.08, 5);
  addRibbon(out, 1, -1308, -1425, 6.8);

  return out;
}

// Exact 6 letters spelling "DESIGN" (kicker letters matched to real Ollie apex sy)
const WORD_LETTERS = [
  { index: 0, char: "D", x: LANE_X[1], y: 1.05, z: -170 },   // ground after bollard hop
  { index: 1, char: "E", x: LANE_X[1], y: 3.95, z: -368 },   // pop-shuvit kicker (-360, boost 1.05)
  { index: 2, char: "S", x: LANE_X[2], y: 4.20, z: -580 },   // kickflip kicker (-572, boost 1.08)
  { index: 3, char: "I", x: LANE_X[1], y: 1.05, z: -816 },   // right after LightCableArch duck (-802)
  { index: 4, char: "G", x: LANE_X[1], y: 5.45, z: -1143 },  // 180-360-spin kicker (-1132, boost 1.26)
  { index: 5, char: "N", x: LANE_X[1], y: 1.05, z: -1340 },  // final crown sprint into finish arch
];

function cloneTemplate(templateMap, name) {
  const proto = templateMap.get(name);
  if (!proto) return null;
  return proto.clone(true);
}

export const UMEA_LEVEL = {
  id: "umea",
  name: "Umeå, Sweden",
  subtitle: "Kungsgatan → Rådhusesplanaden",
  loadingTitle: "Rolling west down Kungsgatan…",
  trackLength: UMEA_LENGTH,
  landmarksUrl: "/game/landmarks_umea.glb",
  pickupMeshName: "Collectible_Crown",
  pickupLabel: "Crowns",
  word: "DESIGN",
  wordLetters: WORD_LETTERS,
  pickups: buildPickups(),
  hasElevation: false,
  environment: {
    skyTop: 0x2e476e,
    skyHorizon: 0xb7a7ad,
    fogColor: 0x899cb3,
    fogNear: 44,
    fogFar: 116,
    sunColor: 0xffe6bf,
    sunDir: [-12, 18, -32],
    hemiSky: 0xa9c2e8,
    hemiGround: 0x3e3a38,
    rimColor: 0x9ad6ff,
    rimDir: [20, 16, 14],
  },
  getGroundHeight: () => 0,
  createRoadTexture: createUmeaRoadTexture,

  getChunkSpecs(chunkIndex) {
    const startZ = -chunkIndex * CHUNK_LEN;
    const endZ = startZ - CHUNK_LEN;
    const out = [];
    for (let i = 0; i < AUTHORED_SPECS.length; i += 1) {
      const s = AUTHORED_SPECS[i];
      if (s.worldZ <= startZ && s.worldZ > endZ) {
        out.push({
          id: `umea-${i}`,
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
    const isAct2 = zStart <= -450 && zStart > -1000;

    // Non-overlapping flanking strips strictly outside curbs
    const flankMat = isAct1 || isAct2 ? sharedMats.plazaMat : sharedMats.parkMat;
    const flankL = new THREE.Mesh(sharedMats.flankGeo, flankMat);
    flankL.position.set(-17.2, 0, 0);
    const flankR = new THREE.Mesh(sharedMats.flankGeo, flankMat);
    flankR.position.set(17.2, 0, 0);
    chunkGroup.add(flankL, flankR);

    if (isAct1) {
      for (const side of [-1, 1]) {
        const facade = cloneTemplate(
          templateMap,
          (index + (side > 0 ? 1 : 0)) % 2 === 0 ? "Umea_NordicFacadeA" : "Umea_NordicFacadeB"
        );
        if (facade) {
          facade.position.set(side * 8.4, 0, side > 0 ? 3 : -3);
          if (side > 0) facade.rotation.y = Math.PI;
          chunkGroup.add(facade);
        }
        const birch = cloneTemplate(templateMap, "Umea_SilverBirch");
        if (birch) {
          birch.position.set(side * 5.8, 0, side > 0 ? -9 : 8);
          birch.scale.setScalar(0.92 + (index % 3) * 0.12);
          chunkGroup.add(birch);
        }
      }
      if (index % 3 === 1) {
        const rack = cloneTemplate(templateMap, "Umea_BikeRackRow");
        if (rack) {
          rack.position.set(-4.6, 0, -6);
          chunkGroup.add(rack);
        }
      }
    } else if (isAct2) {
      for (const side of [-1, 1]) {
        const b = cloneTemplate(
          templateMap,
          (index + (side > 0 ? 0 : 1)) % 3 === 0 ? "Umea_GalleriaFacade" : "Umea_NordicFacadeA"
        );
        if (b) {
          b.position.set(side * 8.8, 0, side > 0 ? 2 : -4);
          if (side > 0) b.rotation.y = Math.PI;
          chunkGroup.add(b);
        }
      }
      if (index % 2 === 0) {
        const birch = cloneTemplate(templateMap, "Umea_SilverBirch");
        if (birch) {
          birch.position.set(5.9, 0, -7);
          chunkGroup.add(birch);
        }
      }
    } else {
      // Act 3: Grand birch-lined Rådhusesplanaden esplanade!
      for (const side of [-1, 1]) {
        for (const bz of [-9, 4]) {
          const birch = cloneTemplate(templateMap, "Umea_SilverBirch");
          if (birch) {
            birch.position.set(side * 6.8, 0, bz);
            birch.scale.setScalar(1.0 + ((index + Math.abs(bz)) % 3) * 0.14);
            chunkGroup.add(birch);
          }
        }
      }
    }
  },

  buildFinishArch(templateMap) {
    return cloneTemplate(templateMap, "Umea_FinishArch");
  },

  buildDistantVista(scene, templateMap, worldUniforms) {
    const hall = cloneTemplate(templateMap, "Umea_TownHall");
    if (!hall) return null;
    hall.traverse((obj) => {
      if (!obj.isMesh) return;
      const src = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      obj.material = createPS1Material(src, worldUniforms, {
        fog: false,
        color: 0xffffff,
      });
    });
    hall.position.set(0, -1, -135);
    hall.scale.setScalar(1.3);
    scene.add(hall);
    return {
      mesh: hall,
      update: (skaterZ, trackLength) => {
        const p = Math.min(1, Math.max(0, -skaterZ / Math.max(trackLength, 1)));
        hall.position.z = skaterZ - (128 - p * 54);
        hall.position.y = -1.5 + p * 1.5;
      },
      dispose: () => {
        scene.remove(hall);
      },
    };
  },

  createSharedMats(worldUniforms) {
    const flankGeo = new THREE.PlaneGeometry(24, CHUNK_LEN, 2, 6);
    flankGeo.rotateX(-Math.PI / 2);
    const plazaMat = createPS1Material(null, worldUniforms, { color: 0x626670, side: THREE.FrontSide });
    const parkMat = createPS1Material(null, worldUniforms, { color: 0x4b633c, side: THREE.FrontSide });
    return {
      flankGeo,
      plazaMat,
      parkMat,
      dispose: () => {
        flankGeo.dispose();
        plazaMat.dispose();
        parkMat.dispose();
      },
    };
  },

  buildHeroScene(templateMap, worldUniforms) {
    const group = new THREE.Group();
    group.name = "UmeaHeroScene";
    const localGeos = [];
    const localMats = [];
    const localTex = [];

    const roadTex = createUmeaRoadTexture();
    roadTex.repeat.set(1, 5);
    localTex.push(roadTex);
    const roadMat = createPS1Material(null, worldUniforms, { map: roadTex, side: THREE.FrontSide });
    const curbMat = createPS1Material(null, worldUniforms, { color: 0x7b808c, side: THREE.FrontSide });
    const plazaMat = createPS1Material(null, worldUniforms, { color: 0x626670, side: THREE.FrontSide });
    localMats.push(roadMat, curbMat, plazaMat);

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
    const flankL = new THREE.Mesh(flankGeo, plazaMat);
    flankL.position.set(-17.2, 0, -18);
    const flankR = new THREE.Mesh(flankGeo, plazaMat);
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

    // Boulevard framing Kungsgatan -> Rådhusesplanaden
    add("Umea_NordicFacadeA", -9.2, 0, -11);
    add("Umea_GalleriaFacade", 9.4, 0, -13, Math.PI);
    add("Umea_SilverBirch", -5.8, 0, -6.5, 0.3, 1.02);
    add("Umea_SilverBirch", 6.1, 0, -8.0, 1.1, 1.08);
    add("Umea_SilverBirch", -6.5, 0, -21, 0.9, 1.18);
    add("Umea_SilverBirch", 6.6, 0, -23, 2.0, 1.2);
    add("Umea_LightCableArch", 0, 0, -8, 0, 1.12);
    add("Umea_CafePlanter", -2.3, 0, -5.6);
    add("Umea_BikeRackRow", 4.8, 0, -5.5);
    add("Umea_TimberKicker", 2.2, 0, -14.5);

    // Center hero landmark: red-brick Rådhuset Town Hall straight behind Alexis!
    const hall = add("Umea_TownHall", 0, -0.5, -64, 0, 0.85);
    if (hall) {
      hall.traverse((obj) => {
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
