import * as THREE from 'three';
import { MAT } from './glyphs';
import { glyphMaterial } from './sceneMaterial';

/**
 * The hero, a griot-sentinel (final character still to be chosen). Built from
 * simple shapes for now: a robe, a gold-banded headwrap, and the Ngoni-Blade
 * slung across the back.
 */
export class Player {
  readonly root = new THREE.Group();
  readonly velocity = new THREE.Vector3();
  private readonly body = new THREE.Group();
  private readonly armL: THREE.Mesh;
  private readonly armR: THREE.Mesh;
  private readonly robe: THREE.Mesh;
  private stride = 0;

  constructor() {
    // Every part carries a Fresnel rim so the silhouette reads against dark ground.
    const cloth = glyphMaterial(MAT.cloth, { rim: 0.6, side: THREE.DoubleSide });
    const skin = glyphMaterial(MAT.skin, { rim: 0.5 });
    const accent = glyphMaterial(MAT.accent, { rim: 0.6 });
    const wood = glyphMaterial(MAT.wood, { rim: 0.5 });
    const copper = glyphMaterial(MAT.glow, { emissive: 0.6 });

    this.robe = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.75, 1.7, 10, 1, true), cloth);
    this.robe.position.y = 0.95;
    this.body.add(this.robe);

    const chest = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), cloth);
    chest.position.y = 1.75;
    chest.scale.set(1, 0.9, 0.8);
    this.body.add(chest);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 12, 10), skin);
    head.position.y = 2.25;
    this.body.add(head);

    const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.27, 0.32, 12), accent);
    wrap.position.y = 2.42;
    this.body.add(wrap);

    const armGeo = new THREE.CylinderGeometry(0.09, 0.12, 0.8, 6);
    armGeo.translate(0, -0.4, 0);
    this.armL = new THREE.Mesh(armGeo, cloth);
    this.armL.position.set(-0.42, 1.9, 0);
    this.armR = new THREE.Mesh(armGeo, cloth);
    this.armR.position.set(0.42, 1.9, 0);
    this.body.add(this.armL, this.armR);

    // Ngoni-Blade: gourd body, long neck with a resonant copper edge.
    const kora = new THREE.Group();
    const gourd = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), wood);
    gourd.scale.set(1, 1, 0.6);
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.8, 0.06), wood);
    neck.position.y = 1.0;
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.5, 0.08), copper);
    edge.position.set(0.07, 1.1, 0);
    kora.add(gourd, neck, edge);
    kora.position.set(0, 1.2, -0.38);
    kora.rotation.z = 0.6;
    this.body.add(kora);

    this.root.add(this.body);
    this.root.position.set(0, 0, 4);
  }

  /** move: desired direction on the ground plane, length 0..1. */
  update(dt: number, move: THREE.Vector2, sprint: boolean) {
    const speed = sprint ? 11 : 6;
    const target = new THREE.Vector3(move.x * speed, 0, move.y * speed);
    this.velocity.lerp(target, 1 - Math.exp(-dt * 10));
    this.root.position.addScaledVector(this.velocity, dt);

    const flat = Math.hypot(this.velocity.x, this.velocity.z);
    if (flat > 0.3) {
      const want = Math.atan2(this.velocity.x, this.velocity.z);
      let d = want - this.root.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.root.rotation.y += d * (1 - Math.exp(-dt * 12));
    }

    // Running cycle: bob, arm swing, robe sway, lean into the run.
    this.stride += dt * flat * 1.6;
    const amt = Math.min(flat / 6, 1.4);
    this.body.position.y = Math.abs(Math.sin(this.stride)) * 0.12 * amt;
    this.armL.rotation.x = Math.sin(this.stride) * 0.9 * amt;
    this.armR.rotation.x = -Math.sin(this.stride) * 0.9 * amt;
    this.robe.rotation.z = Math.sin(this.stride) * 0.06 * amt;
    this.body.rotation.x = 0.15 * amt;
  }
}
