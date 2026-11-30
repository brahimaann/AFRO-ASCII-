// Save and load playtest, headless: a journey survives a reload.
//
//   npm run build && npx vite preview --port 4173 &
//   node tools/save-check.mjs [http://localhost:4173]
//
// Plays without ?seed (seeded games are never saved), so the continent is
// random; every check reads the seed back from the game.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4173';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const results = [];
const g = (fn, arg) => page.evaluate(fn, arg);
const until = (fn, arg, timeout = 60000) => page.waitForFunction(fn, arg, { timeout, polling: 'raf' });
const boot = async (q = '?director=off') => {
  await page.goto(`${base}/${q}`);
  await page.waitForFunction(() => window.game && window.game.enemies.list.length > 0, null, { timeout: 60000 });
};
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

await boot();
let before;

await check('A first visit starts fresh, with saving on', () =>
  g(() => {
    const welcome = !!document.querySelector('#welcome');
    if (welcome || !window.game.save.enabled) throw new Error(`welcome ${welcome}`);
    return `seed ${window.game.world.continent.seed}`;
  }),
);

await check('A journey under way: a key, the pylon, a stance, the council, a name', async () => {
  // Take the first key the way the combat playtest does.
  await g(() => {
    const k = window.game.quest.keys.find((k) => k.known);
    window.game.teleport(k.x + 10, k.z + 10);
  });
  await until(() => window.game.quest.keys.find((k) => k.known).guarded, null, 30000);
  await g(() => {
    const { quest, player, terrain } = window.game;
    const k = quest.keys.find((k) => k.known);
    for (const e of k.guards) e.hit(99999, 0);
    player.root.position.set(k.x + 1.5, terrain.heightAt(k.x + 1.5, k.z), k.z + 1.5);
  });
  await until(() => window.game.quest.found === 1, null, 30000);
  await g(() => {
    const { pylon, player, council } = window.game;
    pylon.shatter();
    player.setStance('kora');
    council.advance(12);
    window.game.showSong();
  });
  await page.locator('#ending input').fill('Ayo');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  before = await g(() => {
    const { player, honour, council, quest, world } = window.game;
    window.game.save.saveNow();
    return {
      seed: world.continent.seed,
      x: player.root.position.x,
      z: player.root.position.z,
      honour: honour.honour,
      regard: honour.regard.size,
      seats: council.seats.map((s) => s.honour).join(','),
      chronicle: council.chronicle.length,
      head: council.head,
      taken: quest.keys.map((k) => k.taken).join(','),
      known: quest.keys.map((k) => k.known).join(','),
      letters: quest.letters.length,
      stance: player.stance,
      name: window.game.heroName,
    };
  });
  assert(before.honour >= 8 && before.name === 'Ayo', JSON.stringify(before));
  return `honour ${before.honour}, head ${before.head}, named ${before.name}`;
});

await check('After a reload the griot remembers: same land, Honour, council, keys, name', async () => {
  await boot();
  const welcome = await g(() => document.querySelector('#welcome pre')?.textContent ?? '');
  const after = await g(() => {
    const { player, honour, council, quest, world, pylon, restoration } = window.game;
    return {
      seed: world.continent.seed,
      x: player.root.position.x,
      z: player.root.position.z,
      honour: honour.honour,
      regard: honour.regard.size,
      seats: council.seats.map((s) => s.honour).join(','),
      chronicle: council.chronicle.length,
      head: council.head,
      taken: quest.keys.map((k) => k.taken).join(','),
      known: quest.keys.map((k) => k.known).join(','),
      letters: quest.letters.length,
      stance: player.stance,
      name: window.game.heroName,
      pylon: pylon.broken && restoration.restored,
      ledger: window.game.ledger.lines()[2],
    };
  });
  for (const k of ['seed', 'honour', 'regard', 'seats', 'chronicle', 'head', 'taken', 'known', 'letters', 'stance', 'name']) {
    assert(String(after[k]) === String(before[k]), `${k}: ${before[k]} -> ${after[k]}`);
  }
  assert(Math.hypot(after.x - before.x, after.z - before.z) < 0.5, 'moved');
  assert(after.pylon && after.ledger.startsWith('AYO'), JSON.stringify(after));
  assert(welcome.includes('THE GRIOT REMEMBERS YOU') && welcome.includes('AYO') && welcome.includes('KEYS 1/7'), welcome);
  return `seed ${after.seed}, ${after.chronicle} council deeds, keys ${after.taken.split(',').filter((t) => t === 'true').length}/7`;
});

await check('CONTINUE (Enter) closes the card; the game plays on', async () => {
  await page.keyboard.press('Enter');
  const gone = await g(() => !document.querySelector('#welcome'));
  const t0 = await g(() => window.game.council.time);
  await until((t0) => window.game.council.time > t0 + 0.2, t0);
  assert(gone, 'card still up');
  return 'closed';
});

await check('?seed=N neither loads nor overwrites the journey', async () => {
  await boot('?director=off&seed=42');
  const r = await g(() => ({ seed: window.game.world.continent.seed, card: !!document.querySelector('#welcome'), on: window.game.save.enabled }));
  await g(() => window.game.save.saveNow());
  await boot();
  const kept = await g(() => window.game.world.continent.seed);
  assert(r.seed === 42 && !r.card && !r.on && kept === before.seed, JSON.stringify({ ...r, kept }));
  return `kept seed ${kept}`;
});

await check('NEW JOURNEY asks twice, then forgets it all', async () => {
  await page.locator('#welcome .forget').click();
  const armed = await g(() => document.querySelector('#welcome .forget').textContent);
  await Promise.all([page.waitForNavigation(), page.locator('#welcome .forget').click()]);
  await page.waitForFunction(() => window.game && window.game.enemies.list.length > 0, null, { timeout: 60000 });
  const r = await g(() => ({ card: !!document.querySelector('#welcome'), found: window.game.quest.found, honour: window.game.honour.honour, name: window.game.heroName }));
  assert(armed.includes('AGAIN') && !r.card && r.found === 0 && r.honour === 0 && !r.name, JSON.stringify({ armed, ...r }));
  return armed;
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
