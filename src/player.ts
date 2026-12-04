import * as THREE from 'three';
import type { Colliders } from './world';
import { pushOut } from './collision';
import { buildHeroRig, type HeroRig } from './anim/heroRig';
import { Animator, type AnimState } from './anim/animator';

/** Clip name prefix for each stance's swings: kora_1, kora_2, djembe_1, drum_1... */
const STANCE_CLIP: Record<Stance, string> = { kora: 'kora', djembe: 'djembe', talking_drum: 'drum', masenqo: 'drum' };

/**
 * The hero: a griot-sentinel whose name was taken from him (the player names
 * him). Built from simple shapes for now, scaled up so the silhouette reads:
 * a wide conical Fulani hat, a flowing boubou with a swaying hem, and the
 * glowing Ngoni-Blade held out on a diagonal, away from the body.
 */
export type Stance = 'djembe' | 'talking_drum' | 'kora' | 'masenqo';
export type PlayerState = 'idle' | 'move' | 'dash' | 'attack' | 'parry' | 'stagger' | 'dead';

export const MAX_HP = 100;
export const MAX_NYAMA = 100;

/** One swing of a stance's chain. Times are in seconds, arc in radians. */
interface SwingDef {
  windup: number;
  active: number;
  recover: number;
  arc: number;
  range: number;
  damage: number;
  posture: number;
  /** Forward step taken during the windup. */
  step: number;
  /** Roll of the slash ribbon about the facing axis. */
  tilt: number;
}

const deg = THREE.MathUtils.degToRad;

/**
 * Kora: quick three-hit chain with a step per swing. Djembe: heavy, wide,
 * slow, high posture damage. Talking drum: a quick narrow thrust that hits
 * twice as hard straight after a parry.
 */
export const STANCES: Record<Stance, { label: string; parry: number; chain: SwingDef[] }> = {
  kora: {
    label: 'KORA',
    parry: 0.22,
    chain: [
      { windup: 0.07, active: 0.1, recover: 0.16, arc: deg(110), range: 2.9, damage: 10, posture: 8, step: 1.1, tilt: 0.35 },
      { windup: 0.07, active: 0.1, recover: 0.16, arc: deg(110), range: 2.9, damage: 10, posture: 8, step: 1.1, tilt: -0.35 },
      { windup: 0.1, active: 0.12, recover: 0.3, arc: deg(140), range: 3.1, damage: 16, posture: 14, step: 1.5, tilt: 0 },
    ],
  },
  djembe: {
    label: 'DJEMBE',
    parry: 0.22,
    chain: [
      { windup: 0.3, active: 0.14, recover: 0.36, arc: deg(170), range: 3.3, damage: 22, posture: 34, step: 0.4, tilt: 0.15 },
      { windup: 0.34, active: 0.16, recover: 0.5, arc: deg(190), range: 3.5, damage: 28, posture: 42, step: 0.5, tilt: -0.15 },
    ],
  },
  talking_drum: {
    label: 'TALKING DRUM',
    parry: 0.3,
    chain: [{ windup: 0.06, active: 0.09, recover: 0.22, arc: deg(45), range: 3.8, damage: 13, posture: 16, step: 1.8, tilt: 1.2 }],
  },
  // The bow stance of Aksum-Lalibela: the Ngoni-Blade drawn like the bow of a
  // masenqo, loosing a narrow note that strikes far off. Light damage, a
  // half-step back, a short parry window: a stance for keeping distance.
  masenqo: {
    label: 'MASENQO',
    parry: 0.16,
    chain: [
      { windup: 0.2, active: 0.08, recover: 0.3, arc: deg(16), range: 15, damage: 9, posture: 7, step: -0.5, tilt: 1.57 },
      { windup: 0.16, active: 0.08, recover: 0.42, arc: deg(20), range: 15, damage: 12, posture: 10, step: -0.5, tilt: 1.57 },
    ],
  },
};

/** A swing that just became active: enemies in the arc take the hit. */
export interface Swing extends SwingDef {
  origin: THREE.Vector3;
  facing: number;
  counter: boolean;
  /** The stance this swing belongs to (a mix switches it mid-chain). */
  stance: Stance;
  /** Named move, shown on screen: a stance mix, a dash strike, a finisher. */
  move: string | null;
  /** The chain count when the swing went out (drives the damage bonus). */
  chain: number;
}

/**
 * Stance mixes: switch stance (1-4) while a swing is still in the air and
 * strike again. The new stance's first swing comes out at once, without its
 * windup's slow start, and with a bonus of its own.
 */
export const MIXES: Record<string, { name: string; damage: number; posture: number; fast: number; counter?: boolean }> = {
  'kora>djembe': { name: 'FALLING RAIN', damage: 1.25, posture: 1.2, fast: 0.45 },
  'kora>talking_drum': { name: 'STRING SNAP', damage: 1.3, posture: 1.5, fast: 0.7 },
  'djembe>talking_drum': { name: 'THUNDER SPEAKS', damage: 1, posture: 1, fast: 0.7, counter: true },
  'djembe>kora': { name: 'DRUM ROLL', damage: 1.25, posture: 1.3, fast: 0.6 },
  'talking_drum>kora': { name: 'RIVER RUN', damage: 1.2, posture: 1.2, fast: 0.6 },
  'talking_drum>djembe': { name: 'HEAVY ANSWER', damage: 1.3, posture: 1.4, fast: 0.5 },
  'masenqo>kora': { name: 'RETURNING NOTE', damage: 1.2, posture: 1.2, fast: 0.6 },
  'masenqo>djembe': { name: 'RETURNING NOTE', damage: 1.2, posture: 1.2, fast: 0.6 },
  'masenqo>talking_drum': { name: 'RETURNING NOTE', damage: 1.2, posture: 1.2, fast: 0.6 },
  'kora>masenqo': { name: 'BOWED NOTE', damage: 1.25, posture: 1.2, fast: 0.6 },
  'djembe>masenqo': { name: 'BOWED NOTE', damage: 1.25, posture: 1.2, fast: 0.6 },
  'talking_drum>masenqo': { name: 'BOWED NOTE', damage: 1.25, posture: 1.2, fast: 0.6 },
};

/** Seconds after a dash in which a strike becomes the Wind Step lunge. */
export const DASH_STRIKE_WINDOW = 0.3;
/** Seconds a chain stays alive between landed hits. */
export const CHAIN_TIME = 2.6;
/** Damage bonus per hit in the chain, and its cap. */
export const CHAIN_BONUS = 0.03;
export const CHAIN_CAP = 12;
/** Seconds without being hit before the hero's breath comes back, and how fast. */
export const REGEN_DELAY = 5;
export const REGEN_RATE = 4;

/** The named last swing of each stance's chain. */
const FINISHERS: Record<Stance, string | null> = { kora: 'KORA CASCADE', djembe: 'DOUBLE BEAT', talking_drum: null, masenqo: 'LONG NOTE' };

/** Recovery after a parry window when K is not held. */
export const PARRY_RECOVERY = 0.2;
/** Damage that gets through a held guard. */
export const GUARD_LEAK = 0.25;
/** Seconds an action pressed while busy stays buffered. */
const BUFFER_TIME = 0.25;
/** How far past its reach a swing looks for a target to turn and lunge to. */
const AIM_REACH = 2.6;
/** Half-angle of the aim-assist cone: tighter around the stick, wider around the facing when standing still. */
const AIM_CONE_STICK = THREE.MathUtils.degToRad(75);
const AIM_CONE_IDLE = THREE.MathUtils.degToRad(110);

/** Something the blade can be aimed at: enemies, the pylon. */
export interface AimTarget {
  pos: THREE.Vector3;
  r: number;
}
export const DASH_TIME = 0.22;
export const DASH_COOLDOWN = 0.45;
export const DASH_SPEED = 19;

export class Player {
  readonly root = new THREE.Group();
  readonly velocity = new THREE.Vector3();
  /** Marker at the end of the Ngoni-Blade, for the light trail. */
  readonly bladeTip: THREE.Object3D;
  /** The skeleton and the clips that drive it (see src/anim). */
  readonly rig: HeroRig;
  readonly animator: Animator;
  static readonly RADIUS = 0.65;
  private colliders: Colliders = { circles: [], boxes: [] };

  // ---- Combat ----
  hp = 100;
  nyama = 40;
  stance: Stance = 'kora';
  state: PlayerState = 'idle';
  /** Seconds spent in the current state. */
  stateTime = 0;
  /** Index into the stance's swing chain for the current attack. */
  combo = 0;
  /** Set for exactly one update when a swing's active frames begin. */
  swing: Swing | null = null;
  /** Seconds left in which a talking-drum thrust counts as a counter. */
  counterWindow = 0;
  /** The stance the current attack chain belongs to. */
  swingStance: Stance = 'kora';
  /** A stance mix in progress (set for the mixed swing), and one waiting to fire. */
  private mix: (typeof MIXES)[string] | null = null;
  private queuedMix = false;
  /** Seconds since the last dash ended (a strike inside the window lunges). */
  private sinceDash = 99;
  private dashStrike = false;
  /** Hits landed in a row without being struck; resets after CHAIN_TIME. */
  chain = 0;
  private chainTimer = 0;
  /** Seconds since the hero last took damage. */
  sinceHurt = 99;
  private dashCooldown = 0;
  private readonly dashDir = new THREE.Vector3();
  /** Attack presses buffered during a swing (at most the rest of the chain). */
  private queuedAttack = 0;
  /** An attack, parry or dash pressed while busy, replayed when free. */
  private buffered: { kind: 'attack' | 'parry'; t: number } | null = null;
  /** K (or right mouse) is held: after the parry window the hero keeps his guard up. */
  guarding = false;
  /** Forward step for the current swing (aim assist lengthens or cancels it). */
  private stepLen = 0;
  /** Desired move direction from the last update, for aim assist. */
  private readonly lastMove = new THREE.Vector2();
  /** Targets for aim assist; set by the game each frame. */
  targets: () => AimTarget[] = () => [];
  /** Bumped on every state change and every new swing, so the animator can tell moves apart. */
  private moveSerial = 0;
  private attackSerial = 0;

  constructor() {
    this.rig = buildHeroRig();
    this.bladeTip = this.rig.bladeTip;
    this.root.add(this.rig.root);
    this.animator = new Animator(this.rig.root);
    this.root.position.set(4, 0, 6);
  }

  setColliders(c: Colliders) {
    this.colliders = c;
  }

  get facing() {
    return this.root.rotation.y;
  }

  private enter(state: PlayerState) {
    this.state = state;
    this.stateTime = 0;
    this.moveSerial++;
    if (state === 'attack') this.attackSerial++;
  }

  private busy() {
    return this.state === 'dash' || this.state === 'parry' || this.state === 'stagger' || this.state === 'dead';
  }

  /** Stances the wanderer knows. Regional stances are taught by masters in their lands. */
  readonly learned = new Set<Stance>(['kora', 'djembe', 'talking_drum']);

  setStance(st: Stance) {
    if (this.state === 'dead' || !this.learned.has(st)) return;
    this.stance = st;
  }

  /** The swing chain of the attack in progress. */
  private get chainDefs() {
    return STANCES[this.swingStance].chain;
  }

  /** Starts a fresh chain in the selected stance. */
  private beginAttack() {
    this.combo = 0;
    this.swingStance = this.stance;
    this.mix = null;
    this.queuedMix = false;
    this.dashStrike = this.sinceDash < DASH_STRIKE_WINDOW;
    this.enter('attack');
    this.aim();
  }

  /** Switches the chain to the selected stance mid-attack: a stance mix. */
  private startMix() {
    const m = MIXES[`${this.swingStance}>${this.stance}`];
    this.queuedMix = false;
    this.queuedAttack = 0;
    this.combo = 0;
    this.swingStance = this.stance;
    this.mix = m ?? null;
    this.dashStrike = false;
    this.stateTime = 0;
    this.attackSerial++;
    this.aim();
  }

  attack() {
    if (this.state === 'dead') return;
    // Out of the parry window (guard or recovery), a swing cancels the parry.
    if (this.state === 'parry' && this.stateTime > STANCES[this.stance].parry) {
      this.beginAttack();
      return;
    }
    if (this.busy()) {
      this.buffered = { kind: 'attack', t: BUFFER_TIME };
      return;
    }
    if (this.state === 'attack') {
      // A different stance selected mid-swing: mix into it.
      if (this.stance !== this.swingStance && MIXES[`${this.swingStance}>${this.stance}`]) {
        this.queuedMix = true;
        return;
      }
      // Buffer the next swing of the chain.
      this.queuedAttack = Math.min(this.queuedAttack + 1, this.chainDefs.length - 1);
      return;
    }
    this.beginAttack();
  }

  /** The current swing's timings, with a mix's quick start applied. */
  private swingDef(): SwingDef {
    const chain = this.chainDefs;
    const sw = chain[Math.min(this.combo, chain.length - 1)];
    if (this.mix && this.combo === 0) return { ...sw, windup: sw.windup * this.mix.fast };
    if (this.dashStrike && this.combo === 0) return { ...sw, windup: Math.min(sw.windup, 0.08), range: sw.range + 1.2, step: sw.step + 1.5 };
    return sw;
  }

  /** Called by the game when a swing connects: the chain grows. */
  landed(hits: number) {
    if (hits <= 0) return;
    this.chain += hits;
    this.chainTimer = CHAIN_TIME;
  }

  /** K pressed: open the parry window; holding K keeps a guard up afterwards. */
  parry() {
    this.guarding = true;
    if (this.state === 'dead' || this.state === 'parry') return;
    if (this.state === 'dash' || this.state === 'stagger') {
      this.buffered = { kind: 'parry', t: BUFFER_TIME };
      return;
    }
    this.queuedAttack = 0;
    this.enter('parry');
  }

  /** K released. */
  releaseGuard() {
    this.guarding = false;
  }

  /** True while the guard is up (after the parry window, K held). */
  isGuarding() {
    return this.state === 'parry' && this.guarding && this.stateTime > STANCES[this.stance].parry;
  }

  /**
   * Aim assist: turn toward the best target in a cone around the stick (or
   * facing), and lengthen the swing's step to reach it, or cancel the step
   * when already in contact so the hero doesn't slide around it.
   */
  private aim() {
    const sw = this.swingDef();
    this.stepLen = sw.step;
    const p = this.root.position;
    const stick = this.lastMove.lengthSq() > 0.01;
    const want = stick ? Math.atan2(this.lastMove.x, this.lastMove.y) : this.facing;
    const cone = stick ? AIM_CONE_STICK : AIM_CONE_IDLE;
    let best: AimTarget | null = null;
    let bestScore = Infinity;
    for (const t of this.targets()) {
      const dx = t.pos.x - p.x;
      const dz = t.pos.z - p.z;
      const gap = Math.hypot(dx, dz) - t.r - Player.RADIUS;
      if (gap > sw.range + AIM_REACH) continue;
      let a = Math.atan2(dx, dz) - want;
      a = Math.atan2(Math.sin(a), Math.cos(a));
      if (Math.abs(a) > cone) continue;
      // Prefer close and in front.
      const score = gap + Math.abs(a) * 2.5;
      if (score < bestScore) {
        bestScore = score;
        best = t;
      }
    }
    if (!best) {
      this.root.rotation.y = want;
      return;
    }
    this.root.rotation.y = Math.atan2(best.pos.x - p.x, best.pos.z - p.z);
    const dist = Math.hypot(best.pos.x - p.x, best.pos.z - p.z) - best.r;
    // The bow stance holds its ground: it turns to the target but never lunges.
    if (sw.range > 8) {
      this.stepLen = sw.step;
      return;
    }
    // Close in to about 60% of reach; never step into something already touching.
    this.stepLen = THREE.MathUtils.clamp(dist - sw.range * 0.6, 0, sw.step + 1.6);
  }

  /** Dash along dir (ground plane), or straight back when standing still. */
  dash(dir: THREE.Vector2) {
    const outOfWindow = this.state === 'parry' && this.stateTime > STANCES[this.stance].parry;
    if ((this.busy() && !outOfWindow) || this.dashCooldown > 0) return;
    if (dir.lengthSq() < 0.01) this.dashDir.set(-Math.sin(this.facing), 0, -Math.cos(this.facing));
    else this.dashDir.set(dir.x, 0, dir.y).normalize();
    this.dashCooldown = DASH_TIME + DASH_COOLDOWN;
    this.enter('dash');
  }

  /** Parry is live during the first part of the parry state. */
  isParrying() {
    return this.state === 'parry' && this.stateTime <= STANCES[this.stance].parry;
  }

  isInvulnerable() {
    return this.state === 'dash' || this.state === 'dead';
  }

  /** Called when a parry lands: nyama, and a window for a talking-drum counter. */
  onParried() {
    this.nyama = Math.min(MAX_NYAMA, this.nyama + 25);
    this.counterWindow = 0.6;
    // A clean parry ends the recovery early so the counter can follow.
    this.stateTime = Math.max(this.stateTime, STANCES[this.stance].parry + PARRY_RECOVERY * 0.5);
  }

  /** Applies damage unless parried, guarded or dodged; returns what happened. */
  takeHit(damage: number, from: THREE.Vector3, unblockable = false): 'hit' | 'parried' | 'blocked' | 'dodged' {
    if (this.isInvulnerable()) return 'dodged';
    if (this.isParrying() && !unblockable) {
      this.onParried();
      return 'parried';
    }
    const away = this.root.position.clone().sub(from).setY(0).normalize();
    if (this.isGuarding() && !unblockable) {
      // The guard holds: a little damage leaks through and he slides back.
      this.hp = Math.max(1, this.hp - Math.round(damage * GUARD_LEAK));
      this.sinceHurt = 0;
      this.velocity.addScaledVector(away, 4);
      return 'blocked';
    }
    this.hp = Math.max(0, this.hp - damage);
    this.sinceHurt = 0;
    this.chain = 0;
    this.chainTimer = 0;
    this.velocity.addScaledVector(away, 7);
    this.enter(this.hp <= 0 ? 'dead' : 'stagger');
    return 'hit';
  }

  respawn(at: THREE.Vector3) {
    this.hp = MAX_HP;
    this.nyama = 40;
    this.root.position.copy(at);
    this.velocity.set(0, 0, 0);
    this.buffered = null;
    this.queuedAttack = 0;
    this.queuedMix = false;
    this.chain = 0;
    this.chainTimer = 0;
    this.enter('idle');
  }

  /** move: desired direction on the ground plane, length 0..1. */
  update(dt: number, move: THREE.Vector2, sprint: boolean) {
    this.stateTime += dt;
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.counterWindow = Math.max(0, this.counterWindow - dt);
    this.sinceDash += dt;
    this.sinceHurt += dt;
    if (this.chainTimer > 0) {
      this.chainTimer -= dt;
      if (this.chainTimer <= 0) this.chain = 0;
    }
    // Breath returns once he has gone a few seconds without being struck.
    if (this.state !== 'dead' && this.sinceHurt > REGEN_DELAY && this.hp < MAX_HP) this.hp = Math.min(MAX_HP, this.hp + REGEN_RATE * dt);
    this.swing = null;
    this.lastMove.copy(move);
    if (this.buffered) {
      this.buffered.t -= dt;
      if (this.buffered.t <= 0) this.buffered = null;
    }

    const fwd = new THREE.Vector3(Math.sin(this.facing), 0, Math.cos(this.facing));
    let speed = sprint ? 11 : 6;
    let steer = true;
    const target = new THREE.Vector3(move.x, 0, move.y);

    switch (this.state) {
      case 'dead':
        target.set(0, 0, 0);
        steer = false;
        break;
      case 'stagger':
        target.set(0, 0, 0);
        steer = false;
        if (this.stateTime > 0.4) this.enter('idle');
        break;
      case 'dash':
        this.velocity.copy(this.dashDir).multiplyScalar(DASH_SPEED * (1 - (this.stateTime / DASH_TIME) * 0.5));
        target.copy(this.velocity);
        speed = 1;
        steer = false;
        if (this.stateTime >= DASH_TIME) {
          this.sinceDash = 0;
          this.enter('idle');
        }
        break;
      case 'parry': {
        const win = STANCES[this.stance].parry;
        // Guarding lets him shuffle; the window itself plants him.
        target.multiplyScalar(this.stateTime > win && this.guarding ? 0.35 : 0.15);
        if (this.stateTime > win && this.guarding) {
          // Hold: stay in guard. Release: a short recovery.
          this.stateTime = Math.min(this.stateTime, win + 0.01);
        } else if (this.stateTime >= win + PARRY_RECOVERY) this.enter('idle');
        break;
      }
      case 'attack': {
        const chain = this.chainDefs;
        const sw = this.swingDef();
        const t = this.stateTime;
        // A backstep (the bow stance) keeps facing the target.
        steer = t < sw.windup * 0.5 && this.stepLen >= 0;
        // Micro-step forward during the windup, otherwise mostly planted.
        target.multiplyScalar(0.2);
        if (t < sw.windup + sw.active) target.addScaledVector(fwd, this.stepLen / (sw.windup + sw.active) / speed);
        if (t >= sw.windup && t - dt < sw.windup) {
          const mix = this.combo === 0 ? this.mix : null;
          const dashing = this.combo === 0 && this.dashStrike;
          const last = this.combo === chain.length - 1 && chain.length > 1;
          const bonus = 1 + Math.min(this.chain, CHAIN_CAP) * CHAIN_BONUS;
          this.swing = {
            ...sw,
            origin: this.root.position.clone(),
            facing: this.facing,
            stance: this.swingStance,
            counter: (this.swingStance === 'talking_drum' && this.counterWindow > 0) || !!mix?.counter,
            move: mix ? mix.name : dashing ? 'WIND STEP' : last ? FINISHERS[this.swingStance] : null,
            chain: this.chain,
          };
          this.swing.damage *= bonus;
          if (mix) {
            this.swing.damage *= mix.damage;
            this.swing.posture *= mix.posture;
          }
          if (dashing) {
            this.swing.damage *= 1.3;
            this.swing.posture *= 1.3;
          }
          if (this.swing.counter) {
            if (!mix) this.swing.move = 'ANSWERING DRUM';
            this.swing.damage *= 2;
            this.swing.posture *= 2;
            this.counterWindow = 0;
          }
        }
        const end = sw.windup + sw.active + sw.recover;
        const afterActive = t >= sw.windup + sw.active;
        if (this.queuedMix && afterActive) {
          this.startMix();
        } else if (this.queuedAttack > 0 && afterActive && this.combo < chain.length - 1) {
          this.queuedAttack--;
          this.combo++;
          this.mix = null;
          this.dashStrike = false;
          this.stateTime = 0;
          this.attackSerial++;
          this.aim();
        } else if (t >= end) {
          this.queuedAttack = 0;
          this.queuedMix = false;
          this.enter('idle');
        }
        break;
      }
      default:
        this.enter(move.lengthSq() > 0.01 ? 'move' : 'idle');
        this.stateTime = 0;
        // Replay a press that came in while busy.
        if (this.buffered) {
          const b = this.buffered.kind;
          this.buffered = null;
          if (b === 'attack') this.attack();
          else {
            // parry() raises the guard; keep it only if K is still held.
            const held = this.guarding;
            this.parry();
            this.guarding = held;
          }
        }
    }

    if (this.state !== 'dash') {
      target.multiplyScalar(speed);
      this.velocity.lerp(target, 1 - Math.exp(-dt * 10));
    }
    this.root.position.addScaledVector(this.velocity, dt);
    pushOut(this.root.position, Player.RADIUS, this.colliders);

    const flat = Math.hypot(this.velocity.x, this.velocity.z);
    if (steer && flat > 0.3) {
      const want = Math.atan2(this.velocity.x, this.velocity.z);
      let d = want - this.root.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.root.rotation.y += d * (1 - Math.exp(-dt * 12));
    }

    this.animator.update(dt, { speed: flat, move: this.animMove() });
  }

  /** The one-shot move the animator should play now, timed by the game's own phases. */
  private animMove(): AnimState['move'] {
    const t = this.stateTime;
    switch (this.state) {
      case 'attack': {
        const chain = this.chainDefs;
        const i = Math.min(this.combo, chain.length - 1);
        const sw = this.swingDef();
        const prefix = STANCE_CLIP[this.swingStance];
        return {
          id: `attack:${this.attackSerial}`,
          clip: `${prefix}_${i + 1}`,
          fallback: [`${prefix}_1`, 'kora_1'],
          time: t,
          contact: sw.windup,
          release: sw.windup + sw.active,
          end: sw.windup + sw.active + sw.recover,
        };
      }
      case 'parry': {
        const win = STANCES[this.stance].parry;
        // The guard comes up over the window and holds while K is held.
        return { id: `parry:${this.moveSerial}`, clip: 'parry', time: t, contact: win * 0.6, release: win + 0.01, end: win + PARRY_RECOVERY };
      }
      case 'dash':
        return { id: `dash:${this.moveSerial}`, clip: 'dash', time: t, contact: DASH_TIME * 0.3, release: DASH_TIME * 0.7, end: DASH_TIME };
      case 'stagger':
        return { id: `stagger:${this.moveSerial}`, clip: 'stagger', time: t, contact: 0.08, release: 0.2, end: 0.4 };
      case 'dead':
        return { id: `dead:${this.moveSerial}`, clip: 'death', time: t, contact: 0.25, release: 0.6, end: 1.2, hold: true };
      default:
        return null;
    }
  }
}
