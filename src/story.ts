import * as THREE from 'three';
import { MAT } from './glyphs';
import { glyphMaterial } from './sceneMaterial';
import { Enemy, ARCH, type EnemyManager } from './enemies';
import { CULTURES } from './procgen/cultures';
import type { Continent, SiteSpec } from './procgen/continent';
import type { Terrain } from './procgen/terrain';
import { folkName } from './folk/townsfolk';
import { compass, type Quest } from './quest';
import { KEY_FIGURES, figure, type Remembrance } from './folk/memory';

/**
 * The story in chapters, and Hudas's agents in the world.
 *
 * The chapters move on with the keys of the Great Balafon (quest.ts):
 *
 *   I    The Land Remembers Nothing   the start
 *   II   Hands of the Regent          the first key: named agents take the roads
 *   III  The Regent's Voice           three keys: Soumba Kante speaks at a village
 *   IV   The Seal of the Host         five keys: the trail leads to Kumbi-Sankore
 *   V    The Solar Spire              seven keys: the Marshal comes for them
 *
 * A chapter opens with a banner at the top of the screen (it never stops the
 * game) and goes into the journal in the ledger [H].
 *
 * The Hands of the Regent are Confederation folk who sold their own to the
 * Iron Silence. No people is cast as villains: a Hand can come from any land,
 * and is named by that people's grammar. From chapter II one walks the roads
 * at a time with two enforcers. Felled, a Hand confesses something of who
 * pulls the Regent's strings, and gives up where a key lies.
 *
 * Soumba Kanté, the Regent, is the Iron Silence's public face. She cannot be
 * fought here: in chapter III she makes a proclamation under guard in a
 * village, speaks, and rides off. What she says points at her patron.
 */

export interface Chapter {
  n: number;
  numeral: string;
  title: string;
  /** Keys taken when it opens. */
  keys: number;
  text: string;
}

export const CHAPTERS: Chapter[] = [
  {
    n: 1,
    numeral: 'I',
    title: 'The Land Remembers Nothing',
    keys: 0,
    text: 'The Iron Silence broke the Great Balafon at the Solar Spire and scattered its seven keys. Without its song the lands forget who they are. The griot knows where the first key lies.',
  },
  {
    n: 2,
    numeral: 'II',
    title: 'Hands of the Regent',
    keys: 1,
    text: 'The first key rings again, and someone heard it. Regent Soumba Kanté sends her Hands onto the roads: Confederation folk who sold their own for a seat at her table. Any people can fall. Any can rise.',
  },
  {
    n: 3,
    numeral: 'III',
    title: 'The Regent’s Voice',
    keys: 3,
    text: 'Soumba Kanté herself will speak at {site}. Go and hear what the public face of the Iron Silence has to say.',
  },
  {
    n: 4,
    numeral: 'IV',
    title: 'The Seal of the Host',
    keys: 5,
    text: 'The Hands carry orders under the seal of the Confederation’s own host. The traitor is no invader. He sits at Kumbi-Sankore.',
  },
  {
    n: 5,
    numeral: 'V',
    title: 'The Solar Spire',
    keys: 7,
    text: 'The seven keys sing together. Bring them home to the Solar Spire, and see who comes to take them.',
  },
];

/** What a felled Hand confesses, in order: each one closer to Hudas. */
const CONFESSIONS = [
  'She promised my village would be spared the dampeners. It was not.',
  'The orders came under the Regent’s seal, but the coin came from the war chest of the host.',
  'I carried a letter to Kumbi-Sankore. A general’s man took it at the gate.',
  'The Regent bows to no one in public. In private she bows to a man in the host’s colours.',
  'He planned the drainings, so that the council would beg the host for protection.',
  'Tell my people I came back to them at the end. Tell them the Marshal never fights where the council can see.',
];

/** Soumba Kanté's proclamation, line by line: who speaks, what they say. */
const PROCLAMATION: [string, string][] = [
  ['SOUMBA KANTÉ', 'People of {site}! The council squabbles while your roads fall to bandits. The Regency offers order: one law, one tax, one voice.'],
  ['A VOICE IN THE CROWD', 'One voice. Yours. You took our drums last season.'],
  ['SOUMBA KANTÉ', 'Drums are noise, and noise is how a people loses itself. I speak for those who would keep you safe. They sit closer to Kumbi-Sankore than you think.'],
  ['SOUMBA KANTÉ', 'And you, nameless one. Keep gathering bronze. My patron will thank you for carrying it to him.'],
];

/** Seconds between Hands on the road; seconds each line of the proclamation holds. */
const HAND_EVERY = 150;
const LINE_S = 4.5;
/** No Hands within this of the outpost. */
const OUTPOST_R = 160;

interface Hand {
  name: string;
  role: string;
  people: string;
  boss: Enemy;
  escort: Enemy[];
}

interface Proclamation {
  site: SiteSpec;
  figure: THREE.Group | null;
  guards: Enemy[];
  /** Line being spoken (-1: not begun). */
  line: number;
  lineT: number;
  done: boolean;
}

export class Story {
  chapter = 0;
  readonly journal: string[] = [];
  handsFallen = 0;
  hand: Hand | null = null;
  proclamation: Proclamation | null = null;
  /** Shows a banner: a heading, a line, for some seconds. */
  onBanner: (head: string, text: string, seconds: number) => void = () => {};
  /** A deed worth Honour (main.ts records it). */
  onDeed: (x: number, z: number, text: string, honour: number) => void = () => {};
  /** The remembered figures (folk/memory.ts), when wired: each key is named for one. */
  memory: Remembrance | null = null;
  /** Keys whose figure has been sung. */
  keysSung = 0;
  private sinceHand = HAND_EVERY * 0.6;
  private variant = 12000;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly continent: Continent,
    private readonly terrain: Terrain,
    private readonly enemies: EnemyManager,
    private readonly quest: Quest,
  ) {}

  update(dt: number, hero: THREE.Vector3) {
    // Chapters move on with the keys.
    const due = CHAPTERS.filter((c) => this.quest.found >= c.keys).pop()!;
    const opened = due.n > this.chapter;
    if (opened) this.open(due, hero);
    // Each key of the Balafon is named for one of seven remembered figures.
    while (this.keysSung < Math.min(this.quest.found, KEY_FIGURES.length)) {
      const k = KEY_FIGURES[this.keysSung++];
      const f = figure(k.figure);
      if (!f) continue;
      this.journal.push(`THE ${k.title.toUpperCase()} rings for ${f.short}, ${f.known}: "${f.verse}"`);
      this.memory?.remember(f, k.title);
      if (!opened) this.onBanner(`THE ${k.title.toUpperCase()}`, `It rings for ${f.short}, ${f.known}. ${f.verse}`, 7);
    }
    this.updateHand(dt, hero);
    this.updateProclamation(dt, hero);
  }

  private open(c: Chapter, hero: THREE.Vector3) {
    this.chapter = c.n;
    if (c.n === 3 && !this.proclamation) this.proclaimNear(hero);
    const text = c.text.replace('{site}', this.proclamation ? cap(this.proclamation.site.name) : 'a village nearby');
    this.journal.push(`CHAPTER ${c.numeral} · ${c.title.toUpperCase()}: ${text}`);
    this.onBanner(`CHAPTER ${c.numeral} &middot; ${c.title.toUpperCase()}`, text, 9);
  }

  // ------------------------------------------------------------------ Hands

  private updateHand(dt: number, hero: THREE.Vector3) {
    const h = this.hand;
    if (h) {
      if (!h.boss.alive) this.handFalls(h, hero);
      else if (h.boss.position.distanceTo(hero) > 220) this.dropHand();
      return;
    }
    if (this.chapter < 2 || this.quest.phase !== 'keys') return;
    this.sinceHand += dt;
    if (this.sinceHand < HAND_EVERY || Math.hypot(hero.x, hero.z + 10) < OUTPOST_R) return;
    this.spawnHand(hero);
  }

  /** A Hand of the Regent and two enforcers, coming down the road at the wanderer. */
  spawnHand(hero: THREE.Vector3): Hand | null {
    for (let tries = 0; tries < 10; tries++) {
      const a = Math.random() * Math.PI * 2;
      const at = new THREE.Vector3(hero.x + Math.sin(a) * 46, 0, hero.z + Math.cos(a) * 46);
      if (this.continent.isSea(at.x, at.z) || this.terrain.riverDist(at.x, at.z) < 8) continue;
      const people = this.continent.culture(at.x, at.z);
      const r = Math.random;
      const name = folkName(people, r).name;
      const role = ['captain of the toll road', 'tax-farmer', 'former elder', 'turned scout', 'quartermaster'][Math.floor(r() * 5)];
      const toward = hero.clone().setY(0);
      const mk = (kind: 'captain' | 'enforcer', off: THREE.Vector3) => {
        const home = at.clone().add(off);
        const e = new Enemy(kind === 'captain' ? 'enforcer' : 'enforcer', home, [home.clone(), toward.clone().add(off)], 0, this.variant++);
        e.squad = 12000 + this.variant;
        e.aggro = true;
        this.enemies.add(e);
        return e;
      };
      const boss = mk('captain', new THREE.Vector3());
      boss.a = { ...ARCH.enforcer, label: `HAND OF THE REGENT · ${name.toUpperCase()}`, hp: 170, posture: 120, damage: 18 };
      boss.hp = boss.a.hp;
      const escort = [mk('enforcer', new THREE.Vector3(2, 0, 1.5)), mk('enforcer', new THREE.Vector3(-2, 0, 1.5))];
      for (const e of escort) e.squad = boss.squad;
      this.hand = { name, role, people: CULTURES[people].name, boss, escort };
      this.sinceHand = 0;
      this.onBanner('A HAND OF THE REGENT', `${name}, ${role} of ${cap(CULTURES[people].name)}, comes down the road ${compass(hero, at.x, at.z)} with two enforcers.`, 4);
      return this.hand;
    }
    return null;
  }

  private handFalls(h: Hand, hero: THREE.Vector3) {
    this.hand = null;
    const line = CONFESSIONS[Math.min(this.handsFallen, CONFESSIONS.length - 1)];
    this.handsFallen++;
    this.journal.push(`${h.name.toUpperCase()}, ${h.role} of ${cap(h.people)}, confessed: "${line}"`);
    this.onDeed(h.boss.position.x, h.boss.position.z, 'A HAND OF THE REGENT FALLS', 6);
    // A Hand knows where a key lies.
    const k = this.quest.keys.filter((q) => !q.known && !q.taken).sort((a, b) => Math.hypot(a.x - hero.x, a.z - hero.z) - Math.hypot(b.x - hero.x, b.z - hero.z))[0];
    if (k) k.known = true;
    const where = k ? ` A key lies by ${k.site.name}, ${compass(hero, k.x, k.z)}.` : '';
    this.onBanner(`${h.name.toUpperCase()} CONFESSES`, `"${line}"${where}`, 7);
  }

  private dropHand() {
    const h = this.hand!;
    for (const e of [h.boss, ...h.escort]) this.enemies.remove(e);
    this.hand = null;
  }

  // ------------------------------------------------------------ Soumba Kanté

  /** Chooses the village where Soumba Kanté will speak: a known one some way off. */
  proclaimNear(hero: THREE.Vector3) {
    const rd = (x: number, z: number) => this.terrain.riverDist(x, z);
    const sites = this.continent
      .sitesNear(hero.x, hero.z, 600, rd)
      .filter((s) => s.kind === 'village' && Math.hypot(s.x - hero.x, s.z - hero.z) > 120)
      .sort((a, b) => Math.hypot(a.x - hero.x, a.z - hero.z) - Math.hypot(b.x - hero.x, b.z - hero.z));
    const site = sites[0];
    if (!site) return;
    this.proclamation = { site, figure: null, guards: [], line: -1, lineT: 0, done: false };
  }

  private updateProclamation(dt: number, hero: THREE.Vector3) {
    const p = this.proclamation;
    if (!p || p.done) return;
    const d = Math.hypot(p.site.x - hero.x, p.site.z - hero.z);
    if (!p.figure && d < 90) this.stage(p);
    if (!p.figure) return;
    p.figure.rotation.y = Math.atan2(hero.x - p.site.x, hero.z - p.site.z);
    if (p.line < 0) {
      if (d < 22) {
        p.line = 0;
        p.lineT = 0;
        this.speak(p);
      }
      return;
    }
    p.lineT += dt;
    if (p.lineT < LINE_S) return;
    p.line++;
    p.lineT = 0;
    if (p.line < PROCLAMATION.length) {
      this.speak(p);
      return;
    }
    // She rides off under guard.
    p.done = true;
    this.scene.remove(p.figure);
    p.figure = null;
    for (const g of p.guards) if (g.alive && !g.engaged) this.enemies.remove(g);
    p.guards = [];
    this.journal.push(`SOUMBA KANTÉ spoke at ${cap(p.site.name)}: "My patron will thank you for carrying the bronze to him." She rode off under guard.`);
    this.onBanner('SOUMBA KANTÉ RIDES OFF UNDER GUARD', 'Her patron sits close to Kumbi-Sankore. Who would want the keys carried home?', 6);
  }

  private speak(p: Proclamation) {
    const [who, line] = PROCLAMATION[p.line];
    this.onBanner(who, line.replace('{site}', cap(p.site.name)), LINE_S + 0.3);
  }

  /** The Regent and her honour guard in the village square. */
  private stage(p: Proclamation) {
    const { x, z } = p.site;
    const g = regentFigure(this.terrain, x, z);
    this.scene.add(g);
    p.figure = g;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const home = new THREE.Vector3(x + Math.sin(a) * 4.5, 0, z + Math.cos(a) * 4.5);
      const e = new Enemy('enforcer', home, [home.clone()], a, this.variant++);
      e.aggro = false;
      e.squad = 13000;
      this.enemies.add(e);
      p.guards.push(e);
    }
  }

  // ---------------------------------------------------------------- the rest

  /** Chart markers: where the Regent will speak. */
  markers(): { x: number; z: number; ch: string }[] {
    const p = this.proclamation;
    return p && !p.done ? [{ x: p.site.x, z: p.site.z, ch: '!' }] : [];
  }

  /** One line for the HUD prompt while the Regent's proclamation waits. */
  objective(hero: THREE.Vector3): string {
    const p = this.proclamation;
    if (!p || p.done || p.line >= 0) return '';
    return `HEAR SOUMBA KANTÉ AT ${p.site.name} ${compass(hero, p.site.x, p.site.z)}`;
  }

  ledger(): string[] {
    if (!this.journal.length) return [];
    return ['THE STORY SO FAR', ...this.journal.map((j) => `  ${j}`)];
  }

  snapshot() {
    return {
      chapter: this.chapter,
      journal: [...this.journal],
      hands: this.handsFallen,
      keysSung: this.keysSung,
      proclamation: this.proclamation ? { site: this.proclamation.site.id, done: this.proclamation.done } : null,
    };
  }

  /** Restores quietly: no banners for chapters already read. */
  restore(s: Omit<ReturnType<Story['snapshot']>, 'keysSung'> & { keysSung?: number }, hero: THREE.Vector3) {
    this.chapter = s.chapter;
    this.journal.length = 0;
    this.journal.push(...s.journal);
    this.handsFallen = s.hands;
    this.keysSung = s.keysSung ?? this.quest.found;
    if (s.proclamation) {
      const [i, j] = s.proclamation.site.split(',').map(Number);
      const site = this.continent.siteInCell(i, j, (x, z) => this.terrain.riverDist(x, z));
      if (site) this.proclamation = { site, figure: null, guards: [], line: -1, lineT: 0, done: s.proclamation.done };
    } else if (this.chapter >= 3) this.proclaimNear(hero);
  }
}

/** Soumba Kanté on a low dais, in a tall gold wrap: seen from across a square. */
export function regentFigure(terrain: Terrain, x: number, z: number): THREE.Group {
  const g = new THREE.Group();
  const robe = glyphMaterial(MAT.cloth, { rim: 0.4 });
  const gold = glyphMaterial(MAT.accent, { rim: 0.3, emissive: 0.25 });
  const skin = glyphMaterial(MAT.skin, { rim: 0.3 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.62, 1.6, 10, 1, true).translate(0, 0.8, 0), robe);
  const sash = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.4, 0.22, 10).translate(0, 1.15, 0), gold);
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6).translate(0, 1.62, 0), robe);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 8, 6).translate(0, 2.05, 0), skin);
  const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.6, 8).translate(0, 2.45, 0), gold);
  const dais = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.6, 0.5, 8).translate(0, 0.25, 0), glyphMaterial(MAT.stone));
  for (const m of [body, sash, chest, head, wrap]) m.position.y += 0.5;
  g.add(dais, body, sash, chest, head, wrap);
  g.position.set(x, terrain.heightAt(x, z), z);
  g.scale.setScalar(1.12);
  return g;
}

function cap(s: string) {
  return s.toLowerCase().replace(/(^|[\s-])\S/g, (m) => m.toUpperCase());
}
