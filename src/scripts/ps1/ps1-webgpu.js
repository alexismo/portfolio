import * as THREE from "three/webgpu";
import {
  MeshLambertNodeMaterial,
  PostProcessing,
} from "three/webgpu";
import {
  uniform,
  texture,
  pass,
  Fn,
  vec2,
  vec3,
  vec4,
  float,
  floor,
  mod,
  clamp,
  mix,
  max,
  pow,
  step,
  select,
  screenUV,
} from "three/tsl";

const textureNodeCache = new WeakMap();
const WHITE_COLOR = new THREE.Color(0xffffff);

export function getPS1TextureNode(tex) {
  if (!tex?.isTexture) return null;
  let node = textureNodeCache.get(tex);
  if (!node) {
    node = texture(tex);
    textureNodeCache.set(tex, node);
  }
  return node;
}

export function createPS1Material(sourceMat, sharedUniforms, options = {}) {
  return sharedUniforms.createMaterial(sourceMat, options);
}

function configurePS1Texture(tex) {
  if (!tex?.isTexture) return null;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  if (tex.matrixAutoUpdate) tex.updateMatrix();
  tex.needsUpdate = true;
  return tex;
}

// Branchless exact 4x4 Bayer ordered-dither threshold in [0, 15/16]
const bayer2TSL = Fn(([p]) => {
  const x = mod(floor(p.x), float(2.0));
  const y = mod(floor(p.y), float(2.0));
  return mod(x.mul(2.0).add(y.mul(3.0)), float(4.0));
});

const bayer4x4TSL = Fn(([p]) => {
  const p4 = vec2(mod(floor(p.x), float(4.0)), mod(floor(p.y), float(4.0)));
  return bayer2TSL(p4.mul(0.5)).add(bayer2TSL(p4).mul(4.0)).div(16.0);
});

const linearToSrgbTSL = Fn(([c]) => {
  const lo = c.mul(12.92);
  const hi = pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)).mul(1.055).sub(0.055);
  return mix(lo, hi, step(vec3(0.0031308), c));
});

/**
 * WebGPU/TSL PS1 Lambert Node Material: preserves full SkinnedMesh, Morph,
 * and InstancedMesh vertex transforms from super.setupPosition(builder), then
 * applies clip-space vertex snapping to the PS1 virtual grid.
 */
class PS1LambertNodeMaterial extends MeshLambertNodeMaterial {
  constructor(parameters = {}, sharedUniforms = null) {
    super(parameters);
    this._ps1Uniforms = sharedUniforms;
  }

  setupPosition(builder) {
    const mvp = super.setupPosition(builder);
    const u = this._ps1Uniforms;
    if (!u) return mvp;

    const safeW = max(mvp.w, float(0.25));
    const ndc = mvp.xy.div(safeW);
    const grid = max(u.uSnapGrid, vec2(1.0));
    const snappedNdc = floor(ndc.mul(grid).add(0.5)).div(grid);
    const snapWeight = step(float(0.5), u.uSnapEnabled).mul(
      step(float(0.25), mvp.w)
    );
    const snappedXy = mix(mvp.xy, snappedNdc.mul(mvp.w), snapWeight);
    const snapped = vec4(snappedXy.x, snappedXy.y, mvp.z, mvp.w);
    builder.context.mvp = snapped;
    return snapped;
  }
}

/**
 * Create shared TSL uniforms + material factory for the WebGPU PS1 renderer.
 * Exposes `.createMaterial(sourceMat, options)` so `createPS1Material()`
 * delegates seamlessly without importing `three/webgpu` on non-game pages.
 */
export function createPS1WebGPUUniforms({
  snapHeight = 180,
  aspect = 1.5,
  affineStrength = 0.58,
  enabled = true,
} = {}) {
  const uSnapGrid = uniform(
    new THREE.Vector2(Math.round(snapHeight * aspect), snapHeight)
  );
  const uSnapEnabled = uniform(enabled ? 1.0 : 0.0);
  const uAffineStrength = uniform(enabled ? affineStrength : 0.0);

  const shared = {
    isWebGPU: true,
    uSnapGrid,
    uSnapEnabled,
    uAffineStrength,
  };

  shared.createMaterial = (sourceMat, options = {}) => {
    const rawMap = options.map !== undefined ? options.map : sourceMat?.map || null;
    const map = configurePS1Texture(rawMap);

    const side = options.side !== undefined ? options.side : THREE.DoubleSide;
    const vertexColors = Boolean(options.vertexColors);
    const fog = options.fog !== undefined ? Boolean(options.fog) : true;
    const transparent = Boolean(options.transparent);
    const opacity = options.opacity !== undefined ? options.opacity : 1;

    const baseColor =
      options.color !== undefined
        ? new THREE.Color(options.color)
        : map
          ? new THREE.Color(0xffffff)
          : sourceMat?.color?.clone() || new THREE.Color(0xffffff);

    const matOptions = {
      map,
      color: baseColor,
      side,
      vertexColors,
      fog,
      transparent,
      opacity,
    };

    const rawEmissiveMap =
      options.emissiveMap !== undefined
        ? options.emissiveMap
        : sourceMat?.emissiveMap || null;
    const emissiveMap = configurePS1Texture(rawEmissiveMap);

    if (options.emissive !== undefined || sourceMat?.emissive) {
      matOptions.emissive =
        options.emissive !== undefined
          ? new THREE.Color(options.emissive)
          : sourceMat.emissive.clone();
      if (options.emissiveIntensity !== undefined) {
        matOptions.emissiveIntensity = options.emissiveIntensity;
      } else if (sourceMat?.emissiveIntensity !== undefined) {
        matOptions.emissiveIntensity = sourceMat.emissiveIntensity;
      }
      if (emissiveMap) {
        matOptions.emissiveMap = emissiveMap;
      }
    }

    if (options.depthWrite !== undefined) {
      matOptions.depthWrite = options.depthWrite;
    }

    if (options.alphaTest !== undefined) {
      matOptions.alphaTest = options.alphaTest;
    }

    const mat = new PS1LambertNodeMaterial(matOptions, shared);

    if (map) {
      const texNode = getPS1TextureNode(map);
      mat.colorNode = baseColor.equals(WHITE_COLOR)
        ? texNode
        : vec4(uniform(mat.color).mul(texNode.rgb), texNode.a);
    }

    if (emissiveMap && matOptions.emissive) {
      const emissiveTexNode = getPS1TextureNode(emissiveMap);
      const emissiveScaled = matOptions.emissive
        .clone()
        .multiplyScalar(matOptions.emissiveIntensity ?? 1);
      mat.emissiveNode = uniform(emissiveScaled).mul(emissiveTexNode.rgb);
    }

    return mat;
  };

  return shared;
}

/**
 * WebGPU PostProcessing pass matching `ps1-post.js`:
 * console roll-off -> linear-to-sRGB -> 4x4 Bayer ordered dither -> RGB555 quantization.
 */
export function createPS1WebGPUPost(
  renderer,
  scene,
  camera,
  {
    width = 384,
    height = 256,
    ditherEnabled = true,
    ditherStrength = 1.55,
    colorSteps = 31.0,
    exposure = 1.08,
  } = {}
) {
  const uResolution = uniform(new THREE.Vector2(width, height));
  const uDitherEnabled = uniform(ditherEnabled ? 1.0 : 0.0);
  const uDitherStrength = uniform(ditherStrength);
  const uColorSteps = uniform(colorSteps);
  const uExposure = uniform(exposure);

  const scenePass = pass(scene, camera);
  const sceneTexNode = scenePass.getTextureNode("output");

  const ps1PostNode = Fn(() => {
    const texel = sceneTexNode;
    let color = max(texel.rgb, vec3(0.0)).mul(uExposure);
    color = color.div(color.add(vec3(0.22))).mul(1.18);
    color = clamp(linearToSrgbTSL(color), vec3(0.0), vec3(1.0));

    const pixCoord = floor(screenUV.mul(uResolution));
    const threshold = bayer4x4TSL(pixCoord).sub(0.5);
    const dithered = clamp(
      color.add(threshold.div(uColorSteps).mul(uDitherStrength)),
      vec3(0.0),
      vec3(1.0)
    );
    const quantized = floor(dithered.mul(uColorSteps).add(0.5)).div(uColorSteps);
    const outRgb = select(uDitherEnabled.greaterThan(0.5), quantized, color);
    return vec4(outRgb, float(1.0));
  });

  const postProcessing = new PostProcessing(renderer, ps1PostNode());
  postProcessing.outputColorTransform = false;

  return {
    postProcessing,
    scenePass,
    uniforms: {
      uResolution,
      uDitherEnabled,
      uDitherStrength,
      uColorSteps,
      uExposure,
    },
    dispose: () => {
      scenePass.dispose?.();
    },
  };
}
