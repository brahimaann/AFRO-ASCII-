import * as THREE from 'three';
import { MAT } from '../glyphs';
import { glyphMaterial } from '../sceneMaterial';
import { PartSink, registerPart, rng, buildCompound } from './buildingGrammar';
import { frame, registerCoastParts, type Built } from './coastGrammar';

/**
 * Building grammars for the other peoples of the Confederation. Each takes
 * its forms from the lore dossier's architecture notes:
 *
 *   Ayiti-Kromanti     -> GingerbreadHouse, Peristil (lakou centre), Stockade
 *   Angola Janga       -> QuilomboHouse, Roda (capoeira ring), Palisade
 *   Bioho-Choco        -> StiltHouse + Boardwalk, CanoeLanding
 *   Ife-Edo            -> ImpluviumCompound, BronzeShrine
 *   Asanteman-Adinkra  -> CourtyardHouse (four rooms, adinkra band), StoolHouse
 *   Uswahilini-Kaskazi -> CoralHouse (carved door), PillarTomb
 *   Aksum-Lalibela     -> Tukul, Stela, RockChurch
 *   Kush-Dzimbabwe     -> Enclosure + ConicalTower, Pyramid, Daga hut
 *   Kel Tagelmust      -> Tent, Well
 *   Malambo-Chincha    -> AdobeRow (callejon house), CofradiaChapel (bell gable)
 *   Yanga-Chica        -> Redondo, Cabildo, Artesa (dance trough)
 *   Crossing Guilds    -> TerraceHouse (brick, slate, chimneys), GuildHall
 *   Janjira-Habsha     -> BasaltHouse, Dargah (dome and green flag), Bastion
 *
 * All of them instance through the shared PartSink, like the banco and coast
 * grammars.
 */

const box = () => new THREE.BoxGeometry(1, 1, 1);
const cyl = (top: number, seg: number) => () => {
  const g = new THREE.CylinderGeometry(top, 0.5, 1, seg);
  g.translate(0, 0.5, 0);
  return g;
};
const cone = (seg: number) => () => {
  const g = new THREE.ConeGeometry(0.5, 1, seg);
  if (seg === 4) g.rotateY(Math.PI / 4);
  g.translate(0, 0.5, 0);
  const f = g.toNonIndexed();
  f.computeVertexNormals();
  return f;
};
/** A gable prism, base at y = 0, ridge along z. */
const gable = () => {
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
};
/** A lean-to: full height at -z, down to nothing at +z (roofs that slope into a courtyard). */
const leanTo = () => {
  const shape = new THREE.Shape();
  shape.moveTo(-0.5, 0);
  shape.lineTo(0.5, 0);
  shape.lineTo(-0.5, 1);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
  g.translate(0, 0, -0.5);
  g.rotateY(-Math.PI / 2);
  const f = g.toNonIndexed();
  f.computeVertexNormals();
  return f;
};

let registered = false;
export function registerPeoplesParts() {
  if (registered) return;
  registered = true;
  registerCoastParts();
  const stone = () => glyphMaterial(MAT.stone);
  const straw = () => glyphMaterial(MAT.straw);
  registerPart('pp_stone', box, stone);
  registerPart('pp_stone_cyl', cyl(0.5, 12), stone);
  registerPart('pp_stone_taper', cyl(0.3, 10), stone);
  registerPart('pp_pyramid', cone(4), stone);
  registerPart('pp_coral', box, () => glyphMaterial(MAT.coral));
  registerPart('pp_paint', box, () => glyphMaterial(MAT.paint));
  registerPart('pp_banco', box, () => glyphMaterial(MAT.banco));
  registerPart('pp_banco_cyl', cyl(0.48, 12), () => glyphMaterial(MAT.banco));
  registerPart('pp_cone', cone(10), straw);
  registerPart('pp_hip', cone(4), () => glyphMaterial(MAT.wood));
  registerPart('pp_thatch_gable', gable, straw);
  registerPart('pp_lean', leanTo, straw);
  registerPart('pp_cloth', box, () => glyphMaterial(MAT.cloth));
  registerPart('pp_tent', gable, () => glyphMaterial(MAT.rags));
  registerPart('pp_slate', gable, stone);
  registerPart('pp_brick', box, () => glyphMaterial(MAT.banco, { detail: true }));
  registerPart('pp_flag', box, () => glyphMaterial(MAT.leaves, { sway: 1 }));
  registerPart(
    'pp_dome',
    () => new THREE.SphereGeometry(0.5, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
    () => glyphMaterial(MAT.coral),
  );
}

type Put = ReturnType<typeof frame>['put'];
const lamp = (pos: THREE.Vector3, color = '#FF9E3D', power = 0.55, radius = 9) => ({ pos, color, power, radius });
const boxOf = (c: THREE.Vector3, halfW: number, halfD: number, rot: number) => ({ x: c.x, z: c.z, halfW, halfD, rot });

/** Four walls of a rectangular room (open interior), for compounds. */
function walls(put: Put, kind: string, cx: number, cz: number, w: number, d: number, h: number, t = 0.4) {
  put(kind, cx, h / 2, cz - d / 2, w, h, t);
  put(kind, cx, h / 2, cz + d / 2, w, h, t);
  put(kind, cx - w / 2, h / 2, cz, t, h, d);
  put(kind, cx + w / 2, h / 2, cz, t, h, d);
}

// ------------------------------------------------------------- Ayiti-Kromanti

/** A gingerbread house: timber on a stone base, a steep hip roof, a fretwork gallery. */
export function gingerbreadHouse(sink: PartSink, at: THREE.Vector3, rot: number, seed: number): Built {
  const rand = rng(seed);
  const { put, world } = frame(sink, at, rot);
  const w = 5 + rand() * 1.5;
  const d = 5 + rand() * 2;
  const h = 3.2 + rand() * 0.6;
  put('pp_stone', 0, 0.3, 0, w + 0.4, 0.8, d + 0.4);
  put('fc_clap', 0, 0.7 + h / 2, 0, w, h, d);
  put('pp_hip', 0, 0.7 + h, 0, (w + 1.4) * 1.414, 3.2 + rand(), (d + 1.4) * 1.414);
  // Gallery: posts and a band of painted fretwork under the eaves.
  const gz = d / 2 + 1.1;
  for (let k = -1; k <= 1; k++) put('fc_post', (k * w) / 2.2, 0.7 + h / 2, gz, 0.18, h, 0.18);
  put('pp_paint', 0, 0.7 + h - 0.35, gz, w, 0.35, 0.1);
  put('fc_slab', 0, 0.75, d / 2 + 0.6, w, 0.15, 1.2);
  put('fc_door', 0, 0.7 + 1.0, d / 2 + 0.03, 0.9, 2.0, 0.1);
  for (const sx of [-1, 1]) put('pp_paint', sx * w * 0.3, 0.7 + h * 0.6, d / 2 + 0.04, 0.7, 1.1, 0.06);
  return { boxes: [boxOf(world(0, 0, 0.5), w / 2 + 0.4, d / 2 + 1.3, rot)], circles: [], lamps: [lamp(world(w / 2 - 0.4, 0.7 + h - 0.6, gz))] };
}

/** The peristil: an open roof on posts around the painted centre pole (poto mitan). */
export function peristil(sink: PartSink, at: THREE.Vector3, rot: number): Built {
  const { put, world } = frame(sink, at, rot);
  const s = 7;
  for (const x of [-1, 1]) for (const z of [-1, 1]) put('fc_post', (x * s) / 2, 1.7, (z * s) / 2, 0.3, 3.4, 0.3);
  put('pp_hip', 0, 3.4, 0, s * 1.6, 2.2, s * 1.6);
  put('pp_paint', 0, 1.8, 0, 0.45, 3.6, 0.45);
  put('pp_stone', 0, 0.1, 0, s, 0.2, s);
  return { boxes: [], circles: [{ x: at.x, z: at.z, r: 0.6 }], lamps: [lamp(world(0, 2.6, 0), '#F2C94C', 0.9, 14)] };
}

/** A ring of sharpened posts with a gate gap, for hilltop stockades and forest palisades. */
export function palisade(sink: PartSink, at: THREE.Vector3, r: number, gateAt: number, seed: number): Built {
  const rand = rng(seed);
  const out: Built = { boxes: [], circles: [], lamps: [] };
  const n = Math.round((Math.PI * 2 * r) / 0.7);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    let gap = a - gateAt;
    gap = Math.atan2(Math.sin(gap), Math.cos(gap));
    if (Math.abs(gap) < 3.2 / r) continue;
    const x = at.x + Math.sin(a) * r;
    const z = at.z + Math.cos(a) * r;
    const h = 3 + rand() * 0.9;
    const { put } = frame(sink, new THREE.Vector3(x, at.y, z), a);
    put('fc_post', 0, h / 2 - 0.4, 0, 0.42, h, 0.42);
    put('pp_hip', 0, h - 0.4, 0, 0.5, 0.6, 0.5);
    if (i % 3 === 0) out.circles.push({ x, z, r: 1.1 });
  }
  return out;
}

// ------------------------------------------------------------- Angola Janga

/** A quilombo house: wattle-and-daub walls under a steep palm-thatch gable. */
export function quilomboHouse(sink: PartSink, at: THREE.Vector3, rot: number, seed: number): Built {
  const rand = rng(seed);
  const { put, world } = frame(sink, at, rot);
  const w = 4 + rand() * 1.2;
  const d = 5.5 + rand() * 2;
  const h = 2.2;
  put('pp_banco', 0, h / 2, 0, w, h, d);
  put('pp_thatch_gable', 0, h - 0.1, 0, w + 1.2, 2.8 + rand() * 0.6, d + 1.2);
  put('fc_door', 0, 0.9, d / 2 + 0.03, 0.9, 1.8, 0.1);
  return { boxes: [boxOf(world(0, 0, 0), w / 2 + 0.3, d / 2 + 0.3, rot)], circles: [], lamps: [lamp(world(0, 1.8, d / 2 + 0.8), '#FF9E3D', 0.45, 8)] };
}

/** The roda: a ring of stones where capoeira is played, two berimbau posts at its head. */
export function roda(sink: PartSink, at: THREE.Vector3): Built {
  const { put, world } = frame(sink, at, 0);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    put('pp_stone', Math.sin(a) * 4.5, 0.15, Math.cos(a) * 4.5, 0.6, 0.4, 0.6, a);
  }
  put('fc_post', -0.6, 1.0, -5.2, 0.12, 2.0, 0.12);
  put('fc_post', 0.6, 1.0, -5.2, 0.12, 2.0, 0.12);
  return { boxes: [], circles: [], lamps: [lamp(world(0, 1.2, 0), '#FF9E3D', 0.9, 14)] };
}

// ------------------------------------------------------------- Bioho-Choco

/** A stilt house over the mud: tall piers, a plank deck, a thatched gable. */
export function stiltHouse(sink: PartSink, at: THREE.Vector3, rot: number, seed: number): Built {
  const rand = rng(seed);
  const { put, world } = frame(sink, at, rot);
  const w = 4 + rand();
  const d = 5 + rand() * 1.5;
  const floor = 1.8 + rand() * 0.5;
  const h = 2.4;
  for (const sx of [-1, 1]) for (const sz of [-1, 0, 1]) put('fc_post', (sx * w) / 2, floor / 2 - 0.4, (sz * d) / 2, 0.28, floor + 0.8, 0.28);
  put('fc_slab', 0, floor, 0.6, w + 1.2, 0.2, d + 2.4);
  put('fc_clap', 0, floor + h / 2, 0, w, h, d);
  put('pp_thatch_gable', 0, floor + h - 0.1, 0, w + 1.2, 2.2, d + 1.0);
  // Ladder down to the water.
  for (let k = 0; k < 4; k++) put('fc_slab', 0, (floor * (k + 0.5)) / 4, d / 2 + 1.8 + (3 - k) * 0.3, 1, 0.12, 0.3);
  return { boxes: [boxOf(world(0, 0, 0.6), w / 2 + 0.6, d / 2 + 1.4, rot)], circles: [], lamps: [lamp(world(w / 2, floor + 1.6, d / 2 + 1), '#FF9E3D', 0.5, 9)] };
}

/** A plank walkway on posts between two points. */
export function boardwalk(sink: PartSink, a: THREE.Vector3, b: THREE.Vector3) {
  const len = a.distanceTo(b);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const { put } = frame(sink, mid, Math.atan2(b.x - a.x, b.z - a.z));
  put('fc_slab', 0, 0.6, 0, 1.6, 0.15, len);
  for (let k = 0; k <= len / 2.5; k++) put('fc_post', 0, 0.1, -len / 2 + k * 2.5, 0.2, 1.2, 0.2);
}

// ------------------------------------------------------------- Ife-Edo

/**
 * An impluvium compound: four banco wings around an open court, their roofs
 * sloping inward to catch the rain, a red-painted relief by the entrance.
 */
export function impluviumCompound(sink: PartSink, at: THREE.Vector3, rot: number, seed: number): Built {
  const rand = rng(seed);
  const { put, world } = frame(sink, at, rot);
  const s = 11 + rand() * 3;
  const deep = 3.4;
  const h = 2.6;
  const wings: [number, number, number][] = [
    [0, -s / 2 + deep / 2, 0],
    [0, s / 2 - deep / 2, Math.PI],
    [-s / 2 + deep / 2, 0, Math.PI / 2],
    [s / 2 - deep / 2, 0, -Math.PI / 2],
  ];
  wings.forEach(([x, z, r], i) => {
    const len = i < 2 ? s : s - deep * 2;
    // Front wing leaves an entrance in its middle.
    if (i === 1) {
      const half = (len - 2.4) / 2;
      put('pp_banco', -(half / 2 + 1.2), h / 2, z, half, h, deep);
      put('pp_banco', half / 2 + 1.2, h / 2, z, half, h, deep);
    } else put('pp_banco', x, h / 2, z, i < 2 ? len : deep, h, i < 2 ? deep : len);
    put('pp_lean', x, h, z, len + (i < 2 ? 0.6 : 0), 1.3, deep + 0.8, r);
  });
  // Laterite-red relief panels either side of the entrance.
  for (const sx of [-1, 1]) put('pp_paint', sx * 2.1, h * 0.55, s / 2 + 0.03, 1.2, h * 0.7, 0.08);
  const out: Built = { boxes: [], circles: [], lamps: [lamp(world(0, 1.5, 0), '#F2C94C', 0.7, 12)] };
  for (const [x, z] of [
    [0, -s / 2 + deep / 2],
    [-s / 2 + deep / 2, 0],
    [s / 2 - deep / 2, 0],
  ]) {
    const c = world(x, 0, z);
    out.boxes.push(boxOf(c, x === 0 ? s / 2 : deep / 2, x === 0 ? deep / 2 : s / 2, rot));
  }
  for (const sx of [-1, 1]) out.boxes.push(boxOf(world(sx * (s / 4 + 0.6), 0, s / 2 - deep / 2), (s - 2.4) / 4, deep / 2, rot));
  return out;
}

/** A bronze shrine: a low altar under a roof, with a gold-lit relief plaque. */
export function bronzeShrine(sink: PartSink, at: THREE.Vector3, rot: number): Built {
  const { put, world } = frame(sink, at, rot);
  put('pp_banco', 0, 0.5, 0, 2.6, 1.0, 1.6);
  for (const x of [-1.4, 1.4]) for (const z of [-1, 1]) put('fc_post', x, 1.4, z, 0.2, 2.8, 0.2);
  put('pp_thatch_gable', 0, 2.8, 0, 3.6, 1.4, 2.8);
  put('fc_lantern', 0, 1.3, 0, 0.6, 0.6, 0.6);
  return { boxes: [boxOf(world(0, 0, 0), 1.6, 1.2, rot)], circles: [], lamps: [lamp(world(0, 1.4, 0.6), '#F2C94C', 0.9, 10)] };
}

// ------------------------------------------------------------- Asanteman-Adinkra

/** Four rooms around a square court, steep thatch, an adinkra band painted along the lower walls. */
export function asanteHouse(sink: PartSink, at: THREE.Vector3, rot: number, seed: number): Built {
  const rand = rng(seed);
  const { put, world } = frame(sink, at, rot);
  const s = 9 + rand() * 2;
  const room = 3.2;
  const h = 2.4;
  const out: Built = { boxes: [], circles: [], lamps: [] };
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const cx = Math.sin(a) * (s / 2 - room / 2);
    const cz = Math.cos(a) * (s / 2 - room / 2);
    const len = s - (i % 2 ? room * 2 : 0) - (i === 0 ? 2.6 : 0);
    const off = i === 0 ? -1.3 : 0;
    const sx = i % 2 ? room : len;
    const sz = i % 2 ? len : room;
    put('pp_banco', cx + (i % 2 ? 0 : off), h / 2, cz, sx, h, sz);
    put('pp_paint', cx + (i % 2 ? 0 : off), 0.45, cz, sx + 0.06, 0.7, sz + 0.06);
    if (i % 2) put('pp_thatch_gable', cx, h - 0.1, cz, sx + 0.9, 2.6, sz + 0.9);
    else put('pp_thatch_gable', cx + off, h - 0.1, cz, sz + 0.9, 2.6, sx + 0.9, Math.PI / 2);
    const c = world(cx + (i % 2 ? 0 : off), 0, cz);
    out.boxes.push(boxOf(c, sx / 2 + 0.2, sz / 2 + 0.2, rot));
  }
  out.lamps.push(lamp(world(0, 1.4, 0)));
  return out;
}

/** The stool house: a raised room on a plinth, with gold at its door. */
export function stoolHouse(sink: PartSink, at: THREE.Vector3, rot: number): Built {
  const { put, world } = frame(sink, at, rot);
  put('pp_banco', 0, 0.4, 0, 6, 0.8, 6);
  put('pp_banco', 0, 0.8 + 1.4, 0, 4.4, 2.8, 4.4);
  put('pp_paint', 0, 1.3, 0, 4.5, 0.6, 4.5);
  put('pp_cone', 0, 3.4, 0, 6.6, 3.6, 6.6);
  put('fc_lantern', 0, 1.4, 2.4, 0.5, 0.5, 0.5);
  return { boxes: [boxOf(world(0, 0, 0), 3.2, 3.2, rot)], circles: [], lamps: [lamp(world(0, 1.6, 3), '#F2C94C', 0.9, 12)] };
}

// ------------------------------------------------------------- Uswahilini-Kaskazi

/** A coral-stone house: flat-roofed, lime-washed, with a carved wooden door. */
export function coralHouse(sink: PartSink, at: THREE.Vector3, rot: number, seed: number): Built {
  const rand = rng(seed);
  const { put, world } = frame(sink, at, rot);
  const w = 5.5 + rand() * 2.5;
  const d = 6 + rand() * 2;
  const storeys = rand() < 0.35 ? 2 : 1;
  const h = 3.2 * storeys;
  put('pp_coral', 0, h / 2, 0, w, h, d);
  // Parapet rim.
  put('pp_coral', 0, h + 0.25, -d / 2 + 0.15, w, 0.5, 0.3);
  put('pp_coral', 0, h + 0.25, d / 2 - 0.15, w, 0.5, 0.3);
  // Carved door: a frame, a lintel, studded leaves.
  put('fc_door', 0, 1.2, d / 2 + 0.06, 1.3, 2.4, 0.12);
  put('pp_paint', 0, 2.55, d / 2 + 0.08, 1.7, 0.3, 0.1);
  put('fc_slab', 0, 0.15, d / 2 + 0.6, 2.4, 0.3, 1.0);
  for (let k = 0; k < storeys; k++) for (const sx of [-1, 1]) put('fc_door', sx * w * 0.3, 1.8 + k * 3.2, d / 2 + 0.04, 0.6, 0.9, 0.06);
  return { boxes: [boxOf(world(0, 0, 0), w / 2 + 0.2, d / 2 + 0.3, rot)], circles: [], lamps: [lamp(world(0, 2.6, d / 2 + 0.8), '#FF9E3D', 0.5, 8)] };
}

/** A pillar tomb: a tall coral column on a walled platform, the coast's landmark. */
export function pillarTomb(sink: PartSink, at: THREE.Vector3): Built {
  const { put, world } = frame(sink, at, 0);
  walls(put, 'pp_coral', 0, 0, 5, 5, 1.0, 0.35);
  put('pp_stone_taper', 0, 0, -1.8, 1.1, 9, 1.1);
  put('pp_paint', 0, 7.2, -1.8, 0.8, 0.3, 0.8);
  return { boxes: [boxOf(world(0, 0, 0), 2.7, 2.7, 0)], circles: [], lamps: [lamp(world(0, 1.5, 0), '#F2C94C', 0.6, 10)] };
}

// ------------------------------------------------------------- Aksum-Lalibela

/** A tukul: a round stone house under a conical thatch. */
export function tukul(sink: PartSink, at: THREE.Vector3, rot: number, seed: number): Built {
  const rand = rng(seed);
  const { put, world } = frame(sink, at, rot);
  const r = 2.4 + rand() * 0.8;
  put('pp_stone_cyl', 0, 0, 0, r * 2, 2.3, r * 2);
  put('pp_cone', 0, 2.1, 0, r * 2.6, 2.8 + rand(), r * 2.6);
  put('fc_door', 0, 0.9, r - 0.05, 0.9, 1.8, 0.2);
  return { boxes: [], circles: [{ x: at.x, z: at.z, r: r + 0.2 }], lamps: [lamp(world(0, 1.6, r + 0.6), '#FF9E3D', 0.45, 8)] };
}

/** A stela: a tall granite slab carved with storeys of false windows, rounded at the top. */
export function stela(sink: PartSink, at: THREE.Vector3, rot: number, height: number): Built {
  const { put } = frame(sink, at, rot);
  const w = height * 0.14;
  put('pp_stone', 0, 0.3, 0, w * 2.2, 0.6, w * 1.6);
  put('pp_stone', 0, height / 2, 0, w, height, w * 0.5);
  put('pp_stone_cyl', 0, height - 0.1, 0, w, w * 0.45, w * 0.5);
  const floors = Math.floor(height / 2.2);
  for (let k = 1; k < floors; k++) {
    put('fc_door', -w * 0.22, k * 2.2, w * 0.26, w * 0.25, 0.5, 0.06);
    put('fc_door', w * 0.22, k * 2.2, w * 0.26, w * 0.25, 0.5, 0.06);
  }
  put('fc_door', 0, 1.0, w * 0.26, w * 0.3, 1.2, 0.06);
  return { boxes: [], circles: [{ x: at.x, z: at.z, r: w * 0.7 }], lamps: [] };
}

/** A church hewn down into the rock: a cross-shaped block standing in its own trench. */
export function rockChurch(sink: PartSink, at: THREE.Vector3, rot: number): Built {
  const { put, world } = frame(sink, at, rot);
  // The trench walls, cut rock around the church.
  walls(put, 'pp_stone', 0, 0, 18, 18, 0.8, 1.6);
  // The cross: two crossing blocks, a stepped roof.
  put('pp_stone', 0, 2.2, 0, 11, 4.4, 4.2);
  put('pp_stone', 0, 2.2, 0, 4.2, 4.4, 11);
  put('pp_stone', 0, 4.6, 0, 9.6, 0.4, 2.6);
  put('pp_stone', 0, 4.6, 0, 2.6, 0.4, 9.6);
  for (const [x, z] of [
    [0, 5.55],
    [5.55, 0],
    [-5.55, 0],
  ]) {
    put('fc_door', x, 1.3, z, x ? 0.1 : 1.1, 2.4, x ? 1.1 : 0.1);
  }
  return {
    boxes: [boxOf(world(0, 0, 0), 5.6, 2.2, rot), boxOf(world(0, 0, 0), 2.2, 5.6, rot)],
    circles: [],
    lamps: [lamp(world(0, 2.2, 7), '#F2C94C', 0.9, 14)],
  };
}

// ------------------------------------------------------------- Kush-Dzimbabwe

/** A dry-stone enclosure: a curving wall with a chevron band, and a conical tower inside. */
export function enclosure(sink: PartSink, at: THREE.Vector3, r: number, gateAt: number, seed: number): Built {
  const rand = rng(seed);
  const out: Built = { boxes: [], circles: [], lamps: [] };
  const n = Math.round((Math.PI * 2 * r) / 2.2);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    let gap = a - gateAt;
    gap = Math.atan2(Math.sin(gap), Math.cos(gap));
    if (Math.abs(gap) < 2.8 / r) continue;
    const p = new THREE.Vector3(at.x + Math.sin(a) * r, at.y, at.z + Math.cos(a) * r);
    const { put } = frame(sink, p, a);
    const h = 3.6 + Math.sin(a * 3) * 0.6;
    put('pp_stone', 0, h / 2 - 0.3, 0, 2.4, h, 1.2);
    // The chevron band near the top of the wall.
    put('pp_stone', 0, h - (i % 2 ? 0.55 : 0.95), 0.62, 2.0, 0.3, 0.12);
    out.circles.push({ x: p.x, z: p.z, r: 1.25 });
  }
  const tw = new THREE.Vector3(at.x + (rand() - 0.5) * r * 0.6, at.y, at.z + (rand() - 0.5) * r * 0.6);
  const { put } = frame(sink, tw, 0);
  put('pp_stone_taper', 0, -0.2, 0, 5, 9, 5);
  out.circles.push({ x: tw.x, z: tw.z, r: 2.6 });
  return out;
}

/** A steep Kushite pyramid with its offering chapel. */
export function pyramid(sink: PartSink, at: THREE.Vector3, rot: number, size: number): Built {
  const { put, world } = frame(sink, at, rot);
  put('pp_pyramid', 0, -0.3, 0, size * 1.414, size * 1.6, size * 1.414);
  put('pp_stone', 0, 1.3, size / 2 + 1.4, 3, 2.6, 2.8);
  put('fc_door', 0, 1.0, size / 2 + 2.82, 1.0, 1.8, 0.08);
  return { boxes: [boxOf(world(0, 0, 0), size / 2, size / 2, rot), boxOf(world(0, 0, size / 2 + 1.4), 1.6, 1.5, rot)], circles: [], lamps: [] };
}

/** A daga hut: round banco walls and a thatch cone. */
export function dagaHut(sink: PartSink, at: THREE.Vector3, rot: number, seed: number): Built {
  const rand = rng(seed);
  const { put, world } = frame(sink, at, rot);
  const r = 2 + rand() * 0.6;
  put('pp_banco_cyl', 0, 0, 0, r * 2, 2.1, r * 2);
  put('pp_cone', 0, 1.9, 0, r * 2.5, 2.4, r * 2.5);
  put('fc_door', 0, 0.8, r - 0.05, 0.8, 1.6, 0.2);
  return { boxes: [], circles: [{ x: at.x, z: at.z, r: r + 0.2 }], lamps: [lamp(world(0, 1.4, r + 0.5), '#FF9E3D', 0.4, 7)] };
}

// ------------------------------------------------------------- Kel Tagelmust

/** A leather tent: a low ridge on poles, its sides rolled up to the wind. */
export function tent(sink: PartSink, at: THREE.Vector3, rot: number, seed: number): Built {
  const rand = rng(seed);
  const { put, world } = frame(sink, at, rot);
  const w = 5 + rand() * 2;
  const d = 4 + rand() * 1.5;
  for (const x of [-w / 2, 0, w / 2]) for (const z of [-d / 2, d / 2]) put('fc_post', x, 0.8, z, 0.12, 1.6, 0.12);
  put('pp_tent', 0, 1.3, 0, d + 0.4, 0.9, w + 0.4, Math.PI / 2);
  put('pp_cloth', 0, 0.7, -d / 2, w, 1.2, 0.08);
  return { boxes: [boxOf(world(0, 0, 0), w / 2 + 0.2, d / 2 + 0.2, rot)], circles: [], lamps: [] };
}

/** A well: a stone ring and a frame, the heart of a camp. */
export function well(sink: PartSink, at: THREE.Vector3): Built {
  const { put, world } = frame(sink, at, 0);
  put('pp_stone_cyl', 0, 0, 0, 2.4, 0.9, 2.4);
  put('fc_post', -1.1, 1.2, 0, 0.15, 2.4, 0.15);
  put('fc_post', 1.1, 1.2, 0, 0.15, 2.4, 0.15);
  put('fc_slab', 0, 2.4, 0, 2.6, 0.15, 0.2);
  return { boxes: [], circles: [{ x: at.x, z: at.z, r: 1.3 }], lamps: [lamp(world(2.6, 0.6, 1.5), '#FF9E3D', 1.0, 14)] };
}

/** Wagadu-Manden's compound, re-exported so every grammar is reachable from here. */
export { buildCompound };

// ------------------------------------------------------------- Malambo-Chincha

/** A callejon house: flat-roofed adobe, a cane-and-mud upper room, a painted door frame. */
export function adobeRow(sink: PartSink, at: THREE.Vector3, rot: number, seed: number): Built {
  const rand = rng(seed);
  const { put, world } = frame(sink, at, rot);
  const w = 4.6 + rand() * 1.2;
  const d = 5.5 + rand() * 1.5;
  const h = 3 + rand() * 0.5;
  put('pp_banco', 0, h / 2, 0, w, h, d);
  put('fc_slab', 0, h + 0.1, 0, w + 0.3, 0.2, d + 0.3);
  if (rand() < 0.5) put('fc_clap', -w * 0.15, h + 1.1, -d * 0.15, w * 0.55, 1.9, d * 0.5);
  put('fc_door', 0, 1.0, d / 2 + 0.03, 1.0, 2.0, 0.1);
  put('pp_paint', 0, 2.15, d / 2 + 0.05, 1.4, 0.18, 0.08);
  for (const sx of [-1, 1]) put('fc_door', sx * w * 0.3, 1.7, d / 2 + 0.03, 0.7, 0.8, 0.08);
  return { boxes: [boxOf(world(0, 0, 0), w / 2 + 0.2, d / 2 + 0.2, rot)], circles: [], lamps: [lamp(world(0, 2.4, d / 2 + 0.4))] };
}

/** The brotherhood chapel: a whitewashed nave and a bell gable over the door. */
export function cofradiaChapel(sink: PartSink, at: THREE.Vector3, rot: number): Built {
  const { put, world } = frame(sink, at, rot);
  const w = 6;
  const d = 11;
  const h = 5;
  put('pp_coral', 0, h / 2, 0, w, h, d);
  put('fc_roof', 0, h, 0, w + 0.6, 2.2, d + 0.4);
  // The bell gable (espadana): a wall standing above the facade with two arches.
  put('pp_coral', 0, h + 1.6, d / 2, w * 0.7, 3.2, 0.5);
  for (const sx of [-1, 1]) put('fc_door', sx * 0.8, h + 2, d / 2 + 0.05, 0.7, 1.1, 0.1);
  put('fc_door', 0, 1.4, d / 2 + 0.03, 1.6, 2.8, 0.1);
  put('pp_paint', 0, 3.1, d / 2 + 0.05, 2.2, 0.25, 0.08);
  return { boxes: [boxOf(world(0, 0, 0), w / 2 + 0.3, d / 2 + 0.3, rot)], circles: [], lamps: [lamp(world(0, 3, d / 2 + 1), '#F2C94C', 0.9, 14)] };
}

// ----------------------------------------------------------------- Yanga-Chica

/** A redondo: a round mud wall and a tall, steep thatch cone that sheds cyclone rain. */
export function redondo(sink: PartSink, at: THREE.Vector3, rot: number, seed: number): Built {
  const rand = rng(seed);
  const { put, world } = frame(sink, at, rot);
  const r = 2.1 + rand() * 0.6;
  put('pp_banco_cyl', 0, 0, 0, r * 2, 2.2, r * 2);
  put('pp_cone', 0, 2.0, 0, r * 2.5, 3.6 + rand() * 0.8, r * 2.5);
  put('fc_door', 0, 0.9, r - 0.05, 0.9, 1.8, 0.2);
  return { boxes: [], circles: [{ x: at.x, z: at.z, r: r + 0.2 }], lamps: [lamp(world(0, 1.5, r + 0.6), '#FF9E3D', 0.45, 8)] };
}

/** The cabildo: the free town's council house, a long hall with a porch on posts. */
export function cabildo(sink: PartSink, at: THREE.Vector3, rot: number): Built {
  const { put, world } = frame(sink, at, rot);
  const w = 9;
  const d = 5;
  const h = 3.2;
  put('pp_banco', 0, h / 2, 0, w, h, d);
  put('pp_thatch_gable', 0, h, 0, d + 2.6, 2.6, w + 1.2, Math.PI / 2);
  for (let k = -2; k <= 2; k++) put('fc_post', k * 2.1, h / 2, d / 2 + 1.1, 0.22, h, 0.22);
  put('fc_door', 0, 1, d / 2 + 0.03, 1.1, 2, 0.1);
  return { boxes: [boxOf(world(0, 0, 0.5), w / 2 + 0.3, d / 2 + 1.4, rot)], circles: [], lamps: [lamp(world(0, 2.6, d / 2 + 1.2), '#F2C94C', 0.8, 12)] };
}

/** The artesa: an upturned cedar dance-trough with a carved animal head, on the plaza. */
export function artesa(sink: PartSink, at: THREE.Vector3, rot: number): Built {
  const { put, world } = frame(sink, at, rot);
  put('fc_slab', 0, 0.35, 0, 1.3, 0.7, 3.6);
  put('fc_slab', 0, 0.75, 1.95, 0.6, 0.6, 0.6);
  put('fc_slab', 0, 1.15, 2.1, 0.35, 0.35, 0.5);
  put('pp_paint', 0, 0.72, 0, 1.32, 0.08, 3.4);
  return { boxes: [boxOf(world(0, 0, 0.2), 0.8, 2.2, rot)], circles: [], lamps: [lamp(world(0, 1.4, 0), '#F2C94C', 0.9, 14)] };
}

// -------------------------------------------------------------- Crossing Guilds

/** A terrace house: tall and narrow, brick, a slate gable and a chimney stack. */
export function terraceHouse(sink: PartSink, at: THREE.Vector3, rot: number, seed: number): Built {
  const rand = rng(seed);
  const { put, world } = frame(sink, at, rot);
  const w = 4.2 + rand() * 0.6;
  const d = 6.5;
  const h = 6.2 + rand() * 1.6;
  put('pp_brick', 0, h / 2, 0, w, h, d);
  put('pp_slate', 0, h, 0, w + 0.3, 2.4, d + 0.3);
  put('pp_brick', w * 0.3, h + 1.6, -d * 0.25, 0.8, 2.6, 0.8);
  put('fc_door', -w * 0.22, 1.1, d / 2 + 0.03, 1.0, 2.2, 0.1);
  put('pp_paint', -w * 0.22, 2.35, d / 2 + 0.05, 1.2, 0.2, 0.08);
  for (const y of [h * 0.55, h * 0.82]) for (const sx of [-1, 1]) put('fc_haint', sx * w * 0.25, y, d / 2 + 0.03, 0.8, 1.2, 0.06);
  return { boxes: [boxOf(world(0, 0, 0), w / 2 + 0.1, d / 2 + 0.2, rot)], circles: [], lamps: [lamp(world(-w * 0.22, 2.6, d / 2 + 0.5), '#F2C94C', 0.5, 8)] };
}

/** The guild hall and printshop: a broad brick front with a painted sign board. */
export function guildHall(sink: PartSink, at: THREE.Vector3, rot: number): Built {
  const { put, world } = frame(sink, at, rot);
  const w = 11;
  const d = 8;
  const h = 7;
  put('pp_brick', 0, h / 2, 0, w, h, d);
  put('pp_slate', 0, h, 0, w + 0.4, 3, d + 0.4, Math.PI / 2);
  put('pp_paint', 0, 4.2, d / 2 + 0.06, w * 0.8, 0.9, 0.1);
  put('fc_door', 0, 1.4, d / 2 + 0.03, 2, 2.8, 0.1);
  for (let k = -2; k <= 2; k++) if (k) put('fc_haint', k * 2.2, 1.8, d / 2 + 0.03, 1.1, 1.8, 0.06);
  return { boxes: [boxOf(world(0, 0, 0), w / 2 + 0.2, d / 2 + 0.2, rot)], circles: [], lamps: [lamp(world(0, 3.2, d / 2 + 1), '#F2C94C', 0.9, 14)] };
}

// --------------------------------------------------------------- Janjira-Habsha

/** A basalt house: low, flat-roofed, built shoulder to shoulder, a parapet against the monsoon. */
export function basaltHouse(sink: PartSink, at: THREE.Vector3, rot: number, seed: number): Built {
  const rand = rng(seed);
  const { put, world } = frame(sink, at, rot);
  const w = 4.5 + rand() * 1.5;
  const d = 4.5 + rand() * 1.5;
  const h = 2.8 + rand() * 0.6;
  put('pp_stone', 0, h / 2, 0, w, h, d);
  put('pp_stone', 0, h + 0.25, d / 2 - 0.1, w, 0.5, 0.2);
  put('pp_stone', 0, h + 0.25, -d / 2 + 0.1, w, 0.5, 0.2);
  put('fc_door', 0, 1, d / 2 + 0.03, 0.9, 2, 0.1);
  put('fc_haint', 0, 2.2, d / 2 + 0.05, 1.3, 0.2, 0.08);
  return { boxes: [boxOf(world(0, 0, 0), w / 2 + 0.1, d / 2 + 0.1, rot)], circles: [], lamps: [lamp(world(0, 2, d / 2 + 0.5))] };
}

/** A dargah: a white shrine with a dome and a green flag on a pole. */
export function dargah(sink: PartSink, at: THREE.Vector3, rot: number): Built {
  const { put, world } = frame(sink, at, rot);
  const s = 5;
  put('pp_stone', 0, 0.2, 0, s + 2, 0.4, s + 2);
  put('pp_coral', 0, 2, 0, s, 3.2, s);
  put('pp_dome', 0, 3.6, 0, s * 0.9, s * 0.9, s * 0.9);
  put('pp_coral', 0, 6.1, 0, 0.3, 0.9, 0.3);
  put('fc_door', 0, 1.3, s / 2 + 0.03, 1.2, 2.4, 0.1);
  put('fc_post', s / 2 + 0.6, 3, s / 2 + 0.6, 0.15, 6, 0.15);
  put('pp_flag', s / 2 + 1.3, 5.4, s / 2 + 0.6, 1.4, 0.9, 0.05);
  return { boxes: [boxOf(world(0, 0, 0), s / 2 + 0.6, s / 2 + 0.6, rot)], circles: [], lamps: [lamp(world(0, 2.5, s / 2 + 1.2), '#F2C94C', 0.9, 14)] };
}

/** A sea-fort bastion: a round basalt tower with a crenellated top. */
export function bastion(sink: PartSink, at: THREE.Vector3, r: number): Built {
  const { put, world } = frame(sink, at, 0);
  const h = 7.5;
  put('pp_stone_cyl', 0, 0, 0, r * 2, h, r * 2);
  const n = Math.round(r * 3.2);
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    put('pp_stone', Math.cos(a) * (r - 0.3), h + 0.45, Math.sin(a) * (r - 0.3), 0.9, 0.9, 0.6, -a);
  }
  return { boxes: [], circles: [{ x: at.x, z: at.z, r: r + 0.3 }], lamps: [lamp(world(0, h + 1.2, 0), '#FF9E3D', 0.9, 16)] };
}
