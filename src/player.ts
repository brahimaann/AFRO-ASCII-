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

export const PARRY_RECOVERY = 0.35;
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
    if (this.busy()) return;
    if (this.state === 'attack') {
      // Buffer the next swing of the chain.
      this.queuedAttack = Math.min(this.queuedAttack + 1, STANCES[this.stance].chain.length - 1);
      return;
    }
    this.combo = 0;
    this.enter('attack');
  }

  parry() {
    if (this.busy() && this.state !== 'stagger') return;
    if (this.state === 'stagger') return;
    this.enter('parry');
  }

  /** Dash along dir (ground plane), or straight back when standing still. */
  dash(dir: THREE.Vector2) {
    if (this.busy() || this.dashCooldown > 0) return;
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

  /** Applies damage unless parried or dodged; returns what happened. */
  takeHit(damage: number, from: THREE.Vector3, unblockable = false): 'hit' | 'parried' | 'dodged' {
    if (this.isInvulnerable()) return 'dodged';
    if (this.isParrying() && !unblockable) {
      this.onParried();
      return 'parried';
    }
    this.hp = Math.max(0, this.hp - damage);
    const away = this.root.position.clone().sub(from).setY(0).normalize();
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
    this.enter('idle');
  }

  /** move: desired direction on the ground plane, length 0..1. */
  update(dt: number, move: THREE.Vector2, sprint: boolean) {
    this.stateTime += dt;
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.counterWindow = Math.max(0, this.counterWindow - dt);
    this.swing = null;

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
      case 'parry':
        target.multiplyScalar(0.15);
        if (this.stateTime >= STANCES[this.stance].parry + PARRY_RECOVERY) this.enter('idle');
        break;
      case 'attack': {
        const chain = STANCES[this.stance].chain;
        const sw = chain[Math.min(this.combo, chain.length - 1)];
        const t = this.stateTime;
        steer = t < sw.windup * 0.5;
        // Micro-step forward during the windup, otherwise mostly planted.
        target.multiplyScalar(0.2);
        if (t < sw.windup + sw.active) target.addScaledVector(fwd, sw.step / (sw.windup + sw.active) / speed);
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
        } else if (t >= end) {
          this.queuedAttack = 0;
          this.enter('idle');
        }
        break;
      }
      default:
        this.enter(move.lengthSq() > 0.01 ? 'move' : 'idle');
        this.stateTime = 0;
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
