// Converts a mocap take (.bvh) into a game clip for the hero rig.
//
//   node tools/bvh2clip.mjs <take.bvh> --name kora_1 [options]
//
// Works with .bvh from HY-Motion, MoMask, video2mocap, MocapAnything, CMU,
// Mixamo (exported as bvh) or any T-pose skeleton: joints are matched by name
// (src/anim/rig.json "aliases"), and everything else (fingers, toes, eyes,
// face, extra spine links) is dropped.
//
// Options
//   --name <clip>         output name; the file goes to src/anim/clips/<clip>.json
//   --out <file.json>     write somewhere else instead
//   --start <s> --end <s> trim the take (seconds)
//   --fps <n>             resample rate (default 30)
//   --speed <x>           play faster (>1) or slower before sampling
//   --loop                make it loop: blends the last 15% into the start
//   --exaggerate <k>      push arms and torso k times further from their average
//                         pose (default 1.3; 1 = off). Legs stay as recorded.
//   --poses               pose-to-pose: keep only the key poses (where the
//                         motion slows down) and ease between them, so the
//                         move holds on its strong poses (default on for
//                         one-shots; --no-poses to keep every frame)
//   --mirror              swap left and right (a left-handed take)
//   --face <deg>          turn the take about the vertical axis (default: auto,
//                         so the first frame faces +z like the game)
//   --contact <s> --release <s>
//                         attack timing markers in output seconds; default:
//                         found from the right hand's speed (fastest stretch)
//   --run-speed <u/s>     for a run cycle: the ground speed it was made for
//
// The result is checked into src/anim/clips and bundled; preview it with
//   npx vite --open "/tools/preview/?clip=<name>&grid=1"
import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { BVHLoader } from 'three/examples/jsm/loaders/BVHLoader.js';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--') && !/^-?\d/.test(a) && args[args.indexOf(a) - 1]?.startsWith('--') !== true);
const opt = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
const flag = (k) => args.includes(`--${k}`);
if (!file) {
  console.error('usage: node tools/bvh2clip.mjs take.bvh --name kora_1 [--loop] [--exaggerate 1.3] [--no-poses] ...');
  process.exit(1);
}

const rig = JSON.parse(readFileSync(new URL('../src/anim/rig.json', import.meta.url)));
const FPS = +opt('fps', 30);
const name = opt('name', file.replace(/^.*[\\/]/, '').replace(/\.bvh$/i, ''));
const loop = flag('loop');
const k = +opt('exaggerate', 1.3);
const poses = flag('poses') || (!loop && !flag('no-poses'));
const speedUp = +opt('speed', 1);

// ---------------------------------------------------------------- source

const bvh = new BVHLoader().parse(readFileSync(file, 'utf8'));
const bones = bvh.skeleton.bones;
// Names like "mixamorig:Hips" break three's track binding; make them safe.
for (const b of bones) b.name = THREE.PropertyBinding.sanitizeNodeName(b.name.replace(/[:|]/g, '_'));
for (const t of bvh.clip.tracks) {
  const dot = t.name.lastIndexOf('.');
  t.name = THREE.PropertyBinding.sanitizeNodeName(t.name.slice(0, dot).replace(/[:|]/g, '_')) + t.name.slice(dot);
}
const srcRoot = bones[0];
const norm = (s) =>
  s
    .replace(/^.*[:|]/, '')
    .replace(/^mixamorig\d*_?/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
// Rig joint -> source bone, by the first alias that matches.
const map = {};
const taken = new Set();
for (const j of rig.joints) {
  for (const alias of rig.aliases[j.name] ?? []) {
    const b = bones.find((b) => !taken.has(b) && norm(b.name) === alias);
    if (b) {
      map[j.name] = b;
      taken.add(b);
      break;
    }
  }
}
const missing = rig.joints.filter((j) => !map[j.name]).map((j) => j.name);
if (missing.length) console.warn('no source joint for', missing.join(', '), '(they keep the rest pose)');
console.log('joints:', Object.entries(map).map(([a, b]) => (norm(b.name) === a.toLowerCase() ? a : `${a}<-${b.name}`)).join(' '));

const mixer = new THREE.AnimationMixer(srcRoot);
const action = mixer.clipAction(bvh.clip);
// Play once and hold the end: a looping action wraps to frame 0 exactly at its last frame.
action.setLoop(THREE.LoopOnce, 1);
action.clampWhenFinished = true;
action.play();
const pose = (t) => {
  mixer.setTime(t);
  srcRoot.updateMatrixWorld(true);
};

// Rest pose: every BVH joint has an identity rest rotation, offsets give the shape.
const restPos = {};
const restQ = {};
{
  const saved = bones.map((b) => [b.position.clone(), b.quaternion.clone()]);
  // BVHLoader leaves the bones at their offsets before any animation runs.
  action.stop();
  bones.forEach((b) => b.quaternion.identity());
  srcRoot.position.set(0, 0, 0);
  srcRoot.updateMatrixWorld(true);
  for (const [j, b] of Object.entries(map)) {
    restPos[j] = b.getWorldPosition(new THREE.Vector3());
    restQ[j] = b.getWorldQuaternion(new THREE.Quaternion());
  }
  bones.forEach((b, i) => {
    b.position.copy(saved[i][0]);
    b.quaternion.copy(saved[i][1]);
  });
  action.play();
}

// ---------------------------------------------------------------- target rest

const parentOf = Object.fromEntries(rig.joints.map((j) => [j.name, j.parent]));
const childOf = {};
for (const j of rig.joints) if (j.parent && !childOf[j.parent]) childOf[j.parent] = j.name;
// The arm chain's first child is the Arm, the spine's is Chest... prefer the main limb child.
Object.assign(childOf, { Hips: 'Spine', Chest: 'Neck' });
const tgtRestPos = {};
for (const j of rig.joints) {
  const o = new THREE.Vector3().fromArray(j.offset);
  tgtRestPos[j.name] = j.parent ? o.add(tgtRestPos[j.parent]) : o;
}

// Per joint: the rest correction R so that the target bone points where the
// source bone points (both rests are T-poses, but limb proportions and small
// angles differ). Leaves (head, hands, feet) need none.
const R = {};
for (const j of rig.joints) {
  const c = childOf[j.name];
  R[j.name] = new THREE.Quaternion();
  if (!c || !map[j.name] || !map[c]) continue;
  const ds = restPos[c].clone().sub(restPos[j.name]).normalize();
  const dt = tgtRestPos[c].clone().sub(tgtRestPos[j.name]).normalize();
  R[j.name].setFromUnitVectors(dt, ds);
}

// Scale: leg length (hip to foot) of each skeleton.
const legLen = (P, side) => P[`${side}UpLeg`] && P[`${side}Foot`] ? P[`${side}UpLeg`].distanceTo(P[`${side}Leg`] ?? P[`${side}Foot`]) + (P[`${side}Leg`] ? P[`${side}Leg`].distanceTo(P[`${side}Foot`]) : 0) : 0;
const srcLeg = legLen(restPos, 'Left') || legLen(restPos, 'Right') || 1;
const tgtLeg = legLen(tgtRestPos, 'Left');
const scale = tgtLeg / srcLeg;

// ---------------------------------------------------------------- sample

// Many takes open on reference T-pose frames; skip them unless --start is given.
const frameTime = bvh.clip.tracks[0].times[1] ?? 1 / 30;
const restLike = (t) => {
  pose(t);
  return Object.entries(map)
    .filter(([j]) => /Spine|Chest|Arm|UpLeg/.test(j))
    .every(([j, b]) => b.getWorldQuaternion(new THREE.Quaternion()).angleTo(restQ[j]) < 0.12);
};
let t0 = +opt('start', 0);
if (opt('start') === undefined) {
  let t = 0;
  while (t < Math.min(1, bvh.clip.duration * 0.25) && restLike(t)) t += frameTime;
  if (t > 0) {
    t0 = t;
    console.log(`skipping ${Math.round(t / frameTime)} reference T-pose frame(s) at the start`);
  }
}
const t1 = Math.min(+opt('end', bvh.clip.duration), bvh.clip.duration);
const frames = Math.max(2, Math.round(((t1 - t0) / speedUp) * FPS) + 1);
const sampleTime = (f) => t0 + (f / FPS) * speedUp;

// Facing: turn so the first frame faces +z (hips forward from the left/right hip line).
let face = opt('face') !== undefined ? THREE.MathUtils.degToRad(+opt('face')) : null;
if (face === null) {
  pose(sampleTime(0));
  const l = map.LeftUpLeg?.getWorldPosition(new THREE.Vector3());
  const r = map.RightUpLeg?.getWorldPosition(new THREE.Vector3());
  if (l && r) {
    const across = l.sub(r).setY(0).normalize(); // character's left
    const fwd = new THREE.Vector3(0, 1, 0).cross(across).multiplyScalar(-1); // left x up = back, so negate
    face = -Math.atan2(fwd.x, fwd.z);
  } else face = 0;
}
const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), face);

const out = Object.fromEntries(rig.joints.map((j) => [j.name, []]));
const hipsAbsY = [];
let footMin = Infinity;
const world = {};
const swap = (n) => (n.startsWith('Left') ? 'Right' + n.slice(4) : n.startsWith('Right') ? 'Left' + n.slice(5) : n);
for (let f = 0; f < frames; f++) {
  pose(sampleTime(f));
  for (const j of rig.joints) {
    const src = map[flag('mirror') ? swap(j.name) : j.name];
    let w;
    if (src) {
      // Delta from the source rest, in world space (rest is identity, so it is the world rotation).
      const ws = src.getWorldQuaternion(new THREE.Quaternion()).multiply(restQ[flag('mirror') ? swap(j.name) : j.name].clone().invert());
      if (flag('mirror')) ws.set(ws.x, -ws.y, -ws.z, ws.w);
      // Turning the whole take is a rotation applied on the world side.
      w = turn.clone().multiply(ws).multiply(R[j.name]);
    } else {
      // Not in the take: keep the rest pose relative to the parent.
      w = j.parent ? world[j.parent].clone() : new THREE.Quaternion();
    }
    world[j.name] = w;
    const local = j.parent ? world[j.parent].clone().invert().multiply(w) : w;
    out[j.name].push(local);
  }
  hipsAbsY.push(map.Hips.getWorldPosition(new THREE.Vector3()).y);
  for (const s of ['LeftFoot', 'RightFoot']) if (map[s]) footMin = Math.min(footMin, map[s].getWorldPosition(new THREE.Vector3()).y);
}
// Hips height: lowest foot touches the rig's foot height.
const tgtFootY = tgtRestPos.LeftFoot.y;
const hipsY = hipsAbsY.map((y) => (y - footMin) * scale + tgtFootY - tgtRestPos.Hips.y);

// Keep quaternion signs continuous so blending never takes the long way round.
for (const list of Object.values(out)) for (let f = 1; f < list.length; f++) if (list[f].dot(list[f - 1]) < 0) list[f].set(-list[f].x, -list[f].y, -list[f].z, -list[f].w);

// ---------------------------------------------------------------- stylise

// 1. Exaggerate: arms and torso swing further from their average pose.
const BIG = /Spine|Chest|Neck|Shoulder|Arm|ForeArm/;
if (k !== 1) {
  for (const [j, list] of Object.entries(out)) {
    if (!BIG.test(j)) continue;
    const mean = new THREE.Quaternion(0, 0, 0, 0);
    for (const q of list) mean.set(mean.x + q.x, mean.y + q.y, mean.z + q.z, mean.w + q.w);
    mean.normalize();
    const inv = mean.clone().invert();
    for (const q of list) {
      // q = mean * d; scale d's angle by k.
      const d = inv.clone().multiply(q);
      if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
      const ang = 2 * Math.acos(Math.min(1, d.w));
      if (ang < 1e-5) continue;
      const axis = new THREE.Vector3(d.x, d.y, d.z).normalize();
      q.copy(mean).multiply(new THREE.Quaternion().setFromAxisAngle(axis, Math.min(Math.PI * 0.95, ang * k)));
    }
  }
}

// 2. Angular speed per frame (radians per second, summed over the upper body), used for keys and markers.
const speedAt = (f) => {
  if (f <= 0 || f >= frames) return 0;
  let s = 0;
  for (const [j, list] of Object.entries(out)) if (BIG.test(j) || j === 'Hips') s += list[f - 1].angleTo(list[f]);
  return s * FPS;
};
const speed = Array.from({ length: frames }, (_, f) => speedAt(f));
const smooth = speed.map((_, f) => (speed[Math.max(0, f - 1)] + speed[f] * 2 + speed[Math.min(frames - 1, f + 1)]) / 4);

// 3. Pose-to-pose: keep the frames where the motion slows (local minima), ease between them.
let keyFrames = null;
if (poses) {
  keyFrames = [0];
  const minGap = Math.max(3, Math.round(FPS * 0.1));
  for (let f = 1; f < frames - 1; f++) {
    if (smooth[f] <= smooth[f - 1] && smooth[f] < smooth[f + 1] && f - keyFrames[keyFrames.length - 1] >= minGap) keyFrames.push(f);
  }
  if (frames - 1 - keyFrames[keyFrames.length - 1] < minGap) keyFrames.pop();
  keyFrames.push(frames - 1);
  const ease = (u) => u * u * (3 - 2 * u);
  for (const list of [...Object.values(out)]) {
    const keys = keyFrames.map((f) => list[f].clone());
    for (let i = 0; i < keyFrames.length - 1; i++) {
      const a = keyFrames[i];
      const b = keyFrames[i + 1];
      for (let f = a + 1; f < b; f++) list[f].copy(keys[i]).slerp(keys[i + 1], ease((f - a) / (b - a)));
    }
  }
  const hk = keyFrames.map((f) => hipsY[f]);
  for (let i = 0; i < keyFrames.length - 1; i++) {
    const a = keyFrames[i];
    const b = keyFrames[i + 1];
    for (let f = a + 1; f < b; f++) hipsY[f] = THREE.MathUtils.lerp(hk[i], hk[i + 1], ease((f - a) / (b - a)));
  }
}

// 4. Loop seam: blend the tail into the head.
if (loop) {
  const n = Math.max(2, Math.round(frames * 0.15));
  for (const list of Object.values(out)) {
    for (let i = 0; i < n; i++) {
      const f = frames - n + i;
      list[f].slerp(list[0], (i + 1) / n);
    }
  }
  for (let i = 0; i < n; i++) {
    const f = frames - n + i;
    hipsY[f] = THREE.MathUtils.lerp(hipsY[f], hipsY[0], (i + 1) / n);
  }
}

// 5. Markers: the blade hand's fastest stretch is the cut.
let markers;
if (!loop) {
  let contact = opt('contact') !== undefined ? +opt('contact') : null;
  let release = opt('release') !== undefined ? +opt('release') : null;
  if (contact === null || release === null) {
    // Right hand linear speed in the retargeted rig, from the arm chain's rotations.
    const chain = ['Hips', 'Spine', 'Chest', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand'];
    const handPos = (f) => {
      const m = new THREE.Matrix4();
      for (const j of chain) {
        const off = new THREE.Vector3().fromArray(rig.joints.find((x) => x.name === j).offset);
        m.multiply(new THREE.Matrix4().compose(off, out[j][f], new THREE.Vector3(1, 1, 1)));
      }
      return new THREE.Vector3().setFromMatrixPosition(m);
    };
    const hs = [0];
    for (let f = 1; f < frames; f++) hs.push(handPos(f).distanceTo(handPos(f - 1)) * FPS);
    if (process.env.DEBUG) console.log("hand speed", hs.slice(0, 12).map((v) => v.toFixed(2)).join(" "));
    const peak = hs.indexOf(Math.max(...hs));
    const thr = hs[peak] * 0.5;
    let a = peak;
    let b = peak;
    while (a > 0 && hs[a - 1] > thr) a--;
    while (b < frames - 1 && hs[b + 1] > thr) b++;
    contact ??= a / FPS;
    release ??= Math.max(b, a + 1) / FPS;
  }
  markers = { contact: +contact.toFixed(3), release: +release.toFixed(3) };
}

const clip = {
  name,
  fps: FPS,
  frames,
  loop,
  ...(markers && { markers }),
  ...(opt('run-speed') && { speed: +opt('run-speed') }),
  source: `mocap: ${file.replace(/^.*[\\/]/, '')} (bvh2clip: exaggerate ${k}${poses ? `, ${keyFrames.length} key poses` : ''}${flag('mirror') ? ', mirrored' : ''})`,
  joints: Object.fromEntries(Object.entries(out).map(([j, list]) => [j, list.flatMap((q) => q.toArray().map((v) => +v.toFixed(5)))])),
  hipsY: hipsY.map((y) => +y.toFixed(4)),
};
const dest = opt('out') ?? new URL(`../src/anim/clips/${name}.json`, import.meta.url);
writeFileSync(dest, JSON.stringify(clip));
console.log(`${name}: ${frames} frames @${FPS} (${((frames - 1) / FPS).toFixed(2)}s), scale ${scale.toFixed(3)}, face ${THREE.MathUtils.radToDeg(face).toFixed(0)}°${keyFrames ? `, key poses at ${keyFrames.map((f) => (f / FPS).toFixed(2)).join(' ')}` : ''}${markers ? `, contact ${markers.contact}s release ${markers.release}s` : ''}`);
console.log('->', dest instanceof URL ? dest.pathname : dest);
