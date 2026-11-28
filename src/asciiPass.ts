import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { MAT, ROWS, ROW_NAMES, ATLAS_COLS, rowIndex, buildGlyphAtlas, type RowName } from './glyphs';

/** Character cell size in CSS pixels. */
export const CELL_W = 7;
export const CELL_H = 9;

const MAX_MATS = 16;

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
  [MAT.leaves]: { row: 'wood', dark: P.deepIndigo, light: P.signalGreen },
  [MAT.straw]: { row: 'straw', dark: P.terracotta, light: P.astralGold },
  [MAT.water]: { row: 'water', dark: '#060A12', light: P.boneWhite },
  [MAT.vfx]: { row: 'vfx', dark: P.terracotta, light: P.astralGold },
};

const fragment = /* glsl */ `
uniform sampler2D uScene;
uniform sampler2D uDepth;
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
uniform vec3 uLight[${MAX_MATS}];
uniform vec3 uWarm;
uniform vec3 uBg;
uniform vec3 uStar;
uniform float uMotifRow;
uniform float uStarRow;
uniform float uEdgeRow;
uniform float uGlow;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

vec4 sampleCell(vec2 cell) { return texture2D(uScene, (cell + 0.5) / uGrid); }

float depthAt(vec2 cell) {
  float z = texture2D(uDepth, (cell + 0.5) / uGrid).r * 2.0 - 1.0;
  return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear));
}

int matOf(vec4 s) { return int(s.g * 255.0 + 0.5); }

void main() {
  vec2 cell = floor(gl_FragCoord.xy / uCell);
  vec2 local = fract(gl_FragCoord.xy / uCell);
  vec4 s = sampleCell(cell);
  int mat = matOf(s);

  float row = 0.0;
  float idx = 0.0;
  vec3 col = uBg;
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
    row = uRow[mat];
    float count = uCount[mat];
    idx = floor(lum * (count - 1.0) + 0.5);
    if (lum > 0.06) idx = max(idx, 1.0);

    if (mat == ${MAT.ground} && s.b > 0.5) {
      row = uMotifRow;
    } else if (mat == ${MAT.water}) {
      // Ripple arcs open toward the basin centre; otherwise glints.
      if (s.b > 0.9) idx = 4.0;
      else if (s.b > 0.6) idx = 3.0;
      else idx = lum > 0.3 ? 2.0 : (lum > 0.1 ? 1.0 : 0.0);
    } else if (mat == ${MAT.grass}) {
      if (lum < 0.12) idx = 1.0;
      else if (r > 0.93) idx = 2.0;
      else idx = s.b < 0.43 ? 3.0 : (s.b > 0.57 ? 5.0 : 4.0);
    }

    // Sobel on linear depth: crisp strokes on silhouettes and tower edges,
    // drawn only on the nearer side of a depth step.
    if (mat != ${MAT.grass} && mat != ${MAT.dust} && mat != ${MAT.ground} && mat != ${MAT.water} && mat != ${MAT.vfx}) {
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
      if (mag > 0.35 && d11 <= avg) {
        float a = atan(gy, gx) + 1.5707963;
        float o = mod(a + 0.3926991, 3.1415926);
        row = uEdgeRow;
        idx = 1.0 + floor(o / 0.7853982);
        lum = min(1.0, lum + 0.3);
      }
    }

    col = mix(uDark[mat], uLight[mat], lum);
    col = mix(col, uWarm, s.a * 0.5);
    // Emissive glyphs go above 1.0 so only they feed the bloom pass.
    if (mat == ${MAT.glow} || mat == ${MAT.vfx}) col *= uGlow;
  }

  float mask = 0.0;
  if (idx > 0.0) {
    vec2 uv = vec2((idx + local.x) / ${ATLAS_COLS.toFixed(1)}, 1.0 - (row + 1.0 - local.y) / uAtlasRows);
    mask = texture2D(uAtlas, uv).a;
  }
  gl_FragColor = vec4(mix(uBg, col, mask), 1.0);
}
`;

/**
 * Renders the scene into a buffer with one pixel per character cell, then
 * draws a full-screen quad that turns each cell into a coloured glyph.
 */
export class AsciiRenderer {
  readonly target: THREE.WebGLRenderTarget;
  private readonly quadScene = new THREE.Scene();
  private readonly quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material: THREE.ShaderMaterial;
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  cols = 1;
  rows = 1;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
      depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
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
        uLight: { value: light },
        uWarm: { value: new THREE.Color(P.lanternAmber) },
        uBg: { value: new THREE.Color(P.background) },
        uStar: { value: new THREE.Color(P.slate).lerp(new THREE.Color(P.boneWhite), 0.4) },
        uMotifRow: { value: rowIndex('motif') },
        uStarRow: { value: rowIndex('stars') },
        uEdgeRow: { value: rowIndex('edges') },
        uGlow: { value: 2.4 },
      },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: fragment,
      depthTest: false,
      depthWrite: false,
    });
    this.quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material));

    // Post-ASCII bloom: emissive glyphs bleed soft light over nearby cells.
    // The threshold sits just under the boosted emissive colours, so bone-white
    // cloth and lit edges stay crisp.
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(this.quadScene, this.quadCamera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.4, 0.95);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
  }

  /** Recomputes the character grid for the drawing buffer size. */
  resize(width: number, height: number, pixelRatio: number) {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    const cw = Math.round(CELL_W * pixelRatio);
    const ch = Math.round(CELL_H * pixelRatio);
    this.cols = Math.ceil((width * pixelRatio) / cw);
    this.rows = Math.ceil((height * pixelRatio) / ch);
    this.target.setSize(this.cols, this.rows);
    this.material.uniforms.uGrid.value.set(this.cols, this.rows);
    this.material.uniforms.uCell.value.set(cw, ch);
    // Rebuild the atlas at the exact device-pixel cell size.
    const old = this.material.uniforms.uAtlas.value as THREE.Texture | null;
    old?.dispose();
    this.material.uniforms.uAtlas.value = buildGlyphAtlas(cw, ch);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, time: number) {
    this.material.uniforms.uTime.value = time;
    this.material.uniforms.uNear.value = camera.near;
    this.material.uniforms.uFar.value = camera.far;
    this.renderer.setRenderTarget(this.target);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.composer.render();
  }
}
