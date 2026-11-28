import * as THREE from 'three';
import type { Colliders } from './world';

/**
 * Pushes a circle of radius R at p (ground plane) out of every collider:
 * circle-vs-circle, and circle-vs-oriented-box in the box's own frame.
 */
export function pushOut(p: THREE.Vector3, R: number, colliders: Colliders) {
  for (const c of colliders.circles) {
    const dx = p.x - c.x;
    const dz = p.z - c.z;
    const min = c.r + R;
    const d2 = dx * dx + dz * dz;
    if (d2 >= min * min) continue;
    const d = Math.sqrt(d2) || 1e-4;
    p.x = c.x + (dx / d) * min;
    p.z = c.z + (dz / d) * min;
  }
  for (const b of colliders.boxes) {
    // Into the box's frame (inverse of rotation.y = rot).
    const cos = Math.cos(b.rot);
    const sin = Math.sin(b.rot);
    const dx = p.x - b.x;
    const dz = p.z - b.z;
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    const ox = lx - THREE.MathUtils.clamp(lx, -b.halfW, b.halfW);
    const oz = lz - THREE.MathUtils.clamp(lz, -b.halfD, b.halfD);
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
    // Back to world space.
    p.x += nx * cos + nz * sin;
    p.z += -nx * sin + nz * cos;
  }
}

/** Separates two circles equally (or only b when aFixed). */
export function separate(a: THREE.Vector3, ra: number, b: THREE.Vector3, rb: number, aFixed = false) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const min = ra + rb;
  const d2 = dx * dx + dz * dz;
  if (d2 >= min * min) return;
  const d = Math.sqrt(d2) || 1e-4;
  const push = min - d;
  const nx = dx / d;
  const nz = dz / d;
  const kb = aFixed ? 1 : 0.5;
  b.x += nx * push * kb;
  b.z += nz * push * kb;
  if (!aFixed) {
    a.x -= nx * push * 0.5;
    a.z -= nz * push * 0.5;
  }
}

/** True when target lies within range and inside the arc centred on facing (rotation.y). */
export function inArc(origin: THREE.Vector3, facing: number, arc: number, range: number, target: THREE.Vector3, targetR = 0) {
  const dx = target.x - origin.x;
  const dz = target.z - origin.z;
  const d = Math.hypot(dx, dz);
  if (d > range + targetR) return false;
  if (d < 0.8) return true;
  let a = Math.atan2(dx, dz) - facing;
  a = Math.atan2(Math.sin(a), Math.cos(a));
  // Widen the arc by the target's angular size.
  return Math.abs(a) <= arc / 2 + Math.asin(Math.min(1, targetR / d));
}
