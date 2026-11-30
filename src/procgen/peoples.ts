import * as THREE from 'three';
import { PartSink, rng } from './buildingGrammar';
import { pier, type Built } from './coastGrammar';
import type { CultureProfile, Ground, SettlementBuild } from './cultures';
import * as G from './peoplesGrammar';
import { palmTree, canopyTree, mangroveTree, acaciaTree, liveOak, registerTreeParts } from './trees';

/**
 * The other thirteen peoples of the Confederation, as culture profiles. Names,
 * values, motifs and accents come from the lore dossier; each has its own
 * biome (continent.ts) and its own grammar (peoplesGrammar.ts).
 */

type Site = { x: number; z: number; rot: number; seed: number; kind: 'village' | 'town' };
const pick = <T,>(rand: () => number, list: readonly T[]) => list[Math.floor(rand() * list.length)];

function collect(out: SettlementBuild, b: Built) {
  out.boxes.push(...b.boxes);
  out.circles.push(...b.circles);
  out.lamps.push(...b.lamps);
}

/**
 * Buildings on a ring around a centre, facing in (a lakou, a quilombo, a
 * stone town's court), each on its own lot, with a path from each door to
 * the centre.
 */
function ringVillage(
  ground: Ground,
  site: Site,
  o: {
    count: [number, number];
    r: [number, number];
    lot: number;
    build: (at: THREE.Vector3, rot: number, seed: number) => Built;
    centre?: (at: THREE.Vector3) => Built;
    paths?: boolean;
  },
): SettlementBuild {
  const rand = rng(site.seed);
  const out: SettlementBuild = { boxes: [], circles: [], lamps: [], streets: [] };
  const lots: { x: number; z: number }[] = [];
  const count = o.count[0] + Math.floor(rand() * (o.count[1] - o.count[0] + 1));
  for (let tries = 0; tries < 140 && lots.length < count; tries++) {
    const a = rand() * Math.PI * 2;
    const r = o.r[0] + rand() * (o.r[1] - o.r[0]);
    const x = site.x + Math.cos(a) * r;
    const z = site.z + Math.sin(a) * r;
    if (ground.blocked(x, z, o.lot * 0.6)) continue;
    if (lots.some((l) => Math.hypot(l.x - x, l.z - z) < o.lot * 1.6)) continue;
    const rot = Math.atan2(site.x - x, site.z - z) + (rand() - 0.5) * 0.3;
    collect(out, o.build(new THREE.Vector3(x, ground.seat(x, z, o.lot * 0.5), z), rot, site.seed * 131 + lots.length * 17 + 1));
    lots.push({ x, z });
    if (o.paths !== false) out.streets.push([new THREE.Vector2(x, z), new THREE.Vector2(site.x, site.z)]);
  }
  if (o.centre) collect(out, o.centre(new THREE.Vector3(site.x, ground.heightAt(site.x, site.z), site.z)));
  return out;
}

// ------------------------------------------------------------------ builders

function ayitiVillage(sink: PartSink, ground: Ground, site: Site): SettlementBuild {
  G.registerPeoplesParts();
  const out = ringVillage(ground, site, {
    count: [5, 8],
    r: [11, 22],
    lot: 7,
    build: (at, rot, seed) => G.gingerbreadHouse(sink, at, rot, seed),
    centre: (at) => G.peristil(sink, at, site.rot),
  });
  // The hilltop stockade around it all, its gate turned toward the sea.
  collect(out, G.palisade(sink, new THREE.Vector3(site.x, ground.heightAt(site.x, site.z), site.z), 31, site.rot, site.seed + 7));
  return out;
}

function angolaVillage(sink: PartSink, ground: Ground, site: Site): SettlementBuild {
  G.registerPeoplesParts();
  const out = ringVillage(ground, site, {
    count: [6, 9],
    r: [10, 22],
    lot: 6.5,
    build: (at, rot, seed) => G.quilomboHouse(sink, at, rot, seed),
    centre: (at) => G.roda(sink, at),
  });
  collect(out, G.palisade(sink, new THREE.Vector3(site.x, ground.heightAt(site.x, site.z), site.z), 30, site.rot + 2, site.seed + 3));
  return out;
}

function biohoVillage(sink: PartSink, ground: Ground, site: Site): SettlementBuild {
  G.registerPeoplesParts();
  registerTreeParts();
  const rand = rng(site.seed);
  const out: SettlementBuild = { boxes: [], circles: [], lamps: [], streets: [] };
  // Two rows of stilt houses facing a boardwalk.
  const along = new THREE.Vector2(Math.sin(site.rot), Math.cos(site.rot));
  const side = new THREE.Vector2(along.y, -along.x);
  const half = 22 + rand() * 6;
  const c = new THREE.Vector2(site.x, site.z);
  const a = c.clone().addScaledVector(along, -half);
  const b = c.clone().addScaledVector(along, half);
  const y = (v: THREE.Vector2) => ground.heightAt(v.x, v.y);
  G.boardwalk(sink, new THREE.Vector3(a.x, y(a), a.y), new THREE.Vector3(b.x, y(b), b.y));
  out.streets.push([a, b]);
  for (const sgn of [-1, 1]) {
    let t = -half + 5 + rand() * 3;
    while (t < half - 4) {
      const p = c.clone().addScaledVector(along, t).addScaledVector(side, sgn * 7.5);
      if (!ground.blocked(p.x, p.y, 3)) {
        const face = Math.atan2(-side.x * sgn, -side.y * sgn);
        collect(out, G.stiltHouse(sink, new THREE.Vector3(p.x, ground.seat(p.x, p.y, 3), p.y), face, site.seed * 7 + Math.round(t * 10) + sgn));
        const near = c.clone().addScaledVector(along, t).addScaledVector(side, sgn * 1.2);
        G.boardwalk(sink, new THREE.Vector3(near.x, y(near), near.y), new THREE.Vector3(p.x - side.x * sgn * 3.5, y(p), p.y - side.y * sgn * 3.5));
      }
      t += 8 + rand() * 3;
    }
  }
  out.lamps.push({ pos: new THREE.Vector3(c.x, y(c) + 1.5, c.y), color: '#FF9E3D', power: 0.8, radius: 14 });
  return out;
}

function ifeVillage(sink: PartSink, ground: Ground, site: Site): SettlementBuild {
  G.registerPeoplesParts();
  return ringVillage(ground, site, {
    count: [2, 4],
    r: [17, 27],
    lot: 11,
    build: (at, rot, seed) => G.impluviumCompound(sink, at, rot, seed),
    centre: (at) => G.bronzeShrine(sink, at, site.rot),
  });
}

function asanteVillage(sink: PartSink, ground: Ground, site: Site): SettlementBuild {
  G.registerPeoplesParts();
  return ringVillage(ground, site, {
    count: [4, 6],
    r: [14, 25],
    lot: 8,
    build: (at, rot, seed) => G.asanteHouse(sink, at, rot, seed),
    centre: (at) => G.stoolHouse(sink, at, site.rot),
  });
}

function swahiliTown(sink: PartSink, ground: Ground, site: Site): SettlementBuild {
  G.registerPeoplesParts();
  const rand = rng(site.seed);
  const out: SettlementBuild = { boxes: [], circles: [], lamps: [], streets: [] };
  // Two narrow lanes crossing at the town's heart, coral houses shoulder to shoulder along them.
  const u = new THREE.Vector2(Math.sin(site.rot), Math.cos(site.rot));
  const v = new THREE.Vector2(u.y, -u.x);
  const c = new THREE.Vector2(site.x, site.z);
  const half = 26;
  for (const dir of [u, v]) {
    const side = dir === u ? v : u;
    out.streets.push([c.clone().addScaledVector(dir, -half), c.clone().addScaledVector(dir, half)]);
    for (const sgn of [-1, 1]) {
      for (let t = -half + 6; t <= half - 5; t += 8.5 + rand() * 1.5) {
        if (Math.abs(t) < 7) continue;
        const p = c.clone().addScaledVector(dir, t).addScaledVector(side, sgn * 6.5);
        if (ground.blocked(p.x, p.y, 3.5)) continue;
        if (out.boxes.some((b) => Math.hypot(b.x - p.x, b.z - p.y) < 7.5)) continue;
        const face = Math.atan2(-side.x * sgn, -side.y * sgn);
        collect(out, G.coralHouse(sink, new THREE.Vector3(p.x, ground.seat(p.x, p.y, 3.5), p.y), face, site.seed * 11 + Math.round(t * 10) + sgn + (dir === u ? 0 : 500)));
      }
    }
  }
  const tomb = c.clone().addScaledVector(u, half + 6);
  if (!ground.blocked(tomb.x, tomb.y, 3)) collect(out, G.pillarTomb(sink, new THREE.Vector3(tomb.x, ground.seat(tomb.x, tomb.y, 3), tomb.y)));
  out.lamps.push({ pos: new THREE.Vector3(c.x, ground.heightAt(c.x, c.y) + 1.5, c.y), color: '#F2C94C', power: 0.8, radius: 14 });
  return out;
}

function aksumVillage(sink: PartSink, ground: Ground, site: Site): SettlementBuild {
  G.registerPeoplesParts();
  const rand = rng(site.seed + 99);
  const churchVillage = rand() < 0.5;
  return ringVillage(ground, site, {
    count: [5, 8],
    r: churchVillage ? [17, 28] : [12, 24],
    lot: 6,
    build: (at, rot, seed) => G.tukul(sink, at, rot, seed),
    centre: (at) => {
      if (churchVillage) return G.rockChurch(sink, at, site.rot);
      // A field of stelae, tallest in the middle.
      const out: Built = { boxes: [], circles: [], lamps: [{ pos: at.clone().setY(at.y + 1.4), color: '#F2C94C', power: 0.8, radius: 14 }] };
      for (let k = -1; k <= 1; k++) {
        const p = at.clone().add(new THREE.Vector3(Math.cos(site.rot) * k * 4.5, 0, -Math.sin(site.rot) * k * 4.5));
        const b = G.stela(sink, p, site.rot, k === 0 ? 14 + rand() * 4 : 7 + rand() * 4);
        out.circles.push(...b.circles);
      }
      return out;
    },
  });
}

function kushVillage(sink: PartSink, ground: Ground, site: Site): SettlementBuild {
  G.registerPeoplesParts();
  const rand = rng(site.seed + 5);
  const out = ringVillage(ground, site, {
    count: [4, 7],
    r: [19, 28],
    lot: 5.5,
    build: (at, rot, seed) => G.dagaHut(sink, at, rot, seed),
    centre: (at) => G.enclosure(sink, at, 12, site.rot, site.seed),
  });
  // Steep pyramids of the old kings stand a little way out.
  const n = rand() < 0.6 ? 2 + Math.floor(rand() * 2) : 0;
  for (let k = 0; k < n; k++) {
    const a = site.rot + Math.PI + (k - (n - 1) / 2) * 0.35;
    const x = site.x + Math.sin(a) * 38;
    const z = site.z + Math.cos(a) * 38;
    if (ground.blocked(x, z, 4)) continue;
    collect(out, G.pyramid(sink, new THREE.Vector3(x, ground.seat(x, z, 4), z), a + Math.PI, 6 + rand() * 3));
  }
  return out;
}

function kelCamp(sink: PartSink, ground: Ground, site: Site): SettlementBuild {
  G.registerPeoplesParts();
  return ringVillage(ground, site, {
    count: [5, 8],
    r: [8, 18],
    lot: 6,
    build: (at, rot, seed) => G.tent(sink, at, rot, seed),
    centre: (at) => G.well(sink, at),
    paths: false,
  });
}

function malamboCallejon(sink: PartSink, ground: Ground, site: Site): SettlementBuild {
  G.registerPeoplesParts();
  const rand = rng(site.seed);
  const out: SettlementBuild = { boxes: [], circles: [], lamps: [], streets: [] };
  // A callejon: one lane of adobe houses wall to wall, the brotherhood chapel closing its head.
  const along = new THREE.Vector2(Math.cos(site.rot), -Math.sin(site.rot));
  const side = new THREE.Vector2(along.y, -along.x);
  const c = new THREE.Vector2(site.x, site.z);
  const half = 20 + rand() * 6;
  const a = c.clone().addScaledVector(along, -half);
  const b = c.clone().addScaledVector(along, half);
  out.streets.push([a, b]);
  for (const sgn of [-1, 1]) {
    let t = -half + 4 + rand() * 2;
    while (t < half - 3) {
      const p = c.clone().addScaledVector(along, t).addScaledVector(side, sgn * 6);
      if (!ground.blocked(p.x, p.y, 3)) {
        const face = Math.atan2(-side.x * sgn, -side.y * sgn);
        collect(out, G.adobeRow(sink, new THREE.Vector3(p.x, ground.seat(p.x, p.y, 3), p.y), face, site.seed * 13 + Math.round(t * 10) + sgn));
      }
      t += 5.6 + rand() * 1.2;
    }
  }
  const head = b.clone().addScaledVector(along, 8);
  if (!ground.blocked(head.x, head.y, 5)) {
    collect(out, G.cofradiaChapel(sink, new THREE.Vector3(head.x, ground.seat(head.x, head.y, 5), head.y), Math.atan2(-along.x, -along.y)));
  }
  out.lamps.push({ pos: new THREE.Vector3(c.x, ground.heightAt(c.x, c.y) + 1.5, c.y), color: '#FF9E3D', power: 0.8, radius: 14 });
  return out;
}

function yangaPueblo(sink: PartSink, ground: Ground, site: Site): SettlementBuild {
  G.registerPeoplesParts();
  const out = ringVillage(ground, site, {
    count: [6, 9],
    r: [11, 23],
    lot: 6,
    build: (at, rot, seed) => G.redondo(sink, at, rot, seed),
    centre: (at) => G.artesa(sink, at, site.rot),
  });
  // The council house stands at the plaza's edge, facing the dance trough.
  const x = site.x + Math.sin(site.rot) * 8;
  const z = site.z + Math.cos(site.rot) * 8;
  if (!ground.blocked(x, z, 4)) collect(out, G.cabildo(sink, new THREE.Vector3(x, ground.seat(x, z, 4), z), site.rot + Math.PI));
  return out;
}

function crossingPort(sink: PartSink, ground: Ground, site: Site): SettlementBuild {
  G.registerPeoplesParts();
  registerTreeParts();
  const rand = rng(site.seed);
  const out: SettlementBuild = { boxes: [], circles: [], lamps: [], streets: [] };
  // A terraced street along the cliff top, parallel to the shore; the guild hall mid-row, the pier below.
  const seaward = new THREE.Vector2(Math.sin(site.rot), Math.cos(site.rot));
  const along = new THREE.Vector2(seaward.y, -seaward.x);
  const c = new THREE.Vector2(site.x, site.z);
  const half = 24 + rand() * 6;
  out.streets.push([c.clone().addScaledVector(along, -half), c.clone().addScaledVector(along, half)]);
  for (const sgn of [-1, 1]) {
    let t = -half + 4;
    while (t < half - 3) {
      if (sgn === -1 && Math.abs(t) < 7) {
        t = 7;
        continue;
      }
      const p = c.clone().addScaledVector(along, t).addScaledVector(seaward, sgn * 6.5);
      if (!ground.blocked(p.x, p.y, 3)) {
        const face = Math.atan2(-seaward.x * sgn, -seaward.y * sgn);
        collect(out, G.terraceHouse(sink, new THREE.Vector3(p.x, ground.seat(p.x, p.y, 3), p.y), face, site.seed * 19 + Math.round(t * 10) + sgn));
      }
      t += 4.9 + rand() * 0.6;
    }
  }
  const h = c.clone().addScaledVector(seaward, -8.5);
  if (!ground.blocked(h.x, h.y, 5)) collect(out, G.guildHall(sink, new THREE.Vector3(h.x, ground.seat(h.x, h.y, 5), h.y), site.rot));
  const p = c.clone().addScaledVector(seaward, 24).addScaledVector(along, 8);
  if (ground.heightAt(p.x, p.y) < 1.5) {
    pier(sink, new THREE.Vector3(p.x, 0, p.y), Math.atan2(-seaward.x, -seaward.y), 24);
    out.streets.push([c.clone(), p.clone()]);
  }
  out.lamps.push({ pos: new THREE.Vector3(c.x, ground.heightAt(c.x, c.y) + 2.5, c.y), color: '#F2C94C', power: 0.8, radius: 14 });
  return out;
}

function janjiraKilla(sink: PartSink, ground: Ground, site: Site): SettlementBuild {
  G.registerPeoplesParts();
  const out = ringVillage(ground, site, {
    count: [6, 9],
    r: [10, 20],
    lot: 5.5,
    build: (at, rot, seed) => G.basaltHouse(sink, at, rot, seed),
    centre: (at) => G.dargah(sink, at, site.rot),
  });
  // A bastion of the sea fort on the headland.
  for (const d of [30, 24, 36]) {
    const x = site.x + Math.sin(site.rot) * d;
    const z = site.z + Math.cos(site.rot) * d;
    if (ground.blocked(x, z, 4)) continue;
    collect(out, G.bastion(sink, new THREE.Vector3(x, ground.seat(x, z, 4), z), 3.6));
    break;
  }
  return out;
}

// ------------------------------------------------------------------ profiles

type Partial9 = Omit<CultureProfile, 'id'>;
const name2 = (a: readonly string[], b: readonly string[], sep = ' ') => (rand: () => number) => `${pick(rand, a)}${sep}${pick(rand, b)}`;

export const PEOPLES = {
  'ayiti-kromanti': {
    name: 'AYITI-KROMANTI',
    people: 'the Maroons',
    drawsOn: 'Caribbean maroons and the Haitian Revolution',
    values: { primary: ['Freedom'], high: ['Kin', 'Faith'], contested: ['Trade'] },
    motifs: ['+X+', '/^\\'],
    accents: ['#A63A2E', '#1A1A1A', '#EDE3C8', '#1C2951'],
    mapGlyph: '%',
    trees: { kind: 'palm', density: 0.12 },
    grass: 1.3,
    placeName: (r) => name2(['MON', 'LAKOU', 'BWA', 'FO', 'RAVIN', 'PLATO'], ['LIBETE', 'KAYIMAN', 'LESPWA', 'KROMANTI', 'SOLEY', 'TANBOU', 'CHEN KASE', 'MARASA'])(r),
    personName: name2(['Mirlande', 'Wilfrid', 'Nadege', 'Fabienne', 'Rosalie', 'Claudette', 'Josue', 'Kwaku', 'Quamina', 'Jean-Baptiste'], ['Desir', 'Celestin', 'Lafortune', 'Bellegarde', 'Cudjoe', 'Jean-Louis', 'Moise', 'Pierre']),
    seat: 'Colonel',
    buildSettlement: (sink, ground, site) => ayitiVillage(sink, ground, site),
    tree: (sink, at, scale, seed) => (registerTreeParts(), palmTree(sink, at, scale, seed)),
  },
  'angola-janga': {
    name: 'ANGOLA JANGA',
    people: 'the Quilombolas',
    drawsOn: 'Afro-Brazilian quilombos such as Palmares, and capoeira',
    values: { primary: ['Freedom', 'Kin'], high: ['Faith'], contested: ['Trade'] },
    motifs: ['||#||#||', '(o)-(o)'],
    accents: ['#2F7A4A', '#2A2A2A', '#EFE6CF', '#D9892B'],
    mapGlyph: '&',
    trees: { kind: 'canopy', density: 0.14 },
    grass: 1.6,
    placeName: (r) => name2(['QUILOMBO', 'MOCAMBO', 'SERRA', 'VILA'], ['DO MACACO', 'DANDARA', 'AQUALTUNE', 'DAS PALMEIRAS', 'LIBERDADE', 'DO GANGA', 'AXE'])(r),
    personName: name2(['Benedita', 'Akotirene', 'Sabino', 'Luiza', 'Domingos', 'Tereza', 'Ambrosio', 'Joana', 'Benedito', 'Mariana'], ['da Serra', 'Mahin', 'dos Santos', 'Mbanza', 'Kiluanje', 'do Mocambo']),
    seat: 'Ganga',
    buildSettlement: (sink, ground, site) => angolaVillage(sink, ground, site),
    tree: (sink, at, scale, seed) => (registerTreeParts(), canopyTree(sink, at, scale, seed)),
  },
  'bioho-choco': {
    name: 'BIOHO-CHOCO',
    people: 'the Palenqueros',
    drawsOn: 'Afro-Colombian palenques and the Pacific coast',
    values: { primary: ['Kin', 'Freedom'], high: ['Trade'], contested: ['Faith'] },
    motifs: ['|_|_|_|', 'S~S~S'],
    accents: ['#2E7F7A', '#EDEDE4', '#C9A24B', '#6B4A2B'],
    mapGlyph: ',',
    trees: { kind: 'mangrove', density: 0.12 },
    grass: 1.2,
    placeName: (r) => name2(['PALENQUE', 'PUERTO', 'ESTERO', 'QUEBRADA', 'BOCA'], ['BIOHO', 'DEL MANGLAR', 'KUAGRO', 'MARIMBA', 'CURRULAO', 'DE LA LUNA', 'CHONTADURO'])(r),
    personName: name2(['Petrona', 'Wilson', 'Yolanda', 'Aurelio', 'Nidia', 'Esneda', 'Faustino', 'Cruz', 'Ramona'], ['Valencia', 'Mosquera', 'Cuesta', 'Palacios', 'Renteria', 'Cordoba', 'Murillo', 'Mina']),
    seat: 'Kuagro Head',
    buildSettlement: (sink, ground, site) => biohoVillage(sink, ground, site),
    tree: (sink, at, scale, seed) => (registerTreeParts(), mangroveTree(sink, at, scale, seed)),
  },
  'ife-edo': {
    name: 'IFE-EDO',
    people: 'the Bronze Cities',
    drawsOn: 'Yoruba and Edo city-states, the Benin bronzes',
    values: { primary: ['Honour', 'Faith'], high: ['Trade', 'Kin'], contested: ['Freedom'] },
    motifs: ['=====', '| : : |'],
    accents: ['#A64B2A', '#C9A24B', '#D2553A', '#E6DFD3'],
    mapGlyph: '+',
    trees: { kind: 'canopy', density: 0.15 },
    grass: 1.5,
    placeName: (r) => name2(['ILE', 'OKE', 'ILU', 'ODE', 'ISE', 'IGBO', 'OKO', 'UGBO'], ['ADE', 'OGUN', 'OSUN', 'OLUWA', 'ORA', 'AYO', 'IDIA', 'EWEKA'], '-')(r),
    personName: name2(['Adeyemi', 'Folake', 'Osagie', 'Ifeoluwa', 'Adunni', 'Babatunde', 'Omoregie', 'Iyabo', 'Ekundayo', 'Osaro'], ['Adebayo', 'Ogunleye', 'Osemwegie', 'Aigbe', 'Oyelaran', 'Iyamu', 'Akinola', 'Obasogie']),
    seat: 'Chief',
    buildSettlement: (sink, ground, site) => ifeVillage(sink, ground, site),
    tree: (sink, at, scale, seed) => (registerTreeParts(), canopyTree(sink, at, scale, seed)),
  },
  'asanteman-adinkra': {
    name: 'ASANTEMAN-ADINKRA',
    people: 'the Akan states',
    drawsOn: 'the Akan states and the Asante',
    values: { primary: ['Honour', 'Kin', 'Trade'], high: ['Faith'], contested: ['Freedom'] },
    motifs: ['[#+#]', '\\/\\/\\/'],
    accents: ['#E2B93B', '#A63A2E', '#1A1A1A', '#EEE8DC'],
    mapGlyph: '#',
    trees: { kind: 'canopy', density: 0.13 },
    grass: 1.5,
    placeName: (r) => `${pick(r, ['NKWA', 'ABO', 'AHWIA', 'KYEKYE', 'NTONSO', 'ADUM', 'BONWI', 'ODUM'])}${pick(r, ['SO', 'MAN', 'KUROM', 'ASE', 'DWOM', 'KROM'])}`,
    personName: name2(['Kwame', 'Ama', 'Kofi', 'Akua', 'Yaw', 'Abena', 'Kwaku', 'Adwoa', 'Kwabena', 'Afia'], ['Boateng', 'Owusu', 'Asante', 'Mensah', 'Agyeman', 'Ofori', 'Amoako', 'Nkansah']),
    seat: 'Ohene',
    buildSettlement: (sink, ground, site) => asanteVillage(sink, ground, site),
    tree: (sink, at, scale, seed) => (registerTreeParts(), canopyTree(sink, at, scale, seed)),
  },
  'uswahilini-kaskazi': {
    name: 'USWAHILINI-KASKAZI',
    people: 'the Swahili towns',
    drawsOn: 'the Swahili city-states and the Indian Ocean diaspora',
    values: { primary: ['Trade'], high: ['Faith', 'Kin'], contested: ['Honour'] },
    motifs: ['[|*|]', '/^\\/^\\'],
    accents: ['#F1EBDD', '#3FB6B0', '#8A5A33', '#C4442F'],
    mapGlyph: ':',
    trees: { kind: 'palm', density: 0.06 },
    grass: 0.6,
    placeName: (r) => name2(['MJI', 'BANDARI', 'RAS', 'KISIWA', 'PWANI'], ['MKUU', 'MWEZI', 'NYOTA', 'UPEPO', 'KASKAZI', 'MARJANI', 'SIMBA', 'DHAHABU'])(r),
    personName: name2(['Amina', 'Bakari', 'Fatuma', 'Hamisi', 'Mwanaisha', 'Juma', 'Zawadi', 'Omari', 'Rehema', 'Shabani'], ['Mwinyi', 'Kombo', 'Shamte', 'Mazrui', 'Nabhani', 'Mbaraka', 'Hamadi', 'Sefu']),
    seat: 'Diwani',
    buildSettlement: (sink, ground, site) => swahiliTown(sink, ground, site),
    tree: (sink, at, scale, seed) => (registerTreeParts(), palmTree(sink, at, scale, seed)),
  },
  'aksum-lalibela': {
    name: 'AKSUM-LALIBELA',
    people: 'the Highlanders',
    drawsOn: 'Aksum and the Ethiopian highlands',
    values: { primary: ['Faith', 'Honour', 'Freedom'], high: ['Kin'], contested: ['Trade'] },
    motifs: ['[o]--[o]', '<+>|<+>'],
    accents: ['#F2EEE4', '#E2B93B', '#3E8E4E', '#A63A2E'],
    mapGlyph: 'M',
    trees: { kind: 'acacia', density: 0.05 },
    grass: 0.9,
    placeName: (r) => name2(['DEBRE', 'ENDA', 'MAI', 'AMBA', 'ADI'], ['TSION', 'SELAM', 'BERHAN', 'MESQEL', 'TABOR', 'KIDANE', 'LIBANOS'])(r),
    personName: name2(['Mulu', 'Abebe', 'Tsehay', 'Dawit', 'Selamawit', 'Yonas', 'Mekdes', 'Haile', 'Almaz', 'Berhanu'], ['Tesfaye', 'Gebru', 'Alemu', 'Wolde', 'Kebede', 'Bekele', 'Desta', 'Assefa']),
    seat: 'Ras',
    buildSettlement: (sink, ground, site) => aksumVillage(sink, ground, site),
    tree: (sink, at, scale, seed) => (registerTreeParts(), acaciaTree(sink, at, scale, seed)),
  },
  'kush-dzimbabwe': {
    name: 'KUSH-DZIMBABWE',
    people: 'the Stone Kingdoms',
    drawsOn: 'Great Zimbabwe and the Nile kingdoms of Kush',
    values: { primary: ['Kin', 'Honour', 'Faith'], high: ['Trade'], contested: ['Freedom'] },
    motifs: ['VVVVV', '[#][#]', '/A\\'],
    accents: ['#8C8A86', '#9A3B24', '#E2B93B', '#C08A4B'],
    mapGlyph: 'v',
    trees: { kind: 'acacia', density: 0.06 },
    grass: 0.8,
    placeName: (r) => `${pick(r, ['DZIMBA', 'MAPU', 'NYA', 'CHIWA', 'MUTA', 'KHA', 'NAPA'])}${pick(r, ['MABWE', 'NGU', 'TARE', 'RIRA', 'ZUVA', 'SHUMBA', 'TA'])}`,
    personName: name2(['Tendai', 'Nyasha', 'Chipo', 'Farai', 'Rudo', 'Tafadzwa', 'Amanirenas', 'Natakamani', 'Shingai', 'Kudzai'], ['Moyo', 'Ncube', 'Dube', 'Mutasa', 'Chirwa', 'Shumba', 'Sibanda', 'Mhlanga']),
    seat: 'Mambo',
    buildSettlement: (sink, ground, site) => kushVillage(sink, ground, site),
    tree: (sink, at, scale, seed) => (registerTreeParts(), acaciaTree(sink, at, scale, seed)),
  },
  'kel-tagelmust': {
    name: 'KEL TAGELMUST',
    people: 'the People of the Veil',
    drawsOn: 'the Tuareg confederations of the Sahara',
    values: { primary: ['Freedom', 'Trade', 'Honour'], high: ['Kin'], contested: ['Faith'] },
    motifs: ['+:O:+', 'X|#|X'],
    accents: ['#2B3A7A', '#EFEDE6', '#D9B45A', '#B8BEC6'],
    mapGlyph: "'",
    trees: { kind: 'acacia', density: 0.01 },
    grass: 0.15,
    placeName: (r) => name2(['TIN', 'IN', 'TI', 'AGAD', 'TAMA'], ['TAGHAT', 'EMELLEN', 'TADRART', 'AKAL', 'AMAN', 'ASUF', 'TILELLI'], '-')(r),
    personName: name2(['Tinhinan', 'Ghali', 'Taklit', 'Akli', 'Amastan', 'Dassine', 'Intalla', 'Tazerzait', 'Fadimata'], ['ag Akli', 'ag Amastan', 'ag Ghali', 'welet Tinhinan', 'ag Intalla', 'welet Dassine']),
    seat: 'Amenokal',
    buildSettlement: (sink, ground, site) => kelCamp(sink, ground, site),
    tree: (sink, at, scale, seed) => (registerTreeParts(), acaciaTree(sink, at, scale, seed)),
  },
  'malambo-chincha': {
    name: 'MALAMBO-CHINCHA',
    people: 'the Callejon',
    drawsOn: 'Afro-Peruvian communities of the coast and the Chincha valley',
    values: { primary: ['Kin', 'Faith'], high: ['Freedom', 'Honour'], contested: ['Trade'] },
    motifs: ['|=|=|', '+o+o+'],
    accents: ['#B8322A', '#EDE3C8', '#2A2A2A', '#C9A24B'],
    mapGlyph: 'w',
    trees: { kind: 'acacia', density: 0.03 },
    grass: 0.35,
    placeName: (r) => name2(['CALLEJON', 'HACIENDA', 'CHACRA', 'BARRIO', 'VINA'], ['DEL SOCABON', 'DEL CAJON', 'EL CARMEN', 'EL GUAYABO', 'DEL ZAPATEO', 'DE LA QUIJADA', 'DEL FESTEJO'])(r),
    personName: name2(['Amador', 'Rosa', 'Teodoro', 'Victoria', 'Lucila', 'Porfirio', 'Eusebia', 'Ceferino', 'Jesusa', 'Abelardo'], ['Campos', 'Vasquez', 'Carabali', 'Mina', 'Lucumi', 'Medina', 'Barrionuevo', 'Avalos']),
    seat: 'Mayordomo',
    buildSettlement: (sink, ground, site) => malamboCallejon(sink, ground, site),
    tree: (sink, at, scale, seed) => (registerTreeParts(), acaciaTree(sink, at, scale, seed)),
  },
  'yanga-chica': {
    name: 'YANGA-CHICA',
    people: 'the Free Towns',
    drawsOn: 'Afro-Mexican free towns of Veracruz and the Costa Chica',
    values: { primary: ['Freedom', 'Kin'], high: ['Honour', 'Trade'], contested: ['Faith'] },
    motifs: ['(^)(^)', '=O=O='],
    accents: ['#D9892B', '#2F7A4A', '#EDE3C8', '#6B4A2B'],
    mapGlyph: 'o',
    trees: { kind: 'canopy', density: 0.07 },
    grass: 1.4,
    placeName: (r) => name2(['PUEBLO', 'CERRO', 'LOMA', 'RANCHO', 'ARROYO'], ['DEL CIMARRON', 'DE LA ARTESA', 'REDONDO', 'DE LOS DIABLOS', 'DEL CHILATE', 'TERCERA RAIZ'])(r),
    personName: name2(['Hermelinda', 'Baltazar', 'Catarina', 'Gaspar', 'Remedios', 'Isidro', 'Candelaria', 'Melquiades', 'Tomasa', 'Efrain'], ['Noyola', 'Salinas', 'Peñaloza', 'Cruz', 'Bernal', 'Mariche', 'Tapia', 'Jimenez']),
    seat: 'Comisario',
    buildSettlement: (sink, ground, site) => yangaPueblo(sink, ground, site),
    tree: (sink, at, scale, seed) => (registerTreeParts(), canopyTree(sink, at, scale, seed)),
  },
  'crossing-guilds': {
    name: 'THE CROSSING GUILDS',
    people: 'the Guildsfolk',
    drawsOn: 'Black Britain and Black Europe: printers, sailors, abolitionist societies',
    values: { primary: ['Freedom', 'Honour'], high: ['Kin', 'Trade'], contested: ['Faith'] },
    motifs: ['[=][=]', '>-<>-<'],
    accents: ['#1C2951', '#A63A2E', '#EEE8DC', '#C9A24B'],
    mapGlyph: 'B',
    trees: { kind: 'liveoak', density: 0.04 },
    grass: 1.0,
    placeName: (r) => name2(["PRINTERS'", 'ABOLITION', 'FREEDOM', "SAILORS'", 'PETITION', 'LANTERN', "WEAVERS'"], ['QUAY', 'ROW', 'WHARF', 'STEPS', 'YARD', 'LANE', 'HILL'])(r),
    personName: name2(['Josiah', 'Mercy', 'Cato', 'Hester', 'Bartholomew', 'Prudence', 'Scipio', 'Lydia', 'Ezekiel', 'Patience'], ['Freeman', 'Hartley', 'Cole', 'Wilkins', 'Ashby', 'Greaves', 'Lovell', 'Thorne']),
    seat: 'Guild Speaker',
    buildSettlement: (sink, ground, site) => crossingPort(sink, ground, site),
    tree: (sink, at, scale, seed) => (registerTreeParts(), liveOak(sink, at, scale, seed)),
  },
  'janjira-habsha': {
    name: 'JANJIRA-HABSHA',
    people: 'the Siddi',
    drawsOn: 'the Siddi of the Indian coast and the sea fort of Janjira',
    values: { primary: ['Faith', 'Honour'], high: ['Kin', 'Trade'], contested: ['Freedom'] },
    motifs: ['(*)~(*)', '|^|^|'],
    accents: ['#2E6B3E', '#EFEDE6', '#4A4A4A', '#C9A24B'],
    mapGlyph: 'A',
    trees: { kind: 'palm', density: 0.1 },
    grass: 1.1,
    placeName: (r) => name2(['JAL DURG', 'KILLA', 'BANDAR', 'KOT'], ['HABSHI', 'SIDDI', 'KAMBATA', 'KUDA', 'RATAN', 'SABAYA', 'DHAMAL'])(r),
    personName: name2(['Siddi Karim', 'Siddi Yusuf', 'Bilal', 'Fatima', 'Kasim', 'Hawa', 'Jamal', 'Zubeida', 'Rahim', 'Mariam'], ['Habshi', 'Kambata', 'Sabaya', 'Mubarak', 'Dhamal', 'Kudawala']),
    seat: 'Nawab',
    buildSettlement: (sink, ground, site) => janjiraKilla(sink, ground, site),
    tree: (sink, at, scale, seed) => (registerTreeParts(), palmTree(sink, at, scale, seed)),
  },
} satisfies Record<string, Partial9>;

export type PeopleId = keyof typeof PEOPLES;
