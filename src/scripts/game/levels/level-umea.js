import * as THREE from "three/webgpu";
import { createPS1Material } from "../../ps1/ps1-webgpu.js";
import { LANE_X } from "../entities/skater.js";
import { createPedestrianFactory } from "./pedestrians.js";
import { createCityTrafficFactory } from "./city-traffic.js";
import { generateProceduralRun } from "./level-generator.js";
import { UMEA_LENGTH, UMEA_PROCEDURAL_CONFIG } from "./city-procedural-configs.js";

export { UMEA_LENGTH };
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

const DEFAULT_UMEA_RUN = generateProceduralRun(UMEA_PROCEDURAL_CONFIG, { seed: 901001 });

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
  proceduralConfig: UMEA_PROCEDURAL_CONFIG,
  createRun: (seed) => generateProceduralRun(UMEA_PROCEDURAL_CONFIG, { seed }),
  wordLetters: DEFAULT_UMEA_RUN.wordLetters,
  pickups: DEFAULT_UMEA_RUN.pickups,
  hasElevation: false,
  environment: {
    skyId: "umea",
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
    return DEFAULT_UMEA_RUN.getChunkSpecs(chunkIndex);
  },

  buildObstacleMesh(spec, templateMap, fallbackFactory, sharedMats) {
    if (spec.meshName === "Umea_TrafficCar" && sharedMats?.traffic) {
      const car = sharedMats.traffic.buildCar({
        color: spec.carColor ?? 0xdbe3ec,
        taxi: Boolean(spec.taxi),
      });
      if (spec.ry) car.rotation.y = spec.ry;
      return car;
    }
    if (spec.meshName === "Umea_MovingCyclist" && sharedMats?.traffic) {
      const cyclist = sharedMats.traffic.buildCyclist({
        frameColor: spec.carColor ?? 0x2a6fb0,
        jacketColor: 0x3b7a57,
      });
      if (spec.ry) cyclist.rotation.y = spec.ry;
      return cyclist;
    }
    if (spec.meshName === "Umea_CityBus" && sharedMats?.traffic) {
      const bus = sharedMats.traffic.buildCityBus({ livery: "umea" });
      if (spec.ry && spec.kind === "moving") bus.rotation.y = spec.ry;
      return bus;
    }
    const mesh = cloneTemplate(templateMap, spec.meshName);
    if (mesh) {
      if (spec.ry && spec.kind === "moving") mesh.rotation.y = spec.ry;
      return mesh;
    }
    return fallbackFactory.buildMesh(spec.kind, spec);
  },

  buildChunkScenery(index, chunkGroup, templateMap, worldUniforms, sharedMats, ctx) {
    const zStart = -index * CHUNK_LEN;
    const isAct1 = zStart > -450;
    const isAct2 = zStart <= -450 && zStart > -1000;
    const vSeed = (index + (ctx?.seed || 0)) >>> 0;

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
          (vSeed + (side > 0 ? 1 : 0)) % 2 === 0 ? "Umea_NordicFacadeA" : "Umea_NordicFacadeB"
        );
        if (facade) {
          facade.position.set(side * 8.4, 0, side > 0 ? 3 : -3);
          if (side > 0) facade.rotation.y = Math.PI;
          chunkGroup.add(facade);
        }
        const birch = cloneTemplate(templateMap, "Umea_SilverBirch");
        if (birch) {
          birch.position.set(side * 5.8, 0, side > 0 ? -9 : 8);
          birch.scale.setScalar(0.92 + (vSeed % 3) * 0.12);
          chunkGroup.add(birch);
        }
      }
      if (vSeed % 3 === 1) {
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
          (vSeed + (side > 0 ? 0 : 1)) % 3 === 0 ? "Umea_GalleriaFacade" : "Umea_NordicFacadeA"
        );
        if (b) {
          b.position.set(side * 8.8, 0, side > 0 ? 2 : -4);
          if (side > 0) b.rotation.y = Math.PI;
          chunkGroup.add(b);
        }
      }
      if (vSeed % 2 === 0) {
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
            birch.scale.setScalar(1.0 + ((vSeed + Math.abs(bz)) % 3) * 0.14);
            chunkGroup.add(birch);
          }
        }
      }
    }

    if (sharedMats.peds) {
      const walkers = sharedMats.peds.spawnCrowd(chunkGroup, [
        { x: -5.3, z: -8, minZ: -14, maxZ: 14, speed: 0.95, dir: -1, variant: (vSeed * 2 + 1) % 12 },
        { x: -5.9, z: 5, minZ: -14, maxZ: 14, speed: 1.05, dir: 1, variant: (vSeed * 4 + 3) % 12 },
        { x: 5.3, z: -4, minZ: -14, maxZ: 14, speed: 0.9, dir: 1, variant: (vSeed * 3 + 4) % 12 },
        { x: 5.9, z: 8, minZ: -14, maxZ: 14, speed: 1.02, dir: -1, variant: (vSeed * 5 + 7) % 12 },
      ]);
      ctx?.addWalkers?.(walkers);
    }
  },

  buildFinishArch(templateMap) {
    return cloneTemplate(templateMap, "Umea_FinishArch");
  },

  buildDistantVista(scene, templateMap, worldUniforms) {
    const group = new THREE.Group();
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

    const hall = cloneTemplate(templateMap, "Umea_TownHall");
    if (hall) {
      makeNoFog(hall);
      hall.scale.setScalar(1.3);
      group.add(hall);
    }
    // Iconic "Grön eld" emerald glass flame sculpture right in front of Rådhuset!
    const gronEld = cloneTemplate(templateMap, "Umea_GronEld");
    if (gronEld) {
      makeNoFog(gronEld);
      gronEld.position.set(0, 0, 14);
      gronEld.scale.setScalar(1.35);
      group.add(gronEld);
    }
    // Passing Swedish SJ train gliding across behind the Town Hall square
    const train = cloneTemplate(templateMap, "Umea_SJTrain");
    if (train) {
      makeNoFog(train);
      train.position.set(-40, 0, -14);
      train.scale.setScalar(1.15);
      group.add(train);
    }

    group.position.set(0, -1, -135);
    scene.add(group);
    return {
      mesh: group,
      update: (skaterZ, trackLength, elapsed = 0) => {
        const p = Math.min(1, Math.max(0, -skaterZ / Math.max(trackLength, 1)));
        group.position.z = skaterZ - (128 - p * 54);
        group.position.y = -1.5 + p * 1.5;
        if (train) {
          const span = 160;
          const raw = (elapsed * 14.0) % span;
          train.position.x = raw - span * 0.5;
        }
      },
      dispose: () => {
        scene.remove(group);
      },
    };
  },

  createSharedMats(worldUniforms) {
    const flankGeo = new THREE.PlaneGeometry(24, CHUNK_LEN, 2, 6);
    flankGeo.rotateX(-Math.PI / 2);
    const plazaMat = createPS1Material(null, worldUniforms, { color: 0x626670, side: THREE.FrontSide });
    const parkMat = createPS1Material(null, worldUniforms, { color: 0x4b633c, side: THREE.FrontSide });
    const peds = createPedestrianFactory(worldUniforms);
    const traffic = createCityTrafficFactory(worldUniforms);
    return {
      flankGeo,
      plazaMat,
      parkMat,
      peds,
      traffic,
      dispose: () => {
        flankGeo.dispose();
        plazaMat.dispose();
        parkMat.dispose();
        peds.dispose();
        traffic.dispose();
      },
    };
  },

  buildHeroScene(templateMap, worldUniforms) {
    const group = new THREE.Group();
    group.name = "UmeaHeroScene";
    const localGeos = [];
    const localMats = [];
    const localTex = [];
    const peds = createPedestrianFactory(worldUniforms);

    const roadTex = createUmeaRoadTexture();
    roadTex.repeat.set(1, 11);
    localTex.push(roadTex);
    const roadMat = createPS1Material(null, worldUniforms, { map: roadTex, side: THREE.FrontSide });
    const curbMat = createPS1Material(null, worldUniforms, { color: 0x7b808c, side: THREE.FrontSide });
    const plazaMat = createPS1Material(null, worldUniforms, { color: 0x626670, side: THREE.FrontSide });
    localMats.push(roadMat, curbMat, plazaMat);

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
    const flankL = new THREE.Mesh(flankGeo, plazaMat);
    flankL.position.set(-22.2, 0, -47);
    const flankR = new THREE.Mesh(flankGeo, plazaMat);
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

    // Boulevard framing Kungsgatan -> Rådhusesplanaden
    add("Umea_NordicFacadeA", -9.2, 0, -11);
    add("Umea_NordicFacadeB", -9.6, 0, -26);
    add("Umea_GalleriaFacade", 9.4, 0, -13, Math.PI);
    add("Umea_NordicFacadeA", 9.6, 0, -28, Math.PI);
    add("Umea_SilverBirch", -5.8, 0, -6.5, 0.3, 1.02);
    add("Umea_SilverBirch", 6.1, 0, -8.0, 1.1, 1.08);
    add("Umea_SilverBirch", -6.5, 0, -21, 0.9, 1.18);
    add("Umea_SilverBirch", 6.6, 0, -23, 2.0, 1.2);
    add("Umea_SilverBirch", -6.9, 0, -35, 1.6, 1.24);
    add("Umea_SilverBirch", 7.0, 0, -36, 0.4, 1.25);
    add("Umea_LightCableArch", 0, 0, -8, 0, 1.12);
    add("Umea_CafePlanter", -2.3, 0, -5.6);
    add("Umea_BikeRackRow", 4.8, 0, -5.5);
    add("Umea_TimberKicker", 2.2, 0, -14.5);

    // Center hero landmarks: iconic "Grön eld" emerald glass flames right in front of Rådhuset!
    add("Umea_TownHall", 0, -0.5, -66, 0, 0.85, true);
    add("Umea_GronEld", 0.6, 0, -48, 0.14, 1.38, true);

    // Animated Swedish SJ trains gliding completely off-screen before looping!
    const trains = [];
    const train1 = add("Umea_SJTrain", -35, 0.2, -55, 0, 0.96, true);
    if (train1) trains.push({ mesh: train1, dir: 1, speed: 13.5, offset: 75, span: 220 });
    const train2 = add("Umea_SJTrain", 45, 0.2, -76, 0, 0.92, true);
    if (train2) trains.push({ mesh: train2, dir: -1, speed: 10.5, offset: 175, span: 250 });

    // Articulated 3D walking pedestrians along Kungsgatan
    const walkers = peds.spawnCrowd(group, [
      { x: -5.2, z: -2, minZ: -88, maxZ: 10, speed: 0.95, dir: -1, variant: 1 },
      { x: -5.7, z: -14, minZ: -88, maxZ: 10, speed: 1.05, dir: 1, variant: 3 },
      { x: -5.3, z: -26, minZ: -88, maxZ: 10, speed: 0.85, dir: -1, variant: 6 },
      { x: -5.8, z: -38, minZ: -88, maxZ: 10, speed: 0.98, dir: 1, variant: 2 },
      { x: -5.4, z: -52, minZ: -88, maxZ: 10, speed: 0.92, dir: -1, variant: 5 },
      { x: -5.7, z: -68, minZ: -88, maxZ: 10, speed: 1.0, dir: 1, variant: 8 },
      { x: 5.2, z: 4, minZ: -88, maxZ: 10, speed: 1.0, dir: 1, variant: 0 },
      { x: 5.7, z: -12, minZ: -88, maxZ: 10, speed: 0.9, dir: -1, variant: 4 },
      { x: 5.3, z: -24, minZ: -88, maxZ: 10, speed: 1.1, dir: 1, variant: 7 },
      { x: 5.8, z: -38, minZ: -88, maxZ: 10, speed: 0.88, dir: -1, variant: 9 },
      { x: 5.3, z: -54, minZ: -88, maxZ: 10, speed: 1.02, dir: 1, variant: 10 },
      { x: 5.7, z: -70, minZ: -88, maxZ: 10, speed: 0.94, dir: -1, variant: 11 },
    ]);

    return {
      group,
      update: (elapsed = 0) => {
        for (const tr of trains) {
          const raw = (tr.offset + tr.dir * elapsed * tr.speed) % tr.span;
          const wrapped = raw < 0 ? raw + tr.span : raw;
          tr.mesh.position.x = wrapped - tr.span * 0.5;
        }
        peds.updateWalkers(walkers, elapsed);
      },
      dispose: () => {
        peds.dispose();
        for (const g of localGeos) g.dispose();
        for (const t of localTex) t.dispose();
        for (const m of localMats) m.dispose();
      },
    };
  },
};
