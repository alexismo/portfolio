import * as THREE from "three/webgpu";
import { createPS1Material } from "../../ps1/ps1-webgpu.js";

// 12 diverse articulated 3D low-poly PS1 pedestrian archetypes
const ARCHETYPES = [
  { skin: 0xf0c8a8, hair: 0x3d2618, hairStyle: "short", top: 0xd93b32, pants: 0x24304a, shoe: 0xe8e8ec, acc: "backpack" },
  { skin: 0x8d5b3e, hair: 0x161214, hairStyle: "curly", top: 0xf2c12e, pants: 0x2a2e38, shoe: 0x302826, acc: "tote" },
  { skin: 0xe8c4a0, hair: 0x1a1c24, hairStyle: "bob", top: 0x289fa8, pants: 0x1f2432, shoe: 0xf0f2f4, acc: "phone" },
  { skin: 0xc88e68, hair: 0x261b14, hairStyle: "cap", cap: 0x254880, top: 0x3a4152, pants: 0x1e222a, shoe: 0x18181a, acc: "briefcase" },
  { skin: 0xf5d4bc, hair: 0xa86832, hairStyle: "bun", top: 0xd88ca4, pants: 0x3c5478, shoe: 0xede6df, acc: "bags" },
  { skin: 0x6e442c, hair: 0x141010, hairStyle: "beanie", cap: 0xd64526, top: 0x426a9c, pants: 0x2a2e36, shoe: 0xd8dce0, acc: "headphones" },
  { skin: 0xe0b088, hair: 0x1c1a1c, hairStyle: "short", top: 0x2a3c34, pants: 0x322e2b, shoe: 0x1c1c1c, acc: "scarf" },
  { skin: 0xb07452, hair: 0x2d1d16, hairStyle: "bob", top: 0x7c2c40, pants: 0x202430, shoe: 0xc8a882, acc: "coffee" },
  { skin: 0xf2d1b3, hair: 0x5c3a21, hairStyle: "bucket", cap: 0x4e754e, top: 0xe0e2e8, pants: 0x3d485c, shoe: 0x2a2c30, acc: "backpack" },
  { skin: 0xd4a17e, hair: 0x1a1618, hairStyle: "ponytail", top: 0xe66f3a, pants: 0x252834, shoe: 0xf2f2f2, acc: "tote" },
  { skin: 0x9e6a48, hair: 0x181412, hairStyle: "cap", cap: 0x8f2424, top: 0x2c6e5c, pants: 0x2f333a, shoe: 0xd4c8b8, acc: "coffee" },
  { skin: 0xe6bc98, hair: 0x241d22, hairStyle: "beanie", cap: 0x3d4e80, top: 0x8f56a8, pants: 0x202430, shoe: 0x1c1c20, acc: "phone" },
];

function createFaceTexture(skinHex, hairHex) {
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext("2d");

  ctx.fillStyle = `#${skinHex.toString(16).padStart(6, "0")}`;
  ctx.fillRect(0, 0, 32, 32);

  // Subtle side blush/shading
  ctx.fillStyle = "rgba(0,0,0,0.08)";
  ctx.fillRect(0, 0, 4, 32);
  ctx.fillRect(28, 0, 4, 32);

  // Forehead hairline
  ctx.fillStyle = `#${hairHex.toString(16).padStart(6, "0")}`;
  ctx.fillRect(0, 0, 32, 6);

  // Eyebrows & crisp PS1 eyes
  ctx.fillStyle = `#${hairHex.toString(16).padStart(6, "0")}`;
  ctx.fillRect(6, 11, 7, 2);
  ctx.fillRect(19, 11, 7, 2);
  ctx.fillStyle = "#16141a";
  ctx.fillRect(8, 14, 4, 4);
  ctx.fillRect(20, 14, 4, 4);

  // Nose & subtle mouth
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.fillRect(15, 19, 2, 3);
  ctx.fillStyle = "rgba(120,48,48,0.55)";
  ctx.fillRect(12, 25, 8, 2);

  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createShadowTexture() {
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(16, 16, 2, 16, 16, 15);
  g.addColorStop(0, "rgba(0,0,0,0.48)");
  g.addColorStop(0.7, "rgba(0,0,0,0.2)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  return tex;
}

/**
 * Shared factory for articulated 3D low-poly PS1 pedestrians with stride,
 * arm swing, torso sway, hair/hats, pixel-art faces, and 3D accessories.
 */
export function createPedestrianFactory(worldUniforms = null) {
  const geos = [];
  const mats = [];
  const texs = [];
  const trackGeo = (g) => (geos.push(g), g);
  const trackMat = (m) => (mats.push(m), m);
  const trackTex = (t) => (texs.push(t), t);

  const makeMat = (opts = {}) => {
    if (worldUniforms) return trackMat(createPS1Material(null, worldUniforms, opts));
    return trackMat(
      new THREE.MeshLambertMaterial({
        color: opts.color ?? 0xffffff,
        map: opts.map ?? null,
        emissive: opts.emissive !== undefined ? new THREE.Color(opts.emissive) : new THREE.Color(0x000000),
        emissiveIntensity: opts.emissiveIntensity ?? 1,
        side: opts.side ?? THREE.FrontSide,
      })
    );
  };

  // Shared articulated limb & accessory geometries
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(0.68, 0.68));
  shadowGeo.rotateX(-Math.PI / 2);

  const legGeo = trackGeo(new THREE.BoxGeometry(0.15, 0.62, 0.16));
  legGeo.translate(0, -0.31, 0);
  const shoeGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.12, 0.24));
  shoeGeo.translate(0, -0.64, 0.04);

  const torsoGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.56, 0.24));
  const collarGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.08, 0.26));

  const armGeo = trackGeo(new THREE.BoxGeometry(0.13, 0.44, 0.13));
  armGeo.translate(0, -0.22, 0);
  const handGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.11, 0.12));
  handGeo.translate(0, -0.47, 0);

  const headGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.28, 0.28));
  const hairTopGeo = trackGeo(new THREE.BoxGeometry(0.3, 0.1, 0.3));
  const hairBackGeo = trackGeo(new THREE.BoxGeometry(0.3, 0.24, 0.12));
  const bunGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.14, 0.14));
  const capBrimGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.04, 0.18));
  const bucketBrimGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.04, 0.38));
  const headphoneGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.13, 0.13));
  const headphoneBandGeo = trackGeo(new THREE.BoxGeometry(0.33, 0.04, 0.05));

  const backpackGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.38, 0.15));
  const toteGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.28, 0.26));
  const bagGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.26, 0.22));
  const briefcaseGeo = trackGeo(new THREE.BoxGeometry(0.09, 0.22, 0.32));
  const cupGeo = trackGeo(new THREE.CylinderGeometry(0.045, 0.036, 0.11, 6));
  const phoneGeo = trackGeo(new THREE.BoxGeometry(0.07, 0.12, 0.02));
  const scarfTailGeo = trackGeo(new THREE.BoxGeometry(0.1, 0.26, 0.05));

  // Shared shadow & accent materials
  const shadowTex = trackTex(createShadowTexture());
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  const backpackMat = makeMat({ color: 0x2b3648 });
  const toteMat = makeMat({ color: 0xf2eadc });
  const bagPinkMat = makeMat({ color: 0xf05a94 });
  const bagBlueMat = makeMat({ color: 0x42c8f0 });
  const briefcaseMat = makeMat({ color: 0x4d3222 });
  const cupMat = makeMat({ color: 0xf8f4ee });
  const scarfMat = makeMat({ color: 0xe6c84c });
  const headphoneMat = makeMat({ color: 0x181c24 });
  const phoneMat = makeMat({ color: 0x99e8ff, emissive: 0x55d8ff, emissiveIntensity: 0.95 });

  // Cache per-archetype materials so every spawned pedestrian shares GPU materials
  const archMats = ARCHETYPES.map((a) => {
    const faceTex = trackTex(createFaceTexture(a.skin, a.hair));
    const skinM = makeMat({ color: a.skin });
    const faceM = makeMat({ map: faceTex });
    return {
      skin: skinM,
      headMats: [skinM, skinM, skinM, skinM, faceM, skinM],
      hair: makeMat({ color: a.hair }),
      cap: makeMat({ color: a.cap ?? a.hair }),
      top: makeMat({ color: a.top }),
      pants: makeMat({ color: a.pants }),
      shoe: makeMat({ color: a.shoe }),
    };
  });

  const buildPedestrian = (variantIdx) => {
    const idx = ((variantIdx % ARCHETYPES.length) + ARCHETYPES.length) % ARCHETYPES.length;
    const a = ARCHETYPES[idx];
    const m = archMats[idx];

    const root = new THREE.Group();
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.position.y = 0.02;
    root.add(shadow);

    const body = new THREE.Group();
    root.add(body);

    // Legs (pivoted at hip y = 0.70)
    const legL = new THREE.Group();
    legL.position.set(-0.11, 0.7, 0);
    legL.add(new THREE.Mesh(legGeo, m.pants), new THREE.Mesh(shoeGeo, m.shoe));

    const legR = new THREE.Group();
    legR.position.set(0.11, 0.7, 0);
    legR.add(new THREE.Mesh(legGeo, m.pants), new THREE.Mesh(shoeGeo, m.shoe));
    body.add(legL, legR);

    // Torso
    const torso = new THREE.Mesh(torsoGeo, m.top);
    torso.position.set(0, 0.98, 0);
    body.add(torso);

    if (a.acc === "scarf") {
      const collar = new THREE.Mesh(collarGeo, scarfMat);
      collar.position.set(0, 1.25, 0);
      const tail = new THREE.Mesh(scarfTailGeo, scarfMat);
      tail.position.set(0.08, 1.1, 0.14);
      body.add(collar, tail);
    }

    if (a.acc === "backpack") {
      const pack = new THREE.Mesh(backpackGeo, backpackMat);
      pack.position.set(0, 1.0, -0.19);
      body.add(pack);
    }

    // Arms (pivoted at shoulder y = 1.22)
    const armL = new THREE.Group();
    armL.position.set(-0.28, 1.22, 0);
    armL.add(new THREE.Mesh(armGeo, m.top), new THREE.Mesh(handGeo, m.skin));

    const armR = new THREE.Group();
    armR.position.set(0.28, 1.22, 0);
    armR.add(new THREE.Mesh(armGeo, m.top), new THREE.Mesh(handGeo, m.skin));

    if (a.acc === "tote") {
      const tote = new THREE.Mesh(toteGeo, toteMat);
      tote.position.set(-0.04, -0.58, 0);
      armL.add(tote);
    } else if (a.acc === "briefcase") {
      const bc = new THREE.Mesh(briefcaseGeo, briefcaseMat);
      bc.position.set(0.02, -0.58, 0.02);
      armR.add(bc);
    } else if (a.acc === "bags") {
      const b1 = new THREE.Mesh(bagGeo, bagPinkMat);
      b1.position.set(-0.04, -0.58, 0);
      const b2 = new THREE.Mesh(bagGeo, bagBlueMat);
      b2.position.set(0.04, -0.56, 0.02);
      armL.add(b1);
      armR.add(b2);
    } else if (a.acc === "coffee") {
      const cup = new THREE.Mesh(cupGeo, cupMat);
      cup.position.set(0, -0.45, 0.09);
      armR.add(cup);
      armR.rotation.x = -0.38;
    } else if (a.acc === "phone") {
      const phone = new THREE.Mesh(phoneGeo, phoneMat);
      phone.position.set(0, -0.46, 0.11);
      phone.rotation.x = -0.6;
      armR.add(phone);
      armR.rotation.x = -0.48;
    }

    body.add(armL, armR);

    // Head (+Z is front face)
    const head = new THREE.Group();
    head.position.set(0, 1.42, 0);
    const skull = new THREE.Mesh(headGeo, m.headMats);
    head.add(skull);

    if (a.hairStyle === "short") {
      const top = new THREE.Mesh(hairTopGeo, m.hair);
      top.position.set(0, 0.12, -0.01);
      const back = new THREE.Mesh(hairBackGeo, m.hair);
      back.position.set(0, 0.03, -0.11);
      head.add(top, back);
    } else if (a.hairStyle === "curly") {
      const top = new THREE.Mesh(hairTopGeo, m.hair);
      top.scale.set(1.12, 1.45, 1.1);
      top.position.set(0, 0.12, -0.02);
      const back = new THREE.Mesh(hairBackGeo, m.hair);
      back.scale.set(1.12, 1.1, 1.2);
      back.position.set(0, 0.04, -0.11);
      head.add(top, back);
    } else if (a.hairStyle === "bob" || a.hairStyle === "ponytail") {
      const top = new THREE.Mesh(hairTopGeo, m.hair);
      top.position.set(0, 0.12, -0.01);
      const back = new THREE.Mesh(hairBackGeo, m.hair);
      back.scale.set(1.04, 1.32, 1.0);
      back.position.set(0, -0.02, -0.12);
      head.add(top, back);
      if (a.hairStyle === "ponytail") {
        const tail = new THREE.Mesh(bunGeo, m.hair);
        tail.scale.set(0.75, 1.45, 0.75);
        tail.position.set(0, -0.06, -0.2);
        head.add(tail);
      }
    } else if (a.hairStyle === "bun") {
      const top = new THREE.Mesh(hairTopGeo, m.hair);
      top.position.set(0, 0.12, -0.01);
      const bun = new THREE.Mesh(bunGeo, m.hair);
      bun.position.set(0, 0.19, -0.11);
      head.add(top, bun);
    } else if (a.hairStyle === "cap") {
      const crown = new THREE.Mesh(hairTopGeo, m.cap);
      crown.scale.set(1.02, 1.15, 1.02);
      crown.position.set(0, 0.13, 0);
      const brim = new THREE.Mesh(capBrimGeo, m.cap);
      brim.position.set(0, 0.08, 0.16);
      head.add(crown, brim);
    } else if (a.hairStyle === "beanie") {
      const dome = new THREE.Mesh(hairTopGeo, m.cap);
      dome.scale.set(1.06, 1.5, 1.06);
      dome.position.set(0, 0.14, 0);
      head.add(dome);
    } else if (a.hairStyle === "bucket") {
      const dome = new THREE.Mesh(hairTopGeo, m.cap);
      dome.scale.set(1.02, 1.2, 1.02);
      dome.position.set(0, 0.13, 0);
      const brim = new THREE.Mesh(bucketBrimGeo, m.cap);
      brim.position.set(0, 0.08, 0);
      head.add(dome, brim);
    }

    if (a.acc === "headphones") {
      const band = new THREE.Mesh(headphoneBandGeo, headphoneMat);
      band.position.set(0, 0.17, 0);
      const cupL = new THREE.Mesh(headphoneGeo, headphoneMat);
      cupL.position.set(-0.16, 0.01, 0);
      const cupR = new THREE.Mesh(headphoneGeo, headphoneMat);
      cupR.position.set(0.16, 0.01, 0);
      head.add(band, cupL, cupR);
    }

    body.add(head);

    return {
      root,
      body,
      legL,
      legR,
      armL,
      armR,
      head,
      acc: a.acc,
    };
  };

  const spawnCrowd = (parent, specs) => {
    const walkers = [];
    for (let i = 0; i < specs.length; i += 1) {
      const sp = specs[i];
      const rig = buildPedestrian(sp.variant ?? i);
      const scale = sp.scale ?? 0.94 + ((i * 7) % 5) * 0.03;
      const dir = sp.dir ?? (i % 2 === 0 ? 1 : -1);
      const speed = sp.speed ?? 0;

      rig.root.scale.setScalar(scale);
      rig.root.position.set(sp.x, sp.y ?? 0, sp.z);
      // Face travel direction along Z (+Z toward camera, -Z away) or custom yaw for idle chatters
      rig.root.rotation.y = sp.yaw !== undefined ? sp.yaw : dir < 0 ? Math.PI : 0;
      parent.add(rig.root);

      walkers.push({
        mesh: rig.root,
        rig,
        baseX: sp.x,
        baseY: sp.y ?? 0,
        z: sp.z,
        minZ: sp.minZ ?? sp.z - 12,
        maxZ: sp.maxZ ?? sp.z + 12,
        speed,
        dir,
        phase: sp.phase ?? i * 1.15,
      });
    }
    return walkers;
  };

  const updateWalkers = (walkers, elapsed) => {
    if (!walkers || walkers.length === 0) return;
    for (const w of walkers) {
      const rig = w.rig;
      if (w.speed > 0) {
        const span = Math.max(0.1, w.maxZ - w.minZ);
        const offset = ((w.z - w.minZ) + w.dir * elapsed * w.speed) % span;
        const wrapped = offset < 0 ? offset + span : offset;
        w.mesh.position.z = w.minZ + wrapped;

        const freq = 5.4 + w.speed * 1.4;
        const s = Math.sin(elapsed * freq + w.phase);
        rig.legL.rotation.x = s * 0.44;
        rig.legR.rotation.x = -s * 0.44;
        rig.armL.rotation.x = -s * 0.36;
        if (rig.acc !== "coffee" && rig.acc !== "phone") {
          rig.armR.rotation.x = s * 0.36;
        }
        rig.body.position.y = Math.abs(s) * 0.045;
        rig.body.rotation.z = s * 0.03;
      } else {
        const breath = Math.sin(elapsed * 2.1 + w.phase);
        rig.body.position.y = breath * 0.012;
        rig.head.rotation.y = Math.sin(elapsed * 0.85 + w.phase * 1.7) * 0.16;
      }
    }
  };

  const dispose = () => {
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
    for (const t of texs) t.dispose();
  };

  return {
    spawnCrowd,
    updateWalkers,
    dispose,
  };
}
