import * as THREE from 'three';
import { MAT } from '../glyphs';
import { glyphMaterial } from '../sceneMaterial';

/**
 * A small shape grammar for Sudano-Sahelian banco compounds.
 *
 *   Compound  -> House + Granary* + YardWall?
 *   House     -> Body + Facade(front) + Facade(sides, back) + Roofline
 *   Facade    -> Pilaster* (evenly spaced) + TorRow* + Door? (front only)
 *   Roofline  -> Parapet (four rims) + Merlon* (corner and pilaster tips)
 *   Granary   -> Drum + ThatchCone
 *
 * Every rule emits parts into a PartSink as (kind, world matrix). The sink
 * batches each kind into one InstancedMesh per terrain chunk, so a whole
 * village costs a few draw calls per chunk instead of one per beam.
 */

/** Part kinds. Each has one geometry and one material, shared by every instance. */
export type PartKind = 'body' | 'pilaster' | 'merlon' | 'parapet' | 'tor' | 'door' | 'drum' | 'thatch' | (string & {});

/**
 * Other grammars (Freeman's Coast, trees) register their own part kinds:
 * one geometry and one material each, shared by every instance everywhere.
 */
const EXTRA = new Map<string, { geo: () => THREE.BufferGeometry; mat: () => THREE.ShaderMaterial }>();
export function registerPart(kind: string, geo: () => THREE.BufferGeometry, mat: () => THREE.ShaderMaterial) {
  EXTRA.set(kind, { geo, mat });
}
/** Built once per kind and shared by every sink, so unloading a chunk never frees them. */
const GEOMETRIES = new Map<PartKind, THREE.BufferGeometry>();
const MATERIALS = new Map<PartKind, THREE.ShaderMaterial>();

/** Faceted normals: banco planes read as separate woodblock bands. */
function faceted(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const f = g.toNonIndexed();
  f.computeVertexNormals();
  return f;
}

function frustum(top: number): THREE.BufferGeometry {
  // A unit square frustum (1 x 1 base, `top` x `top` crown, height 1, base at y = 0):
  // banco walls lean inward as they rise.
  const g = new THREE.CylinderGeometry(top * Math.SQRT1_2, Math.SQRT1_2, 1, 4, 1);
  g.rotateY(Math.PI / 4);
  g.translate(0, 0.5, 0);
  return faceted(g);
}

function partGeometry(kind: PartKind): THREE.BufferGeometry {
  const extra = EXTRA.get(kind);
  if (extra) return extra.geo();
  switch (kind) {
    case 'body':
      return frustum(0.92);
    case 'pilaster':
      return frustum(0.7);
    case 'merlon': {
      const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4);
      g.rotateY(Math.PI / 4);
      g.translate(0, 0.5, 0);
      return faceted(g);
    }
    case 'drum': {
      const g = new THREE.CylinderGeometry(0.46, 0.5, 1, 8);
      g.translate(0, 0.5, 0);
      return g;
    }
    case 'thatch': {
      const g = new THREE.ConeGeometry(0.5, 1, 8);
      g.translate(0, 0.5, 0);
      return g;
    }
    default: {
      // parapet, tor, door: unit boxes centred on their origin.
      return new THREE.BoxGeometry(1, 1, 1);
    }
  }
}

function partMaterial(kind: PartKind): THREE.ShaderMaterial {
  const extra = EXTRA.get(kind);
  if (extra) return extra.mat();
  switch (kind) {
    case 'tor':
      // Toron beams are small detail: they stay out of the Sobel edge mask.
      return glyphMaterial(MAT.wood, { detail: true });
    case 'door':
    case 'thatch':
      return glyphMaterial(MAT.wood);
    default:
      return glyphMaterial(MAT.banco);
  }
}

/** Collects part matrices and builds InstancedMeshes, one per (chunk, kind). */
export class PartSink {
  private readonly parts = new Map<string, { kind: PartKind; mats: THREE.Matrix4[] }>();

  constructor(private readonly chunk = 40) {}

  add(kind: PartKind, m: THREE.Matrix4) {
    const e = m.elements;
    const key = `${Math.floor(e[12] / this.chunk)},${Math.floor(e[14] / this.chunk)}:${kind}`;
    let list = this.parts.get(key);
    if (!list) this.parts.set(key, (list = { kind, mats: [] }));
    list.mats.push(m.clone());
  }

  /** Total instances collected (for tests and the README). */
  get count() {
    let n = 0;
    this.parts.forEach((p) => (n += p.mats.length));
    return n;
  }

  build(scene: THREE.Scene): THREE.InstancedMesh[] {
    const meshes: THREE.InstancedMesh[] = [];
    this.parts.forEach(({ kind, mats }) => {
      if (!GEOMETRIES.has(kind)) {
        GEOMETRIES.set(kind, partGeometry(kind));
        MATERIALS.set(kind, partMaterial(kind));
      }
      const mesh = new THREE.InstancedMesh(GEOMETRIES.get(kind)!, MATERIALS.get(kind)!, mats.length);
      mats.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.computeBoundingSphere();
      scene.add(mesh);
      meshes.push(mesh);
    });
    return meshes;
  }
}

/** Seeded random so a compound is the same on every load. */
export function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export interface CompoundSpec {
  /** Ground position of the house's centre (y = lowest ground under the lot). */
  at: THREE.Vector3;
  /** Rotation about y; the front door faces local +z. */
  rot: number;
  seed: number;
}

export interface CompoundResult {
  /** Oriented footprints for collision (house, yard wall runs). */
  boxes: { x: number; z: number; halfW: number; halfD: number; rot: number }[];
  /** Round footprints (granaries). */
  circles: { x: number; z: number; r: number }[];
  /** A warm lamp by the door. */
  lamp: THREE.Vector3;
  /** Lot radius the compound occupies (for spacing lots). */
  radius: number;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Expands one compound. All placements are in the compound's local frame
 * (x right, y up, z toward the door) and turned into world matrices here.
 */
export function buildCompound(sink: PartSink, spec: CompoundSpec): CompoundResult {
  const rand = rng(spec.seed);
  const range = (a: number, b: number) => a + rand() * (b - a);
  const base = new THREE.Matrix4().compose(spec.at, new THREE.Quaternion().setFromAxisAngle(UP, spec.rot), new THREE.Vector3(1, 1, 1));

  /** Emits a part at a local position, local y-rotation and size. */
  const put = (kind: PartKind, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0, rx = 0) => {
    _q.setFromEuler(_e.set(rx, ry, 0));
    _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
    sink.add(kind, _m.premultiply(base));
  };
  const toWorld = (x: number, z: number) => new THREE.Vector3(x, 0, z).applyMatrix4(base);

  // House -> Body. Sunk 0.4 so it sits flush on uneven ground.
  const w = Math.round(range(4, 7));
  const d = Math.round(range(3.5, 5.5));
  const stories = rand() < 0.35 ? 2 : 1;
  const h = stories === 2 ? range(5, 6) : range(3, 3.8);
  const sink0 = -0.4;
  put('body', 0, sink0, 0, w, h - sink0, d);
  const top = h; // local roof height (the frustum leans in by 8%)
  const topW = w * 0.96;
  const topD = d * 0.96;

  // Facade -> Pilasters: buttresses rising past the roofline with a merlon tip.
  const facades: { nx: number; nz: number; len: number; off: number }[] = [
    { nx: 0, nz: 1, len: w, off: d / 2 },
    { nx: 0, nz: -1, len: w, off: d / 2 },
    { nx: 1, nz: 0, len: d, off: w / 2 },
    { nx: -1, nz: 0, len: d, off: w / 2 },
  ];
  facades.forEach((f, fi) => {
    const front = fi === 0;
    const ry = Math.atan2(f.nx, f.nz);
    // Along-facade unit vector.
    const ax = f.nz;
    const az = -f.nx;
    const bays = Math.max(2, Math.round(f.len / 1.7));
    for (let b = 0; b <= bays; b++) {
      const t = -f.len / 2 + (f.len * b) / bays;
      // Leave the doorway clear.
      if (front && Math.abs(t) < 0.9) continue;
      const px = f.nx * (f.off + 0.05) + ax * t;
      const pz = f.nz * (f.off + 0.05) + az * t;
      const ph = top + (front ? 1.1 : 0.7);
      put('pilaster', px, sink0, pz, 0.55, ph - sink0, 0.45, ry);
      put('merlon', px, ph, pz, 0.36, 0.7, 0.36, ry);
    }
    // Facade -> TorRows: beams on a coarse 1.2-unit grid, one row per story.
    for (let s = 0; s < stories; s++) {
      const y = Math.round(((h * (s + 0.62)) / stories) * 2) / 2;
      const n = Math.floor(f.len / 1.2);
      for (let k = 0; k < n; k++) {
        const t = -((n - 1) * 1.2) / 2 + k * 1.2;
        if (front && s === 0 && Math.abs(t) < 1.0) continue;
        const px = f.nx * (f.off + 0.25) + ax * t;
        const pz = f.nz * (f.off + 0.25) + az * t;
        put('tor', px, y, pz, 0.16, 0.16, 0.8, ry);
      }
    }
  });

  // Roofline -> Parapet: four low rims around the roof edge, merlons on the corners.
  put('parapet', 0, top + 0.25, topD / 2, topW + 0.1, 0.5, 0.3);
  put('parapet', 0, top + 0.25, -topD / 2, topW + 0.1, 0.5, 0.3);
  put('parapet', topW / 2, top + 0.25, 0, 0.3, 0.5, topD);
  put('parapet', -topW / 2, top + 0.25, 0, 0.3, 0.5, topD);
  for (const [cx, cz] of [
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ]) {
    put('merlon', (cx * topW) / 2, top + 0.5, (cz * topD) / 2, 0.45, 1.0, 0.45);
  }

  // Facade(front) -> Door: dark wood set into the wall, a lamp beside it.
  put('door', 0, 1.0, d / 2 + 0.05, 1.1, 2.0, 0.3);

  const result: CompoundResult = {
    boxes: [],
    circles: [],
    lamp: new THREE.Vector3(1.0, 2.2, d / 2 + 0.4).applyMatrix4(base),
    radius: 0,
  };
  const c = toWorld(0, 0);
  result.boxes.push({ x: c.x, z: c.z, halfW: w / 2 + 0.3, halfD: d / 2 + 0.3, rot: spec.rot });

  // Compound -> Granary*: drums with thatch cones beside the house.
  const granaries = Math.floor(range(0, 3));
  for (let g = 0; g < granaries; g++) {
    const side = g === 0 ? 1 : -1;
    const gx = side * (w / 2 + 1.6);
    const gz = range(-d / 2, d / 4);
    const gr = range(0.8, 1.1);
    const gh = range(1.8, 2.4);
    put('drum', gx, sink0, gz, gr * 2, gh - sink0, gr * 2);
    put('thatch', gx, gh - 0.1, gz, gr * 2.6, range(1.3, 1.7), gr * 2.6);
    const wp = toWorld(gx, gz);
    result.circles.push({ x: wp.x, z: wp.z, r: gr + 0.1 });
  }

  // Compound -> YardWall?: a low wall enclosing a yard behind the house.
  if (rand() < 0.6) {
    const yd = range(3, 4.5);
    const zb = -d / 2 - yd;
    const wh = range(1.2, 1.7);
    const runs: [number, number, number, number][] = [
      // x, z, length, rotation (local)
      [0, zb, w + 1, 0],
      [w / 2 + 0.5, zb + yd / 2, yd, Math.PI / 2],
      [-w / 2 - 0.5, zb + yd / 2, yd, Math.PI / 2],
    ];
    for (const [x, z, len, r] of runs) {
      put('parapet', x, sink0 + (wh - sink0) / 2, z, len, wh - sink0, 0.5, r);
      const wp = toWorld(x, z);
      result.boxes.push({ x: wp.x, z: wp.z, halfW: len / 2, halfD: 0.3, rot: spec.rot + r });
    }
  }

  result.radius = Math.hypot(w / 2 + 3, d / 2 + 5);
  return result;
}
