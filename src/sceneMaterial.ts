import * as THREE from 'three';
import { MAT } from './glyphs';

/**
 * The scene is not drawn in colour. Each surface writes two small buffers
 * (2x the character grid, GLSL3 multiple render targets):
 *   buffer 0 (RGBA8):   r = brightness, g = material id, b = extra (grass
 *                       lean or floor motif), a = how much lamp light lands here
 *   buffer 1 (RGBA16F): rgb = coloured lamp irradiance, a = haze (reserved)
 * The ASCII pass turns those into coloured glyphs.
 *
 * Lighting follows a three-tier value hierarchy: dark ground, mid-value
 * architecture, bright hero. A cool moon casts real shadows, amber lamps
 * pool light with quadratic falloff, and the hero carries a rim light.
 */

/** Lights the shader evaluates per fragment (the CPU picks the nearest). */
export const MAX_LIGHTS = 16;
/** Analytic ring emitters (chord, parry, restoration wave). */
export const MAX_RINGS = 4;
/** Land pylons the shader drains around (the CPU picks the nearest). */
export const MAX_PYLONS = 8;

/** Fragment outputs shared by every scene shader (see vfx.ts too). */
export const SCENE_OUTPUTS = /* glsl */ `
layout(location = 0) out vec4 gBase;
layout(location = 1) out vec4 gLight;
`;

export const shared = {
  uTime: { value: 0 },
  uMoon: { value: new THREE.Vector3(-0.6, 0.65, 0.45).normalize() },
  uPlayer: { value: new THREE.Vector3() },
  /** Up to 16 lights, filled every frame by LightManager (lights.ts). */
  uLightPos: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector3(0, -999, 0)) },
  uLightPower: { value: new Array(MAX_LIGHTS).fill(0) as number[] },
  /** Display hex colours (colour management is off). */
  uLightColor: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Color('#FF9E3D')) },
  /** Falloff: 1 / (1 + d^2 * fall). */
  uLightFall: { value: new Array(MAX_LIGHTS).fill(0.035) as number[] },
  /** Ring emitters: (x, z, radius, strength), colour and band width. */
  uRings: { value: Array.from({ length: MAX_RINGS }, () => new THREE.Vector4(0, 0, 0, 0)) },
  uRingColor: { value: Array.from({ length: MAX_RINGS }, () => new THREE.Color('#F2C94C')) },
  uRingWidth: { value: new Array(MAX_RINGS).fill(1) as number[] },
  /** Restoration wave: colour returns within uRestoreRadius of the origin. */
  uRestoreOrigin: { value: new THREE.Vector3() },
  uRestoreRadius: { value: -10 },
  /**
   * Land pylons (pylons.ts): (x, z, ash radius, healed radius). Ground within
   * the ash radius is drained grey; a broken pylon's healed radius grows over
   * it as its wave runs. Ash radius 0 = unused slot.
   */
  uPylons: { value: Array.from({ length: MAX_PYLONS }, () => new THREE.Vector4(0, 0, 0, 0)) },
  /** 1 = four-band woodblock shading, 0 = smooth Lambert. */
  uBands: { value: 1 },
  /** Centre of the courtyard water basin (y = water level). */
  uBasin: { value: new THREE.Vector3(0, -999, 0) },
  /** 1 while rendering the basin's planar reflection (geometry mirrored about uMirrorY). */
  uMirror: { value: 0 },
  uMirrorY: { value: 0 },
  /** 1 = walls and canopies between the camera and the hero are cut away. */
  uCut: { value: 1 },
  uShadowMap: { value: null as THREE.Texture | null },
  uShadowMatrix: { value: new THREE.Matrix4() },
};

/** Value ceiling per tier: terrain stays in the lower part of the ramp. */
const TIER: Record<number, number> = {
  [MAT.ground]: 0.45,
  [MAT.grass]: 0.5,
  [MAT.dust]: 0.6,
  // Footpaths sit a step above the ground so the network reads.
  [MAT.path]: 0.62,
};

const vertex = /* glsl */ `
uniform float uTime;
uniform float uMat;
uniform vec3 uPlayer;
uniform mat4 uShadowMatrix;
uniform float uSway;
uniform float uMirror;
uniform float uMirrorY;
uniform vec4 uRings[${MAX_RINGS}];
varying vec3 vN;
varying vec3 vW;
varying float vLean;
varying vec4 vShadow;
#ifdef USE_SPLAT
attribute vec3 aSplat;
varying vec3 vSplat;
#endif

void main() {
  #ifdef USE_SPLAT
    vSplat = aSplat;
  #endif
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
    // Acoustic rings flatten the blades outward as they pass.
    for (int i = 0; i < ${MAX_RINGS}; i++) {
      vec4 rg = uRings[i];
      if (rg.w <= 0.0) continue;
      vec2 rd = w.xz - rg.xy;
      float rl = max(length(rd), 0.001);
      float band = (rl - rg.z) / 1.6;
      off += rd / rl * exp(-band * band) * rg.w * 0.9 * h;
    }
    w.xz += off;
    w.y -= push * 0.3;
    vLean = off.x;
  }

  if (uSway > 0.0) {
    // Cloth hem flutters more the lower it is.
    float hem = clamp(0.9 - position.y, 0.0, 1.8);
    w.x += sin(uTime * 4.0 + w.z * 2.0) * 0.06 * hem * uSway;
    w.z += cos(uTime * 3.3 + w.x * 2.0) * 0.05 * hem * uSway;
  }

  vN = normalize(mat3(modelMatrix) * nrm);
  vW = w.xyz;
  vShadow = uShadowMatrix * w;
  // Reflection pass: mirror only the drawn position; lighting uses the real one.
  vec4 drawn = w;
  if (uMirror > 0.5) drawn.y = 2.0 * uMirrorY - drawn.y;
  gl_Position = projectionMatrix * viewMatrix * drawn;
}
`;

/**
 * Lamp, ring and drain lighting shared by every scene shader (water too).
 * sceneLight() adds coloured irradiance into irr and returns the warm scalar;
 * ringLift is how much of it came from ring emitters.
 */
export const LIGHT_GLSL = /* glsl */ `
uniform vec3 uLightPos[${MAX_LIGHTS}];
uniform float uLightPower[${MAX_LIGHTS}];
uniform vec3 uLightColor[${MAX_LIGHTS}];
uniform float uLightFall[${MAX_LIGHTS}];
uniform vec4 uRings[${MAX_RINGS}];
uniform vec3 uRingColor[${MAX_RINGS}];
uniform float uRingWidth[${MAX_RINGS}];
uniform vec3 uRestoreOrigin;
uniform float uRestoreRadius;
uniform vec4 uPylons[${MAX_PYLONS}];

float sceneLight(vec3 p, vec3 n, inout vec3 irr, out float ringLift) {
  // Coloured point lights: wide pools with a soft falloff and flicker.
  float warm = 0.0;
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    vec3 l = uLightPos[i] - p;
    float d2 = dot(l, l);
    float facing = 0.4 + 0.6 * max(dot(n, normalize(l)), 0.0);
    float k = uLightPower[i] * facing / (1.0 + d2 * uLightFall[i]);
    warm += k;
    irr += uLightColor[i] * k;
  }
  // Ring emitters: a band of light around each ring's radius, strongest
  // near the ground so it sweeps across grass and up the base of walls.
  ringLift = 0.0;
  for (int i = 0; i < ${MAX_RINGS}; i++) {
    vec4 rg = uRings[i];
    if (rg.w <= 0.0) continue;
    float dr = (distance(p.xz, rg.xy) - rg.z) / uRingWidth[i];
    float k = rg.w * exp(-dr * dr) * mix(1.0, 0.35, smoothstep(0.0, 6.0, p.y));
    warm += k;
    irr += uRingColor[i] * k;
    ringLift += k;
  }
  return clamp(warm, 0.0, 1.0);
}

// Extraction drain: 1 = ash, 0 = restored (the wave front softens over 4
// units). Acoustic rings carry their colour even through drained ground.
float sceneDrain(vec3 p, float ringLift) {
  float drain = smoothstep(uRestoreRadius - 4.0, uRestoreRadius, distance(p.xz, uRestoreOrigin.xz));
  // Ash around the land pylons still standing; a broken one heals outward.
  for (int i = 0; i < ${MAX_PYLONS}; i++) {
    vec4 q = uPylons[i];
    if (q.z <= 0.0) continue;
    float d = distance(p.xz, q.xy);
    float ash = 1.0 - smoothstep(q.z - 14.0, q.z, d);
    float healed = 1.0 - smoothstep(q.w - 4.0, q.w, d);
    drain = max(drain, ash * (1.0 - healed));
  }
  return drain * (1.0 - clamp(ringLift * 1.5, 0.0, 1.0));
}
`;

const fragment = /* glsl */ `
${SCENE_OUTPUTS}
${LIGHT_GLSL}
uniform float uTime;
uniform float uMat;
uniform vec3 uMoon;
uniform vec3 uPlayer;
uniform float uBands;
uniform float uEmissive;
// 1 = small detail (toron beams): flagged so the Sobel pass ignores it.
uniform float uDetail;
uniform float uDouble;
uniform float uMirror;
uniform float uMotif;
uniform float uRim;
uniform float uTier;
uniform float uCut;
uniform sampler2D uShadowMap;
varying vec3 vN;
varying vec3 vW;
varying float vLean;
varying vec4 vShadow;
#ifdef USE_SPLAT
varying vec3 vSplat;
#endif

float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x), u.y);
}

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

// Woodblock print: four flat tonal bands instead of a smooth gradient.
float woodblock(float x) {
  return x < 0.22 ? 0.11 : (x < 0.48 ? 0.35 : (x < 0.78 ? 0.63 : 0.9));
}

void main() {
  // Terrain splatting: the ground mesh picks sand, mud or bank per fragment
  // from its biome weights, with a noisy edge so borders don't look ruled.
  float mat = uMat;
  #ifdef USE_SPLAT
    vec3 sw = vSplat + (vnoise(vW.xz * 0.9) - 0.5) * 0.35;
    if (sw.z > 0.5 && sw.z >= sw.y) mat = ${MAT.bank.toFixed(1)};
    else if (sw.y > 0.5) mat = ${MAT.mud.toFixed(1)};
    else if (sw.x > 0.5) mat = ${MAT.sand.toFixed(1)};
  #endif
  // Cutaway: walls, beams and canopies that stand between the camera and the
  // hero are cut open in a cone toward him, with a dithered rim, so he and
  // whoever he fights are never lost behind a tree or a roof.
  bool cuttable = uMat == ${MAT.banco.toFixed(1)} || uMat == ${MAT.wood.toFixed(1)} || uMat == ${MAT.leaves.toFixed(1)} || uMat == ${MAT.tabby.toFixed(1)}
    || uMat == ${MAT.timber.toFixed(1)} || uMat == ${MAT.haint.toFixed(1)} || uMat == ${MAT.moss.toFixed(1)} || uMat == ${MAT.stone.toFixed(1)}
    || uMat == ${MAT.coral.toFixed(1)} || uMat == ${MAT.paint.toFixed(1)};
  if (cuttable && uCut > 0.5 && uMirror < 0.5 && uRim <= 0.0) {
    vec3 hero = uPlayer + vec3(0.0, 1.2, 0.0);
    vec3 ray = hero - cameraPosition;
    float len = length(ray);
    vec3 dir = ray / len;
    vec3 rel = vW - cameraPosition;
    float along = dot(rel, dir) / len;
    if (along > 0.05 && along < 0.97) {
      float perp = length(rel - dir * dot(rel, dir));
      float open = 5.0 * along;
      float edge = smoothstep(open, open * 0.7, perp);
      if (edge > hash2(floor(gl_FragCoord.xy * 0.5))) discard;
    }
  }
  vec3 n = normalize(vN);
  // Mirroring flips winding; double-sided materials must flip their facing test.
  bool front = gl_FrontFacing;
  if (uMirror > 0.5 && uDouble > 0.5) front = !front;
  if (!front) n = -n;
  vec3 view = normalize(cameraPosition - vW);
  float shade = shadowAt(vShadow);

  // Deep-indigo ambient (low), cool moon key light with shadows.
  float ambient = 0.08 + 0.06 * (0.5 + 0.5 * n.y);
  // Cloth, canopies and rags wrap the light (half-Lambert); banco and beams
  // keep hard faceted Lambert so their planes read as separate bands.
  float nd = dot(n, uMoon);
  bool soft = uMat == ${MAT.cloth.toFixed(1)} || uMat == ${MAT.leaves.toFixed(1)} || uMat == ${MAT.rags.toFixed(1)} || uMat == ${MAT.moss.toFixed(1)};
  float diffuse = (soft && uBands > 0.5) ? pow(nd * 0.5 + 0.5, 2.0) : max(nd, 0.0);
  float moon = diffuse * shade;
  // Flat ground takes less moon so it sits under its value cap instead of
  // flattening against it; world-space soil noise breaks it up.
  // Dune faces take more of the moon so their lit and shadowed sides read.
  float groundDamp = uMat == ${MAT.ground.toFixed(1)} ? (mat == ${MAT.sand.toFixed(1)} || mat == ${MAT.bank.toFixed(1)} ? 0.75 : 0.42) : 1.0;
  float lum = ambient + 0.75 * moon * groundDamp;
  if (uMat == ${MAT.ground.toFixed(1)}) {
    float soil = vnoise(vW.xz * 0.35) * 0.65 + vnoise(vW.xz * 1.3 + 7.0) * 0.35;
    lum *= mix(0.7, 1.2, soil);
  } else if (uMat == ${MAT.leaves.toFixed(1)}) {
    // Canopies: darker underneath, lit on top.
    lum *= mix(0.45, 1.15, smoothstep(5.5, 11.0, vW.y));
  }
  // Moon and ambient are quantised; lamps, rim and the carried light stay smooth on top.
  if (uBands > 0.5) lum = woodblock(lum);

  vec3 irr = vec3(0.0);
  float ringLift;
  float warm = sceneLight(vW, n, irr, ringLift);
  float drain = sceneDrain(vW, ringLift);

  // A faint light carried by the hero keeps him readable at night.
  float pd = distance(vW, uPlayer + vec3(0.0, 1.5, 0.0));
  lum += 0.1 / (1.0 + pd * pd * 0.25);

  // Fresnel rim on the hero: bright silhouette against dark ground.
  if (uRim > 0.0) {
    float rim = pow(1.0 - max(dot(n, view), 0.0), 2.5);
    lum = max(lum, 0.45) + rim * uRim;
  }

  // Terrain is capped low, but lamp light may lift it past the cap.
  // Moonlit dune faces and the pale bank terraces may climb higher than the
  // rest of the terrain, so dune shapes and the river's edge read at night.
  float tier = mat == ${MAT.sand.toFixed(1)} ? 0.72 : (mat == ${MAT.bank.toFixed(1)} ? 0.62 : uTier);
  lum = min(lum, tier) + warm * (tier < 1.0 ? 0.35 : 0.5) + ringLift * 0.25;

  float extra = 0.5;
  if (uMat == ${MAT.grass.toFixed(1)}) {
    lum += 0.1 * shade;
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

  if (uDetail > 0.5) extra = 1.0;

  if (uEmissive > 0.0) {
    lum = uEmissive * (0.85 + 0.15 * sin(uTime * 3.0 + vW.x));
    warm = 1.0;
    irr = vec3(1.0, 0.62, 0.24); // lantern amber
  }

  float fog = smoothstep(140.0, 60.0, distance(vW, cameraPosition));
  lum *= mix(0.35, 1.0, fog);

  gBase = vec4(clamp(lum, 0.0, 1.0), mat / 255.0, extra, warm);
  gLight = vec4(irr, drain);
}
`;

export function glyphMaterial(
  mat: number,
  opts: { emissive?: number; side?: THREE.Side; motif?: boolean; rim?: number; sway?: number; splat?: boolean; detail?: boolean } = {},
) {
  return new THREE.ShaderMaterial({
    defines: opts.splat ? { USE_SPLAT: '' } : {},
    uniforms: {
      ...shared,
      uMat: { value: mat },
      uEmissive: { value: opts.emissive ?? 0 },
      uDetail: { value: opts.detail ? 1 : 0 },
      uMotif: { value: opts.motif ? 1 : 0 },
      uRim: { value: opts.rim ?? 0 },
      uSway: { value: opts.sway ?? 0 },
      uDouble: { value: opts.side === THREE.DoubleSide ? 1 : 0 },
      uTier: { value: TIER[mat] ?? 1 },
    },
    vertexShader: vertex,
    fragmentShader: fragment,
    glslVersion: THREE.GLSL3,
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
${SCENE_OUTPUTS}
uniform float uMat;
varying float vFade;
void main() {
  if (vFade < 0.05) discard;
  gBase = vec4(0.3 + 0.3 * vFade, uMat / 255.0, 0.5, 0.0);
  gLight = vec4(0.0);
}
`;

export function dustMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, uMat: { value: MAT.dust } },
    vertexShader: dustVertex,
    fragmentShader: dustFragment,
    glslVersion: THREE.GLSL3,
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
  private readonly snapped = new THREE.Vector3();
  private readonly lightRot = new THREE.Matrix4();
  private readonly lightRotInv = new THREE.Matrix4();
  /** World units per shadow-map texel (90 unit frustum over 2048 texels). */
  private static readonly TEXEL = 90 / 2048;

  constructor() {
    this.target = new THREE.WebGLRenderTarget(2048, 2048, {
      depthTexture: new THREE.DepthTexture(2048, 2048, THREE.UnsignedIntType),
      depthBuffer: true,
    });
    shared.uShadowMap.value = this.target.depthTexture;
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, focus: THREE.Vector3, hidden: THREE.Object3D[]) {
    const dir = shared.uMoon.value;
    // Snap the focus to whole texels in light space so shadow edges stay put
    // while the player moves (no crawling stair-steps).
    this.lightRot.lookAt(dir, new THREE.Vector3(), THREE.Object3D.DEFAULT_UP);
    this.lightRotInv.copy(this.lightRot).invert();
    const T = MoonShadow.TEXEL;
    this.snapped.copy(focus).applyMatrix4(this.lightRotInv);
    this.snapped.x = Math.round(this.snapped.x / T) * T;
    this.snapped.y = Math.round(this.snapped.y / T) * T;
    this.snapped.applyMatrix4(this.lightRot);
    this.camera.position.copy(this.snapped).addScaledVector(dir, 100);
    this.camera.lookAt(this.snapped);
    this.camera.updateMatrixWorld();
    this.camera.updateProjectionMatrix();
    shared.uShadowMatrix.value.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);

    // Restore each object's own visibility afterwards (some VFX are hidden).
    const was = hidden.map((o) => o.visible);
    hidden.forEach((o) => (o.visible = false));
    scene.overrideMaterial = this.depthMaterial;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, this.camera);
    scene.overrideMaterial = null;
    hidden.forEach((o, i) => (o.visible = was[i]));
  }
}
