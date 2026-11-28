import * as THREE from 'three';
import { MAT } from './glyphs';
import { glyphMaterial, dustMaterial, shared, MAX_LAMPS } from './sceneMaterial';

/** Seeded random so the world is the same on every load. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** Smooth 2D value noise in [0, 1], used to clump the grass. */
function valueNoise(x: number, z: number): number {
  const h = (i: number, j: number) => {
    const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fz = z - zi;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const a = h(xi, zi) + (h(xi + 1, zi) - h(xi, zi)) * sx;
  const b = h(xi, zi + 1) + (h(xi + 1, zi + 1) - h(xi, zi + 1)) * sx;
  return a + (b - a) * sz;
}

/** Grass density: clumps with bare soil showing between them. */
function clump(x: number, z: number): number {
  const n = 0.65 * valueNoise(x * 0.12, z * 0.12) + 0.35 * valueNoise(x * 0.35 + 17, z * 0.35 - 9);
  return Math.min(1, Math.max(0, (n - 0.38) / 0.25));
}

const PLAZA = new THREE.Vector2(0, -14);
const PLAZA_R = 10;
const FIELD_R = 55;

/** True where the ground is bare: the plaza and the path leading to it. */
function isBare(x: number, z: number): boolean {
  if (Math.hypot(x - PLAZA.x, z - PLAZA.y) < PLAZA_R) return true;
  const pathX = Math.sin(z * 0.12) * 3;
  return z > PLAZA.y && z < 40 && Math.abs(x - pathX) < 1.6;
}

/**
 * A Sudano-Sahelian banco tower: tapered mud walls, toron beams sticking
 * out, spiked crown, and a copper resonator ring with a lantern on top.
 */
function bancoTower(height: number, width: number): { group: THREE.Group; lamp: THREE.Vector3 } {
  // The doorway faces +z (toward the plaza and the path); its lamp hangs just outside.
  const group = new THREE.Group();
  const banco = glyphMaterial(MAT.banco);
  const wood = glyphMaterial(MAT.wood);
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
        const m = new THREE.Mesh(beam, wood);
        const a = (side * Math.PI) / 2;
        m.position.set(Math.sin(a) * r + Math.cos(a) * k * 0.7, y, Math.cos(a) * r - Math.sin(a) * k * 0.7);
        m.rotation.y = a;
        group.add(m);
      }
    }
  }

  // Spiked crown.
  const spike = new THREE.ConeGeometry(0.25, 1.1, 4);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const m = new THREE.Mesh(spike, banco);
    m.position.set(Math.sin(a) * width * 0.3, height + 0.5, Math.cos(a) * width * 0.3);
    group.add(m);
  }

  const ring = new THREE.Mesh(new THREE.TorusGeometry(width * 0.48, 0.12, 6, 20), copper);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = height * 0.62;
  group.add(ring);

  const crown = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 6), lantern);
  crown.position.y = height + 1.3;
  group.add(crown);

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

function grassField(): THREE.InstancedMesh {
  // One blade: a thin triangle, height 1, base at y = 0.
  const blade = new THREE.BufferGeometry();
  blade.setAttribute('position', new THREE.Float32BufferAttribute([-0.16, 0, 0, 0.16, 0, 0, 0, 1, 0], 3));
  blade.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0.6, 0.8, 0, 0.6, 0.8, 0, 0.6, 0.8], 3));

  const count = 110000;
  const mesh = new THREE.InstancedMesh(blade, glyphMaterial(MAT.grass, { side: THREE.DoubleSide }), count);
  const rand = rng(7);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  let placed = 0;
  while (placed < count) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * FIELD_R;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (isBare(x, z) || rand() > clump(x, z)) continue;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI);
    const h = 0.6 + rand() * 0.9;
    s.set(1, h, 1);
    p.set(x, 0, z);
    m.compose(p, q, s);
    mesh.setMatrixAt(placed++, m);
  }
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

export function buildWorld(scene: THREE.Scene): { dust: THREE.Object3D } {
  const ground = new THREE.Mesh(new THREE.CircleGeometry(FIELD_R + 30, 64), glyphMaterial(MAT.ground));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  // The plaza floor carries the mudcloth motif.
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(PLAZA_R, 48), glyphMaterial(MAT.ground, { motif: true }));
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.set(PLAZA.x, 0.02, PLAZA.y);
  scene.add(plaza);
  scene.add(grassField());
  const dustPoints = dust();
  scene.add(dustPoints);

  const lamps: THREE.Vector3[] = [];
  const towers: [number, number, number, number][] = [
    // x, z, height, width
    [-8, -20, 11, 4.2],
    [8, -20, 11, 4.2],
    [0, -24, 15, 5],
    [-13, -9, 7, 3.2],
    [13, -9, 7, 3.2],
  ];
  for (const [x, z, h, w] of towers) {
    const { group, lamp } = bancoTower(h, w);
    group.position.set(x, 0, z);
    scene.add(group);
    group.rotation.y = Math.atan2(PLAZA.x - x, PLAZA.y + 6 - z);
    group.updateMatrixWorld();
    lamps.push(group.localToWorld(lamp));
  }

  // A low banco wall closing the back of the plaza.
  const wall = new THREE.Mesh(new THREE.BoxGeometry(22, 2.4, 1), glyphMaterial(MAT.banco));
  wall.position.set(0, 1.2, -27);
  scene.add(wall);

  // Braziers at the path's entrance and in the plaza.
  const braziers: [number, number][] = [
    [2.5, -3],
    [-2.5, -3],
    [0, -14],
  ];
  for (const [x, z] of braziers) {
    const brazier = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.22, 0.6, 6), glyphMaterial(MAT.glow, { emissive: 0.85 }));
    brazier.position.set(x, 0.4, z);
    scene.add(brazier);
    lamps.push(brazier.position.clone().setY(1.2));
  }

  const trees: [number, number, number][] = [
    [-20, 6, 1],
    [24, -2, 1.2],
    [-30, -24, 1.4],
    [16, 22, 0.9],
  ];
  for (const [x, z, sc] of trees) {
    const t = baobab(sc);
    t.position.set(x, 0, z);
    t.rotation.y = x;
    scene.add(t);
  }

  shared.uLamps.value.forEach((v, i) => {
    if (i < lamps.length && i < MAX_LAMPS) v.copy(lamps[i]);
  });
  return { dust: dustPoints };
}
