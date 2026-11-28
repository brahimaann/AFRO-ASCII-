import * as THREE from 'three';
import { MAT } from './glyphs';
import { glyphMaterial } from './sceneMaterial';

/**
 * A resonance ring: an expanding dashed circle laid on the ground, used to
 * test how combat telegraphs and area effects read in ASCII.
 */
export class ResonanceRing {
  private readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private age = Infinity;
  private static readonly LIFE = 0.9;

  constructor(scene: THREE.Scene) {
    // 28 short arcs with gaps between them make the dashes.
    const arcs: THREE.BufferGeometry[] = [];
    const n = 28;
    for (let i = 0; i < n; i++) {
      const start = (i / n) * Math.PI * 2;
      arcs.push(new THREE.RingGeometry(0.93, 1, 3, 1, start, (Math.PI * 2) / n / 2));
    }
    const geo = mergeGeometries(arcs);
    this.material = glyphMaterial(MAT.vfx, { emissive: 1, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  trigger(at: THREE.Vector3) {
    this.age = 0;
    this.mesh.position.set(at.x, 1.0, at.z);
    this.mesh.visible = true;
  }

  update(dt: number) {
    if (this.age > ResonanceRing.LIFE) return;
    this.age += dt;
    const k = Math.min(this.age / ResonanceRing.LIFE, 1);
    const ease = 1 - (1 - k) * (1 - k);
    this.mesh.scale.setScalar(0.8 + ease * 9);
    this.material.uniforms.uEmissive.value = 1 - k * 0.85;
    if (k >= 1) this.mesh.visible = false;
  }
}

function mergeGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  for (const g of parts) {
    const ng = g.index ? g.toNonIndexed() : g;
    pos.push(...(ng.getAttribute('position').array as Float32Array));
    nrm.push(...(ng.getAttribute('normal').array as Float32Array));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return out;
}
