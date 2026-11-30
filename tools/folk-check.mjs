// Townsfolk playtest, headless: residents, talk, gossip, rumours, and one deed of each kind.
//
//   npm run build && npx vite preview --port 4173 &
//   node tools/folk-check.mjs [http://localhost:4173]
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

/** Settlements near the outpost whose side deed is of this kind (nearest first). */
const findSite = (kind) =>
  g((kind) => {
    const { world, terrain } = window.game;
    const out = [];
    for (let i = -8; i <= 8; i++)
      for (let j = -8; j <= 8; j++) {
        const s = world.continent.siteInCell(i, j, (x, z) => terrain.riverDist(x, z));
        const d = s && world.Townsfolk.deedFor(s);
        if (d && d.kind === kind && Math.hypot(s.x, s.z) > 120) out.push({ id: s.id, x: s.x, z: s.z, people: s.culture, deed: d.title });
      }
    return out.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0];
  }, kind);

/** Goes to a settlement and waits for its residents; returns the deed-giver (resident #0). */
async function visit(site) {
  await g(([x, z]) => window.game.teleport(x + 25, z + 25), [site.x, site.z]);
  await until((id) => window.game.town.folk.has(`${id}#0`), site.id);
}
/** Stands next to a resident and presses E. */
async function talkTo(id) {
  await g((id) => {
    const { town, player, terrain } = window.game;
    const f = town.folk.get(id);
    const x = f.pos.x + 1.6;
    const z = f.pos.z;
    player.root.position.set(x, terrain.heightAt(x, z), z);
  }, id);
  await until(() => document.querySelector('#hud #prompt').textContent.includes('TALK'));
  await page.keyboard.press('e');
  await until(() => !document.querySelector('#talk').hidden);
}
const line = () => g(() => document.querySelector('#talk .line').textContent);
const opts = () => g(() => [...document.querySelectorAll('#talk .opts button')].map((b) => b.textContent));

let feudSite;
await check('Residents: named by their people, with bible roles', async () => {
  feudSite = await findSite('feud');
  assert(feudSite, 'no feud village near');
  await visit(feudSite);
  const r = await g((id) => {
    const fs = [...window.game.town.folk.values()].filter((f) => f.site.id === id);
    return fs.map((f) => `${f.name} (${f.role})`);
  }, feudSite.id);
  assert(r.length >= 4 && r.every((x) => x.length > 6), JSON.stringify(r));
  assert(!r.some((x) => /Toussaint|Zumbi|Sundiata|Louverture|Benkos/.test(x)), 'famous name generated');
  return `${feudSite.people}: ${r.slice(0, 3).join('; ')}`;
});

await check('E talks: a greeting; 1 brings council gossip; Escape ends it, and E never turns the camera', async () => {
  const yaw0 = await g(() => window.game.view.yaw);
  await talkTo(`${feudSite.id}#1`);
  const hello = await line();
  const who = await g(() => document.querySelector('#talk .who').textContent);
  await page.keyboard.press('1');
  const gossip = await line();
  await page.keyboard.press('Escape');
  const closed = await g(() => document.querySelector('#talk').hidden);
  const yaw1 = await g(() => window.game.view.yaw);
  assert(hello.length > 20 && gossip !== hello && closed && Math.abs(yaw1 - yaw0) < 0.01, JSON.stringify({ hello, gossip, closed, yaw0, yaw1 }));
  return `${who.slice(0, 40)}... "${gossip.slice(0, 70)}..."`;
});

await check('2 asks about the keys: a rumour that marks a real key', async () => {
  const k0 = await g(() => window.game.quest.keys.filter((k) => k.known).length);
  await talkTo(`${feudSite.id}#2`);
  await page.keyboard.press('2');
  const r = await line();
  const k1 = await g(() => window.game.quest.keys.filter((k) => k.known).length);
  await page.keyboard.press('Escape');
  assert(k1 === k0 + 1 && /m (N|NE|E|SE|S|SW|W|NW)/.test(r), `${k0} -> ${k1}: ${r}`);
  return r.slice(0, 120) + '...';
});

await check('Feud: the dilemma, a choice, Honour and a value, the village remembers', async () => {
  const h0 = await g(() => window.game.honour.honour);
  await talkTo(`${feudSite.id}#0`);
  const o = await opts();
  const deedIdx = o.findIndex((x) => x.includes('troubled'));
  assert(deedIdx >= 0, JSON.stringify(o));
  await page.keyboard.press(String(deedIdx + 1));
  const offer = await line();
  const choices = await opts();
  await page.keyboard.press('1');
  const ended = await line();
  const r = await g(() => ({ h: window.game.honour.honour, values: window.game.honour.values, done: window.game.town.done.size, ledger: window.game.ledger.lines().join('\n') }));
  await page.keyboard.press('Escape');
  await talkTo(`${feudSite.id}#0`);
  const memory = await line();
  await page.keyboard.press('Escape');
  const v = Object.values(r.values).reduce((a, b) => a + b, 0);
  assert(r.h - h0 >= 10 && v === 1 && r.done === 1 && r.ledger.includes('DEEDS DONE') && r.ledger.includes('WHAT YOU PUT FIRST'), JSON.stringify(r).slice(0, 300));
  assert(offer.length > 60 && choices[0].includes('[') && ended !== offer && memory !== ended, JSON.stringify({ offer, ended, memory }).slice(0, 300));
  return `${feudSite.deed}: ${choices[0].slice(4, 60)}... honour ${h0} -> ${r.h}`;
});

await check('Escort: the asker walks along; reaching the far village ends the deed', async () => {
  const s = await findSite('escort');
  assert(s, 'no escort village near');
  await visit(s);
  await talkTo(`${s.id}#0`);
  const o = await opts();
  await page.keyboard.press(String(o.findIndex((x) => x.includes('troubled')) + 1));
  await page.keyboard.press('2');
  const a = await g(() => {
    const a = window.game.town.active;
    return a && { target: a.target?.name, tx: a.target?.x, tz: a.target?.z, companion: !!a.companion, hidden: !a.giver.root.visible };
  });
  assert(a && a.target && a.companion && a.hidden, JSON.stringify(a));
  // Walk a little: the companion keeps up.
  await g(() => {
    const p = window.game.player.root.position;
    p.x += 6;
  });
  await until(() => {
    const { town, player } = window.game;
    return town.active.companion.position.distanceTo(player.root.position) < 4;
  });
  const done0 = await g(() => window.game.town.done.size);
  await g(([x, z]) => window.game.teleport(x + 10, z + 10), [a.tx, a.tz]);
  await until((d0) => window.game.town.done.size === d0 + 1 && !window.game.town.active, done0);
  return `${s.deed} to ${a.target}`;
});

await check('Ransom: a camp of three; cleared, the asker hears it, and the deed ends', async () => {
  const s = await findSite('ransom');
  assert(s, 'no ransom village near');
  await visit(s);
  await talkTo(`${s.id}#0`);
  const o = await opts();
  await page.keyboard.press(String(o.findIndex((x) => x.includes('troubled')) + 1));
  await page.keyboard.press('1');
  const n = await g(() => window.game.town.active.guards.length);
  await g(() => window.game.town.active.guards.forEach((e) => e.hit(99999, 0)));
  await until(() => window.game.town.active?.cleared);
  const done0 = await g(() => window.game.town.done.size);
  await talkTo(`${s.id}#0`);
  const o2 = await opts();
  const i = o2.findIndex((x) => x.includes('camp is cleared'));
  assert(n === 3 && i >= 0, JSON.stringify({ n, o2 }));
  await page.keyboard.press(String(i + 1));
  const ended = await line();
  const r = await g(() => ({ done: window.game.town.done.size, active: !!window.game.town.active, saved: window.game.save.snapshot().folk.done.length }));
  await page.keyboard.press('Escape');
  assert(r.done === done0 + 1 && !r.active && r.saved === r.done, JSON.stringify(r));
  return `${s.deed}: "${ended.slice(0, 70)}..."`;
});

await check('Road: far from any village a roadside fire is lit; two travellers tell their scene; sitting gives Honour', async () => {
  // Somewhere open: no settlement within 200 m.
  const spot = await g(() => {
    const { world, terrain } = window.game;
    const rd = (x, z) => terrain.riverDist(x, z);
    for (let r = 300; r < 1500; r += 60)
      for (let a = 0; a < 6.28; a += 0.3) {
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        if (world.continent.isSea(x, z) || rd(x, z) < 20) continue;
        if (world.continent.sitesNear(x, z, 200, rd).length === 0) return [x, z];
      }
    return null;
  });
  assert(spot, 'no open ground');
  await g(([x, z]) => window.game.teleport(x, z), spot);
  await g(() => (window.game.town.walked = 1000));
  // A few steps north: the fire is lit ahead.
  for (let k = 0; k < 8; k++) {
    await g(() => {
      const p = window.game.player.root.position;
      p.z -= 0.5;
    });
    await page.waitForTimeout(30);
  }
  await until(() => !!window.game.town.camp);
  const v = await g(() => ({ id: window.game.town.camp.v.id, title: window.game.town.camp.v.title, n: window.game.town.camp.v.lines.length }));
  const h0 = await g(() => window.game.honour.honour);
  await talkTo(`road${v.id}#0`);
  const scene = await line();
  const said = [];
  for (let i = 0; i < v.n; i++) {
    await page.keyboard.press('1');
    said.push(await line());
  }
  const o = await opts();
  await page.keyboard.press('1');
  const ended = await line();
  const r = await g(() => ({ h: window.game.honour.honour, seen: window.game.town.roadSeen.size, saved: window.game.save.snapshot().folk.roads.length, ledger: window.game.ledger.lines().join('\n') }));
  await page.keyboard.press('Escape');
  assert(scene.length > 60 && new Set(said).size === v.n && o.length === 3 && o[0].includes('['), JSON.stringify({ scene, said, o }).slice(0, 300));
  assert(r.h - h0 === 4 && r.seen === 1 && r.saved === 1 && r.ledger.includes('ROADSIDE FIRES SHARED'), JSON.stringify(r).slice(0, 300));
  return `${v.title}: "${said[0].slice(0, 60)}..."`;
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
