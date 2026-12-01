import * as THREE from 'three';
import { rng } from '../procgen/buildingGrammar';
import { CULTURES, type CultureId, type Value } from '../procgen/cultures';
import type { Continent, SiteSpec } from '../procgen/continent';
import type { Terrain } from '../procgen/terrain';
import type { Colliders } from '../world';
import { MAT } from '../glyphs';
import { glyphMaterial } from '../sceneMaterial';
import { pushOut, separate } from '../collision';
import { Enemy, type EnemyManager } from '../enemies';
import type { Honour } from '../honour';
import type { Council } from '../council';
import { compass, type Quest } from '../quest';
import BIBLE from './bible.json';
import { DEEDS, type SideDeed, type DeedChoice } from './deeds';
import { VIGNETTES, type Vignette } from './vignettes';
import { faultLineFor } from './faultLines';
import type { Remembrance } from './memory';

/**
 * Townsfolk: the people of every village, from the NPC narrative bible.
 *
 * Each settlement gets a few residents, rolled from its seed: a name built by
 * that people's own naming grammar, and one of their village roles. Talk to
 * one ([E] or the TALK button) for
 *
 *   a greeting, weighted toward the values the people holds most,
 *   council gossip: the bible's lines, or what a council member really did,
 *   a rumour of a Balafon key, which marks a real key on the chart,
 *   and, from one resident per village, a side deed: a dilemma between two
 *   values, then a task (escort, ransom, or settling a feud on the spot).
 *
 * Out on the road, after a long walk away from any village, the wanderer
 * comes on a roadside fire: two travellers from different peoples, one of
 * the bible's twelve vignettes (vignettes.ts).
 */

interface Bible {
  male: string[];
  female: string[];
  unisex: string[];
  family: string[];
  titles: string[];
  roles: [string, string][];
  greet: [Value, string][];
  gossip: string[];
  rumours: string[];
}
const BOOK = BIBLE as unknown as Record<CultureId, Bible>;

export interface Folk {
  id: string;
  site: SiteSpec;
  name: string;
  role: string;
  roleDesc: string;
  pos: THREE.Vector3;
  root: THREE.Group;
  deed: SideDeed | null;
  heardRumour: boolean;
  /** A traveller at a roadside fire: which scene, and which of its two speakers. */
  road?: { v: Vignette; side: 0 | 1 };
  /** Who they are among, when not a people of the Confederation (the Zogos). */
  from?: string;
  /** Their side of the village's fault line. */
  side: 0 | 1;
}

/** A roadside fire and the two travellers at it. */
interface RoadCamp {
  v: Vignette;
  x: number;
  z: number;
  fire: THREE.Group;
}

interface ActiveDeed {
  deed: SideDeed;
  choice: DeedChoice;
  choiceIndex: 0 | 1;
  giver: Folk;
  site: SiteSpec;
  /** Escort: where to walk, and who walks along. */
  target?: SiteSpec;
  companion?: THREE.Group;
  /** Ransom: the camp and its guards; cleared means go back to the giver. */
  camp?: THREE.Vector3;
  guards?: Enemy[];
  cleared?: boolean;
}

const pick = <T,>(r: () => number, a: T[]) => a[Math.floor(r() * a.length) % a.length];
const cap = (s: string) => s.toLowerCase().replace(/(^|[\s-])\S/g, (m) => m.toUpperCase());

/** A name by each people's own grammar (bible section 1). Given names only from the banks; no famous pairs. */
export function folkName(people: CultureId, r: () => number): { name: string; female: boolean } {
  const b = BOOK[people];
  const roll = r();
  const female = roll < 0.45;
  const given = roll > 0.9 && b.unisex.length ? pick(r, b.unisex) : pick(r, female ? b.female : b.male);
  const fam = pick(r, b.family);
  switch (people) {
    case 'angola-janga':
      return { name: `${given} of ${fam}`, female };
    case 'asanteman-adinkra':
      return { name: `${given} of the ${fam} clan`, female };
    case 'aksum-lalibela':
      // Given name, then the father's given name; Ato or Wäyzero before it.
      return { name: `${female ? 'Wäyzero' : 'Ato'} ${given} ${pick(r, b.male.filter((m) => m !== given))}`, female };
    case 'kel-tagelmust':
      return { name: `${given} ${female ? 'welet' : 'ag'} ${pick(r, female ? b.female : b.male)} of the ${fam}`, female };
    case 'uswahilini-kaskazi':
      return { name: `${female ? 'Bibi' : 'Bwana'} ${given} ${fam}`, female };
    case 'malambo-chincha':
    case 'yanga-chica': {
      // Given name, then the father's and the mother's surnames.
      const first = pick(r, female ? b.female : b.male);
      return { name: `${first} ${fam} ${pick(r, b.family.filter((f) => f !== fam))}`, female };
    }
    case 'crossing-guilds': {
      // A plain given name and surname; one in ten also goes by a guild alias.
      const first = pick(r, female ? b.female : b.male);
      const alias = b.unisex.filter((u) => u !== fam);
      return { name: roll > 0.9 && alias.length ? `${first} "${pick(r, alias)}" ${fam}` : `${first} ${fam}`, female };
    }
    case 'janjira-habsha':
      // Siddi before the given name, then the fort or shrine town the family comes from.
      return { name: `Siddi ${pick(r, female ? b.female : b.male)} of ${fam}`, female };
    default:
      return { name: `${given} ${fam}`, female };
  }
}

/** Residents per settlement. */
const PER_VILLAGE = 4;
const PER_TOWN = 6;
/** Residents appear within this of the hero, and go beyond this. */
const SPAWN_R = 140;
const DROP_R = 200;
export const TALK_R = 3.4;
/** Metres walked between roadside fires, and how far from any village they burn. */
const ROAD_EVERY = 320;
const ROAD_CLEAR = 110;

export class Townsfolk {
  readonly folk = new Map<string, Folk>();
  /** Finished deeds by settlement id: which deed, which choice. */
  readonly done = new Map<string, { deed: number; choice: 0 | 1 }>();
  active: ActiveDeed | null = null;
  /** The Iron Silence's Heat where a village stands (heat.ts); 0 if unknown. */
  heatAt: (x: number, z: number) => number = () => 0;
  /** Roadside scenes the wanderer has sat through, by vignette id. */
  readonly roadSeen = new Set<number>();
  /** The remembered figures (folk/memory.ts), when wired. */
  memory: Remembrance | null = null;
  camp: RoadCamp | null = null;
  /** Metres walked since the last roadside fire. */
  walked = 0;
  private readonly lastHero = new THREE.Vector3(NaN, 0, 0);
  private readonly heading = new THREE.Vector3(0, 0, -1);
  private readonly flameMat = glyphMaterial(MAT.glow, { rim: 0.2 });
  private readonly logMat = glyphMaterial(MAT.wood, { rim: 0.2 });
  /** Called when the panel should say something. */
  onEvent: (text: string, seconds?: number) => void = () => {};
  private readonly robe = glyphMaterial(MAT.cloth, { rim: 0.35, side: THREE.DoubleSide, sway: 1 });
  private readonly skin = glyphMaterial(MAT.skin, { rim: 0.3 });
  private readonly wrap = glyphMaterial(MAT.accent, { rim: 0.25 });
  private readonly straw = glyphMaterial(MAT.straw, { rim: 0.2 });
  private readonly bodyGeo = new THREE.CylinderGeometry(0.22, 0.48, 1.35, 8, 2, true).translate(0, 0.68, 0);
  private readonly chestGeo = new THREE.SphereGeometry(0.27, 8, 6).translate(0, 1.42, 0);
  private readonly headGeo = new THREE.SphereGeometry(0.2, 8, 6).translate(0, 1.84, 0);
  private readonly wrapGeo = new THREE.CylinderGeometry(0.17, 0.21, 0.2, 8).translate(0, 1.98, 0);
  private readonly hatGeo = new THREE.ConeGeometry(0.42, 0.3, 9).translate(0, 2.05, 0);
  private nextVariant = 7000;
  private readonly tmp = new THREE.Vector3();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly continent: Continent,
    private readonly terrain: Terrain,
    private readonly colliders: Colliders,
    private readonly enemies: EnemyManager,
    private readonly honour: Honour,
    private readonly council: Council,
    private readonly quest: Quest,
  ) {}

  // ---------------------------------------------------------------- residents

  /** Brings residents in around settlements near the hero, and lets far ones go. */
  update(dt: number, t: number, hero: THREE.Vector3, sites: SiteSpec[]) {
    for (const s of sites) {
      if (Math.hypot(s.x - hero.x, s.z - hero.z) < SPAWN_R && !this.folk.has(`${s.id}#0`)) this.populate(s);
    }
    for (const [id, f] of this.folk) {
      if (Math.hypot(f.site.x - hero.x, f.site.z - hero.z) > DROP_R) {
        this.scene.remove(f.root);
        this.folk.delete(id);
      }
    }
    // Residents turn to face the wanderer when he comes close, and stand aside.
    for (const f of this.folk.values()) {
      if (!f.root.visible) continue;
      const dx = hero.x - f.pos.x;
      const dz = hero.z - f.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 9) {
        const want = Math.atan2(dx, dz);
        let diff = want - f.root.rotation.y;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        f.root.rotation.y += diff * Math.min(1, dt * 4);
      }
      if (d < 0.9) separate(hero, 0.5, f.pos, 0.4, true);
      f.root.position.y = f.pos.y + Math.sin(t * 1.7 + f.pos.x) * 0.02;
    }
    this.updateDeed(dt, hero);
    this.updateRoad(hero, sites, t);
  }

  private populate(s: SiteSpec) {
    const b = BOOK[s.culture];
    if (!b) return;
    const r = rng(s.seed * 7919 + 13);
    const n = s.kind === 'town' ? PER_TOWN : PER_VILLAGE;
    const deed = Townsfolk.deedFor(s);
    const roles = [...b.roles];
    for (let i = 0; i < n; i++) {
      const id = `${s.id}#${i}`;
      const { name } = folkName(s.culture, r);
      // The deed's asker holds the role the deed names; others draw from the bible.
      const isAsker = i === 0 && deed;
      const roleIdx = Math.floor(r() * roles.length);
      const [role, roleDesc] = isAsker ? [deed!.asker, b.roles.find(([n]) => n === deed!.asker)?.[1] ?? ''] : roles.splice(roleIdx, 1)[0] ?? pick(r, b.roles);
      const a = r() * Math.PI * 2;
      const rad = 7 + r() * 11;
      const pos = new THREE.Vector3(s.x + Math.cos(a) * rad, 0, s.z + Math.sin(a) * rad);
      pushOut(pos, 0.6, this.colliders);
      pos.y = this.terrain.heightAt(pos.x, pos.z);
      const root = this.figure(s.culture, r);
      root.position.copy(pos);
      root.rotation.y = r() * Math.PI * 2;
      this.scene.add(root);
      const f: Folk = { id, site: s, name, role, roleDesc, pos, root, deed: isAsker ? deed : null, heardRumour: false, side: (i % 2) as 0 | 1 };
      if (this.active?.giver.id === id) {
        // Out on an escort with the wanderer.
        root.visible = !this.active.companion;
        this.active.giver = f;
      }
      this.folk.set(id, f);
    }
  }



  // ---------------------------------------------------------------- fault lines

  /** Which side of the village's fault line a resident stands on, as a name. */
  sideOf(f: Folk): string | null {
    if (f.road) return null;
    const fl = faultLineFor(f.site.culture, f.site.seed);
    return fl ? (f.side === 0 ? fl.a : fl.b).name : null;
  }

  /** What a resident says of the quarrel that splits the village. */
  fault(f: Folk): string {
    const fl = faultLineFor(f.site.culture, f.site.seed);
    if (!fl) return 'We argue like any village. Nothing worth your time.';
    const mine = f.side === 0 ? fl.a : fl.b;
    const other = f.side === 0 ? fl.b : fl.a;
    if (this.done.has(f.site.id)) {
      return `${fl.title}. We were split, ${mine.name} and ${other.name}. Since you stood with this village, both sides sit at one fire. We still argue, but over the same pot.`;
    }
    const flare =
      this.heatAt(f.site.x, f.site.z) >= 65
        ? ' And with the Silence pressing this hard, it gets worse every day. People say things they cannot take back.'
        : '';
    return `${fl.title}. I stand with ${mine.name}. "${mine.says}" Ask ${other.name} and you will hear the other half.${flare}`;
  }

  // ---------------------------------------------------------------- road

  /** Counts the road walked; lights a roadside fire ahead once it is long enough. */
  private updateRoad(hero: THREE.Vector3, sites: SiteSpec[], t: number) {
    if (Number.isNaN(this.lastHero.x)) this.lastHero.copy(hero);
    const dx = hero.x - this.lastHero.x;
    const dz = hero.z - this.lastHero.z;
    const step = Math.hypot(dx, dz);
    // A teleport is not a walk.
    if (step > 0.01 && step < 4) {
      this.walked += step;
      this.heading.set(dx / step, 0, dz / step);
    }
    this.lastHero.copy(hero);
    const c = this.camp;
    if (c) {
      const fl = c.fire.children[c.fire.children.length - 1];
      fl.scale.y = 1 + Math.sin(t * 9) * 0.15 + Math.sin(t * 23) * 0.08;
      if (Math.hypot(c.x - hero.x, c.z - hero.z) > 190) this.douse();
      return;
    }
    if (this.walked < ROAD_EVERY || this.roadSeen.size >= VIGNETTES.length) return;
    if (sites.some((s) => Math.hypot(s.x - hero.x, s.z - hero.z) < ROAD_CLEAR)) return;
    this.lightFire(hero);
  }

  /**
   * Lights a roadside fire some way ahead of the wanderer, with the two
   * travellers of a scene he has not yet heard: one from the land he walks
   * in, when there is such a scene left. Returns the scene, or null if no
   * spot was clear.
   */
  lightFire(hero: THREE.Vector3, id?: number): Vignette | null {
    const left = VIGNETTES.filter((v) => !this.roadSeen.has(v.id) && (id === undefined || v.id === id));
    if (!left.length) return null;
    const here = this.continent.region(hero.x, hero.z).peoples[0][0];
    const local = left.filter((v) => v.a.people === here || v.b.people === here);
    const pool = local.length ? local : left;
    const v = pool[Math.floor(Math.random() * pool.length)];
    // Ahead on the way he is going, on dry, gentle ground.
    const base = Math.atan2(this.heading.x, this.heading.z);
    let spot: THREE.Vector3 | null = null;
    for (const off of [0, 0.4, -0.4, 0.8, -0.8, 1.4, -1.4, Math.PI]) {
      const p = new THREE.Vector3(hero.x + Math.sin(base + off) * 26, 0, hero.z + Math.cos(base + off) * 26);
      if (this.continent.isSea(p.x, p.z) || this.terrain.riverDist(p.x, p.z) < 10) continue;
      const hs = [-3, 3].flatMap((ox) => [-3, 3].map((oz) => this.terrain.heightAt(p.x + ox, p.z + oz)));
      if (Math.max(...hs) - Math.min(...hs) > 1.6) continue;
      const q = p.clone();
      pushOut(q, 2.5, this.colliders);
      if (q.distanceTo(p) > 0.01) continue;
      spot = p;
      break;
    }
    if (!spot) return null;
    spot.y = this.terrain.heightAt(spot.x, spot.z);
    const fire = new THREE.Group();
    for (let k = 0; k < 3; k++) {
      const log = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 1.1), this.logMat);
      log.rotation.y = (k * Math.PI) / 3;
      log.position.y = 0.1;
      fire.add(log);
    }
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.9, 7).translate(0, 0.45, 0), this.flameMat);
    flame.position.y = 0.12;
    fire.add(flame);
    fire.position.copy(spot);
    this.scene.add(fire);
    const seed = Math.floor(Math.random() * 1e6);
    const r = rng(seed);
    const fa = Math.random() * Math.PI * 2;
    for (const side of [0, 1] as const) {
      const tr = side === 0 ? v.a : v.b;
      const people: CultureId = tr.people === 'underworld' ? 'freemans-coast' : tr.people;
      const a = fa + side * Math.PI;
      const pos = new THREE.Vector3(spot.x + Math.sin(a) * 1.5, 0, spot.z + Math.cos(a) * 1.5);
      pos.y = this.terrain.heightAt(pos.x, pos.z);
      const root = this.figure(people, r);
      root.position.copy(pos);
      root.rotation.y = a + Math.PI;
      this.scene.add(root);
      const site: SiteSpec = { id: `road${v.id}`, x: spot.x, z: spot.z, culture: people, kind: 'village', name: 'A ROADSIDE FIRE', seed, rot: 0 };
      const id = `road${v.id}#${side}`;
      this.folk.set(id, {
        id,
        site,
        name: folkName(people, r).name,
        role: tr.role,
        roleDesc: '',
        pos,
        root,
        deed: null,
        heardRumour: false,
        road: { v, side },
        side,
        from: tr.people === 'underworld' ? 'the Zogos of the city underworld' : undefined,
      });
    }
    this.camp = { v, x: spot.x, z: spot.z, fire };
    this.walked = 0;
    this.onEvent(`A FIRE BY THE ROAD &middot; TWO TRAVELLERS ${compass(hero, spot.x, spot.z)}`, 3);
    return v;
  }

  /** Puts out the roadside fire; its travellers go on their way. */
  private douse() {
    const c = this.camp;
    if (!c) return;
    this.scene.remove(c.fire);
    for (const side of [0, 1]) {
      const id = `road${c.v.id}#${side}`;
      const f = this.folk.get(id);
      if (f) this.scene.remove(f.root);
      this.folk.delete(id);
    }
    this.camp = null;
  }

  /** The two travellers at the fire, in speaking order. */
  /** Whom a resident remembers: one of their people's figures, or a mirror across the sea. */
  remembers(f: Folk): string {
    if (!this.memory) return '';
    const people = f.road ? this.continent.culture(f.pos.x, f.pos.z) : f.site.culture;
    let h = 0;
    for (const ch of f.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return this.memory.speak(people, h);
  }

  travellers(v: Vignette): [Folk | undefined, Folk | undefined] {
    return [this.folk.get(`road${v.id}#0`), this.folk.get(`road${v.id}#1`)];
  }

  /**
   * The end of a roadside scene. Sitting with them: a little Honour and the
   * value they share. Asking about the keys: a lead to the nearest unknown key.
   */
  roadEnd(f: Folk, choice: 'sit' | 'lead', hero: THREE.Vector3): string {
    const v = f.road!.v;
    this.roadSeen.add(v.id);
    if (choice === 'lead') return this.rumour(f, hero);
    this.honour.record(performance.now() / 1000, f.pos.x, f.pos.z, `ROADSIDE FIRE: ${v.title.toUpperCase()}`, 4);
    this.honour.values[v.value] += 1;
    this.onEvent(`${v.value.toUpperCase()} &middot; ${v.learned.toUpperCase()}`, 3);
    return `You sit with them until the fire burns low. ${v.learned}`;
  }

  /** The side deed a settlement's first resident carries (one per settlement, by its seed). */
  static deedFor(s: SiteSpec): SideDeed | null {
    const pool = DEEDS.filter((d) => d.people === s.culture);
    return pool.length ? pool[Math.floor(rng(s.seed * 104729 + 3)() * pool.length)] : null;
  }

  /** A robed figure with a headwrap or a brimmed hat, in the people's accent. */
  private figure(people: CultureId, r: () => number) {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(this.bodyGeo, this.robe));
    g.add(new THREE.Mesh(this.chestGeo, this.robe));
    g.add(new THREE.Mesh(this.headGeo, this.skin));
    const hat = people === 'freemans-coast' || people === 'bioho-choco' || people === 'angola-janga' ? r() < 0.5 : r() < 0.15;
    g.add(new THREE.Mesh(hat ? this.hatGeo : this.wrapGeo, hat ? this.straw : this.wrap));
    g.scale.setScalar(0.92 + r() * 0.14);
    return g;
  }

  /** The resident within talking reach of (x, z), nearest first. */
  nearest(hero: THREE.Vector3): Folk | null {
    let best: Folk | null = null;
    let bd = TALK_R;
    for (const f of this.folk.values()) {
      if (!f.root.visible) continue;
      const d = Math.hypot(f.pos.x - hero.x, f.pos.z - hero.z);
      if (d < bd) {
        bd = d;
        best = f;
      }
    }
    return best;
  }

  // ---------------------------------------------------------------- talk

  /** A greeting, weighted toward the values this people holds most. */
  greeting(f: Folk, r = Math.random): string {
    const b = BOOK[f.site.culture];
    const v = CULTURES[f.site.culture].values;
    const w = (x: Value) => (v.primary.includes(x) ? 3 : v.high.includes(x) ? 1.5 : 0.6);
    const total = b.greet.reduce((n, [x]) => n + w(x), 0);
    let k = r() * total;
    for (const [x, line] of b.greet) {
      k -= w(x);
      if (k <= 0) return line;
    }
    return b.greet[0][1];
  }

  /** Council gossip: half the bible's talk, half what the council really did lately. */
  gossip(f: Folk, r = Math.random): string {
    const recent = this.council.chronicle.slice(-8);
    if (recent.length && r() < 0.5) {
      const d = pick(r, recent);
      const s = this.council.seat(d.people);
      const word = d.honour >= 0 ? 'Good for them.' : 'Shame on that seat.';
      return `Word from Kumbi-Sankore: the ${s.title} ${s.name} of ${cap(CULTURES[d.people].name)} ${d.text}. ${word}`;
    }
    return pick(r, BOOK[f.site.culture].gossip);
  }

  /**
   * A rumour of a key. It names a real key the wanderer does not yet know,
   * the nearest such, and marks it on the chart.
   */
  rumour(f: Folk, hero: THREE.Vector3, r = Math.random): string {
    if (f.heardRumour) return 'I have told you all I know. The road will tell you the rest.';
    const unknown = this.quest.keys.filter((k) => !k.known && !k.taken).sort((a, b) => Math.hypot(a.x - hero.x, a.z - hero.z) - Math.hypot(b.x - hero.x, b.z - hero.z));
    f.heardRumour = true;
    const k = unknown[0];
    if (!k) {
      const open = this.quest.nextKey(hero.x, hero.z);
      return open
        ? `Everyone speaks of the key near ${cap(open.site.name)}. It lies ${compass(hero, open.x, open.z)} of here.`
        : 'The seven keys? The griots say the Balafon is already whole, or soon will be.';
    }
    k.known = true;
    this.onEvent(`A KEY OF THE GREAT BALAFON &middot; NEAR ${k.site.name}`, 2.5);
    const tale = pick(r, BOOK[k.people].rumours);
    return `Traders from ${cap(CULTURES[k.people].name)} tell it like this: "${tale}" They mean the shrine by ${cap(k.site.name)}, ${compass(hero, k.x, k.z)} of here.`;
  }

  // ---------------------------------------------------------------- deeds

  /** What the asker says about their deed now: its offer, its progress, or its memory. */
  deedState(f: Folk): 'offer' | 'mine' | 'busy' | 'done' | 'none' {
    if (!f.deed) return 'none';
    if (this.done.has(f.site.id)) return 'done';
    if (this.active) return this.active.giver.id === f.id ? 'mine' : 'busy';
    return 'offer';
  }

  /** Takes on the deed with one of its two choices. Feuds end at once; returns the closing text if so. */
  accept(f: Folk, choiceIndex: 0 | 1, hero: THREE.Vector3): string | null {
    const deed = f.deed!;
    const choice = choiceIndex === 0 ? deed.a : deed.b;
    this.active = { deed, choice, choiceIndex, giver: f, site: f.site };
    if (deed.kind === 'feud') return this.complete();
    if (deed.kind === 'escort') {
      const far = this.continent
        .sitesNear(f.site.x, f.site.z, 520, (x, z) => this.terrain.riverDist(x, z))
        .filter((s) => s.id !== f.site.id && Math.hypot(s.x - f.site.x, s.z - f.site.z) > 110)
        .sort((a, b) => Math.hypot(a.x - f.site.x, a.z - f.site.z) - Math.hypot(b.x - f.site.x, b.z - f.site.z));
      const target = far[0];
      if (!target) return this.complete();
      this.active.target = target;
      // The asker walks with the wanderer.
      f.root.visible = false;
      const c = f.root.clone();
      c.visible = true;
      c.position.copy(hero).add(this.tmp.set(1.5, 0, 1.5));
      this.scene.add(c);
      this.active.companion = c;
      this.onEvent(`DEED &middot; ${deed.title.toUpperCase()} &middot; WALK ${f.name.toUpperCase()} TO ${target.name}`, 3);
    } else {
      // The camp stands on open ground a little way out of the village.
      const camp = new THREE.Vector3();
      for (let k = 0; k < 12; k++) {
        const a = Math.atan2(f.site.z, f.site.x) + 0.9 + k * 0.55;
        camp.set(f.site.x + Math.cos(a) * 62, 0, f.site.z + Math.sin(a) * 62);
        if (!this.continent.isSea(camp.x, camp.z) && this.terrain.riverDist(camp.x, camp.z) > 10) break;
      }
      this.active.camp = camp;
      this.active.guards = this.guards(camp, 3);
      this.onEvent(`DEED &middot; ${deed.title.toUpperCase()} &middot; CLEAR THE CAMP ${compass(hero, camp.x, camp.z)}`, 3);
    }
    return null;
  }

  private guards(at: THREE.Vector3, n: number) {
    const out: Enemy[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const home = new THREE.Vector3(at.x + Math.sin(a) * 3.5, 0, at.z + Math.cos(a) * 3.5);
      const loop = [0, 1, 2, 3].map((q) => {
        const b = a + q * (Math.PI / 2);
        return new THREE.Vector3(at.x + Math.sin(b) * 6, 0, at.z + Math.cos(b) * 6);
      });
      const e = new Enemy('enforcer', home, loop, a, this.nextVariant++);
      e.aggro = false;
      e.squad = 7000 + this.nextVariant;
      this.enemies.add(e);
      out.push(e);
    }
    return out;
  }

  private updateDeed(dt: number, hero: THREE.Vector3) {
    const a = this.active;
    if (!a) return;
    if (a.companion) {
      // Walks a step behind; catches up if left far behind.
      const c = a.companion.position;
      const d = Math.hypot(hero.x - c.x, hero.z - c.z);
      if (d > 45) c.set(hero.x + 2, 0, hero.z + 2);
      else if (d > 2.4) {
        const step = Math.min(d - 2.4, (d > 8 ? 11 : 6.5) * dt);
        c.x += ((hero.x - c.x) / d) * step;
        c.z += ((hero.z - c.z) / d) * step;
        a.companion.rotation.y = Math.atan2(hero.x - c.x, hero.z - c.z);
      }
      pushOut(c, 0.45, this.colliders);
      c.y = this.terrain.heightAt(c.x, c.z);
      if (a.target && Math.hypot(hero.x - a.target.x, hero.z - a.target.z) < 30) {
        const text = this.complete();
        this.onEvent(`${a.deed.title.toUpperCase()} &middot; ${text}`, 4);
      }
    }
    if (a.guards && !a.cleared && a.guards.every((g) => !g.alive)) {
      a.cleared = true;
      this.onEvent(`THE CAMP IS CLEARED &middot; RETURN TO ${a.giver.name.toUpperCase()} AT ${a.site.name}`, 3);
    }
  }

  /** Ransom: back with the asker after the camp fell. */
  canHandIn(f: Folk) {
    return !!this.active && this.active.giver.id === f.id && !!this.active.cleared;
  }

  /** Ends the active deed: Honour, the choice's value, the people's regard. Returns how it ended. */
  complete(): string {
    const a = this.active!;
    const v = CULTURES[a.site.culture].values;
    // A choice the people holds dear counts for more with them.
    const honour = 10 + (v.primary.includes(a.choice.value) ? 4 : 0);
    this.honour.record(performance.now() / 1000, a.site.x, a.site.z, `DEED: ${a.deed.title.toUpperCase()} &middot; ${a.choice.value.toUpperCase()}`, honour);
    this.honour.values[a.choice.value] += 1;
    this.done.set(a.site.id, { deed: a.deed.id, choice: a.choiceIndex });
    if (a.companion) this.scene.remove(a.companion);
    const giver = this.folk.get(a.giver.id);
    if (giver) giver.root.visible = true;
    this.active = null;
    return a.choice.done;
  }

  /** Chart markers: the escort's goal, the ransom camp. */
  markers(): { x: number; z: number; ch: string }[] {
    const fire = this.camp && !this.roadSeen.has(this.camp.v.id) ? [{ x: this.camp.x, z: this.camp.z, ch: '*' }] : [];
    return [...fire, ...this.deedMarkers()];
  }

  private deedMarkers(): { x: number; z: number; ch: string }[] {
    const a = this.active;
    if (!a) return [];
    if (a.target) return [{ x: a.target.x, z: a.target.z, ch: '!' }];
    if (a.camp && !a.cleared) return [{ x: a.camp.x, z: a.camp.z, ch: '!' }];
    return [{ x: a.site.x, z: a.site.z, ch: '!' }];
  }

  /** One line for the HUD while a deed is under way. */
  objective(hero: THREE.Vector3): string {
    const a = this.active;
    if (!a) return '';
    if (a.target) return `${a.deed.title.toUpperCase()} &middot; ${a.target.name} ${compass(hero, a.target.x, a.target.z)}`;
    if (a.camp && !a.cleared) return `${a.deed.title.toUpperCase()} &middot; CAMP ${compass(hero, a.camp.x, a.camp.z)}`;
    return `${a.deed.title.toUpperCase()} &middot; RETURN TO ${a.site.name} ${compass(hero, a.site.x, a.site.z)}`;
  }

  /** Deeds for the ledger. */
  ledger(): string[] {
    const rows: string[] = [];
    if (this.active) rows.push(`DEED UNDER WAY: ${this.active.deed.title} (${this.active.choice.value})`);
    if (this.done.size) {
      rows.push('DEEDS DONE');
      for (const [, d] of this.done) {
        const deed = DEEDS.find((x) => x.id === d.deed);
        if (deed) rows.push(`  ${deed.title.padEnd(30)} ${(d.choice === 0 ? deed.a : deed.b).value}`);
      }
    }
    if (this.roadSeen.size) rows.push(`ROADSIDE FIRES SHARED: ${this.roadSeen.size} of ${VIGNETTES.length}`);
    return rows;
  }
}
