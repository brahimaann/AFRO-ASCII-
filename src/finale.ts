import * as THREE from 'three';
import { Enemy, type EnemyManager } from './enemies';
import type { Terrain } from './procgen/terrain';
import type { Council } from './council';
import { SPIRE, type Quest } from './quest';
import { regentFigure, type Story } from './story';

/**
 * The finale at the Solar Spire: the Marshal comes for the keys, and he is
 * Hudas. It pays off what the wanderer learned on the way.
 *
 *   arrival   the Marshal walks up and speaks; the confessions and the
 *             letters answer him; he is named Hudas. Each Hand of the
 *             Regent who confessed cost him: he starts the duel weaker.
 *   duel      a captain's fight, far harder to break.
 *   regent    at about 60% of his life Soumba Kanté rides in with her guard.
 *   witness   at about 30% the council's riders crest the ridge. The
 *             Marshal never fights where the council can see: his guard
 *             breaks faster and he swings wild. The Regent yields.
 *   done      Hudas falls; quest.onVictory plays the griot's song.
 *
 * Striking him or calling a standoff during his speech cuts it short.
 */

type Stage = 'none' | 'arrival' | 'duel' | 'regent' | 'witness' | 'done';

const LINE_S = 4.2;
/** Life each confession costs him, and the most it can. */
const PER_CONFESSION = 25;
const MAX_CUT = 150;
const REGENT_AT = 0.62;
const WITNESS_AT = 0.3;

export class Finale {
  stage: Stage = 'none';
  /** Life the confessions cut from him at the reveal. */
  cut = 0;
  regentGuards: Enemy[] = [];
  private lines: [string, string][] = [];
  private line = -1;
  private lineT = 0;
  private regent: THREE.Group | null = null;
  private variant = 14000;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly terrain: Terrain,
    private readonly enemies: EnemyManager,
    private readonly quest: Quest,
    private readonly story: Story,
    private readonly council: Council,
  ) {
    quest.onArrive = () => this.begin();
  }

  private banner(head: string, text: string, s: number) {
    this.story.onBanner(head, text, s);
  }

  /** The wanderer reaches the Spire with every key. */
  begin() {
    this.quest.unmask(true);
    const h = this.quest.hudas!;
    const name = this.council.marshal.name.toUpperCase();
    h.a = { ...h.a, label: `MARSHAL ${name}` };
    this.stage = 'arrival';
    const hands = this.story.handsFallen;
    const heard = !!this.story.proclamation?.done;
    this.lines = [
      [`MARSHAL ${name}`, 'You carried them home. Seven keys, through every land. The council will sleep easier with them in the host’s keeping.'],
      hands
        ? ['WHAT THE HANDS CONFESSED', `${hands === 1 ? 'One Hand' : `${hands} Hands`} of the Regent named the coin of the host and a man in its colours. The last letter from Hudas is in the Marshal’s own hand.`]
        : ['THE LAST LETTER', 'The last letter from Hudas is in a hand you have seen on the council’s proclamations: the Marshal’s.'],
      ...(heard ? [[`MARSHAL ${name}`, 'Soumba speaks too freely. She told you her patron would thank you for carrying the bronze. I do.'] as [string, string]] : []),
      [`MARSHAL ${name}`, 'The Confederation was dying of its own quarrels. I only sold it a cure. Give me the keys.'],
    ];
    this.line = 0;
    this.lineT = 0;
    this.speak();
  }

  private speak() {
    const [who, text] = this.lines[this.line];
    this.banner(who, text, LINE_S + 0.3);
  }

  /** He is Hudas: the duel begins, weakened by every confession heard. */
  private reveal() {
    const h = this.quest.hudas!;
    this.line = -1;
    this.stage = 'duel';
    h.a = { ...h.a, label: 'HUDAS' };
    const hands = this.story.handsFallen;
    this.cut = Math.min(MAX_CUT, hands * PER_CONFESSION);
    h.hp = Math.min(h.hp, h.a.hp - this.cut);
    const why = hands ? ` Every confession you carried is a crack in his guard (life -${this.cut}).` : '';
    this.banner('HE IS HUDAS', `The Marshal draws on you.${why}`, 6);
    this.quest.onEvent(`HUDAS &middot; [E] STANDOFF`, 3);
    this.story.journal.push(`AT THE SOLAR SPIRE: Marshal ${this.council.marshal.name} came for the keys. He is Hudas.`);
  }

  update(dt: number, hero: THREE.Vector3) {
    const h = this.quest.hudas;
    if (this.stage === 'none' || this.stage === 'done' || !h) return;
    if (this.regent) this.regent.rotation.y = Math.atan2(hero.x - this.regent.position.x, hero.z - this.regent.position.z);
    if (this.stage === 'arrival') {
      // A blow or a standoff cuts the speech short.
      if (h.hp < h.a.hp || this.enemies.standoff.captain === h) {
        this.reveal();
        return;
      }
      this.lineT += dt;
      if (this.lineT < LINE_S) return;
      this.lineT = 0;
      if (++this.line < this.lines.length) this.speak();
      else this.reveal();
      return;
    }
    if (!h.alive) {
      this.end();
      return;
    }
    const k = h.hp / h.a.hp;
    if (this.stage === 'duel' && k <= REGENT_AT) this.regentArrives(hero);
    else if (this.stage === 'regent' && k <= WITNESS_AT) this.witness();
  }

  private regentArrives(hero: THREE.Vector3) {
    this.stage = 'regent';
    const x = SPIRE.x - 12;
    const z = SPIRE.y + 16;
    this.regent = regentFigure(this.terrain, x, z);
    this.scene.add(this.regent);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const home = new THREE.Vector3(x + Math.sin(a) * 3, 0, z + Math.cos(a) * 3);
      const e = new Enemy('enforcer', home, [home.clone(), hero.clone().setY(0)], a, this.variant++);
      e.aggro = true;
      e.squad = 14000;
      this.enemies.add(e);
      this.regentGuards.push(e);
    }
    const heard = !!this.story.proclamation?.done;
    this.banner('SOUMBA KANTÉ RIDES IN', heard ? '“I told you he would thank you. Guard! The Marshal does not fall here!”' : '“Guard! The Marshal does not fall here!” The Regent’s own guard closes on you.', 5);
  }

  private witness() {
    this.stage = 'witness';
    const h = this.quest.hudas!;
    // Seen by the council, he fights like a cornered man: hits harder, swings
    // sooner, and his guard breaks twice as fast.
    h.a = { ...h.a, posture: Math.round(h.a.posture * 0.5), damage: h.a.damage + 4, cooldown: [0.8, 1.2] };
    if (this.regent) {
      this.scene.remove(this.regent);
      this.regent = null;
    }
    for (const g of this.regentGuards) if (g.alive && !g.engaged) this.enemies.remove(g);
    this.banner('THE COUNCIL SEES', 'Riders from Kumbi-Sankore crest the ridge with the council’s griots. The Marshal never fights where the council can see: his guard is breaking. Soumba Kanté lays down her seal.', 6);
    this.story.journal.push('THE COUNCIL SAW: riders from Kumbi-Sankore watched the Marshal fight. Soumba Kanté laid down the Regent’s seal.');
  }

  private end() {
    this.stage = 'done';
    if (this.regent) {
      this.scene.remove(this.regent);
      this.regent = null;
    }
    this.story.journal.push('HUDAS FELL at the Solar Spire, and the Great Balafon sang again.');
  }

  /** A restored game starts the finale over when the wanderer returns. */
  reset() {
    this.stage = 'none';
    this.line = -1;
    this.regentGuards = [];
    if (this.regent) this.scene.remove(this.regent);
    this.regent = null;
  }
}
