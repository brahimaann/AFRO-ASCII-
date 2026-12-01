import * as THREE from 'three';
import { MAT } from '../glyphs';
import { glyphMaterial } from '../sceneMaterial';
import { rng } from '../procgen/buildingGrammar';
import type { CultureId } from '../procgen/cultures';
import type { SiteSpec } from '../procgen/continent';
import type { Terrain } from '../procgen/terrain';
import type { Colliders } from '../world';
import { pushOut } from '../collision';
import data from './figures.json';

/**
 * The remembered: a hundred historical figures of Africa and the diaspora,
 * seven or six to each of the fifteen peoples (Brahima's research dossier).
 * They are never met. They live in memory:
 *
 *   memorials  a stone in every settlement to one of its people's figures;
 *              read it [E] and the wanderer remembers them
 *   talk       "Who do you remember here?": a resident speaks of one, and now
 *              and then of a figure from across the sea who mirrors one of
 *              their own (the ten pairings)
 *   keys       each Balafon key is named for one of seven figures
 *   council    the council raises a cup to a figure now and then
 *   song       the griot's song sings the verses of those remembered
 *
 * No years, ever: the game text carries none (the dossier keeps them in its
 * research notes, which are not shipped). Villagers never carry these names.
 */

export interface Figure {
  people: CultureId;
  name: string;
  /** The name without its alternate in brackets. */
  short: string;
  known: string;
  who: string;
  values: string[];
  line: string;
  verse: string;
  where: string[];
}

export const FIGURES = data.figures as Figure[];
export const KEY_FIGURES = data.keys as { title: string; figure: string }[];
const PAIRINGS = data.pairings as { people: CultureId; line: string; figures: string[] }[];

const byShort = new Map(FIGURES.map((f) => [f.short, f]));
export const figure = (short: string) => byShort.get(short);

/** A people's figures. */
export function figuresOf(people: CultureId): Figure[] {
  return FIGURES.filter((f) => f.people === people);
}

/** The figure a settlement keeps a memorial to, from its seed: statues and shrines first. */
export function memorialFor(s: SiteSpec): Figure | null {
  const pool = figuresOf(s.culture);
  if (!pool.length) return null;
  const set = pool.filter((f) => f.where.some((w) => /statue|shrine/.test(w)));
  const from = set.length && s.seed % 3 !== 0 ? set : pool;
  return from[(s.seed >>> 3) % from.length];
}

interface Memorial {
  site: SiteSpec;
  figure: Figure;
  pos: THREE.Vector3;
  root: THREE.Group;
}

const BUILD_R = 140;
const DROP_R = 220;
export const READ_R = 3.2;

export class Remembrance {
  /** Figures the wanderer has remembered, by short name (saved). */
  readonly remembered = new Set<string>();
  /** Called when one is remembered for the first time. */
  onRemember: (f: Figure, how: string) => void = () => {};
  readonly memorials = new Map<string, Memorial>();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly terrain: Terrain,
    private readonly colliders: Colliders,
  ) {}

  remember(f: Figure, how: string) {
    if (this.remembered.has(f.short)) return;
    this.remembered.add(f.short);
    this.onRemember(f, how);
  }

  update(hero: THREE.Vector3, sites: SiteSpec[]) {
    for (const s of sites) {
      if (this.memorials.has(s.id) || Math.hypot(s.x - hero.x, s.z - hero.z) > BUILD_R) continue;
      const f = memorialFor(s);
      if (f) this.build(s, f);
    }
    for (const [id, m] of this.memorials) {
      if (Math.hypot(m.site.x - hero.x, m.site.z - hero.z) > DROP_R) {
        this.scene.remove(m.root);
        this.memorials.delete(id);
      }
    }
  }

  /** A carved stone with a gold band, a little off the square. */
  private build(s: SiteSpec, f: Figure) {
    const r = rng(s.seed * 131 + 7);
    const a = r() * Math.PI * 2;
    const pos = new THREE.Vector3(s.x + Math.cos(a) * 4, 0, s.z + Math.sin(a) * 4);
    pushOut(pos, 1.2, this.colliders);
    pos.y = this.terrain.heightAt(pos.x, pos.z);
    const g = new THREE.Group();
    const stone = glyphMaterial(MAT.stone);
    const gold = glyphMaterial(MAT.accent, { emissive: 0.45 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.05, 0.4, 6).translate(0, 0.2, 0), stone);
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.7, 2.2, 0.45).translate(0, 1.5, 0), stone);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.16, 0.5).translate(0, 2.1, 0), gold);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.5, 4).rotateY(Math.PI / 4).translate(0, 2.85, 0), stone);
    g.add(base, shaft, band, cap);
    g.position.copy(pos);
    g.rotation.y = Math.atan2(s.x - pos.x, s.z - pos.z);
    this.scene.add(g);
    this.memorials.set(s.id, { site: s, figure: f, pos, root: g });
  }

  /** The memorial within reading distance, if any. */
  nearest(hero: THREE.Vector3): Memorial | null {
    for (const m of this.memorials.values()) if (Math.hypot(m.pos.x - hero.x, m.pos.z - hero.z) < READ_R) return m;
    return null;
  }

  /** Reads a memorial: what is carved on it. The wanderer remembers them. */
  read(m: Memorial): { head: string; text: string } {
    const f = m.figure;
    this.remember(f, `the memorial at ${m.site.name}`);
    return { head: `${f.short.toUpperCase()} &middot; ${f.known.toUpperCase()}`, text: `${f.who}\n\n${f.verse}` };
  }

  /** What a resident says when asked who they remember: their own, or now and then a mirror across the sea. */
  speak(people: CultureId, seed: number, r = Math.random): string {
    const pair = PAIRINGS.find((p) => p.people === people);
    if (pair && r() < 0.3) {
      for (const n of pair.figures) {
        const f = figure(n);
        if (f) this.remember(f, 'a tale told across the sea');
      }
      return pair.line;
    }
    const pool = figuresOf(people);
    if (!pool.length) return 'We remember our dead at the fire. Their names are for family.';
    const f = pool[Math.floor(r() * pool.length + seed) % pool.length];
    this.remember(f, 'a villager’s tale');
    return `${f.line} (${f.short}, ${f.known}.)`;
  }

  /** A cup raised at the council, now and then: a figure of the seat's people. */
  toast(people: CultureId, r = Math.random): Figure | null {
    const pool = figuresOf(people).filter((f) => f.where.includes('council toast'));
    return pool.length ? pool[Math.floor(r() * pool.length)] : null;
  }

  /** Verses for the griot's song: up to three of those remembered, song figures first. */
  verses(): Figure[] {
    const mine = [...this.remembered].map((n) => figure(n)!).filter(Boolean);
    mine.sort((a, b) => Number(b.where.includes("griot's final song")) - Number(a.where.includes("griot's final song")));
    return mine.slice(0, 3);
  }

  ledger(): string[] {
    if (!this.remembered.size) return [];
    const last = [...this.remembered].slice(-8).map((n) => figure(n)!);
    return [`THE REMEMBERED   ${this.remembered.size} OF ${FIGURES.length}`, ...last.map((f) => `  ${f.short}, ${f.known}`)];
  }
}
