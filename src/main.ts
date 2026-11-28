import * as THREE from 'three';
import './style.css';
import { AsciiRenderer } from './asciiPass';
import { buildWorld } from './world';
import { Player } from './player';
import { shared, MoonShadow } from './sceneMaterial';
import { ResonanceRing, BrazierSparks, BladeTrail } from './vfx';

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

// Camera orbit around the hero: Q/E turn, mouse wheel zooms.
let yaw = 0;
let distance = 58;
const keys = new Set<string>();
addEventListener('keydown', (e) => {
  keys.add(e.key.toLowerCase());
  if (e.code === 'Space' && !e.repeat) {
    e.preventDefault();
    ring.trigger(player.root.position);
  }
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());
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
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  shared.uTime.value = t;
  updateLights(t);
  ring.update(dt);

  const fwd = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
  const side = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
  if (keys.has('q')) yaw += dt * 1.8;
  if (keys.has('e')) yaw -= dt * 1.8;

  // Camera-relative movement: forward is away from the camera.
  move.set(side, -fwd);
  if (move.lengthSq() > 1) move.normalize();
  move.rotateAround(new THREE.Vector2(), -yaw);
  player.update(dt, move, keys.has('shift'));
  shared.uPlayer.value.copy(player.root.position);

  const p = player.root.position;
  const flat = Math.cos(PITCH) * distance;
  const desired = new THREE.Vector3(
    p.x + Math.sin(yaw) * flat,
    p.y + Math.sin(PITCH) * distance,
    p.z + Math.cos(yaw) * flat,
  );
  camera.position.lerp(desired, 1 - Math.exp(-dt * 6));
  camera.lookAt(p.x, p.y + 1.2, p.z);

  // The trail brightens with speed (sprinting pushes it near full glow).
  player.root.updateMatrixWorld(true);
  player.bladeTip.getWorldPosition(tip);
  const speed = Math.hypot(player.velocity.x, player.velocity.z);
  trail.update(tip, THREE.MathUtils.clamp(0.35 + speed / 14, 0.35, 0.95));

  ascii.edgeFar = 95 + (distance - 58);
  moon.render(renderer, scene, p, [dust, sparks.points, trail.line]);
  ascii.render(scene, camera, t, noReflect);
  requestAnimationFrame(frame);
}

camera.position.set(4, 39, 49);
requestAnimationFrame(frame);

// Small hook for automated screenshots and debugging.
(window as unknown as { game: unknown }).game = { player, camera, keys, ring, colliders, trail, sparks };
