// Writes a game clip out as a Mixamo-named .bvh (centimetres), so it can be
// polished in Blender and converted back with bvh2clip.mjs.
//
//   node tools/clip2bvh.mjs src/anim/clips/kora_1.json kora_1.bvh [--variant]
//
// --turn <deg> turns the whole take about the vertical axis.
// --variant writes a deliberately different skeleton (taller, longer legs, an
// extra Spine1 link, finger joints): tools/check-anim.mjs uses it to test
// that bvh2clip retargets correctly.
import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
const [, , inFile, outFile] = process.argv;
const variant = process.argv.includes('--variant');
// --turn <deg>: face the whole take another way (a test of bvh2clip's facing).
const ti = process.argv.indexOf('--turn');
const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ti > 0 ? THREE.MathUtils.degToRad(+process.argv[ti + 1]) : 0);
const c = JSON.parse(readFileSync(inFile));
const rig = JSON.parse(readFileSync(new URL('../src/anim/rig.json', import.meta.url)));
const S = 100 * (variant ? 1.07 : 1);
// Source skeleton: rig joints renamed, Chest split into Spine1 + Spine2, plus fingers.
const J = [];
const add = (name, parent, offset, from) => J.push({ name, parent, offset, from });
for (const j of rig.joints) {
  const n = 'mixamorig:' + (j.name === 'Chest' ? 'Spine2' : j.name);
  const p = j.parent ? 'mixamorig:' + (j.parent === 'Chest' ? 'Spine2' : j.parent) : null;
  const off = j.offset.map((v) => v * S * (variant && /Leg|Foot/.test(j.name) ? 1.12 : 1));
  if (j.name === 'Chest' && variant) {
    add('mixamorig:Spine1', p, off.map((v) => v * 0.5), null);
    add(n, 'mixamorig:Spine1', off.map((v) => v * 0.5), j.name);
  } else add(n, p, off, j.name);
  if (variant && /Hand$/.test(j.name)) {
    const sx = j.name.startsWith('Left') ? 1 : -1;
    add(`mixamorig:${j.name}Index1`, n, [sx * 8, 0, 3], null);
    add(`mixamorig:${j.name}Index2`, `mixamorig:${j.name}Index1`, [sx * 3, 0, 0], null);
  }
}
const kids = (p) => J.filter((j) => j.parent === p);
let txt = 'HIERARCHY\n';
const order = [];
const write = (j, depth) => {
  const pad = '  '.repeat(depth);
  txt += `${pad}${j.parent ? 'JOINT' : 'ROOT'} ${j.name}\n${pad}{\n${pad}  OFFSET ${j.offset.map((v) => v.toFixed(4)).join(' ')}\n`;
  txt += `${pad}  CHANNELS ${j.parent ? 3 : 6} ${j.parent ? '' : 'Xposition Yposition Zposition '}Zrotation Xrotation Yrotation\n`;
  order.push(j);
  const ks = kids(j.name);
  if (ks.length) ks.forEach((k) => write(k, depth + 1));
  else txt += `${pad}  End Site\n${pad}  {\n${pad}    OFFSET 0 5 0\n${pad}  }\n`;
  txt += `${pad}}\n`;
};
write(J[0], 0);
txt += `MOTION\nFrames: ${c.frames}\nFrame Time: ${1 / c.fps}\n`;
const e = new THREE.Euler();
for (let f = 0; f < c.frames; f++) {
  const vals = [];
  for (const j of order) {
    if (!j.parent) vals.push(0, (1 + c.hipsY[f]) * S, 0);
    const q = j.from ? new THREE.Quaternion().fromArray(c.joints[j.from], f * 4) : new THREE.Quaternion();
    if (!j.parent) q.premultiply(turn);
    e.setFromQuaternion(q, 'ZXY');
    vals.push(...[e.z, e.x, e.y].map((v) => THREE.MathUtils.radToDeg(v).toFixed(5)));
  }
  txt += vals.join(' ') + '\n';
}
writeFileSync(outFile, txt);
console.log('wrote', outFile, order.length, 'joints');
