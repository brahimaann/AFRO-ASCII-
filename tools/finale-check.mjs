// The finale at the Solar Spire, headless: the Marshal's arrival and speech,
// the reveal weakened by the confessions, the Regent riding in, the council
// seeing him, and his fall. Plus: a blow cuts the speech short.
//
//   npm run build && npx vite preview --port 4173 &
//   node tools/finale-check.mjs [http://localhost:4173]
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

const allKeys = () =>
  g(() => {
    const { quest } = window.game;
    for (const k of quest.keys) {
      k.known = true;
      k.taken = true;
    }
    quest.phase = 'return';
  });

await check('At the Spire the Marshal comes for the keys and speaks before the duel', async () => {
  await allKeys();
  await g(() => (window.game.story.handsFallen = 2));
  await g(() => window.game.teleport(70, -305));
  await until(() => window.game.finale.stage === 'arrival');
  const r = await g(() => {
    const { quest, council } = window.game;
    return { label: quest.hudas.a.label, head: document.querySelector('#story .head').textContent, name: council.marshal.name.toUpperCase(), aggro: quest.hudas.aggro };
  });
  assert(r.label === `MARSHAL ${r.name}` && r.head.includes('MARSHAL') && !r.aggro, JSON.stringify(r));
  return `"${r.head}" speaks`;
});

await check('The confessions answer him; he is named Hudas, weakened by each one', async () => {
  const heads = new Set();
  const t0 = Date.now();
  while (Date.now() - t0 < 120000) {
    const s = await g(() => ({ stage: window.game.finale.stage, head: document.querySelector('#story .head').textContent }));
    heads.add(s.head);
    if (s.stage !== 'arrival') break;
    await page.waitForTimeout(250);
  }
  const r = await g(() => {
    const { quest, finale, story } = window.game;
    return { stage: finale.stage, label: quest.hudas.a.label, hp: quest.hudas.hp, max: quest.hudas.a.hp, cut: finale.cut, j: story.journal.at(-1) };
  });
  assert(heads.has('WHAT THE HANDS CONFESSED') && heads.has('HE IS HUDAS'), [...heads].join(' / '));
  assert(r.stage === 'duel' && r.label === 'HUDAS' && r.cut === 50 && r.hp === r.max - 50 && r.j.includes('He is Hudas'), JSON.stringify(r));
  return `${heads.size} banners; HP ${r.max} -> ${r.hp}`;
});

await check('At about 60% Soumba Kanté rides in with her guard', async () => {
  await g(() => {
    const h = window.game.quest.hudas;
    h.hp = Math.floor(h.a.hp * 0.6);
  });
  await until(() => window.game.finale.stage === 'regent');
  const r = await g(() => ({ guards: window.game.finale.regentGuards.length, aggro: window.game.finale.regentGuards.every((e) => e.aggro && e.alive), head: document.querySelector('#story .head').textContent }));
  assert(r.guards === 3 && r.aggro && r.head.includes('SOUMBA'), JSON.stringify(r));
  return `${r.guards} guards; "${r.head}"`;
});

await check('At about 30% the council sees him: his guard breaks faster, the Regent yields', async () => {
  const p0 = await g(() => window.game.quest.hudas.a.posture);
  await g(() => {
    const h = window.game.quest.hudas;
    h.hp = Math.floor(h.a.hp * 0.28);
  });
  await until(() => window.game.finale.stage === 'witness');
  const r = await g(() => ({ posture: window.game.quest.hudas.a.posture, head: document.querySelector('#story .head').textContent, j: window.game.story.journal.at(-1) }));
  assert(r.posture === Math.round(p0 * 0.5) && r.head === 'THE COUNCIL SEES' && r.j.includes('Soumba'), JSON.stringify({ p0, ...r }));
  return `posture ${p0} -> ${r.posture}`;
});

await check('Hudas falls: the journal records it and the griot sings', async () => {
  await g(() => window.game.quest.hudas.hit(99999, 0));
  await until(() => window.game.finale.stage === 'done' && !document.querySelector('#ending').hidden);
  const r = await g(() => ({ phase: window.game.quest.phase, j: window.game.story.journal.at(-1) }));
  assert(r.phase === 'done' && r.j.startsWith('HUDAS FELL'), JSON.stringify(r));
  return r.j;
});

await check('A blow cuts his speech short (fresh game)', async () => {
  await page.goto(`${base}/?director=off&seed=42&quality=high&new=1`);
  await page.waitForFunction(() => window.game && window.game.enemies.list.length > 0, null, { timeout: 60000 });
  await allKeys();
  await g(() => window.game.teleport(70, -305));
  await until(() => window.game.finale.stage === 'arrival');
  await g(() => window.game.quest.hudas.hit(5, 0));
  await until(() => window.game.finale.stage === 'duel', null, 10000);
  const r = await g(() => ({ label: window.game.quest.hudas.a.label, cut: window.game.finale.cut }));
  assert(r.label === 'HUDAS' && r.cut === 0, JSON.stringify(r));
  return 'speech cut, no confessions: no cut';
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
