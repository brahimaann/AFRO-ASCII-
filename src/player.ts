import * as THREE from 'three';
import { MAT } from './glyphs';
import { glyphMaterial } from './sceneMaterial';
import type { Colliders } from './world';
import { pushOut } from './collision';

/**
 * The hero: a griot-sentinel whose name was taken from him (the player names
 * him). Built from simple shapes for now, scaled up so the silhouette reads:
 * a wide conical Fulani hat, a flowing boubou with a swaying hem, and the
 * glowing Ngoni-Blade held out on a diagonal, away from the body.
 */
export type Stance = 'djembe' | 'talking_drum' | 'kora';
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
};

/** A swing that just became active: enemies in the arc take the hit. */
export interface Swing extends SwingDef {
  origin: THREE.Vector3;
  facing: number;
  counter: boolean;
}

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
  readonly bladeTip = new THREE.Object3D();
  static readonly RADIUS = 0.65;
  private colliders: Colliders = { circles: [], boxes: [] };
  private readonly body = new THREE.Group();
  private readonly armL: THREE.Mesh;
  private readonly armR: THREE.Group;
  private readonly robe: THREE.Mesh;
  private stride = 0;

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

  constructor() {
    // Every part carries a Fresnel rim so the silhouette reads against dark ground.
    const cloth = glyphMaterial(MAT.cloth, { rim: 0.6, side: THREE.DoubleSide, sway: 1 });
    const sleeve = glyphMaterial(MAT.cloth, { rim: 0.6 });
    const skin = glyphMaterial(MAT.skin, { rim: 0.5 });
    const straw = glyphMaterial(MAT.straw, { rim: 0.5, side: THREE.DoubleSide });
    const leather = glyphMaterial(MAT.wood, { rim: 0.5 });
    const blade = glyphMaterial(MAT.glow, { emissive: 0.85 });

    // Boubou: a wide flared robe whose hem sways in the vertex shader.
    this.robe = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.95, 1.8, 14, 4, true), cloth);
    this.robe.position.y = 0.95;
    this.body.add(this.robe);

    const chest = new THREE.Mesh(new THREE.SphereGeometry(0.4, 10, 8), sleeve);
    chest.position.y = 1.8;
    chest.scale.set(1.1, 0.9, 0.8);
    this.body.add(chest);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 10), skin);
    head.position.y = 2.28;
    this.body.add(head);

    // Fulani hat (tengaade): a wide, shallow straw cone with a leather crown.
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.95, 0.55, 20, 1, true), straw);
    hat.position.y = 2.6;
    this.body.add(hat);
    const crown = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.35, 8), leather);
    crown.position.y = 2.95;
    this.body.add(crown);

    const armGeo = new THREE.CylinderGeometry(0.1, 0.16, 0.85, 6);
    armGeo.translate(0, -0.42, 0);
    this.armL = new THREE.Mesh(armGeo, sleeve);
    this.armL.position.set(-0.5, 1.95, 0);
    this.body.add(this.armL);

    // Right arm holds the Ngoni-Blade out on a diagonal.
    this.armR = new THREE.Group();
    this.armR.position.set(0.5, 1.95, 0);
    this.armR.add(new THREE.Mesh(armGeo, sleeve));
    const ngoni = new THREE.Group();
    const gourd = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), leather);
    gourd.scale.set(1, 1, 0.6);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.1, 0.18), blade);
    edge.position.y = 1.15;
    this.bladeTip.position.y = 1.05;
    edge.add(this.bladeTip);
    ngoni.add(gourd, edge);
    ngoni.position.y = -0.85;
    ngoni.rotation.set(0.5, 0, -2.1);
    this.armR.add(ngoni);
    this.armR.rotation.z = 0.35;
    this.body.add(this.armR);

    this.body.scale.setScalar(1.3);
    this.root.add(this.body);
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
  }

  private busy() {
    return this.state === 'dash' || this.state === 'parry' || this.state === 'stagger' || this.state === 'dead';
  }

  setStance(st: Stance) {
    if (this.state === 'dead') return;
    this.stance = st;
  }

  attack() {
    if (this.state === 'dead') return;
    // Out of the parry window (guard or recovery), a swing cancels the parry.
    if (this.state === 'parry' && this.stateTime > STANCES[this.stance].parry) {
      this.combo = 0;
      this.enter('attack');
      this.aim();
      return;
    }
    if (this.busy()) {
      this.buffered = { kind: 'attack', t: BUFFER_TIME };
      return;
    }
    if (this.state === 'attack') {
      // Buffer the next swing of the chain.
      this.queuedAttack = Math.min(this.queuedAttack + 1, STANCES[this.stance].chain.length - 1);
      return;
    }
    this.combo = 0;
    this.enter('attack');
    this.aim();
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
    const chain = STANCES[this.stance].chain;
    const sw = chain[Math.min(this.combo, chain.length - 1)];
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
      this.velocity.addScaledVector(away, 4);
      return 'blocked';
    }
    this.hp = Math.max(0, this.hp - damage);
    this.velocity.addScaledVector(away, 7);
    this.enter(this.hp <= 0 ? 'dead' : 'stagger');
    return 'hit';
  }

  respawn(at: THREE.Vector3) {
    this.hp = MAX_HP;
    this.nyama = 40;
    this.root.position.copy(at);
    this.velocity.set(0, 0, 0);
    this.body.rotation.set(0, 0, 0);
    this.buffered = null;
    this.queuedAttack = 0;
    this.enter('idle');
  }

  /** move: desired direction on the ground plane, length 0..1. */
  update(dt: number, move: THREE.Vector2, sprint: boolean) {
    this.stateTime += dt;
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.counterWindow = Math.max(0, this.counterWindow - dt);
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
    let swingPose = 0;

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
        if (this.stateTime >= DASH_TIME) this.enter('idle');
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
        const chain = STANCES[this.stance].chain;
        const sw = chain[Math.min(this.combo, chain.length - 1)];
        const t = this.stateTime;
        steer = t < sw.windup * 0.5;
        // Micro-step forward during the windup, otherwise mostly planted.
        target.multiplyScalar(0.2);
        if (t < sw.windup + sw.active) target.addScaledVector(fwd, this.stepLen / (sw.windup + sw.active) / speed);
        if (t >= sw.windup && t - dt < sw.windup) {
          this.swing = {
            ...sw,
            origin: this.root.position.clone(),
            facing: this.facing,
            counter: this.stance === 'talking_drum' && this.counterWindow > 0,
          };
          if (this.swing.counter) {
            this.swing.damage *= 2;
            this.swing.posture *= 2;
            this.counterWindow = 0;
          }
        }
        swingPose = t < sw.windup ? -t / sw.windup : Math.min(1, (t - sw.windup) / sw.active);
        const end = sw.windup + sw.active + sw.recover;
        if (this.queuedAttack > 0 && t >= sw.windup + sw.active && this.combo < chain.length - 1) {
          this.queuedAttack--;
          this.combo++;
          this.stateTime = 0;
          this.aim();
        } else if (t >= end) {
          this.queuedAttack = 0;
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

    // Running cycle: bob, arm swing, robe sway, lean into the run.
    this.stride += dt * flat * 1.6;
    const amt = Math.min(flat / 6, 1.4);
    this.body.position.y = Math.abs(Math.sin(this.stride)) * 0.12 * amt;
    this.armL.rotation.x = Math.sin(this.stride) * 0.9 * amt;
    this.armR.rotation.x = -Math.sin(this.stride) * 0.4 * amt;
    this.robe.rotation.z = Math.sin(this.stride) * 0.06 * amt;
    this.body.rotation.x = 0.15 * amt;

    // Combat poses on top of the run cycle.
    if (this.state === 'attack') {
      // Wind back, then sweep the blade arm across the body.
      this.armR.rotation.y = swingPose < 0 ? -swingPose * 0.9 : 0.9 - swingPose * 2.2;
      this.armR.rotation.x = -0.6 - Math.max(0, swingPose) * 0.4;
    } else if (this.state === 'parry') {
      this.armR.rotation.x = -1.3;
      this.armR.rotation.y = -0.6;
    } else {
      this.armR.rotation.y *= Math.exp(-dt * 12);
    }
    if (this.state === 'stagger') this.body.rotation.x = -0.25;
    if (this.state === 'dead') this.body.rotation.x = THREE.MathUtils.lerp(this.body.rotation.x, -1.45, 1 - Math.exp(-dt * 6));
  }
}
