import * as THREE from 'three';
import { PartSink, buildCompound, rng } from './buildingGrammar';
import { shotgunHouse, praiseHouse, tabbyFort, lighthouse, pier, registerCoastParts, type Built } from './coastGrammar';
import { baobabTree, liveOak, registerTreeParts } from './trees';
import { PEOPLES, type PeopleId } from './peoples';

/**
 * Culture profiles: each people of the Confederation as data. The world
 * generator never hard-codes a people; it reads the profile for the ground
 * it is building on. Adding a people means adding a profile (and, when its
 * architecture is new, a grammar), not touching the generator.
 *
 * Values, motifs and accents come from the lore dossier.
 */

export type CultureId = 'wagadu-manden' | 'freemans-coast' | PeopleId;
export type Value = 'Honour' | 'Kin' | 'Trade' | 'Faith' | 'Freedom';

/** What a settlement builder hands back to the chunk that owns it. */
export interface SettlementBuild {
  boxes: Built['boxes'];
  circles: Built['circles'];
  lamps: Built['lamps'];
  /** Street centre lines, drawn as packed-earth paths. */
  streets: THREE.Vector2[][];
}

/** Ground access a builder needs: heights and a check for open, buildable ground. */
export interface Ground {
  heightAt(x: number, z: number): number;
  /** Lowest ground under a square footprint of half-size r. */
  seat(x: number, z: number, r: number): number;
  /** True where nothing can be built (sea, river, too steep). */
  blocked(x: number, z: number, r: number): boolean;
}

export interface CultureProfile {
  id: CultureId;
  /** The people's name, as shown on arrival. */
  name: string;
  people: string;
  drawsOn: string;
  values: { primary: Value[]; high: Value[]; contested: Value[] };
  /** Greyscale-legible ASCII motifs (for walls, banners and the map). */
  motifs: string[];
  /** Accent colours, display hex. */
  accents: string[];
  /** Symbol on the world map. */
  mapGlyph: string;
  /** Trees per 1000 m² of open ground, and the kind. */
  trees: { kind: 'baobab' | 'liveoak' | 'palm' | 'canopy' | 'mangrove' | 'acacia'; density: number };
  /** Grass and reeds: 0..1 multiplier on how much grows. */
  grass: number;
  placeName(rand: () => number): string;
  /** A person's name from this people (council members, townsfolk). */
  personName(rand: () => number): string;
  /** What this people calls its member on the Confederation council. */
  seat: string;
  buildSettlement(sink: PartSink, ground: Ground, site: { x: number; z: number; rot: number; seed: number; kind: 'village' | 'town' }, seaward: THREE.Vector2): SettlementBuild;
  tree(sink: PartSink, at: THREE.Vector3, scale: number, seed: number): number;
}

const pick = <T,>(rand: () => number, list: readonly T[]) => list[Math.floor(rand() * list.length)];

// ---------------------------------------------------------------- Wagadu-Manden

/**
 * Banco compounds facing a shared square with a baobab at its heart, the
 * way Manden villages gather around a meeting tree.
 */
function mandenVillage(sink: PartSink, ground: Ground, site: { x: number; z: number; rot: number; seed: number }): SettlementBuild {
  registerTreeParts();
  const rand = rng(site.seed);
  const out: SettlementBuild = { boxes: [], circles: [], lamps: [], streets: [] };
  const lots: { x: number; z: number; r: number }[] = [];
  const count = 5 + Math.floor(rand() * 4);
  const LOT = 7;
  for (let tries = 0; tries < 120 && lots.length < count; tries++) {
    const a = rand() * Math.PI * 2;
    const r = 13 + rand() * 14;
    const x = site.x + Math.cos(a) * r;
    const z = site.z + Math.sin(a) * r;
    if (ground.blocked(x, z, 5)) continue;
    if (lots.some((l) => Math.hypot(l.x - x, l.z - z) < l.r + LOT)) continue;
    const rot = Math.atan2(site.x - x, site.z - z) + (rand() - 0.5) * 0.4;
    const res = buildCompound(sink, { at: new THREE.Vector3(x, ground.seat(x, z, 4), z), rot, seed: site.seed * 131 + lots.length * 17 + 1 });
    lots.push({ x, z, r: Math.max(LOT, res.radius) });
    out.boxes.push(...res.boxes);
    out.circles.push(...res.circles);
    out.lamps.push({ pos: res.lamp, color: '#FF9E3D', power: 0.6, radius: 10 });
    // A footpath from each door to the square.
    out.streets.push([new THREE.Vector2(x, z), new THREE.Vector2(site.x, site.z)]);
  }
  const tr = baobabTree(sink, new THREE.Vector3(site.x, ground.heightAt(site.x, site.z), site.z), 1.1, site.seed);
  out.circles.push({ x: site.x, z: site.z, r: tr });
  out.lamps.push({ pos: new THREE.Vector3(site.x + 3, ground.heightAt(site.x, site.z) + 1.2, site.z + 3), color: '#FF9E3D', power: 0.9, radius: 14 });
  return out;
}

const MANDEN_FIRST = ['Ka', 'Nia', 'Kri', 'Do', 'Si', 'Djen', 'Ke', 'Ba', 'Kou', 'Sa', 'Wa', 'Ti', 'Ma', 'Fa'];
const MANDEN_MID = ['ra', 'ma', 'na', 'ba', 'la', 'ya', 'ko', 'ni', 'go', 'ri'];
const MANDEN_END = ['ba', 'ni', 'na', 'koro', 'dougou', 'so', 'kan', 'la', 'ri', 'bougou'];
const MANDEN_GIVEN = ['Fakoli', 'Sogolon', 'Kankou', 'Mamadi', 'Siriman', 'Nare', 'Balla', 'Kadiatou', 'Djeneba', 'Tiramakan', 'Nyuma', 'Assitan', 'Fanta', 'Moussa'];
const MANDEN_CLAN = ['Keita', 'Traore', 'Diabate', 'Kouyate', 'Camara', 'Konate', 'Sissoko', 'Coulibaly', 'Diarra', 'Doumbia'];

// ---------------------------------------------------------------- Freeman's Coast

/**
 * A street of shotgun houses running along the shore, a praise house at the
 * head of the street, and for the port town a tabby fort, a lighthouse and a
 * pier out into the sea.
 */
function coastSettlement(
  sink: PartSink,
  ground: Ground,
  site: { x: number; z: number; rot: number; seed: number; kind: 'village' | 'town' },
  seaward: THREE.Vector2,
): SettlementBuild {
  registerCoastParts();
  registerTreeParts();
  const rand = rng(site.seed);
  const out: SettlementBuild = { boxes: [], circles: [], lamps: [], streets: [] };
  const add = (b: Built) => {
    out.boxes.push(...b.boxes);
    out.circles.push(...b.circles);
    out.lamps.push(...b.lamps);
  };
  // The street runs along the shore: across the seaward direction.
  const along = new THREE.Vector2(-seaward.y, seaward.x);
  const half = site.kind === 'town' ? 34 : 22 + rand() * 8;
  const a = new THREE.Vector2(site.x, site.z).addScaledVector(along, -half);
  const b = new THREE.Vector2(site.x, site.z).addScaledVector(along, half);
  const street: THREE.Vector2[] = [];
  for (let t = 0; t <= 1.0001; t += 1 / 30) street.push(a.clone().lerp(b, t));
  out.streets.push(street);

  // Houses face the street from both sides, gable ends to it.
  const SETBACK = 9;
  for (const side of [-1, 1]) {
    // Which way a house on this side faces: back toward the street.
    const face = Math.atan2(-seaward.x * side, -seaward.y * side);
    let t = -half + 6 + rand() * 3;
    while (t < half - 5) {
      const c = new THREE.Vector2(site.x, site.z).addScaledVector(along, t).addScaledVector(seaward, side * SETBACK);
      if (!ground.blocked(c.x, c.y, 4)) {
        add(shotgunHouse(sink, new THREE.Vector3(c.x, ground.seat(c.x, c.y, 3), c.y), face, site.seed * 17 + Math.round(t * 10) + side));
      }
      t += 7 + rand() * 3.5;
    }
  }
  // The praise house closes the head of the street, facing down it.
  const head = b.clone().addScaledVector(along, 9);
  if (!ground.blocked(head.x, head.y, 6)) {
    add(praiseHouse(sink, new THREE.Vector3(head.x, ground.seat(head.x, head.y, 5), head.y), Math.atan2(-along.x, -along.y), site.seed + 9));
  }
  // A live oak or two shading the street.
  for (let k = 0; k < 2; k++) {
    const o = new THREE.Vector2(site.x, site.z).addScaledVector(along, (rand() - 0.5) * half * 1.4).addScaledVector(seaward, -(SETBACK + 12 + rand() * 6));
    if (ground.blocked(o.x, o.y, 3)) continue;
    const r = liveOak(sink, new THREE.Vector3(o.x, ground.heightAt(o.x, o.y), o.y), 1 + rand() * 0.3, site.seed + 40 + k);
    out.circles.push({ x: o.x, z: o.y, r });
  }

  if (site.kind === 'town') {
    // The fort guards the far end of the street, its gate turned inland.
    const f = a.clone().addScaledVector(along, -14);
    add(tabbyFort(sink, new THREE.Vector3(f.x, ground.seat(f.x, f.y, 9), f.y), Math.atan2(-seaward.x, -seaward.y)));
    // Lighthouse and pier on the beach in front of the town.
    const l = new THREE.Vector2(site.x, site.z).addScaledVector(seaward, 24).addScaledVector(along, 10);
    add(lighthouse(sink, new THREE.Vector3(l.x, ground.seat(l.x, l.y, 2.5), l.y)));
    const p = new THREE.Vector2(site.x, site.z).addScaledVector(seaward, 26).addScaledVector(along, -6);
    pier(sink, new THREE.Vector3(p.x, 0, p.y), Math.atan2(-seaward.x, -seaward.y), 26);
    out.streets.push([new THREE.Vector2(site.x, site.z), new THREE.Vector2(site.x, site.z).addScaledVector(seaward, 22)]);
  }
  return out;
}

const COAST_FIRST = ['Jubilee', 'Liberty', 'Canaan', 'Hope', "Freedmen's", 'Juneteenth', 'Tidewater', 'Second Line', 'Promise', 'Ring Shout', 'Deliverance', 'Gullah'];
const COAST_END = ['Landing', 'Point', 'Bluff', 'Hammock', 'Creek', 'Quarter', 'Reach', 'Harbor', 'Crossing'];
const COAST_GIVEN = ['Josephine', 'Ezekiel', 'Delia', 'Solomon', 'Hattie', 'Isaiah', 'Clementine', 'Augustus', 'Ruby', 'Moses', 'Odessa', 'Lucius'];
const COAST_FAMILY = ['Freeman', 'Gadsden', 'Middleton', 'Grimes', 'Weston', 'Bennett', 'Cuffee', 'Hightower', 'Pinckney', 'Jubilee'];

export const CULTURES: Record<CultureId, CultureProfile> = {
  'wagadu-manden': {
    id: 'wagadu-manden',
    name: 'WAGADU-MANDEN',
    people: 'the Manden',
    drawsOn: 'Ghana, Mali and Songhay empires',
    values: { primary: ['Honour', 'Kin'], high: ['Trade', 'Faith'], contested: ['Freedom'] },
    motifs: ['|/\\^/\\|==', '<*>:<*>'],
    accents: ['#C88A3B', '#1A1A1A', '#E6DFD3', '#8A3B24'],
    mapGlyph: '"',
    trees: { kind: 'baobab', density: 0.05 },
    grass: 1,
    placeName(rand) {
      return (pick(rand, MANDEN_FIRST) + (rand() < 0.5 ? pick(rand, MANDEN_MID) : '') + pick(rand, MANDEN_END)).toUpperCase();
    },
    personName: (rand) => `${pick(rand, MANDEN_GIVEN)} ${pick(rand, MANDEN_CLAN)}`,
    seat: 'Kuntigi',
    buildSettlement: (sink, ground, site) => mandenVillage(sink, ground, site),
    tree(sink, at, scale, seed) {
      registerTreeParts();
      return baobabTree(sink, at, scale, seed);
    },
  },
  'freemans-coast': {
    id: 'freemans-coast',
    name: "FREEMAN'S COAST",
    people: 'the Remembered',
    drawsOn: 'Black Americans, Gullah Geechee, the Atlantic returnee ports',
    values: { primary: ['Freedom', 'Faith'], high: ['Honour', 'Trade'], contested: ['Kin'] },
    motifs: ['[=o=]', '~(O)~'],
    accents: ['#86BCD0', '#E8E0CF', '#C9A24B', '#1C2951'],
    mapGlyph: ';',
    trees: { kind: 'liveoak', density: 0.1 },
    grass: 1.3,
    placeName(rand) {
      return `${pick(rand, COAST_FIRST)} ${pick(rand, COAST_END)}`.toUpperCase();
    },
    personName: (rand) => `${pick(rand, COAST_GIVEN)} ${pick(rand, COAST_FAMILY)}`,
    seat: 'Elder',
    buildSettlement: (sink, ground, site, seaward) => coastSettlement(sink, ground, site, seaward),
    tree(sink, at, scale, seed) {
      registerTreeParts();
      return liveOak(sink, at, scale, seed);
    },
  },
  ...(Object.fromEntries(Object.entries(PEOPLES).map(([id, p]) => [id, { id, ...p }])) as unknown as Record<PeopleId, CultureProfile>),
};
