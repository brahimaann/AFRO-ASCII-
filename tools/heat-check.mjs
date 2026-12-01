// Regional Heat, fault lines and land pylons, headless: Heat by land, deeds that
// move it, Underworld crews that swing with it, the quarrel that splits a
// village, and the pylons outside the villages.
//
//   npm run build && npx vite preview --port 4173 &
//   node tools/heat-check.mjs [http://localhost:4173]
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

/** Open ground with no settlement within 120 m, well away from the outpost. */
const openGround = () =>
  g(() => {
    const { world, terrain } = window.game;
    const rd = (x, z) => terrain.riverDist(x, z);
    for (let r = 320; r < 1500; r += 60)
      for (let a = 0; a < 6.28; a += 0.3) {
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        if (world.continent.isSea(x, z) || rd(x, z) < 25) continue;
        const hs = [-8, 8].flatMap((dx) => [-8, 8].map((dz) => terrain.heightAt(x + dx, z + dz)));
        if (Math.max(...hs) - Math.min(...hs) > 2) continue;
        if (world.continent.sitesNear(x, z, 120, rd).length === 0) return [x, z];
      }
    return null;
  });

await check('Every land has its own Heat; the HUD and the ledger show it', async () => {
  const r = await g(() => {
    const { heat, ledger } = window.game;
    const vals = [...heat.heat.values()];
    return { n: vals.length, ok: vals.every((v) => v >= 0 && v <= 100), spread: new Set(vals).size, hud: document.querySelector('#honour').textContent, ledger: ledger.lines().join('\n') };
  });
  assert(r.n === 15 && r.ok && r.spread > 5 && /HEAT\s+\d+/.test(r.hud) && r.ledger.includes('HEAT OF THE LANDS'), JSON.stringify(r).slice(0, 300));
  return `${r.n} lands, ${r.spread} levels; HUD "${r.hud.trim()}"`;
});

let spot;
await check('Deeds move the Heat where they happen: Brutality raises it, a side deed cools it', async () => {
  spot = await openGround();
  assert(spot, 'no open ground');
  await g(([x, z]) => window.game.teleport(x, z), spot);
  const r = await g(() => {
    const { heat, honour, player, world } = window.game;
    const p = player.root.position;
    const people = world.continent.culture(p.x, p.z);
    heat.heat.set(people, 50);
    honour.record(1, p.x, p.z, 'STRUCK FIRST', 0, 4);
    const a = heat.heat.get(people);
    honour.record(2, p.x, p.z, 'DEED: TEST', 10);
    const b = heat.heat.get(people);
    return { people, a, b };
  });
  assert(r.a === 60 && r.b === 45, JSON.stringify(r));
  return `${r.people}: 50 -> ${r.a} (brutality) -> ${r.b} (side deed)`;
});

await check('Calm land: an Underworld crew is allied and never raises a hand to him', async () => {
  const r0 = await g(() => {
    const { heat, player, world, director } = window.game;
    const p = player.root.position;
    heat.heat.set(world.continent.culture(p.x, p.z), 10);
    const kind = heat.spawnWild(p, director, 'bandits');
    return kind;
  });
  assert(r0 === 'bandits', 'no crew spawned');
  // Walk right up to the crew.
  await g(() => {
    const { enemies, player, terrain } = window.game;
    const m = enemies.list.filter((e) => e.faction === 'underworld' && e.squad !== 0 && e.alive)[0];
    const x = m.position.x + 1.2;
    const z = m.position.z;
    player.root.position.set(x, terrain.heightAt(x, z), z);
  });
  await page.waitForTimeout(2500);
  const r = await g(() => {
    const { enemies, player } = window.game;
    const crew = enemies.list.filter((e) => e.faction === 'underworld' && e.squad !== 0 && e.alive);
    return { hp: player.hp, standing: crew.map((e) => e.standing), states: crew.map((e) => e.state), foes: crew.map((e) => !!e.foe) };
  });
  assert(r.hp === 100 && r.standing.every((s) => s === 'ally') && !r.states.some((s) => s === 'combat'), JSON.stringify(r));
  return `standing ${r.standing.join(',')}, HP ${r.hp}`;
});

await check('Striking one of them turns the whole crew against him', async () => {
  await g(() => {
    const { enemies } = window.game;
    const crew = enemies.list.filter((e) => e.faction === 'underworld' && e.squad !== 0 && e.alive);
    crew[0].hit(1, 0);
  });
  await until(() => {
    const crew = window.game.enemies.list.filter((e) => e.faction === 'underworld' && e.squad !== 0 && e.alive);
    return crew.length && crew.every((e) => e.standing === 'hostile');
  }, null, 5000);
  const r = await g(() => ({ brutality: window.game.honour.brutality }));
  // Clear them for the next check.
  await g(() => window.game.enemies.list.filter((e) => e.faction === 'underworld' && e.squad !== 0).forEach((e) => e.alive && e.hit(99999, 0)));
  return `all hostile; brutality ${r.brutality}`;
});

await check('Crackdown: a price on his head; the crews come for him on sight', async () => {
  await g(([x, z]) => window.game.teleport(x + 60, z), spot);
  await g(() => {
    const { heat, player, world, director } = window.game;
    const p = player.root.position;
    heat.heat.set(world.continent.culture(p.x, p.z), 90);
    heat.spawnWild(p, director, 'scavengers');
  });
  await g(() => {
    const { enemies, player, terrain } = window.game;
    const m = enemies.list.filter((e) => e.faction === 'underworld' && e.squad !== 0 && e.alive)[0];
    const x = m.position.x + 3;
    const z = m.position.z;
    player.root.position.set(x, terrain.heightAt(x, z), z);
  });
  await until(() => window.game.enemies.list.some((e) => e.faction === 'underworld' && e.squad !== 0 && e.alive && e.state === 'combat' && !e.foe), null, 10000);
  const r = await g(() => window.game.enemies.list.filter((e) => e.faction === 'underworld' && e.squad !== 0 && e.alive).map((e) => e.standing));
  await g(() => window.game.enemies.list.filter((e) => e.faction === 'underworld' && e.squad !== 0).forEach((e) => e.alive && e.hit(99999, 0)));
  assert(r.every((s) => s === 'hostile'), JSON.stringify(r));
  return `standing ${r.join(',')}, in combat with him`;
});

await check('Fault lines: each resident takes a side; the quarrel flares under crackdown', async () => {
  const site = await g(() => {
    const { world, terrain } = window.game;
    for (let i = -6; i <= 6; i++)
      for (let j = -6; j <= 6; j++) {
        const s = world.continent.siteInCell(i, j, (x, z) => terrain.riverDist(x, z));
        if (s && Math.hypot(s.x, s.z) > 120) return { id: s.id, x: s.x, z: s.z, culture: s.culture };
      }
    return null;
  });
  await g(([x, z]) => window.game.teleport(x + 25, z + 25), [site.x, site.z]);
  await until((id) => window.game.town.folk.has(`${id}#1`), site.id);
  const talk = async (id) => {
    await g((id) => {
      const { town, player, terrain } = window.game;
      const f = town.folk.get(id);
      const x = f.pos.x + 1.6;
      player.root.position.set(x, terrain.heightAt(x, f.pos.z), f.pos.z);
    }, id);
    await until(() => document.querySelector('#hud #prompt').textContent.includes('TALK'));
    await page.keyboard.press('e');
    await until(() => !document.querySelector('#talk').hidden);
    const o = await g(() => [...document.querySelectorAll('#talk .opts button')].map((b) => b.textContent));
    const i = o.findIndex((x) => x.includes('What divides'));
    await page.keyboard.press(String(i + 1));
    const r = await g(() => ({ who: document.querySelector('#talk .who').textContent, line: document.querySelector('#talk .line').textContent }));
    await page.keyboard.press('Escape');
    return r;
  };
  await g((c) => window.game.heat.heat.set(c, 20), site.culture);
  const a = await talk(`${site.id}#0`);
  const b = await talk(`${site.id}#1`);
  await g((c) => window.game.heat.heat.set(c, 90), site.culture);
  const c = await talk(`${site.id}#0`);
  assert(a.who.includes('with ') && b.who.includes('with ') && a.line !== b.line && a.line.includes('I stand with'), JSON.stringify({ a, b }).slice(0, 300));
  assert(c.line.includes('cannot take back') && !a.line.includes('cannot take back'), c.line);
  return `${site.culture}: "${a.line.slice(0, 80)}..."`;
});

await check('Pylons stand outside about a third of the villages, in nearly every land', async () => {
  const r = await g(() => {
    const { world, terrain, pylons } = window.game;
    const lands = new Set();
    let sites = 0;
    let with_ = 0;
    for (let i = -16; i <= 16; i++)
      for (let j = -16; j <= 16; j++) {
        const s = world.continent.siteInCell(i, j, (x, z) => terrain.riverDist(x, z));
        if (!s) continue;
        sites++;
        if (pylons.spotFor(s)) {
          with_++;
          lands.add(s.culture);
        }
      }
    return { sites, with_, lands: lands.size };
  });
  const share = r.with_ / r.sites;
  assert(share > 0.2 && share < 0.45 && r.lands >= 12, JSON.stringify(r));
  return `${r.with_} of ${r.sites} villages, ${r.lands} lands`;
});

await check('A pylon drains its ground and is watched; broken, it heals the ash, cools the land and is saved', async () => {
  const site = await g(() => {
    const { world, terrain, pylons } = window.game;
    let best = null;
    for (let i = -8; i <= 8; i++)
      for (let j = -8; j <= 8; j++) {
        const s = world.continent.siteInCell(i, j, (x, z) => terrain.riverDist(x, z));
        const at = s && Math.hypot(s.x, s.z) > 200 && pylons.spotFor(s);
        if (at && (!best || Math.hypot(s.x, s.z) < Math.hypot(best.x, best.z))) best = { id: s.id, x: s.x, z: s.z, px: at.x, pz: at.z };
      }
    return best;
  });
  assert(site, 'no pylon village near');
  await g(([x, z]) => window.game.teleport(x + 3, z + 3), [site.px, site.pz]);
  await until((id) => window.game.pylons.known.get(id)?.pylon, site.id);
  await g((id) => window.game.pylons.known.get(id).guards.forEach((e) => e.hit(99999, 0)), site.id);
  await page.waitForTimeout(1000);
  const before = await g((id) => {
    const { pylons, shared, heat, honour } = window.game;
    const p = pylons.known.get(id);
    const slot = shared.uPylons.value.find((v) => Math.abs(v.x - p.x) < 0.01 && Math.abs(v.y - p.z) < 0.01);
    return { guards: p.guards.length, ash: slot?.z ?? 0, heat: heat.heat.get(p.people), honour: honour.honour, people: p.people };
  }, site.id);
  // Stand beside it and strike until it breaks.
  await g((id) => {
    const { pylons, player, terrain } = window.game;
    const p = pylons.known.get(id);
    const x = p.x + 1.6;
    player.root.position.set(x, terrain.heightAt(x, p.z), p.z);
  }, site.id);
  for (let k = 0; k < 40; k++) {
    const done = await g((id) => window.game.pylons.broken.has(id), site.id);
    if (done) break;
    await page.keyboard.press('j');
    await page.waitForTimeout(260);
  }
  // The wave runs out over the ash; then the slot is freed.
  await until((id) => {
    const p = window.game.pylons.known.get(id);
    return !window.game.shared.uPylons.value.some((v) => v.z > 0 && Math.abs(v.x - p.x) < 0.01 && Math.abs(v.y - p.z) < 0.01);
  }, site.id, 30000);
  const after = await g((id) => {
    const { pylons, shared, heat, honour, ledger, save } = window.game;
    const p = pylons.known.get(id);
    const slot = shared.uPylons.value.find((v) => v.z > 0 && Math.abs(v.x - p.x) < 0.01 && Math.abs(v.y - p.z) < 0.01);
    return { broken: pylons.broken.has(id), slot: !!slot, heat: heat.heat.get(p.people), honour: honour.honour, ledger: ledger.lines().join('\n'), saved: save.snapshot().pylons.includes(id) };
  }, site.id);
  assert(before.guards >= 2 && before.ash > 0, JSON.stringify(before));
  assert(after.broken && !after.slot && after.heat <= before.heat - 19 && after.honour >= before.honour + 12 && after.ledger.includes('PYLONS BROKEN') && after.saved, JSON.stringify({ ...after, ledger: undefined, before }));
  return `${before.people}: ${before.guards} guards, ash ${before.ash} m; broken, heat ${before.heat} -> ${after.heat}`;
});

await check('Heat is saved with the journey', async () => {
  const r = await g(() => {
    const s = window.game.save.snapshot();
    return { n: s.heat.length, same: s.heat.every(([id, h]) => window.game.heat.heat.get(id) === h) };
  });
  assert(r.n === 15 && r.same, JSON.stringify(r));
  return `${r.n} lands`;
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
