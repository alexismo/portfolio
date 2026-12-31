import * as THREE from "three/webgpu";
import { createPS1Material } from "../../ps1/ps1-webgpu.js";
import { LANE_X } from "../entities/skater.js";
import { createGrayboxObstacleFactory } from "../entities/obstacles.js";
import { MOVING_ACTIVATE_DIST } from "../constants.js";

export const CHUNK_LENGTH = 30;
export const GRAYBOX_TRACK_LENGTH = 1200; // 40 chunks
const CHUNKS_BEHIND = 2;
const CHUNKS_AHEAD = 7;
const POST_FINISH_CHUNKS = 5;
const sourceMaterials = new WeakMap();

const KICKER_PROGRESSION = [
  { stage2Trick: null, heightBoost: 1.0 },
  { stage2Trick: "pop-shuvit", heightBoost: 1.05 },
  { stage2Trick: "kickflip", heightBoost: 1.08 },
  { stage2Trick: "heelflip", heightBoost: 1.08 },
  { stage2Trick: "indy-grab", heightBoost: 1.08 },
  { stage2Trick: "180-360-spin", heightBoost: 1.28 },
  { stage2Trick: "360-flip", heightBoost: 1.25 },
  { stage2Trick: "signature-special", heightBoost: 1.35 },
];

function createDefaultRoadTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");

  ctx.fillStyle = "#2b2e36";
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 480; i += 1) {
    ctx.fillStyle = i % 3 === 0 ? "#353944" : "#22242b";
    ctx.fillRect((i * 37) % 128, (i * 59) % 128, 2, 2);
  }
  ctx.fillStyle = "#cfd4dc";
  ctx.fillRect(2, 0, 4, 128);
  ctx.fillRect(122, 0, 4, 128);
  ctx.fillStyle = "#e6e8ee";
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

function buildGrayboxChunkSpecs(chunkIndex, totalChunks) {
  const items = [];
  if (chunkIndex < 1 || chunkIndex >= totalChunks - 1) return items;

  const baseZ = -chunkIndex * CHUNK_LENGTH;
  const pattern = chunkIndex % 6;
  const kickerSeq = Math.floor(chunkIndex / 2);
  const kDef = KICKER_PROGRESSION[kickerSeq % KICKER_PROGRESSION.length];

  if (pattern === 1) {
    items.push({ kind: "low", lane: 1, localZ: -12 });
    items.push({ kind: "low", lane: 0, localZ: -24 });
  } else if (pattern === 2) {
    items.push({
      kind: "kicker",
      lane: 1,
      localZ: -16,
      launchVy: 12.2 * kDef.heightBoost,
      stage2Trick: kDef.stage2Trick,
      heightBoost: kDef.heightBoost,
    });
    items.push({ kind: "full", lane: 0, localZ: -16 });
  } else if (pattern === 3) {
    items.push({ kind: "high", lane: 1, localZ: -14 });
    items.push({ kind: "low", lane: 2, localZ: -25 });
  } else if (pattern === 4) {
    items.push({ kind: "full", lane: 2, localZ: -10 });
    items.push({
      kind: "kicker",
      lane: 0,
      localZ: -22,
      launchVy: 12.2 * kDef.heightBoost,
      stage2Trick: kDef.stage2Trick,
      heightBoost: kDef.heightBoost,
    });
  } else if (pattern === 5) {
    items.push({ kind: "high", lane: 0, localZ: -12 });
    items.push({ kind: "high", lane: 2, localZ: -12 });
    items.push({ kind: "low", lane: 1, localZ: -24 });
  } else {
    items.push({ kind: "full", lane: 1, localZ: -15 });
  }

  return items.map((spec, idx) => ({
    id: `${chunkIndex}-${idx}`,
    kind: spec.kind,
    lane: spec.lane,
    x: LANE_X[spec.lane],
    worldZ: baseZ + spec.localZ,
    localZ: spec.localZ,
    launchVy: spec.launchVy || 12.2,
    stage2Trick: spec.stage2Trick ?? null,
    heightBoost: spec.heightBoost ?? 1.0,
    triggerLead: 7.5,
    triggered: false,
    hit: false,
  }));
}

/**
 * Convert cached GLB landmark meshes to PS1 materials once per mount while
 * keeping original source materials intact inside the module WeakMap.
 */
export function prepareLevelTemplates(levelGltf, worldUniforms) {
  const templateMap = new Map();
  const levelMats = new Set();
  if (levelGltf?.scene) {
    levelGltf.scene.traverse((obj) => {
      if (obj.isGroup && obj.name && obj !== levelGltf.scene) {
        templateMap.set(obj.name, obj);
      }
      if (!obj.isMesh) return;
      const srcMat =
        sourceMaterials.get(obj) ||
        (Array.isArray(obj.material) ? obj.material[0] : obj.material);
      if (srcMat && !sourceMaterials.has(obj)) sourceMaterials.set(obj, srcMat);
      const isEmissive = srcMat?.name?.toLowerCase().includes("emissive");
      const ps1Options = {
        side: THREE.FrontSide,
      };
      if (isEmissive) {
        if (srcMat?.emissiveMap) {
          ps1Options.emissive = 0xffffff;
          ps1Options.emissiveMap = srcMat.emissiveMap;
          ps1Options.emissiveIntensity = 0.72;
        } else if (srcMat?.map && srcMat?.name?.toLowerCase().includes("sign")) {
          ps1Options.emissive = 0xffffff;
          ps1Options.emissiveMap = srcMat.map;
          ps1Options.emissiveIntensity = 0.92;
        } else {
          ps1Options.emissive = 0xfff5de;
          ps1Options.emissiveIntensity = 0.9;
        }
      }
      const ps1Mat = createPS1Material(srcMat, worldUniforms, ps1Options);
      obj.material = ps1Mat;
      levelMats.add(ps1Mat);
      templateMap.set(obj.name, obj);
    });
  }
  return {
    templateMap,
    disposeMaterials: () => {
      for (const m of levelMats) m.dispose();
      levelMats.clear();
    },
  };
}

/**
 * Modular 30m chunk streamer supporting both the graybox test track and
 * authored city level definitions (Montréal, Umeå, Shanghai) with GLB
 * landmark templates, elevation callbacks, and distant skyline vistas.
 */
export function createTrackStreamer({
  scene,
  worldUniforms,
  levelDef = null,
  levelGltf = null,
  runData = null,
  trackLength = GRAYBOX_TRACK_LENGTH,
  onMovingApproach,
}) {
  const activeLength = levelDef?.trackLength ?? trackLength;
  const totalChunks = Math.ceil(activeLength / CHUNK_LENGTH);
  const group = new THREE.Group();
  group.name = "TrackGroup";
  scene.add(group);

  const { templateMap, disposeMaterials: disposeLevelMats } = prepareLevelTemplates(
    levelGltf,
    worldUniforms
  );

  const obstacleFactory = createGrayboxObstacleFactory(worldUniforms);
  const roadTex = levelDef?.createRoadTexture
    ? levelDef.createRoadTexture()
    : createDefaultRoadTexture();
  const roadMat = createPS1Material(null, worldUniforms, {
    map: roadTex,
    side: THREE.FrontSide,
  });
  const curbMat = createPS1Material(null, worldUniforms, {
    color: 0x6f7480,
    side: THREE.FrontSide,
  });
  const bldgMats = [
    createPS1Material(null, worldUniforms, { color: 0x3b4252, side: THREE.FrontSide }),
    createPS1Material(null, worldUniforms, { color: 0x4b4a5e, side: THREE.FrontSide }),
    createPS1Material(null, worldUniforms, { color: 0x5c4c4f, side: THREE.FrontSide }),
  ];
  const archMat = createPS1Material(null, worldUniforms, {
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 0.35,
  });

  const sharedMats = levelDef?.createSharedMats
    ? levelDef.createSharedMats(worldUniforms)
    : null;

  const roadGeo = new THREE.PlaneGeometry(7.2, CHUNK_LENGTH, 2, 6);
  roadGeo.rotateX(-Math.PI / 2);

  const curbGeo = new THREE.BoxGeometry(1.6, 0.24, CHUNK_LENGTH, 1, 1, 6);
  const bldgGeos = [
    new THREE.BoxGeometry(5.5, 9.0, 12.0),
    new THREE.BoxGeometry(6.0, 14.0, 10.5),
    new THREE.BoxGeometry(5.0, 6.5, 11.0),
  ];

  // Finish arch
  let finishArch = levelDef?.buildFinishArch ? levelDef.buildFinishArch(templateMap) : null;
  const pillarGeo = new THREE.BoxGeometry(0.65, 6.2, 0.65);
  const bannerGeo = new THREE.BoxGeometry(9.0, 1.15, 0.5);
  if (!finishArch) {
    finishArch = new THREE.Group();
    const pL = new THREE.Mesh(pillarGeo, archMat);
    pL.position.set(-4.2, 3.1, 0);
    const pR = new THREE.Mesh(pillarGeo, archMat);
    pR.position.set(4.2, 3.1, 0);
    const banner = new THREE.Mesh(bannerGeo, archMat);
    banner.position.set(0, 5.7, 0);
    finishArch.add(pL, pR, banner);
  }
  const getGroundHeight = levelDef?.getGroundHeight || (() => 0);
  const hasElevation = Boolean(levelDef?.hasElevation);
  finishArch.position.set(0, getGroundHeight(-activeLength), -activeLength);
  group.add(finishArch);

  const distantVista = levelDef?.buildDistantVista
    ? levelDef.buildDistantVista(scene, templateMap, worldUniforms)
    : null;

  const activeChunks = new Map();

  const deformGeometryToSlope = (baseGeo, centerZ, centerY) => {
    const geo = baseGeo.clone();
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
      const vz = pos.getZ(i);
      const dy = getGroundHeight(centerZ + vz) - centerY;
      pos.setY(i, pos.getY(i) + dy);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    return geo;
  };

  const buildChunk = (index) => {
    const chunkGroup = new THREE.Group();
    const disposables = [];
    const startZ = -index * CHUNK_LENGTH;
    const endZ = startZ - CHUNK_LENGTH;
    const centerZ = startZ - CHUNK_LENGTH * 0.5;
    const centerY = getGroundHeight(centerZ);
    chunkGroup.position.set(0, centerY, centerZ);

    const isSloped =
      hasElevation &&
      (Math.abs(getGroundHeight(startZ) - centerY) > 0.01 ||
        Math.abs(getGroundHeight(endZ) - centerY) > 0.01 ||
        Math.abs(getGroundHeight(startZ - CHUNK_LENGTH * 0.25) - centerY) > 0.01);

    let chunkRoadGeo = roadGeo;
    let chunkCurbGeo = curbGeo;
    if (isSloped) {
      chunkRoadGeo = deformGeometryToSlope(roadGeo, centerZ, centerY);
      chunkCurbGeo = deformGeometryToSlope(curbGeo, centerZ, centerY);
      disposables.push(chunkRoadGeo, chunkCurbGeo);
    }

    const road = new THREE.Mesh(chunkRoadGeo, roadMat);
    chunkGroup.add(road);

    const curbL = new THREE.Mesh(chunkCurbGeo, curbMat);
    curbL.position.set(-4.4, 0.12, 0);
    const curbR = new THREE.Mesh(chunkCurbGeo, curbMat);
    curbR.position.set(4.4, 0.12, 0);
    chunkGroup.add(curbL, curbR);

    const specs =
      index >= totalChunks
        ? []
        : runData?.getChunkSpecs
          ? runData.getChunkSpecs(index, totalChunks)
          : levelDef?.getChunkSpecs
            ? levelDef.getChunkSpecs(index, totalChunks)
            : buildGrayboxChunkSpecs(index, totalChunks);
    const obstacles = [];
    const kickers = [];
    const rails = [];
    const walkers = [];
    const ambientMovers = [];

    if (levelDef?.buildChunkScenery && index >= 0 && index <= totalChunks + POST_FINISH_CHUNKS) {
      levelDef.buildChunkScenery(index, chunkGroup, templateMap, worldUniforms, sharedMats, {
        seed: runData?.seed ?? 0,
        startZ,
        endZ,
        centerZ,
        centerY,
        isSloped,
        getGroundHeight,
        disposables,
        addWalkers: (list) => {
          if (Array.isArray(list)) walkers.push(...list);
        },
        addAmbientMovers: (list) => {
          if (!Array.isArray(list)) return;
          for (const m of list) {
            m.worldZ = centerZ + (m.mesh?.position?.z ?? 0);
            m.chunkCenterZ = centerZ;
            m.chunkCenterY = centerY;
            ambientMovers.push(m);
          }
        },
      });
    } else if (index < totalChunks) {
      const posMod = (n, m) => ((n % m) + m) % m;
      for (const side of [-1, 1]) {
        const bIdx = posMod(index * 3 + (side > 0 ? 1 : 2), bldgGeos.length);
        const mIdx = posMod(index + (side > 0 ? 0 : 1), bldgMats.length);
        const bMat = bldgMats[mIdx];
        const bMesh = new THREE.Mesh(bldgGeos[bIdx], bMat);
        const h = bldgGeos[bIdx].parameters.height;
        bMesh.position.set(side * 8.2, h * 0.5, -5 + (posMod(index, 3) - 1) * 2.5);
        chunkGroup.add(bMesh);

        const nextBIdx = (bIdx + 1) % bldgGeos.length;
        const bMesh2 = new THREE.Mesh(bldgGeos[nextBIdx], bMat);
        const h2 = bldgGeos[nextBIdx].parameters.height;
        bMesh2.position.set(side * 8.4, h2 * 0.5, 9);
        chunkGroup.add(bMesh2);
      }
    }

    for (const spec of specs) {
      const mesh =
        spec.kind === "rail"
          ? obstacleFactory.buildRailMesh(spec.length || 20, spec.height || 0.74)
          : levelDef?.buildObstacleMesh
            ? levelDef.buildObstacleMesh(spec, templateMap, obstacleFactory, sharedMats)
            : obstacleFactory.buildMesh(spec.kind, spec);
      const localY = getGroundHeight(spec.worldZ) - centerY;
      mesh.position.set(spec.x, localY, spec.localZ + CHUNK_LENGTH * 0.5);
      if (hasElevation) {
        const pitch = Math.atan2(
          getGroundHeight(spec.worldZ - 1.5) - getGroundHeight(spec.worldZ + 1.5),
          3.0
        );
        mesh.rotation.x = pitch;
      }
      chunkGroup.add(mesh);
      spec.mesh = mesh;
      spec.chunkCenterZ = centerZ;
      spec.chunkCenterY = centerY;
      spec.initialWorldZ = spec.worldZ;
      spec.moveSpeed = spec.moveSpeed || 0;

      if (spec.kind === "kicker") {
        kickers.push(spec);
      } else if (spec.kind === "rail") {
        const railLen = spec.length || 20;
        spec.length = railLen;
        spec.height = spec.height || 0.74;
        spec.startZ = spec.worldZ + railLen * 0.5;
        spec.endZ = spec.worldZ - railLen * 0.5;
        rails.push(spec);
      } else {
        obstacles.push(spec);
      }
    }

    group.add(chunkGroup);
    return { index, group: chunkGroup, obstacles, kickers, rails, walkers, ambientMovers, disposables };
  };

  const disposeChunk = (chunk) => {
    group.remove(chunk.group);
    if (chunk.disposables) {
      for (const d of chunk.disposables) d.dispose?.();
      chunk.disposables.length = 0;
    }
  };

  const update = (skaterZ, simDt = 0, elapsed = 0) => {
    const currentIndex = Math.max(0, Math.floor(-skaterZ / CHUNK_LENGTH));
    const minIdx = Math.max(-1, currentIndex - CHUNKS_BEHIND);
    const maxIdx = Math.min(totalChunks + POST_FINISH_CHUNKS, currentIndex + CHUNKS_AHEAD);

    for (const [idx, chunk] of activeChunks.entries()) {
      if (idx < minIdx || idx > maxIdx) {
        disposeChunk(chunk);
        activeChunks.delete(idx);
      }
    }

    for (let i = minIdx; i <= maxIdx; i += 1) {
      if (!activeChunks.has(i)) {
        activeChunks.set(i, buildChunk(i));
      }
    }

    if (simDt > 0) {
      for (const chunk of activeChunks.values()) {
        for (const obs of chunk.obstacles) {
          if (obs.kind !== "moving" || !obs.moveSpeed || !obs.mesh) continue;
          const dist = Math.abs(obs.worldZ - skaterZ);
          if (
            dist < 58 &&
            !obs.bellPlayed &&
            obs.moveSpeed > 0 &&
            (obs.halfZ ?? 1.5) >= 1.6
          ) {
            obs.bellPlayed = true;
            onMovingApproach?.(obs);
          }
          if (dist < MOVING_ACTIVATE_DIST) {
            obs.worldZ += obs.moveSpeed * simDt;
            obs.mesh.position.z = obs.worldZ - obs.chunkCenterZ;
            obs.mesh.position.y = getGroundHeight(obs.worldZ) - obs.chunkCenterY;
            if (hasElevation) {
              obs.mesh.rotation.x = Math.atan2(
                getGroundHeight(obs.worldZ - 1.5) - getGroundHeight(obs.worldZ + 1.5),
                3.0
              );
            }
          }
        }
      }
    }

    for (const chunk of activeChunks.values()) {
      if (chunk.walkers.length > 0 && sharedMats?.peds) {
        sharedMats.peds.updateWalkers(chunk.walkers, elapsed);
      }
      for (const m of chunk.ambientMovers) {
        if (simDt > 0 && Math.abs(m.worldZ - skaterZ) < 95) {
          m.worldZ += m.dir * m.speed * simDt;
          m.mesh.position.z = m.worldZ - m.chunkCenterZ;
          if (hasElevation) {
            m.mesh.position.y = getGroundHeight(m.worldZ) - m.chunkCenterY;
            m.mesh.rotation.x = Math.atan2(
              getGroundHeight(m.worldZ - 1.5) - getGroundHeight(m.worldZ + 1.5),
              3.0
            );
          }
        }
        if (m.sway && m.mesh) {
          m.mesh.rotation.z = Math.sin(elapsed * 5.2 + (m.offset || 0)) * 0.045;
        }
      }
    }

    distantVista?.update?.(skaterZ, activeLength, elapsed);
  };

  const getActiveObstacles = () => {
    const out = [];
    for (const chunk of activeChunks.values()) {
      for (const o of chunk.obstacles) out.push(o);
    }
    return out;
  };

  const getActiveKickers = () => {
    const out = [];
    for (const chunk of activeChunks.values()) {
      for (const k of chunk.kickers) out.push(k);
    }
    return out;
  };

  const getActiveRails = () => {
    const out = [];
    for (const chunk of activeChunks.values()) {
      for (const r of chunk.rails) out.push(r);
    }
    return out;
  };

  const reset = () => {
    for (const chunk of activeChunks.values()) {
      disposeChunk(chunk);
    }
    activeChunks.clear();
    update(0, 0, 0);
  };

  const dispose = () => {
    for (const chunk of activeChunks.values()) {
      disposeChunk(chunk);
    }
    activeChunks.clear();
    distantVista?.dispose?.();
    sharedMats?.dispose?.();
    roadGeo.dispose();
    curbGeo.dispose();
    for (const g of bldgGeos) g.dispose();
    pillarGeo.dispose();
    bannerGeo.dispose();
    roadTex.dispose();
    roadMat.dispose();
    curbMat.dispose();
    for (const m of bldgMats) m.dispose();
    archMat.dispose();
    disposeLevelMats();
    obstacleFactory.dispose();
    scene.remove(group);
  };

  update(0);

  return {
    trackLength: activeLength,
    getGroundHeight,
    getColliderBounds: obstacleFactory.getColliderBounds,
    update,
    getActiveObstacles,
    getActiveKickers,
    getActiveRails,
    reset,
    dispose,
  };
}
