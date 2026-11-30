import * as THREE from 'three';
import { MAT } from '../glyphs';
import { glyphMaterial } from '../sceneMaterial';
import { PartSink, buildCompound, rng } from './buildingGrammar';
import type { Terrain } from './terrain';
import type { Colliders } from '../world';

/**
 * Settlement layout for the land around the outpost.
 *
 *   1. Sites: the courtyard gate and the east hamlet are fixed; new village
 *      sites are rejection-sampled clear of the river and the outpost, and
 *      the terrain levels a pad under each (a flat pan where it is in the dunes).
 *   2. Graph: a Delaunay triangulation of the sites (Bowyer–Watson), its
 *      minimum spanning tree (Kruskal), plus the shortest leftover edge so
 *      the network has one loop instead of being a pure tree.
 *   3. Paths: each graph edge is routed by A* over a 2 m cost grid (slope,
 *      dunes, mud and fording the river cost extra; ground an earlier path
 *      already wore is cheap, so paths merge like real desire lines), then
 *      Chaikin-smoothed and draped on the terrain as a mudcloth-motif strip.
 *   4. Streets: each new village lays out its lanes by wave function
 *      collapse on a small grid. Lanes must meet the paths arriving at the
 *      village edge; houses take the lots beside a lane, door to the street.
 */

export interface Site {
  x: number;
  z: number;
  kind: 'gate' | 'hamlet' | 'village';
}

export interface SettlementOptions {
  seed: number;
  /** Every site, from pickVillageSites. */
  sites: Site[];
  /** True where a path must not go (the walled outpost core). */
  impassable: (x: number, z: number) => boolean;
  /** Cheap ground that already has a road on it. */
  road: (x: number, z: number) => boolean;
}

// ---------------------------------------------------------------- sites

const STREET_SIZE = 4;
const STREET_CELL = 11;
/** Half the village street grid, plus a margin of yard. */
const VILLAGE_HALF = (STREET_SIZE * STREET_CELL) / 2 + 2;

/**
 * Picks village sites by seeded rejection sampling. It only needs the river
 * line, so it runs before the terrain is final: the terrain then levels a
 * pad under each village (villagePads), the way people level a building site.
 */
export function pickVillageSites(
  riverDist: (x: number, z: number) => number,
  opts: { seed: number; fixed: Site[]; villages: number; keepOut: (x: number, z: number, r: number) => boolean },
): Site[] {
  const rand = rng(opts.seed);
  const sites = [...opts.fixed];
  const lim = 96 - VILLAGE_HALF - 4;
  for (let tries = 0; tries < 800 && sites.length < opts.fixed.length + opts.villages; tries++) {
    const x = (rand() * 2 - 1) * lim;
    const z = (rand() * 2 - 1) * lim;
    if (sites.some((s) => Math.hypot(s.x - x, s.z - z) < (s.kind === 'village' ? 2 * VILLAGE_HALF + 10 : VILLAGE_HALF + 14))) continue;
    if (opts.keepOut(x, z, VILLAGE_HALF + 4)) continue;
    // Clear of the river channel and its wet banks on every side.
    if (riverDist(x, z) < VILLAGE_HALF + 12) continue;
    sites.push({ x, z, kind: 'village' });
  }
  return sites;
}

/** 1 on each village's levelled pad, fading to 0 a few metres past the grid. */
export function villagePads(sites: Site[]): (x: number, z: number) => number {
  const villages = sites.filter((s) => s.kind === 'village');
  return (x, z) => {
    let f = 0;
    for (const v of villages) {
      // Square-ish pad (the street grid is square), rounded at the corners.
      const d = Math.hypot(Math.max(0, Math.abs(x - v.x) - VILLAGE_HALF * 0.6), Math.max(0, Math.abs(z - v.z) - VILLAGE_HALF * 0.6));
      f = Math.max(f, 1 - THREE.MathUtils.smoothstep(d, VILLAGE_HALF * 0.45, VILLAGE_HALF * 0.45 + 12));
    }
    return f;
  };
}

// ---------------------------------------------------------------- graph

type Edge = [number, number];

/** Bowyer–Watson Delaunay triangulation; returns the unique edges. */
export function delaunayEdges(pts: THREE.Vector2[]): Edge[] {
  const n = pts.length;
  if (n < 2) return [];
  if (n === 2) return [[0, 1]];
  // A super-triangle far outside every point.
  const big = 1e4;
  const all = [...pts, new THREE.Vector2(-big, -big), new THREE.Vector2(big * 2, -big), new THREE.Vector2(0, big * 2)];
  let tris: [number, number, number][] = [[n, n + 1, n + 2]];
  const circum = (t: [number, number, number]) => {
    const [a, b, c] = t.map((i) => all[i]);
    const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
    const a2 = a.lengthSq();
    const b2 = b.lengthSq();
    const c2 = c.lengthSq();
    const ux = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
    const uy = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
    return { x: ux, y: uy, r2: (a.x - ux) ** 2 + (a.y - uy) ** 2 };
  };
  for (let i = 0; i < n; i++) {
    const p = all[i];
    const bad = tris.filter((t) => {
      const c = circum(t);
      return (p.x - c.x) ** 2 + (p.y - c.y) ** 2 < c.r2;
    });
    // The boundary of the hole: edges used by exactly one bad triangle.
    const count = new Map<string, Edge>();
    const seen = new Map<string, number>();
    for (const t of bad) {
      for (const [u, v] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]] as Edge[]) {
        const k = u < v ? `${u},${v}` : `${v},${u}`;
        seen.set(k, (seen.get(k) ?? 0) + 1);
        count.set(k, [u, v]);
      }
    }
    tris = tris.filter((t) => !bad.includes(t));
    seen.forEach((c, k) => {
      if (c === 1) {
        const [u, v] = count.get(k)!;
        tris.push([u, v, i]);
      }
    });
  }
  const edges = new Map<string, Edge>();
  for (const t of tris) {
    for (const [u, v] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]] as Edge[]) {
      if (u >= n || v >= n) continue;
      edges.set(u < v ? `${u},${v}` : `${v},${u}`, u < v ? [u, v] : [v, u]);
    }
  }
  return [...edges.values()];
}

/** Kruskal MST over the given edges, plus the shortest edge left out (one loop). */
export function spanningNetwork(pts: THREE.Vector2[], edges: Edge[]): Edge[] {
  const len = (e: Edge) => pts[e[0]].distanceTo(pts[e[1]]);
  const sorted = [...edges].sort((a, b) => len(a) - len(b));
  const parent = pts.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const tree: Edge[] = [];
  const rest: Edge[] = [];
  for (const e of sorted) {
    const a = find(e[0]);
    const b = find(e[1]);
    if (a === b) rest.push(e);
    else {
      parent[a] = b;
      tree.push(e);
    }
  }
  if (rest.length) tree.push(rest[0]);
  return tree;
}

// ---------------------------------------------------------------- paths

const CELL = 2;
const HALF = 96;
const GRID = (HALF * 2) / CELL;

/** A* over the land with a per-cell cost; paths that already exist are cheap. */
class PathGrid {
  readonly cost = new Float32Array(GRID * GRID);
  constructor(terrain: Terrain, opts: SettlementOptions) {
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const x = -HALF + (i + 0.5) * CELL;
        const z = -HALF + (j + 0.5) * CELL;
        if (opts.impassable(x, z)) {
          this.cost[j * GRID + i] = Infinity;
          continue;
        }
        const slope = Math.hypot(terrain.heightAt(x + 1, z) - terrain.heightAt(x - 1, z), terrain.heightAt(x, z + 1) - terrain.heightAt(x, z - 1)) / 2;
        const b = terrain.biomeAt(x, z);
        const ford = terrain.riverDist(x, z) < 3.2 ? 10 : 0;
        const base = opts.road(x, z) ? 0.4 : 1;
        this.cost[j * GRID + i] = base + slope * 14 + b.sand * 4 + b.mud * 1.5 + ford;
      }
    }
  }

  cellOf(x: number, z: number): number {
    const i = THREE.MathUtils.clamp(Math.floor((x + HALF) / CELL), 0, GRID - 1);
    const j = THREE.MathUtils.clamp(Math.floor((z + HALF) / CELL), 0, GRID - 1);
    return j * GRID + i;
  }

  center(c: number): THREE.Vector2 {
    return new THREE.Vector2(-HALF + ((c % GRID) + 0.5) * CELL, -HALF + (Math.floor(c / GRID) + 0.5) * CELL);
  }

  route(a: THREE.Vector2, b: THREE.Vector2): THREE.Vector2[] | null {
    const start = this.cellOf(a.x, a.y);
    const goal = this.cellOf(b.x, b.y);
    const g = new Float32Array(GRID * GRID).fill(Infinity);
    const from = new Int32Array(GRID * GRID).fill(-1);
    const closed = new Uint8Array(GRID * GRID);
    const gx = goal % GRID;
    const gz = Math.floor(goal / GRID);
    const h = (c: number) => Math.hypot((c % GRID) - gx, Math.floor(c / GRID) - gz) * 0.4;
    // A small binary heap of [f, cell].
    const heap: [number, number][] = [];
    const push = (f: number, c: number) => {
      heap.push([f, c]);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1;
          const r = l + 1;
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          i = m;
        }
      }
      return top;
    };
    g[start] = 0;
    push(h(start), start);
    while (heap.length) {
      const [, c] = pop();
      if (closed[c]) continue;
      closed[c] = 1;
      if (c === goal) break;
      const ci = c % GRID;
      const cj = Math.floor(c / GRID);
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ni = ci + di;
          const nj = cj + dj;
          if (ni < 0 || nj < 0 || ni >= GRID || nj >= GRID) continue;
          const nc = nj * GRID + ni;
          const step = (di && dj ? Math.SQRT2 : 1) * (this.cost[nc] + this.cost[c]) * 0.5;
          if (!isFinite(step) && nc !== goal) continue;
          const ng = g[c] + (isFinite(step) ? step : 1);
          if (ng < g[nc]) {
            g[nc] = ng;
            from[nc] = c;
            push(ng + h(nc), nc);
          }
        }
      }
    }
    if (from[goal] < 0 && goal !== start) return null;
    const cells: number[] = [];
    for (let c = goal; c >= 0; c = from[c]) cells.push(c);
    cells.reverse();
    // Worn ground: later paths prefer to share it.
    for (const c of cells) if (isFinite(this.cost[c])) this.cost[c] = Math.min(this.cost[c], 0.35);
    const line = cells.map((c) => this.center(c));
    line[0] = a.clone();
    line[line.length - 1] = b.clone();
    return line;
  }
}

/** Chaikin corner cutting: grid stair-steps become a walked curve. */
function chaikin(line: THREE.Vector2[], passes: number): THREE.Vector2[] {
  let pts = line;
  for (let p = 0; p < passes; p++) {
    const out = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      out.push(pts[i].clone().lerp(pts[i + 1], 0.25), pts[i].clone().lerp(pts[i + 1], 0.75));
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  return pts;
}

/** Distance from any path, answered from a bucket grid of path samples. */
export class PathField {
  private readonly buckets = new Map<string, THREE.Vector2[]>();
  private static readonly B = 4;

  addLine(line: THREE.Vector2[]) {
    for (let i = 0; i < line.length - 1; i++) {
      const steps = Math.max(1, Math.ceil(line[i].distanceTo(line[i + 1]) / 0.75));
      for (let s = 0; s < steps; s++) this.addPoint(line[i].clone().lerp(line[i + 1], s / steps));
    }
    this.addPoint(line[line.length - 1]);
  }

  private addPoint(p: THREE.Vector2) {
    const k = `${Math.floor(p.x / PathField.B)},${Math.floor(p.y / PathField.B)}`;
    let list = this.buckets.get(k);
    if (!list) this.buckets.set(k, (list = []));
    list.push(p);
  }

  /** Distance to the nearest path sample, capped at 8. */
  dist(x: number, z: number): number {
    const bx = Math.floor(x / PathField.B);
    const bz = Math.floor(z / PathField.B);
    let best = 8;
    for (let j = -2; j <= 2; j++) {
      for (let i = -2; i <= 2; i++) {
        const list = this.buckets.get(`${bx + i},${bz + j}`);
        if (!list) continue;
        for (const p of list) best = Math.min(best, Math.hypot(p.x - x, p.y - z));
      }
    }
    return best;
  }
}

/** A strip draped on the terrain along a line; motif glyphs come from the plaza material. */
export function pathStrip(line: THREE.Vector2[], width: number, terrain: Terrain): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  const across = [-1, -0.4, 0.4, 1];
  for (let i = 0; i < line.length; i++) {
    const a = line[Math.max(0, i - 1)];
    const b = line[Math.min(line.length - 1, i + 1)];
    const t = b.clone().sub(a).normalize();
    // A little ragged: the trodden width wanders.
    const w = width * (0.5 + 0.08 * Math.sin(i * 1.7) + 0.06 * Math.sin(i * 0.53));
    for (const k of across) {
      const x = line[i].x - t.y * k * w;
      const z = line[i].y + t.x * k * w;
      pos.push(x, terrain.heightAt(x, z) + 0.06, z);
      nrm.push(0, 1, 0);
    }
    if (i > 0) {
      const r = across.length;
      for (let s = 0; s < r - 1; s++) {
        const p = (i - 1) * r + s;
        idx.push(p, p + 1, p + r, p + 1, p + r + 1, p + r);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}

// ---------------------------------------------------------------- streets (WFC)

/** Lane sockets on a tile's four sides: bit 0 north (-z), 1 east, 2 south, 3 west. */
const N = 1;
const E = 2;
const S = 4;
const W = 8;
/** How often each lane shape appears; open ground dominates, crossroads are rare. */
function tileWeight(t: number): number {
  const bits = [N, E, S, W].filter((b) => t & b).length;
  if (bits === 0) return 3.5;
  if (bits === 1) return 0.6; // dead end
  if (bits === 2) return t === (N | S) || t === (E | W) ? 2.2 : 1.4; // straight : bend
  if (bits === 3) return 0.9;
  return 0.35;
}
const OPP: Record<number, number> = { [N]: S, [E]: W, [S]: N, [W]: E };
const DIRS: [number, number, number][] = [
  [N, 0, -1],
  [E, 1, 0],
  [S, 0, 1],
  [W, -1, 0],
];

/**
 * Wave function collapse over a size x size grid of 16 lane tiles. Each cell
 * starts with every tile possible; the cell with the fewest options (ties by
 * noise) collapses to a weighted pick, then neighbours drop tiles whose
 * socket disagrees. Border sockets are fixed: open where a path arrives,
 * closed everywhere else. Lanes that end up cut off from every entrance are
 * cleared afterwards.
 */
export function collapseStreets(size: number, entries: { side: number; at: number }[], seed: number): number[] {
  const rand = rng(seed);
  for (let attempt = 0; attempt < 20; attempt++) {
    const opts: number[][] = [];
    for (let c = 0; c < size * size; c++) {
      const cx = c % size;
      const cz = Math.floor(c / size);
      opts.push(
        [...Array(16).keys()].filter((t) => {
          for (const [bit, dx, dz] of DIRS) {
            const nx = cx + dx;
            const nz = cz + dz;
            if (nx >= 0 && nz >= 0 && nx < size && nz < size) continue;
            const along = dx ? cz : cx;
            const open = entries.some((e) => e.side === bit && e.at === along);
            if (!!(t & bit) !== open) return false;
          }
          return true;
        }),
      );
    }
    // Entrances must carry a lane inward, not just a socket on the border.
    let ok = true;
    const propagate = (start: number) => {
      const stack = [start];
      while (stack.length) {
        const c = stack.pop()!;
        const cx = c % size;
        const cz = Math.floor(c / size);
        for (const [bit, dx, dz] of DIRS) {
          const nx = cx + dx;
          const nz = cz + dz;
          if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
          const nc = nz * size + nx;
          const want = new Set(opts[c].map((t) => !!(t & bit)));
          const before = opts[nc].length;
          opts[nc] = opts[nc].filter((t) => want.has(!!(t & OPP[bit])));
          if (!opts[nc].length) ok = false;
          if (opts[nc].length !== before) stack.push(nc);
        }
      }
    };
    for (let c = 0; c < size * size && ok; c++) propagate(c);
    while (ok) {
      let pick = -1;
      let best = Infinity;
      for (let c = 0; c < size * size; c++) {
        if (opts[c].length < 2) continue;
        const e = opts[c].length + rand() * 0.5;
        if (e < best) {
          best = e;
          pick = c;
        }
      }
      if (pick < 0) break;
      const total = opts[pick].reduce((s, t) => s + tileWeight(t), 0);
      let r = rand() * total;
      const chosen = opts[pick].find((t) => (r -= tileWeight(t)) <= 0) ?? opts[pick][0];
      opts[pick] = [chosen];
      propagate(pick);
    }
    if (!ok) continue;
    const tiles = opts.map((o) => o[0]);
    // Keep only lanes reachable from an entrance.
    const reach = new Uint8Array(size * size);
    const stack = entries.map((e) => {
      const [, dx, dz] = DIRS.find((d) => d[0] === e.side)!;
      const cx = dx > 0 ? size - 1 : dx < 0 ? 0 : e.at;
      const cz = dz > 0 ? size - 1 : dz < 0 ? 0 : e.at;
      return cz * size + cx;
    });
    stack.forEach((c) => (reach[c] = 1));
    while (stack.length) {
      const c = stack.pop()!;
      for (const [bit, dx, dz] of DIRS) {
        if (!(tiles[c] & bit)) continue;
        const nx = (c % size) + dx;
        const nz = Math.floor(c / size) + dz;
        if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
        const nc = nz * size + nx;
        if (!reach[nc]) {
          reach[nc] = 1;
          stack.push(nc);
        }
      }
    }
    const lanes = tiles.map((t, c) => (reach[c] ? t : 0));
    // A village needs more than a stub: at least three lane cells.
    if (lanes.filter((t) => t).length >= 3) return lanes;
  }
  return [];
}

// ---------------------------------------------------------------- build

export interface Settlement {
  sites: Site[];
  network: [Site, Site][];
  paths: THREE.Vector2[][];
  /** Village lane segments, centre of a cell to its open side. */
  lanes: THREE.Vector2[][];
  field: PathField;
  /** Village squares: each gets a brazier and a lamp. */
  squares: THREE.Vector3[];
  compounds: number;
  meshes: THREE.Object3D[];
  lamps: THREE.Vector3[];
  /** Every village lot as a circle (keeps grass out of houses). */
  lots: { x: number; z: number; r: number }[];
  /** Footprints of every village house, granary and yard wall. */
  colliders: Colliders;
}

type Box = { x: number; z: number; halfW: number; halfD: number; rot: number };

/** Separating-axis test for two oriented footprints, with a little clearance. */
function boxesOverlap(a: Box, b: Box, pad = 0.6): boolean {
  const axes = [a.rot, a.rot + Math.PI / 2, b.rot, b.rot + Math.PI / 2].map((r) => [Math.cos(r), -Math.sin(r)]);
  const extent = (bx: Box, ax: number[]) => {
    const ux = [Math.cos(bx.rot), -Math.sin(bx.rot)];
    const uz = [Math.sin(bx.rot), Math.cos(bx.rot)];
    return Math.abs(ux[0] * ax[0] + ux[1] * ax[1]) * bx.halfW + Math.abs(uz[0] * ax[0] + uz[1] * ax[1]) * bx.halfD;
  };
  for (const ax of axes) {
    const d = Math.abs((b.x - a.x) * ax[0] + (b.z - a.z) * ax[1]);
    if (d > extent(a, ax) + extent(b, ax) + pad) return false;
  }
  return true;
}

/** Lays out the path network and every village: paths, lanes and houses. */
export function layoutSettlement(scene: THREE.Scene, terrain: Terrain, opts: SettlementOptions): Settlement {
  const rand = rng(opts.seed);
  const sites = opts.sites;
  const pts = sites.map((s) => new THREE.Vector2(s.x, s.z));
  const network = spanningNetwork(pts, delaunayEdges(pts));
  const grid = new PathGrid(terrain, opts);
  const field = new PathField();
  const pathMat = glyphMaterial(MAT.path);
  const meshes: THREE.Object3D[] = [];
  const strip = (line: THREE.Vector2[], width: number) => {
    field.addLine(line);
    const mesh = new THREE.Mesh(pathStrip(line, width, terrain), pathMat);
    scene.add(mesh);
    meshes.push(mesh);
  };

  // 1. Route every link centre to centre. Short links first, so the long
  // ones can merge into them.
  const order = [...network].sort((a, b) => pts[a[0]].distanceTo(pts[a[1]]) - pts[b[0]].distanceTo(pts[b[1]]));
  const routes: { a: number; b: number; raw: THREE.Vector2[] }[] = [];
  /** Per site: the direction each arriving route comes in from, and which route end it is. */
  const arrivals = sites.map(() => [] as { dir: THREE.Vector2; route: number; end: 0 | 1 }[]);
  for (const [a, b] of order) {
    const raw = grid.route(pts[a], pts[b]);
    if (!raw) continue;
    const k = routes.push({ a, b, raw }) - 1;
    arrivals[a].push({ dir: raw[Math.min(raw.length - 1, 8)].clone().sub(pts[a]), route: k, end: 0 });
    arrivals[b].push({ dir: raw[Math.max(0, raw.length - 9)].clone().sub(pts[b]), route: k, end: 1 });
  }

  // 2. Villages: WFC lanes on a grid turned to face the first arriving path.
  const sink = new PartSink();
  const squares: THREE.Vector3[] = [];
  const lamps: THREE.Vector3[] = [];
  let compounds = 0;
  const colliders: Colliders = { circles: [], boxes: [] };
  const allLots: { x: number; z: number; r: number }[] = [];
  const laneLines: THREE.Vector2[][] = [];
  /** Per route end inside a village: where the lane meets the village edge. */
  const gates = new Map<string, THREE.Vector2>();
  const villages: { si: number; lanes: number[]; turn: number; toWorld: (gx: number, gz: number) => THREE.Vector2 }[] = [];
  sites.forEach((site, si) => {
    if (site.kind !== 'village' || !arrivals[si].length) return;
    const lead = arrivals[si][0].dir;
    const heading = Math.atan2(lead.x, lead.y);
    // Snap so the grid's south side faces the lead path exactly.
    const turn = heading;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const toWorld = (gx: number, gz: number) => {
      const lx = (gx - (STREET_SIZE - 1) / 2) * STREET_CELL;
      const lz = (gz - (STREET_SIZE - 1) / 2) * STREET_CELL;
      return new THREE.Vector2(site.x + lx * c + lz * s, site.z - lx * s + lz * c);
    };
    const toGrid = (d: THREE.Vector2) => new THREE.Vector2(d.x * c - d.y * s, d.x * s + d.y * c);
    // Each arriving path enters through the side it comes from; two paths
    // on one side take different cells.
    const used = new Set<string>();
    const entries = arrivals[si].map((arr) => {
      const g = toGrid(arr.dir);
      const side = Math.abs(g.x) > Math.abs(g.y) ? (g.x > 0 ? E : W) : g.y > 0 ? S : N;
      const along = side === E || side === W ? g.y : g.x;
      let at = THREE.MathUtils.clamp(Math.floor(along / STREET_CELL + STREET_SIZE / 2), 1, STREET_SIZE - 2);
      if (used.has(`${side}:${at}`)) at = at === 1 ? 2 : 1;
      used.add(`${side}:${at}`);
      const [, dx, dz] = DIRS.find((d) => d[0] === side)!;
      const gx = dx ? (dx > 0 ? STREET_SIZE - 0.45 : -0.55) : at;
      const gz = dz ? (dz > 0 ? STREET_SIZE - 0.45 : -0.55) : at;
      gates.set(`${arr.route}:${arr.end}`, toWorld(gx, gz));
      return { side, at };
    });
    const lanes = collapseStreets(STREET_SIZE, entries, opts.seed * 977 + si * 31);
    if (!lanes.length) {
      entries.forEach((_, i) => gates.delete(`${arrivals[si][i].route}:${arrivals[si][i].end}`));
      return;
    }
    villages.push({ si, lanes, turn, toWorld });

    // Lane strips: centre of each lane cell out to the sides it opens on.
    for (let cell = 0; cell < lanes.length; cell++) {
      const t = lanes[cell];
      if (!t) continue;
      const gx = cell % STREET_SIZE;
      const gz = Math.floor(cell / STREET_SIZE);
      for (const [bit, dx, dz] of DIRS) {
        if (!(t & bit)) continue;
        const from = toWorld(gx, gz);
        const to = toWorld(gx + dx * 0.55, gz + dz * 0.55);
        const line = [from, from.clone().lerp(to, 0.5), to];
        laneLines.push(line);
        strip(line, 3.2);
      }
    }

    // The village square: the lane cell with the most sockets.
    const bits = (v: number) => [N, E, S, W].filter((b) => v & b).length;
    let hub = lanes.findIndex((t) => t);
    lanes.forEach((t, cell) => {
      if (bits(t) > bits(lanes[hub])) hub = cell;
    });
    const sq = toWorld(hub % STREET_SIZE, Math.floor(hub / STREET_SIZE));
    squares.push(new THREE.Vector3(sq.x, terrain.heightAt(sq.x, sq.y), sq.y));
  });

  // 3. Paths: trim each route at the village edge and end it on the lane.
  const inside = (si: number, p: THREE.Vector2) => {
    const v = sites[si];
    if (v.kind !== 'village') return false;
    const turn = villages.find((w) => w.si === si)?.turn;
    if (turn === undefined) return false;
    const d = p.clone().sub(pts[si]).rotateAround(new THREE.Vector2(), turn);
    return Math.max(Math.abs(d.x), Math.abs(d.y)) < (STREET_SIZE * STREET_CELL) / 2;
  };
  const paths: THREE.Vector2[][] = [];
  routes.forEach(({ a, b, raw }, k) => {
    let line = raw;
    const ga = gates.get(`${k}:0`);
    const gb = gates.get(`${k}:1`);
    if (ga) line = [ga, ...line.filter((p) => !inside(a, p))];
    if (gb) line = [...line.filter((p) => !inside(b, p)), gb];
    if (line.length < 2) return;
    const smooth = chaikin(line, 3);
    paths.push(smooth);
    strip(smooth, 2.6);
  });

  // 4. Lots: an open cell beside a lane holds one house, door toward the lane.
  for (const { si, lanes, turn, toWorld } of villages) {
    const placed: Box[] = [];
    for (let cell = 0; cell < lanes.length; cell++) {
      if (lanes[cell]) continue;
      const gx = cell % STREET_SIZE;
      const gz = Math.floor(cell / STREET_SIZE);
      const face = DIRS.find(([, dx, dz]) => {
        const nx = gx + dx;
        const nz = gz + dz;
        return nx >= 0 && nz >= 0 && nx < STREET_SIZE && nz < STREET_SIZE && lanes[nz * STREET_SIZE + nx];
      });
      if (!face) continue;
      const p = toWorld(gx - face[1] * 0.1, gz - face[2] * 0.1);
      const hs = [-3.5, 3.5].flatMap((dx) => [-3.5, 3.5].map((dz) => terrain.heightAt(p.x + dx, p.y + dz)));
      const lo = Math.min(...hs);
      if (Math.max(...hs) - lo > 1.4) continue;
      // Local +z is the door; turn it toward the lane.
      const doorDir = new THREE.Vector2(face[1], face[2]).rotateAround(new THREE.Vector2(), -turn);
      const spec = {
        at: new THREE.Vector3(p.x, lo, p.y),
        rot: Math.atan2(doorDir.x, doorDir.y) + (rand() - 0.5) * 0.12,
        seed: opts.seed * 7 + si * 101 + cell * 13,
      };
      // Expand once into a scratch sink to see the footprint; keep the lot
      // only if nothing lands on a lane, a path or a neighbour.
      const probe = buildCompound(new PartSink(), spec);
      const foot: Box[] = [...probe.boxes, ...probe.circles.map((ci) => ({ x: ci.x, z: ci.z, halfW: ci.r, halfD: ci.r, rot: 0 }))];
      const clear =
        foot.every((bx) => field.dist(bx.x, bx.z) > Math.min(bx.halfW, bx.halfD) + 1.6) &&
        foot.every((bx) => placed.every((o) => !boxesOverlap(bx, o)));
      if (!clear) continue;
      placed.push(...foot);
      allLots.push({ x: p.x, z: p.y, r: probe.radius * 0.8 });
      const res = buildCompound(sink, spec);
      colliders.boxes.push(...res.boxes);
      colliders.circles.push(...res.circles);
      lamps.push(res.lamp);
      compounds++;
    }
  }
  meshes.push(...sink.build(scene));
  return {
    sites,
    network: network.map(([a, b]) => [sites[a], sites[b]]),
    paths,
    lanes: laneLines,
    field,
    squares,
    compounds,
    meshes,
    lamps,
    lots: allLots,
    colliders,
  };
}
