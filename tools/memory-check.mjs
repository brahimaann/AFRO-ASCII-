// The remembered, headless: a hundred historical figures with no years in game
// text, memorials in villages, residents who remember, keys named for figures,
// the ledger, the save and the griot's song.
//
//   npm run build && npx vite preview --port 4173 &
//   node tools/memory-check.mjs [http://localhost:4173]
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

import { readFileSync } from 'node:fs';
const data = JSON.parse(readFileSync(new URL('../src/folk/figures.json', import.meta.url), 'utf8'));

await check('A hundred figures across fifteen peoples, and not one year in game text', async () => {
  const peoples = new Set(data.figures.map((f) => f.people));
  const dated = data.figures.filter((f) => [f.short, f.known, f.who, f.line, f.verse].some((t) => /\d|\b(BCE?|CE|AD|century)\b/.test(t)));
  const pairs = [...data.pairings.map((p) => p.line), ...data.keys.map((k) => k.title)].filter((t) => /\d/.test(t));
  const women = data.figures.length;
  assert(data.figures.length === 100 && peoples.size === 15 && !dated.length && !pairs.length && data.keys.length === 7, JSON.stringify({ n: data.figures.length, p: peoples.size, dated: dated.map((f) => f.short) }));
  return `${women} figures, ${peoples.size} peoples, ${data.pairings.length} pairings, ${data.keys.length} key figures`;
});

let site = null;
await check('Every village keeps a memorial; reading it [E] remembers the figure', async () => {
  site = await g(() => {
    const { world, terrain, player } = window.game;
    const p = player.root.position;
    const s = world.continent.sitesNear(p.x, p.z, 900, (x, z) => terrain.riverDist(x, z)).filter((s) => s.kind === 'village').sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
    return { id: s.id, x: s.x, z: s.z, name: s.name };
  });
  await g(([x, z]) => window.game.teleport(x + 25, z), [site.x, site.z]);
  await until((id) => window.game.memory.memorials.has(id), site.id);
  const m = await g((id) => {
    const m = window.game.memory.memorials.get(id);
    return { x: m.pos.x, z: m.pos.z, short: m.figure.short, people: m.figure.people, site: m.site.culture };
  }, site.id);
  // Stand beside the stone, clear of the residents.
  await g(([x, z]) => {
    window.game.teleport(x + 1.6, z);
    for (const f of window.game.town.folk.values()) if (Math.hypot(f.pos.x - x, f.pos.z - z) < 4) f.pos.x += 9;
  }, [m.x, m.z]);
  await until(() => /READ/.test(document.querySelector('#prompt').textContent));
  await page.keyboard.press('e');
  await until(() => window.game.memory.remembered.size === 1);
  const r = await g(() => ({ head: document.querySelector('#story .head').textContent, shown: !document.querySelector('#story').hidden, text: document.querySelector('#story .text').textContent }));
  assert(m.people === m.site && r.shown && r.head.startsWith(m.short.toUpperCase()) && r.text.length > 60, JSON.stringify({ m, r }));
  return `${site.name}: ${r.head}`;
});

await check('Residents remember their own, and now and then a mirror across the sea', async () => {
  const r = await g(() => {
    const { town, memory } = window.game;
    const f = [...town.folk.values()].find((f) => !f.road);
    const before = memory.remembered.size;
    // remembers() tells a mirror tale across the sea 30% of the time (no
    // parenthesised name); pin the dice so this check reads the own-people line.
    const rnd = Math.random;
    Math.random = () => 0.5;
    const own = town.remembers(f);
    Math.random = rnd;
    const mid = memory.remembered.size;
    const pair = memory.speak('yanga-chica', 0, () => 0);
    return { own, pair, before, mid, after: memory.remembered.size, has: memory.remembered.has('Gaspar Yanga') && memory.remembered.has('Benkos Biohó') };
  });
  assert(r.own.includes('(') && r.mid >= r.before && r.pair.includes('Yanga') && r.has, JSON.stringify(r));
  return `"${r.own.slice(0, 80)}..."`;
});

await check('Each Balafon key rings for one of seven figures', async () => {
  await g(() => {
    const k = window.game.quest.keys[0];
    k.known = true;
    k.taken = true;
  });
  await until(() => window.game.story.keysSung === 1);
  const r = await g(() => ({ j: window.game.story.journal.find((l) => l.includes('KEY OF FIRST CROSSING')), has: window.game.memory.remembered.has('Tin Hinan') }));
  assert(r.j && r.j.includes('Tin Hinan') && r.has, JSON.stringify(r));
  return r.j.slice(0, 90) + '...';
});

await check('The council raises a cup to the remembered', async () => {
  const r = await g(() => window.game.memory.toast('wagadu-manden', () => 0));
  assert(r && r.where.includes('council toast'), JSON.stringify(r));
  return `${r.short}, ${r.known}`;
});

await check('The ledger and the save keep the remembered; the griot sings their verses', async () => {
  const r = await g(() => {
    const { ledger, save, memory, showSong } = window.game;
    showSong();
    return { ledger: ledger.lines().join('\n'), saved: save.snapshot().remembered, n: memory.remembered.size, song: document.querySelector('#ending .song').textContent };
  });
  assert(r.ledger.includes('THE REMEMBERED') && r.saved.length === r.n && r.n >= 4 && r.song.includes('old names'), JSON.stringify({ ...r, ledger: r.ledger.slice(-300), song: r.song.slice(-300) }));
  return `${r.n} remembered`;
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
