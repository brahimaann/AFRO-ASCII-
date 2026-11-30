import * as THREE from 'three';
import FastNoiseLite from 'fastnoise-lite';
import { MAT } from '../glyphs';
import { glyphMaterial } from '../sceneMaterial';
import { waterMaterial } from '../waterMaterial';
import type { Continent } from './continent';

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
export const CHUNK = 40;
/** Chunk grid offset: chunk (i, j) starts at (i * CHUNK - 20, j * CHUNK - 20). */
export const CHUNK_OFFSET = -20;
/**
 * The hand-built land around the outpost gives way to the continent between
 * these distances from the outpost.
 */
const HOME_IN = 88;
const HOME_OUT = 128;

/** A built chunk: its mesh, and fast lookups into the grids it was built from. */
export interface ChunkData {
  geo: THREE.BufferGeometry;
  height(x: number, z: number): number;
  grass(x: number, z: number): number;
}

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
  /** The rest of Alkebulan beyond the home land (set once by the world). */
  continent: Continent | null = null;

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

  /** 0 on the hand-built home land, 1 out on the streamed continent. */
  homeBlend(x: number, z: number): number {
    if (!this.continent) return 0;
    return THREE.MathUtils.smoothstep(Math.hypot(x, z + 10), HOME_IN, HOME_OUT);
  }

  heightAt(x: number, z: number): number {
    const w = this.homeBlend(x, z);
    let land = 0;
    if (w < 1) {
      const free = 1 - this.flat(x, z);
      const rolling = this.rolling.GetNoise(x, z) * 1.1;
      // Ridged noise, squashed across the wind, gives long sharp-crested dunes.
      const ridge = (this.dunes.GetNoise(x * 0.7, z * 1.3) + 1) * 0.5;
      const dunes = this.duneMask(x, z) * (1.5 + 9 * ridge ** 1.6);
      land = free * (rolling * (1 - this.duneMask(x, z)) + dunes);
    }
    if (w > 0) land = THREE.MathUtils.lerp(land, this.continent!.heightAt(x, z), w);

    // River: bed well under the waterline, a flat terrace, then the land.
    const dr = this.riverDist(x, z);
    if (dr >= BANK_BLEND) return land;
    const bed = THREE.MathUtils.lerp(-0.75, TERRACE_Y, THREE.MathUtils.smoothstep(dr, RIVER_HALF * 0.35, TERRACE));
    // Out at sea the river mouth simply opens into the sea floor.
    const h = THREE.MathUtils.lerp(land < -0.5 ? Math.min(bed, land) : bed, land, THREE.MathUtils.smoothstep(dr, TERRACE, BANK_BLEND));
    // Inside the channel nothing pokes through the water.
    return dr < RIVER_HALF ? Math.min(h, WATER_Y - 0.1) : h;
  }

  biomeAt(x: number, z: number): Biome {
    const dr = this.riverDist(x, z);
    const m = this.mottle.GetNoise(x, z);
    const bank = 1 - THREE.MathUtils.smoothstep(dr, TERRACE, TERRACE + 1.8);
    const wet = (1 - THREE.MathUtils.smoothstep(dr, TERRACE + 1.5, BANK_BLEND + 2 + m * 2)) * (1 - bank);
    const w = this.homeBlend(x, z);
    let sand = 0;
    let mud = 0;
    let shore = 0;
    if (w < 1) {
      // Low hollows in the savanna hold dark mud too.
      const hollow = THREE.MathUtils.smoothstep(-this.rolling.GetNoise(x, z), 0.45, 0.7) * (1 - this.flat(x, z));
      sand = THREE.MathUtils.smoothstep(this.duneMask(x, z) + m * 0.12, 0.2, 0.45);
      mud = hollow * (1 - sand);
    }
    if (w > 0) {
      const c = this.continent!.biomeAt(x, z);
      sand = THREE.MathUtils.lerp(sand, c.sand, w);
      mud = THREE.MathUtils.lerp(mud, c.mud, w);
      shore = c.bank * w;
    }
    return { sand: sand * (1 - bank), mud: Math.max(wet, mud), bank: Math.max(bank, shore) };
  }

  /**
   * Grass is one of two things, never in between: a dense stealth patch you
   * can hide in, or sparse decorative tufts. 0 where nothing grows.
   */
  grassDensity(x: number, z: number): number {
    if (this.heightAt(x, z) < 0.15) return 0;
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
   * One chunk: a vertex per world unit. Heights are sampled once on a grid
   * one unit wider than the chunk, and normals come from that grid, so
   * shading is seamless across chunk borders and each height is computed once.
   */
  chunkGeometry(x0: number, z0: number): THREE.BufferGeometry {
    return this.chunkData(x0, z0).geo;
  }

  /** The chunk mesh plus its height and biome grids (reused for grass). */
  chunkData(x0: number, z0: number): ChunkData {
    const seg = CHUNK;
    const W = seg + 3;
    const H = new Float32Array(W * W);
    for (let j = 0; j < W; j++) {
      for (let i = 0; i < W; i++) H[j * W + i] = this.heightAt(x0 + i - 1, z0 + j - 1);
    }
    const at = (i: number, j: number) => H[(j + 1) * W + (i + 1)];
    const row = seg + 1;
    const pos = new Float32Array(row * row * 3);
    const nrm = new Float32Array(row * row * 3);
    const splat = new Float32Array(row * row * 3);
    for (let j = 0; j <= seg; j++) {
      for (let i = 0; i <= seg; i++) {
        const v = (j * row + i) * 3;
        const x = x0 + i;
        const z = z0 + j;
        pos[v] = x;
        pos[v + 1] = at(i, j);
        pos[v + 2] = z;
        const dx = at(i + 1, j) - at(i - 1, j);
        const dz = at(i, j + 1) - at(i, j - 1);
        const len = Math.hypot(dx, 2, dz);
        nrm[v] = -dx / len;
        nrm[v + 1] = 2 / len;
        nrm[v + 2] = -dz / len;
        const b = this.biomeAt(x, z);
        splat[v] = b.sand;
        splat[v + 1] = b.mud;
        splat[v + 2] = b.bank;
      }
    }
    const idx: number[] = [];
    for (let j = 0; j < seg; j++) {
      for (let i = 0; i < seg; i++) {
        const a = j * row + i;
        idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    geo.setAttribute('aSplat', new THREE.BufferAttribute(splat, 3));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const self = this;
    return {
      geo,
      /** Bilinear height inside the chunk. */
      height(x: number, z: number) {
        const fx = THREE.MathUtils.clamp(x - x0, 0, seg - 1e-4);
        const fz = THREE.MathUtils.clamp(z - z0, 0, seg - 1e-4);
        const i = Math.floor(fx);
        const j = Math.floor(fz);
        const u = fx - i;
        const w = fz - j;
        return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - w) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * w;
      },
      /** Grass density from the stored biome weights (same rule as grassDensity). */
      grass(x: number, z: number) {
        const i = Math.round(THREE.MathUtils.clamp(x - x0, 0, seg));
        const j = Math.round(THREE.MathUtils.clamp(z - z0, 0, seg));
        if (at(i, j) < 0.15) return 0;
        const v = (j * row + i) * 3;
        const grows = (1 - splat[v]) * (1 - splat[v + 2]) * (1 - 0.8 * splat[v + 1]);
        if (grows < 0.5) return 0;
        return self.isStealthGrass(x, z) ? 1 : 0.05;
      },
    };
  }

  /**
   * The river ribbon between z0 and z1, for one streamed chunk. Its uv runs
   * on z itself, so pieces from neighbouring chunks meet without a seam.
   * Rows out at sea are left off (the sea surface covers them).
   */
  riverPiece(z0: number, z1: number): THREE.BufferGeometry | null {
    const across = [-1, -0.6, -0.25, 0, 0.25, 0.6, 1].map((k) => k * (TERRACE + 0.3));
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const w = across.length;
    let k = 0;
    for (let z = z0; z <= z1; z++) {
      const cx = this.riverX(z);
      if (this.continent && this.continent.region(cx, z).shore > 4) {
        k = 0;
        continue;
      }
      for (const a of across) {
        pos.push(cx + a, WATER_Y, z);
        uv.push(a, z * 1.03);
      }
      if (k > 0) {
        const base = pos.length / 3 - 2 * w;
        for (let i = 0; i < w - 1; i++) {
          const p = base + i;
          idx.push(p, p + w, p + 1, p + 1, p + w, p + w + 1);
        }
      }
      k++;
    }
    if (idx.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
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
