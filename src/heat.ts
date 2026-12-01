import * as THREE from 'three';
import { rng } from './procgen/buildingGrammar';
import { CULTURES, type CultureId } from './procgen/cultures';
import type { Continent } from './procgen/continent';
import type { Terrain } from './procgen/terrain';
import type { Deed } from './honour';
import type { Enemy, EnemyManager } from './enemies';
import type { SkirmishDirector, SquadKind } from './director';

/**
 * Regional Heat: how hard the Iron Silence presses on each people's land,
 * from 0 to 100 (NPC bible, integration rules 1 and 4).
 *
 * Each land starts at its own Heat, rolled from the world seed: some are
 * already under occupation. The wanderer's deeds move it where they happen:
 *
 *   raises it   taking a key, striking the Silence, winning a duel, and
 *               above all Brutality (word of a killer)
 *   lowers it   breaking a pylon (its dampener stops), side deeds, sharing
 *               a roadside fire, defending a village, and Hudas's fall
 *               (everywhere)
 *
 * and it drifts back toward the land's own level over time.
 *
 * Heat sets the land's band, and the band swings the Underworld crews there
 * (Zogos, Sea People, Rebels) toward or against the wanderer:
 *
 *   calm       (< 30)  crews are allies: they never raise a hand to him and
 *                      still fall on any Silence patrol they meet
 *   watched    (< 65)  crews are wary: they only fight if he comes too close
 *   crackdown  (65+)   there is a price on his head: crews attack on sight,
 *                      and more Silence patrols walk the roads
 *
 * Out in the open world, away from the outpost, Heat also sends squads onto
 * the roads around him: more often, and more of them Silence, the hotter the
 * land.
 */

export type Band = 'calm' | 'watched' | 'crackdown';

const BAND_CALM = 30;
const BAND_CRACKDOWN = 65;
/** Heat drifts one point back toward the land's own level every this many seconds. */
const DRIFT_S = 40;
/** Seconds between checks for a squad on the open road. */
const WILD_EVERY = 18;
/** No open-road squads within this of the outpost (the director's ground). */
const OUTPOST_R = 160;

/** Heat each kind of deed adds where it happens (negative cools the land). */
export const HEAT = {
  brutality: 10,
  silence: 2,
  duel: 4,
  pylon: -20,
  key: 12,
  sideDeed: -15,
  roadside: -5,
  defended: -2,
  hudas: -30,
};

export function band(h: number): Band {
  return h < BAND_CALM ? 'calm' : h < BAND_CRACKDOWN ? 'watched' : 'crackdown';
}

export class RegionalHeat {
  readonly heat = new Map<CultureId, number>();
  readonly base = new Map<CultureId, number>();
  /** Called when a land changes band. */
  onBand: (people: CultureId, now: Band, was: Band) => void = () => {};
  /** Called when a squad is put on the open road. */
  onWild: (kind: SquadKind, band: Band) => void = () => {};
  private drift = 0;
  private wildTick = WILD_EVERY;
  private readonly rand: () => number;
  /** Open-road squads, so they can be counted. */
  private readonly wild: { members: Enemy[] }[] = [];
  private dispositionTick = 0;
  /** Squads whose fighters he has struck. */
  private readonly wronged = new Set<number>();

  constructor(
    seed: number,
    private readonly continent: Continent,
    private readonly terrain: Terrain,
  ) {
    const r = rng(seed * 31 + 77);
    for (const id of Object.keys(CULTURES) as CultureId[]) {
      // Kumbi-Sankore's own land is watched closely; the rest by the seed.
      const b = id === 'wagadu-manden' ? 35 : Math.round(12 + r() * 48);
      this.base.set(id, b);
      this.heat.set(id, b);
    }
    this.rand = rng(seed * 17 + 5);
  }

  at(x: number, z: number) {
    return this.heat.get(this.continent.culture(x, z)) ?? 0;
  }

  bandAt(x: number, z: number): Band {
    return band(this.at(x, z));
  }

  add(people: CultureId, amount: number) {
    const was = this.heat.get(people) ?? 0;
    const now = THREE.MathUtils.clamp(was + amount, 0, 100);
    this.heat.set(people, now);
    if (band(now) !== band(was)) this.onBand(people, band(now), band(was));
  }

  /** How a deed moves the Heat of the land it happened on. */
  fromDeed(d: Deed) {
    const t = d.text;
    let h = 0;
    if (d.brutality) h = HEAT.brutality;
    else if (t.startsWith('STRUCK THE SILENCE') || t.startsWith('STOOD WITH')) h = HEAT.silence;
    else if (t.startsWith('AN HONEST DUEL')) h = HEAT.duel;
    else if (t.startsWith('THE LAND REMEMBERS') || t.startsWith('A PYLON FALLS')) h = HEAT.pylon;
    else if (t.startsWith('A KEY OF THE GREAT BALAFON')) h = HEAT.key;
    else if (t.startsWith('DEED:')) h = HEAT.sideDeed;
    else if (t.startsWith('ROADSIDE FIRE')) h = HEAT.roadside;
    else if (t.startsWith('DEFENDED')) h = HEAT.defended;
    else if (t.startsWith('HUDAS FALLS')) {
      for (const id of this.heat.keys()) this.add(id, HEAT.hudas);
      return;
    }
    if (h) this.add(d.people, h);
  }

  /**
   * Drift toward each land's own level; set the Underworld crews' stance by
   * the Heat where they stand; now and then put a squad on the open road.
   */
  update(dt: number, hero: THREE.Vector3, enemies: EnemyManager, director: SkirmishDirector, wildOn: boolean) {
    this.drift += dt;
    if (this.drift >= DRIFT_S) {
      this.drift = 0;
      for (const [id, h] of this.heat) {
        const b = this.base.get(id)!;
        if (h !== b) this.add(id, Math.sign(b - h));
      }
    }
    this.dispositionTick -= dt;
    if (this.dispositionTick <= 0) {
      this.dispositionTick = 0.5;
      // A crew whose fighter he struck remembers it, whatever the Heat.
      for (const e of enemies.list) if (e.faction === 'underworld' && (e.heroContact || e.grudge === 'player')) this.wronged.add(e.squad);
      for (const e of enemies.list) this.dispose(e);
    }
    if (!wildOn) return;
    this.wildTick -= dt;
    if (this.wildTick > 0) return;
    this.wildTick = WILD_EVERY;
    for (let i = this.wild.length - 1; i >= 0; i--) if (!this.wild[i].members.some((m) => m.alive && enemies.list.includes(m))) this.wild.splice(i, 1);
    if (Math.hypot(hero.x, hero.z + 10) < OUTPOST_R || this.wild.length >= 2) return;
    const h = this.at(hero.x, hero.z);
    if (this.rand() > 0.25 + h / 160) return;
    this.spawnWild(hero, director);
  }

  /** An Underworld fighter's stance toward the wanderer, by the Heat where it stands. */
  dispose(e: Enemy) {
    if (!e.alive || e.faction !== 'underworld' || e.squad === 0 || e.truce) return;
    if (e.grudge === 'player' || e.heroContact || this.wronged.has(e.squad)) {
      e.standing = 'hostile';
      return;
    }
    const b = this.bandAt(e.position.x, e.position.z);
    e.standing = b === 'calm' ? 'ally' : b === 'watched' ? 'wary' : 'hostile';
  }

  /**
   * A squad on the open road near the wanderer: a line some way off that
   * crosses near him. Hotter land sends more Silence. Returns the kind, or
   * null if no open line was found.
   */
  spawnWild(hero: THREE.Vector3, director: SkirmishDirector, kind?: SquadKind): SquadKind | null {
    const h = this.at(hero.x, hero.z);
    const k: SquadKind = kind ?? (this.rand() < 0.15 + h / 140 ? 'patrol' : this.rand() < 0.5 ? 'bandits' : 'scavengers');
    for (let tries = 0; tries < 8; tries++) {
      const a = this.rand() * Math.PI * 2;
      const d = 48 + this.rand() * 14;
      const start = new THREE.Vector3(hero.x + Math.sin(a) * d, 0, hero.z + Math.cos(a) * d);
      // Walk toward a point beside the hero, so the squad passes him by or meets him.
      const side = a + Math.PI + (this.rand() - 0.5) * 0.8;
      const end = new THREE.Vector3(hero.x + Math.sin(side) * 18, 0, hero.z + Math.cos(side) * 18);
      const route: THREE.Vector3[] = [];
      for (let t = 0; t <= 1.0001; t += 0.1) route.push(start.clone().lerp(end, t));
      if (!route.every((p) => !this.continent.isSea(p.x, p.z) && this.terrain.riverDist(p.x, p.z) > 4)) continue;
      const s = director.spawn(k, route, hero);
      if (!s) continue;
      for (const m of s.members) this.dispose(m);
      this.wild.push(s);
      this.onWild(k, band(h));
      return k;
    }
    return null;
  }

  /** Lines for the ledger: every land's Heat, hottest first. */
  ledger(): string[] {
    const rows = [...this.heat].sort((a, b) => b[1] - a[1]);
    return [
      'HEAT OF THE LANDS',
      ...rows.map(([id, h]) => `  ${CULTURES[id].name.padEnd(22)} ${String(Math.round(h)).padStart(3)}  ${band(h).toUpperCase()}`),
    ];
  }

  snapshot(): [CultureId, number][] {
    return [...this.heat];
  }

  restore(rows: [CultureId, number][]) {
    for (const [id, h] of rows) if (this.heat.has(id)) this.heat.set(id, h);
  }
}
