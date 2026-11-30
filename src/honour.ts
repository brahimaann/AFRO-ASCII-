import type { Enemy, Kind } from './enemies';
import type { CultureId, Value } from './procgen/cultures';

/**
 * The wanderer's Honour: what his deeds say about him, apart from how many he
 * has cut down (that is the director's heat).
 *
 * Every deed lands in two ledgers:
 *   - his own: Honour (Oneness) for deeds that hold the Confederation
 *     together, Brutality (Shadow) for deeds that tear at it;
 *   - the people whose land it happened on, so each people's regard for him
 *     is earned where they can see it.
 *
 * The council's Honour is NOT here: each council member earns their own by
 * their own deeds (see council.ts). Nothing the wanderer does moves it.
 */

export interface Deed {
  /** Seconds of game time when it happened. */
  t: number;
  text: string;
  honour: number;
  brutality: number;
  /** The people whose land it happened on. */
  people: CultureId;
}

export interface Regard {
  honour: number;
  brutality: number;
}

/** Deed values, in one place so they are easy to tune. */
export const DEEDS = {
  /** Breaking an extraction pylon gives a place its colour and music back. */
  pylon: 12,
  /** Winning a captain's standoff: an open duel, called and answered. */
  standoff: 6,
  /** Felling a fighter of the Iron Silence. */
  silence: 2,
  /** Felling an Iron Silence fighter who was busy with the Underworld: standing with the crew. */
  stoodWith: 3,
  /** Felling a hostile fighter inside a village: defending its people. */
  defended: 1,
  /** Brutality: cutting down an Underworld fighter who had not raised a hand to him. */
  struckFirst: 4,
} as const;

/** A village or town the hero can defend. */
export interface Place {
  x: number;
  z: number;
  r: number;
  name: string;
  culture: CultureId;
}

export class Honour {
  honour = 0;
  brutality = 0;
  readonly deeds: Deed[] = [];
  readonly regard = new Map<CultureId, Regard>();
  /** What the wanderer has put first in side deeds: one point per choice. */
  readonly values: Record<Value, number> = { Honour: 0, Kin: 0, Trade: 0, Faith: 0, Freedom: 0 };
  /** Called for every deed (HUD callouts). */
  onDeed: (d: Deed) => void = () => {};
  /** Enemies whose death has been judged. */
  private readonly judged = new WeakSet<Enemy>();
  /** Squads the hero has already been credited for standing with. */
  private readonly stood = new Set<number>();

  constructor(
    /** Which people's land (x, z) is. */
    private readonly cultureAt: (x: number, z: number) => CultureId,
    /** Settlements near (x, z), for "defended" deeds. */
    private readonly placesNear: (x: number, z: number) => Place[] = () => [],
  ) {}

  /** Honour minus Brutality, the number the HUD shows. */
  get standing() {
    return this.honour - this.brutality;
  }

  /** Oneness or Shadow, by which ledger is ahead. */
  get path(): 'ONENESS' | 'SHADOW' | 'UNSUNG' {
    if (this.honour === 0 && this.brutality === 0) return 'UNSUNG';
    return this.honour >= this.brutality ? 'ONENESS' : 'SHADOW';
  }

  regardOf(people: CultureId): Regard {
    let r = this.regard.get(people);
    if (!r) this.regard.set(people, (r = { honour: 0, brutality: 0 }));
    return r;
  }

  /** Records a deed at (x, z). */
  record(t: number, x: number, z: number, text: string, honour: number, brutality = 0): Deed {
    const people = this.cultureAt(x, z);
    const d: Deed = { t, text, honour, brutality, people };
    this.honour += honour;
    this.brutality += brutality;
    const r = this.regardOf(people);
    r.honour += honour;
    r.brutality += brutality;
    this.deeds.push(d);
    if (this.deeds.length > 200) this.deeds.shift();
    this.onDeed(d);
    return d;
  }

  /**
   * Judges every fighter the hero has felled since the last call. Kills by
   * rivals are not his deeds. Self-defence against the Underworld is neither
   * honourable nor brutal.
   */
  judgeKills(t: number, fighters: Enemy[], label: (k: Kind) => string) {
    for (const e of fighters) {
      if (e.alive || e.killedBy !== 'player' || this.judged.has(e)) continue;
      this.judged.add(e);
      const { x, z } = e.position;
      if (e.faction === 'silence') {
        if (e.rivalAtFirstBlow && e.rivalAtFirstBlow !== 'enforcer' && !this.stood.has(e.squad)) {
          // He took the crew's side against the Silence.
          this.stood.add(e.squad);
          this.record(t, x, z, `STOOD WITH THE ${label(e.rivalAtFirstBlow)}`, DEEDS.silence + DEEDS.stoodWith);
        } else {
          this.record(t, x, z, 'STRUCK THE SILENCE', DEEDS.silence);
        }
      } else if (e.struckUnprovoked && !e.truce) {
        this.record(t, x, z, 'STRUCK FIRST', 0, DEEDS.struckFirst);
        continue;
      }
      const place = this.placesNear(x, z).find((p) => Math.hypot(p.x - x, p.z - z) < p.r);
      if (place) this.record(t, x, z, `DEFENDED ${place.name}`, DEEDS.defended);
    }
  }

  /** Clears everything (new game). */
  reset() {
    this.honour = 0;
    this.brutality = 0;
    this.deeds.length = 0;
    this.regard.clear();
    for (const k of Object.keys(this.values) as Value[]) this.values[k] = 0;
    this.stood.clear();
  }
}
