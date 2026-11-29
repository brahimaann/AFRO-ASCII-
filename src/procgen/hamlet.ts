import * as THREE from 'three';
import { PartSink, buildCompound, rng } from './buildingGrammar';
import type { Terrain } from './terrain';
import type { Colliders } from '../world';

export interface HamletOptions {
  center: THREE.Vector2;
  radius: number;
  /** Compounds to try to place. */
  count: number;
  seed: number;
  /** True where a lot of radius r at (x, z) would hit something already there. */
  blocked: (x: number, z: number, r: number) => boolean;
}

/**
 * A handful of grammar-built compounds facing a shared yard. Lots are placed
 * by seeded rejection sampling (the full settlement layout comes later):
 * no lot on sand, mud or the river bank, on steep ground, on the road, or
 * overlapping another lot or an existing collider.
 */
export function buildHamlet(scene: THREE.Scene, terrain: Terrain, colliders: Colliders, opts: HamletOptions) {
  const sink = new PartSink();
  const rand = rng(opts.seed);
  const lots: { x: number; z: number; r: number }[] = [];
  const lamps: THREE.Vector3[] = [];
  const LOT_R = 6.5;

  for (let tries = 0; tries < 400 && lots.length < opts.count; tries++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * opts.radius;
    const x = opts.center.x + Math.cos(a) * r;
    const z = opts.center.y + Math.sin(a) * r;
    if (opts.blocked(x, z, LOT_R)) continue;
    if (lots.some((l) => Math.hypot(l.x - x, l.z - z) < l.r + LOT_R)) continue;
    const b = terrain.biomeAt(x, z);
    if (b.sand > 0.3 || b.mud > 0.3 || b.bank > 0.3) continue;
    // Corner heights: skip steep lots, and seat the house at the lowest corner.
    const hs = [-4, 4].flatMap((dx) => [-4, 4].map((dz) => terrain.heightAt(x + dx, z + dz)));
    const lo = Math.min(...hs);
    if (Math.max(...hs) - lo > 1.2) continue;

    // The front door faces the shared yard at the centre.
    const rot = Math.atan2(opts.center.x - x, opts.center.y - z) + (rand() - 0.5) * 0.4;
    const res = buildCompound(sink, { at: new THREE.Vector3(x, lo, z), rot, seed: opts.seed * 131 + lots.length * 17 + 1 });
    lots.push({ x, z, r: Math.max(LOT_R, res.radius) });
    colliders.boxes.push(...res.boxes);
    colliders.circles.push(...res.circles);
    lamps.push(res.lamp);
  }

  const meshes = sink.build(scene);
  return { meshes, lamps, compounds: lots.length, parts: sink.count, drawCalls: meshes.length };
}
