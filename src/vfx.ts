import * as THREE from 'three';
import { MAT } from './glyphs';
import { glyphMaterial, shared } from './sceneMaterial';

/**
 * A resonance ring: an expanding dashed circle laid on the ground, used to
 * test how combat telegraphs and area effects read in ASCII.
 */
export class ResonanceRing {
  private readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private age = Infinity;
  private static readonly LIFE = 0.9;

  constructor(scene: THREE.Scene) {
    // 28 short arcs with gaps between them make the dashes.
    const arcs: THREE.BufferGeometry[] = [];
    const n = 28;
    for (let i = 0; i < n; i++) {
      const start = (i / n) * Math.PI * 2;
      arcs.push(new THREE.RingGeometry(0.93, 1, 3, 1, start, (Math.PI * 2) / n / 2));
    }
    const geo = mergeGeometries(arcs);
    this.material = glyphMaterial(MAT.vfx, { emissive: 1, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  trigger(at: THREE.Vector3) {
    this.age = 0;
    this.mesh.position.set(at.x, 1.0, at.z);
    this.mesh.visible = true;
  }

  update(dt: number) {
    if (this.age > ResonanceRing.LIFE) return;
    this.age += dt;
    const k = Math.min(this.age / ResonanceRing.LIFE, 1);
    const ease = 1 - (1 - k) * (1 - k);
    this.mesh.scale.setScalar(0.8 + ease * 9);
    this.material.uniforms.uEmissive.value = 1 - k * 0.85;
    if (k >= 1) this.mesh.visible = false;
  }
}

/**
 * Fragment shared by sparks and trails: writes an emissive vfx cell whose
 * brightness fades with vFade, so the ASCII pass draws ' .:-*+~' glyphs.
 */
const vfxFragment = /* glsl */ `
uniform float uIntensity;
varying float vFade;
void main() {
  if (vFade < 0.08) discard;
  gl_FragColor = vec4(clamp(vFade * uIntensity, 0.0, 1.0), ${MAT.vfx}.0 / 255.0, 0.5, 0.0);
}
`;

function vfxMaterial(vertexShader: string, intensity: number) {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, uIntensity: { value: intensity } },
    vertexShader,
    fragmentShader: vfxFragment,
    blending: THREE.NoBlending,
  });
}

const sparkVertex = /* glsl */ `
uniform float uTime;
uniform float uMirror;
uniform float uMirrorY;
attribute vec4 aSeed; // xyz = brazier mouth, w = random phase
varying float vFade;
void main() {
  // Each spark loops: rises about 3 units, drifts sideways, fades out.
  float life = 1.4 + fract(aSeed.w * 7.31) * 0.9;
  float k = fract(uTime / life + aSeed.w);
  vec3 p = aSeed.xyz;
  p.y += k * (2.6 + fract(aSeed.w * 3.7) * 1.2);
  p.x += sin(uTime * 2.3 + aSeed.w * 40.0) * 0.35 * k;
  p.z += cos(uTime * 1.9 + aSeed.w * 31.0) * 0.35 * k;
  vFade = (1.0 - k) * smoothstep(0.0, 0.08, k);
  if (uMirror > 0.5) p.y = 2.0 * uMirrorY - p.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  gl_PointSize = 2.0;
}
`;

/** Embers rising from every brazier, animated entirely on the GPU. */
export class BrazierSparks {
  readonly points: THREE.Points;

  constructor(scene: THREE.Scene, mouths: THREE.Vector3[]) {
    const seeds: number[] = [];
    let n = 0;
    for (const m of mouths) {
      const count = 10 + ((n * 7) % 5); // 10 to 14 per brazier
      for (let i = 0; i < count; i++) {
        seeds.push(m.x + (Math.random() - 0.5) * 0.4, m.y, m.z + (Math.random() - 0.5) * 0.4, Math.random());
      }
      n++;
    }
    const geo = new THREE.BufferGeometry();
    const seed = new THREE.Float32BufferAttribute(seeds, 4);
    geo.setAttribute('aSeed', seed);
    // three.js needs a position attribute to know the draw count.
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(seed.count * 3), 3));
    this.points = new THREE.Points(geo, vfxMaterial(sparkVertex, 0.9));
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
}

const trailVertex = /* glsl */ `
uniform float uMirror;
uniform float uMirrorY;
attribute float aFade;
varying float vFade;
void main() {
  vec3 p = position;
  vFade = aFade;
  if (uMirror > 0.5) p.y = 2.0 * uMirrorY - p.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

/**
 * A fading ribbon of light behind the Ngoni-Blade tip: the last 12 tip
 * positions joined as a line, brightest at the blade.
 */
export class BladeTrail {
  static readonly LENGTH = 12;
  readonly line: THREE.Line;
  private readonly pos: THREE.BufferAttribute;
  private readonly material: THREE.ShaderMaterial;
  private primed = false;

  constructor(scene: THREE.Scene) {
    const n = BladeTrail.LENGTH;
    const geo = new THREE.BufferGeometry();
    this.pos = new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3);
    this.pos.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.pos);
    geo.setAttribute('aFade', new THREE.Float32BufferAttribute(Array.from({ length: n }, (_, i) => 1 - i / (n - 1)), 1));
    this.material = vfxMaterial(trailVertex, 0.5);
    this.line = new THREE.Line(geo, this.material);
    this.line.frustumCulled = false;
    scene.add(this.line);
  }

  /** tip: world position of the blade tip; intensity 0..1 (sprint and attacks push it up). */
  update(tip: THREE.Vector3, intensity: number) {
    const a = this.pos.array as Float32Array;
    if (!this.primed) {
      for (let i = 0; i < BladeTrail.LENGTH; i++) a.set([tip.x, tip.y, tip.z], i * 3);
      this.primed = true;
    }
    a.copyWithin(3, 0, a.length - 3);
    a[0] = tip.x;
    a[1] = tip.y;
    a[2] = tip.z;
    this.pos.needsUpdate = true;
    const u = this.material.uniforms.uIntensity;
    u.value += (intensity - u.value) * 0.25;
  }
}

function mergeGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  for (const g of parts) {
    const ng = g.index ? g.toNonIndexed() : g;
    pos.push(...(ng.getAttribute('position').array as Float32Array));
    nrm.push(...(ng.getAttribute('normal').array as Float32Array));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return out;
}
