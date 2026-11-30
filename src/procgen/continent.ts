import * as THREE from 'three';
import FastNoiseLite from 'fastnoise-lite';
import { rng } from './buildingGrammar';
import { CULTURES, type CultureId } from './cultures';

/**
 * Alkebulan, rolled from one world seed.
 *
 * Every people of the Confederation has a region, each with its own biome:
 *   - Wagadu-Manden holds the heart, the Sahel savanna around the starting
 *     outpost, crossed by the great river and broken by dune fields;
 *   - the coastal peoples share the shore in long stretches: Freeman's Coast
 *     (tidal marsh) straight out from the outpost, then, in an order the seed
 *     picks, Ayiti-Kromanti (volcanic hills), Uswahilini-Kaskazi (coral
 *     shore), Bioho-Choco (mangroves), Malambo-Chincha (coastal desert with
 *     irrigated valleys), the Crossing Guilds (cliff-top port) and
 *     Janjira-Habsha (basalt headlands);
 *   - the inland peoples lie beyond Wagadu-Manden in a ring the seed shuffles:
 *     Ife-Edo and Asanteman-Adinkra (rainforest and hill forest), Angola Janga
 *     (forest ridges), Aksum-Lalibela (flat-topped highlands), Kush-Dzimbabwe
 *     (granite plateau and kopjes), Yanga-Chica (sierra foothills) and Kel
 *     Tagelmust (dune sea and salt pans,
 *     always on the northern side, beyond the Harmattan Dune Sea).
 *
 * The seed decides which way the coast lies, how far it is, how its shoreline
 * wanders, where each people's land lies and where every settlement stands.
 * Everything here is a plain function of (x, z), so any chunk can be rebuilt
 * on demand and always comes out the same for the same seed.
 */

/** Sea floor the shore slopes down to. */
const SEA_FLOOR = -2.2;
/** Lowest dry ground on the Coast (keeps marsh hollows above the waterline). */
const MARSH_Y = 0.3;
/** Settlements are scattered on a jittered grid of this pitch. */
const SITE_CELL = 150;
/** The Solar Spire, the one fixed landmark of Alkebulan: here on every seed. */
export const SPIRE = new THREE.Vector2(70, -330);
/** No streamed settlement this close to the hand-built outpost. */
const HOME_R = 140;
/** Freeman's Coast runs this far each way along the shore from the outpost. */
const FREEMAN_HALF = 340;
/** Length of every other coastal people's stretch of shore. */
const COAST_STRETCH = 470;
/** How far Wagadu-Manden reaches before the inland peoples (power-diagram bias). */
const MANDEN_BIAS = 330;
/** Metres over which two neighbouring peoples' land blends. */
const BLEND = 60;

export const COASTAL: CultureId[] = ['freemans-coast', 'ayiti-kromanti', 'uswahilini-kaskazi', 'bioho-choco', 'malambo-chincha', 'crossing-guilds', 'janjira-habsha'];
export const INLAND: CultureId[] = ['ife-edo', 'asanteman-adinkra', 'angola-janga', 'aksum-lalibela', 'kush-dzimbabwe', 'yanga-chica', 'kel-tagelmust'];

export interface RegionWeights {
  /** 0..1: how much of the coastal band this ground is. */
  coast: number;
  /** Signed metres from the shoreline: negative inland, positive out at sea. */
  shore: number;
  /** The peoples whose land this is, strongest first, weights summing to 1. */
  peoples: [CultureId, number][];
}

export interface SiteSpec {
  id: string;
  x: number;
  z: number;
  culture: CultureId;
  /** 'town' is the coast's lighthouse port; the rest are villages. */
  kind: 'village' | 'town';
  name: string;
  seed: number;
  /** Rotation of the main street (the coast runs along the shore). */
  rot: number;
}

export class Continent {
  readonly seed: number;
  /** Unit vector from the outpost toward the sea. */
  readonly seaward: THREE.Vector2;
  /** Distance from the outpost to the mean shoreline. */
  readonly shoreDist: number;
  /** Width of the coastal band inland from the shore. */
  readonly coastDepth: number;
  /** Heart of each inland people's land (Wagadu-Manden is at the outpost). */
  readonly centres: { people: CultureId; x: number; z: number; bias: number }[];
  /** The coastal peoples after Freeman's Coast, in the order they come along the shore. */
  readonly coastOrder: CultureId[];
  private readonly warp = new FastNoiseLite();
  private readonly border = new FastNoiseLite();
  private readonly savanna = new FastNoiseLite();
  private readonly duneField = new FastNoiseLite();
  private readonly dunes = new FastNoiseLite();
  private readonly marsh = new FastNoiseLite();
  private readonly hills = new FastNoiseLite();
  private readonly ridges = new FastNoiseLite();
  private readonly kopjes = new FastNoiseLite();
  private readonly salt = new FastNoiseLite();
  private readonly siteCache = new Map<string, SiteSpec | null>();
  /** The coast's lighthouse port: always placed where the sea is nearest. */
  readonly port: SiteSpec;

  constructor(seed: number) {
    this.seed = seed;
    const rand = rng(seed * 7919 + 13);
    // The sea lies somewhere in the southern half (the Dune Sea is north),
    // never straight back along the river.
    const a = Math.PI * (0.15 + 0.7 * rand());
    this.seaward = new THREE.Vector2(Math.cos(a), Math.sin(a));
    this.shoreDist = 380 + rand() * 160;
    this.coastDepth = 190 + rand() * 60;

    const setup = (n: FastNoiseLite, s: number, freq: number, octaves: number, ridged = false) => {
      n.SetSeed(seed * 31 + s);
      n.SetNoiseType(FastNoiseLite.NoiseType.OpenSimplex2);
      n.SetFractalType(ridged ? FastNoiseLite.FractalType.Ridged : FastNoiseLite.FractalType.FBm);
      n.SetFractalOctaves(octaves);
      n.SetFrequency(freq);
    };
    setup(this.warp, 1, 0.004, 3);
    setup(this.border, 2, 0.006, 2);
    setup(this.savanna, 3, 0.02, 3);
    setup(this.duneField, 4, 0.006, 2);
    setup(this.dunes, 5, 0.02, 3, true);
    setup(this.marsh, 6, 0.03, 3);
    setup(this.hills, 7, 0.011, 3);
    setup(this.ridges, 8, 0.009, 3, true);
    setup(this.kopjes, 9, 0.045, 2);
    setup(this.salt, 10, 0.007, 2);

    // Inland peoples on a ring beyond Wagadu-Manden, on the landward side.
    // Kel Tagelmust always takes the slot furthest north, past the Dune Sea.
    const land = Math.atan2(-this.seaward.y, -this.seaward.x);
    const order = [...INLAND.filter((p) => p !== 'kel-tagelmust')];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const slots = INLAND.map((_, k) => {
      const ang = land + (k / (INLAND.length - 1) - 0.5) * 3.4 + (rand() - 0.5) * 0.25;
      const d = 720 + rand() * 220;
      return { x: Math.cos(ang) * d, z: Math.sin(ang) * d };
    });
    const north = slots.reduce((best, s, k) => (s.z < slots[best].z ? k : best), 0);
    let next = 0;
    this.centres = [
      { people: 'wagadu-manden', x: 0, z: -10, bias: MANDEN_BIAS },
      ...slots.map((s, k) => ({ people: k === north ? ('kel-tagelmust' as CultureId) : order[next++], ...s, bias: 0 })),
    ];
    const coastal = COASTAL.slice(1);
    for (let i = coastal.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [coastal[i], coastal[j]] = [coastal[j], coastal[i]];
    }
    this.coastOrder = coastal;

    // The port sits on the shore straight out from the outpost, nudged to
    // where the warped shoreline actually is.
    const px = this.seaward.x * this.shoreDist;
    const pz = this.seaward.y * this.shoreDist;
    const back = this.region(px, pz).shore + 26;
    const site = { x: px - this.seaward.x * back, z: pz - this.seaward.y * back };
    this.port = {
      id: 'port',
      ...site,
      culture: 'freemans-coast',
      kind: 'town',
      name: CULTURES['freemans-coast'].placeName(rng(seed * 101 + 5)),
      seed: seed * 101 + 5,
      rot: Math.atan2(this.seaward.x, this.seaward.y),
    };
  }

  /** Which coastal people holds this point along the shore (signed metres from the outpost's stretch). */
  private coastalAt(along: number): [CultureId, number][] {
    const side = along >= 0 ? 0 : 1;
    const d = Math.abs(along);
    const stretch = (k: number): CultureId => (k < 0 ? 'freemans-coast' : this.coastOrder[(2 * k + side) % this.coastOrder.length]);
    const k = d < FREEMAN_HALF ? -1 : Math.floor((d - FREEMAN_HALF) / COAST_STRETCH);
    // Distance to the nearer edge of this stretch, and who is over it.
    const start = k < 0 ? -FREEMAN_HALF : FREEMAN_HALF + k * COAST_STRETCH;
    const end = k < 0 ? FREEMAN_HALF : start + COAST_STRETCH;
    const toEnd = end - d;
    const toStart = d - start;
    const near = Math.min(toEnd, k < 0 ? Infinity : toStart);
    if (near >= BLEND / 2) return [[stretch(k), 1]];
    const other = toEnd < toStart || k < 0 ? stretch(k + 1) : stretch(k - 1);
    const wa = THREE.MathUtils.clamp(0.5 + near / BLEND, 0.5, 1);
    return [
      [stretch(k), wa],
      [other, 1 - wa],
    ];
  }

  /** Which inland people holds (x, z): a warped power diagram around their hearts. */
  private inlandAt(x: number, z: number): [CultureId, number][] {
    const wx = x + this.warp.GetNoise(x + 500, z) * 90;
    const wz = z + this.warp.GetNoise(x, z - 500) * 90;
    let b1 = Infinity;
    let b2 = Infinity;
    let p1: CultureId = 'wagadu-manden';
    let p2: CultureId = 'wagadu-manden';
    for (const c of this.centres) {
      const d = Math.hypot(wx - c.x, wz - c.z) - c.bias;
      if (d < b1) {
        b2 = b1;
        p2 = p1;
        b1 = d;
        p1 = c.people;
      } else if (d < b2) {
        b2 = d;
        p2 = c.people;
      }
    }
    const gap = b2 - b1;
    if (gap >= BLEND) return [[p1, 1]];
    const w = 0.5 + 0.5 * (gap / BLEND);
    return [
      [p1, w],
      [p2, 1 - w],
    ];
  }

  /** Where this ground sits relative to the shore, and whose land it is. */
  region(x: number, z: number): RegionWeights {
    // Shoreline: a line across the seaward direction, bent by warped noise
    // into bays and headlands.
    const along = -x * this.seaward.y + z * this.seaward.x;
    const out = x * this.seaward.x + z * this.seaward.y;
    const bend = this.warp.GetNoise(along, 0) * 70 + this.warp.GetNoise(x, z) * 18;
    const shore = out - this.shoreDist - bend;
    // The coastal band's inland edge runs roughly parallel to the shore, wavering.
    const edge = -this.coastDepth + this.border.GetNoise(x, z) * 45;
    const coast = THREE.MathUtils.smoothstep(shore, edge - 25, edge + 25);
    const peoples: [CultureId, number][] = [];
    const addAll = (list: [CultureId, number][], k: number) => {
      if (k <= 0) return;
      for (const [p, w] of list) {
        const e = peoples.find((q) => q[0] === p);
        if (e) e[1] += w * k;
        else peoples.push([p, w * k]);
      }
    };
    addAll(this.inlandAt(x, z), 1 - coast);
    addAll(this.coastalAt(along + this.border.GetNoise(along * 0.5, 77) * 40), coast);
    peoples.sort((a, b) => b[1] - a[1]);
    return { coast, shore, peoples };
  }

  culture(x: number, z: number): CultureId {
    return this.region(x, z).peoples[0][0];
  }

  /** True out at sea, deeper than wading. */
  isSea(x: number, z: number): boolean {
    return this.region(x, z).shore > 0 && this.heightAt(x, z) < -0.7;
  }

  /** Ground height away from the hand-built home terrain (no river; the terrain carves it). */
  heightAt(x: number, z: number): number {
    const { coast, shore, peoples } = this.region(x, z);
    let h = 0;
    for (const [p, w] of peoples) h += w * this.biomeHeight(p, x, z, shore);
    // The shore: a beach slopes from the land into the sea.
    const beach = THREE.MathUtils.smoothstep(shore, -14, 18);
    h = THREE.MathUtils.lerp(Math.max(h, coast > 0.5 ? MARSH_Y : h), SEA_FLOOR, beach);
    return h;
  }

  /** Each people's land, before blending: the shape of its biome. */
  private biomeHeight(p: CultureId, x: number, z: number, shore: number): number {
    const sav = this.savanna.GetNoise(x, z);
    switch (p) {
      case 'freemans-coast':
        // Low, nearly flat marsh hammocks.
        return Math.max(MARSH_Y, MARSH_Y + 0.25 + this.marsh.GetNoise(x, z) * 0.45);
      case 'bioho-choco':
        // Mangrove flats barely above the tide.
        return Math.max(MARSH_Y, MARSH_Y + 0.12 + this.marsh.GetNoise(x * 1.3, z * 1.3) * 0.3);
      case 'uswahilini-kaskazi':
        // A low coral shelf with sand drifts.
        return 0.6 + sav * 0.35 + Math.max(0, this.dunes.GetNoise(x * 1.5, z * 0.6)) * 0.8;
      case 'ayiti-kromanti': {
        // Volcanic hills rising steeply behind the beach.
        const rise = THREE.MathUtils.smoothstep(-shore, 30, 160);
        const ridge = (this.ridges.GetNoise(x * 1.4, z * 1.4) + 1) * 0.5;
        return MARSH_Y + 0.3 + rise * (1.5 + 9 * ridge ** 1.5);
      }
      case 'malambo-chincha':
        // Coastal desert: pale flats and low drifts, cut by green irrigated valleys.
        return 0.5 + sav * 0.3 + Math.max(0, this.dunes.GetNoise(x * 0.8, z * 0.8)) * 1.2 * (1 - THREE.MathUtils.smoothstep(this.marsh.GetNoise(x * 0.4, z * 0.4), 0.05, 0.3));
      case 'crossing-guilds': {
        // Grey cliffs a few metres above the shingle, then rough downland.
        const rise = THREE.MathUtils.smoothstep(-shore, 8, 40);
        return MARSH_Y + 0.3 + rise * (2.6 + this.hills.GetNoise(x * 1.2, z * 1.2) * 1.1);
      }
      case 'janjira-habsha': {
        // Black basalt headlands rising from the sea.
        const rise = THREE.MathUtils.smoothstep(-shore, 20, 120);
        const ridge = (this.ridges.GetNoise(x * 1.2, z * 1.2) + 1) * 0.5;
        return MARSH_Y + 0.3 + rise * (1 + 4.5 * ridge ** 1.4);
      }
      case 'yanga-chica': {
        // Sierra foothills: green ridges and ravines.
        const ridge = (this.ridges.GetNoise(x * 0.9, z * 0.9) + 1) * 0.5;
        return 1 + ridge ** 1.4 * 4.5 + this.hills.GetNoise(x, z) * 1.2;
      }
      case 'ife-edo':
        return 0.6 + sav * 1.3 + this.hills.GetNoise(x, z) * 1.2;
      case 'asanteman-adinkra':
        return 1.6 + this.hills.GetNoise(x, z) * 3.4 + sav * 0.8;
      case 'angola-janga': {
        const ridge = (this.ridges.GetNoise(x, z) + 1) * 0.5;
        return 0.8 + ridge ** 1.3 * 6 + sav * 0.5;
      }
      case 'aksum-lalibela': {
        // Ambas: flat-topped mesas with sheer escarpments, in two steps.
        const n = this.hills.GetNoise(x * 0.7, z * 0.7);
        return 1.2 + THREE.MathUtils.smoothstep(n, -0.12, -0.02) * 5 + THREE.MathUtils.smoothstep(n, 0.28, 0.36) * 5 + sav * 0.4;
      }
      case 'kush-dzimbabwe': {
        // A granite plateau studded with kopjes, piles of bare rock.
        const k = THREE.MathUtils.smoothstep(this.kopjes.GetNoise(x, z), 0.42, 0.75);
        return 1.4 + sav * 0.9 + k * 4.5;
      }
      case 'kel-tagelmust': {
        // Great dunes, with flat white salt pans between them.
        const pan = THREE.MathUtils.smoothstep(this.salt.GetNoise(x, z), 0.22, 0.38);
        const ridge = (this.dunes.GetNoise(x * 0.6, z * 1.2) + 1) * 0.5;
        return 0.6 + sav * 0.5 + (1 - pan) * (1.2 + 10 * ridge ** 1.6);
      }
      default: {
        // Wagadu-Manden: rolling laterite with dune fields where the seed puts them.
        const field = THREE.MathUtils.smoothstep(this.duneField.GetNoise(x, z), 0.15, 0.45);
        const ridge = (this.dunes.GetNoise(x * 0.7, z * 1.3) + 1) * 0.5;
        return sav * 1.6 + field * (1 + 7 * ridge ** 1.6);
      }
    }
  }

  /** Biome splat weights for the ground shader (sand, mud, bank). */
  biomeAt(x: number, z: number): { sand: number; mud: number; bank: number } {
    const { shore, peoples } = this.region(x, z);
    let sand = 0;
    let mud = 0;
    let bank = 0;
    for (const [p, w] of peoples) {
      const b = this.biomeSplat(p, x, z);
      sand += b.sand * w;
      mud += b.mud * w;
      bank += b.bank * w;
    }
    const beach = 1 - THREE.MathUtils.smoothstep(shore, -22, -12);
    return {
      sand: Math.max(sand, 0),
      mud: mud * (1 - beach),
      bank: Math.max(beach * (shore < 25 ? 1 : 0), bank, 0),
    };
  }

  private biomeSplat(p: CultureId, x: number, z: number): { sand: number; mud: number; bank: number } {
    const S = THREE.MathUtils.smoothstep;
    switch (p) {
      case 'freemans-coast':
        return { sand: 0, mud: S(-this.marsh.GetNoise(x, z), -0.1, 0.25), bank: 0 };
      case 'bioho-choco':
        return { sand: 0, mud: S(-this.marsh.GetNoise(x * 1.3, z * 1.3), -0.35, 0.05), bank: 0 };
      case 'uswahilini-kaskazi':
        return { sand: S(this.savanna.GetNoise(x * 0.5, z * 0.5), -0.3, 0.2), mud: 0, bank: 0 };
      case 'malambo-chincha':
        return { sand: 1 - S(this.marsh.GetNoise(x * 0.4, z * 0.4), 0.05, 0.3), mud: 0, bank: 0 };
      case 'crossing-guilds':
        return { sand: 0, mud: 0, bank: S(this.hills.GetNoise(x * 1.5, z * 1.5), 0.2, 0.4) * 0.6 };
      case 'janjira-habsha':
        return { sand: 0, mud: S(this.ridges.GetNoise(x * 1.2, z * 1.2), 0.2, 0.5) * 0.8, bank: 0 };
      case 'yanga-chica':
        return { sand: 0, mud: S(-this.savanna.GetNoise(x, z), 0.2, 0.5) * 0.5, bank: 0 };
      case 'ife-edo':
      case 'angola-janga':
        return { sand: 0, mud: S(-this.savanna.GetNoise(x, z), 0.25, 0.55) * 0.7, bank: 0 };
      case 'aksum-lalibela':
        return { sand: 0, mud: 0, bank: S(this.hills.GetNoise(x * 0.7, z * 0.7), 0.3, 0.38) };
      case 'kush-dzimbabwe':
        return { sand: 0, mud: 0, bank: S(this.kopjes.GetNoise(x, z), 0.45, 0.6) };
      case 'kel-tagelmust': {
        const pan = S(this.salt.GetNoise(x, z), 0.22, 0.38);
        return { sand: 1 - pan, mud: 0, bank: pan };
      }
      case 'wagadu-manden':
        return { sand: S(this.duneField.GetNoise(x, z), 0.2, 0.4), mud: 0, bank: 0 };
      default:
        return { sand: 0, mud: 0, bank: 0 };
    }
  }

  /**
   * The settlement whose grid cell is (i, j), or null. Each cell rolls once
   * from the seed: a jittered spot, kept only on dry, gentle ground away
   * from the outpost and the river, and given the culture of the land it
   * stands on.
   */
  siteInCell(i: number, j: number, riverDist: (x: number, z: number) => number): SiteSpec | null {
    const key = `${i},${j}`;
    if (this.siteCache.has(key)) return this.siteCache.get(key)!;
    const cellSeed = (this.seed * 73856093) ^ (i * 19349663) ^ (j * 83492791);
    const rand = rng(cellSeed >>> 0);
    let site: SiteSpec | null = null;
    // The shore is a narrow band shared by many peoples, so a coastal cell
    // looks a few more times for flat ground before it gives up.
    let coastal = false;
    for (let attempt = 0; attempt < 5 && !site && (attempt === 0 ? rand() < 0.72 : coastal); attempt++) {
      const x = (i + 0.2 + rand() * 0.6) * SITE_CELL;
      const z = (j + 0.2 + rand() * 0.6) * SITE_CELL;
      const r = this.region(x, z);
      if (attempt === 0) coastal = COASTAL.includes(r.peoples[0][0]) && r.shore < -45;
      const clear =
        Math.hypot(x, z + 10) > HOME_R &&
        Math.hypot(x - this.port.x, z - this.port.z) > 110 &&
        Math.hypot(x - SPIRE.x, z - SPIRE.y) > 90 &&
        riverDist(x, z) > 30 &&
        r.shore < -45 &&
        this.flatEnough(x, z);
      if (clear) {
        const culture: CultureId = r.peoples[0][0];
        const s = (cellSeed >>> 0) % 1000003;
        site = {
          id: key,
          x,
          z,
          culture,
          kind: 'village',
          name: CULTURES[culture].placeName(rng(s + 3)),
          seed: s,
          rot: COASTAL.includes(culture) ? Math.atan2(this.seaward.x, this.seaward.y) : rand() * Math.PI * 2,
        };
      }
    }
    this.siteCache.set(key, site);
    return site;
  }

  /** Every settlement within r of (x, z), the port included. */
  sitesNear(x: number, z: number, r: number, riverDist: (x: number, z: number) => number): SiteSpec[] {
    const out: SiteSpec[] = [];
    const i0 = Math.floor((x - r) / SITE_CELL);
    const i1 = Math.floor((x + r) / SITE_CELL);
    const j0 = Math.floor((z - r) / SITE_CELL);
    const j1 = Math.floor((z + r) / SITE_CELL);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const s = this.siteInCell(i, j, riverDist);
        if (s && Math.hypot(s.x - x, s.z - z) <= r) out.push(s);
      }
    }
    if (Math.hypot(this.port.x - x, this.port.z - z) <= r) out.push(this.port);
    return out;
  }

  /** Avoids dune crests: villages want level ground. */
  private flatEnough(x: number, z: number): boolean {
    const hs = [-12, 12].flatMap((dx) => [-12, 12].map((dz) => this.heightAt(x + dx, z + dz)));
    return Math.max(...hs) - Math.min(...hs) < 2.5;
  }
}

/** World seed: ?seed=N in the URL, otherwise a fresh roll every new game. */
export function worldSeed(): number {
  const q = new URLSearchParams(location.search).get('seed');
  if (q && /^\d+$/.test(q)) return Number(q) % 2147483647;
  return 1 + Math.floor(Math.random() * 999999);
}
