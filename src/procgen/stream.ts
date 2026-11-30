import * as THREE from 'three';
import { MAT } from '../glyphs';
import { glyphMaterial } from '../sceneMaterial';
import { waterMaterial } from '../waterMaterial';
import { CHUNK, CHUNK_OFFSET, WATER_Y, type Terrain, type ChunkData } from './terrain';
import type { Continent, SiteSpec } from './continent';
import { CULTURES, type Ground } from './cultures';
import { PartSink, rng } from './buildingGrammar';
import { pathStrip } from './settlement';
import type { Colliders } from '../world';
import type { LightManager, LightDef } from '../lights';

/**
 * Streams Alkebulan around the hero in 40 m chunks. A chunk is rebuilt from
 * the world seed whenever it comes into range, so it always comes out the
 * same, and is thrown away (meshes, colliders, lamps) once the hero is far.
 *
 * Each chunk holds its terrain, its piece of the river, the sea surface if
 * the shore runs through it, grass, trees, and any settlement whose centre
 * stands in it. Building runs a chunk or two per frame, nearest first.
 */

/** Chunks whose centre is within this of the hero are kept loaded. */
const LOAD_R = 150;
/** ...and dropped beyond this (the gap stops chunks flickering in and out). */
const DROP_R = 210;
/** Grass inside this radius of the origin belongs to the hand-built home field. */
const HOME_GRASS_R = 55;
/** The hand-built home land keeps its own trees and villages. */
const HOME_R = 100;

interface Chunk {
  key: string;
  i: number;
  j: number;
  objects: THREE.Object3D[];
  owned: THREE.BufferGeometry[];
  circles: Colliders['circles'];
  boxes: Colliders['boxes'];
  lamps: LightDef[];
  sites: SiteSpec[];
}

export class WorldStreamer {
  readonly chunks = new Map<string, Chunk>();
  private readonly groundMat = glyphMaterial(MAT.ground, { splat: true });
  private readonly pathMat = glyphMaterial(MAT.path);
  private readonly grassMat = glyphMaterial(MAT.grass, { side: THREE.DoubleSide });
  private readonly riverMat = waterMaterial(2.6);
  private readonly seaMat = waterMaterial(0);
  private readonly blade: THREE.BufferGeometry;
  /** Milliseconds spent building chunks (for the README and tests). */
  readonly stats = { built: 0, dropped: 0, lastMs: 0, worstMs: 0 };
  readonly ground: Ground;
  /** How far the land streams in, and where it is dropped (phones draw less). */
  loadR = LOAD_R;
  dropR = DROP_R;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly terrain: Terrain,
    private readonly continent: Continent,
    private readonly colliders: Colliders,
    private readonly lights: LightManager,
    /** The ASCII pass skips these in the mirrored water render. */
    private readonly noReflect: THREE.Object3D[],
    /** Bare ground on the hand-built home land (plaza, roads, lots). */
    private readonly bare: (x: number, z: number) => boolean = () => false,
  ) {
    this.blade = new THREE.BufferGeometry();
    this.blade.setAttribute('position', new THREE.Float32BufferAttribute([-0.16, 0, 0, 0.16, 0, 0, 0, 1, 0], 3));
    this.blade.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0.6, 0.8, 0, 0.6, 0.8, 0, 0.6, 0.8], 3));
    const t = terrain;
    this.ground = {
      heightAt: (x, z) => t.heightAt(x, z),
      seat: (x, z, r) => Math.min(t.heightAt(x - r, z - r), t.heightAt(x + r, z - r), t.heightAt(x - r, z + r), t.heightAt(x + r, z + r)),
      blocked: (x, z, r) => {
        if (t.riverDist(x, z) < 7 + r) return true;
        const hs = [-r, r].flatMap((dx) => [-r, r].map((dz) => t.heightAt(x + dx, z + dz)));
        return Math.min(...hs) < 0.2 || Math.max(...hs) - Math.min(...hs) > 1.6;
      },
    };
  }

  private chunkOf(v: number): number {
    return Math.floor((v - CHUNK_OFFSET) / CHUNK);
  }

  /** Chunk keys within r of (x, z), nearest first. */
  private wanted(x: number, z: number, r: number): { i: number; j: number; d: number }[] {
    const out: { i: number; j: number; d: number }[] = [];
    const i0 = this.chunkOf(x - r);
    const i1 = this.chunkOf(x + r);
    const j0 = this.chunkOf(z - r);
    const j1 = this.chunkOf(z + r);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const cx = i * CHUNK + CHUNK_OFFSET + CHUNK / 2;
        const cz = j * CHUNK + CHUNK_OFFSET + CHUNK / 2;
        const d = Math.hypot(cx - x, cz - z);
        if (d <= r) out.push({ i, j, d });
      }
    }
    return out.sort((a, b) => a.d - b.d);
  }

  /** Builds every chunk in range at once (start of the game, teleports). */
  preload(at: THREE.Vector3) {
    for (const { i, j } of this.wanted(at.x, at.z, this.loadR)) this.ensure(i, j);
  }

  /** Per frame: drop far chunks, then build near ones within a time budget. */
  update(at: THREE.Vector3, budgetMs = 5) {
    for (const c of [...this.chunks.values()]) {
      const cx = c.i * CHUNK + CHUNK_OFFSET + CHUNK / 2;
      const cz = c.j * CHUNK + CHUNK_OFFSET + CHUNK / 2;
      if (Math.hypot(cx - at.x, cz - at.z) > this.dropR) this.drop(c);
    }
    const start = performance.now();
    for (const { i, j } of this.wanted(at.x, at.z, this.loadR)) {
      if (this.chunks.has(`${i},${j}`)) continue;
      this.ensure(i, j);
      if (performance.now() - start > budgetMs) break;
    }
  }

  /** The settlements currently built (for arrival callouts and the map). */
  get sites(): SiteSpec[] {
    const out: SiteSpec[] = [];
    this.chunks.forEach((c) => out.push(...c.sites));
    return out;
  }

  private ensure(i: number, j: number) {
    const key = `${i},${j}`;
    if (this.chunks.has(key)) return;
    const t0 = performance.now();
    const c: Chunk = { key, i, j, objects: [], owned: [], circles: [], boxes: [], lamps: [], sites: [] };
    const x0 = i * CHUNK + CHUNK_OFFSET;
    const z0 = j * CHUNK + CHUNK_OFFSET;
    const t = this.terrain;
    const add = (o: THREE.Object3D, reflect = false) => {
      this.scene.add(o);
      c.objects.push(o);
      if (!reflect) this.noReflect.push(o);
    };

    // Terrain.
    const data = t.chunkData(x0, z0);
    c.owned.push(data.geo);
    add(new THREE.Mesh(data.geo, this.groundMat));

    // The river piece belongs to the chunk the river's centre line crosses.
    const mid = z0 + CHUNK / 2;
    if (this.chunkOf(t.riverX(mid)) === i) {
      const r = t.riverPiece(z0, z0 + CHUNK);
      if (r) {
        c.owned.push(r);
        add(new THREE.Mesh(r, this.riverMat));
      }
    }

    // Sea surface wherever the shore comes near.
    let coastal = false;
    for (let a = 0; a <= 4 && !coastal; a++) {
      for (let b = 0; b <= 4 && !coastal; b++) {
        if (this.continent.region(x0 + a * 10, z0 + b * 10).shore > -40) coastal = true;
      }
    }
    if (coastal) {
      const sea = new THREE.PlaneGeometry(CHUNK, CHUNK, 1, 1);
      sea.rotateX(-Math.PI / 2);
      sea.translate(x0 + CHUNK / 2, WATER_Y, z0 + CHUNK / 2);
      c.owned.push(sea);
      add(new THREE.Mesh(sea, this.seaMat));
    }

    const rand = rng(((this.continent.seed * 92821) ^ (i * 68917) ^ (j * 12347)) >>> 0);
    const nearSites = this.continent.sitesNear(x0 + CHUNK / 2, z0 + CHUNK / 2, CHUNK + 60, (x, z) => t.riverDist(x, z));
    const inSite = (x: number, z: number, pad: number) =>
      nearSites.some((s) => Math.hypot(s.x - x, s.z - z) < (s.kind === 'town' ? 52 : 34) + pad);

    // Grass: stealth patches and sparse tufts, as on the home field.
    const grass = this.grass(x0, z0, rand, inSite, data);
    if (grass) add(grass);

    // Trees by culture, away from home, settlements, water and slopes.
    const sink = new PartSink();
    // Forest peoples grow far more trees than the savanna.
    const lushness = CULTURES[this.continent.culture(x0 + CHUNK / 2, z0 + CHUNK / 2)].trees.density;
    const tries = lushness >= 0.1 ? Math.round(6 + lushness * 100) : 6;
    for (let k = 0; k < tries; k++) {
      const x = x0 + rand() * CHUNK;
      const z = z0 + rand() * CHUNK;
      const culture = CULTURES[this.continent.culture(x, z)];
      if (rand() > culture.trees.density * 6) continue;
      if (Math.hypot(x, z + 10) < HOME_R || inSite(x, z, 4)) continue;
      if (this.ground.blocked(x, z, 2)) continue;
      if (t.biomeAt(x, z).sand > 0.4) continue;
      const scale = 0.8 + rand() * 0.6;
      const r = culture.tree(sink, new THREE.Vector3(x, t.heightAt(x, z), z), scale, Math.floor(rand() * 1e6));
      c.circles.push({ x, z, r });
    }

    // Settlements whose centre stands in this chunk.
    for (const s of nearSites) {
      if (this.chunkOf(s.x) !== i || this.chunkOf(s.z) !== j) continue;
      const built = CULTURES[s.culture].buildSettlement(sink, this.ground, s, this.continent.seaward);
      c.circles.push(...built.circles);
      c.boxes.push(...built.boxes);
      for (const l of built.lamps) c.lamps.push(this.lights.add({ pos: l.pos, color: l.color, power: l.power, flicker: 0.2, radius: l.radius }));
      for (const line of built.streets) {
        const dense: THREE.Vector2[] = [];
        for (let k = 0; k < line.length - 1; k++) {
          const n = Math.max(1, Math.ceil(line[k].distanceTo(line[k + 1]) / 1.5));
          for (let q = 0; q < n; q++) dense.push(line[k].clone().lerp(line[k + 1], q / n));
        }
        dense.push(line[line.length - 1].clone());
        const strip = pathStrip(dense, s.kind === 'town' ? 4.4 : 3.4, t);
        c.owned.push(strip);
        add(new THREE.Mesh(strip, this.pathMat));
      }
      c.sites.push(s);
    }
    for (const m of sink.build(this.scene)) {
      c.objects.push(m);
    }

    this.colliders.circles.push(...c.circles);
    this.colliders.boxes.push(...c.boxes);
    this.chunks.set(key, c);
    const ms = performance.now() - t0;
    this.stats.built++;
    this.stats.lastMs = ms;
    this.stats.worstMs = Math.max(this.stats.worstMs, ms);
  }

  private grass(
    x0: number,
    z0: number,
    rand: () => number,
    inSite: (x: number, z: number, pad: number) => boolean,
    data: ChunkData,
  ): THREE.InstancedMesh | null {
    // One culture lookup per chunk corner is plenty for how much grass grows.
    const lush = (CULTURES[this.continent.culture(x0, z0)].grass + CULTURES[this.continent.culture(x0 + CHUNK, z0 + CHUNK)].grass) / 2;
    const max = 9000;
    const mats: THREE.Matrix4[] = [];
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const tries = 8 * CHUNK * CHUNK;
    for (let k = 0; k < tries && mats.length < max; k++) {
      const x = x0 + rand() * CHUNK;
      const z = z0 + rand() * CHUNK;
      if (Math.hypot(x, z) < HOME_GRASS_R || (Math.hypot(x, z + 10) < 110 && this.bare(x, z))) continue;
      const density = data.grass(x, z) * lush;
      if (rand() > density) continue;
      if (inSite(x, z, -6)) continue;
      const tall = density >= 1;
      const h = tall ? 1.0 + rand() * 0.6 : 0.35 + rand() * 0.35;
      q.setFromAxisAngle(up, rand() * Math.PI);
      mats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, data.height(x, z), z), q, new THREE.Vector3(1, h, 1)));
    }
    if (mats.length === 0) return null;
    const mesh = new THREE.InstancedMesh(this.blade, this.grassMat, mats.length);
    mats.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.computeBoundingSphere();
    return mesh;
  }

  private drop(c: Chunk) {
    for (const o of c.objects) {
      this.scene.remove(o);
      const k = this.noReflect.indexOf(o);
      if (k >= 0) this.noReflect.splice(k, 1);
      if (o instanceof THREE.InstancedMesh) o.dispose();
    }
    c.owned.forEach((g) => g.dispose());
    const cs = new Set(c.circles);
    const bs = new Set(c.boxes);
    this.colliders.circles.splice(0, this.colliders.circles.length, ...this.colliders.circles.filter((x) => !cs.has(x)));
    this.colliders.boxes.splice(0, this.colliders.boxes.length, ...this.colliders.boxes.filter((x) => !bs.has(x)));
    this.lights.remove(c.lamps);
    this.chunks.delete(c.key);
    this.stats.dropped++;
  }
}
