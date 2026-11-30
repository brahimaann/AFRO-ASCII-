import * as THREE from 'three';
import { Enemy, type EnemyManager, type Faction, type Kind } from './enemies';
import type { Terrain } from './procgen/terrain';

/**
 * The Encounter Director: keeps the land beyond the outpost alive with roaming
 * squads, and steers rival patrols into each other so the hero walks into
 * three-way fights on the roads, in the villages and at the river fords.
 *
 * Threat comes from a budget that fills over time. Each squad costs budget;
 * the fill rate, the squad cap and the squad sizes rise with heat, which comes
 * from the hero's kills (brutality), the land's restoration and time. After
 * the pylon falls the Iron Silence sends retaliation patrols and scavengers
 * come for the freed tech.
 */

export type SquadKind = 'bandits' | 'raiders' | 'scavengers' | 'patrol';

interface Template {
  label: string;
  faction: Faction;
  cost: number;
  /** Members by heat tier (0..3). */
  members: (tier: number) => Kind[];
  where: 'road' | 'ford';
  /** Spawn weight before and after restoration. */
  weight: [number, number];
}

const SQUADS: Record<SquadKind, Template> = {
  bandits: {
    label: 'ZOGOS',
    faction: 'underworld',
    cost: 10,
    members: (t) => ['tough', 'scout', ...(t >= 1 ? ['scout' as Kind] : []), ...(t >= 3 ? ['tough' as Kind] : [])],
    where: 'road',
    weight: [3, 2],
  },
  raiders: {
    label: 'SEA PEOPLE',
    faction: 'underworld',
    cost: 12,
    members: (t) => ['raider', 'raider', ...(t >= 2 ? ['scout' as Kind] : []), ...(t >= 3 ? ['raider' as Kind] : [])],
    where: 'ford',
    weight: [2, 2],
  },
  scavengers: {
    label: 'REBELS',
    faction: 'underworld',
    cost: 10,
    members: (t) => ['scavenger', 'scout', ...(t >= 1 ? ['scavenger' as Kind] : []), ...(t >= 3 ? ['tough' as Kind] : [])],
    where: 'road',
    weight: [1, 3],
  },
  patrol: {
    label: 'IRON SILENCE PATROL',
    faction: 'silence',
    cost: 16,
    members: (t) => ['enforcer', 'enforcer', ...(t >= 2 ? ['enforcer' as Kind] : [])],
    where: 'road',
    weight: [3, 4],
  },
};

export interface Squad {
  id: number;
  kind: SquadKind;
  faction: Faction;
  members: Enemy[];
  route: THREE.Vector3[];
  /** Another squad this one was sent to collide with. */
  rival: Squad | null;
  /** A member has fought a rival. */
  clashed: boolean;
  /** Seconds since every member died, or since all were far from the hero. */
  deadFor: number;
  farFor: number;
  /** Seconds alive, and seconds since a member last fought. */
  age: number;
  calm: number;
}

export interface DirectorOptions {
  seed: number;
  terrain: Terrain;
  /** Footpaths between sites (world x, z). */
  paths: THREE.Vector2[][];
  sites: { x: number; z: number; kind: string }[];
  /** Centre and radius of the outpost: squads never spawn or route inside. */
  outpost: THREE.Vector2;
  outpostR: number;
}

/** Spawns closer than this to the hero would pop in on screen. */
const MIN_SPAWN = 34;
const DESPAWN_FAR = 110;
const STEP = 6;

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Even points along a polyline, `step` apart. */
function resample(line: THREE.Vector2[], step: number): THREE.Vector3[] {
  const out: THREE.Vector3[] = [new THREE.Vector3(line[0].x, 0, line[0].y)];
  let carry = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const len = a.distanceTo(b);
    let d = step - carry;
    while (d <= len) {
      const t = d / len;
      out.push(new THREE.Vector3(a.x + (b.x - a.x) * t, 0, a.y + (b.y - a.y) * t));
      d += step;
    }
    carry = len - (d - step);
  }
  const last = line[line.length - 1];
  if (out[out.length - 1].distanceTo(new THREE.Vector3(last.x, 0, last.y)) > step * 0.4) out.push(new THREE.Vector3(last.x, 0, last.y));
  return out;
}

export class SkirmishDirector {
  enabled = true;
  budget = 4;
  /** Hero kills of director units. */
  kills = 0;
  /** Units killed by rivals. */
  rivalKills = 0;
  time = 0;
  restored = false;
  readonly squads: Squad[] = [];
  /** Called once when a squad first fights its rivals. */
  onClash: (a: Squad, at: THREE.Vector3) => void = () => {};
  private rand: () => number;
  private nextId = 1;
  private variant = 1;
  private tick = 0;
  /** A rival squad the director is saving up to send. */
  private pending: { target: Squad; kind: SquadKind } | null = null;
  private readonly roads: THREE.Vector3[][];
  private readonly fords: { at: THREE.Vector3; bank: THREE.Vector3[]; site: THREE.Vector3 }[];

  constructor(
    private readonly enemies: EnemyManager,
    private readonly o: DirectorOptions,
  ) {
    this.rand = mulberry(o.seed);
    // Each footpath, cut wherever it skirts the outpost or the map edge.
    this.roads = [];
    for (const l of o.paths) {
      let run: THREE.Vector3[] = [];
      for (const p of [...resample(l, STEP), null]) {
        if (p && this.open(p)) run.push(p);
        else {
          if (run.length >= 4) this.roads.push(run);
          run = [];
        }
      }
    }
    // A ford for every site near the river: the bank on the site's side,
    // walked up and down by raiders.
    this.fords = [];
    for (const s of o.sites) {
      const rx = o.terrain.riverX(s.z);
      if (Math.abs(s.x - rx) > 45) continue;
      const side = Math.sign(s.x - rx) || 1;
      const bankAt = (z: number) => new THREE.Vector3(o.terrain.riverX(z) + side * 5.5, 0, z);
      const bank = [-12, -6, 0, 6, 12].map((dz) => bankAt(s.z + dz));
      if (!bank.every((p) => this.open(p))) continue;
      this.fords.push({ at: bankAt(s.z), bank, site: new THREE.Vector3(s.x, 0, s.z) });
    }
  }

  /** Inside the map and outside the outpost. */
  private open(p: THREE.Vector3) {
    return Math.abs(p.x) < 95 && Math.abs(p.z) < 95 && Math.hypot(p.x - this.o.outpost.x, p.z - this.o.outpost.y) > this.o.outpostR;
  }

  /** Extra heat from outside the director: the hero's Brutality. */
  extraHeat = () => 0;

  get heat() {
    return this.kills + (this.restored ? 6 : 0) + this.time / 90 + this.extraHeat();
  }

  get tier() {
    return Math.min(3, Math.floor(this.heat / 5));
  }

  get alive() {
    return this.squads.reduce((n, s) => n + s.members.filter((m) => m.alive).length, 0);
  }

  update(dt: number, hero: THREE.Vector3, restored: boolean) {
    if (!this.enabled) return;
    this.time += dt;
    this.restored = restored;
    const tier = this.tier;
    this.budget += dt * (0.55 + 0.2 * tier);

    for (const s of [...this.squads]) {
      let living = 0;
      let near = false;
      let watched = false;
      let fighting = false;
      s.age += dt;
      for (const m of s.members) {
        if (!m.alive) {
          if (m.killedBy && !m.counted) {
            m.counted = true;
            if (m.killedBy === 'player') this.kills++;
            else this.rivalKills++;
          }
          continue;
        }
        living++;
        const d = m.position.distanceTo(hero);
        if (d < DESPAWN_FAR || m.engaged) near = true;
        if (d < 45) watched = true;
        if (m.engaged || m.state === 'staggered') fighting = true;
        if (!s.clashed && m.foe && m.engaged) {
          s.clashed = true;
          this.onClash(s, m.position.clone());
        }
      }
      s.deadFor = living ? 0 : s.deadFor + dt;
      s.farFor = near || !living ? 0 : s.farFor + dt;
      s.calm = fighting ? 0 : s.calm + dt;
      // Out of the hero's sight, squads move on: survivors of a skirmish after
      // half a minute's quiet, anyone after three minutes. The land keeps churning.
      const movedOn = !watched && s.calm > 30 && (s.clashed || s.age > 180);
      if (s.deadFor > 6 || movedOn) this.drop(s);
      else if (s.farFor > 25) {
        this.budget += SQUADS[s.kind].cost * 0.5;
        this.drop(s);
      }
    }

    // Spawn checks every two seconds.
    this.tick -= dt;
    if (this.tick > 0) return;
    this.tick = 2;
    const live = this.squads.filter((s) => s.members.some((m) => m.alive));
    const cap = Math.min(5, 2 + tier);
    if (this.alive >= 10 + 2 * tier) return;

    // Three-way collision: an unmet squad gets a rival sent down its road.
    // The director saves its budget for that rival (and may go one squad over
    // the cap for it) rather than spending on a stray.
    if (this.pending && (!this.squads.includes(this.pending.target) || this.pending.target.clashed)) this.pending = null;
    if (!this.pending) {
      const target = live.find((s) => !s.rival && !s.clashed);
      if (target && this.rand() < 0.75) {
        const kind = target.faction === 'silence' ? this.pickKind('underworld', 'road') : 'patrol';
        this.pending = { target, kind };
      }
    }
    if (this.pending && live.length <= cap) {
      const { target, kind } = this.pending;
      if (this.budget < SQUADS[kind].cost) return;
      const route = this.rivalRoute(target, hero);
      if (route) {
        const s = this.spawn(kind, route, hero);
        if (s) {
          s.rival = target;
          target.rival = s;
          this.budget -= SQUADS[kind].cost;
          this.pending = null;
        }
        return;
      }
      // No route out of the hero's sight yet: try again on a later tick.
    }
    if (live.length >= cap) return;
    const kind = this.pickKind();
    if (this.budget < SQUADS[kind].cost) return;
    const route = SQUADS[kind].where === 'ford' ? this.fordRoute(hero) : this.roadRoute(hero);
    if (!route) return;
    if (this.spawn(kind, route, hero)) this.budget -= SQUADS[kind].cost;
  }

  private pickKind(faction?: Faction, where?: 'road' | 'ford'): SquadKind {
    const w = this.restored ? 1 : 0;
    const kinds = (Object.keys(SQUADS) as SquadKind[]).filter(
      (k) => (!faction || SQUADS[k].faction === faction) && (!where || SQUADS[k].where === where) && (k !== 'raiders' || this.fords.length),
    );
    const total = kinds.reduce((n, k) => n + SQUADS[k].weight[w], 0);
    let r = this.rand() * total;
    for (const k of kinds) {
      r -= SQUADS[k].weight[w];
      if (r <= 0) return k;
    }
    return kinds[kinds.length - 1];
  }

  /** A footpath walked from its end farther from the hero (out of sight), there and back. */
  private roadRoute(hero: THREE.Vector3): THREE.Vector3[] | null {
    for (let tries = 0; tries < 8 && this.roads.length; tries++) {
      let r = this.roads[Math.floor(this.rand() * this.roads.length)];
      if (r[0].distanceTo(hero) < r[r.length - 1].distanceTo(hero)) r = [...r].reverse();
      if (r[0].distanceTo(hero) >= MIN_SPAWN) return r;
    }
    return null;
  }

  private fordRoute(hero: THREE.Vector3): THREE.Vector3[] | null {
    const ok = this.fords.filter((f) => f.at.distanceTo(hero) >= MIN_SPAWN);
    if (!ok.length) return null;
    const f = ok[Math.floor(this.rand() * ok.length)];
    return this.rand() < 0.5 ? f.bank : [...f.bank].reverse();
  }

  /**
   * A route that runs head-on into `s`: the same road from its other end, or
   * from the nearest village down to the raiders' ford.
   */
  private rivalRoute(s: Squad, hero: THREE.Vector3): THREE.Vector3[] | null {
    if (s.kind === 'raiders') {
      const f = this.fords.find((f) => f.bank.includes(s.route[0]));
      if (!f) return null;
      const line = [new THREE.Vector2(f.site.x, f.site.z), new THREE.Vector2(f.at.x, f.at.z)];
      const r = resample(line, STEP).filter((p) => this.open(p));
      return r.length >= 2 && r[0].distanceTo(hero) >= MIN_SPAWN ? [...r, ...f.bank.slice(1, 4)] : null;
    }
    const r = [...s.route].reverse();
    return r[0].distanceTo(hero) >= MIN_SPAWN ? r : null;
  }

  /** Puts a squad at the start of `route`; members walk it there and back in a loose file. */
  spawn(kind: SquadKind, route: THREE.Vector3[], hero?: THREE.Vector3): Squad | null {
    const t = SQUADS[kind];
    if (hero && route[0].distanceTo(hero) < 8) return null;
    const loop = [...route, ...route.slice(1, -1).reverse()];
    const s: Squad = { id: this.nextId++, kind, faction: t.faction, members: [], route, rival: null, clashed: false, deadFor: 0, farFor: 0, age: 0, calm: 0 };
    const dir = route[1].clone().sub(route[0]).setY(0).normalize();
    const side = new THREE.Vector3(dir.z, 0, -dir.x);
    t.members(this.tier).forEach((k, i) => {
      const lateral = (i % 2 ? 1 : -1) * (0.8 + this.rand() * 0.8);
      const back = -i * 1.6;
      const off = side.clone().multiplyScalar(lateral).addScaledVector(dir, back);
      const patrol = loop.map((p) => p.clone().add(off));
      const home = patrol[0].clone();
      const e = new Enemy(k, home, patrol, Math.atan2(dir.x, dir.z), this.variant++);
      e.aggro = false;
      e.squad = s.id;
      this.enemies.add(e);
      s.members.push(e);
    });
    this.squads.push(s);
    return s;
  }

  /** Debug and screenshots: two rival squads meeting head-on at `at`. */
  stage(at: THREE.Vector3, a: SquadKind = 'bandits', b: SquadKind = 'patrol', spread = 9) {
    const line = (dx: number) => [0, 1, 2].map((i) => at.clone().add(new THREE.Vector3(dx * (1 - i * 0.5), 0, 0)));
    const sa = this.spawn(a, line(-spread));
    const sb = this.spawn(b, line(spread));
    if (sa && sb) {
      sa.rival = sb;
      sb.rival = sa;
    }
    return [sa, sb];
  }

  private drop(s: Squad) {
    for (const m of s.members) this.enemies.remove(m);
    this.squads.splice(this.squads.indexOf(s), 1);
    for (const o of this.squads) if (o.rival === s) o.rival = null;
  }

  /** Clears every squad (hero respawn). Heat is kept: the land remembers. */
  reset() {
    for (const s of [...this.squads]) this.drop(s);
    this.budget = 4;
    this.tick = 0;
    this.pending = null;
  }

  /** Who an Underworld fighter of this kind runs with, for HUD callouts. */
  static crew(kind: Kind) {
    return kind === 'tough' ? 'ZOGOS' : kind === 'raider' ? 'SEA PEOPLE' : kind === 'scavenger' ? 'REBELS' : 'UNDERWORLD';
  }

  /** Squad label for HUD callouts. */
  static label(kind: SquadKind) {
    return SQUADS[kind].label;
  }
}
