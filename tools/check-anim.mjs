// Round-trip check for the motion pipeline: every starter clip is written out
// as a .bvh on a different skeleton (taller, longer legs, Mixamo names with
// colons, an extra spine link, fingers, turned 90 degrees), converted back
// with bvh2clip.mjs, and compared joint by joint.
//
//   npm run check:anim
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'anim-check-'));
const clips = new URL('../src/anim/clips/', import.meta.url).pathname;
const tool = (name) => new URL(name, import.meta.url).pathname;
let fail = 0;
for (const f of readdirSync(clips).filter((f) => f.endsWith('.json'))) {
  const a = JSON.parse(readFileSync(join(clips, f)));
  const bvh = join(dir, f.replace('.json', '.bvh'));
  execFileSync('node', [tool('clip2bvh.mjs'), join(clips, f), bvh, '--variant', '--turn', '90']);
  const out = join(dir, f);
  // Facing is found from the first frame; death checks the --face option instead.
  const face = a.name === 'death' ? ['--face', '-90'] : [];
  execFileSync('node', [tool('bvh2clip.mjs'), bvh, '--out', out, '--exaggerate', '1', '--no-poses', '--start', '0', ...face]);
  const b = JSON.parse(readFileSync(out));
  let worst = 0;
  for (const j of Object.keys(a.joints)) {
    for (let k = 0; k < a.frames; k++) {
      const p = a.joints[j].slice(k * 4, k * 4 + 4);
      const q = b.joints[j].slice(k * 4, k * 4 + 4);
      const d = Math.abs(p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3]);
      worst = Math.max(worst, (2 * Math.acos(Math.min(1, d)) * 180) / Math.PI);
    }
  }
  const ok = worst < 1 && b.frames === a.frames;
  if (!ok) fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${a.name.padEnd(10)} worst joint error ${worst.toFixed(2)} deg`);
}
process.exit(fail ? 1 : 0);
