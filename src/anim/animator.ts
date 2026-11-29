import * as THREE from 'three';
import { type GameClip, clipDuration, toAnimationClip } from './clip';

/** Every clip file in src/anim/clips, bundled at build time. Drop a converted take in and rebuild. */
const FILES = import.meta.glob<GameClip>('./clips/*.json', { eager: true, import: 'default' });
export const CLIPS: Record<string, GameClip> = {};
for (const c of Object.values(FILES)) CLIPS[c.name] = c;

/**
 * What the animator needs to know each frame. Times in seconds.
 * For timed moves the game gives its own phases, and the clip is stretched
 * so its markers land on them: the blade connects exactly when the game says
 * the swing becomes active, whatever speed the mocap was recorded at.
 */
export interface AnimState {
  /** Ground speed, for the idle/run blend and the run cycle rate. */
  speed: number;
  /** A one-shot move, or null for plain locomotion. */
  move: null | {
    /** Changes for every new move, even one that reuses the same clip (a combo). */
    id: string;
    clip: string;
    /** Fallbacks if that clip is missing. */
    fallback?: string[];
    time: number;
    /** Game phases: windup ends at `contact`, active ends at `release`, all done at `end`. */
    contact: number;
    release: number;
    end: number;
    /** Hold on the last frame (death) instead of fading out at the end. */
    hold?: boolean;
  };
}

const FADE_IN = 0.06;
const FADE_OUT = 0.14;

/**
 * Drives the rig with an AnimationMixer: idle and run blend by speed, and
 * one-shot moves (swings, parry, dash, stagger, death) play on top with a
 * short crossfade. One-shots are scrubbed by hand (paused actions whose time
 * is set every frame) so the game's timing, hit-stop included, owns them.
 */
export class Animator {
  readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private readonly idle?: THREE.AnimationAction;
  private readonly run?: THREE.AnimationAction;
  private readonly runSpeed: number;
  /** The move playing now and the one fading out, with their weights. */
  private current: { id: string; name: string; action: THREE.AnimationAction; w: number } | null = null;
  private leaving: { action: THREE.AnimationAction; w: number }[] = [];

  constructor(root: THREE.Object3D) {
    this.mixer = new THREE.AnimationMixer(root);
    for (const c of Object.values(CLIPS)) {
      const a = this.mixer.clipAction(toAnimationClip(c));
      if (!c.loop) {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
      a.play();
      a.setEffectiveWeight(0);
      a.paused = !c.loop;
      this.actions.set(c.name, a);
    }
    this.idle = this.actions.get('idle');
    this.run = this.actions.get('run');
    this.runSpeed = CLIPS.run?.speed ?? 6;
  }

  has(name: string) {
    return this.actions.has(name);
  }

  /** Clip time for game time t, so the clip's markers land on the game's phases. */
  static remap(t: number, game: { contact: number; release: number; end: number }, clip: GameClip): number {
    const dur = clipDuration(clip);
    const mc = clip.markers?.contact ?? dur * 0.4;
    const mr = Math.max(mc, clip.markers?.release ?? Math.min(dur, mc + dur * 0.2));
    const seg = (x: number, a: number, b: number, ca: number, cb: number) => ca + (b > a ? THREE.MathUtils.clamp((x - a) / (b - a), 0, 1) : 1) * (cb - ca);
    if (t <= game.contact) return seg(t, 0, game.contact, 0, mc);
    if (t <= game.release) return seg(t, game.contact, game.release, mc, mr);
    return seg(t, game.release, game.end, mr, dur);
  }

  update(dt: number, s: AnimState) {
    // Which move clip is wanted, if any.
    let want: string | null = null;
    if (s.move) {
      want = [s.move.clip, ...(s.move.fallback ?? [])].find((n) => this.actions.has(n)) ?? null;
    }
    const id = s.move && want ? s.move.id : null;
    if (id !== (this.current?.id ?? null)) {
      // A new move. The same clip restarting (a combo that reuses it) just
      // keeps its weight and jumps back.
      const same = this.current && want === this.current.name;
      if (this.current && !same) this.leaving.push({ action: this.current.action, w: this.current.w });
      this.current = want && id ? { id, name: want, action: this.actions.get(want)!, w: same ? this.current!.w : 0 } : null;
      // An action fading out that is now wanted again comes back from there.
      if (this.current) {
        const i = this.leaving.findIndex((l) => l.action === this.current!.action);
        if (i >= 0) {
          this.current.w = this.leaving[i].w;
          this.leaving.splice(i, 1);
        }
      }
    }
    if (this.current && s.move) {
      const clip = CLIPS[this.current.name];
      this.current.action.time = Animator.remap(s.move.time, s.move, clip);
      const done = !s.move.hold && s.move.time >= s.move.end;
      this.current.w = done ? Math.max(0, this.current.w - dt / FADE_OUT) : Math.min(1, this.current.w + dt / FADE_IN);
    }
    this.leaving = this.leaving.filter((l) => (l.w -= dt / FADE_OUT) > 0);
    for (const a of this.actions.values()) a.setEffectiveWeight(0);
    let moveW = 0;
    for (const l of this.leaving) {
      l.action.setEffectiveWeight(l.w);
      moveW += l.w;
    }
    if (this.current) {
      this.current.action.setEffectiveWeight(this.current.w);
      moveW += this.current.w;
    }
    moveW = Math.min(1, moveW);

    // Locomotion fills the rest of the weight, so the total is always 1.
    const runW = THREE.MathUtils.smoothstep(s.speed, 0.4, 3.5);
    if (this.run) {
      this.run.setEffectiveWeight((1 - moveW) * runW);
      this.run.timeScale = Math.max(0.6, s.speed / this.runSpeed);
    }
    if (this.idle) this.idle.setEffectiveWeight((1 - moveW) * (1 - runW));
    this.mixer.update(dt);
  }
}
