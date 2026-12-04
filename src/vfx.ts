import * as THREE from 'three';
import { MAT } from './glyphs';
import { glyphMaterial, shared, SCENE_OUTPUTS } from './sceneMaterial';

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
${SCENE_OUTPUTS}
uniform float uIntensity;
uniform float uVfxMat;
varying float vFade;
void main() {
  if (vFade < 0.08) discard;
  gBase = vec4(clamp(vFade * uIntensity, 0.0, 1.0), uVfxMat / 255.0, 0.5, 0.0);
  gLight = vec4(0.0);
}
`;

function vfxMaterial(vertexShader: string, intensity: number, mat: number = MAT.vfx) {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, uIntensity: { value: intensity }, uVfxMat: { value: mat } },
    vertexShader,
    fragmentShader: vfxFragment,
    glslVersion: THREE.GLSL3,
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
  gl_PointSize = 2.0; // used when drawn as points (ember bursts)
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

/**
 * Curved slash ribbons: a flat ring sector laid around the hero, centred on
 * the facing direction, rolled per swing, fading over 0.18 s.
 */
export class SlashArcs {
  private static readonly LIFE = 0.18;
  private readonly pool: { group: THREE.Group; roll: THREE.Group; mesh: THREE.Mesh; mat: THREE.ShaderMaterial; age: number; peak: number }[] = [];
  private next = 0;

  /** The ribbon groups, for hiding from the shadow pass. */
  get objects(): THREE.Object3D[] {
    return this.pool.map((s) => s.group);
  }

  constructor(scene: THREE.Scene) {
    for (let i = 0; i < 4; i++) {
      const group = new THREE.Group();
      const roll = new THREE.Group();
      const mat = glyphMaterial(MAT.vfx, { emissive: 1, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
      mesh.rotation.x = -Math.PI / 2;
      roll.add(mesh);
      group.add(roll);
      group.visible = false;
      scene.add(group);
      this.pool.push({ group, roll, mesh, mat, age: Infinity, peak: 1 });
    }
  }

  /** Spawns a ribbon at origin facing rotation.y = facing, spanning arc radians out to range. */
  spawn(origin: THREE.Vector3, facing: number, arc: number, range: number, tilt: number, peak = 1) {
    const s = this.pool[this.next];
    this.next = (this.next + 1) % this.pool.length;
    s.mesh.geometry.dispose();
    // RingGeometry angles run from +x; -90 degrees maps onto local +z (forward).
    s.mesh.geometry = new THREE.RingGeometry(range * 0.8, range, Math.max(6, Math.round(arc * 8)), 1, -Math.PI / 2 - arc / 2, arc);
    s.group.position.set(origin.x, origin.y + 1.6, origin.z);
    s.group.rotation.y = facing;
    s.roll.rotation.z = tilt;
    s.age = 0;
    s.peak = peak;
    s.group.visible = true;
  }

  update(dt: number) {
    for (const s of this.pool) {
      if (s.age > SlashArcs.LIFE) continue;
      s.age += dt;
      const k = Math.min(s.age / SlashArcs.LIFE, 1);
      s.mat.uniforms.uEmissive.value = s.peak * (1 - k);
      s.group.scale.setScalar(0.9 + k * 0.2);
      if (k >= 1) s.group.visible = false;
    }
  }
}

/** A burst of embers thrown from a point (parries, Ngoni sparks). CPU-simulated. */
export class EmberBurst {
  private static readonly N = 28;
  private static readonly LIFE = 0.55;
  readonly points: THREE.Points;
  private readonly pos: THREE.BufferAttribute;
  private readonly fade: THREE.BufferAttribute;
  private readonly vel: THREE.Vector3[] = [];
  private age = Infinity;

  /** mat: MAT.vfx for gold embers, MAT.strike for the red sparks of a heavy blow. */
  constructor(scene: THREE.Scene, mat: number = MAT.vfx) {
    const n = EmberBurst.N;
    const geo = new THREE.BufferGeometry();
    this.pos = new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3);
    this.fade = new THREE.Float32BufferAttribute(new Float32Array(n), 1);
    geo.setAttribute('position', this.pos);
    geo.setAttribute('aFade', this.fade);
    for (let i = 0; i < n; i++) this.vel.push(new THREE.Vector3());
    this.points = new THREE.Points(geo, vfxMaterial(trailVertex, 1, mat));
    this.points.frustumCulled = false;
    this.points.visible = false;
    scene.add(this.points);
  }

  trigger(at: THREE.Vector3) {
    const a = this.pos.array as Float32Array;
    for (let i = 0; i < EmberBurst.N; i++) {
      a.set([at.x, at.y, at.z], i * 3);
      const th = Math.random() * Math.PI * 2;
      const sp = 4 + Math.random() * 6;
      this.vel[i].set(Math.cos(th) * sp, 2 + Math.random() * 5, Math.sin(th) * sp);
    }
    this.age = 0;
    this.points.visible = true;
  }

  update(dt: number) {
    if (this.age > EmberBurst.LIFE) return;
    this.age += dt;
    const a = this.pos.array as Float32Array;
    const f = this.fade.array as Float32Array;
    const k = this.age / EmberBurst.LIFE;
    for (let i = 0; i < EmberBurst.N; i++) {
      const v = this.vel[i];
      v.y -= 14 * dt;
      v.multiplyScalar(Math.exp(-dt * 3));
      a[i * 3] += v.x * dt;
      a[i * 3 + 1] = Math.max(0.1, a[i * 3 + 1] + v.y * dt);
      a[i * 3 + 2] += v.z * dt;
      f[i] = (1 - k) * (0.6 + 0.4 * ((i * 37) % 10) / 10);
    }
    this.pos.needsUpdate = true;
    this.fade.needsUpdate = true;
    if (k >= 1) this.points.visible = false;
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

/**
 * Strike pillars: a column of red glyphs that bursts up where a heavy blow,
 * a broken guard or a kill lands, then thins and fades. A small pool, reused.
 */
export class StrikePillars {
  private static readonly N = 4;
  private static readonly LIFE = 0.5;
  readonly objects: THREE.Mesh[] = [];
  private readonly ages: number[] = [];
  private readonly heights: number[] = [];
  private next = 0;

  constructor(scene: THREE.Scene) {
    const geo = new THREE.CylinderGeometry(0.3, 0.55, 1, 8, 1, true);
    geo.translate(0, 0.5, 0);
    for (let i = 0; i < StrikePillars.N; i++) {
      const m = new THREE.Mesh(geo, glyphMaterial(MAT.strike, { emissive: 1, side: THREE.DoubleSide }));
      m.visible = false;
      m.frustumCulled = false;
      scene.add(m);
      this.objects.push(m);
      this.ages.push(Infinity);
      this.heights.push(1);
    }
  }

  /** height: about 4 for a heavy hit, 8 for a kill. */
  trigger(at: THREE.Vector3, height: number) {
    const i = this.next;
    this.next = (this.next + 1) % StrikePillars.N;
    const m = this.objects[i];
    m.position.set(at.x, at.y - 1.6, at.z);
    this.ages[i] = 0;
    this.heights[i] = height;
    m.visible = true;
  }

  update(dt: number) {
    for (let i = 0; i < StrikePillars.N; i++) {
      if (this.ages[i] > StrikePillars.LIFE) continue;
      this.ages[i] += dt;
      const k = Math.min(1, this.ages[i] / StrikePillars.LIFE);
      const m = this.objects[i];
      const rise = 1 - (1 - Math.min(1, k * 3)) ** 2;
      m.scale.set(1 - k * 0.7, Math.max(0.01, this.heights[i] * rise), 1 - k * 0.7);
      (m.material as THREE.ShaderMaterial).uniforms.uEmissive.value = 1.1 * (1 - k);
      if (k >= 1) m.visible = false;
    }
  }
}
