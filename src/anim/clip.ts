import * as THREE from 'three';
import rig from './rig.json';

/**
 * The game's animation clip format, written by tools/bvh2clip.mjs (from
 * mocap) and tools/make-starter-clips.mjs (hand-keyed poses).
 *
 * Every joint is sampled at a fixed rate as local quaternions relative to the
 * rig's T-pose rest. Hips height is an offset from rest (root motion on the
 * ground plane is stripped: the game moves the hero itself).
 */
export interface GameClip {
  name: string;
  fps: number;
  frames: number;
  loop: boolean;
  /**
   * Seconds into the clip. Attacks: contact = blade starts cutting, release =
   * cut ends. Parry: contact = guard is up. The game stretches the clip so
   * these line up with its own windup / active / recover timing.
   */
  markers?: { contact?: number; release?: number };
  /** For locomotion: ground speed the clip was made for (units per second). */
  speed?: number;
  /** Where it came from (file, tool, settings), for the README table. */
  source?: string;
  /** joint name -> frames * 4 numbers (x, y, z, w). */
  joints: Record<string, number[]>;
  /** frames numbers: hips height offset from rest. */
  hipsY?: number[];
}

export type JointName = (typeof rig.joints)[number]['name'];
export const JOINTS = rig.joints;
export const HIPS_REST_Y = rig.joints[0].offset[1];

export function clipDuration(c: GameClip): number {
  return (c.frames - 1) / c.fps;
}

/** Builds a three.js clip whose tracks target the rig's joints by name. */
export function toAnimationClip(c: GameClip): THREE.AnimationClip {
  const times = Array.from({ length: c.frames }, (_, i) => i / c.fps);
  const tracks: THREE.KeyframeTrack[] = [];
  for (const [joint, q] of Object.entries(c.joints)) {
    tracks.push(new THREE.QuaternionKeyframeTrack(`${joint}.quaternion`, times, q));
  }
  if (c.hipsY) {
    const v: number[] = [];
    c.hipsY.forEach((y) => v.push(0, HIPS_REST_Y + y, 0));
    tracks.push(new THREE.VectorKeyframeTrack('Hips.position', times, v));
  }
  return new THREE.AnimationClip(c.name, clipDuration(c), tracks);
}
