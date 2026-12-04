import * as THREE from 'three';
import { MAT } from './glyphs';
import { glyphMaterial } from './sceneMaterial';
import type { Colliders } from './world';
import { pushOut, separate, inArc } from './collision';
import { Player, STANCES, type Swing } from './player';

export type AIState = 'patrol' | 'investigate' | 'combat' | 'telegraph' | 'staggered' | 'dead';
export type Kind = 'scout' | 'enforcer' | 'captain' | 'raider' | 'scavenger' | 'tough';
/** Iron Silence (Collaborators) and the Underworld fight the hero and each other. */
export type Faction = 'silence' | 'underworld';
/** Dirty-combat signatures: harpoon hooks, overloading spark rigs, feints and sand. */
export type Special = 'none' | 'hook' | 'overload' | 'dirty';

interface Archetype {
  label: string;
  hp: number;
  posture: number;
  walk: number;
  run: number;
  radius: number;
  damage: number;
  range: number;
  arc: number;
  windup: number;
  recover: number;
  cooldown: [number, number];
  /** Sight distance inside the view cone, and all-round awareness radius. */
  sight: number;
  near: number;
  /** The Silencing Chord does not stun them. */
  chordImmune: boolean;
  /** Fraction of hp damage taken while not staggered. */
  armour: number;
  /** Posture multiplier from Kora swings (Djembe and parries are what break them). */
  koraPosture: number;
  /** Hits interrupt their windup. */
  flinches: boolean;
  faction: Faction;
  special: Special;
}

const deg = THREE.MathUtils.degToRad;

/**
 * Act I opposition. Bandit scouts are Interregnum opportunists (rust rags);
 * the enforcer and captain are Collaborator troops in Iron Silence armour,
 * whose sound-dampening plates shrug off the Silencing Chord.
 */
export const ARCH: Record<Kind, Archetype> = {
  scout: {
    label: 'BANDIT SCOUT',
    hp: 40, posture: 30, walk: 2.2, run: 5.8, radius: 0.6,
    damage: 10, range: 2.3, arc: deg(100), windup: 0.45, recover: 0.5, cooldown: [1.1, 2.0],
    sight: 11, near: 4, chordImmune: false, armour: 1, koraPosture: 1, flinches: true,
    faction: 'underworld', special: 'none',
  },
  enforcer: {
    label: 'IRON SILENCE ENFORCER',
    // Armoured, but no longer a wall: a kora chain chips it, a djembe beat breaks it.
    hp: 110, posture: 80, walk: 1.6, run: 3.4, radius: 0.85,
    damage: 16, range: 2.9, arc: deg(140), windup: 0.8, recover: 0.8, cooldown: [1.7, 2.6],
    sight: 13, near: 4, chordImmune: true, armour: 0.6, koraPosture: 0.6, flinches: false,
    faction: 'silence', special: 'none',
  },
  captain: {
    label: 'IRON SILENCE CAPTAIN',
    hp: 180, posture: 110, walk: 1.4, run: 3.8, radius: 0.95,
    damage: 20, range: 3.1, arc: deg(130), windup: 0.7, recover: 0.7, cooldown: [1.5, 2.3],
    // A guard who watches the plaza: only notices you up close, which leaves
    // room to call a standoff from further out.
    sight: 5.5, near: 3.5, chordImmune: true, armour: 0.6, koraPosture: 0.5, flinches: false,
    faction: 'silence', special: 'none',
  },
  // ---- The Underworld: river pirates, tech-scavengers and syndicate toughs ----
  raider: {
    label: 'SEA PEOPLE RAIDER',
    // A harpoon on a line: long, narrow thrust that reels you in.
    hp: 60, posture: 45, walk: 2.0, run: 5.0, radius: 0.7,
    damage: 12, range: 4.8, arc: deg(36), windup: 0.6, recover: 0.6, cooldown: [1.5, 2.5],
    sight: 12, near: 4, chordImmune: false, armour: 0.9, koraPosture: 1, flinches: true,
    faction: 'underworld', special: 'hook',
  },
  scavenger: {
    label: 'REBEL',
    // A bootleg spark rig on the back: parry the shock baton and it overloads.
    hp: 55, posture: 40, walk: 2.0, run: 4.6, radius: 0.7,
    damage: 14, range: 2.5, arc: deg(110), windup: 0.55, recover: 0.6, cooldown: [1.3, 2.2],
    sight: 10, near: 4, chordImmune: false, armour: 0.8, koraPosture: 1, flinches: true,
    faction: 'underworld', special: 'overload',
  },
  tough: {
    label: 'ZOGO',
    // A capital street enforcer: feints, and throws sand to blind.
    hp: 90, posture: 60, walk: 1.8, run: 4.4, radius: 0.8,
    damage: 16, range: 2.6, arc: deg(120), windup: 0.62, recover: 0.6, cooldown: [1.2, 2.0],
    sight: 11, near: 4, chordImmune: false, armour: 0.7, koraPosture: 0.7, flinches: false,
    faction: 'underworld', special: 'dirty',
  },
};

/** Sand throw: a short cone that blinds instead of hurting. */
const SAND_RANGE = 4.6;
const SAND_ARC = deg(70);
/** A feint aborts just before the parry window would open. */
const FEINT_LEAD = 0.06;
/** Overload: the spark rig bursts and shocks everyone close by, friend or foe. */
const OVERLOAD_RADIUS = 3.6;
const OVERLOAD_DAMAGE = 30;
/** Enemies hurt each other less than the hero hurts them, so skirmishes last. */
const NPC_DAMAGE = 0.8;

/** Seeded random for silhouette variants. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hostile(a: Enemy, b: Enemy) {
  return a.a.faction !== b.a.faction && !(a.truce && b.truce);
}

const SLAM_RADIUS = 3.2;
const SLAM_WINDUP = 1.1;
const SLAM_DAMAGE = 40;
const STAGGER_TIME = 2.2;
const STUN_TIME = 2.5;

/** A ground telegraph for the captain's unblockable slam: an amber ring and a terracotta band sweeping out to meet it. */
class SlamTelegraph {
  readonly group = new THREE.Group();
  private readonly ringMat = glyphMaterial(MAT.glow, { emissive: 0.8, side: THREE.DoubleSide });
  private readonly fill: THREE.Mesh;
  private readonly fillMat = glyphMaterial(MAT.vfx, { emissive: 0.5, side: THREE.DoubleSide });

  constructor(scene: THREE.Scene) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(SLAM_RADIUS - 0.3, SLAM_RADIUS, 48), this.ringMat);
    ring.rotation.x = -Math.PI / 2;
    this.fill = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 40), this.fillMat);
    this.fill.rotation.x = -Math.PI / 2;
    this.fill.position.y = -0.01;
    this.group.add(ring, this.fill);
    this.group.visible = false;
    scene.add(this.group);
  }

  show(at: THREE.Vector3, progress: number, time: number) {
    this.group.visible = true;
    this.group.position.set(at.x, 0.1, at.z);
    const r = Math.max(0.01, progress) * (SLAM_RADIUS - 0.3);
    this.fill.scale.set(r, r, 1);
    this.ringMat.uniforms.uEmissive.value = 0.55 + 0.45 * Math.abs(Math.sin(time * 14));
    this.fillMat.uniforms.uEmissive.value = 0.25 + progress * 0.45;
  }

  hide() {
    this.group.visible = false;
  }
}

export class Enemy {
  readonly root = new THREE.Group();
  readonly velocity = new THREE.Vector3();
  /** Its archetype (copied and strengthened for unique foes such as Hudas). */
  a: Archetype;
  state: AIState = 'patrol';
  stateTime = 0;
  hp: number;
  posture = 0;
  /** Seconds until the next attack may start. */
  cooldown = 1;
  /** Seconds of flinch (scouts) after taking a hit. */
  flinch = 0;
  /** Seconds since the last hit, for posture recovery. */
  sinceHit = 10;
  /** The current attack is the captain's unblockable slam. */
  slam = false;
  readonly lastSeen = new THREE.Vector3();
  private waypoint = 0;
  private attacks = 0;
  private readonly body = new THREE.Group();
  private readonly weaponArm = new THREE.Group();
  /** Glowing eye slit / crest: flashes during telegraphs. */
  private readonly flashMat: THREE.ShaderMaterial;
  private readonly bars = new THREE.Group();
  private readonly hpBar: THREE.Mesh;
  private readonly postureBar: THREE.Mesh;
  private readonly postureMat: THREE.ShaderMaterial;
  strafe = Math.random() < 0.5 ? 1 : -1;
  /** Seconds left of the white hit flash. */
  hitFlash = 0;
  /** The parry-window cue already fired for this windup. */
  windowCued = false;
  /** Body materials, for the hit flash. */
  private readonly flashable: THREE.ShaderMaterial[] = [];
  /** Flickering spark-rig bulbs (scavengers). */
  private readonly sparkMats: THREE.ShaderMaterial[] = [];
  /** The rival fighter this one is attacking instead of the hero. */
  foe: Enemy | null = null;
  /** Whoever hurt it last. */
  grudge: Enemy | 'player' | null = null;
  /** Fights the hero when it sees him; roaming squads only care once he shows up. */
  aggro = true;
  /** Outpost guards: the garrison and its paid bandit lookouts don't fight each other. */
  truce = false;
  /**
   * An Underworld crew's stance toward the hero, set by the land's Heat
   * (heat.ts): allies never go for him, the wary only when he comes close,
   * the hostile on sight. Once he strikes one, it is hostile.
   */
  standing: 'hostile' | 'wary' | 'ally' = 'hostile';
  /** Who landed the killing blow. */
  killedBy: 'player' | 'npc' | null = null;
  /** The hero has struck it at least once. */
  heroContact = false;
  /** His first blow fell before it had raised a hand to him (Honour reads this). */
  struckUnprovoked = false;
  /** The rival it was fighting when his first blow fell, if any. */
  rivalAtFirstBlow: Kind | null = null;
  /** The current attack is a feint (aborts early) or a sand throw. */
  feint = false;
  sand = false;
  /** Seconds of rig overload stun (scavengers). */
  overloaded = 0;
  /** Director squad id (0: outpost garrison), and whether its death was tallied. */
  squad = 0;
  counted = false;
  /** Seconds a patroller has made no headway toward its waypoint. */
  stuck = 0;
  goalDist = 0;

  constructor(
    readonly kind: Kind,
    readonly home: THREE.Vector3,
    readonly patrol: THREE.Vector3[],
    facing = 0,
    /** Seeds a modular silhouette for Underworld kinds. */
    readonly variant = 0,
  ) {
    this.a = ARCH[kind];
    this.hp = this.a.hp;
    this.flashMat = glyphMaterial(MAT.glow, { emissive: 0.15 });
    if (kind === 'scout' || kind === 'enforcer' || kind === 'captain') this.buildBody();
    else this.buildUnderworld(rng(variant * 7919 + kind.length));
    this.body.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
      if (m && m !== this.flashMat && m.uniforms?.uEmissive && m.uniforms.uEmissive.value === 0 && !this.flashable.includes(m)) {
        this.flashable.push(m);
      }
    });

    // Bars hover over the head and turn to face the camera.
    const barGeo = new THREE.BoxGeometry(1, 0.13, 0.05);
    barGeo.translate(0.5, 0, 0);
    this.hpBar = new THREE.Mesh(barGeo, glyphMaterial(MAT.glow, { emissive: 0.55 }));
    this.postureMat = glyphMaterial(MAT.vfx, { emissive: 0.45 });
    this.postureBar = new THREE.Mesh(barGeo, this.postureMat);
    this.hpBar.position.set(-0.8, 0.12, 0);
    this.postureBar.position.set(-0.8, -0.12, 0);
    this.bars.add(this.hpBar, this.postureBar);
    this.bars.position.y = kind === 'enforcer' || kind === 'captain' ? 4.2 : kind === 'scout' ? 3.4 : 3.6;
    this.bars.visible = false;
    this.root.add(this.bars);

    this.root.position.copy(home);
    this.root.rotation.y = facing;
    this.lastSeen.copy(home);
  }

  get position() {
    return this.root.position;
  }

  get facing() {
    return this.root.rotation.y;
  }

  get alive() {
    return this.state !== 'dead';
  }

  get engaged() {
    return this.state === 'combat' || this.state === 'telegraph';
  }

  private buildBody() {
    const b = this.body;
    if (this.kind === 'scout') {
      const rags = glyphMaterial(MAT.rags, { rim: 0.35, side: THREE.DoubleSide, sway: 1 });
      const wrap = glyphMaterial(MAT.rags, { rim: 0.35 });
      const leather = glyphMaterial(MAT.wood, { rim: 0.3 });
      const robe = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.6, 1.5, 9, 3, true), rags);
      robe.position.y = 0.8;
      const chest = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 6), wrap);
      chest.position.y = 1.6;
      chest.scale.set(1, 0.9, 0.8);
      // Wrapped head with a trailing scarf: an asymmetric silhouette.
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), wrap);
      head.position.y = 2.05;
      head.scale.set(1, 1.1, 1);
      const scarf = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.9, 5), rags);
      scarf.position.set(-0.22, 1.85, -0.25);
      scarf.rotation.set(0.9, 0, 0.5);
      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.06), this.flashMat);
      eye.position.set(0, 2.08, 0.22);
      b.add(robe, chest, head, scarf, eye);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.75, 5).translate(0, -0.37, 0), wrap);
      const knife = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.9, 0.12), leather);
      knife.position.set(0, -0.9, 0.3);
      knife.rotation.x = 1.2;
      this.weaponArm.add(arm, knife);
      this.weaponArm.position.set(0.4, 1.75, 0);
      b.scale.setScalar(1.25);
    } else {
      const big = this.kind === 'captain';
      const iron = glyphMaterial(MAT.iron, { rim: 0.2 });
      const plate = glyphMaterial(MAT.iron, { rim: 0.2, side: THREE.DoubleSide });
      const wood = glyphMaterial(MAT.wood, { rim: 0.2 });
      const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.75, 1.2, 8, 2, true), plate);
      skirt.position.y = 0.65;
      const torso = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.0, 0.7), iron);
      torso.position.y = 1.65;
      // Mismatched pauldrons read as layered plate.
      const padL = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.6), iron);
      padL.position.set(-0.72, 2.12, 0);
      padL.rotation.z = 0.35;
      const padR = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.5), iron);
      padR.position.set(0.7, 2.08, 0);
      padR.rotation.z = -0.25;
      const helm = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.32, 0.55, 8), iron);
      helm.position.y = 2.45;
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.07, 0.08), this.flashMat);
      visor.position.set(0, 2.48, 0.3);
      b.add(skirt, torso, padL, padR, helm, visor);
      if (big) {
        // Captain: a dampener crest and a rust cape.
        const crest = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.7, 4), this.flashMat);
        crest.position.y = 3.0;
        const cape = new THREE.Mesh(
          new THREE.PlaneGeometry(1.1, 1.9),
          glyphMaterial(MAT.rags, { rim: 0.2, side: THREE.DoubleSide, sway: 1 }),
        );
        cape.position.set(0, 1.2, -0.42);
        cape.rotation.x = 0.12;
        b.add(crest, cape);
      }
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.18, 0.9, 6).translate(0, -0.45, 0), iron);
      // Enforcer: a long maul. Captain: a heavy two-hand cleaver.
      const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.2, 5), wood);
      haft.position.set(0, -0.9, 0.7);
      haft.rotation.x = 1.25;
      const head = big
        ? new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.2, 0.5), iron)
        : new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.7), iron);
      head.position.set(0, -0.55, 1.75);
      head.rotation.x = 1.25;
      this.weaponArm.add(arm, haft, head);
      this.weaponArm.position.set(0.75, 2.0, 0);
      b.scale.setScalar(big ? 1.5 : 1.38);
    }
    b.add(this.weaponArm);
    this.root.add(b);
  }

  get faction() {
    return this.a.faction;
  }

  /**
   * Modular Underworld silhouettes: a seeded mix of turbans, hoods and goggles,
   * one-sided shoulder plates and trailing scarves, so no two read the same,
   * plus a kind signature (harpoon, spark rig, notched blade).
   */
  private buildUnderworld(r: () => number) {
    const b = this.body;
    const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
    const rags = glyphMaterial(MAT.rags, { rim: 0.35, side: THREE.DoubleSide, sway: 1 });
    const wrap = glyphMaterial(MAT.rags, { rim: 0.35 });
    const cloth = glyphMaterial(MAT.cloth, { rim: 0.3 });
    const iron = glyphMaterial(MAT.iron, { rim: 0.25 });
    const wood = glyphMaterial(MAT.wood, { rim: 0.3 });
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      b.add(o);
      return o;
    };
    // Lower body: a long tunic or wrapped trousers.
    if (r() < 0.5) mesh(new THREE.CylinderGeometry(0.28, 0.55, 1.3, 9, 2, true), rags, 0, 0.75, 0);
    else {
      mesh(new THREE.CylinderGeometry(0.13, 0.17, 1.1, 6), wrap, -0.17, 0.55, 0);
      mesh(new THREE.CylinderGeometry(0.13, 0.17, 1.1, 6), wrap, 0.17, 0.55, 0);
      mesh(new THREE.CylinderGeometry(0.36, 0.3, 0.35, 8), rags, 0, 1.12, 0);
    }
    const bulky = this.kind === 'tough' ? 1.2 : 1;
    const chest = mesh(new THREE.SphereGeometry(0.34 * bulky, 8, 6), wrap, 0, 1.6, 0);
    chest.scale.set(1.05, 0.95, 0.8);
    // Head: turban, hood, or a wrap with salvaged goggles.
    const head = pick(['turban', 'hood', 'goggles']);
    mesh(new THREE.SphereGeometry(0.23, 8, 6), wrap, 0, 2.08, 0);
    if (head === 'turban') {
      const t = mesh(new THREE.TorusGeometry(0.22, 0.1, 5, 9), cloth, 0, 2.22, 0);
      t.rotation.x = Math.PI / 2;
      mesh(new THREE.SphereGeometry(0.2, 7, 5), cloth, 0, 2.3, -0.03).scale.set(1, 0.7, 1);
      // The loose tail of the cloth hangs to one side.
      const tail = mesh(new THREE.ConeGeometry(0.08, 0.6, 4), rags, r() < 0.5 ? -0.2 : 0.2, 2.0, -0.15);
      tail.rotation.set(0.4, 0, 0.3);
    } else if (head === 'hood') {
      mesh(new THREE.ConeGeometry(0.3, 0.75, 7, 1, true), rags, 0, 2.25, -0.04).rotation.x = -0.15;
    }
    // Eye slit, or twin goggle lenses that flash on the tell.
    if (head === 'goggles') {
      mesh(new THREE.SphereGeometry(0.07, 6, 4), this.flashMat, -0.09, 2.1, 0.2);
      mesh(new THREE.SphereGeometry(0.07, 6, 4), this.flashMat, 0.09, 2.1, 0.2);
    } else mesh(new THREE.BoxGeometry(0.3, 0.06, 0.06), this.flashMat, 0, 2.08, 0.21);
    // One shoulder plate, never two: asymmetric at 7x9 cells.
    if (r() < 0.75 || this.kind === 'tough') {
      const side = r() < 0.5 ? -1 : 1;
      const pad = mesh(new THREE.BoxGeometry(0.48, 0.24 + r() * 0.12, 0.55), iron, side * 0.48 * bulky, 1.95, 0);
      pad.rotation.z = -side * (0.3 + r() * 0.2);
    }
    if (r() < 0.6) {
      const scarf = mesh(new THREE.PlaneGeometry(0.35, 1.2), rags, r() < 0.5 ? -0.2 : 0.2, 1.55, -0.33);
      scarf.rotation.set(0.25, 0, (r() - 0.5) * 0.5);
    }

    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.75, 5).translate(0, -0.37, 0), wrap);
    this.weaponArm.add(arm);
    if (this.kind === 'raider') {
      // Harpoon on a rope: a long haft, a barbed head, a coil at the hip.
      const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 3.0, 5), wood);
      haft.position.set(0, -0.75, 0.9);
      haft.rotation.x = 1.3;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.5, 4), iron);
      tip.position.set(0, -0.35, 2.4);
      tip.rotation.x = 1.3 + Math.PI / 2;
      const barb = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.05, 0.08), iron);
      barb.position.set(0, -0.42, 2.15);
      this.weaponArm.add(haft, tip, barb);
      const coil = mesh(new THREE.TorusGeometry(0.22, 0.06, 4, 10), wood, -0.38, 1.15, 0.05);
      coil.rotation.y = Math.PI / 2;
    } else if (this.kind === 'scavenger') {
      // Bootleg spark rig: a scrap box on the back, antennae, bulbs that spit sparks.
      mesh(new THREE.BoxGeometry(0.6, 0.7, 0.35), iron, 0, 1.7, -0.42);
      for (let i = 0; i < 2 + Math.floor(r() * 2); i++) {
        const x = (i - 0.8) * 0.22;
        const h = 0.5 + r() * 0.6;
        mesh(new THREE.CylinderGeometry(0.025, 0.025, h, 4), iron, x, 2.05 + h / 2, -0.45).rotation.z = (r() - 0.5) * 0.6;
        const m = glyphMaterial(MAT.vfx, { emissive: 0.6 });
        this.sparkMats.push(m);
        mesh(new THREE.SphereGeometry(0.1, 6, 4), m, x, 2.1 + h, -0.45);
      }
      const baton = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.0, 5), iron);
      baton.position.set(0, -0.85, 0.3);
      baton.rotation.x = 1.2;
      const m = glyphMaterial(MAT.vfx, { emissive: 0.6 });
      this.sparkMats.push(m);
      const end = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 4), m);
      end.position.set(0, -0.7, 0.75);
      this.weaponArm.add(baton, end);
    } else {
      // Notched cleaver: two offset slabs leave a bite out of the edge.
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 0.9), iron);
      blade.position.set(0, -0.95, 0.5);
      blade.rotation.x = 1.2;
      const tipSlab = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.32, 0.4), iron);
      tipSlab.position.set(0, -0.62, 1.05);
      tipSlab.rotation.x = 1.2;
      this.weaponArm.add(blade, tipSlab);
      // Sand pouch on the off hip.
      mesh(new THREE.SphereGeometry(0.15, 6, 4), wood, -0.4, 1.1, 0.12);
    }
    this.weaponArm.position.set(0.42 * bulky, 1.78, 0);
    b.add(this.weaponArm);
    b.scale.setScalar(this.kind === 'tough' ? 1.35 : 1.25);
    this.root.add(b);
  }

  enter(state: AIState) {
    this.state = state;
    this.stateTime = 0;
  }

  /** Damage from the player. Returns true if it killed. knock: shove along this ground vector. */
  hit(damage: number, posture: number, knock?: THREE.Vector3) {
    if (!this.alive) return false;
    if (!this.heroContact) {
      this.heroContact = true;
      const hostile = this.grudge === 'player' || (this.aggro && this.foe === null && this.state !== 'patrol');
      this.struckUnprovoked = !hostile;
      this.rivalAtFirstBlow = this.foe ? this.foe.kind : null;
    }
    this.hitFlash = 0.12;
    this.grudge = 'player';
    this.aggro = true;
    this.foe = null;
    if (knock) this.velocity.addScaledVector(knock, this.kind === 'scout' ? 1 : 0.45);
    const staggered = this.state === 'staggered';
    this.hp -= staggered ? damage * 1.5 : damage * this.a.armour;
    this.sinceHit = 0;
    if (!staggered) {
      this.posture += posture;
      if (this.posture >= this.a.posture) {
        this.posture = this.a.posture;
        this.enter('staggered');
      } else if (this.a.flinches) {
        this.flinch = 0.25;
        if (this.state === 'telegraph') this.enter('combat');
      }
    }
    if (this.hp <= 0) {
      this.hp = 0;
      this.killedBy = 'player';
      this.enter('dead');
      return true;
    }
    if (this.state === 'patrol' || this.state === 'investigate') this.enter('combat');
    return false;
  }

  /** Damage from a rival fighter. Returns true if it killed. */
  struck(by: Enemy, damage: number, knock: THREE.Vector3) {
    if (!this.alive) return false;
    this.hitFlash = 0.08;
    this.velocity.addScaledVector(knock, this.kind === 'enforcer' || this.kind === 'captain' ? 0.4 : 0.9);
    const staggered = this.state === 'staggered';
    this.hp -= staggered ? damage * 1.5 : damage;
    this.sinceHit = 0;
    this.grudge = by;
    if (!staggered) {
      this.posture += damage * 0.8;
      if (this.posture >= this.a.posture) {
        this.posture = this.a.posture;
        this.enter('staggered');
      } else if (this.a.flinches) this.flinch = 0.2;
    }
    if (this.hp <= 0) {
      this.hp = 0;
      this.killedBy = 'npc';
      this.enter('dead');
      return true;
    }
    if (this.state === 'patrol' || this.state === 'investigate') {
      this.foe = by;
      this.enter('combat');
    }
    return false;
  }

  stun(seconds: number) {
    if (!this.alive || this.a.chordImmune) return false;
    this.aggro = true;
    this.enter('staggered');
    this.stateTime = STAGGER_TIME - seconds;
    return true;
  }

  updateBars(camera: THREE.Camera) {
    const show = this.alive && (this.engaged || this.state === 'staggered' || this.hp < this.a.hp || this.posture > 0);
    this.bars.visible = show;
    if (!show) return;
    // Counter the root's yaw, then face the camera.
    this.bars.quaternion.copy(this.root.quaternion).invert().multiply(camera.quaternion);
    this.hpBar.scale.x = Math.max(0.001, (this.hp / this.a.hp) * 1.6);
    this.postureBar.scale.x = Math.max(0.001, (this.posture / this.a.posture) * 1.6);
    this.postureMat.uniforms.uEmissive.value = this.state === 'staggered' ? 1 : 0.35 + 0.4 * (this.posture / this.a.posture);
  }

  /** Pose: windup lifts the weapon arm, the strike swings it down. */
  animate(dt: number, flashing: number) {
    const sp = Math.hypot(this.velocity.x, this.velocity.z);
    this.body.position.y = Math.abs(Math.sin(this.stateTime * sp * 1.5)) * 0.08 * Math.min(sp / 3, 1);
    let armX = Math.sin(this.stateTime * 3) * 0.1;
    if (this.state === 'telegraph') {
      const w = this.slam ? SLAM_WINDUP : this.a.windup;
      armX = -2.4 * Math.min(1, this.stateTime / w);
    }
    if (this.state === 'combat' && this.cooldown > this.a.cooldown[0] - this.a.recover) armX = 0.6;
    this.weaponArm.rotation.x += (armX - this.weaponArm.rotation.x) * (1 - Math.exp(-dt * 14));
    this.flashMat.uniforms.uEmissive.value = flashing;
    // Spark rigs spit and stutter: brighter in the windup, dark when overloaded.
    for (let i = 0; i < this.sparkMats.length; i++) {
      const n = Math.sin(this.stateTime * 37 + i * 2.1) * Math.sin(this.stateTime * 23 + i);
      const base = this.overloaded > 0 ? 0.05 : this.state === 'telegraph' ? 1.1 : 0.45;
      this.sparkMats[i].uniforms.uEmissive.value = base + (n > 0.3 ? 0.6 : 0) * (this.overloaded > 0 ? 0.3 : 1);
    }
    // Hit flash: the whole body blazes for a moment so a connect is unmistakable.
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    const f = this.hitFlash > 0 ? 1 : 0;
    for (const m of this.flashable) m.uniforms.uEmissive.value = f;
    if (this.state === 'staggered') this.body.rotation.x = 0.35 + Math.sin(this.stateTime * 9) * 0.05;
    else if (this.state === 'dead') this.body.rotation.x = Math.min(1.5, this.body.rotation.x + dt * 3);
    else this.body.rotation.x *= Math.exp(-dt * 8);
  }

  nextWaypoint() {
    this.waypoint = (this.waypoint + 1) % this.patrol.length;
    return this.patrol[this.waypoint];
  }

  currentWaypoint() {
    return this.patrol[this.waypoint];
  }

  /**
   * The captain alternates two cleaves, then an unblockable slam. Toughs throw
   * sand every third attack and feint a third of the rest (never at a rival).
   */
  chooseAttack(r = Math.random()) {
    this.attacks++;
    this.slam = this.kind === 'captain' && this.attacks % 3 === 0;
    const dirty = this.a.special === 'dirty' && !this.foe;
    this.sand = dirty && this.attacks % 3 === 0;
    this.feint = dirty && !this.sand && r < 0.33;
  }
}

export interface CombatHooks {
  /** A clean parry landed (hit-stop, glitch, embers). */
  onParry(at: THREE.Vector3): void;
  /** The hero's guard absorbed a hit. */
  onBlock(at: THREE.Vector3): void;
  /** The hero was hit (heavy: the slam). */
  onPlayerHurt(at: THREE.Vector3, heavy: boolean): void;
  /** A swing connected with an enemy: damage dealt, and whether its guard broke. */
  onEnemyHit(at: THREE.Vector3, heavy: boolean, killed: boolean, damage?: number, broke?: boolean): void;
  /** An enemy began its windup. */
  onTell(e: Enemy): void;
  /** The parry window just opened on an enemy's windup: press K now. */
  onWindow(e: Enemy): void;
  /** A syndicate tough's sand throw landed. */
  onBlind?(at: THREE.Vector3): void;
  /** A parried spark rig overloaded and burst. */
  onOverload?(at: THREE.Vector3): void;
  /** The hero won a standoff: an open duel, called and answered. */
  onDuelWon?(captain: Enemy): void;
}

type StandoffPhase = 'none' | 'wait' | 'flash' | 'done';

/**
 * Owns every enemy: AI, attacks against the player, the player's swings
 * against them, the Silencing Chord, and the Captain standoff.
 */
export class EnemyManager {
  readonly list: Enemy[] = [];
  readonly slamTelegraph: SlamTelegraph;
  standoff: { phase: StandoffPhase; t: number; delay: number; captain: Enemy | null; result: string } = {
    phase: 'none',
    t: 0,
    delay: 0,
    captain: null,
    result: '',
  };
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly colliders: Colliders,
    private readonly hooks: CombatHooks,
  ) {
    this.slamTelegraph = new SlamTelegraph(scene);
    const v = (x: number, z: number) => new THREE.Vector3(x, 0, z);
    // Bandit scouts pick through the courtyard; Collaborator troops hold the north.
    this.add(new Enemy('scout', v(-7, -3), [v(-7, -3), v(9, -9), v(12, -3)]));
    this.add(new Enemy('scout', v(-14, -12), [v(-14, -12), v(-6, -19), v(-12, -2)]));
    this.add(new Enemy('enforcer', v(-10, -17), [v(-10, -17), v(-5, -21), v(-13, -14)]));
    this.add(new Enemy('captain', v(6, -19.5), [v(6, -19.5)], 0));
    // The garrison pays its bandit lookouts: they keep an uneasy truce.
    for (const e of this.list) e.truce = true;
  }

  add(e: Enemy) {
    this.list.push(e);
    this.scene.add(e.root);
    return e;
  }

  /** Takes an enemy out of the world for good (director squads). */
  remove(e: Enemy) {
    const i = this.list.indexOf(e);
    if (i >= 0) this.list.splice(i, 1);
    this.scene.remove(e.root);
    for (const o of this.list) {
      if (o.foe === e) o.foe = null;
      if (o.grudge === e) o.grudge = null;
    }
    e.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m.material) (m.material as THREE.Material).dispose();
    });
  }

  /** The nearest living rival of another faction within `radius`. */
  nearestFoe(e: Enemy, radius: number): Enemy | null {
    let best: Enemy | null = null;
    let bd = radius;
    for (const o of this.list) {
      if (o === e || !o.alive || !hostile(e, o)) continue;
      const d = o.position.distanceTo(e.position);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    return best;
  }

  /**
   * Who a fighter in combat goes for: a rival who hurt it, else the hero if
   * he's its quarry, unless a rival is clearly closer.
   */
  private chooseFoe(e: Enemy, distP: number, chase: boolean): Enemy | null {
    const g = e.grudge;
    if (g === 'player' && chase) return null;
    if (g instanceof Enemy && g.alive && hostile(e, g) && g.position.distanceTo(e.position) < 18) return g;
    if (e.foe && e.foe.alive && e.foe.position.distanceTo(e.position) < 18 && (!chase || e.foe.position.distanceTo(e.position) < distP)) {
      return e.foe;
    }
    const r = this.nearestFoe(e, 18);
    if (!r || !chase) return r;
    return r.position.distanceTo(e.position) < distP * 0.8 ? r : null;
  }

  /** A unique foe who takes the captain's place in the standoff (Hudas, at the Spire). */
  duelist: Enemy | null = null;

  get captain() {
    if (this.duelist && this.duelist.alive) return this.duelist;
    return this.list.find((e) => e.kind === 'captain')!;
  }

  /** Objects that should not cast moon shadows. */
  get vfxObjects(): THREE.Object3D[] {
    return [this.slamTelegraph.group];
  }

  /** Someone is fighting the hero (rival skirmishes elsewhere don't count). */
  inCombat() {
    return this.list.some((e) => e.engaged && !e.foe);
  }

  /** The [E] Standoff prompt: an unaware, living captain within 10 units, nobody fighting. */
  standoffAvailable(player: Player) {
    const c = this.captain;
    if (this.standoff.phase !== 'none' || !c.alive || player.state === 'dead') return false;
    if (c.state !== 'patrol' && c.state !== 'investigate') return false;
    if (this.inCombat()) return false;
    return c.position.distanceTo(player.root.position) <= 10;
  }

  /** Locks both fighters five units apart, facing each other. */
  startStandoff(player: Player) {
    if (!this.standoffAvailable(player)) return false;
    const c = this.captain;
    const p = player.root.position;
    const dir = this.tmp.copy(p).sub(c.position).setY(0);
    if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
    dir.normalize();
    p.copy(c.position).addScaledVector(dir, 5);
    pushOut(p, Player.RADIUS, this.colliders);
    player.velocity.set(0, 0, 0);
    player.root.rotation.y = Math.atan2(-dir.x, -dir.z);
    c.root.rotation.y = Math.atan2(dir.x, dir.z);
    c.velocity.set(0, 0, 0);
    this.standoff = { phase: 'wait', t: 0, delay: 1.2 + Math.random() * 1.6, captain: c, result: '' };
    return true;
  }

  get standoffLocked() {
    return this.standoff.phase === 'wait' || this.standoff.phase === 'flash';
  }

  /** J during a standoff: a strike inside the flash breaks the captain's guard. */
  standoffStrike(player: Player) {
    const s = this.standoff;
    const c = s.captain!;
    if (s.phase === 'flash') {
      c.posture = 0;
      c.hit(35, c.a.posture);
      s.result = 'GUARD BROKEN';
      this.hooks.onDuelWon?.(c);
      player.nyama = Math.min(100, player.nyama + 20);
    } else if (s.phase === 'wait') {
      // Too early: he answers first.
      s.result = 'TOO EARLY';
      player.takeHit(c.a.damage, c.position);
      c.enter('combat');
    }
    s.phase = 'done';
    s.t = 0;
  }

  update(dt: number, time: number, player: Player, chordFired: boolean, camera: THREE.Camera) {
    const pp = player.root.position;

    // ---- Standoff ----
    const s = this.standoff;
    if (s.phase !== 'none') {
      s.t += dt;
      const c = s.captain!;
      if (s.phase === 'wait' && s.t >= s.delay) {
        s.phase = 'flash';
        s.t = 0;
      } else if (s.phase === 'flash' && s.t >= 0.4) {
        // Hesitated: the captain draws first.
        s.result = 'TOO SLOW';
        player.takeHit(c.a.damage, c.position);
        c.aggro = true;
        c.enter('combat');
        s.phase = 'done';
        s.t = 0;
      } else if (s.phase === 'done' && s.t > 1.6) {
        s.phase = 'none';
      }
    }

    if (chordFired) {
      for (const e of this.list) if (e.position.distanceTo(pp) <= 9.8) e.stun(STUN_TIME);
    }

    for (const e of this.list) {
      e.stateTime += dt;
      e.sinceHit += dt;
      e.flinch = Math.max(0, e.flinch - dt);
      e.overloaded = Math.max(0, e.overloaded - dt);
      e.cooldown = Math.max(0, e.cooldown - dt);
      if (e.sinceHit > 2 && e.state !== 'staggered') e.posture = Math.max(0, e.posture - 12 * dt);

      const target = new THREE.Vector3();
      let speed = 0;
      let face: number | null = null;
      let flashing = 0.15;
      const toP = this.tmp.copy(pp).sub(e.position).setY(0);
      const dist = toP.length();
      const playerAlive = player.state !== 'dead';

      if (s.phase === 'wait' || s.phase === 'flash') {
        // Everyone holds still while the duel is called.
        if (e === s.captain) {
          face = Math.atan2(toP.x, toP.z);
          flashing = s.phase === 'flash' ? 1 : 0.15;
        }
        e.velocity.set(0, 0, 0);
        e.animate(dt, flashing);
        e.updateBars(camera);
        continue;
      }

      switch (e.state) {
        case 'dead':
          if (e.stateTime > 4) e.root.visible = false;
          break;
        case 'staggered':
          flashing = 0;
          if (e.stateTime >= STAGGER_TIME) {
            e.posture = 0;
            e.enter(playerAlive ? 'combat' : 'patrol');
          }
          break;
        case 'patrol':
        case 'investigate': {
          if (playerAlive && this.sees(e, toP, dist, player)) {
            e.aggro = true;
            e.foe = null;
            e.enter('combat');
            this.alert(e, pp);
            break;
          }
          // Rival patrols that cross paths fall on each other.
          const rival = this.nearestFoe(e, e.a.sight);
          if (rival) {
            e.foe = rival;
            e.enter('combat');
            this.alert(e, rival.position);
            break;
          }
          const goal = e.state === 'investigate' ? e.lastSeen : e.currentWaypoint();
          const d = goal.distanceTo(e.position);
          // Blocked by a wall with no way round: give up on this waypoint.
          if (d > 0.6 && e.goalDist - d < e.a.walk * dt * 0.25) e.stuck += dt;
          else e.stuck = 0;
          e.goalDist = d;
          if (e.stuck > 2.5) {
            e.stuck = 0;
            if (e.state === 'investigate') e.enter('patrol');
            else if (e.patrol.length > 1) e.nextWaypoint();
          }
          if (d < 0.6) {
            if (e.state === 'investigate') {
              if (e.stateTime > 4) e.enter('patrol');
            } else if (e.patrol.length > 1) e.nextWaypoint();
          } else {
            target.copy(goal).sub(e.position).setY(0).normalize();
            speed = e.a.walk;
          }
          // The captain stands guard facing the plaza.
          if (e.kind === 'captain' && d < 0.6) face = 0;
          break;
        }
        case 'combat': {
          const chase = playerAlive && e.aggro && dist <= 30 && (e.grudge === 'player' || e.standing === 'hostile' || (e.standing === 'wary' && dist <= e.a.near * 1.5));
          const foe = this.chooseFoe(e, dist, chase);
          e.foe = foe;
          if (!foe && !chase) {
            e.enter(playerAlive && e.aggro ? 'investigate' : 'patrol');
            break;
          }
          const toT = foe ? this.tmp2.copy(foe.position).sub(e.position).setY(0) : toP;
          const tDist = toT.length();
          if (!foe) e.lastSeen.copy(pp);
          face = Math.atan2(toT.x, toT.z);
          const want = e.a.range * 0.8;
          if (e.flinch > 0 || e.overloaded > 0) break;
          if (tDist > want) {
            target.copy(toT).normalize();
            speed = e.a.run;
          } else {
            // Circle the target while waiting for an opening.
            target.set(toT.z, 0, -toT.x).normalize().multiplyScalar(e.strafe * 0.4);
            if (tDist < want * 0.6) target.addScaledVector(toT.clone().normalize(), -0.6);
            speed = e.a.walk;
            // One blade at a time: while another is already winding up at the
            // hero, the rest circle and wait their turn.
            if (e.cooldown <= 0 && !foe && this.list.some((o) => o !== e && o.alive && o.state === 'telegraph' && o.foe === null)) {
              e.cooldown = 0.35 + Math.random() * 0.4;
            }
            if (e.cooldown <= 0) {
              e.chooseAttack();
              e.enter('telegraph');
              e.windowCued = false;
              if (!foe || dist < 22) this.hooks.onTell(e);
            }
          }
          break;
        }
        case 'telegraph': {
          const windup = e.slam ? SLAM_WINDUP : e.a.windup;
          const foe = e.foe && e.foe.alive ? e.foe : null;
          const toT = foe ? this.tmp2.copy(foe.position).sub(e.position).setY(0) : toP;
          // Track the target early in the windup, then commit.
          if (e.stateTime < windup * 0.5) face = Math.atan2(toT.x, toT.z);
          // The eye builds through the windup, then holds full bright for
          // exactly the parry window: press K when it goes solid.
          const win = STANCES[player.stance].parry;
          const left = windup - e.stateTime;
          if (e.feint && left <= win + FEINT_LEAD) {
            // A feint: the arm drops before the eye goes solid. Parry now and you're open.
            e.feint = false;
            e.enter('combat');
            e.cooldown = 0.3;
            break;
          }
          if (left <= win && !foe) {
            flashing = 1.2;
            if (!e.windowCued) {
              e.windowCued = true;
              this.hooks.onWindow(e);
            }
          } else flashing = 0.2 + 0.35 * (e.stateTime / windup) * (0.6 + 0.4 * Math.abs(Math.sin(e.stateTime * 10)));
          const slamAt = this.tmp.set(Math.sin(e.facing), 0, Math.cos(e.facing)).multiplyScalar(2).add(e.position);
          if (e.slam) this.slamTelegraph.show(slamAt, e.stateTime / windup, time);
          if (e.stateTime >= windup) {
            if (foe) this.resolveVsRival(e, foe);
            else if (e.foe === null) this.resolveAttack(e, player, slamAt.clone());
            if (e.slam) this.slamTelegraph.hide();
            e.cooldown = e.a.cooldown[0] + Math.random() * (e.a.cooldown[1] - e.a.cooldown[0]);
            if (e.state === 'telegraph') e.enter('combat');
            e.strafe = Math.random() < 0.5 ? 1 : -1;
          }
          break;
        }
      }
      if (e.kind === 'captain' && e.state !== 'telegraph') this.slamTelegraph.hide();

      // Move, then push out of the world, the player and each other.
      target.multiplyScalar(speed);
      e.velocity.lerp(target, 1 - Math.exp(-dt * 8));
      if (e.alive) {
        e.position.addScaledVector(e.velocity, dt);
        pushOut(e.position, e.a.radius, this.colliders);
        if (playerAlive) separate(pp, Player.RADIUS, e.position, e.a.radius, true);
      }
      if (face === null && Math.hypot(e.velocity.x, e.velocity.z) > 0.3) face = Math.atan2(e.velocity.x, e.velocity.z);
      if (face !== null) {
        let d = face - e.root.rotation.y;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        e.root.rotation.y += d * (1 - Math.exp(-dt * 8));
      }
      e.animate(dt, flashing);
      e.updateBars(camera);
    }

    // Enemies don't stack.
    for (let i = 0; i < this.list.length; i++) {
      for (let j = i + 1; j < this.list.length; j++) {
        const a = this.list[i];
        const b = this.list[j];
        if (a.alive && b.alive) separate(a.position, a.a.radius, b.position, b.a.radius);
      }
    }
    // The player can be shoved into a wall by an enemy: resolve the world again.
    pushOut(pp, Player.RADIUS, this.colliders);
  }

  /** View cone plus all-round awareness; noisy players (sprint, attacks) are heard further. */
  private sees(e: Enemy, toP: THREE.Vector3, dist: number, player: Player) {
    if (e.grudge !== 'player' && e.standing === 'ally') return false;
    if (dist <= e.a.near) return true;
    if (e.grudge !== 'player' && e.standing === 'wary') return false;
    const loud = player.state === 'attack' || Math.hypot(player.velocity.x, player.velocity.z) > 8;
    if (dist > e.a.sight) {
      if (loud && dist < e.a.sight * 1.4 && e.kind !== 'captain') {
        e.lastSeen.copy(player.root.position);
        if (e.state === 'patrol') e.enter('investigate');
      }
      return false;
    }
    let a = Math.atan2(toP.x, toP.z) - e.facing;
    a = Math.atan2(Math.sin(a), Math.cos(a));
    return Math.abs(a) < deg(65) || (loud && e.kind !== 'captain');
  }

  /** Pulls nearby patrollers of the same side into the fight. */
  private alert(from: Enemy, at: THREE.Vector3) {
    for (const e of this.list) {
      if (e === from || e.kind === 'captain' || e.state !== 'patrol' || e.faction !== from.faction) continue;
      if (e.position.distanceTo(from.position) < 12) {
        e.lastSeen.copy(at);
        e.enter('investigate');
      }
    }
  }

  /** A rival's blow: no parries between fighters, just damage and posture. */
  private resolveVsRival(e: Enemy, foe: Enemy) {
    if (!inArc(e.position, e.facing, e.a.arc, e.a.range, foe.position, foe.a.radius)) return;
    const away = this.tmp2.copy(foe.position).sub(e.position).setY(0).normalize().multiplyScalar(4);
    foe.struck(e, e.a.damage * NPC_DAMAGE, away);
  }

  /** The spark rig bursts: the scavenger is stunned and everyone close is shocked. */
  private overload(e: Enemy) {
    e.overloaded = 2.4;
    e.posture = e.a.posture;
    e.enter('staggered');
    for (const o of this.list) {
      if (o === e || !o.alive || o.position.distanceTo(e.position) > OVERLOAD_RADIUS) continue;
      const away = this.tmp2.copy(o.position).sub(e.position).setY(0).normalize().multiplyScalar(6);
      o.struck(e, OVERLOAD_DAMAGE, away);
      // The hero's parry caused it: he gets the credit.
      o.grudge = 'player';
      if (!o.alive) o.killedBy = 'player';
    }
    e.hp = Math.max(1, e.hp - OVERLOAD_DAMAGE * 0.5);
    this.hooks.onOverload?.(e.position.clone().setY(2.2));
  }

  private resolveAttack(e: Enemy, player: Player, slamAt: THREE.Vector3) {
    const pp = player.root.position;
    if (e.sand) {
      // Sand to the eyes: a wide short cone, dodged only by dashing.
      if (player.state === 'dash' || player.state === 'dead') return;
      if (inArc(e.position, e.facing, SAND_ARC, SAND_RANGE, pp, Player.RADIUS)) this.hooks.onBlind?.(pp.clone());
      return;
    }
    if (e.slam) {
      if (pp.distanceTo(slamAt) > SLAM_RADIUS + Player.RADIUS) return;
      if (player.takeHit(SLAM_DAMAGE, slamAt, true) === 'hit') this.hooks.onPlayerHurt(pp.clone(), true);
      return;
    }
    if (!inArc(e.position, e.facing, e.a.arc, e.a.range, pp, Player.RADIUS)) return;
    const r = player.takeHit(e.a.damage, e.position);
    if (r === 'hit') this.hooks.onPlayerHurt(pp.clone(), false);
    if (e.a.special === 'hook' && (r === 'hit' || r === 'blocked')) {
      // The harpoon line reels the hero in.
      const pull = this.tmp2.copy(e.position).sub(pp).setY(0);
      const d = pull.length();
      // It replaces the knockback: a hooked hero is yanked in, not shoved off.
      if (d > 1.8) player.velocity.copy(pull.normalize().multiplyScalar(Math.min(14, (d - 1.2) * 5)));
    }
    if (r === 'blocked') this.hooks.onBlock(player.bladeTip.getWorldPosition(new THREE.Vector3()));
    if (r === 'parried') {
      // A parry hurts their posture; the talking drum is built for it.
      const pr = player.stance === 'talking_drum' ? 0.45 : 0.25;
      e.posture += e.a.posture * pr;
      if (e.posture >= e.a.posture) {
        e.posture = e.a.posture;
        e.enter('staggered');
      }
      e.sinceHit = 0;
      this.hooks.onParry(player.bladeTip.getWorldPosition(new THREE.Vector3()));
      if (e.a.special === 'overload' && e.alive) this.overload(e);
    }
  }

  /** The player's swing: every living enemy in the arc takes it. Returns hits landed. */
  applySwing(sw: Swing, player: Player) {
    let hits = 0;
    for (const e of this.list) {
      if (!e.alive) continue;
      if (!inArc(sw.origin, sw.facing, sw.arc, sw.range, e.position, e.a.radius)) continue;
      const posture = sw.stance === 'kora' ? sw.posture * e.a.koraPosture : sw.posture;
      const away = this.tmp.copy(e.position).sub(sw.origin).setY(0).normalize();
      const heavy = sw.damage >= 16 || sw.counter || !!sw.move;
      const hp0 = e.hp;
      const wasStaggered = e.state === 'staggered';
      const killed = e.hit(sw.damage, posture, away.clone().multiplyScalar(heavy ? 7 : 4));
      // Sparks where the blade meets them: on their near side, at chest height.
      const at = e.position.clone().addScaledVector(away, -e.a.radius * 0.8).setY(1.6);
      this.hooks.onEnemyHit(at, heavy, killed, hp0 - e.hp, !wasStaggered && e.state === 'staggered');
      hits++;
    }
    if (hits) player.nyama = Math.min(100, player.nyama + 5 * hits);
    return hits;
  }

  /** Brings everyone back (used on player respawn). */
  reset() {
    for (const e of this.list) {
      e.hp = e.a.hp;
      e.posture = 0;
      e.root.visible = true;
      e.position.copy(e.home);
      e.velocity.set(0, 0, 0);
      e.foe = null;
      e.grudge = null;
      e.killedBy = null;
      e.heroContact = e.struckUnprovoked = false;
      e.rivalAtFirstBlow = null;
      e.overloaded = 0;
      e.feint = e.sand = false;
      e.enter('patrol');
    }
    this.standoff = { phase: 'none', t: 0, delay: 0, captain: null, result: '' };
    this.slamTelegraph.hide();
  }
}
