import { rng } from './procgen/buildingGrammar';
import { CULTURES, type CultureId, type Value } from './procgen/cultures';

/**
 * The Confederation council at Kumbi-Sankore.
 *
 * Every people of the Confederation sits one member on the council. Each
 * member's Honour is earned by THEIR OWN deeds, never by the wanderer's: as
 * the game runs, members keep acting in their lands (upholding the Manden
 * Charter, sheltering refugees, or taking Iron Silence money), and word of it
 * reaches the capital. Whose member holds the most Honour, that people heads
 * the council. The headship can change hands at any time.
 *
 * Everything is rolled from the world seed, so a seed replays the same
 * council and the same chronicle.
 */

export interface CouncilDeed {
  t: number;
  people: CultureId;
  /** Past-tense sentence, after the member's name. */
  text: string;
  honour: number;
}

export interface Seat {
  people: CultureId;
  name: string;
  /** The people's own word for the seat. */
  title: string;
  honour: number;
  /** 0..1: how likely their next deed holds to the Charter. */
  integrity: number;
}

interface DeedDef {
  value: Value | 'any';
  text: string;
  honour: number;
}

/** Deeds that hold the Confederation together, tagged by the value they serve. */
const GOOD: DeedDef[] = [
  { value: 'Honour', text: 'upheld the Manden Charter against a usurper’s claim', honour: 6 },
  { value: 'Honour', text: 'kept an oath sworn to a rival people', honour: 5 },
  { value: 'Kin', text: 'took in families fleeing a drained town', honour: 5 },
  { value: 'Kin', text: 'ransomed kin carried off by the Sea People', honour: 6 },
  { value: 'Trade', text: 'opened the granaries at a fair price in the dry season', honour: 4 },
  { value: 'Trade', text: 'refused a Collaborator broker’s gold', honour: 5 },
  { value: 'Faith', text: 'restored a shrine the Iron Silence had silenced', honour: 5 },
  { value: 'Faith', text: 'gave sanctuary to a hunted griot', honour: 6 },
  { value: 'Freedom', text: 'turned the invaders’ pylon-builders away at the border', honour: 7 },
  { value: 'Freedom', text: 'freed captives held in an Iron Silence hold', honour: 6 },
  { value: 'any', text: 'sent levies to guard the river fords', honour: 3 },
  { value: 'any', text: 'settled a feud between two towns without blood', honour: 4 },
];

/** Deeds that eat at it. */
const BAD: DeedDef[] = [
  { value: 'Honour', text: 'broke an oath sworn before the council', honour: -6 },
  { value: 'Kin', text: 'gave their own kin the best land and the rest the levies', honour: -5 },
  { value: 'Trade', text: 'sold passage to a Collaborator convoy', honour: -6 },
  { value: 'Trade', text: 'hoarded grain while their towns went hungry', honour: -5 },
  { value: 'Faith', text: 'silenced a griot who sang of their debts', honour: -9 },
  { value: 'Freedom', text: 'seized farmland for Iron Silence levies', honour: -7 },
  { value: 'any', text: 'took Iron Silence protection money', honour: -8 },
  { value: 'any', text: 'let an extraction pylon rise on their land', honour: -7 },
];

/**
 * The Marshal of the Confederation's host: a general who sits on the council
 * without a people's seat, so never heads it. His public deeds are all
 * spotless. He is Hudas, and nobody knows it until the Solar Spire.
 */
export interface Marshal {
  name: string;
  /** The people he was born to (any people can fall). */
  people: CultureId;
  honour: number;
  unmasked: boolean;
}

/** Hudas is a man: the Marshal's name is drawn from these given names. */
const MEN = new Set('Fakoli Mamadi Siriman Nare Balla Tiramakan Moussa Ezekiel Solomon Isaiah Augustus Moses Lucius Wilfrid Josue Kwaku Quamina Jean-Baptiste Sabino Domingos Ambrosio Benedito Wilson Aurelio Faustino Adeyemi Osagie Babatunde Omoregie Ekundayo Osaro Kwame Kofi Yaw Kwabena Bakari Hamisi Juma Omari Shabani Abebe Dawit Yonas Haile Berhanu Tendai Farai Natakamani Ghali Akli Amastan Intalla Amador Teodoro Porfirio Ceferino Abelardo Baltazar Gaspar Isidro Melquiades Efrain Josiah Cato Bartholomew Scipio Siddi Bilal Kasim Jamal Rahim'.split(' '));

const MARSHAL_DEEDS = [
  'led the host against an Iron Silence hold',
  'escorted refugees across the Dune Sea',
  'hanged a Collaborator broker in the square at Kumbi-Sankore',
  'swore the host anew to the Manden Charter',
  'sent his own guard to protect a griot school',
  'opened the host\u2019s granaries to a drained town',
];

/** Seconds of game time between one council deed and the next (rolled within). */
const DEED_EVERY: [number, number] = [45, 90];
const FOUNDING_DEEDS = 3;

export class Council {
  readonly seats: Seat[];
  readonly chronicle: CouncilDeed[] = [];
  readonly marshal: Marshal;
  /** Public deeds of the Marshal, for the ledger. */
  readonly marshalDeeds: { t: number; text: string }[] = [];
  /** The people heading the council now. */
  head: CultureId;
  /** Called when a council member acts (HUD rumours). */
  onDeed: (d: CouncilDeed, seat: Seat) => void = () => {};
  /** Called when the headship passes to another people. */
  onHead: (now: Seat, before: Seat) => void = () => {};
  private readonly rand: () => number;
  private nextDeed: number;
  private clock = 0;

  constructor(seed: number, peoples: CultureId[] = Object.keys(CULTURES) as CultureId[]) {
    this.rand = rng(seed * 4093 + 71);
    this.seats = peoples.map((p, i) => {
      const r = rng(seed * 613 + i * 97 + 5);
      return {
        people: p,
        name: CULTURES[p].personName(r),
        title: CULTURES[p].seat,
        honour: 40 + Math.floor(r() * 20),
        integrity: 0.45 + r() * 0.45,
      };
    });
    const mr = rng(seed * 977 + 31);
    const born = peoples[Math.floor(mr() * peoples.length)];
    let name = CULTURES[born].personName(mr);
    for (let k = 0; k < 60 && !MEN.has(name.split(' ')[0]); k++) name = CULTURES[born].personName(mr);
    this.marshal = { name, people: born, honour: 78 + Math.floor(mr() * 10), unmasked: false };
    // A short past before the wanderer arrives.
    for (let k = 0; k < FOUNDING_DEEDS; k++) for (const s of this.seats) this.act(s, 0, true);
    this.head = this.leader().people;
    this.nextDeed = this.roll();
  }

  seat(p: CultureId): Seat {
    return this.seats.find((s) => s.people === p)!;
  }

  /** Highest Honour first; ties go to the seat listed first. */
  ranked(): Seat[] {
    return [...this.seats].sort((a, b) => b.honour - a.honour || this.seats.indexOf(a) - this.seats.indexOf(b));
  }

  leader(): Seat {
    return this.ranked()[0];
  }

  /** Advances the council's own life by dt seconds of game time. */
  update(dt: number) {
    this.clock += dt;
    while (this.clock >= this.nextDeed) {
      const k = Math.floor(this.rand() * (this.seats.length + 1));
      if (k === this.seats.length) this.marshalActs(this.nextDeed);
      else this.act(this.seats[k], this.nextDeed);
      this.nextDeed += this.roll();
    }
  }

  /** Game seconds the council has lived (saved, then replayed on load). */
  get time() {
    return this.clock;
  }

  /**
   * Replays the council's life up to game time t, quietly. The council is
   * rolled only from the seed and the clock, so this rebuilds exactly the
   * council a save left behind.
   */
  replay(t: number) {
    const { onDeed, onHead } = this;
    this.onDeed = () => {};
    this.onHead = () => {};
    this.update(Math.max(0, t - this.clock));
    this.onDeed = onDeed;
    this.onHead = onHead;
  }

  /** Runs n deeds at once (tests, debugging). */
  advance(n: number) {
    for (let k = 0; k < n; k++) this.update(this.nextDeed - this.clock + 1e-6);
  }

  /** The Marshal's public face: only spotless deeds reach the capital. */
  private marshalActs(t: number) {
    if (this.marshal.unmasked) return;
    const text = MARSHAL_DEEDS[Math.floor(this.rand() * MARSHAL_DEEDS.length)];
    this.marshal.honour = Math.min(100, this.marshal.honour + 2);
    this.marshalDeeds.push({ t, text });
    if (this.marshalDeeds.length > 20) this.marshalDeeds.shift();
  }

  /** The Solar Spire: the Marshal is Hudas. His Honour was never real. */
  unmask() {
    this.marshal.unmasked = true;
    this.marshal.honour = 0;
  }

  private roll() {
    return DEED_EVERY[0] + this.rand() * (DEED_EVERY[1] - DEED_EVERY[0]);
  }

  /** One deed by one member, picked by their integrity and their people's values. */
  private act(s: Seat, t: number, founding = false) {
    const good = this.rand() < s.integrity;
    const values = CULTURES[s.people].values;
    const weight = (d: DeedDef) => (d.value === 'any' ? 1 : values.primary.includes(d.value) ? 3 : values.high.includes(d.value) ? 1.5 : 0.5);
    const pool = good ? GOOD : BAD;
    const total = pool.reduce((n, d) => n + weight(d), 0);
    let r = this.rand() * total;
    let def = pool[pool.length - 1];
    for (const d of pool) {
      r -= weight(d);
      if (r <= 0) {
        def = d;
        break;
      }
    }
    // Praise counts for less the higher a name already stands; a fall from
    // high up is felt more.
    const delta = Math.round(good ? def.honour * (1.2 - s.honour / 100) : def.honour * (0.6 + s.honour / 100));
    s.honour = Math.max(0, Math.min(100, s.honour + delta));
    // A member's character drifts with what they do, and with the times.
    s.integrity = Math.max(0.2, Math.min(0.92, s.integrity + (good ? 0.005 : -0.02) + (this.rand() - 0.5) * 0.04));
    const d: CouncilDeed = { t, people: s.people, text: def.text, honour: delta };
    this.chronicle.push(d);
    if (this.chronicle.length > 120) this.chronicle.shift();
    if (founding) return;
    this.onDeed(d, s);
    const lead = this.leader();
    if (lead.people !== this.head) {
      const before = this.seat(this.head);
      this.head = lead.people;
      this.onHead(lead, before);
    }
  }
}
