import * as THREE from 'three';
import { MAT } from '../glyphs';
import { glyphMaterial } from '../sceneMaterial';
import { PartSink, registerPart, rng } from './buildingGrammar';

/**
 * Building grammar for Freeman's Coast, the home of the Remembered. It draws
 * on Gullah Geechee Sea Island towns, New Orleans and the Atlantic returnee
 * ports of Freetown and Monrovia:
 *
 *   ShotgunHouse -> Piers + Body + GableRoof + Porch + Shutters
 *   Porch        -> Deck + Posts + Roof (haint-blue ceiling) + Steps
 *   PraiseHouse  -> Piers + Hall + GableRoof + BellCote + Shutters
 *   TabbyFort    -> Wall* (oyster-shell tabby) + Bastion* + Gate
 *   Lighthouse   -> TabbyShaft + Gallery + Lantern
 *
 * Parts are instanced through the same PartSink as the banco grammar.
 */

function unitBox(): THREE.BufferGeometry {
  return new THREE.BoxGeometry(1, 1, 1);
}

/** A gable prism: 1 wide (x), 1 tall, 1 deep (z), base at y = 0, ridge along z. */
function gable(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.5, 0);
  shape.lineTo(0.5, 0);
  shape.lineTo(0, 1);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
  g.translate(0, 0, -0.5);
  const f = g.toNonIndexed();
  f.computeVertexNormals();
  return f;
}

let registered = false;
/** Registers the coast's part kinds with the shared PartSink (once). */
export function registerCoastParts() {
  if (registered) return;
  registered = true;
  registerPart('fc_tabby', unitBox, () => glyphMaterial(MAT.tabby));
  registerPart('fc_clap', unitBox, () => glyphMaterial(MAT.timber));
  registerPart('fc_roof', gable, () => glyphMaterial(MAT.wood));
  registerPart('fc_slab', unitBox, () => glyphMaterial(MAT.wood));
  registerPart('fc_post', unitBox, () => glyphMaterial(MAT.timber, { detail: true }));
  registerPart('fc_haint', unitBox, () => glyphMaterial(MAT.haint));
  registerPart('fc_door', unitBox, () => glyphMaterial(MAT.wood));
  registerPart(
    'fc_shaft',
    () => {
      const g = new THREE.CylinderGeometry(0.62, 1, 1, 10);
      g.translate(0, 0.5, 0);
      return g;
    },
    () => glyphMaterial(MAT.tabby),
  );
  registerPart('fc_lantern', () => new THREE.SphereGeometry(0.5, 10, 8), () => glyphMaterial(MAT.glow, { emissive: 1 }));
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

/** Collision and lighting a building hands back to its settlement. */
export interface Built {
  boxes: { x: number; z: number; halfW: number; halfD: number; rot: number }[];
  circles: { x: number; z: number; r: number }[];
  lamps: { pos: THREE.Vector3; color: string; power: number; radius: number }[];
}

/** A placer in one building's frame: x right, z toward the street, y up from `at`. */
export function frame(sink: PartSink, at: THREE.Vector3, rot: number) {
  const base = new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot), new THREE.Vector3(1, 1, 1));
  /** Box-like parts are centred on (x, y, z); gables and shafts sit on it. */
  const put = (kind: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0) => {
    _q.setFromEuler(_e.set(0, ry, 0));
    _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
    sink.add(kind, _m.premultiply(base));
  };
  const world = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(base);
  return { put, world };
}

/** Piers: short timber posts lifting a floor off the wet ground. */
function piers(put: ReturnType<typeof frame>['put'], w: number, d: number, floor: number) {
  for (const sx of [-1, 1]) {
    for (let k = 0; k <= Math.round(d / 2.4); k++) {
      const z = -d / 2 + (d * k) / Math.round(d / 2.4);
      put('fc_post', sx * (w / 2 - 0.15), (floor - 0.6) / 2, z, 0.3, floor + 0.6, 0.3);
    }
  }
}

/**
 * A shotgun house: one room wide, gable end to the street, raised on piers,
 * with a deep front porch whose ceiling is painted haint blue.
 */
export function shotgunHouse(sink: PartSink, at: THREE.Vector3, rot: number, seed: number): Built {
  const rand = rng(seed);
  const range = (a: number, b: number) => a + rand() * (b - a);
  const { put, world } = frame(sink, at, rot);
  const w = range(3.2, 4.2);
  const d = range(7.5, 10.5);
  const floor = range(0.8, 1.3);
  const h = range(2.8, 3.3);
  const porch = range(1.8, 2.4);

  piers(put, w, d, floor);
  // Body: clapboard walls on the floor deck.
  put('fc_clap', 0, floor + h / 2, 0, w, h, d);
  // Gable roof, ridge running back from the street.
  put('fc_roof', 0, floor + h, -porch / 2 + 0.1, w + 0.6, range(1.4, 1.9), d + porch + 0.4);
  // Porch: deck, posts, a haint-blue ceiling under the roof.
  const pz = d / 2 + porch / 2;
  put('fc_slab', 0, floor - 0.05, pz, w + 0.2, 0.2, porch);
  for (const sx of [-1, 1]) {
    put('fc_post', sx * (w / 2 - 0.05), floor + h / 2, d / 2 + porch - 0.15, 0.18, h, 0.18);
    put('fc_post', sx * (w / 2 - 0.05), (floor - 0.6) / 2, d / 2 + porch - 0.15, 0.3, floor + 0.6, 0.3);
  }
  put('fc_haint', 0, floor + h - 0.08, pz, w + 0.2, 0.14, porch);
  // Steps down to the street.
  for (let s = 0; s < 3; s++) put('fc_slab', 0, (floor * (s + 0.5)) / 3 - 0.05, d / 2 + porch + 0.35 + (2 - s) * 0.35, 1.2, 0.18, 0.4);
  // Door and haint-blue shutters on the sides.
  put('fc_door', rand() < 0.5 ? -w / 4 : w / 4, floor + 1.0, d / 2 + 0.03, 0.9, 2.0, 0.1);
  for (const sx of [-1, 1]) {
    for (let k = 0; k < 2; k++) {
      const z = -d / 4 + (k * d) / 2.4;
      put('fc_haint', sx * (w / 2 + 0.04), floor + h * 0.55, z, 0.08, 1.2, 0.5);
    }
  }
  const c = world(0, 0, porch / 2);
  return {
    boxes: [{ x: c.x, z: c.z, halfW: w / 2 + 0.3, halfD: (d + porch) / 2 + 0.4, rot }],
    circles: [],
    lamps: [{ pos: world(w / 2 - 0.3, floor + h - 0.5, d / 2 + porch - 0.3), color: '#FF9E3D', power: 0.55, radius: 9 }],
  };
}

/** The praise house: a plain timber meeting hall where the ring shout is held. */
export function praiseHouse(sink: PartSink, at: THREE.Vector3, rot: number, seed: number): Built {
  const rand = rng(seed);
  const { put, world } = frame(sink, at, rot);
  const w = 6.5 + rand();
  const d = 9.5 + rand() * 1.5;
  const floor = 0.7;
  const h = 4.2;
  piers(put, w, d, floor);
  put('fc_clap', 0, floor + h / 2, 0, w, h, d);
  put('fc_roof', 0, floor + h, 0, w + 0.7, 2.6, d + 0.6);
  // Bell cote over the front gable.
  put('fc_clap', 0, floor + h + 2.3, d / 2 - 0.9, 1.1, 1.6, 1.1);
  put('fc_roof', 0, floor + h + 3.1, d / 2 - 0.9, 1.5, 1.0, 1.5);
  // Double door with haint-blue frame, and tall shuttered windows.
  put('fc_haint', 0, floor + 1.4, d / 2 + 0.04, 2.2, 2.9, 0.08);
  put('fc_door', 0, floor + 1.25, d / 2 + 0.1, 1.7, 2.5, 0.1);
  for (const sx of [-1, 1]) {
    for (let k = 0; k < 3; k++) put('fc_haint', sx * (w / 2 + 0.04), floor + 2.1, -d / 3 + (k * d) / 3, 0.08, 1.8, 0.8);
  }
  put('fc_slab', 0, floor / 2, d / 2 + 0.9, 2.6, floor, 1.6);
  const c = world(0, 0, 0.4);
  return {
    boxes: [{ x: c.x, z: c.z, halfW: w / 2 + 0.4, halfD: d / 2 + 1.3, rot }],
    circles: [],
    lamps: [{ pos: world(0, floor + 3.2, d / 2 + 0.6), color: '#F2C94C', power: 0.8, radius: 12 }],
  };
}

/** A tabby fort: low oyster-shell walls with diamond bastions, gate to the land. */
export function tabbyFort(sink: PartSink, at: THREE.Vector3, rot: number): Built {
  const { put, world } = frame(sink, at, rot);
  const half = 9;
  const wallH = 2.8;
  const t = 1.3;
  const out: Built = { boxes: [], circles: [], lamps: [] };
  const wall = (x: number, z: number, len: number, along: 'x' | 'z') => {
    const sx = along === 'x' ? len : t;
    const sz = along === 'x' ? t : len;
    put('fc_tabby', x, wallH / 2 - 0.3, z, sx, wallH + 0.6, sz);
    const c = world(x, 0, z);
    out.boxes.push({ x: c.x, z: c.z, halfW: sx / 2, halfD: sz / 2, rot });
  };
  // Sea side and flanks are whole; the land side (+z) keeps a gate.
  wall(0, -half, half * 2, 'x');
  wall(-half, 0, half * 2, 'z');
  wall(half, 0, half * 2, 'z');
  wall(-half / 2 - 1.5, half, half - 3, 'x');
  wall(half / 2 + 1.5, half, half - 3, 'x');
  for (const [cx, cz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    put('fc_tabby', cx * half, wallH / 2, cz * half, 3.4, wallH + 1.2, 3.4, Math.PI / 4);
    const c = world(cx * half, 0, cz * half);
    out.circles.push({ x: c.x, z: c.z, r: 2.2 });
  }
  out.lamps.push({ pos: world(0, wallH + 0.6, half + 0.8), color: '#FF9E3D', power: 0.9, radius: 12 });
  return out;
}

/** A tabby lighthouse on the shore: the coast's landmark, lit gold at the top. */
export function lighthouse(sink: PartSink, at: THREE.Vector3): Built {
  const { put, world } = frame(sink, at, 0);
  const H = 15;
  put('fc_shaft', 0, -0.4, 0, 4.6, H + 0.4, 4.6);
  put('fc_slab', 0, H + 0.1, 0, 4.0, 0.3, 4.0);
  for (const [x, z, sx, sz] of [
    [0, 1.9, 4, 0.15],
    [0, -1.9, 4, 0.15],
    [1.9, 0, 0.15, 4],
    [-1.9, 0, 0.15, 4],
  ]) {
    put('fc_post', x, H + 0.6, z, sx, 0.7, sz);
  }
  put('fc_lantern', 0, H + 1.2, 0, 1.6, 1.6, 1.6);
  put('fc_roof', 0, H + 1.9, 0, 2.2, 1.3, 2.2);
  put('fc_haint', 0, 1.2, 2.25, 1.0, 2.2, 0.12);
  return {
    boxes: [],
    circles: [{ x: at.x, z: at.z, r: 2.4 }],
    lamps: [{ pos: world(0, H + 1.2, 0), color: '#F2C94C', power: 1.4, radius: 30 }],
  };
}

/** A plank pier running from the beach out over the water. */
export function pier(sink: PartSink, at: THREE.Vector3, rot: number, length: number) {
  const { put } = frame(sink, at, rot);
  put('fc_slab', 0, 0.7, -length / 2, 2.2, 0.2, length);
  for (let k = 0; k <= length / 3; k++) {
    for (const sx of [-1, 1]) put('fc_post', sx * 1.0, -0.4, -k * 3, 0.25, 2.4, 0.25);
  }
}
