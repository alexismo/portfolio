import * as THREE from "three";
import { createPS1Material } from "../../ps1/ps1-material.js";

const PICKUP_DX = 0.98;
const PICKUP_DY = 1.45;
const PICKUP_DZ = 1.15;

const LETTER_DX = 1.05;
const LETTER_DY = 1.65;
const LETTER_DZ = 1.25;

const STREAK_WINDOW_SEC = 1.3;
const LETTER_POINTS = 500;
const WORD_COMPLETE_BONUS = 5000;

const MAX_SPARKS = 128;
const MAX_RINGS = 10;

const LETTER_PALETTE = [0xffe885, 0xfff6d2, 0xffffff];
const PICKUP_PALETTES = {
  Collectible_Bagel: [0xfff3cc, 0xe8ab52, 0xffffff],
  Collectible_Crown: [0xffe270, 0xfff7d6, 0xc4e7ff],
  Collectible_Shengjianbao: [0xfff8e8, 0xf2bf66, 0x9de3a2],
};

function createHaloTexture() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  // Soft outer glow
  const g = ctx.createRadialGradient(32, 32, 22, 32, 32, 32);
  g.addColorStop(0, "rgba(255, 246, 214, 0.55)");
  g.addColorStop(1, "rgba(255, 246, 214, 0.0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  // Dark high-contrast circular backing badge
  ctx.beginPath();
  ctx.arc(32, 32, 24, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(14, 17, 24, 0.86)";
  ctx.fill();
  // Crisp white/gold outer ring
  ctx.beginPath();
  ctx.arc(32, 32, 26, 0, Math.PI * 2);
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#fff6d6";
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  return tex;
}

/**
 * Pooled InstancedMesh city pickups (1 draw call for all ~210 Bagels/Crowns/Dumplings)
 * plus glowing 3D extruded word letters with rotating halos and spark bursts.
 */
export function createCollectibleManager({
  scene,
  worldUniforms,
  collectiblesGltf,
  pickupMeshName,
  pickups = [],
  word = "",
  wordLetters = [],
  onPickup,
  onLetterPickup,
}) {
  const group = new THREE.Group();
  group.name = "CollectiblesGroup";
  scene.add(group);

  // Extract prototype meshes from collectibles_ps1.glb
  const meshByName = new Map();
  collectiblesGltf?.scene?.traverse((obj) => {
    if (obj.isMesh) meshByName.set(obj.name, obj);
  });

  // --- Plentiful pickups via InstancedMesh (1 draw call!) ---
  const protoPickup = meshByName.get(pickupMeshName);
  let pickupGeo = protoPickup?.geometry?.clone() || new THREE.TorusGeometry(0.22, 0.09, 6, 10);
  let pickupMat = createPS1Material(
    protoPickup ? (Array.isArray(protoPickup.material) ? protoPickup.material[0] : protoPickup.material) : null,
    worldUniforms,
    {
      side: THREE.FrontSide,
      emissive: 0x3b2a12,
      emissiveIntensity: 0.35,
    }
  );

  const count = pickups.length;
  const instanced = new THREE.InstancedMesh(pickupGeo, pickupMat, Math.max(1, count));
  instanced.frustumCulled = false;
  instanced.count = count;
  group.add(instanced);

  const collectedFlags = new Uint8Array(count);
  const dummy = new THREE.Object3D();
  const zeroScale = new THREE.Vector3(0, 0, 0);

  let pickupsCollected = 0;
  let streak = 0;
  let streakTimer = 0;

  // --- Special 3D Word Letters ---
  const haloTex = createHaloTexture();
  const haloGeo = new THREE.PlaneGeometry(1.5, 1.5);
  const haloMat = new THREE.MeshBasicMaterial({
    map: haloTex,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const letterEntries = [];
  const letterMats = [];
  const letterGeos = new Set();

  for (const spec of wordLetters) {
    const ch = spec.char.toUpperCase();
    const proto = meshByName.get(`Letter_${ch}`);
    const geo = proto ? proto.geometry : new THREE.BoxGeometry(0.55, 0.72, 0.22);
    letterGeos.add(geo);
    const mat = createPS1Material(null, worldUniforms, {
      color: 0xffffff,
      emissive: 0xffe484,
      emissiveIntensity: 0.72,
      side: THREE.FrontSide,
    });
    letterMats.push(mat);

    const holder = new THREE.Group();
    const mesh = new THREE.Mesh(geo, mat);
    // Upright geometry facing +Z (rotation baked in Blender)
    mesh.scale.setScalar(1.22);
    holder.add(mesh);

    const halo = new THREE.Mesh(haloGeo, haloMat);
    halo.position.z = -0.22;
    holder.add(halo);

    holder.position.set(spec.x, spec.y, spec.z);
    group.add(holder);

    letterEntries.push({
      spec,
      holder,
      mesh,
      halo,
      collected: false,
    });
  }

  let lettersMask = 0;
  let lettersCollected = 0;

  // --- Pooled faceted PS1 spark bursts (1 draw call, zero per-frame allocations) ---
  const pickupPalette = PICKUP_PALETTES[pickupMeshName] || LETTER_PALETTE;
  const sparkGeo = new THREE.OctahedronGeometry(0.08, 0);
  const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const sparkInstanced = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
  sparkInstanced.frustumCulled = false;
  sparkInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(sparkInstanced);

  const sparkDummy = new THREE.Object3D();
  const _tmpColor = new THREE.Color();
  const sparks = Array.from({ length: MAX_SPARKS }, () => ({
    active: false,
    x: 0,
    y: -100,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    rx: 0,
    ry: 0,
    spinX: 0,
    spinY: 0,
    age: 0,
    maxAge: 0.4,
    baseScale: 1,
    gravity: 7.5,
    drag: 2.6,
  }));
  let sparkCursor = 0;

  // Initialize every slot matrix & instanceColor before first render so USE_INSTANCING_COLOR binds cleanly
  sparkDummy.position.set(0, -100, 0);
  sparkDummy.scale.copy(zeroScale);
  sparkDummy.updateMatrix();
  _tmpColor.setHex(pickupPalette[0]);
  for (let i = 0; i < MAX_SPARKS; i += 1) {
    sparkInstanced.setMatrixAt(i, sparkDummy.matrix);
    sparkInstanced.setColorAt(i, _tmpColor);
  }
  sparkInstanced.instanceMatrix.needsUpdate = true;
  if (sparkInstanced.instanceColor) sparkInstanced.instanceColor.needsUpdate = true;

  // --- Pooled chunky 10-sided expanding pop rings ---
  const ringGeo = new THREE.RingGeometry(0.32, 0.44, 10);
  const rings = Array.from({ length: MAX_RINGS }, () => {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(ringGeo, mat);
    mesh.visible = false;
    group.add(mesh);
    return {
      active: false,
      mesh,
      mat,
      vz: 0,
      age: 0,
      maxAge: 0.25,
      maxScale: 1.0,
      startOpacity: 0.5,
    };
  });
  let ringCursor = 0;

  const spawnSpark = ({ x, y, z, vx, vy, vz, colorHex, maxAge, baseScale, gravity, drag }) => {
    const idx = sparkCursor;
    sparkCursor = (sparkCursor + 1) % MAX_SPARKS;
    const s = sparks[idx];
    s.active = true;
    s.x = x;
    s.y = y;
    s.z = z;
    s.vx = vx;
    s.vy = vy;
    s.vz = vz;
    s.rx = Math.random() * Math.PI;
    s.ry = Math.random() * Math.PI;
    s.spinX = 5.5 + Math.random() * 5.0;
    s.spinY = 4.5 + Math.random() * 5.0;
    s.age = 0;
    s.maxAge = maxAge;
    s.baseScale = baseScale;
    s.gravity = gravity;
    s.drag = drag;
    _tmpColor.setHex(colorHex);
    sparkInstanced.setColorAt(idx, _tmpColor);
    if (sparkInstanced.instanceColor) sparkInstanced.instanceColor.needsUpdate = true;
  };

  const spawnRing = ({ x, y, z, vz, colorHex, maxAge, maxScale, startOpacity }) => {
    const r = rings[ringCursor];
    ringCursor = (ringCursor + 1) % MAX_RINGS;
    r.active = true;
    r.vz = vz;
    r.age = 0;
    r.maxAge = maxAge;
    r.maxScale = maxScale;
    r.startOpacity = startOpacity;
    r.mat.color.setHex(colorHex);
    r.mat.opacity = startOpacity;
    r.mesh.position.set(x, y, z);
    r.mesh.scale.setScalar(0.35);
    r.mesh.visible = true;
  };

  const spawnPickupParticles = (x, y, z, skaterSpeed = 14, currStreak = 0) => {
    const streakBoost = Math.min(1.15, 1 + currStreak * 0.018);
    const carryVz = -skaterSpeed * 0.36;
    const sparkCount = 7;
    const angleOffset = Math.random() * Math.PI * 2;
    for (let i = 0; i < sparkCount; i += 1) {
      const a = angleOffset + (i / sparkCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const radial = 1.3 + Math.random() * 1.2;
      spawnSpark({
        x: x + Math.cos(a) * 0.14,
        y: y + (Math.random() - 0.5) * 0.16,
        z: z + Math.sin(a) * 0.14,
        vx: Math.cos(a) * radial,
        vy: 1.9 + Math.random() * 1.2,
        vz: carryVz + Math.sin(a) * radial * 0.65 + (Math.random() - 0.5) * 0.8,
        colorHex: pickupPalette[i % pickupPalette.length],
        maxAge: 0.34 + Math.random() * 0.1,
        baseScale: (0.55 + Math.random() * 0.3) * streakBoost,
        gravity: 7.5,
        drag: 2.6,
      });
    }
    spawnRing({
      x,
      y,
      z,
      vz: -skaterSpeed * 0.28,
      colorHex: pickupPalette[0],
      maxAge: 0.22,
      maxScale: 1.05 * streakBoost,
      startOpacity: 0.48,
    });
  };

  const spawnLetterParticles = (pos, skaterSpeed = 14) => {
    const carryVz = -skaterSpeed * 0.36;
    const sparkCount = 16;
    for (let i = 0; i < sparkCount; i += 1) {
      const a = (i / sparkCount) * Math.PI * 2;
      const radial = 2.6 + Math.random() * 1.8;
      spawnSpark({
        x: pos.x + Math.cos(a) * 0.22,
        y: pos.y + (Math.random() - 0.5) * 0.24,
        z: pos.z + Math.sin(a) * 0.18,
        vx: Math.cos(a) * radial,
        vy: 2.6 + Math.random() * 1.6,
        vz: carryVz + Math.sin(a) * radial * 0.72 + (Math.random() - 0.5) * 1.0,
        colorHex: LETTER_PALETTE[i % LETTER_PALETTE.length],
        maxAge: 0.5 + Math.random() * 0.14,
        baseScale: 0.95 + Math.random() * 0.4,
        gravity: 7.2,
        drag: 2.2,
      });
    }
    spawnRing({
      x: pos.x,
      y: pos.y,
      z: pos.z,
      vz: -skaterSpeed * 0.28,
      colorHex: LETTER_PALETTE[0],
      maxAge: 0.34,
      maxScale: 2.15,
      startOpacity: 0.82,
    });
  };

  const reset = () => {
    collectedFlags.fill(0);
    pickupsCollected = 0;
    streak = 0;
    streakTimer = 0;
    lettersMask = 0;
    lettersCollected = 0;

    for (let i = 0; i < count; i += 1) {
      const p = pickups[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, i * 0.35, 0);
      dummy.scale.setScalar(1.15);
      dummy.updateMatrix();
      instanced.setMatrixAt(i, dummy.matrix);
    }
    instanced.instanceMatrix.needsUpdate = true;

    for (const entry of letterEntries) {
      entry.collected = false;
      entry.holder.visible = true;
      entry.holder.position.set(entry.spec.x, entry.spec.y, entry.spec.z);
    }

    sparkDummy.position.set(0, -100, 0);
    sparkDummy.scale.copy(zeroScale);
    sparkDummy.updateMatrix();
    for (let i = 0; i < MAX_SPARKS; i += 1) {
      sparks[i].active = false;
      sparkInstanced.setMatrixAt(i, sparkDummy.matrix);
    }
    sparkInstanced.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_RINGS; i += 1) {
      rings[i].active = false;
      rings[i].mesh.visible = false;
    }
  };

  const update = ({ simDt, realDt, elapsed, skaterState, getGroundHeight }) => {
    const sx = skaterState.x;
    const sy = skaterState.y + 0.85;
    const sz = skaterState.z;

    if (streakTimer > 0) {
      streakTimer = Math.max(0, streakTimer - realDt);
      if (streakTimer === 0) streak = 0;
    }

    // Animate & test nearby pickups only
    let matrixDirty = false;
    for (let i = 0; i < count; i += 1) {
      if (collectedFlags[i]) continue;
      const p = pickups[i];
      const dz = Math.abs(p.z - sz);
      if (dz > 125) continue;

      const baseY = (getGroundHeight ? getGroundHeight(p.z) : 0) + p.y;
      const bobY = baseY + Math.sin(elapsed * 3.2 + p.z * 0.4) * 0.09;

      if (
        dz <= PICKUP_DZ &&
        Math.abs(p.x - sx) <= PICKUP_DX &&
        Math.abs(bobY - sy) <= PICKUP_DY
      ) {
        collectedFlags[i] = 1;
        pickupsCollected += 1;
        streak = Math.min(12, streak + 1);
        streakTimer = STREAK_WINDOW_SEC;
        dummy.position.set(p.x, -100, p.z);
        dummy.scale.copy(zeroScale);
        dummy.updateMatrix();
        instanced.setMatrixAt(i, dummy.matrix);
        matrixDirty = true;
        const pts = 10 + Math.min(streak, 10) * 2;
        spawnPickupParticles(p.x, bobY, p.z, skaterState.speed || 14, streak);
        onPickup?.({ points: pts, streak, count: pickupsCollected, total: count });
        continue;
      }

      dummy.position.set(p.x, bobY, p.z);
      dummy.rotation.set(0, elapsed * 2.5 + i * 0.35, 0);
      dummy.scale.setScalar(1.15);
      dummy.updateMatrix();
      instanced.setMatrixAt(i, dummy.matrix);
      matrixDirty = true;
    }
    if (matrixDirty) instanced.instanceMatrix.needsUpdate = true;

    // Update 3D word letters
    for (const entry of letterEntries) {
      if (entry.collected) continue;
      const sp = entry.spec;
      const baseY = (getGroundHeight ? getGroundHeight(sp.z) : 0) + sp.y;
      const bobY = baseY + Math.sin(elapsed * 2.6 + sp.index * 0.7) * 0.14;
      entry.holder.position.set(sp.x, bobY, sp.z);
      entry.mesh.rotation.y = Math.sin(elapsed * 1.8 + sp.index) * 0.14;
      entry.halo.rotation.z = elapsed * 1.2;

      if (
        Math.abs(sp.z - sz) <= LETTER_DZ &&
        Math.abs(sp.x - sx) <= LETTER_DX &&
        Math.abs(bobY - sy) <= LETTER_DY
      ) {
        entry.collected = true;
        entry.holder.visible = false;
        const bit = 1 << sp.index;
        if ((lettersMask & bit) === 0) {
          lettersMask |= bit;
          lettersCollected += 1;
        }
        spawnLetterParticles(entry.holder.position, skaterState.speed || 14);
        const wordComplete = word.length > 0 && lettersCollected >= word.length;
        onLetterPickup?.({
          index: sp.index,
          char: sp.char,
          points: LETTER_POINTS,
          bonus: wordComplete ? WORD_COMPLETE_BONUS : 0,
          collectedCount: lettersCollected,
          totalLetters: word.length,
          lettersMask,
          wordComplete,
        });
      }
    }

    // Update pooled faceted spark particles (realDt keeps bursts crisp in slow-mo)
    let sparkDirty = false;
    for (let i = 0; i < MAX_SPARKS; i += 1) {
      const s = sparks[i];
      if (!s.active) continue;
      s.age += realDt;
      sparkDirty = true;
      if (s.age >= s.maxAge) {
        s.active = false;
        sparkDummy.position.set(0, -100, 0);
        sparkDummy.scale.copy(zeroScale);
        sparkDummy.updateMatrix();
        sparkInstanced.setMatrixAt(i, sparkDummy.matrix);
        continue;
      }
      const dragFactor = Math.exp(-s.drag * realDt);
      s.vx *= dragFactor;
      s.vz *= dragFactor;
      s.vy -= s.gravity * realDt;
      s.x += s.vx * realDt;
      s.y += s.vy * realDt;
      s.z += s.vz * realDt;
      s.rx += s.spinX * realDt;
      s.ry += s.spinY * realDt;

      const u = s.age / s.maxAge;
      const env = u < 0.12 ? u / 0.12 : 1 - (u - 0.12) / 0.88;
      sparkDummy.position.set(s.x, s.y, s.z);
      sparkDummy.rotation.set(s.rx, s.ry, 0);
      sparkDummy.scale.setScalar(Math.max(0.01, env * s.baseScale));
      sparkDummy.updateMatrix();
      sparkInstanced.setMatrixAt(i, sparkDummy.matrix);
    }
    if (sparkDirty) sparkInstanced.instanceMatrix.needsUpdate = true;

    // Update pooled expanding pop rings
    for (let i = 0; i < MAX_RINGS; i += 1) {
      const r = rings[i];
      if (!r.active) continue;
      r.age += realDt;
      if (r.age >= r.maxAge) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const u = r.age / r.maxAge;
      const easeOut = 1 - (1 - u) * (1 - u);
      r.mesh.position.z += r.vz * realDt;
      r.mesh.scale.setScalar(0.35 + (r.maxScale - 0.35) * easeOut);
      r.mat.opacity = r.startOpacity * Math.pow(1 - u, 1.6);
    }
  };

  reset();

  const dispose = () => {
    pickupGeo.dispose();
    if (pickupMat.map) pickupMat.map.dispose();
    pickupMat.dispose();
    haloGeo.dispose();
    haloTex.dispose();
    haloMat.dispose();
    for (const g of letterGeos) g.dispose();
    for (const m of letterMats) m.dispose();
    sparkGeo.dispose();
    sparkMat.dispose();
    sparkInstanced.dispose();
    ringGeo.dispose();
    for (const r of rings) r.mat.dispose();
    scene.remove(group);
  };

  return {
    reset,
    update,
    getCounts: () => ({
      pickupsCollected,
      pickupsTotal: count,
      lettersCollected,
      lettersTotal: word.length,
      lettersMask,
    }),
    dispose,
  };
}
