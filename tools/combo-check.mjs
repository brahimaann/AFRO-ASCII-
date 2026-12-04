// Combos and the first key, headless.
//
//   npm run build && npx vite preview --port 4173 &
//   node tools/combo-check.mjs [http://localhost:4173]
//
// Checks the stance mixes, the Wind Step dash strike, the chain counter, the
// one-blade-at-a-time rule, the risen-at-the-checkpoint rule, and that a
// simple scripted player can walk up to the first key, beat its guards and
// take it: once while parrying, once only mashing attacks.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4173';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
// Low tier: the bot fights in real time, and software GL is slow.
await page.goto(`${base}/?director=off&seed=42&quality=low&new=1`);
await page.waitForFunction(() => window.game && window.game.enemies.list.length > 0, null, { timeout: 90000 });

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
/** Hero at (x, z), full health, the garrison back home. */
const place = (x, z) =>
  g(([x, z]) => {
    const { player, enemies } = window.game;
    window.game.teleport(x, z);
    player.respawn(player.root.position.clone());
    enemies.reset();
  }, [x, z]);

await g(() => (window.__first = window.game.quest.keys.findIndex((k) => k.known)));

/** Records every named move and hit count the hero's swings carry. */
await g(() => {
  const p = window.game.player;
  window.__moves = [];
  const upd = p.update.bind(p);
  p.update = (...a) => {
    upd(...a);
    if (p.swing) window.__moves.push({ stance: p.swing.stance, move: p.swing.move, damage: p.swing.damage });
  };
});

await check('Stance mix: kora into djembe is FALLING RAIN, harder than a plain djembe swing', async () => {
  await place(20, 30);
  await g(() => {
    window.__moves.length = 0;
    const p = window.game.player;
    p.setStance('kora');
    p.attack();
  });
  // Switch stance and strike again while the kora swing is out.
  await until(() => window.game.player.stateTime > 0.03 && window.game.player.state === 'attack');
  await g(() => {
    const p = window.game.player;
    p.setStance('djembe');
    p.attack();
  });
  await until(() => window.__moves.some((m) => m.stance === 'djembe'), null, 30000);
  const r = await g(() => window.__moves);
  const mix = r.find((m) => m.stance === 'djembe');
  assert(mix.move === 'FALLING RAIN', JSON.stringify(r));
  // A plain first djembe swing does 22.
  assert(mix.damage > 22, `damage ${mix.damage}`);
  return `${r.map((m) => `${m.stance}${m.move ? ` "${m.move}"` : ''} ${Math.round(m.damage)}`).join(' -> ')}`;
});

await check('Wind Step: a strike straight out of a dash lunges', async () => {
  await place(20, 30);
  await until(() => window.game.player.state === 'idle');
  // Dash along +x, and strike on the first frame after it ends.
  await g(
    () =>
      new Promise((done) => {
        window.__moves.length = 0;
        const p = window.game.player;
        p.setStance('kora');
        p.dash({ x: 1, y: 0, lengthSq: () => 1 });
        const tick = () => {
          if (p.state !== 'dash') {
            p.attack();
            return done();
          }
          requestAnimationFrame(tick);
        };
        tick();
      }),
  );
  await until(() => window.__moves.length > 0, null, 30000);
  const m = await g(() => window.__moves[0]);
  assert(m.move === 'WIND STEP', JSON.stringify(m));
  return `${m.move}, ${Math.round(m.damage)} damage`;
});

await check('Chain: landed hits build a counter and a damage bonus; a hit taken ends it', async () => {
  await place(-10, -13);
  const r = await g(
    () =>
      new Promise((done) => {
        const { player, enemies } = window.game;
        for (const e of enemies.list) if (e.kind === 'scout') { e.hp = 0; e.killedBy = 'npc'; e.enter('dead'); }
        const enf = enemies.list.find((e) => e.kind === 'enforcer');
        enf.hp = 9999;
        // Straight ahead of him, inside the aim cone.
        const f = player.facing;
        enf.position.copy(player.root.position).add({ x: Math.sin(f) * 2.2, y: 0, z: Math.cos(f) * 2.2 });
        player.setStance('kora');
        let best = 0;
        const t0 = performance.now();
        const tick = () => {
          best = Math.max(best, player.chain);
          if (player.state !== 'attack') player.attack();
          if (best >= 4) return done({ ok: true, chain: best, shown: document.getElementById('chain').classList.contains('on') });
          if (performance.now() - t0 > 60000) return done({ ok: false, chain: best });
          requestAnimationFrame(tick);
        };
        tick();
      }),
  );
  assert(r.ok && r.shown, JSON.stringify(r));
  await g(() => window.game.player.takeHit(5, window.game.player.root.position.clone().add({ x: 1, y: 0, z: 0 })));
  const after = await g(() => window.game.player.chain);
  assert(after === 0, `chain after a hit ${after}`);
  return `chain reached ${r.chain}, counter shown; 0 after a hit`;
});

await check('One blade at a time: two guards never wind up at the hero together', async () => {
  await place(-10, -13);
  const r = await g(
    () =>
      new Promise((done) => {
        const { player, enemies } = window.game;
        const t0 = performance.now();
        let both = 0;
        let windups = 0;
        let was = 0;
        const tick = () => {
          player.hp = 100;
          const n = enemies.list.filter((e) => e.alive && e.state === 'telegraph' && e.foe === null).length;
          if (n >= 2) both++;
          if (n > was) windups++;
          was = n;
          if (performance.now() - t0 > 25000) return done({ both, windups });
          requestAnimationFrame(tick);
        };
        for (const e of enemies.list) {
          e.aggro = true;
          e.grudge = 'player';
          e.position.copy(player.root.position).add({ x: Math.random() * 4 - 2, y: 0, z: 2 + Math.random() * 2 });
          e.enter('combat');
        }
        tick();
      }),
  );
  assert(r.windups >= 3 && r.both === 0, JSON.stringify(r));
  return `${r.windups} wind-ups, never two at once`;
});

/**
 * The first key, played by a bot: walk in from 60 m out, fight the guards
 * (parrying on the cue if asked, djembe to break guards, kora on the broken),
 * then step onto the plinth. Reports HP left, deaths, and time.
 */
const fightForKey = (parry) =>
  g(
    (parry) =>
      new Promise((done) => {
        const { player, quest, enemies, terrain, keys } = window.game;
        const k = quest.keys[window.__first];
        window.game.teleport(k.x + 42, k.z + 42);
        player.respawn(player.root.position.clone());
        enemies.reset();
        keys.clear();
        let deaths = 0;
        let lowest = 100;
        const t0 = performance.now();
        const press = (dx, dz) => {
          keys.clear();
          // Yaw 0: +x is D, -z is W.
          if (dx > 0.4) keys.add('d');
          if (dx < -0.4) keys.add('a');
          if (dz < -0.4) keys.add('w');
          if (dz > 0.4) keys.add('s');
        };
        const tick = () => {
          const p = player.root.position;
          lowest = Math.min(lowest, player.hp);
          if (player.state === 'dead') {
            deaths++;
            keys.clear();
            // Rise again (at the checkpoint) as a player would.
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r' }));
            window.dispatchEvent(new KeyboardEvent('keyup', { key: 'r' }));
          }
          if (k.taken) {
            keys.clear();
            return done({ ok: true, hp: Math.round(player.hp), lowest: Math.round(lowest), deaths, s: Math.round((performance.now() - t0) / 1000) });
          }
          if (performance.now() - t0 > 240000 || deaths > 5) {
            keys.clear();
            return done({ ok: false, deaths, guards: k.guards.map((e) => Math.round(e.hp)), hp: Math.round(player.hp) });
          }
          const foes = k.guarded ? k.guards.filter((e) => e.alive) : [];
          if (!foes.length) {
            press(k.x - p.x, k.z - p.z);
          } else {
            foes.sort((a, b) => a.position.distanceTo(p) - b.position.distanceTo(p));
            const e = foes[0];
            const cued = foes.find((f) => f.state === 'telegraph' && f.windowCued && f.position.distanceTo(p) < 5);
            const d = e.position.distanceTo(p);
            if (parry && cued && player.state !== 'parry' && player.state !== 'stagger') {
              keys.clear();
              player.parry();
              player.releaseGuard();
            } else if (d > 2.6) {
              press(e.position.x - p.x, e.position.z - p.z);
            } else {
              keys.clear();
              player.setStance(e.state === 'staggered' ? 'kora' : 'djembe');
              if (player.state !== 'attack' || player.stateTime > 0.15) player.attack();
            }
          }
          requestAnimationFrame(tick);
        };
        tick();
      }),
    parry,
  );

await check('The first key: walked to, its guards beaten while parrying, taken', async () => {
  const r = await fightForKey(true);
  assert(r.ok, JSON.stringify(r));
  return `taken in ${r.s} s, ${r.deaths} falls, lowest HP ${r.lowest}`;
});

await check('The first key, mashing attacks only (no parries)', async () => {
  await g(() => {
    // Put the key back with fresh guards.
    const k = window.game.quest.keys[window.__first];
    k.taken = false;
    k.guarded = false;
    k.guards = [];
  });
  const r = await fightForKey(false);
  assert(r.ok, JSON.stringify(r));
  return `taken in ${r.s} s, ${r.deaths} falls, lowest HP ${r.lowest}`;
});

await check('Falling at the key: the hero rises near it, not back at the outpost', async () => {
  const r = await g(() => {
    const { player, quest } = window.game;
    const k = quest.keys[window.__first];
    player.takeHit(999, player.root.position.clone().add({ x: 1, y: 0, z: 0 }), true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r' }));
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'r' }));
    const p = player.root.position;
    return { d: Math.round(Math.hypot(p.x - k.x, p.z - k.z)), home: Math.round(Math.hypot(p.x - 4, p.z - 6)) };
  });
  assert(r.d < 80 && r.home > 150, JSON.stringify(r));
  return `rose ${r.d} m from the key, ${r.home} m from the outpost`;
});

await check('Errors', () => {
  assert(errors.length === 0, errors.join(' | '));
  return 'none';
});

await browser.close();
let fails = 0;
for (const r of results) {
  if (!r.ok) fails++;
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.measured ? `  (${r.measured})` : ''}`);
}
process.exit(fails ? 1 : 0);
