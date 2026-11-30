import * as THREE from 'three';
import FastNoiseLite from 'fastnoise-lite';
import { rng } from './buildingGrammar';
import { CULTURES, type CultureId } from './cultures';

/**
 * Alkebulan, rolled from one world seed.
 *
 * This first milestone lays out two peoples of the Confederation:
 *   - Wagadu-Manden, the Sahel savanna around the starting outpost, crossed
 *     by the great river and broken by dune fields;
 *   - Freeman's Coast, the tidal marsh and barrier shore of the Remembered,
 *     where the land meets the sea.
 *
 * The seed decides which way the coast lies, how far it is, how its shoreline
 * wanders, where the two peoples' border runs and where every settlement
 * stands. Everything here is a plain function of (x, z), so any chunk can be
 * rebuilt on demand and always comes out the same for the same seed.
 */

/** Sea floor the shore slopes down to. */
const SEA_FLOOR = -2.2;
/** Lowest dry ground on the Coast (keeps marsh hollows above the waterline). */
const MARSH_Y = 0.3;
/** Settlements are scattered on a jittered grid of this pitch. */
const SITE_CELL = 150;
/** No streamed settlement this close to the hand-built outpost. */
const HOME_R = 140;

export interface RegionWeights {
  /** 0..1: how much Freeman's Coast this ground is (the rest is Wagadu-Manden). */
  coast: number;
  /** Signed metres from the shoreline: negative inland, positive out at sea. */
  shore: number;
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
  /** Width of Freeman's Coast inland from the shore. */
  readonly coastDepth: number;
  private readonly warp = new FastNoiseLite();
  private readonly border = new FastNoiseLite();
  private readonly savanna = new FastNoiseLite();
  private readonly duneField = new FastNoiseLite();
  private readonly dunes = new FastNoiseLite();
  private readonly marsh = new FastNoiseLite();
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

  /** Where this ground sits relative to the shore and the two peoples. */
  region(x: number, z: number): RegionWeights {
    // Shoreline: a line across the seaward direction, bent by warped noise
    // into bays and headlands.
    const along = -x * this.seaward.y + z * this.seaward.x;
    const out = x * this.seaward.x + z * this.seaward.y;
    const bend = this.warp.GetNoise(along, 0) * 70 + this.warp.GetNoise(x, z) * 18;
    const shore = out - this.shoreDist - bend;
    // The peoples' border runs roughly parallel to the shore, wavering.
    const edge = -this.coastDepth + this.border.GetNoise(x, z) * 45;
    const coast = THREE.MathUtils.smoothstep(shore, edge - 25, edge + 25);
    return { coast, shore };
  }

  culture(x: number, z: number): CultureId {
    return this.region(x, z).coast > 0.5 ? 'freemans-coast' : 'wagadu-manden';
  }

  /** True out at sea, deeper than wading. */
  isSea(x: number, z: number): boolean {
    return this.region(x, z).shore > 0 && this.heightAt(x, z) < -0.7;
  }

  /** Ground height away from the hand-built home terrain (no river; the terrain carves it). */
  heightAt(x: number, z: number): number {
    const { coast, shore } = this.region(x, z);
    // Wagadu-Manden: rolling laterite with dune fields where the seed puts them.
    const field = THREE.MathUtils.smoothstep(this.duneField.GetNoise(x, z), 0.15, 0.45);
    const ridge = (this.dunes.GetNoise(x * 0.7, z * 1.3) + 1) * 0.5;
    const manden = this.savanna.GetNoise(x, z) * 1.6 + field * (1 + 7 * ridge ** 1.6);
    // Freeman's Coast: low, nearly flat marsh hammocks.
    const m = this.marsh.GetNoise(x, z);
    const marsh = MARSH_Y + 0.25 + m * 0.45;
    let h = THREE.MathUtils.lerp(manden, Math.max(MARSH_Y, marsh), coast);
    // The shore: a beach slopes from the marsh into the sea.
    const beach = THREE.MathUtils.smoothstep(shore, -14, 18);
    h = THREE.MathUtils.lerp(Math.max(h, coast > 0.5 ? MARSH_Y : h), SEA_FLOOR, beach);
    return h;
  }

  /** Biome splat weights for the ground shader (sand, mud, bank). */
  biomeAt(x: number, z: number): { sand: number; mud: number; bank: number } {
    const { coast, shore } = this.region(x, z);
    const field = THREE.MathUtils.smoothstep(this.duneField.GetNoise(x, z), 0.2, 0.4);
    const beach = 1 - THREE.MathUtils.smoothstep(shore, -22, -12);
    const marshMud = coast * THREE.MathUtils.smoothstep(-this.marsh.GetNoise(x, z), -0.1, 0.25);
    return {
      sand: Math.max(field * (1 - coast), 0),
      mud: marshMud * (1 - beach),
      bank: Math.max(beach * (shore < 25 ? 1 : 0), 0),
    };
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
    if (rand() < 0.72) {
      const x = (i + 0.2 + rand() * 0.6) * SITE_CELL;
      const z = (j + 0.2 + rand() * 0.6) * SITE_CELL;
      const r = this.region(x, z);
      const clear =
        Math.hypot(x, z + 10) > HOME_R &&
        Math.hypot(x - this.port.x, z - this.port.z) > 110 &&
        riverDist(x, z) > 30 &&
        r.shore < -45 &&
        this.flatEnough(x, z);
      if (clear) {
        const culture: CultureId = r.coast > 0.5 ? 'freemans-coast' : 'wagadu-manden';
        const s = (cellSeed >>> 0) % 1000003;
        site = {
          id: key,
          x,
          z,
          culture,
          kind: 'village',
          name: CULTURES[culture].placeName(rng(s + 3)),
          seed: s,
          rot: culture === 'freemans-coast' ? Math.atan2(this.seaward.x, this.seaward.y) : rand() * Math.PI * 2,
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
