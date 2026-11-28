import * as THREE from 'three';
import { MAT } from './glyphs';

/**
 * The scene is not drawn in colour. Each surface writes four numbers per
 * pixel into a small buffer (one pixel per character cell):
 *   r = brightness, g = material id, b = extra (grass lean or floor motif),
 *   a = warm light from nearby lanterns.
 * The ASCII pass turns those into coloured glyphs.
 */

export const MAX_LAMPS = 6;

export const shared = {
  uTime: { value: 0 },
  uSun: { value: new THREE.Vector3(-0.5, 0.75, 0.35).normalize() },
  uPlayer: { value: new THREE.Vector3() },
  uLamps: { value: Array.from({ length: MAX_LAMPS }, () => new THREE.Vector3(0, -999, 0)) },
};

const vertex = /* glsl */ `
uniform float uTime;
uniform float uMat;
uniform vec3 uPlayer;
varying vec3 vN;
varying vec3 vW;
varying float vLean;

void main() {
  vec4 p = vec4(position, 1.0);
  vec3 nrm = normal;
  #ifdef USE_INSTANCING
    p = instanceMatrix * p;
    nrm = mat3(instanceMatrix) * nrm;
  #endif
  vec4 w = modelMatrix * p;
  vLean = 0.0;

  if (uMat == ${MAT.grass.toFixed(1)}) {
    // Harmattan wind: two travelling waves, biased toward +x.
    float h = position.y * position.y;
    float wind = 0.5 * sin(w.x * 0.33 + uTime * 1.7) + 0.5 * sin(w.z * 0.21 - uTime * 1.1 + w.x * 0.1);
    float sway = (wind * 0.55 + 0.3) * h;
    // Blades part around the player.
    vec2 d = w.xz - uPlayer.xz;
    float pd = max(length(d), 0.001);
    float push = smoothstep(1.8, 0.0, pd) * h;
    vec2 off = vec2(sway, 0.0) + d / pd * push * 0.9;
    w.xz += off;
    w.y -= push * 0.3;
    vLean = off.x;
  }

  vN = normalize(mat3(modelMatrix) * nrm);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const fragment = /* glsl */ `
uniform float uTime;
uniform float uMat;
uniform vec3 uSun;
uniform vec3 uLamps[${MAX_LAMPS}];
uniform float uEmissive;
uniform float uMotif;
varying vec3 vN;
varying vec3 vW;
varying float vLean;

void main() {
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  float diff = max(dot(n, uSun), 0.0);
  float hemi = 0.5 + 0.5 * n.y;
  float lum = 0.12 + 0.6 * diff + 0.18 * hemi;

  float warm = 0.0;
  for (int i = 0; i < ${MAX_LAMPS}; i++) {
    float d = distance(vW, uLamps[i]);
    warm += 1.0 / (1.0 + d * d * 0.06);
  }
  warm = clamp(warm, 0.0, 1.0);
  lum += warm * 0.35;

  float dist = distance(vW, cameraPosition);
  lum *= mix(0.3, 1.0, smoothstep(80.0, 30.0, dist));

  float extra = 0.5;
  if (uMat == ${MAT.grass.toFixed(1)}) {
    extra = clamp(0.5 + vLean * 0.9, 0.0, 1.0);
  } else if (uMat == ${MAT.ground.toFixed(1)} && uMotif > 0.5) {
    // Mudcloth-style nested diamonds, laid in world space.
    vec2 t = fract(vW.xz / 5.0) - 0.5;
    float dd = abs(t.x) + abs(t.y);
    extra = step(abs(fract(dd * 3.0) - 0.5), 0.14);
  } else if (uMat == ${MAT.ground.toFixed(1)}) {
    extra = 0.0;
  }

  if (uEmissive > 0.0) {
    lum = uEmissive * (0.85 + 0.15 * sin(uTime * 3.0 + vW.x));
    warm = 1.0;
  }

  gl_FragColor = vec4(clamp(lum, 0.0, 1.0), uMat / 255.0, extra, warm);
}
`;

export function glyphMaterial(mat: number, opts: { emissive?: number; side?: THREE.Side; motif?: boolean } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uMat: { value: mat },
      uEmissive: { value: opts.emissive ?? 0 },
      uMotif: { value: opts.motif ? 1 : 0 },
    },
    vertexShader: vertex,
    fragmentShader: fragment,
    side: opts.side ?? THREE.FrontSide,
    blending: THREE.NoBlending,
  });
}

const dustVertex = /* glsl */ `
uniform float uTime;
uniform vec3 uPlayer;
varying float vFade;
void main() {
  // Dust drifts with the wind and wraps around the player.
  vec3 p = position + vec3(uTime * 3.0, sin(uTime + position.x) * 0.3, uTime * 0.6);
  vec3 rel = mod(p - uPlayer + 40.0, 80.0) - 40.0;
  vec3 w = uPlayer + rel;
  vFade = smoothstep(40.0, 10.0, length(rel.xz));
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  gl_PointSize = 1.0;
}
`;

const dustFragment = /* glsl */ `
uniform float uMat;
varying float vFade;
void main() {
  if (vFade < 0.05) discard;
  gl_FragColor = vec4(0.35 + 0.5 * vFade, uMat / 255.0, 0.5, 0.0);
}
`;

export function dustMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, uMat: { value: MAT.dust } },
    vertexShader: dustVertex,
    fragmentShader: dustFragment,
    blending: THREE.NoBlending,
  });
}
