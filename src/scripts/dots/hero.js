import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { FigmadotsWatchFace } from "./watchface.js";

const DEFAULT_GLB_URL = "/dots/pixel-watch-5-polished-silver.glb";

const yieldToMain = () =>
  new Promise((resolve) => {
    if (typeof requestIdleCallback === "function") {
      requestIdleCallback(() => resolve(), { timeout: 120 });
    } else {
      requestAnimationFrame(() => resolve());
    }
  });

// Exact Matte Black / Obsidian PBR material tuning matching the Play Store hero renders
const MATTE_BLACK_MATERIALS = {
  PW5_Silver_Case: { hex: "#141517", metalness: 0.85, roughness: 0.32, envMapIntensity: 0.65 },
  PW5_Silver_SideButton: { hex: "#131416", metalness: 0.85, roughness: 0.30, envMapIntensity: 0.65 },
  PW5_Silver_Crown: { hex: "#0E0F11", metalness: 0.90, roughness: 0.25, envMapIntensity: 0.70 },
  PW5_Silver_CrownCap: { hex: "#5A5D62", metalness: 0.72, roughness: 0.42, envMapIntensity: 0.75 },
  PW5_Fog_Band: {
    hex: "#111214",
    metalness: 0.0,
    roughness: 0.74,
    clearcoat: 0.0,
    clearcoatRoughness: 0.60,
    envMapIntensity: 0.38,
  },
  PW5_Silver_TuckPin: { hex: "#54575C", metalness: 0.78, roughness: 0.36, envMapIntensity: 0.70 },
  PW5_Charcoal_Backplate: {
    hex: "#181A1C",
    metalness: 0.25,
    roughness: 0.30,
    clearcoat: 0.45,
    clearcoatRoughness: 0.20,
    envMapIntensity: 0.60,
  },
  PW5_Glass_Dome: {
    hex: "#010102",
    metalness: 0.0,
    roughness: 0.015,
    clearcoat: 1.0,
    clearcoatRoughness: 0.01,
    envMapIntensity: 0.32,
  },
  PW5_Sensor_Glass: {
    hex: "#08090B",
    metalness: 0.0,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 0.70,
  },
  PW5_Charging_Pins: { hex: "#8E9298", metalness: 1.0, roughness: 0.18, envMapIntensity: 0.85 },
};

// Exact Blender -> Three.js transforms converted from meta/PlayStore/hero-matte-black-trio.blend
const TRIO_SPECS = [
  {
    name: "Watch_Left_Minimal",
    style: "minimal",
    position: [-0.032746, 0.00193, -0.008088],
    quaternion: [-0.061274, -0.043558, -0.02496, 0.996858],
  },
  {
    name: "Watch_Center_String",
    style: "string",
    position: [0.0, 0.003051, 0.008712],
    quaternion: [-0.066817, -0.017448, 0.000406, 0.997613],
  },
  {
    name: "Watch_Right_Digital",
    style: "digital",
    position: [0.033495, 0.001889, -0.007351],
    quaternion: [-0.06117, 0.047149, 0.024857, 0.996703],
  },
];

function applyMatteBlackMaterials(root) {
  root.traverse((obj) => {
    if (!obj.isMesh || obj.name === "Watch_Screen") return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat || !mat.name) continue;
      const spec = MATTE_BLACK_MATERIALS[mat.name];
      if (!spec) continue;
      if (mat.color) mat.color.set(spec.hex);
      if (typeof spec.metalness === "number") mat.metalness = spec.metalness;
      if (typeof spec.roughness === "number") mat.roughness = spec.roughness;
      if ("envMapIntensity" in mat && typeof spec.envMapIntensity === "number") {
        mat.envMapIntensity = spec.envMapIntensity;
      }
      if ("clearcoat" in mat && typeof spec.clearcoat === "number") {
        mat.clearcoat = spec.clearcoat;
      }
      if ("clearcoatRoughness" in mat && typeof spec.clearcoatRoughness === "number") {
        mat.clearcoatRoughness = spec.clearcoatRoughness;
      }
      mat.needsUpdate = true;
    }
  });
}

/**
 * Mount the transparent 3-watch Matte Black Pixel Watch 5 hero scene into `container`.
 * Watches display live local time in Mono lite (Left: Minimal, Center: String, Right: Digital).
 */
export async function mountHeroWatches(container, options = {}) {
  if (!container) {
    throw new Error("mountHeroWatches requires a valid DOM container element.");
  }

  const {
    glbUrl = DEFAULT_GLB_URL,
    spriteUrl,
    enableZoom = true,
    fillRatio = 0.86,
    viewOffsetX = 0,
  } = options;

  let disposed = false;

  // Stage 1: Fetch network assets before creating WebGL resources
  const watchFaces = TRIO_SPECS.map(
    (spec) =>
      new FigmadotsWatchFace({
        spriteUrl,
        style: spec.style,
      })
  );

  const spritePromise = Promise.all(watchFaces.map((f) => f.loadAssets()));
  const glbBufferPromise = fetch(glbUrl).then((res) => {
    if (!res.ok) {
      throw new Error(`Failed to fetch watch GLB (${res.status})`);
    }
    return res.arrayBuffer();
  });

  const [, glbBuffer] = await Promise.all([
    spritePromise,
    glbBufferPromise,
    MeshoptDecoder.ready,
  ]);
  if (disposed) return null;

  // Stage 2: Create renderer, camera, and clamped OrbitControls with pan-y touch scroll
  await yieldToMain();
  if (disposed) return null;

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    premultipliedAlpha: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.domElement.style.display = "block";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  renderer.domElement.style.background = "transparent";
  renderer.domElement.style.opacity = "0";
  renderer.domElement.style.transition = "opacity 240ms ease";
  container.style.cursor = "grab";
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = null;

  const keyLight = new THREE.DirectionalLight(0xfffcf8, 1.4);
  keyLight.position.set(-1.6, 2.3, 2.2);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xf0f6ff, 1.5);
  rimLight.position.set(2.4, 1.5, -1.8);
  scene.add(rimLight);

  const fillLight = new THREE.DirectionalLight(0xeef3ff, 0.45);
  fillLight.position.set(0.0, -1.2, 2.4);
  scene.add(fillLight);

  const fovDeg = 18;
  const camera = new THREE.PerspectiveCamera(fovDeg, 1, 0.005, 10);
  const viewDir = new THREE.Vector3(0.0, 0.05, 1.0).normalize();
  const worldUp = new THREE.Vector3(0.0, 1.0, 0.0);
  const camRight = new THREE.Vector3().crossVectors(worldUp, viewDir).normalize();
  const camUp = new THREE.Vector3().crossVectors(viewDir, camRight).normalize();

  const defaultTarget = new THREE.Vector3(0, 0, 0);
  const defaultCamPos = viewDir.clone().multiplyScalar(0.5);
  camera.position.copy(defaultCamPos);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enablePan = false;
  controls.enableZoom = enableZoom;
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: null };
  controls.minAzimuthAngle = -Math.PI / 4;
  controls.maxAzimuthAngle = Math.PI / 4;
  controls.minPolarAngle = Math.PI * 0.36;
  controls.maxPolarAngle = Math.PI * 0.5;
  controls.target.copy(defaultTarget);
  controls.update();

  // OrbitControls sets touchAction = "none" in connect(); override to pan-y so vertical mobile scroll works natively.
  renderer.domElement.style.touchAction = "pan-y";

  let rafId = 0;
  let clockTimer = 0;
  let isDragging = false;
  let isRendering = false;
  let sceneReady = false;
  let settleFrames = 0;
  const lastCamPos = new THREE.Vector3().copy(camera.position);

  const renderFrame = () => {
    rafId = 0;
    if (disposed) return;

    isRendering = true;
    controls.update();
    renderer.render(scene, camera);
    isRendering = false;

    const moved = camera.position.distanceToSquared(lastCamPos) > 1e-10;
    lastCamPos.copy(camera.position);

    if (isDragging || moved) {
      settleFrames = 0;
      rafId = requestAnimationFrame(renderFrame);
    } else if (settleFrames < 4) {
      settleFrames++;
      rafId = requestAnimationFrame(renderFrame);
    }
  };

  const requestRender = () => {
    if (disposed || rafId || isRendering || !sceneReady) return;
    settleFrames = 0;
    rafId = requestAnimationFrame(renderFrame);
  };

  const onControlStart = () => {
    isDragging = true;
    requestRender();
  };
  const onControlEnd = () => {
    isDragging = false;
    requestRender();
  };
  const onPointerDown = () => {
    container.style.cursor = "grabbing";
  };
  const onPointerUp = () => {
    container.style.cursor = "grab";
  };
  const resetView = () => {
    cancelAnimationFrame(rafId);
    rafId = 0;
    const prevDamping = controls.enableDamping;
    controls.enableDamping = false;
    controls.update();
    controls.target.copy(defaultTarget);
    camera.position.copy(defaultCamPos);
    controls.update();
    controls.enableDamping = prevDamping;
    if (sceneReady) {
      isRendering = true;
      renderer.render(scene, camera);
      isRendering = false;
    }
    lastCamPos.copy(camera.position);
  };

  controls.addEventListener("start", onControlStart);
  controls.addEventListener("change", requestRender);
  controls.addEventListener("end", onControlEnd);
  renderer.domElement.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerUp);
  renderer.domElement.addEventListener("dblclick", resetView);

  // Stage 3: Bake PMREM environment map and dispose temporary RoomEnvironment immediately
  await yieldToMain();
  if (disposed) return null;

  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envTex = pmrem.fromScene(roomEnv, 0.04).texture;
  roomEnv.dispose();
  pmrem.dispose();
  scene.environment = envTex;
  scene.environmentIntensity = 0.9;

  // Stage 4: Create screen textures/materials and draw initial watchface frames
  await yieldToMain();
  if (disposed) return null;

  const screenTextures = [];
  const screenMaterials = [];
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  for (const face of watchFaces) {
    const tex = new THREE.CanvasTexture(face.canvas);
    tex.flipY = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = maxAniso;

    const mat = new THREE.MeshPhysicalMaterial({
      color: 0x000000,
      roughness: 0.03,
      metalness: 0.0,
      ior: 1.52,
      clearcoat: 0.15,
      clearcoatRoughness: 0.04,
      envMapIntensity: 0.12,
      emissive: 0xffffff,
      emissiveMap: tex,
      emissiveIntensity: 1.55,
    });

    screenTextures.push(tex);
    screenMaterials.push(mat);
  }

  const updateClocks = () => {
    const now = new Date();
    let changed = false;
    for (let i = 0; i < watchFaces.length; i++) {
      if (watchFaces[i].render(now)) {
        screenTextures[i].needsUpdate = true;
        changed = true;
      }
    }
    if (changed) requestRender();
  };

  let sampledPoints = [];
  let minRadius = 0.08;
  let maxRadius = 0.9;

  const updateCameraBounds = (width, height) => {
    const aspect = width / height;
    if (viewOffsetX !== 0) {
      camera.setViewOffset(width, height, -width * viewOffsetX, 0, width, height);
    } else {
      camera.clearViewOffset();
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
    renderer.setSize(width, height, false);

    if (sampledPoints.length === 0) return;

    const halfFovY = THREE.MathUtils.degToRad(fovDeg * 0.5);
    const tanY = Math.tan(halfFovY);
    const tanX = tanY * aspect;

    let reqDist = 0.0;
    const rel = new THREE.Vector3();
    for (const pt of sampledPoints) {
      rel.subVectors(pt, defaultTarget);
      const px = Math.abs(rel.dot(camRight));
      const py = Math.abs(rel.dot(camUp));
      const pz = rel.dot(viewDir);
      const dx = pz + px / (fillRatio * tanX);
      const dy = pz + py / (fillRatio * tanY);
      if (dx > reqDist) reqDist = dx;
      if (dy > reqDist) reqDist = dy;
    }

    defaultCamPos.copy(viewDir).multiplyScalar(reqDist).add(defaultTarget);
    minRadius = reqDist * 0.45;
    maxRadius = reqDist * 2.4;
    controls.minDistance = minRadius;
    controls.maxDistance = maxRadius;
  };

  const resize = () => {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const prevDist = defaultCamPos.length();
    updateCameraBounds(width, height);
    if (prevDist > 0 && Math.abs(camera.position.distanceTo(defaultTarget) - prevDist) < 1e-4) {
      resetView();
    } else {
      requestRender();
    }
  };

  const resizeObs = new ResizeObserver(resize);
  resizeObs.observe(container);
  resize();

  updateClocks();

  // Stage 5: Parse pre-fetched Meshopt GLB buffer and build trio
  await yieldToMain();
  if (disposed) return null;

  const trioGroup = new THREE.Group();
  trioGroup.name = "Hero_Trio";

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(glbBuffer, "");
  if (disposed) return null;

  const template = gltf.scene;
  template.updateMatrixWorld(true);
  const singleBox = new THREE.Box3().setFromObject(template);
  const singleCenter = singleBox.getCenter(new THREE.Vector3());
  template.position.sub(singleCenter);
  template.updateMatrixWorld(true);
  applyMatteBlackMaterials(template);

  for (let i = 0; i < TRIO_SPECS.length; i++) {
    const spec = TRIO_SPECS[i];
    const watchWrapper = new THREE.Group();
    watchWrapper.name = spec.name;
    watchWrapper.position.set(...spec.position);
    watchWrapper.quaternion.set(...spec.quaternion);

    const watchClone = template.clone(true);
    watchClone.traverse((obj) => {
      if (obj.isMesh && obj.name === "Watch_Screen") {
        obj.material = screenMaterials[i];
      }
    });
    watchWrapper.add(watchClone);
    trioGroup.add(watchWrapper);
  }

  scene.add(trioGroup);
  trioGroup.updateMatrixWorld(true);

  const trioBox = new THREE.Box3().setFromObject(trioGroup);
  const trioCenter = trioBox.getCenter(new THREE.Vector3());
  trioGroup.position.sub(trioCenter);
  trioGroup.updateMatrixWorld(true);

  sampledPoints = [];
  const tmpV = new THREE.Vector3();
  trioGroup.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry?.attributes?.position) return;
    const posAttr = obj.geometry.attributes.position;
    const step = Math.max(1, Math.floor(posAttr.count / 400));
    for (let vi = 0; vi < posAttr.count; vi += step) {
      tmpV.fromBufferAttribute(posAttr, vi).applyMatrix4(obj.matrixWorld);
      sampledPoints.push(tmpV.clone());
    }
  });

  updateCameraBounds(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight));
  resetView();

  // Stage 6: Pre-compile PBR/clearcoat shaders off the main thread before first render
  await yieldToMain();
  if (disposed) return null;

  await renderer.compileAsync(scene, camera);
  if (disposed) return null;

  // Stage 7: Render initial frame, fade in canvas, and start 1s clock check
  sceneReady = true;
  isRendering = true;
  controls.update();
  renderer.render(scene, camera);
  isRendering = false;
  lastCamPos.copy(camera.position);
  renderer.domElement.style.opacity = "1";

  clockTimer = window.setInterval(updateClocks, 1000);

  const dispose = () => {
    disposed = true;
    cancelAnimationFrame(rafId);
    clearInterval(clockTimer);
    resizeObs.disconnect();
    controls.removeEventListener("start", onControlStart);
    controls.removeEventListener("change", requestRender);
    controls.removeEventListener("end", onControlEnd);
    renderer.domElement.removeEventListener("pointerdown", onPointerDown);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);
    renderer.domElement.removeEventListener("dblclick", resetView);
    controls.dispose();

    const disposedGeos = new Set();
    const disposedMats = new Set();
    trioGroup.traverse((obj) => {
      if (!obj.isMesh) return;
      if (obj.geometry && !disposedGeos.has(obj.geometry)) {
        disposedGeos.add(obj.geometry);
        obj.geometry.dispose();
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m && !disposedMats.has(m)) {
          disposedMats.add(m);
          m.dispose();
        }
      }
    });
    for (const tex of screenTextures) tex.dispose();
    envTex.dispose();
    renderer.dispose();
    if (renderer.domElement.parentNode === container) {
      container.removeChild(renderer.domElement);
    }
  };

  return {
    resetView,
    dispose,
    controls,
    camera,
    scene,
    renderer,
  };
}
