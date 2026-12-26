import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { createPS1PropManager } from "./ps1-props.js";

const DEFAULT_GLB_URL = "/character/alexis_ps1.glb";
const DEFAULT_ANIMATIONS_GLB_URL = "/character/alexis_ps1_animations.glb";
const ANIMATION_ORDER = [
  "Idle",
  "Wave",
  "Thinking",
  "Waiting",
  "ArmSwing",
  "Dashboard",
  "Aha",
  "Notes",
  "Whiteboard",
  "Magic",
  "Talk",
  "Showcase",
  "ShowcaseLeft",
];

function yieldToMain() {
  if ("scheduler" in window && "yield" in window.scheduler) {
    return window.scheduler.yield();
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function scheduleBackground(fn, signal) {
  if (signal?.aborted) return Promise.resolve();
  if ("scheduler" in window && "postTask" in window.scheduler) {
    return window.scheduler
      .postTask(fn, { priority: "background", signal })
      .catch((err) => {
        if (err?.name !== "AbortError") throw err;
      });
  }
  return new Promise((resolve, reject) => {
    const run = () => {
      if (signal?.aborted) {
        resolve();
        return;
      }
      Promise.resolve().then(fn).then(resolve, reject);
    };
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(run, { timeout: 1500 });
      signal?.addEventListener("abort", () => {
        window.cancelIdleCallback(id);
        resolve();
      }, { once: true });
    } else {
      const id = setTimeout(run, 0);
      signal?.addEventListener("abort", () => {
        clearTimeout(id);
        resolve();
      }, { once: true });
    }
  });
}

function waitForFCP(signal) {
  if (signal?.aborted) return Promise.resolve();
  const waitPaint = new Promise((resolve) => {
    if (
      typeof performance !== "undefined" &&
      performance.getEntriesByName?.("first-contentful-paint").length > 0
    ) {
      resolve();
      return;
    }
    let settled = false;
    let observer = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      observer?.disconnect();
      resolve();
    };
    const timer = setTimeout(finish, 1500);
    signal?.addEventListener("abort", finish, { once: true });
    if (typeof PerformanceObserver !== "undefined") {
      try {
        observer = new PerformanceObserver((list) => {
          if (list.getEntriesByName("first-contentful-paint").length > 0) {
            finish();
          }
        });
        observer.observe({ type: "paint", buffered: true });
      } catch {
        // Fallback timeout above handles unsupported paint observation
      }
    } else {
      finish();
    }
  });

  const waitTwoFrames = () =>
    new Promise((resolve) => {
      if (signal?.aborted) {
        resolve();
        return;
      }
      requestAnimationFrame(() => {
        if (signal?.aborted) {
          resolve();
          return;
        }
        requestAnimationFrame(resolve);
      });
    });

  return waitPaint.then(waitTwoFrames);
}

// Authentic PS1 4x4 Bayer ordered dithering + 15-bit RGB555 quantization pass
const PS1_POST_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4( position.xy, 0.0, 1.0 );
  }
`;

const PS1_POST_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uResolution;
  uniform float uDitherEnabled;
  uniform float uDitherStrength;
  uniform float uColorSteps;
  uniform float uExposure;

  varying vec2 vUv;

  float bayer4x4( vec2 p ) {
    int x = int( mod( p.x, 4.0 ) );
    int y = int( mod( p.y, 4.0 ) );
    int index = y * 4 + x;
    if ( index == 0 )  return 0.0 / 16.0;
    if ( index == 1 )  return 8.0 / 16.0;
    if ( index == 2 )  return 2.0 / 16.0;
    if ( index == 3 )  return 10.0 / 16.0;
    if ( index == 4 )  return 12.0 / 16.0;
    if ( index == 5 )  return 4.0 / 16.0;
    if ( index == 6 )  return 14.0 / 16.0;
    if ( index == 7 )  return 6.0 / 16.0;
    if ( index == 8 )  return 3.0 / 16.0;
    if ( index == 9 )  return 11.0 / 16.0;
    if ( index == 10 ) return 1.0 / 16.0;
    if ( index == 11 ) return 9.0 / 16.0;
    if ( index == 12 ) return 15.0 / 16.0;
    if ( index == 13 ) return 7.0 / 16.0;
    if ( index == 14 ) return 13.0 / 16.0;
    return 5.0 / 16.0;
  }

  vec3 linearToSrgb( vec3 c ) {
    vec3 lo = c * 12.92;
    vec3 hi = 1.055 * pow( max( c, vec3( 0.0 ) ), vec3( 1.0 / 2.4 ) ) - 0.055;
    return mix( lo, hi, step( vec3( 0.0031308 ), c ) );
  }

  void main() {
    vec4 texel = texture2D( tDiffuse, vUv );
    if ( texel.a < 0.01 ) {
      gl_FragColor = vec4( 0.0 );
      return;
    }

    // Un-premultiply transparent render target RGB so translucent glow/glass isn't darkened
    vec3 color = ( texel.rgb / max( texel.a, 0.05 ) ) * uExposure;
    // Soft roll-off similar to console display contrast
    color = color / ( color + vec3( 0.22 ) ) * 1.18;
    color = clamp( linearToSrgb( color ), 0.0, 1.0 );

    if ( uDitherEnabled > 0.5 ) {
      vec2 pixCoord = floor( vUv * uResolution );
      float threshold = bayer4x4( pixCoord ) - 0.5;
      // Subtle PS1 ordered dither + 15-bit RGB555 (32 levels per channel)
      color += ( threshold / uColorSteps ) * uDitherStrength;
      color = clamp( color, 0.0, 1.0 );
      color = floor( color * uColorSteps + 0.5 ) / uColorSteps;
    }

    gl_FragColor = vec4( color, texel.a );
  }
`;

function createPS1Material(sourceMat, sharedUniforms) {
  const map = sourceMat?.map || null;
  if (map) {
    map.magFilter = THREE.NearestFilter;
    map.minFilter = THREE.NearestFilter;
    map.generateMipmaps = false;
    map.colorSpace = THREE.SRGBColorSpace;
    map.needsUpdate = true;
  }

  const mat = new THREE.MeshLambertMaterial({
    map,
    color: map ? 0xffffff : sourceMat?.color?.clone() || 0xffffff,
    side: THREE.DoubleSide,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSnapGrid = sharedUniforms.uSnapGrid;
    shader.uniforms.uSnapEnabled = sharedUniforms.uSnapEnabled;
    shader.uniforms.uAffineStrength = sharedUniforms.uAffineStrength;

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
uniform vec2 uSnapGrid;
uniform float uSnapEnabled;
varying vec2 vAffineUv;
varying float vAffineW;`
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
if ( uSnapEnabled > 0.5 ) {
  vec4 ps1Clip = gl_Position;
  float invW = 1.0 / max( abs( ps1Clip.w ), 0.0001 );
  vec3 ndc = ps1Clip.xyz * invW;
  ndc.xy = floor( uSnapGrid * ndc.xy + 0.5 ) / uSnapGrid;
  gl_Position.xyz = ndc * ps1Clip.w;
}
#ifdef USE_MAP
  vAffineUv = vMapUv * gl_Position.w;
  vAffineW = gl_Position.w;
#else
  vAffineUv = vec2( 0.0 );
  vAffineW = 1.0;
#endif`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uAffineStrength;
varying vec2 vAffineUv;
varying float vAffineW;`
      )
      .replace(
        "#include <map_fragment>",
        `#ifdef USE_MAP
  vec2 ps1Uv = mix( vMapUv, vAffineUv / max( vAffineW, 0.0001 ), uAffineStrength );
  vec4 sampledDiffuseColor = texture2D( map, ps1Uv );
  diffuseColor *= sampledDiffuseColor;
#endif`
      );
  };

  mat.customProgramCacheKey = () => "alexis-ps1-lambert-v1";
  return mat;
}

/**
 * Mount the interactive PlayStation 1 low-poly character viewer inside `container`.
 *
 * Returns controller API:
 *   - setAnimation(name)
 *   - setWireframe(enabled)
 *   - setPS1Enabled(enabled)
 *   - setShadowColor(hex)
 *   - resetView()
 *   - getAnimations()
 *   - dispose()
 */
export async function mountPS1Character(container, options = {}) {
  if (!container) {
    throw new Error("mountPS1Character requires a valid DOM container element.");
  }

  const {
    glbUrl = DEFAULT_GLB_URL,
    animationsGlbUrl = DEFAULT_ANIMATIONS_GLB_URL,
    lazyLoadAnimations = true,
    initialAnimation = "Idle",
    pixelHeight = 270,
    snapHeight = 180,
    affineStrength = 0.58,
    ditherStrength = 1.55,
    colorSteps = 31.0,
    ps1Enabled = true,
    wireframe = false,
    enableZoom = true,
    cameraTarget = [0, 0.90, 0],
    cameraPosition = [0.36, 1.18, 4.75],
    minVisibleWidth = 0,
    animationBounds = null,
    onReady,
    onAnimationChange,
    onAnimationLoading,
    onAnimationLoaded,
    onSkinChange,
    restCursor = "grab",
  } = options;

  let disposed = false;
  let paused = false;
  let ps1Active = ps1Enabled;
  let wireframeActive = wireframe;
  const lazyAbort = new AbortController();

  const prefersReducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

  const renderer = new THREE.WebGLRenderer({
    antialias: false,
    alpha: true,
    premultipliedAlpha: true,
    powerPreference: "high-performance",
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.style.display = "block";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  renderer.domElement.style.background = "transparent";
  renderer.domElement.style.imageRendering = ps1Active ? "pixelated" : "auto";
  renderer.domElement.style.touchAction = enableZoom ? "none" : "pan-y";
  renderer.domElement.style.opacity = "0";
  renderer.domElement.style.transition = "opacity 220ms ease";
  container.style.cursor = restCursor;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = null;

  // Classic PS1 character lighting: warm key, crisp teal-cyan rim, gentle hemisphere fill
  const hemi = new THREE.HemisphereLight(0xdcebf2, 0x263238, 0.95);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfff4e4, 2.35);
  keyLight.position.set(2.2, 3.6, 3.0);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x6ff0e2, 1.65);
  rimLight.position.set(-2.6, 2.2, -2.2);
  scene.add(rimLight);

  const fillLight = new THREE.DirectionalLight(0xc8dcf5, 0.65);
  fillLight.position.set(-1.5, 0.8, 2.2);
  scene.add(fillLight);

  // Subtle radial contact shadow disc at y=0
  const shadowCanvas = document.createElement("canvas");
  shadowCanvas.width = 64;
  shadowCanvas.height = 64;
  const sctx = shadowCanvas.getContext("2d");
  const grad = sctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, "rgba(0, 0, 0, 0.55)");
  grad.addColorStop(0.6, "rgba(0, 0, 0, 0.25)");
  grad.addColorStop(1, "rgba(0, 0, 0, 0.0)");
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 64, 64);

  const shadowTex = new THREE.CanvasTexture(shadowCanvas);
  shadowTex.magFilter = THREE.NearestFilter;
  shadowTex.minFilter = THREE.NearestFilter;
  shadowTex.generateMipmaps = false;
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
  });
  const shadowDisc = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), shadowMat);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.002;
  scene.add(shadowDisc);

  // Camera framing full character + side props (e.g., Whiteboard) with clearance above 2-row dock
  const fovDeg = 32;
  const camera = new THREE.PerspectiveCamera(fovDeg, 1, 0.1, 40);
  const defaultTarget = new THREE.Vector3(cameraTarget[0], cameraTarget[1], cameraTarget[2]);
  const defaultCamPos = new THREE.Vector3(cameraPosition[0], cameraPosition[1], cameraPosition[2]);
  let baseOffset = defaultCamPos.clone().sub(defaultTarget);
  let baseDist = baseOffset.length();
  let baseDir = baseOffset.clone().normalize();
  let userOrbited = false;
  let framingOverride = null;
  let currentViewOffsetX = 0;
  let targetViewOffsetX = 0;
  camera.position.copy(defaultCamPos);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.enableZoom = enableZoom;
  controls.minDistance = 1.6;
  controls.maxDistance = 8.5;
  controls.minPolarAngle = Math.PI * 0.12;
  controls.maxPolarAngle = Math.PI * 0.52;
  controls.target.copy(defaultTarget);
  controls.update();

  let currentName = null;
  let isTransitioningFraming = false;
  const targetControlsTarget = defaultTarget.clone();
  const targetCameraPos = defaultCamPos.clone();

  const applyCameraViewOffset = () => {
    if (Math.abs(currentViewOffsetX) < 1e-4) {
      camera.clearViewOffset();
      return;
    }
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    camera.setViewOffset(w, h, currentViewOffsetX * w, 0, w, h);
  };

  const applyFramedCamera = (aspect, animName = null, immediate = true) => {
    const activeTarget = framingOverride?.cameraTarget
      ? new THREE.Vector3(...framingOverride.cameraTarget)
      : defaultTarget;
    const activeCamPos = framingOverride?.cameraPosition
      ? new THREE.Vector3(...framingOverride.cameraPosition)
      : defaultCamPos;
    const activeOffset = activeCamPos.clone().sub(activeTarget);
    const activeDist = activeOffset.length();
    const activeDir = activeDist > 1e-5 ? activeOffset.normalize() : baseDir;
    const activeBoundsMap =
      framingOverride && "animationBounds" in framingOverride
        ? framingOverride.animationBounds
        : animationBounds;
    const activeMinWidth =
      framingOverride && "minVisibleWidth" in framingOverride
        ? framingOverride.minVisibleWidth
        : minVisibleWidth;

    const bounds = activeBoundsMap?.[animName] || activeBoundsMap?.default || null;
    const vFovHalf = THREE.MathUtils.degToRad(fovDeg * 0.5);
    const hTan = Math.max(Math.tan(vFovHalf) * aspect, 0.1);
    let desiredTargetX = activeTarget.x;
    let neededDist = activeDist;

    if (bounds) {
      const spanW = bounds.maxX - bounds.minX;
      neededDist = Math.max(activeDist, (spanW * 0.5) / hTan);
      const actualHalfW = neededDist * hTan;
      desiredTargetX = THREE.MathUtils.clamp(
        activeTarget.x,
        bounds.maxX - actualHalfW,
        bounds.minX + actualHalfW
      );
    } else if (activeMinWidth > 0) {
      neededDist = Math.max(activeDist, (activeMinWidth * 0.5) / hTan);
    }

    const actualHalfW = neededDist * hTan;
    const offsetX = desiredTargetX - activeTarget.x;
    targetViewOffsetX = actualHalfW > 1e-4 ? offsetX / (2 * actualHalfW) : 0;

    // Keep OrbitControls target strictly centered on the character's Y-axis centerline
    targetControlsTarget.set(activeTarget.x, activeTarget.y, activeTarget.z);
    targetCameraPos.copy(targetControlsTarget).addScaledVector(activeDir, neededDist);

    if (immediate) {
      isTransitioningFraming = false;
      controls.target.copy(targetControlsTarget);
      camera.position.copy(targetCameraPos);
      currentViewOffsetX = targetViewOffsetX;
      applyCameraViewOffset();
      controls.update();
    } else {
      isTransitioningFraming = true;
    }
  };

  const setDefaultFraming = ({ cameraTarget: nextTarget, cameraPosition: nextCamPos } = {}, immediate = true) => {
    if (nextTarget) defaultTarget.set(nextTarget[0], nextTarget[1], nextTarget[2]);
    if (nextCamPos) defaultCamPos.set(nextCamPos[0], nextCamPos[1], nextCamPos[2]);
    baseOffset = defaultCamPos.clone().sub(defaultTarget);
    baseDist = baseOffset.length();
    baseDir = baseDist > 1e-5 ? baseOffset.clone().normalize() : new THREE.Vector3(0, 0, 1);
    if (!framingOverride && !userOrbited) {
      applyFramedCamera(camera.aspect, currentName, immediate);
    }
  };

  const setFramingOverride = (override, immediate = false) => {
    framingOverride = override || null;
    userOrbited = false;
    if (override && "showShadow" in override) {
      shadowDisc.visible = Boolean(override.showShadow);
    } else {
      shadowDisc.visible = true;
    }
    if (override && "enableOrbit" in override) {
      controls.enabled = Boolean(override.enableOrbit);
    } else {
      controls.enabled = true;
    }
    applyFramedCamera(camera.aspect, currentName, immediate);
  };

  // Shared PS1 uniforms
  const sharedUniforms = {
    uSnapGrid: { value: new THREE.Vector2(snapHeight * 1.5, snapHeight) },
    uSnapEnabled: { value: ps1Active ? 1.0 : 0.0 },
    uAffineStrength: { value: ps1Active ? affineStrength : 0.0 },
  };

  // Offscreen low-res PS1 render target + post-process Bayer dithering quad
  let rt = new THREE.WebGLRenderTarget(480, pixelHeight, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: true,
    stencilBuffer: false,
  });

  const postScene = new THREE.Scene();
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const postMat = new THREE.ShaderMaterial({
    vertexShader: PS1_POST_VERT,
    fragmentShader: PS1_POST_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      tDiffuse: { value: rt.texture },
      uResolution: { value: new THREE.Vector2(480, pixelHeight) },
      uDitherEnabled: { value: ps1Active ? 1.0 : 0.0 },
      uDitherStrength: { value: ditherStrength },
      uColorSteps: { value: colorSteps },
      uExposure: { value: 1.12 },
    },
  });
  const postQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat);
  postScene.add(postQuad);

  const resize = () => {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const aspect = width / height;

    camera.aspect = aspect;
    camera.updateProjectionMatrix();

    if (framingOverride || ((animationBounds || minVisibleWidth > 0) && !userOrbited)) {
      applyFramedCamera(camera.aspect, currentName, true);
    } else {
      applyCameraViewOffset();
    }

    if (ps1Active) {
      const rtH = pixelHeight;
      const rtW = Math.max(1, Math.round(rtH * aspect));
      if (rt.width !== rtW || rt.height !== rtH) {
        rt.setSize(rtW, rtH);
      }
      renderer.setPixelRatio(1);
      renderer.setSize(rtW, rtH, false);
      postMat.uniforms.uResolution.value.set(rtW, rtH);
      sharedUniforms.uSnapGrid.value.set(Math.round(snapHeight * aspect), snapHeight);
      renderer.domElement.style.imageRendering = "pixelated";
    } else {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(dpr);
      renderer.setSize(width, height, false);
      const fullW = Math.round(width * dpr);
      const fullH = Math.round(height * dpr);
      if (rt.width !== fullW || rt.height !== fullH) {
        rt.setSize(fullW, fullH);
      }
      postMat.uniforms.uResolution.value.set(fullW, fullH);
      sharedUniforms.uSnapGrid.value.set(fullW, fullH);
      renderer.domElement.style.imageRendering = "auto";
    }
  };

  const resizeObs = new ResizeObserver(resize);
  resizeObs.observe(container);
  resize();

  const onPointerDown = () => {
    userOrbited = true;
    isTransitioningFraming = false;
    if (controls.enabled) {
      container.style.cursor = "grabbing";
    }
  };
  const onPointerUp = () => {
    container.style.cursor = restCursor;
  };
  const resetView = () => {
    userOrbited = false;
    applyFramedCamera(camera.aspect, currentName, true);
  };

  renderer.domElement.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerUp);
  renderer.domElement.addEventListener("dblclick", resetView);

  // Load GLB
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(glbUrl);
  if (disposed) return null;

  const modelRoot = gltf.scene;
  const wireMat = new THREE.MeshBasicMaterial({
    color: 0x0b0e12,
    wireframe: true,
    transparent: true,
    opacity: 0.72,
    depthTest: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  // Index live armature bones (tolerating Blender dot names vs sanitized Three.js names)
  const liveBonesByName = new Map();
  const liveBonesSanitized = new Map();
  modelRoot.traverse((obj) => {
    if (!obj.isBone) return;
    liveBonesByName.set(obj.name, obj);
    liveBonesSanitized.set(obj.name.replace(/\./g, ""), obj);
  });
  const resolveLiveBone = (name) =>
    liveBonesByName.get(name) || liveBonesSanitized.get(name.replace(/\./g, "")) || null;

  // Note: Blender -Y front exports to glTF +Z front (standard right-handed Y-up)
  const skinEntries = new Map();
  const primaryEntry = {
    meshes: [],
    wireOverlays: [],
    geometries: new Set(),
    materials: [],
  };
  let meshParent = modelRoot;

  modelRoot.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.frustumCulled = false;

    const srcMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const ps1Mat = createPS1Material(srcMat, sharedUniforms);
    obj.material = ps1Mat;
    primaryEntry.meshes.push(obj);
    primaryEntry.materials.push(ps1Mat);
    if (obj.geometry) primaryEntry.geometries.add(obj.geometry);

    // Build synchronized wireframe SkinnedMesh overlay (shares exact skeleton!)
    if (obj.isSkinnedMesh) {
      if (meshParent === modelRoot && obj.parent) {
        meshParent = obj.parent;
      }
      const wireMesh = new THREE.SkinnedMesh(obj.geometry, wireMat);
      wireMesh.name = `${obj.name}_Wireframe`;
      wireMesh.frustumCulled = false;
      wireMesh.bind(obj.skeleton, obj.bindMatrix);
      wireMesh.visible = wireframeActive;
      wireMesh.renderOrder = 2;
      obj.parent.add(wireMesh);
      primaryEntry.wireOverlays.push(wireMesh);
    }
  });
  skinEntries.set("winter", primaryEntry);

  let currentSkin = "winter";
  let skinRequestToken = 0;

  scene.add(modelRoot);
  modelRoot.updateMatrixWorld(true);

  const propManager = createPS1PropManager({ scene, modelRoot, sharedUniforms });

  // AnimationMixer setup
  const mixer = new THREE.AnimationMixer(modelRoot);
  const actionsMap = new Map();
  let externalLoaded = false;
  let externalLoadPromise = null;

  const registerClip = (clip) => {
    const action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopRepeat, Infinity);
    action.clampWhenFinished = false;
    actionsMap.set(clip.name, action);
    return action;
  };

  for (const clip of gltf.animations) {
    registerClip(clip);
  }

  const syncAvailableAnims = () => {
    const ordered = ANIMATION_ORDER.filter((n) => actionsMap.has(n));
    for (const k of actionsMap.keys()) {
      if (!ordered.includes(k)) ordered.push(k);
    }
    return ordered;
  };
  let availableAnims = syncAvailableAnims();

  const loadExternalAnimations = ({ priority = "low" } = {}) => {
    if (externalLoaded) return Promise.resolve(true);
    if (!animationsGlbUrl || disposed) return Promise.resolve(false);
    if (externalLoadPromise) return externalLoadPromise;

    externalLoadPromise = (async () => {
      try {
        const res = await fetch(animationsGlbUrl, {
          priority,
          signal: lazyAbort.signal,
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} loading animation bundle`);
        }
        const buffer = await res.arrayBuffer();
        if (disposed || lazyAbort.signal.aborted) return false;
        if (priority === "low") {
          await yieldToMain();
          if (disposed || lazyAbort.signal.aborted) return false;
        }
        const animGltf = await loader.parseAsync(buffer, "");
        if (disposed || lazyAbort.signal.aborted) return false;
        const clips = animGltf.animations || [];
        const loadedNames = [];
        for (const clip of clips) {
          registerClip(clip);
          loadedNames.push(clip.name);
        }
        externalLoaded = true;
        availableAnims = syncAvailableAnims();
        onAnimationLoaded?.(loadedNames);
        return true;
      } catch (err) {
        if (err?.name !== "AbortError") {
          console.warn("Failed to lazy-load animation bundle:", err);
        }
        return false;
      } finally {
        externalLoadPromise = null;
      }
    })();

    return externalLoadPromise;
  };

  let currentAction = null;
  let requestedName = null;

  const activateAnimation = (name, nextAction, fadeSec) => {
    if (currentName === name) return true;

    nextAction.reset();
    nextAction.setEffectiveWeight(1);
    nextAction.setEffectiveTimeScale(1);
    nextAction.play();

    if (currentAction) {
      currentAction.crossFadeTo(nextAction, fadeSec, false);
    }
    currentAction = nextAction;
    currentName = name;
    if (animationBounds && !userOrbited) {
      applyFramedCamera(camera.aspect, name, fadeSec === 0);
    }
    propManager.setAnimation(name);
    onAnimationChange?.(name);
    return true;
  };

  const setAnimation = (name, fadeSec = 0.28) => {
    requestedName = name;
    const nextAction = actionsMap.get(name);
    if (nextAction) {
      return activateAnimation(name, nextAction, fadeSec);
    }
    if (animationsGlbUrl && !externalLoaded) {
      onAnimationLoading?.(name);
      loadExternalAnimations({ priority: "high" }).then((ok) => {
        if (!ok || disposed || requestedName !== name) return;
        const loaded = actionsMap.get(name);
        if (loaded) activateAnimation(name, loaded, fadeSec);
      });
      return true;
    }
    return false;
  };

  const startAnim = actionsMap.has(initialAnimation)
    ? initialAnimation
    : availableAnims[0] || null;
  if (startAnim) {
    setAnimation(startAnim, 0);
    // Advance slightly so frame 0 renders a lively relaxed pose immediately
    mixer.update(prefersReducedMotion ? 0.45 : 0.016);
  }

  const setWireframe = (enabled) => {
    wireframeActive = Boolean(enabled);
    for (const [id, entry] of skinEntries.entries()) {
      const show = wireframeActive && id === currentSkin;
      for (const wm of entry.wireOverlays) wm.visible = show;
    }
  };

  const applyVisibleSkin = (skinId) => {
    for (const [id, entry] of skinEntries.entries()) {
      const active = id === skinId;
      for (const m of entry.meshes) m.visible = active;
      for (const wm of entry.wireOverlays) wm.visible = active && wireframeActive;
    }
    currentSkin = skinId;
    onSkinChange?.(skinId);
    renderNow();
  };

  const loadSkinEntry = async (skinId, skinGlbUrl) => {
    if (skinEntries.has(skinId)) return skinEntries.get(skinId);
    const skinGltf = await loader.loadAsync(skinGlbUrl);
    if (disposed) return null;

    const entry = {
      meshes: [],
      wireOverlays: [],
      geometries: new Set(),
      materials: [],
    };
    const skinMeshes = [];
    skinGltf.scene.traverse((obj) => {
      if (obj.isSkinnedMesh) skinMeshes.push(obj);
    });

    for (const obj of skinMeshes) {
      const srcMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      const ps1Mat = createPS1Material(srcMat, sharedUniforms);
      obj.material = ps1Mat;
      obj.frustumCulled = false;

      const remappedBones = obj.skeleton.bones.map((b) => {
        const liveBone = resolveLiveBone(b.name);
        if (!liveBone) {
          console.warn(`[ps1-character] Missing live bone for skin "${skinId}":`, b.name);
        }
        return liveBone || b;
      });
      const remappedSkeleton = new THREE.Skeleton(
        remappedBones,
        obj.skeleton.boneInverses.map((inv) => inv.clone())
      );

      meshParent.add(obj);
      obj.bind(remappedSkeleton, obj.bindMatrix.clone());
      obj.visible = false;

      const wireMesh = new THREE.SkinnedMesh(obj.geometry, wireMat);
      wireMesh.name = `${obj.name}_Wireframe`;
      wireMesh.frustumCulled = false;
      wireMesh.bind(remappedSkeleton, obj.bindMatrix.clone());
      wireMesh.visible = false;
      wireMesh.renderOrder = 2;
      meshParent.add(wireMesh);

      entry.meshes.push(obj);
      entry.wireOverlays.push(wireMesh);
      entry.materials.push(ps1Mat);
      if (obj.geometry) entry.geometries.add(obj.geometry);
    }

    skinEntries.set(skinId, entry);
    return entry;
  };

  const setSkin = async (skinId, skinGlbUrl) => {
    if (disposed || !skinId) return false;
    if (skinId === currentSkin && skinEntries.has(skinId)) return true;
    const myToken = ++skinRequestToken;
    if (skinEntries.has(skinId)) {
      applyVisibleSkin(skinId);
      return true;
    }
    if (!skinGlbUrl) return false;
    const entry = await loadSkinEntry(skinId, skinGlbUrl);
    if (!entry || disposed || myToken !== skinRequestToken) return false;
    applyVisibleSkin(skinId);
    return true;
  };

  const setRestCursor = (cursor) => {
    container.style.cursor = cursor;
  };

  const setPS1Enabled = (enabled) => {
    ps1Active = Boolean(enabled);
    sharedUniforms.uSnapEnabled.value = ps1Active ? 1.0 : 0.0;
    sharedUniforms.uAffineStrength.value = ps1Active ? affineStrength : 0.0;
    postMat.uniforms.uDitherEnabled.value = ps1Active ? 1.0 : 0.0;
    resize();
  };

  // Render loop
  const clock = new THREE.Clock();
  let rafId = 0;

  const tick = () => {
    if (disposed || paused) return;
    rafId = requestAnimationFrame(tick);

    const dt = Math.min(clock.getDelta(), 0.05);
    if (!prefersReducedMotion) {
      mixer.update(dt);
    } else if (currentAction) {
      // Allow subtle slow breathing motion when user explicitly selects animations
      mixer.update(dt * 0.25);
    }

    modelRoot.updateMatrixWorld(true);
    propManager.update(
      dt,
      clock.elapsedTime,
      currentAction ? currentAction.time : 0,
      currentAction ? currentAction.getClip().duration : 1
    );

    if (isTransitioningFraming && !userOrbited) {
      const alpha = 1 - Math.exp(-7 * dt);
      controls.target.lerp(targetControlsTarget, alpha);
      camera.position.lerp(targetCameraPos, alpha);
      currentViewOffsetX += (targetViewOffsetX - currentViewOffsetX) * alpha;
      applyCameraViewOffset();
      if (
        controls.target.distanceToSquared(targetControlsTarget) < 1e-5 &&
        camera.position.distanceToSquared(targetCameraPos) < 1e-5 &&
        Math.abs(currentViewOffsetX - targetViewOffsetX) < 1e-4
      ) {
        controls.target.copy(targetControlsTarget);
        camera.position.copy(targetCameraPos);
        currentViewOffsetX = targetViewOffsetX;
        applyCameraViewOffset();
        isTransitioningFraming = false;
      }
    }

    controls.update();

    if (ps1Active) {
      renderer.setRenderTarget(rt);
      renderer.clear(true, true, false);
      renderer.render(scene, camera);

      renderer.setRenderTarget(null);
      renderer.clear(true, true, false);
      renderer.render(postScene, postCam);
    } else {
      renderer.setRenderTarget(null);
      renderer.clear(true, true, false);
      renderer.render(scene, camera);
    }
  };

  const renderNow = () => {
    if (disposed) return;
    modelRoot.updateMatrixWorld(true);
    controls.update();
    if (ps1Active) {
      renderer.setRenderTarget(rt);
      renderer.clear(true, true, false);
      renderer.render(scene, camera);

      renderer.setRenderTarget(null);
      renderer.clear(true, true, false);
      renderer.render(postScene, postCam);
    } else {
      renderer.setRenderTarget(null);
      renderer.clear(true, true, false);
      renderer.render(scene, camera);
    }
  };

  const setPaused = (nextPaused) => {
    const shouldPause = Boolean(nextPaused);
    if (paused === shouldPause || disposed) return;
    paused = shouldPause;
    if (paused) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    } else {
      clock.getDelta();
      tick();
    }
  };

  // First frame fade-in
  tick();
  renderer.domElement.style.opacity = "1";

  onReady?.({
    animations: availableAnims,
    currentAnimation: currentName,
  });

  // Nonblocking background prefetch of remaining animations strictly after FCP
  if (lazyLoadAnimations && animationsGlbUrl) {
    waitForFCP(lazyAbort.signal).then(() => {
      if (disposed || lazyAbort.signal.aborted || externalLoaded) return;
      scheduleBackground(() => loadExternalAnimations({ priority: "low" }), lazyAbort.signal);
    });
  }

  const dispose = () => {
    disposed = true;
    lazyAbort.abort();
    cancelAnimationFrame(rafId);
    resizeObs.disconnect();
    renderer.domElement.removeEventListener("pointerdown", onPointerDown);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);
    renderer.domElement.removeEventListener("dblclick", resetView);
    controls.dispose();
    mixer.stopAllAction();
    propManager.dispose();

    const geos = new Set();
    const textures = new Set();
    for (const entry of skinEntries.values()) {
      for (const g of entry.geometries) {
        if (!geos.has(g)) {
          geos.add(g);
          g.dispose();
        }
      }
      for (const m of entry.materials) {
        if (m.map && !textures.has(m.map)) {
          textures.add(m.map);
          m.map.dispose();
        }
        m.dispose();
      }
    }
    wireMat.dispose();
    shadowDisc.geometry.dispose();
    shadowTex.dispose();
    shadowMat.dispose();
    postQuad.geometry.dispose();
    postMat.dispose();
    rt.dispose();
    renderer.dispose();

    if (renderer.domElement.parentNode === container) {
      container.removeChild(renderer.domElement);
    }
  };

  return {
    setAnimation,
    loadAnimations: () => loadExternalAnimations({ priority: "high" }),
    isAnimationLoaded: (name) => actionsMap.has(name),
    setFramingOverride,
    setDefaultFraming,
    forceResize: resize,
    renderNow,
    getCurrentAnimation: () => currentName,
    setWireframe,
    setPS1Enabled,
    setSkin,
    getSkin: () => currentSkin,
    setRestCursor,
    setPaused,
    resetView,
    getAnimations: () => [...availableAnims],
    dispose,
    scene,
    camera,
    controls,
    renderer,
  };
}
