// Clip preview: plain shaded render of the hero rig (no ASCII pass), for
// checking a converted take before it goes in the game.
//   npx vite --open /tools/preview/
// Query: ?clip=kora_1&t=0.5 (t as a fraction of the clip) &grid=1 (sheet of key frames).
import * as THREE from 'three';
import { CLIPS } from '../../src/anim/animator';
import { buildHeroRig } from '../../src/anim/heroRig';
import { clipDuration, toAnimationClip } from '../../src/anim/clip';

const q = new URLSearchParams(location.search);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(devicePixelRatio);
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#08080a');
const camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.1, 200);
scene.add(new THREE.HemisphereLight('#e6dfd3', '#1c2951', 2.2));
const sun = new THREE.DirectionalLight('#ffffff', 2);
sun.position.set(3, 6, 5);
scene.add(sun);
scene.add(new THREE.GridHelper(40, 40, '#3a4f7a', '#1c2951'));

// The game's glyph materials need the ASCII pass; here every mesh gets a plain shaded material.
const plain = (o: THREE.Object3D) =>
  o.traverse((m) => {
    if ((m as THREE.Mesh).isMesh) {
      const mesh = m as THREE.Mesh;
      const old = mesh.material as THREE.ShaderMaterial;
      const id = old.uniforms?.uMat?.value ?? 0;
      const col = ['#888', '#888', '#4b9560', '#e6dfd3', '#c88a3b', '#c88a3b', '#a64b2a', '#f2c94c', '#888', '#888', '#888', '#f2c94c'][id] ?? '#aaa';
      mesh.material = new THREE.MeshStandardMaterial({ color: col, side: THREE.DoubleSide, flatShading: true });
    }
  });

const select = document.getElementById('clip') as HTMLSelectElement;
const slider = document.getElementById('t') as HTMLInputElement;
const play = document.getElementById('play') as HTMLInputElement;
const info = document.getElementById('info')!;
Object.keys(CLIPS).sort().forEach((n) => select.add(new Option(n, n)));
select.value = q.get('clip') ?? 'kora_1';

const grid = q.get('grid') === '1';
const count = grid ? 6 : 1;
const heroes = Array.from({ length: count }, (_, i) => {
  const r = buildHeroRig();
  plain(r.root);
  scene.add(r.root);
  return { r, mixer: new THREE.AnimationMixer(r.root) };
});
const view = q.get('view') ?? 'front';
const dist = grid ? 16 : 8;
const dirs: Record<string, [number, number, number]> = { front: [0.35, 0.35, 1], side: [1, 0.3, 0.15], top: [0.2, 1, 0.6] };
camera.position.set(...(dirs[view].map((v) => v * dist) as [number, number, number])).add(new THREE.Vector3(0, 1.6, 0));
camera.lookAt(0, 1.6, 0);
// Lay the key-frame sheet out across the screen, whatever the view.
const across = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
camera.updateMatrixWorld();
across.setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
heroes.forEach((h, i) => h.r.root.position.copy(across).multiplyScalar((i - (count - 1) / 2) * 3.2));

let actions: THREE.AnimationAction[] = [];
function load() {
  const c = CLIPS[select.value];
  actions = heroes.map((h) => {
    h.mixer.stopAllAction();
    const a = h.mixer.clipAction(toAnimationClip(c));
    a.play();
    a.paused = true;
    return a;
  });
  info.textContent = `${c.frames} frames @${c.fps}  ${clipDuration(c).toFixed(2)}s  markers ${JSON.stringify(c.markers ?? {})}  ${c.source ?? ''}`;
}
select.onchange = load;
load();
if (q.has('t')) {
  slider.value = q.get('t')!;
  play.checked = false;
}
let last = performance.now();
renderer.setAnimationLoop((now) => {
  const c = CLIPS[select.value];
  const dur = clipDuration(c);
  if (play.checked) slider.value = String(((+slider.value * dur + (now - last) / 1000) % dur) / dur);
  last = now;
  heroes.forEach((h, i) => {
    actions[i].time = grid ? (i / (count - 1)) * dur : +slider.value * dur;
    h.mixer.update(0);
  });
  renderer.render(scene, camera);
});
(window as any).ready = true;
