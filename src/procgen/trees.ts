import * as THREE from 'three';
import { MAT } from '../glyphs';
import { glyphMaterial } from '../sceneMaterial';
import { PartSink, registerPart, rng } from './buildingGrammar';

/**
 * Instanced trees for the streamed land: savanna baobabs in Wagadu-Manden,
 * moss-hung live oaks on Freeman's Coast. Every tree is a handful of shared
 * parts, so a chunk full of them costs a few draw calls.
 */

let registered = false;
export function registerTreeParts() {
  if (registered) return;
  registered = true;
  const wood = () => glyphMaterial(MAT.wood);
  const leaves = () => glyphMaterial(MAT.leaves);
  const cyl = (top: number, seg: number) => () => {
    const g = new THREE.CylinderGeometry(top, 1, 1, seg);
    g.translate(0, 0.5, 0);
    return g;
  };
  registerPart('bao_trunk', cyl(0.7, 10), wood);
  registerPart('bao_branch', cyl(0.35, 5), wood);
  registerPart('crown', () => new THREE.IcosahedronGeometry(1, 0), leaves);
  registerPart('oak_trunk', cyl(0.6, 7), wood);
  registerPart(
    'oak_moss',
    () => {
      // Hangs down from its origin.
      const g = new THREE.ConeGeometry(1, 1, 4);
      g.rotateX(Math.PI);
      g.translate(0, -0.5, 0);
      return g;
    },
    () => glyphMaterial(MAT.moss, { side: THREE.DoubleSide }),
  );
  registerPart(
    'frond',
    () => {
      // A drooping palm frond: a flat blade from its origin outward along +z.
      const g = new THREE.ConeGeometry(0.5, 1, 3);
      g.rotateX(Math.PI / 2);
      g.translate(0, 0, 0.5);
      return g;
    },
    () => glyphMaterial(MAT.leaves, { side: THREE.DoubleSide }),
  );
}

/** A palm: a thin, leaning, slightly curved trunk and a crown of drooping fronds. */
export function palmTree(sink: PartSink, at: THREE.Vector3, scale: number, seed: number): number {
  const rand = rng(seed);
  const a = rand() * Math.PI * 2;
  let tip = at.clone().setY(at.y - 0.2);
  const lean = 0.12 + rand() * 0.2;
  for (let k = 0; k < 3; k++) tip = limb(sink, 'oak_trunk', tip, a, lean * (k + 1) * 0.6, 2.6 * scale, 0.28 * scale);
  const n = 7 + Math.floor(rand() * 3);
  for (let i = 0; i < n; i++) {
    const fa = (i / n) * Math.PI * 2 + rand() * 0.4;
    put(sink, 'frond', tip, new THREE.Vector3(1.1 * scale, 0.15 * scale, (2.6 + rand()) * scale), 0.35 + rand() * 0.25, fa, 0);
  }
  return 0.4 * scale;
}

/** A rainforest giant: a tall straight trunk, buttresses, and a broad high canopy. */
export function canopyTree(sink: PartSink, at: THREE.Vector3, scale: number, seed: number): number {
  const rand = rng(seed);
  const h = (9 + rand() * 4) * scale;
  put(sink, 'oak_trunk', at.clone().setY(at.y - 0.3), new THREE.Vector3(0.8 * scale, h, 0.8 * scale));
  for (let i = 0; i < 4; i++) limb(sink, 'bao_branch', at.clone().setY(at.y - 0.2), (i / 4) * Math.PI * 2 + rand(), 1.0, 1.8 * scale, 0.5 * scale);
  for (let i = 0; i < 4; i++) {
    const ca = rand() * Math.PI * 2;
    const cr = rand() * 2.5 * scale;
    const c = (2.6 + rand() * 1.4) * scale;
    put(sink, 'crown', new THREE.Vector3(at.x + Math.sin(ca) * cr, at.y + h + rand() * 1.2 * scale, at.z + Math.cos(ca) * cr), new THREE.Vector3(c * 1.3, c * 0.6, c * 1.3), 0, rand() * 3, 0);
  }
  // An understorey crown, so the forest reads layered.
  put(sink, 'crown', new THREE.Vector3(at.x + 1.5, at.y + h * 0.45, at.z - 1), new THREE.Vector3(1.8 * scale, 1.2 * scale, 1.8 * scale));
  return 0.8 * scale;
}

/** A mangrove: arching prop roots holding a low, dense crown above the mud. */
export function mangroveTree(sink: PartSink, at: THREE.Vector3, scale: number, seed: number): number {
  const rand = rng(seed);
  const hub = new THREE.Vector3(at.x, at.y + 1.6 * scale, at.z);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rand() * 0.5;
    const foot = new THREE.Vector3(at.x + Math.sin(a) * 1.6 * scale, at.y - 0.2, at.z + Math.cos(a) * 1.6 * scale);
    const dir = hub.clone().sub(foot);
    const len = dir.length();
    _q.setFromUnitVectors(UP, dir.normalize());
    sink.add('bao_branch', _m.compose(foot, _q, _s.set(0.12 * scale, len, 0.12 * scale)));
  }
  const top = limb(sink, 'oak_trunk', hub, rand() * 6, 0.1, 1.8 * scale, 0.3 * scale);
  for (let i = 0; i < 3; i++) {
    const c = (1.6 + rand() * 0.8) * scale;
    put(sink, 'crown', new THREE.Vector3(top.x + (rand() - 0.5) * 2 * scale, top.y + rand() * 0.6, top.z + (rand() - 0.5) * 2 * scale), new THREE.Vector3(c * 1.2, c * 0.7, c * 1.2), 0, rand() * 3, 0);
  }
  return 1.4 * scale;
}

/** An umbrella acacia: a thin forked trunk under a wide, flat crown. */
export function acaciaTree(sink: PartSink, at: THREE.Vector3, scale: number, seed: number): number {
  const rand = rng(seed);
  const h = (2.4 + rand()) * scale;
  const fork = limb(sink, 'oak_trunk', at.clone().setY(at.y - 0.2), rand() * 6, 0.08, h, 0.3 * scale);
  const a = rand() * Math.PI;
  const tips = [limb(sink, 'bao_branch', fork, a, 0.6, 2.2 * scale, 0.18 * scale), limb(sink, 'bao_branch', fork, a + Math.PI, 0.6, 2.2 * scale, 0.18 * scale)];
  const mid = tips[0].clone().add(tips[1]).multiplyScalar(0.5);
  const w = (3.6 + rand() * 1.2) * scale;
  put(sink, 'crown', mid.setY(mid.y + 0.4 * scale), new THREE.Vector3(w, 0.55 * scale, w * 0.85), 0, rand() * 3, 0);
  return 0.35 * scale;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
function put(sink: PartSink, kind: string, p: THREE.Vector3, s: THREE.Vector3, rx = 0, ry = 0, rz = 0) {
  _q.setFromEuler(_e.set(rx, ry, rz));
  sink.add(kind, _m.compose(p, _q, s));
}

const UP = new THREE.Vector3(0, 1, 0);
/** A limb from base along a direction (tilt from vertical, heading a); returns its tip. */
function limb(sink: PartSink, kind: string, base: THREE.Vector3, a: number, tilt: number, len: number, thick: number): THREE.Vector3 {
  const dir = new THREE.Vector3(Math.sin(a) * Math.sin(tilt), Math.cos(tilt), Math.cos(a) * Math.sin(tilt));
  _q.setFromUnitVectors(UP, dir);
  sink.add(kind, _m.compose(base, _q, _s.set(thick, len, thick)));
  return base.clone().addScaledVector(dir, len);
}

/** A baobab: a swollen trunk with stubby branches and small crowns. Returns its trunk radius. */
export function baobabTree(sink: PartSink, at: THREE.Vector3, scale: number, seed: number): number {
  const rand = rng(seed);
  const r = 2.0 * scale;
  const h = 7 * scale;
  put(sink, 'bao_trunk', at.clone().setY(at.y - 0.3), new THREE.Vector3(r, h, r));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rand();
    const len = (2.5 + rand() * 1.5) * scale;
    const tip = limb(sink, 'bao_branch', new THREE.Vector3(at.x, at.y + h - 0.6, at.z), a, 0.8, len, 0.4 * scale);
    const c = (0.9 + rand() * 0.6) * scale;
    put(sink, 'crown', tip, new THREE.Vector3(c, c, c));
  }
  return r * 0.95;
}

/**
 * A live oak: a short trunk splitting into long low limbs, a broad flat
 * canopy, and grey moss hanging under it.
 */
export function liveOak(sink: PartSink, at: THREE.Vector3, scale: number, seed: number): number {
  const rand = rng(seed);
  const h = 3.2 * scale;
  put(sink, 'oak_trunk', at.clone().setY(at.y - 0.3), new THREE.Vector3(0.9 * scale, h + 0.3, 0.9 * scale));
  const limbs = 4 + Math.floor(rand() * 2);
  for (let i = 0; i < limbs; i++) {
    const a = (i / limbs) * Math.PI * 2 + rand() * 0.8;
    const len = (5 + rand() * 3) * scale;
    // Long limbs that reach out more than up.
    const tilt = 1.15;
    const tip = limb(sink, 'oak_trunk', new THREE.Vector3(at.x, at.y + h - 0.3, at.z), a, tilt, len, 0.35 * scale);
    const reach = len * Math.sin(tilt);
    tip.y += 0.4;
    const cw = (2.6 + rand() * 1.2) * scale;
    put(sink, 'crown', tip, new THREE.Vector3(cw, cw * 0.45, cw), 0, rand() * 3, 0);
    // Moss strands under the canopy edge.
    for (let k = 0; k < 3; k++) {
      const ma = a + (rand() - 0.5) * 1.2;
      const mr = reach * (0.5 + rand() * 0.6);
      const ml = (1.6 + rand() * 1.8) * scale;
      put(sink, 'oak_moss', new THREE.Vector3(at.x + Math.sin(ma) * mr, tip.y - cw * 0.3, at.z + Math.cos(ma) * mr), new THREE.Vector3(0.28 * scale, ml, 0.28 * scale), 0, rand() * 3, 0);
    }
  }
  put(sink, 'crown', new THREE.Vector3(at.x, at.y + h + 1.6 * scale, at.z), new THREE.Vector3(3.2 * scale, 1.5 * scale, 3.2 * scale));
  return 0.9 * scale;
}
