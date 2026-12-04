import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { shared } from './sceneMaterial';
import { MAT, ROWS, ROW_NAMES, ATLAS_COLS, rowIndex, buildGlyphAtlas, type RowName } from './glyphs';

/** Default character cell size in CSS pixels (each quality tier sets its own). */
export const CELL_W = 5;
export const CELL_H = 7;

// Material ids run to 27: the uniform arrays must cover every one.
const MAX_MATS = 32;
const MAX_FIRES = 8;

interface Look {
  row: RowName;
  dark: string;
  light: string;
}

/** Brahima's palette: high-contrast night and desert colours on near-black. */
export const PALETTE = {
  background: '#08080A',
  ochre: '#C88A3B',
  terracotta: '#A64B2A',
  boneWhite: '#E6DFD3',
  deepIndigo: '#1C2951',
  slate: '#3A4F7A',
  lanternAmber: '#FF9E3D',
  signalGreen: '#4B9560',
  astralGold: '#F2C94C',
} as const;

const P = PALETTE;

/** One glyph set and one colour ramp (shadow to lit) per material. */
const LOOKS: Record<number, Look> = {
  [MAT.ground]: { row: 'ground', dark: '#0B0E18', light: P.terracotta },
  [MAT.grass]: { row: 'grass', dark: '#141B30', light: P.signalGreen },
  [MAT.cloth]: { row: 'cloth', dark: P.deepIndigo, light: P.boneWhite },
  [MAT.skin]: { row: 'skin', dark: P.deepIndigo, light: P.ochre },
  [MAT.banco]: { row: 'banco', dark: P.deepIndigo, light: P.ochre },
  [MAT.wood]: { row: 'wood', dark: P.deepIndigo, light: P.terracotta },
  [MAT.glow]: { row: 'glow', dark: P.terracotta, light: P.lanternAmber },
  [MAT.dust]: { row: 'dust', dark: P.slate, light: P.ochre },
  [MAT.accent]: { row: 'cloth', dark: P.terracotta, light: P.astralGold },
  [MAT.leaves]: { row: 'leaves', dark: P.deepIndigo, light: P.signalGreen },
  [MAT.straw]: { row: 'straw', dark: P.terracotta, light: P.astralGold },
  [MAT.water]: { row: 'water', dark: '#060A12', light: P.boneWhite },
  [MAT.vfx]: { row: 'vfx', dark: P.terracotta, light: P.astralGold },
  // Enemies: cold slate armour for the Collaborators, rust for the bandits.
  [MAT.iron]: { row: 'iron', dark: P.deepIndigo, light: '#8E9AB5' },
  [MAT.rags]: { row: 'rags', dark: '#141B30', light: P.terracotta },
  // Terrain biomes: ochre dunes, dark river mud, pale bank terraces.
  [MAT.sand]: { row: 'sand', dark: '#0B0E18', light: P.ochre },
  [MAT.mud]: { row: 'mud', dark: '#0B0E18', light: '#9A5230' },
  [MAT.bank]: { row: 'bank', dark: '#0B0E18', light: '#B9A98C' },
  // Footpaths: the palest ground, so the network reads from a distance.
  [MAT.path]: { row: 'path', dark: '#0B0E18', light: '#E0CFA6' },
  // Freeman's Coast: oyster-shell tabby, weathered timber, haint blue, grey moss.
  [MAT.tabby]: { row: 'tabby', dark: P.deepIndigo, light: '#E8E0CF' },
  [MAT.timber]: { row: 'timber', dark: P.deepIndigo, light: '#A8977A' },
  [MAT.haint]: { row: 'haint', dark: P.deepIndigo, light: '#86BCD0' },
  [MAT.moss]: { row: 'moss', dark: '#141B30', light: '#9AA88A' },
  // The other peoples: granite grey, coral-lime white, and a sparing red.
  [MAT.stone]: { row: 'stone', dark: P.deepIndigo, light: '#D2C9B6' },
  [MAT.coral]: { row: 'coral', dark: P.deepIndigo, light: '#EFE8DA' },
  [MAT.paint]: { row: 'paint', dark: '#3A1410', light: '#B8322A' },
  // Strike sparks and pillars: the one strong red, for the moment a blow lands.
  [MAT.strike]: { row: 'strike', dark: '#5A1A14', light: '#FF5A45' },
};

/**
 * Palette anchors for the hue lock. The background near-black is left out:
 * a glyph snapped to it would vanish into the background.
 */
const PAL_ANCHORS = [P.ochre, P.terracotta, P.boneWhite, P.deepIndigo, P.slate, P.lanternAmber, P.signalGreen, P.astralGold];
const PAL_N = PAL_ANCHORS.length;

/** OKLab coordinates of a display hex colour. */
export function oklabOf(hex: string): [number, number, number] {
  const c = new THREE.Color(hex);
  const lin = [c.r, c.g, c.b].map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const [r, g, b] = lin;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const fragment = /* glsl */ `
uniform sampler2D uScene;
// Coloured lamp irradiance (scene buffer 1).
uniform sampler2D uLight;
// Palette anchors (display colours) and their OKLab coordinates.
uniform vec3 uPal[${PAL_N}];
uniform vec3 uPalLab[${PAL_N}];
// 0..1: how strongly hues lock onto the palette.
uniform float uSnap;
// Drained-zone ash tint and strength.
uniform vec3 uAsh;
uniform vec3 uIndigo;
uniform float uDrain;
uniform sampler2D uDepth;
uniform sampler2D uReflect;
uniform sampler2D uAtlas;
uniform vec2 uGrid;
uniform vec2 uCell;
uniform float uAtlasRows;
uniform float uTime;
uniform float uNear;
uniform float uFar;
uniform float uRow[${MAX_MATS}];
uniform float uCount[${MAX_MATS}];
uniform vec3 uDark[${MAX_MATS}];
uniform vec3 uRamp[${MAX_MATS}];
uniform vec3 uWarm;
uniform vec3 uBg;
uniform vec3 uStar;
uniform float uMotifRow;
uniform float uStarRow;
uniform float uEdgeRow;
uniform float uGlow;
// Fire halos: xy = screen cell, z = radius in cells, w = strength.
uniform vec4 uFires[${MAX_FIRES}];
uniform vec3 uFireCol;
// Depth beyond which Sobel strokes are skipped (95 at the default zoom).
uniform float uEdgeFar;
// 0..1: parry glitch (band tears and scrambled glyphs) for a couple of frames.
uniform float uGlitch;
// 1 = a one-cell dark outline around fighters, so they lift off busy ground.
uniform float uHalo;
// 0..1: how much of each cell's own colour is laid behind its glyph, so
// shapes read as lit masses and not as letters floating on black.
uniform float uFill;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

int matOf(vec4 s) { return int(s.g * 255.0 + 0.5); }

// Small detail parts (toron beams) are flagged with extra = 1 on wood. They
// stay out of the Sobel mask so they don't fizz with strokes and carves.
bool detailTexel(vec4 t) { return matOf(t) == ${MAT.wood} && t.b > 0.9; }
bool nearDetail(vec2 cell) {
  vec2 res = uGrid * 2.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 b = (cell + vec2(float(x), float(y))) * 2.0;
      if (detailTexel(texture2D(uScene, (b + 0.5) / res)) || detailTexel(texture2D(uScene, (b + 1.5) / res))) return true;
    }
  }
  return false;
}

bool isActor(int m) {
  return m == ${MAT.cloth} || m == ${MAT.skin} || m == ${MAT.straw} || m == ${MAT.accent} || m == ${MAT.iron} || m == ${MAT.rags};
}

// The material at the centre of a cell (one read: enough to find a fighter's edge).
int matAt(vec2 cell) {
  return matOf(texture2D(uScene, (cell * 2.0 + 1.0) / (uGrid * 2.0)));
}

bool isTerrain(int m) {
  return m == ${MAT.ground} || m == ${MAT.sand} || m == ${MAT.mud} || m == ${MAT.bank} || m == ${MAT.path};
}

// Which material wins a 2x2 block: emissive > hero > props > grass > ground and sky.
float priorityOf(int m) {
  if (m == ${MAT.glow} || m == ${MAT.vfx} || m == ${MAT.strike}) return 4.0;
  if (m == ${MAT.cloth} || m == ${MAT.skin} || m == ${MAT.straw} || m == ${MAT.accent} || m == ${MAT.iron} || m == ${MAT.rags}) return 3.0;
  if (m == ${MAT.banco} || m == ${MAT.wood} || m == ${MAT.leaves} || m == ${MAT.water} || m == ${MAT.tabby} || m == ${MAT.timber} || m == ${MAT.haint} || m == ${MAT.moss} || m == ${MAT.stone} || m == ${MAT.coral} || m == ${MAT.paint}) return 2.0;
  if (m == ${MAT.grass}) return 1.5;
  return 1.0;
}

// The scene buffer is 2x the cell grid. Resolve each 2x2 block to one cell so
// thin shapes (the blade, ring dashes) never fall between samples.
vec4 sampleCell(vec2 cell) {
  vec2 res = uGrid * 2.0;
  vec2 base = cell * 2.0;
  vec4 s0 = texture2D(uScene, (base + vec2(0.5, 0.5)) / res);
  vec4 s1 = texture2D(uScene, (base + vec2(1.5, 0.5)) / res);
  vec4 s2 = texture2D(uScene, (base + vec2(0.5, 1.5)) / res);
  vec4 s3 = texture2D(uScene, (base + vec2(1.5, 1.5)) / res);
  vec4 best = s0;
  float bp = priorityOf(matOf(s0));
  float p1 = priorityOf(matOf(s1));
  if (p1 > bp) { best = s1; bp = p1; }
  float p2 = priorityOf(matOf(s2));
  if (p2 > bp) { best = s2; bp = p2; }
  float p3 = priorityOf(matOf(s3));
  if (p3 > bp) { best = s3; bp = p3; }
  float avgLum = (s0.r + s1.r + s2.r + s3.r) * 0.25;
  float avgWarm = (s0.a + s1.a + s2.a + s3.a) * 0.25;
  // Emissive and hero cells keep their peak brightness so they stay crisp.
  float lum = bp >= 3.0 ? max(best.r, avgLum) : mix(avgLum, best.r, 0.5);
  return vec4(lum, best.g, best.b, max(best.a, avgWarm));
}

// Light buffer over the cell's 2x2 block (light is smooth, so an average is
// fine): rgb = coloured irradiance, a = extraction drain.
vec4 lightAt(vec2 cell) {
  vec2 res = uGrid * 2.0;
  vec2 base = cell * 2.0;
  return 0.25 * (texture2D(uLight, (base + vec2(0.5, 0.5)) / res) + texture2D(uLight, (base + vec2(1.5, 0.5)) / res)
    + texture2D(uLight, (base + vec2(0.5, 1.5)) / res) + texture2D(uLight, (base + vec2(1.5, 1.5)) / res));
}

// sRGB display values <-> linear, and linear <-> OKLab (Bjorn Ottosson).
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSrgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 oklab(vec3 c) {
  vec3 lms = mat3(0.4122214708, 0.2119034982, 0.0883024619,
                  0.5363325363, 0.6806995451, 0.2817188376,
                  0.0514459929, 0.1073969566, 0.6299787005) * c;
  lms = pow(max(lms, vec3(0.0)), vec3(1.0 / 3.0));
  return mat3(0.2104542553, 1.9779984951, 0.0259040371,
              0.7936177850, -2.4285922050, 0.7827717662,
              -0.0040720468, 0.4505937099, -0.8086757660) * lms;
}
vec3 fromOklab(vec3 lab) {
  vec3 lms = mat3(1.0, 1.0, 1.0,
                  0.3963377774, -0.1055613458, -0.0894841775,
                  0.2158037573, -0.0638541728, -1.2914855480) * lab;
  lms = lms * lms * lms;
  return mat3(4.0767416621, -1.2684380046, -0.0041960863,
              -3.3077115913, 2.6097574011, -0.7034186147,
              0.2309699292, -0.3413193965, 1.7076147010) * lms;
}

// Weighted OKLab palette lock: find the nearest anchor (chroma weighted
// 1.35x over lightness), take its hue and chroma, keep this cell's own
// lightness so glyph values still read. Chroma eases off below the
// anchor's lightness so dark cells don't go neon.
vec3 snapPalette(vec3 c) {
  vec3 lab = oklab(toLinear(clamp(c, 0.0, 1.0)));
  float best = 1e9;
  vec3 pick = lab;
  for (int i = 0; i < ${PAL_N}; i++) {
    vec3 d = lab - uPalLab[i];
    float dist = d.x * d.x + 1.8225 * (d.y * d.y + d.z * d.z);
    if (dist < best) { best = dist; pick = uPalLab[i]; }
  }
  float k = clamp(lab.x / max(pick.x, 0.05), 0.35, 1.0);
  vec3 outLab = vec3(lab.x, pick.yz * k);
  vec3 snapped = clamp(toSrgb(max(fromOklab(outLab), vec3(0.0))), 0.0, 1.0);
  // Near-black, near-grey cells have no stable hue: leave them alone, or
  // neighbouring cells flicker between unrelated anchors.
  float w = smoothstep(0.02, 0.07, length(lab.yz)) * smoothstep(0.12, 0.25, lab.x);
  return mix(c, snapped, w);
}

float depthAt(vec2 cell) {
  float z = texture2D(uDepth, (cell * 2.0 + 0.5) / (uGrid * 2.0)).r * 2.0 - 1.0;
  return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear));
}

void main() {
  vec2 cell = floor(gl_FragCoord.xy / uCell);
  vec2 local = fract(gl_FragCoord.xy / uCell);
  if (uGlitch > 0.0) {
    // Tear horizontal bands sideways by a few cells.
    float band = floor(cell.y / 3.0);
    float h = hash(vec2(band, floor(uTime * 60.0)));
    if (h < 0.45) cell.x += floor((h - 0.22) * 24.0 * uGlitch);
  }
  vec4 s = sampleCell(cell);
  int mat = matOf(s);

  float row = 0.0;
  float idx = 0.0;
  vec3 col = uBg;
  // The colour laid behind the glyph, and whether this cell is an outline
  // (a carve or a fighter's halo), which stays black.
  vec3 under = vec3(0.0);
  bool outline = false;
  float r = hash(cell);

  if (mat == 0) {
    // Sky: a sparse, slowly twinkling star field.
    if (r > 0.985 && cell.y > uGrid.y * 0.45) {
      row = uStarRow;
      idx = r > 0.996 ? 3.0 : (fract(r * 91.0 + uTime * 0.2) > 0.5 ? 1.0 : 2.0);
      col = uStar;
    }
  } else {
    float lum = s.r;
    // Colour source: this cell's material, or the reflected one on water.
    int cm = mat;
    float clum = lum;
    float cwarm = s.a;
    float dim = 1.0;
    row = uRow[mat];
    float count = uCount[mat];
    idx = floor(lum * (count - 1.0) + 0.5);
    if (lum > 0.06) idx = max(idx, 1.0);
    // Negative space: unlit open ground is mostly empty cells and dots, so
    // massing reads against it; lamp light brings the full ramp back.
    // Moonlit dune faces and bank terraces keep their full ramp so the dune
    // shapes and the river's edge read. Footpaths are only lightly thinned,
    // so the way between villages shows at night as a pebbled band.
    bool keep = (mat == ${MAT.sand} || mat == ${MAT.bank}) && lum > 0.3;
    bool path = mat == ${MAT.path};
    if (isTerrain(mat) && s.b <= 0.5 && !keep) {
      float gap = path ? 0.15 : (s.a < 0.25 ? 0.35 : 0.2);
      if (hash(cell * 0.73 + 3.1) < gap) idx = 0.0;
      else idx = min(idx, path ? 3.0 : (s.a < 0.5 ? 2.0 : 3.0));
    }
    // Flat walls and beams lean on the sparser end of their ramp; the dense
    // glyphs are kept for strongly lit faces.
    if (mat == ${MAT.banco} || mat == ${MAT.wood} || mat == ${MAT.tabby} || mat == ${MAT.timber} || mat == ${MAT.stone} || mat == ${MAT.coral}) idx = max(lum > 0.06 ? 1.0 : 0.0, floor(lum * (count - 1.0) * 0.8 + 0.5));

    if (mat == ${MAT.ground} && s.b > 0.5) {
      row = uMotifRow;
    } else if (mat == ${MAT.water}) {
      // Ripple arcs open toward the basin centre. Between them the water shows
      // the planar reflection, drawn with the reflected material's own glyphs
      // at reduced brightness, or a glint where nothing is reflected.
      if (s.b > 0.9) idx = 4.0;
      else if (s.b > 0.6) idx = 3.0;
      else if (s.b > 0.45) idx = 2.0; // river current streaks
      else {
        idx = lum > 0.3 ? 2.0 : (lum > 0.1 ? 1.0 : 0.0);
        vec2 ruv = (cell + 0.5) / uGrid + vec2(sin(uTime * 3.0 + cell.y * 0.6) * 0.004, 0.0);
        vec4 refl = texture2D(uReflect, ruv);
        int rm = matOf(refl);
        if (rm != 0 && rm != ${MAT.water}) {
          cm = rm;
          // Lift the reflection so inverted towers read, cooler and dimmer
          // than the real thing.
          clum = max(refl.r * 1.4, 0.35);
          cwarm = refl.a * 0.6;
          dim = 0.72;
          row = uRow[rm];
          idx = max(1.0, floor(clum * (uCount[rm] - 1.0) + 0.5));
        }
      }
    } else if (mat == ${MAT.grass}) {
      if (lum < 0.12) idx = 1.0;
      else if (r > 0.93) idx = 2.0;
      else idx = s.b < 0.43 ? 3.0 : (s.b > 0.57 ? 5.0 : 4.0);
    }

    // Sobel on linear depth: crisp strokes on silhouettes and tower edges,
    // drawn only on the nearer side of a depth step.
    // The far side of a step is carved to an empty cell: a dark outline that
    // separates overlapping walls and lifts the hero off the ground.
    bool strokes = mat != ${MAT.grass} && mat != ${MAT.dust} && !isTerrain(mat) && mat != ${MAT.water} && mat != ${MAT.vfx} && mat != ${MAT.strike} && mat != ${MAT.leaves};
    bool carves = mat != ${MAT.grass} && mat != ${MAT.dust} && mat != ${MAT.vfx} && mat != ${MAT.glow} && mat != ${MAT.strike};
    if (strokes || carves) {
      float d00 = depthAt(cell + vec2(-1.0, -1.0));
      float d10 = depthAt(cell + vec2(0.0, -1.0));
      float d20 = depthAt(cell + vec2(1.0, -1.0));
      float d01 = depthAt(cell + vec2(-1.0, 0.0));
      float d11 = depthAt(cell);
      float d21 = depthAt(cell + vec2(1.0, 0.0));
      float d02 = depthAt(cell + vec2(-1.0, 1.0));
      float d12 = depthAt(cell + vec2(0.0, 1.0));
      float d22 = depthAt(cell + vec2(1.0, 1.0));
      float gx = (d20 + 2.0 * d21 + d22) - (d00 + 2.0 * d01 + d02);
      float gy = (d02 + 2.0 * d12 + d22) - (d00 + 2.0 * d10 + d20);
      float avg = (d00 + d10 + d20 + d01 + d21 + d02 + d12 + d22) / 8.0;
      float mag = length(vec2(gx, gy)) / d11;
      // Far geometry (the horizon ring) is skipped so it doesn't fizz with strokes.
      bool strokeHit = strokes && mag > 0.35 && d11 <= avg && d11 < uEdgeFar;
      bool carveHit = !strokeHit && carves && mag > 0.5 && d11 > avg * 1.02 && d11 < uEdgeFar;
      if ((strokeHit || carveHit) && nearDetail(cell)) {
        strokeHit = false;
        carveHit = false;
      }
      if (strokeHit) {
        float a = atan(gy, gx) + 1.5707963;
        float o = mod(a + 0.3926991, 3.1415926);
        row = uEdgeRow;
        idx = 1.0 + floor(o / 0.7853982);
        lum = min(1.0, lum + 0.3);
      } else if (carveHit) {
        idx = 0.0;
        outline = true;
      }
    }

    // Fighter halo: background cells that touch a hero or enemy cell go
    // empty, so every figure is cut out of the ground by a dark outline.
    if (uHalo > 0.5 && !isActor(mat) && mat != ${MAT.glow} && mat != ${MAT.vfx} && mat != ${MAT.strike}) {
      float dSelf = depthAt(cell);
      for (int i = 0; i < 4; i++) {
        vec2 o = i == 0 ? vec2(1.0, 0.0) : i == 1 ? vec2(-1.0, 0.0) : i == 2 ? vec2(0.0, 1.0) : vec2(0.0, -1.0);
        if (isActor(matAt(cell + o)) && depthAt(cell + o) < dSelf) {
          idx = 0.0;
          outline = true;
          break;
        }
      }
    }

    if (cm == mat) clum = lum;
    col = mix(uDark[cm], uRamp[cm], clum);
    bool hero = cm == ${MAT.cloth} || cm == ${MAT.skin} || cm == ${MAT.straw};
    bool emits = cm == ${MAT.glow} || cm == ${MAT.vfx} || cm == ${MAT.strike};
    // Cold shadow base: unlit faces of terrain and architecture settle into
    // deep indigo, the complement the amber lamps play against.
    if (!hero && !emits) {
      float cold = (1.0 - smoothstep(0.15, 0.6, clum)) * (1.0 - smoothstep(0.2, 0.65, cwarm));
      col = mix(col, uIndigo * (0.9 + clum * 1.2), cold * 0.85);
    }
    // Lamp light tints toward the lamps' own colour (amber fire, gold
    // lanterns); reflections fall back to amber.
    vec4 lgt = lightAt(cell);
    vec3 hue = uWarm;
    if (cm == mat) {
      float m = max(max(lgt.r, lgt.g), lgt.b);
      if (m > 0.001) hue = lgt.rgb / m;
    }
    // The hero keeps his bone-white cloth under lamps so he never melts into
    // the lit plaza; everything else takes the full tint.
    col = mix(col, hue, clamp(cwarm * 0.85, 0.0, 0.92) * (hero ? 0.3 : emits && cm == ${MAT.strike} ? 0.0 : 1.0));
    col *= dim;
    // Drained zone: ash and slate. Only emissive glyphs (embers, the blade,
    // telegraphs) keep their colour.
    if (!emits) {
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      vec3 ash = mix(vec3(l * 1.1), uAsh * (l * 1.9), 0.4);
      col = mix(col, ash, lgt.a * uDrain);
    }
    if (uSnap > 0.0 && cm != ${MAT.strike}) col = mix(col, snapPalette(col), uSnap);
    // Under-layer: fighters and lit faces get the most, open ground a little.
    if (!outline) {
      float k = isActor(cm) ? 0.34 : isTerrain(cm) || cm == ${MAT.grass} ? 0.2 : emits ? 0.4 : 0.26;
      under = col * k * uFill;
    }
    // Emissive glyphs go above 1.0 so only they feed the bloom pass.
    if (emits) col *= uGlow;
  }

  if (uGlitch > 0.0 && idx > 0.0 && hash(cell * 1.37 + fract(uTime)) < 0.3 * uGlitch) {
    idx = 1.0 + floor(hash(cell + uTime * 7.0) * 6.0);
  }
  float mask = 0.0;
  if (idx > 0.0) {
    vec2 uv = vec2((idx + local.x) / ${ATLAS_COLS.toFixed(1)}, 1.0 - (row + 1.0 - local.y) / uAtlasRows);
    mask = texture2D(uAtlas, uv).a;
  }
  // Fire halo: a soft warm pool behind the glyphs, so a brazier glows without
  // its glyphs blowing out. Glyphs inside it lift a little too.
  float halo = 0.0;
  for (int i = 0; i < ${MAX_FIRES}; i++) {
    vec4 f = uFires[i];
    if (f.w <= 0.0) continue;
    vec2 d = (cell - f.xy) * vec2(1.0, 1.6);
    halo += f.w * exp(-dot(d, d) / (f.z * f.z));
  }
  halo = min(halo, 1.0);
  vec3 bg = max(uBg, under) + uFireCol * halo * 0.2;
  col *= 1.0 + halo * 0.35;
  gl_FragColor = vec4(mix(bg, col, mask), 1.0);
}
`;

/**
 * Renders the scene into a buffer with one pixel per character cell, then
 * draws a full-screen quad that turns each cell into a coloured glyph.
 */
export class AsciiRenderer {
  readonly target: THREE.WebGLRenderTarget;
  /** Planar reflection of the scene about the water level, one pixel per cell. */
  readonly reflectTarget: THREE.WebGLRenderTarget;
  private readonly quadScene = new THREE.Scene();
  private readonly quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material: THREE.ShaderMaterial;
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  /** World positions of fires that get a screen-space halo (the MAX_FIRES nearest the camera). */
  fires: THREE.Vector3[] = [];
  /** Halo radius in world units. */
  fireRadius = 2.6;
  private readonly _v = new THREE.Vector3();
  private readonly _d = new THREE.Vector3();
  /** Sobel strokes are skipped past this view depth; main.ts scales it with zoom. */
  edgeFar = 95;
  /** Frames left of the parry glitch; set to 2 on a successful parry. */
  glitchFrames = 0;
  /** 0..1 palette hue lock (P toggles it in main.ts). */
  snap = 1;
  cols = 1;
  rows = 1;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    // Two attachments: base (RGBA8) and coloured light (RGBA16F).
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      count: 2,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
      depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
    });
    this.target.textures[1].type = THREE.HalfFloatType;

    this.reflectTarget = new THREE.WebGLRenderTarget(1, 1, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
    });

    const rowArr = new Array(MAX_MATS).fill(0);
    const countArr = new Array(MAX_MATS).fill(1);
    const dark = Array.from({ length: MAX_MATS }, () => new THREE.Color(0, 0, 0));
    const light = Array.from({ length: MAX_MATS }, () => new THREE.Color(1, 1, 1));
    for (const [id, look] of Object.entries(LOOKS)) {
      const i = Number(id);
      rowArr[i] = rowIndex(look.row);
      countArr[i] = ROWS[look.row].length;
      dark[i] = new THREE.Color(look.dark);
      light[i] = new THREE.Color(look.light);
    }

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uScene: { value: this.target.texture },
        uDepth: { value: this.target.depthTexture },
        uReflect: { value: this.reflectTarget.texture },
        uAtlas: { value: null as THREE.Texture | null },
        uNear: { value: 0.1 },
        uFar: { value: 400 },
        uGrid: { value: new THREE.Vector2(1, 1) },
        uCell: { value: new THREE.Vector2(CELL_W, CELL_H) },
        uAtlasRows: { value: ROW_NAMES.length },
        uTime: { value: 0 },
        uRow: { value: rowArr },
        uCount: { value: countArr },
        uDark: { value: dark },
        uRamp: { value: light },
        uLight: { value: this.target.textures[1] },
        uPal: { value: PAL_ANCHORS.map((h) => new THREE.Color(h)) },
        uPalLab: { value: PAL_ANCHORS.map((h) => new THREE.Vector3(...oklabOf(h))) },
        uSnap: { value: 1 },
        uAsh: { value: new THREE.Color(P.slate) },
        uIndigo: { value: new THREE.Color(P.deepIndigo) },
        uDrain: { value: 0.85 },
        uWarm: { value: new THREE.Color(P.lanternAmber) },
        uBg: { value: new THREE.Color(P.background) },
        uStar: { value: new THREE.Color(P.slate).lerp(new THREE.Color(P.boneWhite), 0.4) },
        uMotifRow: { value: rowIndex('motif') },
        uStarRow: { value: rowIndex('stars') },
        uEdgeRow: { value: rowIndex('edges') },
        uGlow: { value: 2.2 },
        uFires: { value: Array.from({ length: MAX_FIRES }, () => new THREE.Vector4()) },
        uFireCol: { value: new THREE.Color(P.lanternAmber) },
        uEdgeFar: { value: 95 },
        uGlitch: { value: 0 },
        uHalo: { value: 1 },
        uFill: { value: 1 },
      },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: fragment,
      depthTest: false,
      depthWrite: false,
    });
    this.quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material));

    // Post-ASCII bloom: emissive glyphs bleed soft light over nearby cells.
    // Emissive glyphs are boosted to 2.2x: enough to cross the threshold,
    // gentle enough that braziers keep their glyphs instead of blowing out;
    // the threshold stays above bone white (luma ~0.88) so cloth stays crisp.
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(this.quadScene, this.quadCamera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.35, 0.9);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
  }

  /** Character cell size in CSS pixels; resize() applies it. */
  cell: [number, number] = [CELL_W, CELL_H];

  set halo(on: boolean) {
    this.material.uniforms.uHalo.value = on ? 1 : 0;
  }

  /** Post-ASCII bloom on or off (phones on a low quality tier turn it off). */
  set bloomOn(on: boolean) {
    this.bloom.enabled = on;
  }
  get bloomOn() {
    return this.bloom.enabled;
  }

  /** Recomputes the character grid for the drawing buffer size. */
  resize(width: number, height: number, pixelRatio: number) {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    const cw = Math.max(4, Math.round(this.cell[0] * pixelRatio));
    const ch = Math.max(6, Math.round(this.cell[1] * pixelRatio));
    this.cols = Math.ceil((width * pixelRatio) / cw);
    this.rows = Math.ceil((height * pixelRatio) / ch);
    this.target.setSize(this.cols * 2, this.rows * 2);
    this.reflectTarget.setSize(this.cols, this.rows);
    this.material.uniforms.uGrid.value.set(this.cols, this.rows);
    this.material.uniforms.uCell.value.set(cw, ch);
    // Rebuild the atlas at the exact device-pixel cell size.
    const old = this.material.uniforms.uAtlas.value as THREE.Texture | null;
    old?.dispose();
    this.material.uniforms.uAtlas.value = buildGlyphAtlas(cw, ch);
  }

  /**
   * noReflect: objects left out of the water reflection (the water itself and
   * anything lying on the ground plane, which would cover the reflection).
   */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, time: number, noReflect: THREE.Object3D[] = []) {
    this.material.uniforms.uTime.value = time;
    this.material.uniforms.uEdgeFar.value = this.edgeFar;
    this.material.uniforms.uSnap.value = this.snap;
    this.material.uniforms.uGlitch.value = this.glitchFrames > 0 ? 1 : 0;
    if (this.glitchFrames > 0) this.glitchFrames--;
    this.material.uniforms.uNear.value = camera.near;
    this.material.uniforms.uFar.value = camera.far;
    this.renderer.setClearColor(0x000000, 0);
    this.updateFires(camera, time);

    this.renderReflection(scene, camera, noReflect);

    this.renderer.setRenderTarget(this.target);
    this.renderer.clear();
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.composer.render();
  }

  /** Projects each fire to screen cells for the halo; flickers like the lamps. */
  private updateFires(camera: THREE.PerspectiveCamera, time: number) {
    const u = this.material.uniforms.uFires.value as THREE.Vector4[];
    const cellsPerUnit = this.rows / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    const near = this.fires
      .map((f, i) => ({ f, i, d: f.distanceToSquared(camera.position) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, MAX_FIRES);
    for (let slot = 0; slot < MAX_FIRES; slot++) {
      const v = u[slot];
      const f = near[slot]?.f;
      if (!f) {
        v.w = 0;
        continue;
      }
      // The flicker phase follows the fire (its index), not the slot.
      const i = near[slot].i;
      const dist = this._v.copy(f).sub(camera.position).dot(camera.getWorldDirection(this._d));
      this._v.copy(f).project(camera);
      if (dist <= camera.near || Math.abs(this._v.x) > 1.3 || Math.abs(this._v.y) > 1.3) {
        v.w = 0;
        continue;
      }
      const flick = 0.85 + 0.1 * Math.sin(time * 9.1 + i * 3.7) + 0.05 * Math.sin(time * 23.3 + i * 1.3);
      v.set(((this._v.x + 1) / 2) * this.cols, ((this._v.y + 1) / 2) * this.rows, (this.fireRadius * cellsPerUnit) / dist, flick);
    }
  }

  /**
   * Draws the scene mirrored about the water level from the real camera, so
   * the reflection lines up with the screen. Mirroring flips triangle winding,
   * so front-sided materials are drawn back-sided for this pass.
   */
  private renderReflection(scene: THREE.Scene, camera: THREE.Camera, noReflect: THREE.Object3D[]) {
    shared.uMirrorY.value = shared.uBasin.value.y;
    shared.uMirror.value = 1;
    const was = noReflect.map((o) => o.visible);
    noReflect.forEach((o) => (o.visible = false));
    const swapped: THREE.Material[] = [];
    scene.traverseVisible((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m && !Array.isArray(m) && m.side === THREE.FrontSide) {
        m.side = THREE.BackSide;
        swapped.push(m);
      }
    });
    this.renderer.setRenderTarget(this.reflectTarget);
    this.renderer.clear();
    this.renderer.render(scene, camera);
    swapped.forEach((m) => (m.side = THREE.FrontSide));
    noReflect.forEach((o, i) => (o.visible = was[i]));
    shared.uMirror.value = 0;
  }
}
