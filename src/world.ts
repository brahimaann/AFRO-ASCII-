import * as THREE from 'three';
import { MAT } from './glyphs';
import { glyphMaterial, dustMaterial, shared } from './sceneMaterial';
import { waterMaterial } from './waterMaterial';
import { Terrain, WATER_Y } from './procgen/terrain';
import type { Continent } from './procgen/continent';
import { buildHamlet } from './procgen/hamlet';
import { layoutSettlement, pickVillageSites, villagePads, type PathField } from './procgen/settlement';

/** Seeded random so the world is the same on every load. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const PLAZA = new THREE.Vector2(0, -14);
const PLAZA_R = 10;
const FIELD_R = 55;

export const BASIN = new THREE.Vector2(-3, -12);
const BASIN_R = 4.5;
const ROAD_A = new THREE.Vector2(20, 34);
const ROAD_B = new THREE.Vector2(0, -12);

function distToRoad(x: number, z: number): number {
  const ab = ROAD_B.clone().sub(ROAD_A);
  const t = THREE.MathUtils.clamp(new THREE.Vector2(x, z).sub(ROAD_A).dot(ab) / ab.lengthSq(), 0, 1);
  return new THREE.Vector2(x, z).distanceTo(ROAD_A.clone().addScaledVector(ab, t));
}

/** 1 where the land must stay level: the outpost core and the road. */
function flatMask(x: number, z: number): number {
  const core = 1 - THREE.MathUtils.smoothstep(Math.hypot(x, z + 10), 26, 40);
  const road = 1 - THREE.MathUtils.smoothstep(distToRoad(x, z), 3, 9);
  return Math.max(core, road);
}

/** Set once the settlement is laid out: its paths, and its house lots. */
let paths: PathField | null = null;
let lots: { x: number; z: number; r: number }[] = [];
function distToPath(x: number, z: number): number {
  return paths ? paths.dist(x, z) : 8;
}

/** True where the ground is bare: the courtyard, the basin, the roads and paths, and village lots. */
function isBare(x: number, z: number): boolean {
  if (Math.hypot(x - PLAZA.x, z - PLAZA.y) < PLAZA_R) return true;
  if (Math.hypot(x - BASIN.x, z - BASIN.y) < BASIN_R + 1) return true;
  if (lots.some((l) => Math.hypot(l.x - x, l.z - z) < l.r)) return true;
  return Math.min(distToRoad(x, z), distToPath(x, z)) < 1.8 + Math.sin(x * 0.7 + z * 0.3) * 0.4;
}

/**
 * 0 at the edge of bare ground, rising to 1 about four units out: a band of
 * bare earth and sparse short tufts instead of a hard grass-to-plaza cut.
 */
function edgeFade(x: number, z: number): number {
  const plaza = Math.hypot(x - PLAZA.x, z - PLAZA.y) - PLAZA_R;
  const road = Math.min(distToRoad(x, z), distToPath(x, z)) - 1.8;
  return THREE.MathUtils.smoothstep(Math.min(plaza, road), 0, 4);
}

/**
 * A Sudano-Sahelian banco tower: tapered mud walls, toron beams sticking
 * out, spiked crown, and a copper resonator ring with a lantern on top.
 */
function bancoTower(height: number, width: number, ruined = false): { group: THREE.Group; lamp: THREE.Vector3 } {
  // The doorway faces +z (toward the plaza and the path); its lamp hangs just outside.
  const group = new THREE.Group();
  const banco = glyphMaterial(MAT.banco);
  // Toron beams are small detail: kept out of the Sobel edge mask.
  const tor = glyphMaterial(MAT.wood, { detail: true });
  const copper = glyphMaterial(MAT.glow, { emissive: 0.55 });
  const lantern = glyphMaterial(MAT.glow, { emissive: 1 });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(width * 0.38, width * 0.55, height, 4, 1), banco);
  body.rotation.y = Math.PI / 4;
  body.position.y = height / 2;
  group.add(body);

  // Toron: rows of wooden beams poking out of the walls.
  const beam = new THREE.BoxGeometry(0.18, 0.18, 0.9);
  for (let level = 1; level <= 3; level++) {
    const y = (height * level) / 4;
    const r = width * (0.55 - (0.17 * y) / height) * 0.72;
    for (let side = 0; side < 4; side++) {
      for (let k = -1; k <= 1; k++) {
        const m = new THREE.Mesh(beam, tor);
        const a = (side * Math.PI) / 2;
        m.position.set(Math.sin(a) * r + Math.cos(a) * k * 0.7, y, Math.cos(a) * r - Math.sin(a) * k * 0.7);
        m.rotation.y = a;
        group.add(m);
      }
    }
  }

  // Spiked crown (a ruin has lost most of it).
  const spike = new THREE.ConeGeometry(0.25, 1.1, 4);
  for (let i = 0; i < (ruined ? 1 : 4); i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const m = new THREE.Mesh(spike, banco);
    m.position.set(Math.sin(a) * width * 0.3, height + 0.5, Math.cos(a) * width * 0.3);
    group.add(m);
  }

  const ring = new THREE.Mesh(new THREE.TorusGeometry(width * 0.48, 0.12, 6, 20), copper);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = height * 0.62;
  group.add(ring);

  if (!ruined) {
    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 6), lantern);
    crown.position.y = height + 1.3;
    group.add(crown);
  }

  // Dark doorway with an amber lamp beside it.
  const front = width * 0.55 * 0.75;
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.0, 0.3), glyphMaterial(MAT.wood));
  door.position.set(0, 1.0, front);
  group.add(door);
  const lampPos = new THREE.Vector3(0.95, 2.1, front + 0.35);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), lantern);
  lamp.position.copy(lampPos);
  group.add(lamp);

  return { group, lamp: lampPos.clone() };
}

function baobab(scale: number): THREE.Group {
  const group = new THREE.Group();
  const wood = glyphMaterial(MAT.wood);
  const leaves = glyphMaterial(MAT.leaves);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(1.4 * scale, 2.0 * scale, 7 * scale, 10), wood);
  trunk.position.y = 3.5 * scale;
  group.add(trunk);
  const rand = rng(Math.floor(scale * 1000));
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + rand();
    const len = (2.5 + rand() * 1.5) * scale;
    const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.15 * scale, 0.4 * scale, len, 5), wood);
    branch.position.set(Math.sin(a) * len * 0.35, 7 * scale + len * 0.3, Math.cos(a) * len * 0.35);
    branch.rotation.set(Math.cos(a) * 0.8, 0, -Math.sin(a) * 0.8);
    group.add(branch);
    const clump = new THREE.Mesh(new THREE.IcosahedronGeometry((0.9 + rand() * 0.6) * scale, 0), leaves);
    clump.position.set(Math.sin(a) * len * 0.75, 7 * scale + len * 0.65, Math.cos(a) * len * 0.75);
    group.add(clump);
  }
  return group;
}

function grassField(terrain: Terrain): THREE.InstancedMesh {
  // One blade: a thin triangle, height 1, base at y = 0.
  const blade = new THREE.BufferGeometry();
  blade.setAttribute('position', new THREE.Float32BufferAttribute([-0.16, 0, 0, 0.16, 0, 0, 0, 1, 0], 3));
  blade.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0.6, 0.8, 0, 0.6, 0.8, 0, 0.6, 0.8], 3));

  const max = 120000;
  const mesh = new THREE.InstancedMesh(blade, glyphMaterial(MAT.grass, { side: THREE.DoubleSide }), max);
  const rand = rng(7);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  let placed = 0;
  // About 30 tries per square unit; stealth patches keep nearly all of them,
  // tufts keep one in twenty.
  const tries = Math.round(30 * Math.PI * FIELD_R * FIELD_R);
  for (let k = 0; k < tries && placed < max; k++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * FIELD_R;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (isBare(x, z)) continue;
    const density = terrain.grassDensity(x, z);
    if (rand() > density * edgeFade(x, z)) continue;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI);
    // Stealth patches stand tall; tufts are short. Both shorten near the
    // plaza and road edges.
    const tall = density >= 1;
    const h = (tall ? 1.0 + rand() * 0.6 : 0.35 + rand() * 0.35) * (0.45 + 0.55 * edgeFade(x, z));
    s.set(1, h, 1);
    p.set(x, terrain.heightAt(x, z), z);
    m.compose(p, q, s);
    mesh.setMatrixAt(placed++, m);
  }
  mesh.count = placed;
  mesh.frustumCulled = false;
  return mesh;
}

function dust(): THREE.Points {
  const rand = rng(99);
  const pts: number[] = [];
  for (let i = 0; i < 900; i++) pts.push(rand() * 80, 0.3 + rand() * 4, rand() * 80);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const points = new THREE.Points(geo, dustMaterial());
  points.frustumCulled = false;
  return points;
}

/** Solid round footprint on the ground plane (towers, trunks, basin). */
export interface CircleCollider {
  x: number;
  z: number;
  r: number;
}
/** Solid oriented box on the ground plane; rot matches the mesh's rotation.y. */
export interface BoxCollider {
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  rot: number;
}
export interface Colliders {
  circles: CircleCollider[];
  boxes: BoxCollider[];
}

export function buildWorld(scene: THREE.Scene, continent: Continent): {
  dust: THREE.Object3D;
  /** Static lamps, handed to the LightManager. */
  lamps: { pos: THREE.Vector3; power: number; flicker: number; color: string; radius: number }[];
  noReflect: THREE.Object3D[];
  colliders: Colliders;
  braziers: THREE.Vector3[];
  terrain: Terrain;
  /** True on the home land's bare ground (plaza, roads, paths, lots): no streamed grass there. */
  isBare: (x: number, z: number) => boolean;
  hamlet: { compounds: number; parts: number; drawCalls: number };
  settlement: { sites: { x: number; z: number; kind: string }[]; links: number; paths: number; villageCompounds: number; squares: THREE.Vector3[]; lines: number[][][]; lots: { x: number; z: number; r: number }[] };
} {
  const colliders: Colliders = { circles: [], boxes: [] };
  // Procedural land: savanna, the Dune Sea to the north and a river to the west.
  // Village sites come first: the terrain levels a pad under each one.
  const HAMLET = new THREE.Vector2(32, 6);
  const probe = new Terrain(11, () => 0);
  const sites = pickVillageSites((x, z) => probe.riverDist(x, z), {
    seed: 3,
    fixed: [
      { x: ROAD_A.x, z: ROAD_A.y, kind: 'gate' },
      { x: HAMLET.x, z: HAMLET.y, kind: 'hamlet' },
    ],
    villages: 4,
    keepOut: (x, z, r) => Math.hypot(x, z + 10) < 30 + r || distToRoad(x, z) < r,
  });
  const pads = villagePads(sites);
  const terrain = new Terrain(11, (x, z) => Math.max(flatMask(x, z), pads(x, z)));
  // Beyond the home land, Alkebulan: the terrain chunks are streamed in main.
  terrain.continent = continent;

  // Paths between the outpost gate, the east hamlet and the villages
  // (Delaunay graph -> spanning tree -> A* routes), and WFC village lanes.
  const settlement = layoutSettlement(scene, terrain, {
    seed: 3,
    sites,
    impassable: (x, z) => Math.hypot(x, z + 10) < 30,
    road: (x, z) => distToRoad(x, z) < 2.5,
  });
  paths = settlement.field;
  lots = settlement.lots;
  colliders.circles.push(...settlement.colliders.circles);
  colliders.boxes.push(...settlement.colliders.boxes);

  // The plaza floor carries the mudcloth motif.
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(PLAZA_R, 48), glyphMaterial(MAT.ground, { motif: true }));
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.set(PLAZA.x, 0.02, PLAZA.y);
  scene.add(plaza);
  const grass = grassField(terrain);
  scene.add(grass);
  const dustPoints = dust();
  scene.add(dustPoints);

  const lamps: { pos: THREE.Vector3; power: number; flicker: number; color: string }[] = [];

  // An asymmetric Sahelian outpost: towers of different heights and ages,
  // turned toward the courtyard, with a ruin on the west side.
  const towers: [number, number, number, number, boolean][] = [
    // x, z, height, width, ruined
    [-11, -22, 13, 4.4, false],
    [6, -25, 17, 5, false],
    [15, -12, 8, 3.4, false],
    [-17, -6, 5, 3.0, true],
    [12, -31, 10, 3.8, false],
  ];
  for (const [x, z, h, w, ruined] of towers) {
    const { group, lamp } = bancoTower(h, w, ruined);
    group.position.set(x, 0, z);
    group.rotation.y = Math.atan2(PLAZA.x - x, PLAZA.y + 4 - z) + (ruined ? 0.6 : 0);
    group.updateMatrixWorld();
    scene.add(group);
    // The base is a square of half-diagonal 0.55w; 0.5w sits between its
    // inscribed and circumscribed circles.
    colliders.circles.push({ x, z, r: w * 0.5 });
    if (!ruined) lamps.push({ pos: group.localToWorld(lamp), power: 0.7, flicker: 0.15, color: '#F2C94C' }); // astral gold lantern
  }

  // Broken banco walls, offset and angled rather than one straight line.
  const walls: [number, number, number, number, number][] = [
    // x, z, length, height, rotation
    [-4, -28, 10, 2.6, 0.12],
    [4.5, -31, 5, 2.2, -0.25],
    [-19, -15, 5, 1.3, 1.25],
    [19, -20, 6, 1.8, -1.1],
  ];
  for (const [x, z, len, h, rot] of walls) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(len, h, 0.9), glyphMaterial(MAT.banco));
    wall.position.set(x, h / 2, z);
    wall.rotation.y = rot;
    scene.add(wall);
    colliders.boxes.push({ x, z, halfW: len / 2, halfD: 0.45, rot });
  }

  // Sunken water basin: a stone rim around dark water.
  const rim = new THREE.Mesh(new THREE.TorusGeometry(BASIN_R + 0.3, 0.35, 6, 40), glyphMaterial(MAT.banco));
  rim.rotation.x = Math.PI / 2;
  rim.position.set(BASIN.x, 0.2, BASIN.y);
  scene.add(rim);
  const water = new THREE.Mesh(new THREE.CircleGeometry(BASIN_R, 48), waterMaterial());
  water.rotation.x = -Math.PI / 2;
  water.position.set(BASIN.x, WATER_Y, BASIN.y);
  scene.add(water);
  shared.uBasin.value.set(BASIN.x, WATER_Y, BASIN.y);
  colliders.circles.push({ x: BASIN.x, z: BASIN.y, r: BASIN_R + 0.5 });

  // Staggered braziers.
  const braziers: [number, number][] = [
    [5, -4],
    [-9, -7],
    [7, -17],
    [-2, -21],
    [15, 12],
    // One on each village square, set a little off the crossing.
    ...settlement.squares.map((q): [number, number] => [q.x + 2.2, q.z + 2.2]),
  ];
  for (const [x, z] of braziers) {
    const brazier = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.22, 0.6, 6), glyphMaterial(MAT.glow, { emissive: 1 }));
    brazier.position.set(x, terrain.heightAt(x, z) + 0.4, z);
    scene.add(brazier);
    colliders.circles.push({ x, z, r: 0.45 });
    lamps.push({ pos: brazier.position.clone().setY(1.2), power: 1, flicker: 0.3, color: '#FF9E3D' }); // amber fire
  }

  const trees: [number, number, number][] = [
    [-20, 6, 1],
    [24, -2, 1.2],
    [-30, -24, 1.4],
    [16, 22, 0.9],
  ];
  for (const [x, z, sc] of trees) {
    const t = baobab(sc);
    t.position.set(x, terrain.heightAt(x, z) - 0.3, z);
    t.rotation.y = x;
    scene.add(t);
    colliders.circles.push({ x, z, r: 2.0 * sc });
  }

  // A hamlet of grammar-built banco compounds east of the courtyard, facing a
  // shared yard. Lots avoid the road, the plaza and everything placed above.
  const hamlet = buildHamlet(scene, terrain, colliders, {
    center: HAMLET,
    radius: 20,
    count: 7,
    seed: 5,
    blocked: (x, z, r) =>
      distToRoad(x, z) < r + 1.5 ||
      distToPath(x, z) < r ||
      Math.hypot(x - PLAZA.x, z - PLAZA.y) < PLAZA_R + r ||
      colliders.circles.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + r) ||
      colliders.boxes.some((bx) => Math.hypot(bx.x - x, bx.z - z) < bx.halfW + r),
  });
  hamlet.lamps.forEach((pos) => lamps.push({ pos, power: 0.6, flicker: 0.25, color: '#FF9E3D' }));
  settlement.lamps.forEach((pos) => lamps.push({ pos, power: 0.6, flicker: 0.25, color: '#FF9E3D' }));

  return {
    hamlet: { compounds: hamlet.compounds, parts: hamlet.parts, drawCalls: hamlet.drawCalls },
    settlement: {
      sites: settlement.sites,
      links: settlement.network.length,
      paths: settlement.paths.length,
      villageCompounds: settlement.compounds,
      squares: settlement.squares,
      // For the debug map and tests.
      lines: [...settlement.paths, ...settlement.lanes].map((l) => l.map((p) => [p.x, p.y])),
      lots: settlement.lots,
    },
    dust: dustPoints,
    lamps: lamps.map((l) => ({ ...l, radius: 14 })),
    noReflect: [plaza, grass, water, dustPoints],
    colliders,
    braziers: braziers.map(([x, z]) => new THREE.Vector3(x, terrain.heightAt(x, z) + 0.7, z)),
    terrain,
    isBare,
  };
}
