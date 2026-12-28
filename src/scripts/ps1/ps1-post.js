import * as THREE from "three";

// Authentic PS1 4x4 Bayer ordered dithering + 15-bit RGB555 quantization pass
export const PS1_POST_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4( position.xy, 0.0, 1.0 );
  }
`;

export const PS1_POST_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uResolution;
  uniform float uDitherEnabled;
  uniform float uDitherStrength;
  uniform float uColorSteps;
  uniform float uExposure;
  uniform float uOpaque;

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
    vec3 color;
    float outAlpha = 1.0;

    if ( uOpaque >= 0.5 ) {
      color = texel.rgb * uExposure;
    } else {
      if ( texel.a < 0.01 ) {
        gl_FragColor = vec4( 0.0 );
        return;
      }
      // Un-premultiply transparent render target RGB so translucent glow/glass isn't darkened
      color = ( texel.rgb / max( texel.a, 0.05 ) ) * uExposure;
      outAlpha = texel.a;
    }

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

    gl_FragColor = vec4( color, outAlpha );
  }
`;

export function createPS1PostMaterial({
  texture,
  width = 480,
  height = 270,
  ditherEnabled = true,
  ditherStrength = 1.55,
  colorSteps = 31.0,
  exposure = 1.12,
  opaque = false,
} = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: PS1_POST_VERT,
    fragmentShader: PS1_POST_FRAG,
    transparent: !opaque,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      tDiffuse: { value: texture },
      uResolution: { value: new THREE.Vector2(width, height) },
      uDitherEnabled: { value: ditherEnabled ? 1.0 : 0.0 },
      uDitherStrength: { value: ditherStrength },
      uColorSteps: { value: colorSteps },
      uExposure: { value: exposure },
      uOpaque: { value: opaque ? 1.0 : 0.0 },
    },
  });
}
