import * as THREE from 'three';
import './style.css';
import { AsciiRenderer } from './asciiPass';
import { buildWorld } from './world';
import { Player } from './player';
import { shared } from './sceneMaterial';

// Colours are authored as plain hex values and written straight to screen.
THREE.ColorManagement.enabled = false;

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

const ascii = new AsciiRenderer(renderer);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);

buildWorld(scene);
const player = new Player();
scene.add(player.root);

// Camera orbit around the hero: Q/E turn, mouse wheel zooms.
let yaw = 0;
let distance = 12;
const keys = new Set<string>();
addEventListener('keydown', (e) => keys.add(e.key.toLowerCase()));
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());
addEventListener(
  'wheel',
  (e) => {
    distance = THREE.MathUtils.clamp(distance + e.deltaY * 0.02, 7, 45);
  },
  { passive: true },
);

function resize() {
  const w = innerWidth;
  const h = innerHeight;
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
  const height = distance * 0.5;
  const desired = new THREE.Vector3(p.x + Math.sin(yaw) * distance, p.y + height, p.z + Math.cos(yaw) * distance);
  camera.position.lerp(desired, 1 - Math.exp(-dt * 6));
  camera.lookAt(p.x, p.y + 2.2, p.z);

  ascii.render(scene, camera, t);
  requestAnimationFrame(frame);
}

camera.position.set(0, 13, 31);
requestAnimationFrame(frame);

// Small hook for automated screenshots and debugging.
(window as unknown as { game: unknown }).game = { player, camera, keys };
