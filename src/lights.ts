import * as THREE from 'three';
import { shared, MAX_LIGHTS, MAX_RINGS } from './sceneMaterial';

/** A point light the scene shader can use. Colours are display hex values. */
export interface LightDef {
  pos: THREE.Vector3;
  color: THREE.Color;
  power: number;
  /** 0..1 flicker depth (fire flickers, brass lanterns barely do). */
  flicker: number;
  /** Rough reach in world units; the falloff is scaled from it. */
  radius: number;
}

/**
 * Collects every light in the world (static lamps and moving ones like the
 * blade's bounce) and, each frame, hands the shader the 16 that matter most
 * near the player. Sorting on the CPU keeps the shader loop fixed at 16
 * however many lights a market or skirmish has.
 */
export class LightManager {
  readonly lights: LightDef[] = [];
  private readonly order: { l: LightDef; i: number; score: number }[] = [];

  add(def: Omit<LightDef, 'color'> & { color: THREE.ColorRepresentation }): LightDef {
    const l: LightDef = { ...def, color: new THREE.Color(def.color) };
    this.lights.push(l);
    return l;
  }

  /** Drops lights that belonged to a place that was unloaded. */
  remove(defs: LightDef[]) {
    for (const d of defs) {
      const i = this.lights.indexOf(d);
      if (i >= 0) this.lights.splice(i, 1);
    }
  }

  update(t: number, focus: THREE.Vector3) {
    this.order.length = 0;
    this.lights.forEach((l, i) => {
      if (l.power <= 0) return;
      // Nearest first, but a big light counts as nearer than a small one.
      this.order.push({ l, i, score: l.pos.distanceTo(focus) - l.radius });
    });
    this.order.sort((a, b) => a.score - b.score);
    for (let s = 0; s < MAX_LIGHTS; s++) {
      const o = this.order[s];
      if (!o) {
        shared.uLightPower.value[s] = 0;
        continue;
      }
      const { l, i } = o;
      const f = 0.6 * Math.sin(t * 9.1 + i * 3.7) + 0.4 * Math.sin(t * 23.3 + i * 1.3);
      shared.uLightPos.value[s].copy(l.pos);
      shared.uLightColor.value[s].copy(l.color);
      shared.uLightPower.value[s] = l.power * (1 - l.flicker * 0.5 + l.flicker * 0.5 * f);
      // 1 / (1 + d^2 * fall): a 14-unit light matches the original lamp falloff.
      shared.uLightFall.value[s] = 0.035 * (14 / l.radius) ** 2;
    }
  }
}

interface Ring {
  x: number;
  z: number;
  age: number;
  life: number;
  maxR: number;
  width: number;
  strength: number;
  color: THREE.Color;
}

/**
 * Analytic ring emitters: a band of coloured light sweeping outward over
 * grass and walls (the Silencing Chord, parry shockwaves, the restoration
 * wave). Four slots; a new ring takes the oldest slot.
 */
export class RingLights {
  private readonly rings: (Ring | null)[] = new Array(MAX_RINGS).fill(null);
  private next = 0;

  trigger(at: THREE.Vector3, color: THREE.ColorRepresentation, maxR: number, life: number, width: number, strength = 1) {
    this.rings[this.next] = { x: at.x, z: at.z, age: 0, life, maxR, width, strength, color: new THREE.Color(color) };
    this.next = (this.next + 1) % MAX_RINGS;
  }

  update(dt: number) {
    for (let i = 0; i < MAX_RINGS; i++) {
      const r = this.rings[i];
      const u = shared.uRings.value[i];
      if (!r) {
        u.w = 0;
        continue;
      }
      r.age += dt;
      const k = Math.min(r.age / r.life, 1);
      const ease = 1 - (1 - k) * (1 - k);
      u.set(r.x, r.z, ease * r.maxR, r.strength * (1 - k * k));
      shared.uRingColor.value[i].copy(r.color);
      shared.uRingWidth.value[i] = r.width;
      if (k >= 1) this.rings[i] = null;
    }
  }
}

/**
 * The zone's restoration state. Drained (ash and slate) until the pylon
 * falls; then a wave expands from it and everything it passes regains colour.
 */
export class Restoration {
  private age = -1;
  static readonly LIFE = 4.5;
  static readonly REACH = 90;

  get restored() {
    return this.age >= 0;
  }

  /** Starts the wave from `at` (once). */
  begin(at: THREE.Vector3) {
    if (this.age >= 0) return;
    this.age = 0;
    shared.uRestoreOrigin.value.set(at.x, 0, at.z);
  }

  update(dt: number) {
    if (this.age < 0) {
      shared.uRestoreRadius.value = -10;
      return;
    }
    this.age += dt;
    const k = Math.min(this.age / Restoration.LIFE, 1);
    // Same ease-out as RingLights, so the green ring rides the wave front.
    shared.uRestoreRadius.value = k >= 1 ? 1e5 : (1 - (1 - k) * (1 - k)) * Restoration.REACH;
  }

  /** Back to drained (respawn). */
  reset() {
    this.age = -1;
  }
}
