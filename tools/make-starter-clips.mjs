// Writes the hand-keyed starter clips to src/anim/clips/*.json.
//
//   node tools/make-starter-clips.mjs [--force]
//
// These are stand-ins until mocap takes are converted with bvh2clip.mjs: a
// converted clip with the same name replaces the starter one, and this script
// leaves it alone unless --force is given. Poses are Euler angles in degrees, order XYZ, local to
// each joint's T-pose rest (see src/anim/rig.json):
//   arms:  Z lowers/raises (left arm: negative = down; right arm: positive =
//          down), Y sweeps horizontally (left: negative = forward; right:
//          positive = forward), X pitches a hanging arm (negative = forward).
//   elbows: Y bends (left negative, right positive).
//   legs:  X negative = thigh forward; knee X positive = bend.
//   spine: X positive = lean forward, Y positive = turn to the left.
// Keys are eased (smoothstep) so the motion snaps from pose to pose and
// lingers on each one: that reads better in glyph cells than linear blends.
import { writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import * as THREE from 'three';

const rig = JSON.parse(readFileSync(new URL('../src/anim/rig.json', import.meta.url)));
const OUT = new URL('../src/anim/clips/', import.meta.url);
const FPS = 30;

// The relaxed ready stance every move starts from and returns to.
const READY = {
  Spine: [3, 0, 0],
  Chest: [2, 0, 0],
  Head: [-3, 0, 0],
  LeftArm: [-8, 0, -72],
  LeftForeArm: [0, -20, 0],
  RightArm: [-15, 0, 70],
  RightForeArm: [0, 35, 0],
  LeftUpLeg: [-3, 0, 4],
  LeftLeg: [5, 0, 0],
  RightUpLeg: [-3, 0, -4],
  RightLeg: [5, 0, 0],
};
const pose = (over = {}, hipsY = 0) => ({ joints: { ...READY, ...over }, hipsY });

const runA = pose(
  {
    Spine: [12, 8, 0],
    Chest: [4, -10, 0],
    LeftUpLeg: [-38, 0, 0],
    LeftLeg: [18, 0, 0],
    RightUpLeg: [28, 0, 0],
    RightLeg: [65, 0, 0],
    LeftArm: [35, 0, -70],
    LeftForeArm: [0, -55, 0],
    RightArm: [-30, 0, 70],
    RightForeArm: [0, 45, 0],
  },
  -0.03,
);
const runB = pose(
  {
    Spine: [12, 0, 0],
    LeftUpLeg: [-5, 0, 0],
    LeftLeg: [12, 0, 0],
    RightUpLeg: [-28, 0, 0],
    RightLeg: [95, 0, 0],
    LeftArm: [5, 0, -72],
    LeftForeArm: [0, -45, 0],
    RightArm: [-10, 0, 70],
    RightForeArm: [0, 40, 0],
  },
  0.07,
);
// The second half of the stride: legs swapped, arms counter-swinging.
const runC = pose(
  {
    Spine: [12, -8, 0],
    Chest: [4, 10, 0],
    RightUpLeg: [-38, 0, 0],
    RightLeg: [18, 0, 0],
    LeftUpLeg: [28, 0, 0],
    LeftLeg: [65, 0, 0],
    LeftArm: [-35, 0, -70],
    LeftForeArm: [0, -45, 0],
    RightArm: [25, 0, 70],
    RightForeArm: [0, 55, 0],
  },
  -0.03,
);
const runD = pose(
  {
    Spine: [12, 0, 0],
    RightUpLeg: [-5, 0, 0],
    RightLeg: [12, 0, 0],
    LeftUpLeg: [-28, 0, 0],
    LeftLeg: [95, 0, 0],
    LeftArm: [-5, 0, -72],
    LeftForeArm: [0, -45, 0],
    RightArm: [5, 0, 70],
    RightForeArm: [0, 45, 0],
  },
  0.07,
);

const lunge = { LeftUpLeg: [-32, 0, 6], LeftLeg: [35, 0, 0], RightUpLeg: [22, 0, -6], RightLeg: [20, 0, 0] };

const CLIPS = {
  idle: { loop: true, keys: [[0, pose()], [1.0, pose({ Chest: [5, 0, 0], Head: [-5, 0, 0] }, -0.015)], [2.0, pose()]] },
  run: { loop: true, speed: 6, keys: [[0, runA], [0.155, runB], [0.31, runC], [0.465, runD], [0.62, runA]] },

  // Kora: quick diagonal slashes, right to left, back, then an overhead chop.
  kora_1: {
    markers: { contact: 0.2, release: 0.32 },
    keys: [
      [0, pose()],
      [0.2, pose({ Spine: [5, -12, 0], Chest: [0, -38, 0], RightArm: [0, -35, -12], RightForeArm: [0, 25, 0], LeftArm: [-25, 0, -50], ...lunge }, -0.05)],
      [0.32, pose({ Spine: [14, 15, 0], Chest: [4, 42, 0], RightArm: [10, 150, 8], RightForeArm: [0, 5, 0], LeftArm: [20, 0, -60], ...lunge }, -0.1)],
      [0.6, pose({ Chest: [3, 10, 0] })],
    ],
  },
  kora_2: {
    markers: { contact: 0.15, release: 0.28 },
    keys: [
      [0, pose({ Chest: [3, 30, 0], RightArm: [10, 140, 8] })],
      [0.15, pose({ Spine: [6, 12, 0], Chest: [2, 40, 0], RightArm: [5, 150, -10], RightForeArm: [0, 30, 0], ...lunge }, -0.05)],
      [0.28, pose({ Spine: [14, -15, 0], Chest: [4, -42, 0], RightArm: [0, -30, -8], RightForeArm: [0, 5, 0], LeftArm: [-20, 0, -55], ...lunge }, -0.1)],
      [0.55, pose({ Chest: [3, -10, 0] })],
    ],
  },
  kora_3: {
    markers: { contact: 0.25, release: 0.36 },
    keys: [
      [0, pose()],
      [0.25, pose({ Spine: [-10, 0, 0], Chest: [-12, -10, 0], RightArm: [0, 70, -95], RightForeArm: [0, 70, 0], LeftArm: [0, 0, -40] }, 0.04)],
      [0.36, pose({ Spine: [22, 0, 0], Chest: [12, 8, 0], RightArm: [0, 95, 35], RightForeArm: [0, 0, 0], LeftArm: [30, 0, -70], ...lunge, LeftLeg: [60, 0, 0] }, -0.22)],
      [0.75, pose()],
    ],
  },

  // Djembe: heavy and wide. A full turning sweep, then a two-handed smash.
  djembe_1: {
    markers: { contact: 0.4, release: 0.55 },
    keys: [
      [0, pose()],
      [0.4, pose({ Spine: [8, -28, 0], Chest: [4, -70, 0], RightArm: [0, -60, -5], RightForeArm: [0, 10, 0], LeftArm: [-30, 0, -40], LeftUpLeg: [-20, 0, 15], RightUpLeg: [10, 0, -15], LeftLeg: [30, 0, 0], RightLeg: [30, 0, 0] }, -0.15)],
      [0.55, pose({ Spine: [12, 28, 0], Chest: [6, 72, 0], RightArm: [0, 170, 0], RightForeArm: [0, 0, 0], LeftArm: [0, 0, -30], LeftUpLeg: [-20, 0, 15], RightUpLeg: [10, 0, -15], LeftLeg: [30, 0, 0], RightLeg: [30, 0, 0] }, -0.18)],
      [0.95, pose({ Chest: [3, 15, 0] })],
    ],
  },
  djembe_2: {
    markers: { contact: 0.45, release: 0.6 },
    keys: [
      [0, pose()],
      [0.45, pose({ Spine: [-12, 0, 0], Chest: [-18, 0, 0], Head: [-10, 0, 0], RightArm: [0, 70, -88], RightForeArm: [0, 75, 0], LeftArm: [0, -70, 88], LeftForeArm: [0, -75, 0] }, 0.05)],
      [0.6, pose({ Spine: [28, 0, 0], Chest: [18, 0, 0], RightArm: [0, 90, 45], RightForeArm: [0, 0, 0], LeftArm: [0, -90, -45], LeftForeArm: [0, 0, 0], LeftUpLeg: [-55, 0, 8], LeftLeg: [80, 0, 0], RightUpLeg: [25, 0, -8], RightLeg: [45, 0, 0] }, -0.35)],
      [1.15, pose()],
    ],
  },

  // Talking drum: a fast straight thrust from a coiled guard.
  drum_1: {
    markers: { contact: 0.12, release: 0.22 },
    keys: [
      [0, pose()],
      [0.12, pose({ Chest: [0, -32, 0], RightArm: [0, 30, 20], RightForeArm: [0, 105, 0], RightHand: [0, -20, 0], LeftArm: [-35, 0, -55] }, -0.04)],
      [0.22, pose({ Spine: [18, 8, 0], Chest: [6, 22, 0], RightArm: [0, 95, -5], RightForeArm: [0, 0, 0], RightHand: [0, -40, 0], LeftArm: [30, 0, -60], LeftUpLeg: [-48, 0, 5], LeftLeg: [48, 0, 0], RightUpLeg: [32, 0, -5], RightLeg: [15, 0, 0] }, -0.2)],
      [0.5, pose()],
    ],
  },

  parry: {
    markers: { contact: 0.08, release: 0.2 },
    keys: [
      [0, pose()],
      [0.08, pose({ Chest: [-4, -15, 0], RightArm: [-10, 70, -35], RightForeArm: [0, 80, 0], RightHand: [0, 10, 0], LeftArm: [-20, -10, -45], LeftForeArm: [0, -60, 0], LeftUpLeg: [-15, 0, 8], RightUpLeg: [12, 0, -8], LeftLeg: [20, 0, 0], RightLeg: [20, 0, 0] }, -0.08)],
      [0.2, pose({ Chest: [-4, -15, 0], RightArm: [-10, 72, -38], RightForeArm: [0, 80, 0], RightHand: [0, 10, 0], LeftArm: [-20, -10, -45], LeftForeArm: [0, -60, 0], LeftUpLeg: [-15, 0, 8], RightUpLeg: [12, 0, -8], LeftLeg: [20, 0, 0], RightLeg: [20, 0, 0] }, -0.08)],
      [0.4, pose()],
    ],
  },
  dash: {
    markers: { contact: 0.06, release: 0.22 },
    keys: [
      [0, pose()],
      [0.06, pose({ Spine: [30, 0, 0], Chest: [10, 0, 0], LeftArm: [45, 0, -55], RightArm: [45, 0, 55], LeftUpLeg: [-45, 0, 0], LeftLeg: [70, 0, 0], RightUpLeg: [30, 0, 0], RightLeg: [45, 0, 0] }, -0.22)],
      [0.22, pose({ Spine: [32, 0, 0], Chest: [10, 0, 0], LeftArm: [50, 0, -55], RightArm: [50, 0, 55], LeftUpLeg: [-40, 0, 0], LeftLeg: [65, 0, 0], RightUpLeg: [32, 0, 0], RightLeg: [50, 0, 0] }, -0.2)],
      [0.32, pose()],
    ],
  },
  stagger: {
    markers: { contact: 0.08, release: 0.2 },
    keys: [
      [0, pose()],
      [0.08, pose({ Spine: [-20, 0, 0], Chest: [-15, 10, 0], Head: [-25, 0, 0], LeftArm: [0, 25, -15], RightArm: [0, -25, 15], LeftUpLeg: [18, 0, 5], RightUpLeg: [-10, 0, -5] }, -0.06)],
      [0.2, pose({ Spine: [-12, 0, 0], Chest: [-8, 5, 0], Head: [-12, 0, 0], LeftArm: [0, 15, -30], RightArm: [0, -15, 30] }, -0.04)],
      [0.4, pose()],
    ],
  },
  death: {
    markers: { contact: 0.3, release: 0.7 },
    keys: [
      [0, pose()],
      [0.3, pose({ Spine: [25, 0, 0], Head: [30, 0, 0], LeftUpLeg: [-70, 0, 8], LeftLeg: [110, 0, 0], RightUpLeg: [-55, 0, -8], RightLeg: [115, 0, 0], LeftArm: [0, 0, -80], RightArm: [0, 0, 80] }, -0.45)],
      [0.7, pose({ Hips: [-75, 0, 0], Spine: [-10, 0, 0], Head: [10, 0, 0], LeftUpLeg: [-30, 0, 10], LeftLeg: [50, 0, 0], RightUpLeg: [-20, 0, -10], RightLeg: [40, 0, 0], LeftArm: [0, -30, -20], RightArm: [0, 30, 20] }, -0.72)],
      [1.2, pose({ Hips: [-88, 0, 0], Spine: [-4, 0, 0], LeftUpLeg: [-10, 0, 10], LeftLeg: [15, 0, 0], RightUpLeg: [-8, 0, -12], RightLeg: [10, 0, 0], LeftArm: [0, -40, -10], RightArm: [0, 40, 10] }, -0.8)],
    ],
  },
};

const ease = (t) => t * t * (3 - 2 * t);
const toQ = (deg) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...deg.map(THREE.MathUtils.degToRad), 'XYZ'));

mkdirSync(OUT, { recursive: true });
const force = process.argv.includes('--force');
for (const [name, def] of Object.entries(CLIPS)) {
  // Never overwrite a converted mocap take unless asked.
  const file = new URL(`${name}.json`, OUT);
  if (!force && existsSync(file) && !JSON.parse(readFileSync(file)).source?.startsWith('starter')) {
    console.log(name, 'kept (mocap); --force to replace');
    continue;
  }
  const dur = def.keys[def.keys.length - 1][0];
  const frames = Math.round(dur * FPS) + 1;
  const joints = Object.fromEntries(rig.joints.map((j) => [j.name, []]));
  const hipsY = [];
  for (let f = 0; f < frames; f++) {
    const t = f / FPS;
    let k = 0;
    while (k < def.keys.length - 2 && def.keys[k + 1][0] <= t) k++;
    const [t0, a] = def.keys[k];
    const [t1, b] = def.keys[k + 1];
    const u = ease(THREE.MathUtils.clamp((t - t0) / (t1 - t0), 0, 1));
    for (const j of rig.joints) {
      const q = toQ(a.joints[j.name] ?? [0, 0, 0]).slerp(toQ(b.joints[j.name] ?? [0, 0, 0]), u);
      joints[j.name].push(...q.toArray().map((v) => +v.toFixed(5)));
    }
    hipsY.push(+THREE.MathUtils.lerp(a.hipsY, b.hipsY, u).toFixed(4));
  }
  const clip = { name, fps: FPS, frames, loop: !!def.loop, ...(def.markers && { markers: def.markers }), ...(def.speed && { speed: def.speed }), source: 'starter: hand-keyed poses (tools/make-starter-clips.mjs)', joints, hipsY };
  writeFileSync(new URL(`${name}.json`, OUT), JSON.stringify(clip));
  console.log(name, frames, 'frames');
}
