import * as THREE from 'three';
import { MAT } from '../glyphs';
import { glyphMaterial } from '../sceneMaterial';
import { JOINTS } from './clip';

export interface HeroRig {
  /** Holds the Hips joint; the AnimationMixer runs on this. */
  root: THREE.Group;
  joints: Record<string, THREE.Object3D>;
  bladeTip: THREE.Object3D;
}

/**
 * The hero built on the shared skeleton: each body part is a simple shape
 * parented to a named joint, so any clip retargeted to the rig drives him.
 * There is no skinning: the shapes are rigid, which reads cleanly once it is
 * reduced to glyph cells.
 */
export function buildHeroRig(): HeroRig {
  // Every part carries a Fresnel rim so the silhouette reads against dark ground.
  const cloth = glyphMaterial(MAT.cloth, { rim: 0.6, side: THREE.DoubleSide, sway: 1 });
  const sleeve = glyphMaterial(MAT.cloth, { rim: 0.6 });
  const skin = glyphMaterial(MAT.skin, { rim: 0.5 });
  const straw = glyphMaterial(MAT.straw, { rim: 0.5, side: THREE.DoubleSide });
  const leather = glyphMaterial(MAT.wood, { rim: 0.5 });
  const blade = glyphMaterial(MAT.glow, { emissive: 0.85 });

  const root = new THREE.Group();
  const joints: Record<string, THREE.Object3D> = {};
  for (const j of JOINTS) {
    const o = new THREE.Object3D();
    o.name = j.name;
    o.position.fromArray(j.offset);
    (j.parent ? joints[j.parent] : root).add(o);
    joints[j.name] = o;
  }

  // A limb segment from a joint along `dir` (unit, in the joint's rest frame).
  const limb = (joint: string, len: number, r0: number, r1: number, mat: THREE.Material, dir: THREE.Vector3) => {
    const g = new THREE.CylinderGeometry(r1, r0, len, 6);
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
    const m = new THREE.Mesh(g, mat);
    joints[joint].add(m);
    return m;
  };

  // Boubou: a wide flared robe hanging from the hips, hem just above the
  // ankles so the stride shows. The hem sways in the vertex shader.
  const robe = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.9, 1.5, 14, 4, true), cloth);
  robe.position.y = 0.05;
  joints.Hips.add(robe);

  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.4, 10, 8), sleeve);
  chest.position.y = 0.12;
  chest.scale.set(1.1, 0.9, 0.8);
  joints.Chest.add(chest);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 10), skin);
  head.position.y = 0.18;
  joints.Head.add(head);
  // Fulani hat (tengaade): a wide, shallow straw cone with a leather crown.
  const hat = new THREE.Mesh(new THREE.ConeGeometry(0.95, 0.55, 20, 1, true), straw);
  hat.position.y = 0.5;
  joints.Head.add(hat);
  const crown = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.35, 8), leather);
  crown.position.y = 0.85;
  joints.Head.add(crown);

  const X = new THREE.Vector3(1, 0, 0);
  const NX = new THREE.Vector3(-1, 0, 0);
  const DOWN = new THREE.Vector3(0, -1, 0);
  limb('LeftArm', 0.42, 0.15, 0.12, sleeve, X);
  limb('LeftForeArm', 0.38, 0.12, 0.09, sleeve, X);
  limb('RightArm', 0.42, 0.15, 0.12, sleeve, NX);
  limb('RightForeArm', 0.38, 0.12, 0.09, sleeve, NX);
  for (const side of ['Left', 'Right']) {
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 5), skin);
    joints[`${side}Hand`].add(hand);
    // Legs mostly hide under the boubou; shins and sandals show below the hem.
    limb(`${side}UpLeg`, 0.45, 0.13, 0.11, sleeve, DOWN);
    limb(`${side}Leg`, 0.43, 0.1, 0.08, skin, DOWN);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.32), leather);
    foot.position.set(0, -0.02, 0.08);
    joints[`${side}Foot`].add(foot);
  }

  // The Ngoni-Blade, gripped in the right hand: in the T-pose the fist points
  // out to the side and the blade points forward and a little outward, so it
  // extends the arm's reach in a slash and hangs forward-down at rest.
  const ngoni = new THREE.Group();
  ngoni.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(-0.6, 0, 0.8));
  const gourd = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), leather);
  gourd.scale.set(1, 0.6, 1);
  gourd.position.z = -0.12;
  const edge = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 2.1), blade);
  edge.position.z = 1.1;
  const bladeTip = new THREE.Object3D();
  bladeTip.position.z = 1.05;
  edge.add(bladeTip);
  ngoni.add(gourd, edge);
  joints.RightHand.add(ngoni);

  root.scale.setScalar(1.3);
  return { root, joints, bladeTip };
}
