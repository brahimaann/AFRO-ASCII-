import * as THREE from 'three';
import { MAT } from './glyphs';
import { glyphMaterial } from './sceneMaterial';
import { Enemy, ARCH, type EnemyManager } from './enemies';
import type { Continent, SiteSpec } from './procgen/continent';
import type { Terrain } from './procgen/terrain';
import { CULTURES, type CultureId } from './procgen/cultures';
import { rng } from './procgen/buildingGrammar';
import type { Council } from './council';
import type { Colliders } from './world';
import type { LightManager, LightDef } from './lights';

/**
 * The main quest: the Great Balafon.
 *
 * The Iron Silence broke the great harmonic engine at the Solar Spire (the
 * one fixed landmark of Alkebulan) and scattered its seven tuned bronze keys.
 * The seed puts each key in a different people's land, beside one of their
 * villages, so every playthrough reaches them in a new order.
 *
 * Hudas's agents guard every key, and after each key is taken more come after
 * the wanderer. Each key also turns up a letter from Hudas, and the letters
 * close in on who he is. When all seven are returned to the Spire, the Marshal
 * of the Confederation's host comes to "receive them for the council". He is
 * Hudas. The wanderer meets him face to face only then.
 */

import { SPIRE } from './procgen/continent';
export { SPIRE };
const KEY_COUNT = 7;
/** Agents gather at a key when the wanderer comes this close. */
const GUARD_R = 75;
/** He takes a key standing this close, once its guards are down. */
const TAKE_R = 4;
/** Seconds after a key is taken before agents come after him. */
const AMBUSH_DELAY = 25;

export interface KeySpec {
  index: number;
  people: CultureId;
  site: SiteSpec;
  x: number;
  z: number;
  /** Known to the wanderer (on the map and in the ledger). */
  known: boolean;
  taken: boolean;
  guards: Enemy[];
  guarded: boolean;
}

/** What the letters on Hudas's agents say, key by key. */
const LETTERS = [
  'Orders on an agent: "Take the keys before the wanderer does. H."',
  'The orders carry the Confederation’s own seal: council ink, not the invaders’.',
  'A letter to Soumba Kanté: she answers to someone who sits on the council.',
  'The agents were paid from the war chest of the host at Kumbi-Sankore.',
  'An agent boasts that H. has never lost a battle, and never fought one the council could watch.',
  'The last letter is in a hand you have seen on the council’s proclamations: the Marshal’s.',
  'The seven keys sing together. Someone will come to the Solar Spire to take them from you.',
];

export type QuestPhase = 'keys' | 'return' | 'duel' | 'done';

export class Quest {
  readonly keys: KeySpec[] = [];
  readonly letters: string[] = [];
  phase: QuestPhase = 'keys';
  hudas: Enemy | null = null;
  /** Things worth a HUD callout. */
  onEvent: (text: string, seconds?: number) => void = () => {};
  /**
   * The wanderer reaches the Spire with every key. The finale stages the
   * Marshal's arrival and calls go() to start the duel; by default at once.
   */
  onArrive: (go: () => void) => void = (go) => go();
  private arriving = false;
  /** The duel is won: the ending plays. */
  onVictory: () => void = () => {};
  /** A key was returned to the Spire (Honour reads this). */
  onKey: (k: KeySpec) => void = () => {};
  private readonly group = new THREE.Group();
  private readonly keyBars: THREE.Mesh[] = [];
  private readonly balafonBars: THREE.Mesh[] = [];
  private readonly keyLights: LightDef[] = [];
  private ambushAt = -1;
  private nextVariant = 9000;
  private clock = 0;
  private readonly spireY: number;

  constructor(
    scene: THREE.Scene,
    private readonly continent: Continent,
    private readonly terrain: Terrain,
    private readonly enemies: EnemyManager,
    private readonly council: Council,
    colliders: Colliders,
    lights: LightManager,
  ) {
    scene.add(this.group);
    this.place();
    this.spireY = terrain.heightAt(SPIRE.x, SPIRE.y);
    this.buildSpire(colliders, lights);
    for (const k of this.keys) this.buildShrine(k, colliders, lights);
    // The griot knows where the first key lies: the nearest.
    const first = [...this.keys].sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0];
    first.known = true;
  }

  get found() {
    return this.keys.filter((k) => k.taken).length;
  }

  /** The known key still to take that is nearest to (x, z). */
  nextKey(x: number, z: number): KeySpec | null {
    const open = this.keys.filter((k) => k.known && !k.taken);
    open.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
    return open[0] ?? null;
  }

  /** Seven peoples (never Wagadu-Manden, whose land holds the Spire), each with a key by one of its villages. */
  private place() {
    const rand = rng(this.continent.seed * 5381 + 7);
    const rd = (x: number, z: number) => this.terrain.riverDist(x, z);
    const byPeople = new Map<CultureId, SiteSpec[]>();
    for (let i = -16; i <= 16; i++) {
      for (let j = -16; j <= 16; j++) {
        const s = this.continent.siteInCell(i, j, rd);
        if (!s || s.culture === 'wagadu-manden') continue;
        if (!byPeople.has(s.culture)) byPeople.set(s.culture, []);
        byPeople.get(s.culture)!.push(s);
      }
    }
    const peoples = [...byPeople.keys()].sort();
    for (let i = peoples.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [peoples[i], peoples[j]] = [peoples[j], peoples[i]];
    }
    for (const people of peoples.slice(0, KEY_COUNT)) {
      // One of this people's nearer villages, so the journey stays walkable.
      const sites = byPeople.get(people)!.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z)).slice(0, 3);
      const site = sites[Math.floor(rand() * sites.length)];
      // The shrine stands just outside the village, on open ground.
      let x = site.x;
      let z = site.z;
      for (let k = 0; k < 16; k++) {
        const a = Math.atan2(site.z, site.x) + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.4;
        const tx = site.x + Math.cos(a) * 44;
        const tz = site.z + Math.sin(a) * 44;
        if (this.continent.isSea(tx, tz) || rd(tx, tz) < 12) continue;
        x = tx;
        z = tz;
        break;
      }
      this.keys.push({ index: this.keys.length, people, site, x, z, known: false, taken: false, guards: [], guarded: false });
    }
  }

  private buildSpire(colliders: Colliders, lights: LightManager) {
    const stone = glyphMaterial(MAT.stone);
    const banco = glyphMaterial(MAT.banco);
    const wood = glyphMaterial(MAT.wood);
    const at = new THREE.Vector3(SPIRE.x, this.spireY, SPIRE.y);
    // Three tapering drums, a gilded crown and a sun disc at the top.
    let y = at.y - 0.5;
    for (const [r0, r1, h, m] of [
      [8, 6.5, 12, banco],
      [6, 4.2, 14, stone],
      [4, 1.6, 16, banco],
    ] as const) {
      const g = new THREE.CylinderGeometry(r1, r0, h, 12);
      g.translate(0, h / 2, 0);
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(at.x, y, at.z);
      this.group.add(mesh);
      // A gilded band at the top of each drum, so the Spire reads from afar.
      const band = new THREE.Mesh(new THREE.CylinderGeometry(r1 + 0.3, r1 + 0.3, 0.8, 12), glyphMaterial(MAT.accent, { emissive: 0.7 }));
      band.position.set(at.x, y + h - 0.4, at.z);
      this.group.add(band);
      y += h;
    }
    const sun = new THREE.Mesh(new THREE.SphereGeometry(2.2, 12, 8), glyphMaterial(MAT.glow, { emissive: 1 }));
    sun.position.set(at.x, y + 1.5, at.z);
    this.group.add(sun);
    lights.add({ pos: sun.position.clone(), color: '#F2C94C', power: 1.6, radius: 40, flicker: 0.05 });
    colliders.circles.push({ x: at.x, z: at.z, r: 8.5 });
    // Braziers around the foot.
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + 0.4;
      lights.add({ pos: new THREE.Vector3(at.x + Math.sin(a) * 11, at.y + 1.2, at.z + Math.cos(a) * 11), color: '#FF9E3D', power: 1.1, radius: 16, flicker: 0.25 });
    }
    // The Great Balafon at the Spire's foot, facing the outpost: seven bars on a frame, dark until their keys return.
    const face = Math.atan2(-at.x, -10 - at.z);
    const base = at.clone().add(new THREE.Vector3(Math.sin(face) * 13, 0, Math.cos(face) * 13));
    const frame = new THREE.Mesh(new THREE.BoxGeometry(9, 0.6, 2.2), wood);
    frame.position.copy(base).setY(base.y + 0.9);
    frame.rotation.y = face + Math.PI / 2;
    this.group.add(frame);
    for (let k = 0; k < KEY_COUNT; k++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.3, 2.6 - k * 0.15), glyphMaterial(MAT.iron));
      const off = (k - 3) * 1.15;
      bar.position.set(base.x + Math.cos(face) * off, base.y + 1.4, base.z - Math.sin(face) * off);
      bar.rotation.y = face;
      this.group.add(bar);
      this.balafonBars.push(bar);
    }
    colliders.circles.push({ x: base.x, z: base.z, r: 3 });
  }

  private buildShrine(k: KeySpec, colliders: Colliders, lights: LightManager) {
    const y = this.terrain.heightAt(k.x, k.z);
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.4, 1.4, 6), glyphMaterial(MAT.stone));
    plinth.position.set(k.x, y + 0.5, k.z);
    // The bronze key: a tuned bar hovering over the plinth.
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.25, 2.2), glyphMaterial(MAT.accent, { emissive: 0.8 }));
    bar.position.set(k.x, y + 2.2, k.z);
    this.group.add(plinth, bar);
    this.keyBars.push(bar);
    this.keyLights.push(lights.add({ pos: bar.position.clone(), color: '#F2C94C', power: 0.9, radius: 12, flicker: 0.1 }));
    colliders.circles.push({ x: k.x, z: k.z, r: 1.5 });
  }

  /** Spawns Hudas's agents around a point. */
  private agents(at: THREE.Vector3, n: number, aggro: boolean): Enemy[] {
    const out: Enemy[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const home = new THREE.Vector3(at.x + Math.sin(a) * 4, 0, at.z + Math.cos(a) * 4);
      const loop = [0, 1, 2, 3].map((q) => {
        const b = a + q * (Math.PI / 2);
        return new THREE.Vector3(at.x + Math.sin(b) * 7, 0, at.z + Math.cos(b) * 7);
      });
      const e = new Enemy(i === 0 && n > 2 ? 'captain' : 'enforcer', home, loop, a, this.nextVariant++);
      e.aggro = aggro;
      e.squad = 900 + this.nextVariant;
      this.enemies.add(e);
      out.push(e);
    }
    return out;
  }

  update(dt: number, hero: THREE.Vector3) {
    this.clock += dt;
    // The keys turn slowly over their plinths.
    this.keyBars.forEach((b, i) => (b.rotation.y += dt * (this.keys[i].taken ? 0 : 0.8)));

    for (const k of this.keys) {
      if (k.taken) continue;
      const d = Math.hypot(k.x - hero.x, k.z - hero.z);
      if (!k.known && d < 120) {
        k.known = true;
        this.onEvent(`A KEY OF THE GREAT BALAFON &middot; NEAR ${k.site.name}`, 2.5);
      }
      if (!k.guarded && d < GUARD_R) {
        k.guarded = true;
        k.guards = this.agents(new THREE.Vector3(k.x, 0, k.z), Math.min(4, 2 + Math.floor(this.found / 2)), false);
        this.onEvent('HUDAS&#39;S AGENTS GUARD THE KEY', 2.4);
      }
      if (d < TAKE_R && k.guards.every((g) => !g.alive)) this.take(k, hero);
    }

    if (this.ambushAt > 0 && this.clock >= this.ambushAt) {
      this.ambushAt = -1;
      const back = new THREE.Vector3(hero.x + 30, 0, hero.z + 30);
      for (let a = 0; a < 8; a++) {
        back.set(hero.x + Math.cos(a) * 32, 0, hero.z + Math.sin(a) * 32);
        if (!this.continent.isSea(back.x, back.z) && this.terrain.riverDist(back.x, back.z) > 8) break;
      }
      this.agents(back, Math.min(4, 1 + Math.floor(this.found / 2)), true);
      this.onEvent('HUDAS&#39;S AGENTS ARE ON YOUR TRAIL', 2.6);
    }

    const atSpire = Math.hypot(hero.x - SPIRE.x, hero.z - SPIRE.y) < 30;
    if (this.phase === 'return' && atSpire && !this.arriving) {
      this.arriving = true;
      this.onArrive(() => this.unmask());
    }
    if (this.phase === 'duel' && this.hudas && !this.hudas.alive) {
      this.phase = 'done';
      this.enemies.duelist = null;
      this.onVictory();
    }
  }

  private take(k: KeySpec, hero: THREE.Vector3) {
    k.taken = true;
    this.keyBars[k.index].visible = false;
    this.keyLights[k.index].power = 0.15;
    // The key rings again on the Great Balafon.
    const bar = this.balafonBars[this.found - 1];
    bar.material = glyphMaterial(MAT.accent, { emissive: 0.8 });
    const letter = LETTERS[Math.min(this.found - 1, LETTERS.length - 1)];
    this.letters.push(letter);
    this.onKey(k);
    // An agent's letter points to the next key.
    const next = this.keys.filter((q) => !q.taken && !q.known).sort((a, b) => Math.hypot(a.x - hero.x, a.z - hero.z) - Math.hypot(b.x - hero.x, b.z - hero.z))[0];
    if (next) next.known = true;
    if (this.found === KEY_COUNT) {
      this.phase = 'return';
      this.onEvent('THE SEVEN KEYS SING &middot; RETURN TO THE SOLAR SPIRE', 4);
    } else {
      this.onEvent(`KEY ${this.found} OF ${KEY_COUNT} &middot; A LETTER FROM HUDAS [H]`, 3);
      this.ambushAt = this.clock + AMBUSH_DELAY;
    }
  }

  /** What a save keeps: which keys are known and taken, the letters, the phase. */
  snapshot() {
    return {
      phase: this.phase,
      keys: this.keys.map((k) => ({ known: k.known, taken: k.taken })),
      letters: [...this.letters],
    };
  }

  /**
   * Restores a snapshot quietly. Taken keys stand empty and ring on the
   * Balafon again. A duel in progress starts over: the Marshal comes back
   * for the keys when the wanderer returns to the Spire.
   */
  restore(s: ReturnType<Quest['snapshot']>) {
    s.keys.forEach((q, i) => {
      const k = this.keys[i];
      if (!k) return;
      k.known = q.known;
      if (q.taken && !k.taken) {
        k.taken = true;
        k.guarded = true;
        this.keyBars[k.index].visible = false;
        this.keyLights[k.index].power = 0.15;
        this.balafonBars[this.found - 1].material = glyphMaterial(MAT.accent, { emissive: 0.8 });
      }
    });
    this.letters.length = 0;
    this.letters.push(...s.letters);
    this.phase = s.phase === 'duel' ? 'return' : s.phase;
    this.arriving = false;
    if (this.phase === 'done') this.council.unmask();
  }

  /** At the Spire with every key: the Marshal comes for them, and he is Hudas. */
  unmask(quiet = false) {
    this.phase = 'duel';
    this.council.unmask();
    const m = this.council.marshal;
    const at = new THREE.Vector3(SPIRE.x, 0, SPIRE.y + 18);
    const h = new Enemy('captain', at.clone(), [at.clone()], Math.PI, this.nextVariant++);
    // Hudas fights like a captain, only far harder to break.
    h.a = { ...ARCH.captain, label: 'HUDAS', hp: 520, posture: 220, damage: 30, sight: 7, cooldown: [1.1, 1.8] };
    h.hp = h.a.hp;
    h.aggro = false;
    this.enemies.add(h);
    this.enemies.duelist = h;
    this.hudas = h;
    this.agents(new THREE.Vector3(SPIRE.x + 14, 0, SPIRE.y + 22), 2, false);
    if (!quiet) this.onEvent(`MARSHAL ${m.name.toUpperCase()} COMES FOR THE KEYS &middot; HE IS HUDAS &middot; [E] STANDOFF`, 6);
  }

  /** The chart markers: known keys and the Spire. */
  markers(): { x: number; z: number; ch: string }[] {
    const out = this.keys.filter((k) => k.known && !k.taken).map((k) => ({ x: k.x, z: k.z, ch: 'k' }));
    out.push({ x: SPIRE.x, z: SPIRE.y, ch: '*' });
    return out;
  }

  /** The quest's section of the griot's ledger. */
  ledger(hero: THREE.Vector3): string[] {
    const out = [`THE GREAT BALAFON   KEYS ${this.found}/${KEY_COUNT}   ${this.phase === 'return' ? 'RETURN TO THE SOLAR SPIRE' : this.phase === 'duel' ? 'FACE HUDAS AT THE SPIRE' : this.phase === 'done' ? 'THE BALAFON SINGS AGAIN' : ''}`];
    for (const k of this.keys) {
      const where = `${k.site.name}, ${CULTURES[k.people].name}`;
      if (k.taken) out.push(`  [x] ${where}`);
      else if (k.known) out.push(`  [ ] ${where}  ${compass(hero, k.x, k.z)}`);
      else out.push('  [?] somewhere in the land');
    }
    if (this.letters.length) {
      out.push('', 'LETTERS FROM HUDAS');
      for (const l of this.letters) out.push(`  ${l}`);
    }
    return out;
  }
}

/** "640 m NE" from the hero to (x, z). North is -z on the map. */
export function compass(hero: THREE.Vector3, x: number, z: number): string {
  const dx = x - hero.x;
  const dz = z - hero.z;
  const d = Math.hypot(dx, dz);
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const a = Math.atan2(dx, -dz);
  const i = (Math.round(a / (Math.PI / 4)) + 8) % 8;
  return `${Math.round(d / 10) * 10} m ${dirs[i]}`;
}
