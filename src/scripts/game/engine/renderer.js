import * as THREE from "three";
import { createPS1Uniforms } from "../../ps1/ps1-material.js";
import { createPS1PostMaterial } from "../../ps1/ps1-post.js";
import { createPaintedSkyTexture } from "../levels/skybox-painter.js";

const DEFAULT_ENV = {
  skyTop: 0x1e2c45,
  skyHorizon: 0x6f7f99,
  fogColor: 0x6f7f99,
  fogNear: 45,
  fogFar: 118,
  sunColor: 0xffe8c2,
  sunDir: [24, 34, 22],
  hemiSky: 0xc2d8f0,
  hemiGround: 0x2b2d34,
  rimColor: 0x6ff0e2,
  rimDir: [-20, 18, -18],
};

function createSkyDome(topHex, horizonHex) {
  const geo = new THREE.SphereGeometry(240, 24, 14);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const topColor = new THREE.Color(topHex);
  const horizonColor = new THREE.Color(horizonHex);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i += 1) {
    const ny = THREE.MathUtils.clamp((pos.getY(i) + 12) / 110, 0, 1);
    const t = Math.pow(ny, 0.72);
    tmp.copy(horizonColor).lerp(topColor, t);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

function updateSkyDomeColors(mesh, topHex, horizonHex) {
  const pos = mesh.geometry.attributes.position;
  const colorAttr = mesh.geometry.attributes.color;
  const topColor = new THREE.Color(topHex);
  const horizonColor = new THREE.Color(horizonHex);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i += 1) {
    const ny = THREE.MathUtils.clamp((pos.getY(i) + 12) / 110, 0, 1);
    const t = Math.pow(ny, 0.72);
    tmp.copy(horizonColor).lerp(topColor, t);
    colorAttr.setXYZ(i, tmp.r, tmp.g, tmp.b);
  }
  colorAttr.needsUpdate = true;
}

/**
 * Low-resolution PS1 game renderer with separate vertex-snap uniforms for
 * world chunks vs the hero skater, sky dome, distance fog, and opaque Bayer
 * dither + RGB555 post-processing.
 */
export function createGameRenderer(container, options = {}) {
  const {
    pixelHeight = 256,
    worldSnapHeight = 180,
    heroSnapHeight = 205,
    worldAffineStrength = 0.55,
    heroAffineStrength = 0.45,
    ditherStrength = 1.55,
    colorSteps = 31.0,
    exposure = 1.08,
    ps1Enabled = true,
  } = options;

  let ps1Active = Boolean(ps1Enabled);

  const renderer = new THREE.WebGLRenderer({
    antialias: false,
    alpha: false,
    powerPreference: "high-performance",
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(DEFAULT_ENV.fogColor, 1);
  renderer.domElement.style.display = "block";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  renderer.domElement.style.imageRendering = ps1Active ? "pixelated" : "auto";
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(DEFAULT_ENV.fogColor);
  scene.fog = new THREE.Fog(
    DEFAULT_ENV.fogColor,
    DEFAULT_ENV.fogNear,
    DEFAULT_ENV.fogFar
  );

  const camera = new THREE.PerspectiveCamera(52, 1, 0.5, 280);
  camera.position.set(0, 3.0, 6.4);

  const skyDome = createSkyDome(DEFAULT_ENV.skyTop, DEFAULT_ENV.skyHorizon);
  scene.add(skyDome);

  // 3-light PS1 rig
  const hemi = new THREE.HemisphereLight(
    DEFAULT_ENV.hemiSky,
    DEFAULT_ENV.hemiGround,
    0.92
  );
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(DEFAULT_ENV.sunColor, 2.25);
  sun.position.set(...DEFAULT_ENV.sunDir);
  scene.add(sun);

  const rim = new THREE.DirectionalLight(DEFAULT_ENV.rimColor, 1.35);
  rim.position.set(...DEFAULT_ENV.rimDir);
  scene.add(rim);

  const worldUniforms = createPS1Uniforms({
    snapHeight: worldSnapHeight,
    aspect: 1.5,
    affineStrength: worldAffineStrength,
    enabled: ps1Active,
  });
  const heroUniforms = createPS1Uniforms({
    snapHeight: heroSnapHeight,
    aspect: 1.5,
    affineStrength: heroAffineStrength,
    enabled: ps1Active,
  });

  const rt = new THREE.WebGLRenderTarget(384, pixelHeight, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: true,
    stencilBuffer: false,
  });

  const postScene = new THREE.Scene();
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const postMat = createPS1PostMaterial({
    texture: rt.texture,
    width: 384,
    height: pixelHeight,
    ditherEnabled: ps1Active,
    ditherStrength,
    colorSteps,
    exposure,
    opaque: true,
  });
  const postQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat);
  postScene.add(postQuad);

  const resize = () => {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const aspect = width / height;

    camera.aspect = aspect;
    camera.updateProjectionMatrix();

    if (ps1Active) {
      const rtH = pixelHeight;
      const rtW = Math.max(1, Math.round(rtH * aspect));
      if (rt.width !== rtW || rt.height !== rtH) {
        rt.setSize(rtW, rtH);
      }
      renderer.setPixelRatio(1);
      renderer.setSize(rtW, rtH, false);
      postMat.uniforms.uResolution.value.set(rtW, rtH);
      worldUniforms.uSnapGrid.value.set(
        Math.round(worldSnapHeight * aspect),
        worldSnapHeight
      );
      heroUniforms.uSnapGrid.value.set(
        Math.round(heroSnapHeight * aspect),
        heroSnapHeight
      );
      renderer.domElement.style.imageRendering = "pixelated";
    } else {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(dpr);
      renderer.setSize(width, height, false);
      const fullW = Math.round(width * dpr);
      const fullH = Math.round(height * dpr);
      worldUniforms.uSnapGrid.value.set(fullW, fullH);
      heroUniforms.uSnapGrid.value.set(fullW, fullH);
      renderer.domElement.style.imageRendering = "auto";
    }
  };

  const resizeObs = new ResizeObserver(resize);
  resizeObs.observe(container);
  resize();

  const setEnvironment = (env = {}) => {
    const next = { ...DEFAULT_ENV, ...env };
    if (next.skyId) {
      const tex = createPaintedSkyTexture(next.skyId);
      skyDome.material.map = tex;
      skyDome.material.vertexColors = false;
      skyDome.material.color.setHex(0xffffff);
      skyDome.material.needsUpdate = true;
    } else {
      skyDome.material.map = null;
      skyDome.material.vertexColors = true;
      updateSkyDomeColors(skyDome, next.skyTop, next.skyHorizon);
      skyDome.material.needsUpdate = true;
    }
    scene.background.setHex(next.fogColor);
    scene.fog.color.setHex(next.fogColor);
    scene.fog.near = next.fogNear;
    scene.fog.far = next.fogFar;
    renderer.setClearColor(next.fogColor, 1);
    hemi.color.setHex(next.hemiSky);
    hemi.groundColor.setHex(next.hemiGround);
    sun.color.setHex(next.sunColor);
    sun.position.set(...next.sunDir);
    rim.color.setHex(next.rimColor);
    rim.position.set(...next.rimDir);
  };

  const setPS1Enabled = (enabled) => {
    ps1Active = Boolean(enabled);
    worldUniforms.uSnapEnabled.value = ps1Active ? 1.0 : 0.0;
    worldUniforms.uAffineStrength.value = ps1Active ? worldAffineStrength : 0.0;
    heroUniforms.uSnapEnabled.value = ps1Active ? 1.0 : 0.0;
    heroUniforms.uAffineStrength.value = ps1Active ? heroAffineStrength : 0.0;
    postMat.uniforms.uDitherEnabled.value = ps1Active ? 1.0 : 0.0;
    resize();
  };

  const render = () => {
    skyDome.position.set(camera.position.x, camera.position.y - 6, camera.position.z);
    if (ps1Active) {
      renderer.setRenderTarget(rt);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(postScene, postCam);
    } else {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
    }
  };

  const getStats = () => ({
    drawCalls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    geometries: renderer.info.memory.geometries,
    textures: renderer.info.memory.textures,
  });

  const dispose = () => {
    resizeObs.disconnect();
    skyDome.geometry.dispose();
    skyDome.material.dispose();
    postQuad.geometry.dispose();
    postMat.dispose();
    rt.dispose();
    renderer.dispose();
    if (renderer.domElement.parentNode === container) {
      container.removeChild(renderer.domElement);
    }
  };

  return {
    scene,
    camera,
    renderer,
    worldUniforms,
    heroUniforms,
    setEnvironment,
    setPS1Enabled,
    isPS1Enabled: () => ps1Active,
    render,
    resize,
    getStats,
    dispose,
  };
}
