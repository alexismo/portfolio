import * as THREE from "three";

/**
 * Create shared uniforms controlling PS1 clip-space vertex snapping and
 * affine texture warping across materials rendered in the same pass.
 */
export function createPS1Uniforms({
  snapHeight = 180,
  aspect = 1.5,
  affineStrength = 0.58,
  enabled = true,
} = {}) {
  return {
    uSnapGrid: {
      value: new THREE.Vector2(Math.round(snapHeight * aspect), snapHeight),
    },
    uSnapEnabled: { value: enabled ? 1.0 : 0.0 },
    uAffineStrength: { value: enabled ? affineStrength : 0.0 },
  };
}

/**
 * Create a PS1-styled MeshLambertMaterial with nearest-neighbor unfiltered
 * textures, clip-space vertex jitter, and affine UV warping.
 */
export function createPS1Material(sourceMat, sharedUniforms, options = {}) {
  if (typeof sharedUniforms?.createMaterial === "function") {
    return sharedUniforms.createMaterial(sourceMat, options);
  }
  const rawMap = options.map !== undefined ? options.map : sourceMat?.map || null;
  const map = rawMap?.isTexture ? rawMap : null;
  if (map) {
    map.magFilter = THREE.NearestFilter;
    map.minFilter = THREE.NearestFilter;
    map.generateMipmaps = false;
    map.colorSpace = THREE.SRGBColorSpace;
    map.needsUpdate = true;
  }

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
  const emissiveMap = rawEmissiveMap?.isTexture ? rawEmissiveMap : null;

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
      emissiveMap.magFilter = THREE.NearestFilter;
      emissiveMap.minFilter = THREE.NearestFilter;
      emissiveMap.generateMipmaps = false;
      emissiveMap.colorSpace = THREE.SRGBColorSpace;
      emissiveMap.needsUpdate = true;
      matOptions.emissiveMap = emissiveMap;
    }
  }

  if (options.depthWrite !== undefined) {
    matOptions.depthWrite = options.depthWrite;
  }

  const mat = new THREE.MeshLambertMaterial(matOptions);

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
if ( uSnapEnabled > 0.5 && gl_Position.w > 0.25 ) {
  vec2 ndc = gl_Position.xy / gl_Position.w;
  ndc = floor( uSnapGrid * ndc + 0.5 ) / uSnapGrid;
  gl_Position.xy = ndc * gl_Position.w;
}
#ifdef USE_MAP
  float safeAffineW = max( gl_Position.w, 0.25 );
  vAffineUv = vMapUv * safeAffineW;
  vAffineW = safeAffineW;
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
  vec2 ps1Uv = mix( vMapUv, vAffineUv / max( vAffineW, 0.25 ), uAffineStrength );
  vec4 sampledDiffuseColor = texture2D( map, ps1Uv );
  diffuseColor *= sampledDiffuseColor;
#endif`
      );
  };

  const cacheFlags = `${fog ? "f1" : "f0"}-${vertexColors ? "v1" : "v0"}`;
  mat.customProgramCacheKey = () => `alexis-ps1-lambert-v3-${cacheFlags}`;
  return mat;
}
