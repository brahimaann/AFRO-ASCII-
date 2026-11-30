// Phone playtest, headless: an emulated phone held sideways, driven by touch.
//
//   npm run build && npx vite preview --port 4173 &
//   node tools/touch-check.mjs [http://localhost:4173] [--shots]
//
// Every check waits on game state, not wall-clock time (software GL is slow).
// --shots also writes docs/mobile.png.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4173';
const shots = process.argv.includes('--shots');

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const phone = devices['Pixel 7 landscape'] ?? devices['Pixel 5 landscape'];
const context = await browser.newContext({ ...phone });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(`${base}/?director=off&seed=42`);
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
const place = (x, z) =>
  g(([x, z]) => {
    const { player, enemies } = window.game;
    window.game.teleport(x, z);
    player.respawn(player.root.position.clone());
    enemies.reset();
  }, [x, z]);

/** Fires a pointer event of a touch finger at (x, y) on the element there (or on sel). */
const finger = (type, id, x, y, sel) =>
  g(
    ([type, id, x, y, sel]) => {
      const el = sel ? document.querySelector(sel) : document.elementFromPoint(x, y);
      el.dispatchEvent(
        new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true, isPrimary: id === 1 }),
      );
      return el.className;
    },
    [type, id, x, y, sel],
  );
/** Presses a touch button by its class, optionally holding until fn is true. */
async function press(cls, hold) {
  const box = await page.locator(`.tbtn.${cls}`).boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await finger('pointerdown', 7, x, y, `.tbtn.${cls}`);
  if (hold) await hold();
  await finger('pointerup', 7, x, y, `.tbtn.${cls}`);
}

const vp = page.viewportSize();

await check('Touch mode: buttons up, key help hidden, mid quality', () =>
  g(() => {
    const touch = document.body.classList.contains('touch');
    const btns = [...document.querySelectorAll('.tbtn')].filter((b) => !b.hidden).map((b) => b.textContent);
    const keys = getComputedStyle(document.querySelector('#hud .keys')).display;
    const tier = window.game.quality.tier;
    if (!touch || keys !== 'none' || btns.length < 6 || tier !== 'mid') throw new Error(`touch ${touch} keys ${keys} ${btns} ${tier}`);
    return `${btns.join(' ')} · tier ${tier}`;
  }),
);

await check('Left thumb stick walks the hero right', async () => {
  await place(4, 6);
  const x0 = await g(() => window.game.player.root.position.x);
  const sx = vp.width * 0.18;
  const sy = vp.height * 0.7;
  await finger('pointerdown', 1, sx, sy, '.touch-ui');
  await finger('pointermove', 1, sx + 30, sy, '.touch-ui');
  await until((x0) => window.game.player.root.position.x > x0 + 1.5, x0);
  const shown = await g(() => !document.querySelector('.stick-base').hidden);
  await finger('pointerup', 1, sx + 30, sy, '.touch-ui');
  const x1 = await g(() => window.game.player.root.position.x);
  const after = await g(() => ({ active: window.game.touch.stick.active, hidden: document.querySelector('.stick-base').hidden }));
  assert(shown && !after.active && after.hidden, `stick shown ${shown}, after ${JSON.stringify(after)}`);
  return `moved ${(x1 - x0).toFixed(1)} m`;
});

await check('Stick at the rim sprints', async () => {
  const sx = vp.width * 0.18;
  const sy = vp.height * 0.7;
  await finger('pointerdown', 1, sx, sy, '.touch-ui');
  await finger('pointermove', 1, sx, sy - 80, '.touch-ui');
  const s = await g(() => window.game.touch.sprinting);
  await finger('pointerup', 1, sx, sy - 80, '.touch-ui');
  assert(s, 'not sprinting');
  return 'sprinting';
});

await check('STRIKE swings', async () => {
  await place(4, 6);
  await press('strike');
  await until(() => window.game.player.state === 'attack');
  return 'attack';
});

await check('GUARD held guards, released lets go', async () => {
  await until(() => window.game.player.state !== 'attack');
  let held = false;
  await press('guard', async () => {
    await until(() => window.game.player.guarding && window.game.player.state === 'parry');
    held = true;
  });
  const after = await g(() => window.game.player.guarding);
  assert(held && !after, `held ${held} after ${after}`);
  return 'guard';
});

await check('CHORD fires the ring', async () => {
  await g(() => (window.game.player.nyama = 100));
  await press('chord');
  await until(() => window.game.player.nyama < 100);
  return 'nyama spent';
});

await check('Right-side drag turns the camera; pinch zooms', async () => {
  const y0 = await g(() => window.game.view.yaw);
  const d0 = await g(() => window.game.view.distance);
  const x = vp.width * 0.6;
  const y = vp.height * 0.4;
  await finger('pointerdown', 2, x, y, '.touch-ui');
  await finger('pointermove', 2, x + 60, y, '.touch-ui');
  await finger('pointerup', 2, x + 60, y, '.touch-ui');
  const y1 = await g(() => window.game.view.yaw);
  await finger('pointerdown', 3, x - 40, y, '.touch-ui');
  await finger('pointerdown', 4, x + 40, y, '.touch-ui');
  await finger('pointermove', 3, x - 90, y, '.touch-ui');
  await finger('pointermove', 4, x + 90, y, '.touch-ui');
  await finger('pointerup', 3, x - 90, y, '.touch-ui');
  await finger('pointerup', 4, x + 90, y, '.touch-ui');
  const d1 = await g(() => window.game.view.distance);
  assert(Math.abs(y1 - y0) > 0.2 && d1 < d0 - 5, `yaw ${y0}->${y1} dist ${d0}->${d1}`);
  await g(() => {
    window.game.view.yaw = 0;
    window.game.view.distance = 58;
  });
  return `yaw ${(y1 - y0).toFixed(2)} · zoom ${d0.toFixed(0)}→${d1.toFixed(0)}`;
});

await check('Tapping a stance in the top bar switches to it', async () => {
  await until(() => document.querySelector('#stance [data-stance="kora"]'));
  await page.locator('#stance [data-stance="kora"]').dispatchEvent('pointerdown');
  await until(() => window.game.player.stance === 'kora');
  await page.locator('#stance [data-stance="djembe"]').dispatchEvent('pointerdown');
  return 'kora';
});

await check('Context button: DUEL when offered', async () => {
  // Same set-up as the desktop standoff check: only the captain stands.
  await place(6, -15);
  await g(() => {
    const { enemies, player } = window.game;
    const c = enemies.list.find((e) => e.kind === 'captain');
    for (const e of enemies.list) {
      if (e === c) continue;
      e.hp = 0;
      e.killedBy = 'npc';
      e.enter('dead');
    }
    player.root.position.set(c.position.x, 0, c.position.z + 6);
    player.root.rotation.y = Math.PI;
    c.enter('patrol');
  });
  await until(() => {
    const b = document.querySelector('.tbtn.context');
    return !b.hidden && b.textContent === 'DUEL';
  });
  await press('context');
  await until(() => window.game.enemies.standoffLocked);
  return await g(() => window.game.enemies.standoff.phase);
});

await check('Context button: RISE when fallen', async () => {
  await place(4, 6);
  await g(() => {
    const p = window.game.player;
    p.takeHit(9999, p.root.position.clone().setX(p.root.position.x + 1));
  });
  await until(() => window.game.player.state === 'dead' && document.querySelector('.tbtn.context').textContent === 'RISE');
  await press('context');
  await until(() => window.game.player.state !== 'dead');
  return 'risen';
});

await check('MAP and LEDGER buttons open their panels', async () => {
  await press('small:nth-child(1)');
  await until(() => document.querySelector('#worldmap') && !document.querySelector('#worldmap').hidden);
  await press('small:nth-child(1)');
  await press('small:nth-child(2)');
  await until(() => document.querySelector('#ledger') && !document.querySelector('#ledger').hidden);
  await press('small:nth-child(2)');
  return 'both';
});

await check('Add to home screen: manifest, icons, service worker', async () => {
  const m = await g(async () => {
    const href = document.querySelector('link[rel=manifest]').href;
    const j = await (await fetch(href)).json();
    const reg = await navigator.serviceWorker.getRegistration();
    return { name: j.name, display: j.display, icons: j.icons.length, sw: !!reg };
  });
  assert(m.display === 'fullscreen' && m.icons === 2 && m.sw, JSON.stringify(m));
  return `${m.name} · ${m.display} · sw`;
});

if (shots) {
  await place(4, 6);
  await g(() => {
    const { restoration } = window.game;
    restoration.begin(new window.game.player.root.position.constructor(0, 0, -24.5));
    restoration.age = 99;
  });
  const sx = vp.width * 0.2;
  const sy = vp.height * 0.72;
  await finger('pointerdown', 1, sx, sy, '.touch-ui');
  await finger('pointermove', 1, sx + 20, sy - 25, '.touch-ui');
  await page.waitForTimeout(3000);
  await page.screenshot({ path: 'docs/mobile.png' });
  await finger('pointerup', 1, sx + 20, sy - 25, '.touch-ui');
}

await check('Held upright: asks to turn the phone', async () => {
  await g(() => document.fullscreenElement && document.exitFullscreen());
  await page.setViewportSize({ width: vp.height, height: vp.width });
  const shown = await g(() => getComputedStyle(document.querySelector('.rotate-hint')).display !== 'none');
  await page.setViewportSize(vp);
  assert(shown, 'no hint');
  return 'hint';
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
