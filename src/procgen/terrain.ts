import * as THREE from 'three';
import FastNoiseLite from 'fastnoise-lite';
import { MAT } from '../glyphs';
import { glyphMaterial } from '../sceneMaterial';
import { waterMaterial } from '../waterMaterial';

/** Water level of every river and basin (the reflection plane). */
export const WATER_Y = 0.06;
/** Half width of the river channel at the waterline. */
const RIVER_HALF = 3.2;
/** The flat bank terrace runs this far past the channel... */
const TERRACE = RIVER_HALF + 1.6;
/** ...then blends back into the land by here. */
const BANK_BLEND = RIVER_HALF + 6;
const TERRACE_Y = 0.22;
/** The terrain covers a square this wide, centred on the origin. */
const SIZE = 200;
/** Chunk edge in world units; one vertex per unit. */
const CHUNK = 40;

export interface Biome {
  /** 0..1 weights; plain laterite ground is whatever is left. */
  sand: number;
  mud: number;
  bank: number;
}

/**
 * The land around the outpost, built on the CPU from FastNoiseLite:
 * - rolling laterite savanna near the outpost (flattened where the outpost
 *   and road need it),
 * - the Harmattan Dune Sea rising to the north and around the edges,
 * - a river meandering down the west side, with its bed clamped under the
 *   waterline and flat bank terraces so the water edge stays readable.
 *
 * heightAt / biomeAt / grassDensity are plain functions of (x, z), so props,
 * grass and characters can sit on the same surface the mesh shows.
 */
export class Terrain {
  private readonly rolling = new FastNoiseLite();
  private readonly dunes = new FastNoiseLite();
  private readonly patches = new FastNoiseLite();
  private readonly mottle = new FastNoiseLite();

  /**
   * flat(x, z): 1 where the ground must stay level (outpost, plaza, road),
   * 0 where the terrain is free.
   */
  constructor(seed: number, private readonly flat: (x: number, z: number) => number) {
    this.rolling.SetSeed(seed);
    this.rolling.SetNoiseType(FastNoiseLite.NoiseType.OpenSimplex2);
    this.rolling.SetFractalType(FastNoiseLite.FractalType.FBm);
    this.rolling.SetFractalOctaves(3);
    this.rolling.SetFrequency(0.025);

    this.dunes.SetSeed(seed + 1);
    this.dunes.SetNoiseType(FastNoiseLite.NoiseType.OpenSimplex2);
    this.dunes.SetFractalType(FastNoiseLite.FractalType.Ridged);
    this.dunes.SetFractalOctaves(3);
    this.dunes.SetFrequency(0.02);

    this.patches.SetSeed(seed + 2);
    this.patches.SetNoiseType(FastNoiseLite.NoiseType.OpenSimplex2);
    this.patches.SetFractalType(FastNoiseLite.FractalType.FBm);
    this.patches.SetFractalOctaves(2);
    this.patches.SetFrequency(0.045);

    this.mottle.SetSeed(seed + 3);
    this.mottle.SetNoiseType(FastNoiseLite.NoiseType.OpenSimplex2);
    this.mottle.SetFrequency(0.08);
  }

  /** x of the river's centre line at depth z. */
  riverX(z: number): number {
    return -36 + 6 * Math.sin(z * 0.04) + 3 * Math.sin(z * 0.11 + 1);
  }

  /** Horizontal distance from the river's centre line. */
  riverDist(x: number, z: number): number {
    return Math.abs(x - this.riverX(z));
  }

  /** 0 in the savanna, 1 deep in the Dune Sea (north and the far edges). */
  private duneMask(x: number, z: number): number {
    // Stretched so the dunes start sooner to the north (-z) than to the south.
    const dz = z + 10;
    const d = Math.hypot(x, dz * (dz < 0 ? 1.6 : 0.7));
    return THREE.MathUtils.smoothstep(d, 44, 72);
  }

  heightAt(x: number, z: number): number {
    const free = 1 - this.flat(x, z);
    const rolling = this.rolling.GetNoise(x, z) * 1.1;
    // Ridged noise, squashed across the wind, gives long sharp-crested dunes.
    const ridge = (this.dunes.GetNoise(x * 0.7, z * 1.3) + 1) * 0.5;
    const dunes = this.duneMask(x, z) * (1.5 + 9 * ridge ** 1.6);
    const land = free * (rolling * (1 - this.duneMask(x, z)) + dunes);

    // River: bed well under the waterline, a flat terrace, then the land.
    const dr = this.riverDist(x, z);
    if (dr >= BANK_BLEND) return land;
    const bed = THREE.MathUtils.lerp(-0.75, TERRACE_Y, THREE.MathUtils.smoothstep(dr, RIVER_HALF * 0.35, TERRACE));
    const h = THREE.MathUtils.lerp(bed, land, THREE.MathUtils.smoothstep(dr, TERRACE, BANK_BLEND));
    // Inside the channel nothing pokes through the water.
    return dr < RIVER_HALF ? Math.min(h, WATER_Y - 0.1) : h;
  }

  biomeAt(x: number, z: number): Biome {
    const dr = this.riverDist(x, z);
    const m = this.mottle.GetNoise(x, z);
    const bank = 1 - THREE.MathUtils.smoothstep(dr, TERRACE, TERRACE + 1.8);
    const wet = (1 - THREE.MathUtils.smoothstep(dr, TERRACE + 1.5, BANK_BLEND + 2 + m * 2)) * (1 - bank);
    // Low hollows in the savanna hold dark mud too.
    const hollow = THREE.MathUtils.smoothstep(-this.rolling.GetNoise(x, z), 0.45, 0.7) * (1 - this.flat(x, z));
    const sand = THREE.MathUtils.smoothstep(this.duneMask(x, z) + m * 0.12, 0.2, 0.45) * (1 - bank);
    return { sand, mud: Math.max(wet, hollow * (1 - sand)), bank };
  }

  /**
   * Grass is one of two things, never in between: a dense stealth patch you
   * can hide in, or sparse decorative tufts. 0 where nothing grows.
   */
  grassDensity(x: number, z: number): number {
    const b = this.biomeAt(x, z);
    const grows = (1 - b.sand) * (1 - b.bank) * (1 - 0.8 * b.mud);
    if (grows < 0.5) return 0;
    return this.isStealthGrass(x, z) ? 1 : 0.05;
  }

  /** True inside a dense stealth patch (for the grass and, later, hiding). */
  isStealthGrass(x: number, z: number): boolean {
    return this.patches.GetNoise(x, z) > 0.18;
  }

  /** Builds the terrain chunks and the river surface into the scene. */
  build(scene: THREE.Scene): { chunks: THREE.Mesh[]; river: THREE.Mesh } {
    const material = glyphMaterial(MAT.ground, { splat: true });
    const chunks: THREE.Mesh[] = [];
    const n = SIZE / CHUNK;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const mesh = new THREE.Mesh(this.chunkGeometry(-SIZE / 2 + i * CHUNK, -SIZE / 2 + j * CHUNK), material);
        scene.add(mesh);
        chunks.push(mesh);
      }
    }
    const river = new THREE.Mesh(this.riverGeometry(), waterMaterial(2.6));
    scene.add(river);
    return { chunks, river };
  }

  /**
   * One chunk: a vertex per world unit. Normals come from the height function
   * itself, so shading is seamless across chunk borders.
   */
  private chunkGeometry(x0: number, z0: number): THREE.BufferGeometry {
    const seg = CHUNK;
    const pos: number[] = [];
    const nrm: number[] = [];
    const splat: number[] = [];
    const idx: number[] = [];
    const e = 0.5;
    for (let j = 0; j <= seg; j++) {
      for (let i = 0; i <= seg; i++) {
        const x = x0 + i;
        const z = z0 + j;
        pos.push(x, this.heightAt(x, z), z);
        const dx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
        const dz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
        const len = Math.hypot(dx, 2 * e, dz);
        nrm.push(-dx / len, (2 * e) / len, -dz / len);
        const b = this.biomeAt(x, z);
        splat.push(b.sand, b.mud, b.bank);
      }
    }
    const row = seg + 1;
    for (let j = 0; j < seg; j++) {
      for (let i = 0; i < seg; i++) {
        const a = j * row + i;
        idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setAttribute('aSplat', new THREE.Float32BufferAttribute(splat, 3));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    return geo;
  }

  /** A ribbon along the river at the waterline; uv = (across, downstream). */
  private riverGeometry(): THREE.BufferGeometry {
    const across = [-1, -0.6, -0.25, 0, 0.25, 0.6, 1].map((k) => k * (TERRACE + 0.3));
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    let along = 0;
    let prevX = this.riverX(-SIZE / 2);
    for (let z = -SIZE / 2, k = 0; z <= SIZE / 2; z++, k++) {
      const cx = this.riverX(z);
      along += Math.hypot(cx - prevX, 1);
      prevX = cx;
      for (const a of across) {
        pos.push(cx + a, WATER_Y, z);
        uv.push(a, along);
      }
      if (k > 0) {
        const w = across.length;
        for (let i = 0; i < w - 1; i++) {
          const p = (k - 1) * w + i;
          idx.push(p, p + w, p + 1, p + 1, p + w, p + w + 1);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    return geo;
  }
}
