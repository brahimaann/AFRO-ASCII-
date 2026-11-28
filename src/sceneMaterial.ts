import * as THREE from 'three';
import { MAT } from './glyphs';

/**
 * The scene is not drawn in colour. Each surface writes four numbers per
 * pixel into a small buffer (one pixel per character cell):
 *   r = brightness, g = material id, b = extra (grass lean or floor motif),
 *   a = warm light from nearby lanterns.
 * The ASCII pass turns those into coloured glyphs.
 *
 * Lighting follows a three-tier value hierarchy: dark ground, mid-value
 * architecture, bright hero. A cool moon casts real shadows, amber lamps
 * pool light with quadratic falloff, and the hero carries a rim light.
 */

export const MAX_LAMPS = 8;

export const shared = {
  uTime: { value: 0 },
  uMoon: { value: new THREE.Vector3(-0.6, 0.65, 0.45).normalize() },
  uPlayer: { value: new THREE.Vector3() },
  uLamps: { value: Array.from({ length: MAX_LAMPS }, () => new THREE.Vector3(0, -999, 0)) },
  uShadowMap: { value: null as THREE.Texture | null },
  uShadowMatrix: { value: new THREE.Matrix4() },
};

/** Value ceiling per tier: terrain stays in the lower part of the ramp. */
const TIER: Record<number, number> = {
  [MAT.ground]: 0.38,
  [MAT.grass]: 0.5,
  [MAT.dust]: 0.6,
};

const vertex = /* glsl */ `
uniform float uTime;
uniform float uMat;
uniform vec3 uPlayer;
uniform mat4 uShadowMatrix;
varying vec3 vN;
varying vec3 vW;
varying float vLean;
varying vec4 vShadow;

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
  vShadow = uShadowMatrix * w;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const fragment = /* glsl */ `
uniform float uTime;
uniform float uMat;
uniform vec3 uMoon;
uniform vec3 uPlayer;
uniform vec3 uLamps[${MAX_LAMPS}];
uniform float uEmissive;
uniform float uMotif;
uniform float uRim;
uniform float uTier;
uniform sampler2D uShadowMap;
varying vec3 vN;
varying vec3 vW;
varying float vLean;
varying vec4 vShadow;

float shadowAt(vec4 sc) {
  vec3 c = sc.xyz / sc.w * 0.5 + 0.5;
  if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return 1.0;
  // 3x3 PCF for a soft edge.
  float lit = 0.0;
  vec2 texel = vec2(1.0 / 2048.0);
  for (int x = -1; x <= 1; x++) {
    for (int y = -1; y <= 1; y++) {
      float d = texture2D(uShadowMap, c.xy + vec2(float(x), float(y)) * texel).r;
      lit += c.z - 0.0015 > d ? 0.0 : 1.0;
    }
  }
  return lit / 9.0;
}

void main() {
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  vec3 view = normalize(cameraPosition - vW);

  // Deep-indigo ambient (low), cool moon key light with shadows.
  float ambient = 0.14 + 0.08 * (0.5 + 0.5 * n.y);
  float moon = max(dot(n, uMoon), 0.0) * shadowAt(vShadow);
  float lum = ambient + 0.7 * moon;

  // Amber lamps with quadratic falloff.
  float warm = 0.0;
  for (int i = 0; i < ${MAX_LAMPS}; i++) {
    vec3 l = uLamps[i] - vW;
    float d2 = dot(l, l);
    float facing = 0.35 + 0.65 * max(dot(n, normalize(l)), 0.0);
    warm += facing * 6.0 / (1.0 + d2);
  }
  warm = clamp(warm, 0.0, 1.0);
  lum += warm * 0.55;

  // A faint light carried by the hero keeps him readable at night.
  float pd = distance(vW, uPlayer + vec3(0.0, 1.5, 0.0));
  lum += 0.12 / (1.0 + pd * pd * 0.25);

  // Fresnel rim on the hero: bright silhouette against dark ground.
  if (uRim > 0.0) {
    float rim = pow(1.0 - max(dot(n, view), 0.0), 2.5);
    lum = max(lum, 0.45) + rim * uRim;
  }

  // Grass catches a little extra sky light so the wind stays visible at night.
  if (uMat == ${MAT.grass.toFixed(1)}) lum += 0.12;
  lum = min(lum, uTier);

  float extra = 0.5;
  if (uMat == ${MAT.grass.toFixed(1)}) {
    extra = clamp(0.5 + vLean * 0.9, 0.0, 1.0);
  } else if (uMat == ${MAT.ground.toFixed(1)}) {
    extra = 0.0;
    if (uMotif > 0.5) {
      // Mudcloth-style nested diamonds, laid in world space.
      vec2 t = fract(vW.xz / 5.0) - 0.5;
      float dd = abs(t.x) + abs(t.y);
      extra = step(abs(fract(dd * 3.0) - 0.5), 0.14);
    }
  }

  if (uEmissive > 0.0) {
    lum = uEmissive * (0.85 + 0.15 * sin(uTime * 3.0 + vW.x));
    warm = 1.0;
  }

  float fog = smoothstep(140.0, 60.0, distance(vW, cameraPosition));
  lum *= mix(0.35, 1.0, fog);

  gl_FragColor = vec4(clamp(lum, 0.0, 1.0), uMat / 255.0, extra, warm);
}
`;

export function glyphMaterial(
  mat: number,
  opts: { emissive?: number; side?: THREE.Side; motif?: boolean; rim?: number } = {},
) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uMat: { value: mat },
      uEmissive: { value: opts.emissive ?? 0 },
      uMotif: { value: opts.motif ? 1 : 0 },
      uRim: { value: opts.rim ?? 0 },
      uTier: { value: TIER[mat] ?? 1 },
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
  // Ochre dust drifts with the wind and wraps around the player.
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
  gl_FragColor = vec4(0.3 + 0.3 * vFade, uMat / 255.0, 0.5, 0.0);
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

/**
 * Moonlight shadow map: an orthographic camera that follows the player and
 * renders scene depth into a depth texture each frame.
 */
export class MoonShadow {
  readonly camera = new THREE.OrthographicCamera(-45, 45, 45, -45, 1, 200);
  readonly target: THREE.WebGLRenderTarget;
  private readonly depthMaterial = new THREE.MeshBasicMaterial({ colorWrite: false });

  constructor() {
    this.target = new THREE.WebGLRenderTarget(2048, 2048, {
      depthTexture: new THREE.DepthTexture(2048, 2048, THREE.UnsignedIntType),
      depthBuffer: true,
    });
    shared.uShadowMap.value = this.target.depthTexture;
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, focus: THREE.Vector3, hidden: THREE.Object3D[]) {
    const dir = shared.uMoon.value;
    this.camera.position.copy(focus).addScaledVector(dir, 100);
    this.camera.lookAt(focus);
    this.camera.updateMatrixWorld();
    this.camera.updateProjectionMatrix();
    shared.uShadowMatrix.value.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);

    hidden.forEach((o) => (o.visible = false));
    scene.overrideMaterial = this.depthMaterial;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, this.camera);
    scene.overrideMaterial = null;
    hidden.forEach((o) => (o.visible = true));
  }
}
