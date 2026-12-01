import * as THREE from 'three';
import { MAT } from './glyphs';
import { glyphMaterial } from './sceneMaterial';
import { inArc } from './collision';
import type { Swing } from './player';
import type { Colliders } from './world';
import type { LightDef, LightManager } from './lights';

/**
 * The Collaborator extraction pylon: an Outsider dampener that drains the
 * courtyard's colour. Break its dampener plates with the Ngoni-Blade and it
 * rings true again, a Kora node, sending the restoration wave outward.
 */
export class ExtractionPylon {
  static readonly MAX_HP = 60;
  static readonly RADIUS = 0.9;
  readonly root = new THREE.Group();
  hp = ExtractionPylon.MAX_HP;
  private readonly core: THREE.Mesh;
  private readonly coreDrained = glyphMaterial(MAT.iron, { emissive: 0.6 });
  private readonly coreTuned = glyphMaterial(MAT.vfx, { emissive: 0.9 });
  private readonly plates: THREE.Mesh[] = [];
  private readonly light: LightDef;
  private flash = 0;
  private readonly circle: { x: number; z: number; r: number };

  constructor(scene: THREE.Scene, at: THREE.Vector3, colliders: Colliders, lights: LightManager) {
    const iron = glyphMaterial(MAT.iron, { rim: 0.15 });
    // A tall riveted spike on a squat base.
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.2, 0.8, 6), iron);
    base.position.y = 0.4;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.45, 7.5, 6), iron);
    spike.position.y = 4.4;
    this.core = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), this.coreDrained);
    this.core.position.y = 5.2;
    this.root.add(base, spike, this.core);
    // Dampener plates: three angled slabs ringing the spike.
    for (let i = 0; i < 3; i++) {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.16, 0.5), iron);
      const a = (i / 3) * Math.PI * 2;
      plate.position.set(Math.sin(a) * 0.95, 3 + i * 1.1, Math.cos(a) * 0.95);
      plate.rotation.set(0.3, a, 0.4);
      this.plates.push(plate);
      this.root.add(plate);
    }
    this.root.position.copy(at);
    scene.add(this.root);
    this.circle = { x: at.x, z: at.z, r: ExtractionPylon.RADIUS };
    colliders.circles.push(this.circle);
    // A cold, pulsing slate glare while it drains.
    this.light = lights.add({ pos: at.clone().setY(5.2), color: '#8E9AB5', power: 0.55, flicker: 0, radius: 10 });
  }

  get position() {
    return this.root.position;
  }

  get broken() {
    return this.hp <= 0;
  }

  /** The player's swing; returns true on the hit that breaks it. */
  applySwing(sw: Swing) {
    if (this.broken) return false;
    if (!inArc(sw.origin, sw.facing, sw.arc, sw.range, this.position, ExtractionPylon.RADIUS)) return false;
    this.hp = Math.max(0, this.hp - sw.damage);
    this.flash = 0.15;
    // Plates shear off as it weakens.
    const left = Math.ceil((this.hp / ExtractionPylon.MAX_HP) * this.plates.length);
    this.plates.forEach((p, i) => (p.visible = i < left));
    if (this.hp > 0) return false;
    this.shatter();
    return true;
  }

  /** Breaks the dampener at once (a swing's last blow, or a loaded save). */
  shatter() {
    this.hp = 0;
    this.plates.forEach((p) => (p.visible = false));
    this.core.material = this.coreTuned;
    this.light.color.set('#4B9560'); // signal green: a Kora node again
    this.light.power = 0.9;
    this.light.radius = 14;
  }

  update(dt: number, t: number) {
    this.flash = Math.max(0, this.flash - dt);
    this.core.rotation.y += dt * (this.broken ? 2.5 : 0.6);
    if (!this.broken) {
      // Slow, heavy pulse; a hit makes it stutter bright.
      const pulse = 0.5 + 0.5 * Math.sin(t * 1.7);
      this.coreDrained.uniforms.uEmissive.value = 0.35 + 0.3 * pulse + (this.flash > 0 ? 0.35 : 0);
      this.light.power = 0.35 + 0.25 * pulse;
    }
  }

  /** Takes it out of the world (its land was unloaded). */
  dispose(scene: THREE.Scene, colliders: Colliders, lights: LightManager) {
    scene.remove(this.root);
    const i = colliders.circles.indexOf(this.circle);
    if (i >= 0) colliders.circles.splice(i, 1);
    lights.remove([this.light]);
  }

  reset() {
    this.hp = ExtractionPylon.MAX_HP;
    this.plates.forEach((p) => (p.visible = true));
    this.core.material = this.coreDrained;
    this.light.color.set('#8E9AB5');
    this.light.radius = 10;
  }
}
