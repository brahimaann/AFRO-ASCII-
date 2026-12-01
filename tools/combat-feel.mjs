// Combat-feel and systems playtest, headless.
//
//   npm run build && npx vite preview --port 4173 &
//   node tools/combat-feel.mjs [http://localhost:4173] [--only honour,council]
//
// Runs with ?director=off&seed=42 so roaming squads never wander into a check.
// Needs Playwright with Chromium (preinstalled in the cloud workspace).
// Every check waits on game state, not wall-clock time: software GL runs at
// a few frames a second.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4173';
const onlyArg = process.argv.indexOf('--only');
const only = onlyArg > 0 ? process.argv[onlyArg + 1].split(',') : null;
const extra = process.env.FEEL_QUERY ?? '';

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
// quality=high: the slow software GL would otherwise step the tier down mid-run.
await page.goto(`${base}/?director=off&seed=42&quality=high${extra}`);
await page.waitForFunction(() => window.game && window.game.enemies.list.length > 0, null, { timeout: 60000 });

const results = [];
const g = (fn, arg) => page.evaluate(fn, arg);
/** Waits until fn() is truthy in the page (polled each animation frame). */
const until = (fn, arg, timeout = 60000) => page.waitForFunction(fn, arg, { timeout, polling: 'raf' });
async function check(id, name, fn) {
  if (only && !only.includes(id)) return;
  try {
    const measured = await fn();
    results.push({ name, ok: true, measured: measured ?? '' });
  } catch (e) {
    results.push({ name, ok: false, measured: String(e.message ?? e).split('\n')[0] });
  }
}
const assert = (c, msg) => {
  if (!c) throw new Error(msg);
};
/** Puts the hero at (x, z) at full health, everyone else reset. */
const place = (x, z) =>
  g(([x, z]) => {
    const { player, enemies } = window.game;
    window.game.teleport(x, z);
    player.respawn(player.root.position.clone());
    enemies.reset();
  }, [x, z]);

await check('boot', 'Boot: HUD, canvas, the garrison of 4', () =>
  g(() => {
    const n = window.game.enemies.list.length;
    if (n !== 4 || !document.querySelector('#hud #hp').textContent.includes('HP')) throw new Error(`enemies ${n}`);
    return `${n} enemies`;
  }),
);

await check('walk', 'W walks forward', async () => {
  await place(20, 30);
  const z0 = await g(() => window.game.player.root.position.z);
  await g(() => window.game.keys.add('w'));
  await until((z0) => window.game.player.root.position.z < z0 - 4, z0);
  await g(() => window.game.keys.delete('w'));
  return 'moved 4 m';
});

await check('stances', 'Stances 1/2/3', async () => {
  const got = [];
  for (const code of ['Digit1', 'Digit2', 'Digit3']) {
    await page.keyboard.press(code.replace('Digit', ''));
    got.push(await g(() => window.game.player.stance));
  }
  assert(got.join() === 'djembe,talking_drum,kora', got.join());
  return got.join(', ');
});

await check('chord', 'Space fires the Silencing Chord', async () => {
  await g(() => (window.game.player.nyama = 60));
  await page.keyboard.press('Space');
  await until(() => window.game.player.nyama <= 31);
  return 'nyama 60 -> 30';
});

await check('parry', 'Timed parry on an enforcer', async () => {
  await place(-10, -13);
  const res = await g(
    () =>
      new Promise((done) => {
        const { player, enemies } = window.game;
        const enf = enemies.list.find((e) => e.kind === 'enforcer');
        // Just the enforcer: scouts' jabs would stagger the hero mid-check.
        for (const e of enemies.list) if (e.kind === 'scout') { e.hp = 0; e.killedBy = 'npc'; e.enter('dead'); }
        enf.aggro = true;
        enf.enter('combat');
        player.nyama = 40;
        let armed = false;
        let hp = player.hp;
        const t0 = performance.now();
        const tick = () => {
          if (enf.state !== 'telegraph') armed = false;
          else if (!armed && enf.windowCued && player.state !== 'stagger') {
            armed = true;
            hp = player.hp;
            player.parry();
          }
          if (player.nyama > 40) return done({ ok: true, nyama: player.nyama, hp: player.hp, hp0: hp });
          if (performance.now() - t0 > 90000) return done({ ok: false, state: enf.state });
          requestAnimationFrame(tick);
        };
        tick();
      }),
  );
  assert(res.ok && res.hp === res.hp0, JSON.stringify(res));
  return `nyama 40 -> ${res.nyama}, no damage`;
});

await check('hurt', 'Unparried enforcer strike lands', async () => {
  await place(-10, -13);
  await until(() => window.game.player.hp < 100, null, 90000);
  return `HP 100 -> ${Math.round(await g(() => window.game.player.hp))}`;
});

await check('pylon', 'Pylon breaks, the land remembers, Honour +12', async () => {
  await place(0, -20);
  const h0 = await g(() => window.game.honour.honour);
  await g(() => {
    const { enemies } = window.game;
    // Keep the garrison out of it.
    for (const e of enemies.list) e.root.position.set(200, 0, 200);
  });
  for (let k = 0; k < 40; k++) {
    if (await g(() => window.game.pylon.broken)) break;
    await g(() => {
      const { player, pylon } = window.game;
      const p = player.root.position;
      player.root.rotation.y = Math.atan2(pylon.position.x - p.x, pylon.position.z - p.z);
      player.attack();
    });
    await page.waitForTimeout(400);
  }
  await until(() => window.game.pylon.broken);
  const h1 = await g(() => window.game.honour.honour);
  assert(h1 - h0 === 12, `honour ${h0} -> ${h1}`);
  return `honour ${h0} -> ${h1}`;
});

await check('honour', 'Felling the Silence: Honour; an unprovoked Underworld kill: Brutality', async () => {
  await place(40, 40);
  const r = await g(() => {
    const { enemies, honour, director } = window.game;
    const h0 = honour.honour;
    const b0 = honour.brutality;
    const enf = enemies.list.find((e) => e.kind === 'enforcer');
    enf.hit(9999, 0);
    // A crew walking its road, minding its business.
    const [crew] = director.stage(new window.game.player.root.position.constructor(70, 0, 70), 'bandits', 'patrol', 30);
    const victim = crew.members[0];
    victim.hit(9999, 0);
    return { h0, b0, enfDead: !enf.alive, victimDead: !victim.alive };
  });
  await page.waitForTimeout(500);
  const after = await g(() => ({ h: window.game.honour.honour, b: window.game.honour.brutality, hud: document.querySelector('#honour').textContent }));
  assert(r.enfDead && r.victimDead, JSON.stringify(r));
  assert(after.h - r.h0 === 2, `honour ${r.h0} -> ${after.h}`);
  assert(after.b - r.b0 === 4, `brutality ${r.b0} -> ${after.b}`);
  assert(after.hud.includes('SHADOW'), after.hud);
  return `honour +2, brutality +4, HUD "${after.hud}"`;
});

await check('stood', 'Felling the Silence mid-skirmish: stood with the crew', async () => {
  const r = await g(() => {
    const { director, honour } = window.game;
    const V = window.game.player.root.position.constructor;
    const [crew, patrol] = director.stage(new V(-60, 0, 80), 'raiders', 'patrol', 2);
    const enf = patrol.members[0];
    enf.foe = crew.members[0];
    enf.state = 'combat';
    const h0 = honour.honour;
    enf.hit(9999, 0);
    return { h0, last: honour.deeds.at(-1)?.text };
  });
  await page.waitForTimeout(400);
  const h = await g(() => window.game.honour.honour);
  assert(h - r.h0 === 5, `honour ${r.h0} -> ${h}`);
  return `${await g(() => window.game.honour.deeds.at(-1).text)}, +5`;
});

await check('standoff', 'Captain standoff: guard broken, Honour +6', async () => {
  await place(6, -15);
  await g(() => {
    const { enemies, player } = window.game;
    const c = enemies.list.find((e) => e.kind === 'captain');
    // Everyone else out of it (felled by someone else: no deed for the hero).
    for (const e of enemies.list) {
      if (e === c) continue;
      e.hp = 0;
      e.killedBy = 'npc';
      e.enter('dead');
    }
    player.root.position.set(c.position.x, 0, c.position.z + 6);
    player.root.rotation.y = Math.PI;
  });
  const h0 = await g(() => window.game.honour.honour);
  // Called before the captain turns on him (as from the stealth grass).
  const started = await g(() => {
    const { enemies, player } = window.game;
    const c = enemies.list.find((e) => e.kind === 'captain');
    c.enter('patrol');
    return enemies.startStandoff(player);
  });
  assert(started, 'standoff not available');
  await until(() => window.game.enemies.standoff.phase === 'flash', null, 60000);
  await g(() => window.game.enemies.standoffStrike(window.game.player));
  const r = await g(() => ({ res: window.game.enemies.standoff.result, h: window.game.honour.honour }));
  assert(r.res === 'GUARD BROKEN' && r.h - h0 === 6, JSON.stringify(r));
  return `${r.res}, honour ${h0} -> ${r.h}`;
});

await check('council', 'Council: seats act on their own; most Honour heads it', async () => {
  const r = await g(() => {
    const { council, honour } = window.game;
    const hero = honour.honour;
    const n0 = council.chronicle.length + council.marshalDeeds.length;
    council.advance(40);
    const top = Math.max(...council.seats.map((s) => s.honour));
    return {
      deeds: council.chronicle.length + council.marshalDeeds.length - n0,
      headOk: council.seat(council.head).honour === top,
      heroSame: honour.honour === hero,
      seats: council.seats.map((s) => `${s.people}:${s.honour}`).join(' '),
      head: council.head,
    };
  });
  assert(r.deeds === 40 && r.headOk && r.heroSame, JSON.stringify(r));
  return `${r.seats}; head ${r.head}`;
});

await check('ledger', 'H opens the ledger', async () => {
  await page.keyboard.press('h');
  await until(() => !document.querySelector('#ledger').hidden && document.querySelector('#ledger').textContent.includes('THE COUNCIL'));
  const text = await g(() => document.querySelector('#ledger').textContent);
  await page.screenshot({ path: process.env.FEEL_SHOTS ? `${process.env.FEEL_SHOTS}/ledger.png` : '/dev/null' }).catch(() => {});
  await page.keyboard.press('h');
  return `${text.split('\n').length} lines`;
});

await check('peoples', 'Every people has land and villages, on three seeds', () =>
  g(() => {
    const { Continent, cultures } = window.game.world;
    const rd = (x, z) => window.game.terrain.riverDist(x, z);
    const report = [];
    for (const seed of [42, 7, 90210]) {
      const c = new Continent(seed);
      const seen = new Set();
      for (let i = -16; i <= 16; i++) for (let j = -16; j <= 16; j++) {
        const s = c.siteInCell(i, j, rd);
        if (s) seen.add(s.culture);
      }
      const missing = Object.keys(cultures).filter((k) => !seen.has(k));
      if (missing.length) throw new Error(`seed ${seed} has no village for ${missing.join(', ')}`);
      report.push(`seed ${seed}: ${seen.size}`);
    }
    return report.join(', ');
  }),
);

await check('masenqo', 'Masenqo: locked, taught in Aksum-Lalibela, strikes at range', async () => {
  const locked = await g(() => {
    window.game.player.setStance('masenqo');
    return window.game.player.stance !== 'masenqo';
  });
  assert(locked, 'masenqo usable before it was taught');
  const site = await g(() => {
    const { continent } = window.game.world;
    const rd = (x, z) => window.game.terrain.riverDist(x, z);
    let best = null;
    for (let i = -16; i <= 16; i++) for (let j = -16; j <= 16; j++) {
      const s = continent.siteInCell(i, j, rd);
      if (s && s.culture === 'aksum-lalibela' && (!best || Math.hypot(s.x, s.z) < Math.hypot(best.x, best.z))) best = s;
    }
    window.game.teleport(best.x + 3, best.z + 3);
    return best.name;
  });
  await until(() => window.game.player.learned.has('masenqo'), null, 30000);
  await page.keyboard.press('4');
  const r = await g(
    () =>
      new Promise((done) => {
        const { player, enemies } = window.game;
        const p = player.root.position;
        const e = enemies.list.find((e) => e.kind === 'enforcer');
        e.hp = e.a.hp;
        e.root.visible = true;
        e.enter('patrol');
        e.aggro = false;
        e.position.set(p.x, p.y, p.z - 10);
        e.patrol.length = 0;
        e.patrol.push(e.position.clone());
        player.root.rotation.y = Math.PI;
        const hp0 = e.hp;
        player.attack();
        const t0 = performance.now();
        const tick = () => {
          if (e.hp < hp0) return done({ ok: true, hp0, hp: e.hp, dist: Math.round(e.position.distanceTo(p)) });
          if (performance.now() - t0 > 30000) return done({ ok: false, stance: player.stance });
          requestAnimationFrame(tick);
        };
        tick();
      }),
  );
  assert(r.ok, JSON.stringify(r));
  return `taught at ${site}; hit at ${r.dist} m (${r.hp0} -> ${r.hp})`;
});

await check('keys', 'Seven keys in seven peoples\u2019 lands, the first one known', () =>
  g(() => {
    const q = window.game.quest;
    const peoples = new Set(q.keys.map((k) => k.people));
    if (q.keys.length !== 7 || peoples.size !== 7 || peoples.has('wagadu-manden')) throw new Error([...peoples].join());
    if (q.keys.filter((k) => k.known).length !== 1) throw new Error('known ' + q.keys.filter((k) => k.known).length);
    if (window.game.council.marshal.unmasked) throw new Error('Hudas unmasked at the start');
    return q.keys.map((k) => `${k.site.name} (${k.people})`).join(', ');
  }),
);

/** Walks the hero to a key, cuts down its guards and waits until it is taken. */
const takeKey = async (i) => {
  await g((i) => {
    const k = window.game.quest.keys[i];
    window.game.teleport(k.x + 10, k.z + 10);
  }, i);
  await until((i) => window.game.quest.keys[i].guarded, i, 30000);
  await g((i) => {
    const { quest, player, terrain } = window.game;
    const k = quest.keys[i];
    for (const e of quest.keys[i].guards) e.hit(99999, 0);
    player.root.position.set(k.x + 1.5, terrain.heightAt(k.x + 1.5, k.z), k.z + 1.5);
  }, i);
  await until((i) => window.game.quest.keys[i].taken, i, 30000);
};

await check('key', 'Taking a key: guards, Honour +8, a letter, the next key revealed, an ambush', async () => {
  const h0 = await g(() => window.game.honour.honour);
  await takeKey(0);
  const r = await g(() => {
    const q = window.game.quest;
    return { found: q.found, letters: q.letters.length, known: q.keys.filter((k) => k.known).length, h: window.game.honour.honour, ambush: q.ambushAt };
  });
  // Silence guards felled (+2 each) and the key itself (+8).
  assert(r.found === 1 && r.letters === 1 && r.known >= 2 && r.ambush > 0, JSON.stringify(r));
  assert(r.h - h0 >= 8, `honour ${h0} -> ${r.h}`);
  return `found ${r.found}, ${r.known} known, honour ${h0} -> ${r.h}`;
});

await check('hudas', 'All seven keys, the Marshal unmasked at the Spire, the duel, the griot\u2019s song', async () => {
  for (let i = 1; i < 7; i++) await takeKey(i);
  assert((await g(() => window.game.quest.phase)) === 'return', 'not all keys');
  const marshal = await g(() => window.game.council.marshal.name);
  await g(() => window.game.teleport(70, -305));
  await until(() => window.game.quest.phase === 'duel', null, 30000);
  // A blow cuts the Marshal's speech short (the finale is checked in test:finale).
  await g(() => window.game.quest.hudas.hit(1, 0));
  await until(() => window.game.finale.stage === 'duel', null, 30000);
  const r = await g(() => {
    const { quest, council, enemies, player } = window.game;
    const h = quest.hudas;
    return { unmasked: council.marshal.unmasked, label: h.a.label, hp: h.hp, duelist: enemies.captain === h, standoff: enemies.standoffAvailable(player) || h.position.distanceTo(player.root.position) };
  });
  assert(r.unmasked && r.label === 'HUDAS' && r.duelist, JSON.stringify(r));
  await g(() => {
    const { quest } = window.game;
    quest.hudas.hit(99999, 0);
  });
  await until(() => !document.querySelector('#ending').hidden, null, 30000);
  const song = await g(() => document.querySelector('#ending').textContent);
  assert(song.includes(marshal) && song.includes('Hudas'), song.slice(0, 200));
  await page.screenshot({ path: process.env.FEEL_SHOTS ? `${process.env.FEEL_SHOTS}/ending.png` : '/dev/null' }).catch(() => {});
  return `Marshal ${marshal} unmasked (Hudas ${r.hp} HP); song of ${song.split('\n').length} lines`;
});

await check('name', 'The griot asks his name; the song is sung through with it', async () => {
  const asks = await g(() => ({
    text: document.querySelector('#ending .song').textContent,
    form: !document.querySelector('#ending .naming').hidden,
    wander: !document.querySelector('#ending .wander').hidden,
  }));
  assert(asks.form && !asks.wander && asks.text.includes('what is your name?'), JSON.stringify(asks).slice(0, 200));
  // The song can't be closed without a name, and typing doesn't move him.
  await page.keyboard.press('Escape');
  assert(!(await g(() => document.querySelector('#ending').hidden)), 'closed without a name');
  await page.locator('#ending input').fill('');
  await page.locator('#ending input').pressSequentially('ayo wsad');
  await page.keyboard.press('Enter');
  const r = await g(() => ({
    text: document.querySelector('#ending .song').textContent,
    name: window.game.heroName,
    ledger: window.game.ledger.lines()[2],
    keysHeld: [...window.game.keys].join(''),
  }));
  assert(r.name === 'ayo wsad' && r.text.includes('His name is AYO WSAD') && r.ledger.startsWith('AYO WSAD') && r.keysHeld === '', JSON.stringify(r).slice(0, 300));
  await page.keyboard.press('Enter');
  assert(await g(() => document.querySelector('#ending').hidden), 'did not close');
  return r.text.split('\n').find((l) => l.startsWith('His name'));
});

await check('errors', 'No console or page errors', async () => {
  assert(errors.length === 0, errors.slice(0, 3).join(' | '));
});

let pass = 0;
for (const r of results) {
  if (r.ok) pass++;
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.measured ? `  (${r.measured})` : ''}`);
}
console.log(`\n${pass} of ${results.length} pass`);
await browser.close();
process.exit(pass === results.length ? 0 : 1);
