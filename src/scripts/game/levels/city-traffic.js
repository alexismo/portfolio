import * as THREE from "three/webgpu";
import { createPS1Material } from "../../ps1/ps1-webgpu.js";

function makeCanvasTex(w, h, drawFn) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  drawFn(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Shared procedural low-poly PS1 city vehicles (cars/taxis, city buses for
 * squeeze corridors, electric delivery scooters, and cyclists).
 */
export function createCityTrafficFactory(worldUniforms = null) {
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

  // Shared geometries
  const carChassisGeo = trackGeo(new THREE.BoxGeometry(1.56, 0.56, 3.35));
  const carCabinGeo = trackGeo(new THREE.BoxGeometry(1.36, 0.54, 1.72));
  const carGlassGeo = trackGeo(new THREE.BoxGeometry(1.39, 0.36, 1.76));
  const carBumperGeo = trackGeo(new THREE.BoxGeometry(1.6, 0.16, 0.16));
  const lightGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.12, 0.08));
  const taxiSignGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.16, 0.18));
  const wheelCarGeo = trackGeo(new THREE.CylinderGeometry(0.27, 0.27, 0.2, 8));
  wheelCarGeo.rotateZ(Math.PI / 2);

  const busBodyGeo = trackGeo(new THREE.BoxGeometry(1.86, 2.26, 6.4));
  const busRoofGeo = trackGeo(new THREE.BoxGeometry(1.52, 0.18, 4.8));
  const busSignGeo = trackGeo(new THREE.BoxGeometry(1.48, 0.28, 0.08));
  const wheelBusGeo = trackGeo(new THREE.CylinderGeometry(0.42, 0.42, 0.24, 8));
  wheelBusGeo.rotateZ(Math.PI / 2);

  const scooterBodyGeo = trackGeo(new THREE.BoxGeometry(0.44, 0.36, 1.24));
  const scooterStemGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.62, 0.12));
  const scooterBarGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.08, 0.08));
  const scooterBoxGeo = trackGeo(new THREE.BoxGeometry(0.44, 0.42, 0.42));
  const scooterWheelGeo = trackGeo(new THREE.CylinderGeometry(0.2, 0.2, 0.12, 8));
  scooterWheelGeo.rotateZ(Math.PI / 2);
  const riderTorsoGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.5, 0.24));
  const riderHeadGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.24, 0.24));

  const bikeWheelGeo = trackGeo(new THREE.TorusGeometry(0.28, 0.04, 6, 10));
  bikeWheelGeo.rotateY(Math.PI / 2);
  const bikeFrameGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.08, 0.92));

  // Shared materials
  const glassMat = makeMat({ color: 0x1e2c40, emissive: 0x0b1628, emissiveIntensity: 0.4 });
  const tireMat = makeMat({ color: 0x191b20 });
  const bumperMat = makeMat({ color: 0x2c303a });
  const headLightMat = makeMat({ color: 0xfff5c2, emissive: 0xfff2a8, emissiveIntensity: 1.0 });
  const tailLightMat = makeMat({ color: 0xff3b30, emissive: 0xff2218, emissiveIntensity: 0.95 });
  const taxiSignMat = makeMat({ color: 0xffd43b, emissive: 0xffb800, emissiveIntensity: 0.85 });
  const skinMat = makeMat({ color: 0xe6be9e });
  const darkPantsMat = makeMat({ color: 0x222634 });
  const bodyMatCache = new Map();
  const getColorMat = (hex, emissive = 0x000000, emissiveIntensity = 0) => {
    const key = `${hex}-${emissive}-${emissiveIntensity}`;
    if (!bodyMatCache.has(key)) {
      bodyMatCache.set(key, makeMat({ color: hex, emissive, emissiveIntensity }));
    }
    return bodyMatCache.get(key);
  };

  // Livery textures for Shanghai & Umeå city buses
  const shBusTex = trackTex(
    makeCanvasTex(256, 128, (ctx) => {
      // Modern Shanghai white / turquoise-teal / deep-navy livery
      ctx.fillStyle = "#e8eef2";
      ctx.fillRect(0, 0, 256, 128);
      ctx.fillStyle = "#0e8a9c";
      ctx.fillRect(0, 62, 256, 46);
      ctx.fillStyle = "#0a4c78";
      ctx.fillRect(0, 100, 256, 28);
      ctx.fillStyle = "#26e0c8";
      ctx.fillRect(0, 58, 256, 6);
      // Tinted passenger windows
      ctx.fillStyle = "#1a2838";
      for (let x = 14; x < 240; x += 44) {
        ctx.fillRect(x, 18, 36, 36);
        ctx.fillStyle = "#354c66";
        ctx.fillRect(x + 2, 20, 8, 20);
        ctx.fillStyle = "#1a2838";
      }
      // Subtle route stripe & number
      ctx.fillStyle = "#ffd43b";
      ctx.fillRect(10, 74, 24, 14);
      ctx.fillStyle = "#0b1620";
      ctx.font = "bold 11px monospace";
      ctx.fillText("20", 14, 85);
      ctx.fillStyle = "#e8faff";
      ctx.font = "bold 12px sans-serif";
      ctx.fillText("上海公交 · 南京路", 48, 86);
    })
  );
  const shBusSignTex = trackTex(
    makeCanvasTex(128, 32, (ctx) => {
      ctx.fillStyle = "#0b1018";
      ctx.fillRect(0, 0, 128, 32);
      ctx.fillStyle = "#ffaa22";
      ctx.font = "bold 16px monospace";
      ctx.textAlign = "center";
      ctx.fillText("20 南京东路", 64, 22);
    })
  );
  const umeaBusTex = trackTex(
    makeCanvasTex(256, 128, (ctx) => {
      // Nordic Ultra Umeå clean blue & bright yellow livery
      ctx.fillStyle = "#eef2f6";
      ctx.fillRect(0, 0, 256, 128);
      ctx.fillStyle = "#1858a8";
      ctx.fillRect(0, 56, 256, 56);
      ctx.fillStyle = "#f2c42e";
      ctx.fillRect(0, 102, 256, 26);
      ctx.fillStyle = "#1b2838";
      for (let x = 12; x < 244; x += 46) {
        ctx.fillRect(x, 16, 38, 36);
      }
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 16px sans-serif";
      ctx.fillText("ULTRA UMEÅ", 20, 86);
    })
  );
  const umeaBusSignTex = trackTex(
    makeCanvasTex(128, 32, (ctx) => {
      ctx.fillStyle = "#0b1018";
      ctx.fillRect(0, 0, 128, 32);
      ctx.fillStyle = "#ffe066";
      ctx.font = "bold 16px monospace";
      ctx.textAlign = "center";
      ctx.fillText("8 RÅDHUSET", 64, 22);
    })
  );

  const shBusMat = makeMat({ map: shBusTex });
  const shBusSignMat = makeMat({
    map: shBusSignTex,
    emissive: 0xffb333,
    emissiveIntensity: 0.72,
  });
  const umeaBusMat = makeMat({ map: umeaBusTex });
  const umeaBusSignMat = makeMat({
    map: umeaBusSignTex,
    emissive: 0xffe066,
    emissiveIntensity: 0.65,
  });

  // Faces -Z by default (front bumper & headlights at -Z, taillights at +Z)
  const buildCar = ({ color = 0x2e6bb0, taxi = false } = {}) => {
    const g = new THREE.Group();
    const bMat = getColorMat(color);

    const chassis = new THREE.Mesh(carChassisGeo, bMat);
    chassis.position.y = 0.52;
    const cabin = new THREE.Mesh(carCabinGeo, bMat);
    cabin.position.set(0, 1.0, 0.12);
    const glass = new THREE.Mesh(carGlassGeo, glassMat);
    glass.position.set(0, 0.99, 0.12);
    const frontBumper = new THREE.Mesh(carBumperGeo, bumperMat);
    frontBumper.position.set(0, 0.34, -1.68);
    const rearBumper = new THREE.Mesh(carBumperGeo, bumperMat);
    rearBumper.position.set(0, 0.34, 1.68);
    g.add(chassis, cabin, glass, frontBumper, rearBumper);

    for (const sx of [-0.52, 0.52]) {
      const hl = new THREE.Mesh(lightGeo, headLightMat);
      hl.position.set(sx, 0.58, -1.68);
      const tl = new THREE.Mesh(lightGeo, tailLightMat);
      tl.position.set(sx, 0.58, 1.68);
      g.add(hl, tl);
    }

    for (const sx of [-0.74, 0.74]) {
      for (const sz of [-1.02, 1.02]) {
        const w = new THREE.Mesh(wheelCarGeo, tireMat);
        w.position.set(sx, 0.27, sz);
        g.add(w);
      }
    }

    if (taxi) {
      const sign = new THREE.Mesh(taxiSignGeo, taxiSignMat);
      sign.position.set(0, 1.34, 0.08);
      g.add(sign);
    }
    return g;
  };

  const buildCityBus = ({ livery = "shanghai" } = {}) => {
    const g = new THREE.Group();
    const isUmea = livery === "umea";
    const body = new THREE.Mesh(busBodyGeo, isUmea ? umeaBusMat : shBusMat);
    body.position.y = 1.48;
    const roof = new THREE.Mesh(busRoofGeo, getColorMat(isUmea ? 0xdde4ec : 0xf0f4f6));
    roof.position.y = 2.68;
    const signF = new THREE.Mesh(busSignGeo, isUmea ? umeaBusSignMat : shBusSignMat);
    signF.position.set(0, 2.24, -3.22);
    const signB = new THREE.Mesh(busSignGeo, isUmea ? umeaBusSignMat : shBusSignMat);
    signB.position.set(0, 2.24, 3.22);
    signB.rotation.y = Math.PI;
    g.add(body, roof, signF, signB);

    for (const sx of [-0.66, 0.66]) {
      const hl = new THREE.Mesh(lightGeo, headLightMat);
      hl.position.set(sx, 0.68, -3.22);
      const tl = new THREE.Mesh(lightGeo, tailLightMat);
      tl.position.set(sx, 0.72, 3.22);
      g.add(hl, tl);
    }

    for (const sx of [-0.88, 0.88]) {
      for (const sz of [-1.95, 1.95]) {
        const w = new THREE.Mesh(wheelBusGeo, tireMat);
        w.position.set(sx, 0.42, sz);
        g.add(w);
      }
    }
    return g;
  };

  const buildScooter = ({ deliveryColor = 0xffc400, riderJacket = 0xffb700 } = {}) => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(scooterBodyGeo, getColorMat(0x2d3340));
    body.position.y = 0.38;
    const stem = new THREE.Mesh(scooterStemGeo, getColorMat(0x3a404f));
    stem.position.set(0, 0.72, -0.44);
    const bar = new THREE.Mesh(scooterBarGeo, getColorMat(0x1e222b));
    bar.position.set(0, 1.0, -0.44);
    const box = new THREE.Mesh(scooterBoxGeo, getColorMat(deliveryColor));
    box.position.set(0, 0.76, 0.44);
    const hl = new THREE.Mesh(lightGeo, headLightMat);
    hl.scale.set(0.65, 0.8, 0.8);
    hl.position.set(0, 0.7, -0.62);
    const tl = new THREE.Mesh(lightGeo, tailLightMat);
    tl.scale.set(0.65, 0.8, 0.8);
    tl.position.set(0, 0.46, 0.64);
    const wF = new THREE.Mesh(scooterWheelGeo, tireMat);
    wF.position.set(0, 0.2, -0.45);
    const wB = new THREE.Mesh(scooterWheelGeo, tireMat);
    wB.position.set(0, 0.2, 0.45);

    const torso = new THREE.Mesh(riderTorsoGeo, getColorMat(riderJacket));
    torso.position.set(0, 0.96, 0.02);
    const head = new THREE.Mesh(riderHeadGeo, getColorMat(deliveryColor));
    head.position.set(0, 1.38, -0.02);

    g.add(body, stem, bar, box, hl, tl, wF, wB, torso, head);
    return g;
  };

  const buildCyclist = ({ frameColor = 0xc8372d, jacketColor = 0x2e648e } = {}) => {
    const g = new THREE.Group();
    const wF = new THREE.Mesh(bikeWheelGeo, tireMat);
    wF.position.set(0, 0.3, -0.44);
    const wB = new THREE.Mesh(bikeWheelGeo, tireMat);
    wB.position.set(0, 0.3, 0.44);
    const frame = new THREE.Mesh(bikeFrameGeo, getColorMat(frameColor));
    frame.position.set(0, 0.56, 0);
    const bar = new THREE.Mesh(scooterBarGeo, getColorMat(0x2a2d36));
    bar.position.set(0, 0.94, -0.34);
    const torso = new THREE.Mesh(riderTorsoGeo, getColorMat(jacketColor));
    torso.position.set(0, 1.06, 0.04);
    torso.rotation.x = 0.24;
    const head = new THREE.Mesh(riderHeadGeo, skinMat);
    head.position.set(0, 1.44, -0.08);
    const legs = new THREE.Mesh(riderTorsoGeo, darkPantsMat);
    legs.scale.set(0.75, 0.85, 0.7);
    legs.position.set(0, 0.68, 0.06);
    g.add(wF, wB, frame, bar, torso, head, legs);
    return g;
  };

  const dispose = () => {
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
    for (const t of texs) t.dispose();
    bodyMatCache.clear();
  };

  return {
    buildCar,
    buildCityBus,
    buildScooter,
    buildCyclist,
    dispose,
  };
}
