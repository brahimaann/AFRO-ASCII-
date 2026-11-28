import * as THREE from 'three';
import './style.css';
import { AsciiRenderer } from './asciiPass';
import { buildWorld } from './world';
import { Player, STANCES, type Stance } from './player';
import { shared, MoonShadow } from './sceneMaterial';
import { ResonanceRing, BrazierSparks, BladeTrail, SlashArcs, EmberBurst } from './vfx';

// Colours are authored as plain hex values and written straight to screen.
THREE.ColorManagement.enabled = false;

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
// The ASCII pass already outputs final display colours.
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;

const ascii = new AsciiRenderer(renderer);
const scene = new THREE.Scene();
// High 3/4 view with a narrow lens. 42 degrees shows the towers' side faces;
// with a 25 degree lens a steeper pitch flattens them.
const PITCH = THREE.MathUtils.degToRad(42);
const camera = new THREE.PerspectiveCamera(25, 1, 1, 400);

const { dust, updateLights, noReflect, colliders, braziers } = buildWorld(scene);
const ring = new ResonanceRing(scene);
const moon = new MoonShadow();
const player = new Player();
player.setColliders(colliders);
scene.add(player.root);
const sparks = new BrazierSparks(scene, braziers);
const trail = new BladeTrail(scene);
const tip = new THREE.Vector3();

const slashes = new SlashArcs(scene);
const embers = new EmberBurst(scene);
const SPAWN = new THREE.Vector3(4, 0, 6);

// Camera orbit around the hero: Q/E turn, mouse wheel zooms.
let yaw = 0;
let distance = 58;
const keys = new Set<string>();

/** Combat feedback shared with the enemy code. */
const combat = {
  /** Seconds of hit-stop left: the simulation freezes, rendering continues. */
  hitStop: 0,
  /** True for the frame the Silencing Chord goes off. */
  chordFired: false,
  /** Nyama the Silencing Chord costs. */
  CHORD_COST: 30,
  /** A successful parry: freeze, glitch, embers. Nyama is granted by the player. */
  onParry(at: THREE.Vector3) {
    combat.hitStop = 0.08;
    ascii.glitchFrames = 2;
    embers.trigger(at);
  },
};

const STANCE_KEYS: Record<string, Stance> = { Digit1: 'djembe', Digit2: 'talking_drum', Digit3: 'kora' };
const SHIFT_TAP = 0.18;
let shiftDownAt = -1;
let chordQueued = false;
const moveDir = new THREE.Vector2();

addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  keys.add(k);
  if (e.repeat) return;
  if (e.code === 'Space') {
    e.preventDefault();
    chordQueued = true;
  }
  if (k === 'j') player.attack();
  if (k === 'k') player.parry();
  if (k === 'l') player.dash(moveDir);
  if (k === 'shift') shiftDownAt = clock.elapsedTime;
  if (k === 'r' && player.state === 'dead') player.respawn(SPAWN);
  if (STANCE_KEYS[e.code]) player.setStance(STANCE_KEYS[e.code]);
});
addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  keys.delete(k);
  // A quick Shift tap while moving dashes; holding Shift sprints.
  if (k === 'shift' && shiftDownAt >= 0 && clock.elapsedTime - shiftDownAt < SHIFT_TAP && moveDir.lengthSq() > 0.01) {
    player.dash(moveDir);
  }
  if (k === 'shift') shiftDownAt = -1;
});
addEventListener('blur', () => keys.clear());
canvas.addEventListener('mousedown', (e) => {
  if (e.button === 0) player.attack();
  if (e.button === 2) player.parry();
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener(
  'wheel',
  (e) => {
    distance = THREE.MathUtils.clamp(distance + e.deltaY * 0.05, 25, 110);
  },
  { passive: true },
);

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

const move = new THREE.Vector2();
const clock = new THREE.Clock();

function frame() {
  const rawDt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  // Hit-stop freezes the simulation; the camera and rendering keep going.
  const dt = combat.hitStop > 0 ? 0 : rawDt;
  combat.hitStop = Math.max(0, combat.hitStop - rawDt);
  shared.uTime.value = t;
  updateLights(t);
  ring.update(dt);
  slashes.update(dt);
  embers.update(dt);

  // Silencing Chord: an area stun that costs nyama.
  combat.chordFired = false;
  if (chordQueued) {
    chordQueued = false;
    if (player.state !== 'dead' && player.nyama >= combat.CHORD_COST) {
      player.nyama -= combat.CHORD_COST;
      ring.trigger(player.root.position);
      combat.chordFired = true;
    }
  }

  const fwd = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
  const side = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
  if (keys.has('q')) yaw += rawDt * 1.8;
  if (keys.has('e')) yaw -= rawDt * 1.8;

  // Camera-relative movement: forward is away from the camera.
  move.set(side, -fwd);
  if (move.lengthSq() > 1) move.normalize();
  move.rotateAround(new THREE.Vector2(), -yaw);
  moveDir.copy(move);
  const sprinting = keys.has('shift') && shiftDownAt >= 0 && t - shiftDownAt >= SHIFT_TAP;
  player.update(dt, move, sprinting);
  if (player.swing) {
    const sw = player.swing;
    slashes.spawn(sw.origin, sw.facing, sw.arc, sw.range, sw.tilt, sw.counter ? 0.85 : 0.55);
  }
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

  // The trail brightens with speed (sprinting pushes it near full glow).
  player.root.updateMatrixWorld(true);
  player.bladeTip.getWorldPosition(tip);
  const speed = Math.hypot(player.velocity.x, player.velocity.z);
  const attacking = player.state === 'attack' || player.state === 'dash';
  trail.update(tip, attacking ? 1 : THREE.MathUtils.clamp(0.35 + speed / 14, 0.35, 0.95));

  ascii.edgeFar = 95 + (distance - 58);
  moon.render(renderer, scene, p, [dust, sparks.points, trail.line, embers.points, ...slashes.objects]);
  ascii.render(scene, camera, t, noReflect);
  requestAnimationFrame(frame);
}

camera.position.set(4, 39, 49);
requestAnimationFrame(frame);

// Small hook for automated screenshots and debugging.
(window as unknown as { game: unknown }).game = { player, camera, keys, ring, colliders, trail, sparks, combat, slashes, embers, STANCES };
