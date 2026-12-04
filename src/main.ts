import * as THREE from 'three';
import './style.css';
import { AsciiRenderer } from './asciiPass';
import { buildWorld } from './world';
import { Player, STANCES, MAX_HP, MAX_NYAMA, CHAIN_BONUS, CHAIN_CAP, MIXES, type Stance } from './player';
import { CombatPopups } from './popups';
import { EnemyManager } from './enemies';
import { shared, MoonShadow } from './sceneMaterial';
import { ResonanceRing, BrazierSparks, BladeTrail, SlashArcs, EmberBurst, StrikePillars } from './vfx';
import { MAT } from './glyphs';
import { LightManager, RingLights, Restoration } from './lights';
import { ExtractionPylon } from './outpost';
import { CombatAudio } from './audio';
import { SkirmishDirector } from './director';
import { Continent, worldSeed } from './procgen/continent';
import { WorldStreamer } from './procgen/stream';
import { CULTURES } from './procgen/cultures';
import { WorldMap } from './worldMap';
import { Honour, DEEDS } from './honour';
import { Council } from './council';
import { Ledger } from './ledger';
import { Quest, compass, SPIRE } from './quest';
import { griotSong } from './ending';
import { TouchControls, wantsTouch } from './touch';
import { Quality } from './quality';
import { Townsfolk, TALK_R } from './folk/townsfolk';
import { TalkPanel } from './folk/talk';
import { RegionalHeat } from './heat';
import { Pylons } from './pylons';
import { Story } from './story';
import { Finale } from './finale';
import { Remembrance } from './folk/memory';
import { loadSave, writeSave, clearSave, cleanName, savingEnabled, type SaveData } from './save';

// Colours are authored as plain hex values and written straight to screen.
THREE.ColorManagement.enabled = false;

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
// Phones get touch controls and start a quality tier lower.
const touchMode = wantsTouch();
const quality = new Quality(touchMode);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.spec.pixelRatio));
// The ASCII pass already outputs final display colours.
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;

const ascii = new AsciiRenderer(renderer);
const scene = new THREE.Scene();
// High 3/4 view with a narrow lens. 42 degrees shows the towers' side faces;
// with a 25 degree lens a steeper pitch flattens them.
const PITCH = THREE.MathUtils.degToRad(42);
const camera = new THREE.PerspectiveCamera(25, 1, 1, 400);

// Alkebulan is rolled fresh every game (?seed=N replays one).
// A saved journey keeps its continent (?seed=N plays that seed unsaved, ?new=1 starts over).
const saved = loadSave();
const continent = new Continent(saved?.seed ?? worldSeed());
const { dust, lamps, noReflect, colliders, braziers, terrain, hamlet, settlement, isBare } = buildWorld(scene, continent);
const lights = new LightManager();
lamps.forEach((l) => lights.add(l));
// The land beyond the outpost streams in around the hero.
const streamer = new WorldStreamer(scene, terrain, continent, colliders, lights, noReflect, isBare);
streamer.preload(new THREE.Vector3(4, 0, 6));
const worldMap = new WorldMap(continent, terrain);
console.info(`Alkebulan seed ${continent.seed}`);
const ringLights = new RingLights();
const restoration = new Restoration();
// The Collaborator extraction pylon stands behind the captain's post.
const pylon = new ExtractionPylon(scene, new THREE.Vector3(0, 0, -24.5), colliders, lights);
let restoredAt = -1;
const ring = new ResonanceRing(scene);
const moon = new MoonShadow();
const player = new Player();
player.setColliders(colliders);
// Aim assist turns swings toward living enemies and the standing pylon.
player.targets = () => {
  // Sand in the eyes: no aim assist until it clears.
  if (clock.elapsedTime < blindUntil) return [];
  const out = enemies.list.filter((e) => e.alive).map((e) => ({ pos: e.position, r: e.a.radius }));
  if (!pylon.broken) out.push({ pos: pylon.position, r: ExtractionPylon.RADIUS });
  for (const p of landPylons.standing()) out.push({ pos: p.position, r: ExtractionPylon.RADIUS });
  return out;
};
let lastPlayerState = player.state;
scene.add(player.root);
const sparks = new BrazierSparks(scene, braziers);
ascii.fires = braziers.map((b) => b.clone().setY(1.0));
const trail = new BladeTrail(scene);
const tip = new THREE.Vector3();
// The Ngoni-Blade throws a little gold bounce light around the hero.
const bladeLight = lights.add({ pos: new THREE.Vector3(), color: '#F2C94C', power: 0.3, flicker: 0.05, radius: 5 });

const slashes = new SlashArcs(scene);
const embers = new EmberBurst(scene);
// Red sparks and pillars where heavy blows, broken guards and kills land.
const strikeSparks = new EmberBurst(scene, MAT.strike);
const pillars = new StrikePillars(scene);
const SPAWN = new THREE.Vector3(4, 0, 6);
/**
 * Where a fallen wanderer rises: the last place he stood unhurt with no
 * fight close by. Taken every second, so a lost fight at a key restarts at
 * the key, not back at the outpost hundreds of metres away.
 */
const checkpoint = SPAWN.clone();
let checkpointClock = 0;
function updateCheckpoint(dt: number) {
  checkpointClock += dt;
  if (checkpointClock < 1) return;
  checkpointClock = 0;
  const p = player.root.position;
  if (player.state === 'dead' || player.hp < 50 || player.sinceHurt < 3) return;
  if (continent.isSea(p.x, p.z) || terrain.riverDist(p.x, p.z) < 3) return;
  const threat = enemies.list.some((e) => e.alive && e.position.distanceTo(p) < 24 && (e.state === 'combat' || e.state === 'telegraph'));
  if (!threat) checkpoint.copy(p);
}
const waypointAt = new THREE.Vector3();
/** Seconds the hero stays blinded by a sand throw. */
let blindUntil = -1;

// Camera orbit around the hero: Q/E turn, mouse wheel zooms.
let yaw = 0;
// Close enough that a fighter is a figure of many characters, not a few
// (phones a little closer still: the screen is small).
let distance = touchMode ? 38 : 44;
const keys = new Set<string>();
const audio = new CombatAudio();

// Red edge flash when the hero is hurt; gold when he parries.
const flash = document.createElement('div');
flash.id = 'flash';
document.body.appendChild(flash);
function screenFlash(color: string, strength: number) {
  flash.style.transition = 'none';
  flash.style.boxShadow = `inset 0 0 160px 40px ${color}`;
  flash.style.opacity = String(strength);
  void flash.offsetWidth;
  flash.style.transition = 'opacity 0.35s ease-out';
  flash.style.opacity = '0';
}
/** Short prompt overrides (PARRY, GUARD) shown for a moment. */
let callout = '';
let calloutUntil = 0;
function callOut(text: string, seconds = 0.5) {
  callout = text;
  calloutUntil = clock.elapsedTime + seconds;
}

const popups = new CombatPopups();
/** HP a felled foe gives back: the wanderer draws breath from a won exchange. */
const KILL_HEAL = 8;

/** Combat feedback shared with the enemy code. */
const combat = {
  /** Seconds of hit-stop left: the simulation freezes, rendering continues. */
  hitStop: 0,
  /** Camera shake (0..1), decays every frame. */
  shake: 0,
  /** True for the frame the Silencing Chord goes off. */
  chordFired: false,
  /** Nyama the Silencing Chord costs. */
  CHORD_COST: 30,
  freeze(s: number) {
    combat.hitStop = Math.max(combat.hitStop, s);
  },
  kick(a: number) {
    combat.shake = Math.min(1, combat.shake + a);
  },
  /** A successful parry: freeze, glitch, embers, a clang. Nyama is granted by the player. */
  onParry(at: THREE.Vector3) {
    combat.freeze(0.12);
    combat.kick(0.35);
    ascii.glitchFrames = 2;
    embers.trigger(at);
    ringLights.trigger(at, '#F2C94C', 4.5, 0.4, 0.8, 1.3);
    audio.clang();
    screenFlash('#F2C94C', 0.35);
    callOut('PARRY &middot; COUNTER [J]', 0.7);
  },
  onBlock(at: THREE.Vector3) {
    combat.freeze(0.04);
    combat.kick(0.15);
    embers.trigger(at);
    audio.block();
    callOut('GUARD', 0.4);
  },
  onPlayerHurt(at: THREE.Vector3, heavy: boolean) {
    strikeSparks.trigger(at.clone().setY(at.y + 1.6));
    combat.freeze(heavy ? 0.12 : 0.07);
    combat.kick(heavy ? 0.9 : 0.5);
    audio.hurt();
    screenFlash('#A64B2A', heavy ? 0.9 : 0.6);
  },
  onEnemyHit(at: THREE.Vector3, heavy: boolean, killed: boolean, damage?: number, broke?: boolean) {
    combat.freeze(killed ? 0.12 : broke ? 0.1 : heavy ? 0.08 : 0.05);
    combat.kick(killed ? 0.4 : broke ? 0.35 : heavy ? 0.3 : 0.18);
    embers.trigger(at);
    audio.hit(heavy, killed);
    if (damage !== undefined && damage > 0) popups.spawn(at.clone().setY(at.y + 0.8), String(Math.round(damage)), heavy ? 'heavy' : 'hit');
    if (heavy || killed || broke) strikeSparks.trigger(at);
    if (killed) pillars.trigger(at, 8);
    else if (broke) pillars.trigger(at, 5);
    if (broke) {
      popups.spawn(at.clone().setY(at.y + 2.2), 'GUARD BROKEN', 'break');
      ringLights.trigger(at, '#FF9E3D', 3.2, 0.35, 0.8, 1.1);
    }
    if (killed && damage !== undefined && player.state !== 'dead') {
      const before = player.hp;
      player.hp = Math.min(MAX_HP, player.hp + KILL_HEAL);
      if (player.hp > before) popups.spawn(player.root.position.clone().setY(player.root.position.y + 3), `+${Math.round(player.hp - before)}`, 'heal');
    }
  },
  onTell(e: { slam: boolean }) {
    audio.tell(e.slam);
  },
  onWindow() {
    audio.now();
  },
  /** A syndicate tough's sand throw: an ochre wash, a stutter, no aim assist. */
  onBlind() {
    blindUntil = clock.elapsedTime + 1.6;
    combat.kick(0.2);
    ascii.glitchFrames = 3;
    audio.block();
    screenFlash('#C9A15A', 0.85);
    callOut('BLINDED', 1.2);
  },
  onDuelWon(c: { position: THREE.Vector3 }) {
    honour.record(clock.elapsedTime, c.position.x, c.position.z, 'AN HONEST DUEL', DEEDS.standoff);
  },
  /** A parried spark rig bursts: white-blue ring, embers, a hard freeze. */
  onOverload(at: THREE.Vector3) {
    combat.freeze(0.1);
    combat.kick(0.45);
    embers.trigger(at);
    ringLights.trigger(at, '#9FD8F0', 3.6, 0.5, 1.2, 1.4);
    ascii.glitchFrames = 2;
    audio.clang();
    callOut('RIG OVERLOAD', 0.9);
  },
};

const enemies = new EnemyManager(scene, colliders, combat);
// Roaming squads beyond the walls: bandits, raiders, scavengers and Iron
// Silence patrols, steered into each other on the paths and at the fords.
const director = new SkirmishDirector(enemies, {
  seed: 7,
  terrain,
  paths: settlement.lines.slice(0, settlement.paths).map((l) => l.map(([x, z]) => new THREE.Vector2(x, z))),
  sites: settlement.sites,
  outpost: new THREE.Vector2(0, -10),
  outpostR: 30,
});
director.enabled = new URLSearchParams(location.search).get('director') !== 'off';
director.onClash = (s, at) => {
  if (at.distanceTo(player.root.position) > 45) return;
  const other = s.rival ? SkirmishDirector.label(s.rival.kind) : s.faction === 'silence' ? 'THE UNDERWORLD' : 'THE IRON SILENCE';
  callOut(`SKIRMISH &middot; ${SkirmishDirector.label(s.kind)} vs ${other}`, 2.2);
};

// ---- Honour: the wanderer's deeds, and the council's own ----
const honour = new Honour(
  (x, z) => continent.culture(x, z),
  (x, z) => [
    ...streamer.sites.map((s) => ({ x: s.x, z: s.z, r: s.kind === 'town' ? 55 : 38, name: s.name, culture: s.culture })),
    ...settlement.sites
      .filter((s) => s.kind !== 'gate')
      .map((s) => ({ x: s.x, z: s.z, r: 24, name: s.kind === 'hamlet' ? 'THE EAST HAMLET' : 'A HOME VILLAGE', culture: continent.culture(s.x, s.z) })),
  ].filter((p) => Math.hypot(p.x - x, p.z - z) < 80),
);
honour.onDeed = (d) => {
  const sign = d.brutality ? `BRUTALITY +${d.brutality}` : `HONOUR +${d.honour}`;
  callOut(`${d.text} &middot; ${sign}`, 1.8);
  heat.fromDeed(d);
};
// ---- Heat: how hard the Iron Silence presses on each land, and how the crews there take the wanderer ----
const heat = new RegionalHeat(continent.seed, continent, terrain);
heat.onBand = (people, now) => {
  const name = CULTURES[people].name.replace("'", '&#39;');
  const say = now === 'crackdown' ? 'CRACKDOWN &middot; THE CREWS PUT A PRICE ON YOUR HEAD' : now === 'calm' ? 'THE SILENCE EASES &middot; THE CREWS CALL YOU FRIEND' : 'WATCHED &middot; THE CREWS KEEP THEIR DISTANCE';
  callOut(`${name} &middot; ${say}`, 3);
};
heat.onWild = (kind, b) => {
  const who = SkirmishDirector.label(kind);
  callOut(kind === 'patrol' ? `${who} ON THE ROAD` : `${who} ON THE ROAD &middot; ${b === 'calm' ? 'ALLIES HERE' : b === 'watched' ? 'WARY OF YOU' : 'HUNTING YOU'}`, 2.2);
};
// Brutality draws more squads: word of a killer travels.
director.extraHeat = () => honour.brutality * 0.5;
const council = new Council(continent.seed);
council.onHead = (now) => {
  callOut(`THE COUNCIL &middot; ${CULTURES[now.people].name.replace("'", '&#39;')} NOW HEADS IT`, 3);
};
council.onDeed = (d, seat) => {
  // Word from the capital, when nothing louder is on screen.
  if (clock.elapsedTime < calloutUntil) return;
  // Now and then the council raises a cup to one of the remembered.
  const cup = Math.random() < 0.25 ? memory.toast(seat.people) : null;
  if (cup) {
    callOut(`THE COUNCIL RAISES A CUP TO ${cup.short.toUpperCase()}, ${cup.known.toUpperCase()}`, 2.8);
    return;
  }
  callOut(`WORD FROM THE CAPITAL &middot; ${seat.title.toUpperCase()} ${seat.name.toUpperCase()} ${d.honour > 0 ? '+' : ''}${d.honour}`, 2.4);
};
const ledger = new Ledger(honour, council);

// ---- The main quest: the Great Balafon's seven keys, and Hudas ----
const quest = new Quest(scene, continent, terrain, enemies, council, colliders, lights);
quest.onEvent = (text, seconds) => callOut(text, seconds ?? 2.4);
quest.onKey = (k) => {
  honour.record(clock.elapsedTime, k.x, k.z, 'A KEY OF THE GREAT BALAFON', 8);
  saveNow();
};
// ---- The story in chapters, and Hudas's agents on the roads ----
const story = new Story(scene, continent, terrain, enemies, quest);
const storyEl = document.createElement('div');
storyEl.id = 'story';
storyEl.hidden = true;
storyEl.innerHTML = '<div class="head"></div><div class="text"></div>';
document.body.appendChild(storyEl);
let storyUntil = 0;
story.onBanner = (head, text, seconds) => {
  storyEl.querySelector('.head')!.innerHTML = head;
  storyEl.querySelector('.text')!.textContent = text;
  storyEl.hidden = false;
  storyUntil = clock.elapsedTime + seconds;
};
const finale = new Finale(scene, terrain, enemies, quest, story, council);
story.onDeed = (x, z, text, h) => {
  honour.record(clock.elapsedTime, x, z, text, h);
  saveNow();
};
// ---- The griot's song, and the name the wanderer gives at last ----
let heroName: string | null = saved?.name ?? null;
ledger.name = heroName;
const endingEl = document.createElement('div');
endingEl.id = 'ending';
endingEl.hidden = true;
endingEl.innerHTML = `<pre class="song"></pre>
<form class="naming"><label>HIS NAME <input name="hero" maxlength="24" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" /></label><button type="submit">SPEAK IT</button></form>
<button class="wander" type="button">KEEP WANDERING</button>`;
document.body.appendChild(endingEl);
const songEl = endingEl.querySelector<HTMLPreElement>('.song')!;
const nameForm = endingEl.querySelector<HTMLFormElement>('.naming')!;
const nameInput = nameForm.querySelector<HTMLInputElement>('input')!;
const wanderBtn = endingEl.querySelector<HTMLButtonElement>('.wander')!;
function showSong() {
  songEl.textContent = griotSong(honour, council, heroName, memory.verses()).join('\n');
  nameForm.hidden = !!heroName;
  wanderBtn.hidden = !heroName;
  endingEl.hidden = false;
  if (!heroName && !touchMode) setTimeout(() => nameInput.focus(), 0);
}
nameForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const n = cleanName(nameInput.value);
  if (!n) {
    nameInput.value = '';
    nameInput.placeholder = 'two letters or more';
    return;
  }
  heroName = n;
  ledger.name = n;
  nameInput.blur();
  showSong();
  saveNow();
});
wanderBtn.addEventListener('click', () => act.closeEnding());
quest.onVictory = () => {
  const h = quest.hudas!.position;
  honour.record(clock.elapsedTime, h.x, h.z, 'HUDAS FALLS', 20);
  showSong();
  saveNow();
};
// ---- The people of every village: talk, gossip, rumours of keys, side deeds ----
const town = new Townsfolk(scene, continent, terrain, colliders, enemies, honour, council, quest);
town.onEvent = (text, seconds) => callOut(text, seconds ?? 2.4);
// ---- The remembered: a hundred historical figures, kept in memorials, talk and song ----
const memory = new Remembrance(scene, terrain, colliders);
memory.onRemember = (f) => callOut(`REMEMBERED &middot; ${f.short.toUpperCase()}`, 2.4);
town.memory = memory;
story.memory = memory;
const talk = new TalkPanel(town, () => player.root.position);
ledger.sections.push(() => story.ledger());
ledger.sections.push(() => quest.ledger(player.root.position));
ledger.sections.push(() => town.ledger());
ledger.sections.push(() => heat.ledger());
// ---- Pylons across Alkebulan: one outside about a third of the villages in every land ----
const landPylons = new Pylons(scene, continent, terrain, colliders, lights, enemies);
landPylons.heatAt = (x, z) => heat.at(x, z);
landPylons.onBreak = (p, tally) => {
  const name = CULTURES[p.people].name.replace("'", '&#39;');
  ringLights.trigger(new THREE.Vector3(p.x, 0, p.z), '#4B9560', 46, 4.5, 3.5, 1.4);
  ringLights.trigger(new THREE.Vector3(p.x, 0, p.z), '#F2C94C', 40, 5.0, 2.0, 0.9);
  ascii.glitchFrames = 2;
  honour.record(clock.elapsedTime, p.x, p.z, `A PYLON FALLS IN ${name}`, DEEDS.pylon);
  callOut(`${name} &middot; PYLONS BROKEN ${tally.broken} OF ${tally.known}`, 3);
  saveNow();
};
ledger.sections.push(() => landPylons.ledger());
ledger.sections.push(() => memory.ledger());
town.heatAt = (x, z) => heat.at(x, z);
worldMap.markers = () => [...landPylons.markers(), ...quest.markers(), ...story.markers(), ...town.markers()];

/** Ring colour of each stance's named moves: gold, terracotta, green, bone. */
const STANCE_RING: Record<Stance, string> = { kora: '#F2C94C', djembe: '#C8553A', talking_drum: '#4B9560', masenqo: '#E6DFD3' };
const MIX_NAMES = new Set(Object.values(MIXES).map((m) => m.name));
const STANCE_KEYS: Record<string, Stance> = { Digit1: 'djembe', Digit2: 'talking_drum', Digit3: 'kora', Digit4: 'masenqo' };
const SHIFT_TAP = 0.18;
let shiftDownAt = -1;
let chordQueued = false;
const moveDir = new THREE.Vector2();

// The same actions answer the keyboard, the mouse and the touch buttons.
const act = {
  attack() {
    if (enemies.standoffLocked) enemies.standoffStrike(player);
    else player.attack();
  },
  /** Talks to the resident in reach, if any. */
  talk() {
    if (player.state === 'dead' || talk.open || enemies.standoffLocked) return false;
    const f = town.nearest(player.root.position);
    if (f) {
      talk.start(f);
      return true;
    }
    const m = memory.nearest(player.root.position);
    if (!m) return false;
    const { head, text } = memory.read(m);
    story.onBanner(head, text, 10);
    return true;
  },
  standoff() {
    if (!enemies.standoffAvailable(player)) return false;
    enemies.startStandoff(player);
    return true;
  },
  rise() {
    if (player.state !== 'dead') return;
    player.respawn(checkpoint);
    director.reset();
    enemies.reset();
    blindUntil = -1;
  },
  closeEnding() {
    // The song waits for his name.
    if (!heroName) return;
    endingEl.hidden = true;
  },
};

addEventListener('keydown', (e) => {
  // Typing a name is not playing.
  if (e.target instanceof HTMLInputElement) return;
  audio.unlock();
  const k = e.key.toLowerCase();
  keys.add(k);
  if (e.repeat) return;
  if (e.code === 'Space') {
    e.preventDefault();
    chordQueued = true;
  }
  if (k === 'j') act.attack();
  // E calls a standoff while the prompt shows; otherwise it turns the camera.
  if (k === 'e' && (act.talk() || act.standoff())) keys.delete('e');
  if (k === 'k') player.parry();
  if (k === 'l') player.dash(moveDir);
  if (k === 'shift') shiftDownAt = clock.elapsedTime;
  if (k === 'r') act.rise();
  if (STANCE_KEYS[e.code]) player.setStance(STANCE_KEYS[e.code]);
  // Look-dev toggles: P = palette hue lock, B = woodblock bands.
  if (k === 'm') audio.toggleMute();
  if (k === 'n') worldMap.toggle();
  if (k === 'h') ledger.toggle();
  if (k === 'enter' || k === 'escape') act.closeEnding();
  if (k === 'p') ascii.snap = ascii.snap > 0 ? 0 : 1;
  if (k === 'b') shared.uBands.value = shared.uBands.value > 0 ? 0 : 1;
});
addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  keys.delete(k);
  if (k === 'k') player.releaseGuard();
  // A quick Shift tap while moving dashes; holding Shift sprints.
  if (k === 'shift' && shiftDownAt >= 0 && clock.elapsedTime - shiftDownAt < SHIFT_TAP && moveDir.lengthSq() > 0.01) {
    player.dash(moveDir);
  }
  if (k === 'shift') shiftDownAt = -1;
});
addEventListener('blur', () => keys.clear());
canvas.addEventListener('mousedown', (e) => {
  audio.unlock();
  if (e.button === 0) act.attack();
  if (e.button === 2) player.parry();
});
canvas.addEventListener('mouseup', (e) => {
  if (e.button === 2) player.releaseGuard();
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener(
  'wheel',
  (e) => {
    distance = THREE.MathUtils.clamp(distance + e.deltaY * 0.05, 25, 110);
  },
  { passive: true },
);

// ---- Touch: a floating stick, thumb buttons, drag to turn, pinch to zoom ----
const touch = touchMode
  ? new TouchControls({
      attack: act.attack,
      parryDown: () => player.parry(),
      parryUp: () => player.releaseGuard(),
      dash: () => player.dash(moveDir),
      chord: () => (chordQueued = true),
      context: () => {
        if (player.state === 'dead') act.rise();
        else if (enemies.standoffLocked) act.attack();
        else if (!act.talk()) act.standoff();
      },
      map: () => worldMap.toggle(),
      ledger: () => ledger.toggle(),
      turn: (dx) => (yaw -= dx * 0.008),
      zoom: (scale) => (distance = THREE.MathUtils.clamp(distance * scale, 25, 110)),
      unlock: () => {
        audio.unlock();
        goFullscreen();
      },
    })
  : null;
/** On the first touch, phones go fullscreen and hold landscape where the browser allows it. */
let triedFullscreen = false;
function goFullscreen() {
  if (triedFullscreen || new URLSearchParams(location.search).has('touch')) return;
  triedFullscreen = true;
  const el = document.documentElement;
  if (!el.requestFullscreen || document.fullscreenElement) return;
  el.requestFullscreen({ navigationUI: 'hide' })
    .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
    .catch(() => {});
}
// Played offline once installed to the home screen.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
// Tap a stance in the top bar to switch to it (touch has no number keys).
document.getElementById('stance')!.addEventListener('pointerdown', (e) => {
  const st = (e.target as HTMLElement).closest<HTMLElement>('[data-stance]')?.dataset.stance as Stance | undefined;
  if (st) player.setStance(st);
});
// Tap the ending or an open panel to close it.

quality.onChange = (tier, spec) => {
  console.info(`quality tier ${tier}`);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, spec.pixelRatio));
  applyQuality();
  resize();
};
function applyQuality() {
  const spec = quality.spec;
  ascii.bloomOn = spec.bloom;
  ascii.cell = spec.cell;
  ascii.halo = spec.halo;
  streamer.loadR = spec.loadR;
  streamer.dropR = spec.dropR;
}
applyQuality();

function resize() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  ascii.resize(w, h, renderer.getPixelRatio());
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ---- HUD: HP, nyama, stance and a prompt slot in the top bar ----
const hud = {
  hp: document.getElementById('hp')!,
  honour: document.getElementById('honour')!,
  quest: document.getElementById('quest')!,
  nyama: document.getElementById('nyama')!,
  stance: document.getElementById('stance')!,
  prompt: document.getElementById('prompt')!,
};
const hudCache: Record<string, string> = {};
function setHud(key: keyof typeof hud, html: string) {
  if (hudCache[key] === html) return;
  hudCache[key] = html;
  hud[key].innerHTML = html;
}
function bar(v: number, max: number) {
  const n = Math.round((v / max) * 10);
  return '[' + '#'.repeat(n) + '-'.repeat(10 - n) + ']';
}
function updateHud() {
  setHud('hp', `HP <b>${bar(player.hp, MAX_HP)}</b> ${String(Math.ceil(player.hp)).padStart(3)}`);
  const h = Math.round(heat.at(player.root.position.x, player.root.position.z));
  setHud('honour', `HONOUR <b>${String(honour.honour).padStart(3)}</b>${honour.brutality ? ` &middot; SHADOW ${honour.brutality}` : ''} &middot; HEAT <b class="${h >= 65 ? 'hot' : ''}">${h}</b>`);
  const pp = player.root.position;
  const next = quest.nextKey(pp.x, pp.z);
  setHud(
    'quest',
    quest.phase === 'keys'
      ? `KEYS <b>${quest.found}/7</b>${next ? ` &middot; ${next.site.name} ${compass(pp, next.x, next.z)}` : ''}`
      : quest.phase === 'done'
        ? 'THE BALAFON SINGS'
        : `KEYS <b>7/7</b> &middot; SOLAR SPIRE ${compass(pp, SPIRE.x, SPIRE.y)}`,
  );
  setHud('nyama', `NYAMA <b>${bar(player.nyama, MAX_NYAMA)}</b> ${String(Math.floor(player.nyama)).padStart(3)}`);
  const order: Stance[] = ['djembe', 'talking_drum', 'kora', 'masenqo'];
  setHud(
    'stance',
    order.filter((st) => player.learned.has(st)).map((st) => {
      const label = touch ? STANCES[st].label : `[${order.indexOf(st) + 1}] ${STANCES[st].label}`;
      return `<span data-stance="${st}">${st === player.stance ? `<b>${label}</b>` : label}</span>`;
    }).join(' | '),
  );
  const so = enemies.standoff;
  let prompt = '';
  let near: ReturnType<Townsfolk['nearest']> = null;
  let nearPylon: ExtractionPylon | null = null;
  let mem: ReturnType<Remembrance['nearest']> = null;
  if (player.state === 'dead') prompt = touch ? 'FALLEN' : 'FALLEN &middot; [R] RISE AGAIN';
  else if (so.phase === 'wait') prompt = 'STANDOFF &middot; WAIT...';
  else if (so.phase === 'flash') prompt = touch ? 'STRIKE!' : 'STRIKE [J]';
  else if (so.phase === 'done') prompt = so.result;
  else if (clock.elapsedTime < calloutUntil) prompt = callout;
  else if (enemies.standoffAvailable(player)) prompt = touch ? 'STANDOFF OFFERED' : '[E] STANDOFF';
  else if (restoredAt >= 0 && clock.elapsedTime - restoredAt < 4) prompt = 'THE LAND REMEMBERS';
  else if (!talk.open && (near = town.nearest(player.root.position))) prompt = `${touch ? '' : '[E] '}TALK &middot; ${near.name.toUpperCase()}, ${near.role.toUpperCase()}`;
  else if (!talk.open && (mem = memory.nearest(player.root.position))) prompt = `${touch ? '' : '[E] '}READ &middot; MEMORIAL TO ${mem.figure.short.toUpperCase()}`;
  else if (town.active) prompt = `DEED &middot; ${town.objective(player.root.position)}`;
  else if (!pylon.broken && pylon.position.distanceTo(player.root.position) < 7) {
    prompt = `EXTRACTION PYLON ${bar(pylon.hp, ExtractionPylon.MAX_HP)} &middot; BREAK ITS DAMPENER`;
  } else if ((nearPylon = landPylons.nearest(player.root.position))) {
    prompt = `EXTRACTION PYLON ${bar(nearPylon.hp, ExtractionPylon.MAX_HP)} &middot; BREAK ITS DAMPENER`;
  } else prompt = story.objective(player.root.position);
  setHud('prompt', prompt);
  // The touch context button: rise when fallen, strike in a standoff, duel when offered.
  touch?.setContext(
    player.state === 'dead'
      ? 'RISE'
      : enemies.standoffLocked
          ? 'STRIKE'
          : enemies.standoffAvailable(player)
            ? 'DUEL'
            : !talk.open && town.nearest(player.root.position)
              ? 'TALK'
              : !talk.open && memory.nearest(player.root.position)
                ? 'READ'
                : null,
  );
}

const move = new THREE.Vector2();
const clock = new THREE.Clock();

// ---- Where the wanderer is: the people whose land this is, and the settlement he has reached ----
const placeEl = document.getElementById('place')!;
let placeKey = 'home';
function updatePlace() {
  const p = player.root.position;
  const home = Math.hypot(p.x, p.z + 10) < 95;
  const site = streamer.sites.find((s) => Math.hypot(s.x - p.x, s.z - p.z) < (s.kind === 'town' ? 55 : 38));
  const culture = CULTURES[site ? site.culture : continent.culture(p.x, p.z)];
  const key = home ? 'home' : site ? site.id : culture.id;
  if (key === placeKey) return;
  placeKey = key;
  const cap = (s: string) => s.toLowerCase().replace(/(^|[\s-])\S/g, (m) => m.toUpperCase());
  if (home) {
    placeEl.innerHTML = 'Kumbi-Sankore &middot; edge of the Harmattan Dune Sea';
  } else if (site) {
    placeEl.innerHTML = `${cap(site.name)} &middot; ${cap(culture.name)}`;
    callOut(`${site.name} &middot; ${culture.name}`, 2.6);
    // The highland masters teach the bow stance to any wanderer who comes to them.
    if (site.culture === 'aksum-lalibela' && !player.learned.has('masenqo')) {
      player.learned.add('masenqo');
      callOut(`THE MASENQO MASTER OF ${site.name} TEACHES YOU THE BOW STANCE &middot; [4]`, 4);
    }
  } else {
    placeEl.innerHTML = `${cap(culture.name)} &middot; land of ${culture.people}`;
    callOut(`${culture.name} &middot; ${culture.people.toUpperCase()}`, 2.6);
  }
}

let lastFrame = performance.now();
function frame() {
  const now = performance.now();
  quality.sample(Math.min((now - lastFrame) / 1000, 0.5));
  lastFrame = now;
  const rawDt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  // Hit-stop freezes the simulation; the camera and rendering keep going.
  const dt = combat.hitStop > 0 ? 0 : rawDt;
  combat.hitStop = Math.max(0, combat.hitStop - rawDt);
  shared.uTime.value = t;
  lights.update(t, player.root.position);
  ringLights.update(dt);
  restoration.update(dt);
  pylon.update(dt, t);
  ring.update(dt);
  slashes.update(dt);
  embers.update(dt);
  strikeSparks.update(dt);
  pillars.update(dt);

  // Silencing Chord: an area stun that costs nyama.
  combat.chordFired = false;
  if (chordQueued) {
    chordQueued = false;
    if (player.state !== 'dead' && player.nyama >= combat.CHORD_COST) {
      player.nyama -= combat.CHORD_COST;
      ring.trigger(player.root.position);
      audio.chord();
      ringLights.trigger(player.root.position, '#F2C94C', 9.8, 0.9, 1.4, 1.1);
      combat.chordFired = true;
    }
  }

  const fwd = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
  const side = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
  if (keys.has('q')) yaw += rawDt * 1.8;
  if (keys.has('e')) yaw -= rawDt * 1.8;

  // Camera-relative movement: forward is away from the camera.
  move.set(side, -fwd);
  // The touch stick moves in screen space, just like WASD (up the screen is forward).
  if (touch?.stick.active) move.set(touch.stick.x, touch.stick.y);
  if (move.lengthSq() > 1) move.normalize();
  move.rotateAround(new THREE.Vector2(), -yaw);
  if (enemies.standoffLocked) move.set(0, 0);
  moveDir.copy(move);
  const sprinting = (keys.has('shift') && shiftDownAt >= 0 && t - shiftDownAt >= SHIFT_TAP) || !!touch?.sprinting;
  const before = player.root.position.clone();
  player.update(dt, move, sprinting);
  // The sea stops the wanderer at wading depth.
  if (continent.isSea(player.root.position.x, player.root.position.z)) {
    player.root.position.x = before.x;
    player.root.position.z = before.z;
  }
  if (player.state === 'dash' && lastPlayerState !== 'dash') audio.dash();
  lastPlayerState = player.state;
  if (player.swing) {
    const sw = player.swing;
    audio.whoosh(sw.stance === 'djembe' ? 1 : sw.stance === 'kora' ? 0.45 : 0.2);
    const pylonHp = pylon.hp;
    slashes.spawn(sw.origin, sw.facing, sw.arc, sw.range, sw.tilt, sw.counter || sw.move ? 0.85 : 0.55);
    const hits = enemies.applySwing(sw, player);
    player.landed(hits);
    if (sw.move && (hits > 0 || sw.move === 'WIND STEP' || MIX_NAMES.has(sw.move))) {
      // A named move: its name over the hero, a ring in the stance's colour.
      popups.spawn(sw.origin.clone().setY(sw.origin.y + 3.4), sw.move, 'move');
      ringLights.trigger(sw.origin, STANCE_RING[sw.stance], 4 + sw.range * 0.4, 0.35, 0.9, 1.2);
      if (hits > 0) combat.kick(0.2);
    }
    if (pylon.applySwing(sw)) {
      // The dampener breaks: a green and gold wave restores the land.
      restoration.begin(pylon.position);
      ringLights.trigger(pylon.position, '#4B9560', Restoration.REACH, Restoration.LIFE, 3.5, 1.4);
      ringLights.trigger(pylon.position, '#F2C94C', 80, 5.0, 2.0, 0.9);
      ascii.glitchFrames = 2;
      restoredAt = clock.elapsedTime;
      honour.record(clock.elapsedTime, pylon.position.x, pylon.position.z, 'THE LAND REMEMBERS', DEEDS.pylon);
      saveNow();
    }
    if (pylon.hp < pylonHp) {
      // Blade on iron: same connect feedback as an enemy hit.
      combat.onEnemyHit(pylon.position.clone().setY(3), pylon.broken, pylon.broken);
      audio.clang();
    }
    const land = landPylons.applySwing(sw);
    if (land.hit?.pylon) {
      combat.onEnemyHit(land.hit.pylon.position.clone().setY(3), !!land.broke, !!land.broke);
      audio.clang();
    }
  }
  streamer.update(player.root.position);
  town.update(dt, t, player.root.position, streamer.sites);
  landPylons.update(dt, t, streamer.sites);
  memory.update(player.root.position, streamer.sites);
  // Walking off ends a talk.
  const speaking = talk.speaking;
  if (speaking && (player.state === 'dead' || speaking.pos.distanceTo(player.root.position) > TALK_R + 2.5)) talk.close();
  updatePlace();
  worldMap.update(t, player.root.position);
  director.update(dt, player.root.position, restoration.restored);
  heat.update(dt, player.root.position, enemies, director, director.enabled);
  const hpBefore = player.hp;
  enemies.update(dt, t, player, combat.chordFired, camera);
  if (player.hp < hpBefore - 0.5) popups.spawn(player.root.position.clone().setY(player.root.position.y + 2.6), `-${Math.round(hpBefore - player.hp)}`, 'hurt');
  popups.chain(player.chain, 1 + Math.min(player.chain, CHAIN_CAP) * CHAIN_BONUS);
  updateCheckpoint(rawDt);
  honour.judgeKills(t, enemies.list, SkirmishDirector.crew);
  council.update(dt);
  played += rawDt;
  if (t >= nextSave) saveNow();
  quest.update(dt, player.root.position);
  story.update(dt, player.root.position);
  finale.update(dt, player.root.position);
  if (!storyEl.hidden && t >= storyUntil) storyEl.hidden = true;
  ledger.update(t);
  // Everyone stands on the procedural terrain (and wades in the river).
  const pr = player.root.position;
  pr.y = terrain.heightAt(pr.x, pr.z);
  for (const e of enemies.list) e.position.y = terrain.heightAt(e.position.x, e.position.z);
  updateHud();
  shared.uPlayer.value.copy(player.root.position);

  const p = player.root.position;
  const flat = Math.cos(PITCH) * distance;
  const desired = new THREE.Vector3(
    p.x + Math.sin(yaw) * flat,
    p.y + Math.sin(PITCH) * distance,
    p.z + Math.cos(yaw) * flat,
  );
  camera.position.lerp(desired, 1 - Math.exp(-rawDt * 6));
  camera.lookAt(p.x, p.y + 1.2, p.z);
  // Screen shake: squared so small hits nudge and big ones jolt.
  combat.shake = Math.max(0, combat.shake - rawDt * 2.2);
  if (combat.shake > 0) {
    const k = combat.shake * combat.shake * 0.5;
    camera.position.x += (Math.random() - 0.5) * k;
    camera.position.y += (Math.random() - 0.5) * k;
    camera.position.z += (Math.random() - 0.5) * k;
  }

  // The trail brightens with speed (sprinting pushes it near full glow).
  player.root.updateMatrixWorld(true);
  player.bladeTip.getWorldPosition(tip);
  const speed = Math.hypot(player.velocity.x, player.velocity.z);
  const attacking = player.state === 'attack' || player.state === 'dash';
  const trailGlow = attacking ? 1 : THREE.MathUtils.clamp(0.35 + speed / 14, 0.35, 0.95);
  trail.update(tip, trailGlow);
  bladeLight.pos.copy(tip);
  bladeLight.power = 0.15 + trailGlow * 0.3;

  popups.update(rawDt, camera);
  const goal = quest.phase === 'keys' ? quest.nextKey(p.x, p.z) : quest.phase === 'done' ? null : { x: SPIRE.x, z: SPIRE.y };
  if (goal) {
    waypointAt.set(goal.x, terrain.heightAt(goal.x, goal.z) + 2.5, goal.z);
    const d = Math.hypot(goal.x - p.x, goal.z - p.z);
    popups.waypoint(camera, d > 6 ? waypointAt : null, `${quest.phase === 'keys' ? 'KEY' : 'SPIRE'} ${Math.round(d)} m`);
  } else popups.waypoint(camera, null, '');

  ascii.edgeFar = 95 + (distance - 58);
  moon.render(renderer, scene, p, [dust, sparks.points, trail.line, embers.points, strikeSparks.points, ...pillars.objects, ...slashes.objects, ...enemies.vfxObjects]);
  ascii.render(scene, camera, t, noReflect);
  requestAnimationFrame(frame);
}

// ---- Saving the journey: every 15 s, at each deed that matters, and when the page is left ----
let played = saved?.played ?? 0;
let nextSave = 15;
let forgetting = false;
function snapshot(): SaveData {
  const p = player.state === 'dead' ? checkpoint : player.root.position;
  return {
    v: 1,
    seed: continent.seed,
    savedAt: Date.now(),
    played,
    name: heroName,
    hero: {
      x: p.x,
      z: p.z,
      hp: player.state === 'dead' ? MAX_HP : player.hp,
      nyama: player.nyama,
      stance: player.stance,
      learned: [...player.learned],
    },
    honour: { honour: honour.honour, brutality: honour.brutality, deeds: honour.deeds.slice(-60), regard: [...honour.regard.entries()] },
    councilTime: council.time,
    quest: quest.snapshot(),
    pylonBroken: pylon.broken,
    folk: { done: [...town.done].map(([site, d]) => [site, d.deed, d.choice]), values: { ...honour.values }, roads: [...town.roadSeen] },
    heat: heat.snapshot(),
    pylons: [...landPylons.broken],
    story: story.snapshot(),
    remembered: [...memory.remembered],
  };
}
function saveNow() {
  nextSave = clock.elapsedTime + 15;
  if (!forgetting) writeSave(snapshot());
}
addEventListener('pagehide', saveNow);
document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && saveNow());

camera.position.set(4, 39, 49);
if (saved) {
  // Back where he left off: the same Honour, the council replayed to the
  // same hour, the keys he holds, the land he restored.
  honour.honour = saved.honour.honour;
  honour.brutality = saved.honour.brutality;
  honour.deeds.push(...saved.honour.deeds);
  for (const [k, r] of saved.honour.regard) honour.regard.set(k, { ...r });
  council.replay(saved.councilTime);
  quest.restore(saved.quest);
  for (const [site, deed, choice] of saved.folk?.done ?? []) town.done.set(site, { deed, choice });
  for (const id of saved.folk?.roads ?? []) town.roadSeen.add(id);
  if (saved.heat) heat.restore(saved.heat);
  for (const id of saved.pylons ?? []) landPylons.broken.add(id);
  for (const n of saved.remembered ?? []) memory.remembered.add(n);
  if (saved.story) story.restore(saved.story, new THREE.Vector3(saved.hero.x, 0, saved.hero.z));
  for (const [v, n] of Object.entries(saved.folk?.values ?? {})) if (v in honour.values) honour.values[v as keyof typeof honour.values] = n;
  if (saved.pylonBroken) {
    pylon.shatter();
    restoration.begin(pylon.position);
    restoration.age = 99;
  }
  for (const st of saved.hero.learned) player.learned.add(st);
  player.setStance(saved.hero.stance);
  player.hp = saved.hero.hp;
  player.nyama = saved.hero.nyama;
  const { x, z } = saved.hero;
  player.root.position.set(x, terrain.heightAt(x, z), z);
  checkpoint.copy(player.root.position);
  streamer.preload(player.root.position);
  camera.position.set(x, 39, z + 43);
  showWelcome(saved);
}
requestAnimationFrame(frame);

/** The card that greets a returning player: carry on, or forget and start over. */
function showWelcome(d: SaveData) {
  const el = document.createElement('div');
  el.id = 'welcome';
  const mins = Math.round(d.played / 60);
  const who = d.name ? d.name.toUpperCase() : 'THE WANDERER';
  const keys = d.quest.keys.filter((k) => k.taken).length;
  el.innerHTML = `<pre>THE GRIOT REMEMBERS YOU

${who}
HONOUR ${d.honour.honour} &middot; BRUTALITY ${d.honour.brutality} &middot; KEYS ${keys}/7
Alkebulan seed ${d.seed} &middot; ${mins} min on the road</pre>
<div class="row"><button type="button" class="go">CONTINUE</button><button type="button" class="forget">NEW JOURNEY</button></div>`;
  document.body.appendChild(el);
  const forget = el.querySelector<HTMLButtonElement>('.forget')!;
  const close = () => {
    el.remove();
    removeEventListener('keydown', onKey, true);
  };
  const startOver = () => {
    if (!forget.classList.contains('armed')) {
      forget.classList.add('armed');
      forget.textContent = 'TAP AGAIN: FORGET IT ALL';
      return;
    }
    forgetting = true;
    clearSave();
    location.reload();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === 'Escape') close();
    else if (e.key.toLowerCase() === 'n') startOver();
    else return;
    e.stopPropagation();
    e.preventDefault();
  };
  addEventListener('keydown', onKey, true);
  el.querySelector('.go')!.addEventListener('click', close);
  forget.addEventListener('click', startOver);
}

// Small hook for automated screenshots and debugging.
const view = {
  get distance() {
    return distance;
  },
  set distance(v: number) {
    distance = v;
  },
  get yaw() {
    return yaw;
  },
  set yaw(v: number) {
    yaw = v;
  },
};
(window as unknown as { game: unknown }).game = {
  player,
  camera,
  keys,
  ring,
  colliders,
  trail,
  sparks,
  combat,
  slashes,
  embers,
  STANCES,
  enemies,
  scene,
  view,
  ascii,
  shared,
  lights,
  ringLights,
  restoration,
  pylon,
  director,
  terrain,
  hamlet,
  settlement,
  world: { continent, streamer, map: worldMap, cultures: CULTURES, Continent, Townsfolk },
  heat,
  pylons: landPylons,
  story,
  finale,
  memory,
  honour,
  council,
  ledger,
  quest,
  quality,
  touch,
  town,
  talk,
  save: { snapshot, saveNow, clear: clearSave, enabled: savingEnabled() },
  get heroName() {
    return heroName;
  },
  /** Shows the griot's song (tests). */
  showSong,
  /** Moves the hero and builds the land around him at once (tests, screenshots). */
  teleport(x: number, z: number) {
    player.root.position.set(x, terrain.heightAt(x, z), z);
    streamer.preload(player.root.position);
    camera.position.set(x, 39, z + 43);
  },
};
