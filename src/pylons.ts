import * as THREE from 'three';
import { rng } from './procgen/buildingGrammar';
import { CULTURES, type CultureId } from './procgen/cultures';
import type { Continent, SiteSpec } from './procgen/continent';
import type { Terrain } from './procgen/terrain';
import type { Colliders } from './world';
import { ExtractionPylon } from './outpost';
import { shared, MAX_PYLONS } from './sceneMaterial';
import { Enemy, type EnemyManager } from './enemies';
import type { LightManager } from './lights';
import type { Swing } from './player';

/**
 * Pylons across Alkebulan: the Iron Silence's extraction pylons stand outside
 * about a third of the villages in every land, rolled from the world seed.
 * Each drains the ground around it to ash and is watched by a pair of
 * enforcers (three where the land is under crackdown).
 *
 * Breaking one sends a green wave out over its ash, cools its land's Heat,
 * and counts toward the land's restoration (pylons broken of pylons known).
 * Which pylons are broken is saved by settlement id; where they stand comes
 * from the seed, so it is never stored.
 */

/** Share of villages that have a pylon outside them. */
const SHARE = 0.32;
/** Radius of ash around a standing pylon. */
export const ASH_R = 34;
/** Seconds for a broken pylon's wave to heal its ash. */
const HEAL_S = 4.5;

export interface LandPylon {
  /** The settlement it stands outside. */
  siteId: string;
  people: CultureId;
  x: number;
  z: number;
  /** Built while its settlement is loaded. */
  pylon: ExtractionPylon | null;
  guards: Enemy[];
  /** Seconds since it broke (-1: standing). */
  healed: number;
}

export class Pylons {
  /** Every pylon whose settlement has been loaded at least once, by settlement id. */
  readonly known = new Map<string, LandPylon>();
  /** Broken pylons, by settlement id (saved). */
  readonly broken = new Set<string>();
  /** Called when one breaks: where, whose land, the land's tally. */
  onBreak: (p: LandPylon, tally: { broken: number; known: number }) => void = () => {};
  heatAt: (x: number, z: number) => number = () => 0;
  private variant = 9000;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly continent: Continent,
    private readonly terrain: Terrain,
    private readonly colliders: Colliders,
    private readonly lights: LightManager,
    private readonly enemies: EnemyManager,
  ) {}

  /** Where a settlement's pylon stands, or null if it has none (from the seed alone). */
  spotFor(s: SiteSpec): { x: number; z: number } | null {
    if (s.kind === 'town') return null;
    const r = rng(s.seed * 7 + 11);
    if (r() > SHARE) return null;
    const a0 = r() * Math.PI * 2;
    for (let k = 0; k < 10; k++) {
      const a = a0 + k * 0.63;
      const d = 44 + r() * 10;
      const x = s.x + Math.cos(a) * d;
      const z = s.z + Math.sin(a) * d;
      if (this.continent.isSea(x, z) || this.terrain.riverDist(x, z) < 12) continue;
      const hs = [-3, 3].flatMap((dx) => [-3, 3].map((dz) => this.terrain.heightAt(x + dx, z + dz)));
      if (Math.max(...hs) - Math.min(...hs) > 1.8) continue;
      return { x, z };
    }
    return null;
  }

  /** Builds the pylons of settlements near the wanderer; takes down those far away. */
  update(dt: number, t: number, sites: SiteSpec[]) {
    const near = new Set(sites.map((s) => s.id));
    for (const s of sites) {
      let p = this.known.get(s.id);
      if (!p) {
        const at = this.spotFor(s);
        if (!at) continue;
        p = { siteId: s.id, people: this.continent.culture(at.x, at.z), ...at, pylon: null, guards: [], healed: this.broken.has(s.id) ? 99 : -1 };
        this.known.set(s.id, p);
      }
      if (!p.pylon) this.build(p);
    }
    for (const p of this.known.values()) {
      if (p.pylon && !near.has(p.siteId)) this.unbuild(p);
      if (p.pylon) p.pylon.update(dt, t);
      if (p.healed >= 0) p.healed += dt;
    }
    this.feedShader();
  }

  private build(p: LandPylon) {
    const y = this.terrain.heightAt(p.x, p.z);
    p.pylon = new ExtractionPylon(this.scene, new THREE.Vector3(p.x, y, p.z), this.colliders, this.lights);
    if (this.broken.has(p.siteId)) {
      p.pylon.shatter();
      return;
    }
    // Its watch: two enforcers, three where the land is under crackdown.
    const n = this.heatAt(p.x, p.z) >= 65 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const home = new THREE.Vector3(p.x + Math.sin(a) * 4, 0, p.z + Math.cos(a) * 4);
      const loop = [0, 1, 2, 3].map((q) => {
        const b = a + q * (Math.PI / 2);
        return new THREE.Vector3(p.x + Math.sin(b) * 6.5, 0, p.z + Math.cos(b) * 6.5);
      });
      const e = new Enemy('enforcer', home, loop, a, this.variant++);
      e.aggro = false;
      e.squad = this.variant;
      this.enemies.add(e);
      p.guards.push(e);
    }
  }

  private unbuild(p: LandPylon) {
    p.pylon!.dispose(this.scene, this.colliders, this.lights);
    p.pylon = null;
    for (const g of p.guards) this.enemies.remove(g);
    p.guards = [];
  }

  /** Standing pylons near the wanderer, for aim assist. */
  standing(): ExtractionPylon[] {
    const out: ExtractionPylon[] = [];
    for (const p of this.known.values()) if (p.pylon && !p.pylon.broken) out.push(p.pylon);
    return out;
  }

  /** The player's swing against every built pylon; returns the one it broke, if any. */
  applySwing(sw: Swing): { hit: LandPylon | null; broke: LandPylon | null } {
    let hit: LandPylon | null = null;
    let broke: LandPylon | null = null;
    for (const p of this.known.values()) {
      if (!p.pylon || p.pylon.broken) continue;
      const hp = p.pylon.hp;
      const b = p.pylon.applySwing(sw);
      if (p.pylon.hp < hp) hit = p;
      if (b) broke = p;
    }
    if (broke) this.markBroken(broke);
    return { hit, broke };
  }

  /** Breaks a pylon now (its last blow, or a test). */
  markBroken(p: LandPylon) {
    if (this.broken.has(p.siteId)) return;
    this.broken.add(p.siteId);
    p.pylon?.shatter();
    p.healed = 0;
    this.onBreak(p, this.tally(p.people));
  }

  /** A land's pylons broken, of those the wanderer has come near. */
  tally(people: CultureId) {
    let known = 0;
    let broken = 0;
    for (const p of this.known.values()) {
      if (p.people !== people) continue;
      known++;
      if (this.broken.has(p.siteId)) broken++;
    }
    return { broken, known };
  }

  /** The nearest standing pylon within reach, for the HUD prompt. */
  nearest(at: THREE.Vector3, r = 7): ExtractionPylon | null {
    for (const p of this.standing()) if (p.position.distanceTo(at) < r) return p;
    return null;
  }

  /** Chart markers: standing pylons the wanderer has come near. */
  markers(): { x: number; z: number; ch: string }[] {
    return [...this.known.values()].filter((p) => !this.broken.has(p.siteId)).map((p) => ({ x: p.x, z: p.z, ch: 'Y' }));
  }

  /** Ash around the nearest standing (or still-healing) pylons. */
  private feedShader() {
    const hero = shared.uPlayer.value;
    const live = [...this.known.values()]
      .filter((p) => p.healed < HEAL_S + 0.5)
      .sort((a, b) => Math.hypot(a.x - hero.x, a.z - hero.z) - Math.hypot(b.x - hero.x, b.z - hero.z))
      .slice(0, MAX_PYLONS);
    const slots = shared.uPylons.value;
    for (let i = 0; i < MAX_PYLONS; i++) {
      const p = live[i];
      if (!p) {
        slots[i].set(0, 0, 0, 0);
        continue;
      }
      const k = p.healed < 0 ? 0 : Math.min(p.healed / HEAL_S, 1);
      const heal = p.healed < 0 ? -10 : (1 - (1 - k) * (1 - k)) * (ASH_R + 8);
      slots[i].set(p.x, p.z, ASH_R, heal);
    }
  }

  /** Lines for the ledger: pylons broken in each land the wanderer has seen one. */
  ledger(): string[] {
    const lands = new Set([...this.known.values()].map((p) => p.people));
    if (!lands.size) return [];
    const rows = ['PYLONS BROKEN'];
    for (const id of lands) {
      const t = this.tally(id);
      rows.push(`  ${CULTURES[id].name.padEnd(22)} ${t.broken} of ${t.known}`);
    }
    return rows;
  }
}
