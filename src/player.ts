import * as THREE from 'three';
import { MAT } from './glyphs';
import { glyphMaterial } from './sceneMaterial';
import type { Colliders } from './world';

/**
 * The hero: a griot-sentinel whose name was taken from him (the player names
 * him). Built from simple shapes for now, scaled up so the silhouette reads:
 * a wide conical Fulani hat, a flowing boubou with a swaying hem, and the
 * glowing Ngoni-Blade held out on a diagonal, away from the body.
 */
export class Player {
  readonly root = new THREE.Group();
  readonly velocity = new THREE.Vector3();
  /** Marker at the end of the Ngoni-Blade, for the light trail. */
  readonly bladeTip = new THREE.Object3D();
  static readonly RADIUS = 0.65;
  private colliders: Colliders = { circles: [], boxes: [] };
  private readonly body = new THREE.Group();
  private readonly armL: THREE.Mesh;
  private readonly armR: THREE.Group;
  private readonly robe: THREE.Mesh;
  private stride = 0;

  constructor() {
    // Every part carries a Fresnel rim so the silhouette reads against dark ground.
    const cloth = glyphMaterial(MAT.cloth, { rim: 0.6, side: THREE.DoubleSide, sway: 1 });
    const sleeve = glyphMaterial(MAT.cloth, { rim: 0.6 });
    const skin = glyphMaterial(MAT.skin, { rim: 0.5 });
    const straw = glyphMaterial(MAT.straw, { rim: 0.5, side: THREE.DoubleSide });
    const leather = glyphMaterial(MAT.wood, { rim: 0.5 });
    const blade = glyphMaterial(MAT.glow, { emissive: 0.85 });

    // Boubou: a wide flared robe whose hem sways in the vertex shader.
    this.robe = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.95, 1.8, 14, 4, true), cloth);
    this.robe.position.y = 0.95;
    this.body.add(this.robe);

    const chest = new THREE.Mesh(new THREE.SphereGeometry(0.4, 10, 8), sleeve);
    chest.position.y = 1.8;
    chest.scale.set(1.1, 0.9, 0.8);
    this.body.add(chest);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 10), skin);
    head.position.y = 2.28;
    this.body.add(head);

    // Fulani hat (tengaade): a wide, shallow straw cone with a leather crown.
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.95, 0.55, 20, 1, true), straw);
    hat.position.y = 2.6;
    this.body.add(hat);
    const crown = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.35, 8), leather);
    crown.position.y = 2.95;
    this.body.add(crown);

    const armGeo = new THREE.CylinderGeometry(0.1, 0.16, 0.85, 6);
    armGeo.translate(0, -0.42, 0);
    this.armL = new THREE.Mesh(armGeo, sleeve);
    this.armL.position.set(-0.5, 1.95, 0);
    this.body.add(this.armL);

    // Right arm holds the Ngoni-Blade out on a diagonal.
    this.armR = new THREE.Group();
    this.armR.position.set(0.5, 1.95, 0);
    this.armR.add(new THREE.Mesh(armGeo, sleeve));
    const ngoni = new THREE.Group();
    const gourd = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), leather);
    gourd.scale.set(1, 1, 0.6);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.1, 0.18), blade);
    edge.position.y = 1.15;
    this.bladeTip.position.y = 1.05;
    edge.add(this.bladeTip);
    ngoni.add(gourd, edge);
    ngoni.position.y = -0.85;
    ngoni.rotation.set(0.5, 0, -2.1);
    this.armR.add(ngoni);
    this.armR.rotation.z = 0.35;
    this.body.add(this.armR);

    this.body.scale.setScalar(1.3);
    this.root.add(this.body);
    this.root.position.set(4, 0, 6);
  }

  setColliders(c: Colliders) {
    this.colliders = c;
  }

  /** Pushes the player's circle out of every world collider. */
  private resolveCollisions() {
    const p = this.root.position;
    const R = Player.RADIUS;
    for (const c of this.colliders.circles) {
      const dx = p.x - c.x;
      const dz = p.z - c.z;
      const min = c.r + R;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2) || 1e-4;
      p.x = c.x + (dx / d) * min;
      p.z = c.z + (dz / d) * min;
    }
    for (const b of this.colliders.boxes) {
      // Into the box's frame (inverse of rotation.y = rot).
      const cos = Math.cos(b.rot);
      const sin = Math.sin(b.rot);
      const dx = p.x - b.x;
      const dz = p.z - b.z;
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;
      const cx = THREE.MathUtils.clamp(lx, -b.halfW, b.halfW);
      const cz = THREE.MathUtils.clamp(lz, -b.halfD, b.halfD);
      let ox = lx - cx;
      let oz = lz - cz;
      const d2 = ox * ox + oz * oz;
      if (d2 >= R * R) continue;
      let nx: number;
      let nz: number;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        nx = (ox / d) * (R - d);
        nz = (oz / d) * (R - d);
      } else {
        // Centre inside the box: leave by the nearest face.
        const px = b.halfW - Math.abs(lx);
        const pz = b.halfD - Math.abs(lz);
        if (px < pz) {
          nx = Math.sign(lx || 1) * (px + R);
          nz = 0;
        } else {
          nx = 0;
          nz = Math.sign(lz || 1) * (pz + R);
        }
      }
      ox = nx;
      oz = nz;
      // Back to world space.
      p.x += ox * cos + oz * sin;
      p.z += -ox * sin + oz * cos;
    }
  }

  /** move: desired direction on the ground plane, length 0..1. */
  update(dt: number, move: THREE.Vector2, sprint: boolean) {
    const speed = sprint ? 11 : 6;
    const target = new THREE.Vector3(move.x * speed, 0, move.y * speed);
    this.velocity.lerp(target, 1 - Math.exp(-dt * 10));
    this.root.position.addScaledVector(this.velocity, dt);
    this.resolveCollisions();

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
    this.armR.rotation.x = -Math.sin(this.stride) * 0.4 * amt;
    this.robe.rotation.z = Math.sin(this.stride) * 0.06 * amt;
    this.body.rotation.x = 0.15 * amt;
  }
}
