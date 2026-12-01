// The story in chapters and Hudas's agents, headless: chapter banners that move
// on with the keys, the Hands of the Regent on the roads, and Soumba Kanté's
// proclamation in a village.
//
//   npm run build && npx vite preview --port 4173 &
//   node tools/story-check.mjs [http://localhost:4173]
//
// Runs with ?director=off&seed=42. Every check waits on game state.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4173';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(`${base}/?director=off&seed=42&quality=high`);
await page.waitForFunction(() => window.game && window.game.enemies.list.length > 0, null, { timeout: 60000 });

const results = [];
const g = (fn, arg) => page.evaluate(fn, arg);
const until = (fn, arg, timeout = 60000) => page.waitForFunction(fn, arg, { timeout, polling: 'raf' });
async function check(name, fn) {
  try {
    results.push({ name, ok: true, measured: (await fn()) ?? '' });
  } catch (e) {
    results.push({ name, ok: false, measured: String(e.message ?? e).split('\n')[0] });
  }
}
const assert = (c, msg) => {
  if (!c) throw new Error(msg);
};

const takeKeys = (n) =>
  g((n) => {
    const { quest } = window.game;
    for (const k of quest.keys.slice(0, n)) {
      k.known = true;
      k.taken = true;
    }
  }, n);

await check('Chapter I opens with a banner at the start, and goes in the journal', async () => {
  await until(() => window.game.story.chapter === 1);
  const r = await g(() => ({ banner: !document.querySelector('#story').hidden, head: document.querySelector('#story .head').textContent, journal: window.game.story.journal.length }));
  assert(r.banner && r.head.includes('CHAPTER I') && r.journal === 1, JSON.stringify(r));
  return r.head;
});

await check('The first key opens chapter II: Hands of the Regent', async () => {
  await takeKeys(1);
  await until(() => window.game.story.chapter === 2);
  const head = await g(() => document.querySelector('#story .head').textContent);
  assert(head.includes('HANDS OF THE REGENT'), head);
  return head;
});

let ground = null;
await check('A Hand of the Regent comes down the road with two enforcers', async () => {
  ground = await g(() => {
    const { world, terrain } = window.game;
    for (let r = 320; r < 1500; r += 60)
      for (let a = 0; a < 6.28; a += 0.3) {
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        if (world.continent.isSea(x, z) || terrain.riverDist(x, z) < 25) continue;
        return [x, z];
      }
    return null;
  });
  await g(([x, z]) => window.game.teleport(x, z), ground);
  const r = await g(() => {
    const { story, player } = window.game;
    const h = story.spawnHand(player.root.position);
    return h && { label: h.boss.a.label, hp: h.boss.hp, escort: h.escort.length, banner: document.querySelector('#story .head').textContent };
  });
  assert(r && r.label.startsWith('HAND OF THE REGENT') && r.hp === 170 && r.escort === 2 && r.banner.includes('HAND'), JSON.stringify(r));
  return `${r.label}, hp ${r.hp}`;
});

await check('A felled Hand confesses, earns Honour and gives up a key', async () => {
  const before = await g(() => {
    const { story, honour, quest } = window.game;
    for (const e of story.hand.escort) e.hit(999, 0);
    return { honour: honour.honour, known: quest.keys.filter((k) => k.known).length };
  });
  await page.waitForTimeout(500);
  const base = await g(() => window.game.honour.honour);
  await g(() => window.game.story.hand.boss.hit(999, 0));
  await until(() => window.game.story.handsFallen === 1);
  const r = await g(() => {
    const { story, honour, quest } = window.game;
    return { honour: honour.honour, known: quest.keys.filter((k) => k.known).length, j: story.journal.at(-1), head: document.querySelector('#story .head').textContent, deed: honour.deeds.some((d) => d.text === 'A HAND OF THE REGENT FALLS') };
  });
  assert(r.honour >= base + 6 && r.known === before.known + 1 && r.j.includes('confessed') && r.head.includes('CONFESSES') && r.deed, JSON.stringify({ ...r, base, before }));
  return `Honour ${base} -> ${r.honour}; "${r.j.slice(0, 70)}..."`;
});

let site = null;
await check('Three keys open chapter III and name the village where the Regent speaks', async () => {
  await takeKeys(3);
  await until(() => window.game.story.chapter === 3);
  site = await g(() => {
    const p = window.game.story.proclamation;
    return p && { name: p.site.name, x: p.site.x, z: p.site.z, mark: window.game.story.markers().length, obj: window.game.story.objective(window.game.player.root.position) };
  });
  assert(site && site.mark === 1 && site.obj.startsWith('HEAR SOUMBA'), JSON.stringify(site));
  return `${site.name}: "${site.obj}"`;
});

await check('Soumba Kanté stands under guard, speaks, and rides off', async () => {
  await g(([x, z]) => window.game.teleport(x + 40, z), [site.x, site.z]);
  await until(() => !!window.game.story.proclamation.figure);
  const guards = await g(() => window.game.story.proclamation.guards.length);
  await g(([x, z]) => window.game.teleport(x + 8, z), [site.x, site.z]);
  await until(() => window.game.story.proclamation.line >= 0);
  const first = await g(() => document.querySelector('#story .head').textContent);
  await until(() => window.game.story.proclamation.done, null, 120000);
  const r = await g(() => ({ fig: window.game.story.proclamation.figure, j: window.game.story.journal.at(-1), marks: window.game.story.markers().length }));
  assert(guards === 4 && first.includes('SOUMBA') && r.fig === null && r.j.startsWith('SOUMBA KANTÉ spoke') && r.marks === 0, JSON.stringify({ guards, first, ...r }));
  return `${guards} guards; first words by "${first}"`;
});

await check('Five and seven keys open chapters IV and V', async () => {
  await takeKeys(5);
  await until(() => window.game.story.chapter === 4);
  const four = await g(() => document.querySelector('#story .head').textContent);
  await takeKeys(7);
  await until(() => window.game.story.chapter === 5);
  const five = await g(() => document.querySelector('#story .head').textContent);
  assert(four.includes('SEAL OF THE HOST') && five.includes('SOLAR SPIRE'), `${four} / ${five}`);
  return `${four} / ${five}`;
});

await check('The journal is in the ledger and saved with the journey', async () => {
  const r = await g(() => {
    const { story, ledger, save } = window.game;
    const s = save.snapshot().story;
    return { ledger: ledger.lines().join('\n').includes('THE STORY SO FAR'), chapter: s.chapter, j: s.journal.length, hands: s.hands, proc: s.proclamation, live: story.journal.length };
  });
  assert(r.ledger && r.chapter === 5 && r.j === r.live && r.j >= 6 && r.hands === 1 && r.proc && r.proc.done, JSON.stringify(r));
  return `chapter ${r.chapter}, ${r.j} entries`;
});

await check('No page errors', () => {
  if (errors.length) throw new Error(errors.slice(0, 3).join(' | '));
});

await browser.close();
const w = Math.max(...results.map((r) => r.name.length));
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name.padEnd(w)}  ${r.measured}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
