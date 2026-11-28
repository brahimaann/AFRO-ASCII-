import * as THREE from 'three';
import { MAT, ROWS, ROW_NAMES, ATLAS_COLS, rowIndex, buildGlyphAtlas, type RowName } from './glyphs';

/** Character cell size in CSS pixels. */
export const CELL_W = 8;
export const CELL_H = 13;

const MAX_MATS = 16;

interface Look {
  row: RowName;
  dark: string;
  light: string;
}

/** One glyph set and one colour ramp per material. */
const LOOKS: Record<number, Look> = {
  [MAT.ground]: { row: 'ground', dark: '#140f22', light: '#6a5480' },
  [MAT.grass]: { row: 'grass', dark: '#2a4a22', light: '#d8d27a' },
  [MAT.cloth]: { row: 'cloth', dark: '#1b2246', light: '#c9d4ff' },
  [MAT.skin]: { row: 'skin', dark: '#2a160c', light: '#c98a5a' },
  [MAT.banco]: { row: 'banco', dark: '#3a2414', light: '#f2c58c' },
  [MAT.wood]: { row: 'wood', dark: '#24150c', light: '#a27a52' },
  [MAT.glow]: { row: 'glow', dark: '#7a3a10', light: '#ffd27a' },
  [MAT.dust]: { row: 'dust', dark: '#5a4a3a', light: '#d9b98a' },
  [MAT.accent]: { row: 'cloth', dark: '#4a2a06', light: '#ffcf4a' },
  [MAT.leaves]: { row: 'wood', dark: '#0f2a22', light: '#5fb39a' },
};

const fragment = /* glsl */ `
uniform sampler2D uScene;
uniform sampler2D uAtlas;
uniform vec2 uGrid;
uniform vec2 uCell;
uniform float uAtlasRows;
uniform float uTime;
uniform float uRow[${MAX_MATS}];
uniform float uCount[${MAX_MATS}];
uniform vec3 uDark[${MAX_MATS}];
uniform vec3 uLight[${MAX_MATS}];
uniform vec3 uWarm;
uniform vec3 uBg;
uniform float uMotifRow;
uniform float uStarRow;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

vec4 sampleCell(vec2 cell) {
  return texture2D(uScene, (cell + 0.5) / uGrid);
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
      col = vec3(0.55, 0.6, 0.8);
    }
  } else {
    float lum = s.r;
    // Silhouette edges catch light, like the outlined rocks in the reels.
    int mL = matOf(sampleCell(cell + vec2(-1.0, 0.0)));
    int mR = matOf(sampleCell(cell + vec2(1.0, 0.0)));
    int mU = matOf(sampleCell(cell + vec2(0.0, 1.0)));
    if ((mL != mat || mR != mat || mU != mat) && mat != ${MAT.grass} && mat != ${MAT.dust}) {
      lum = min(1.0, lum + 0.22);
    }
    row = uRow[mat];
    float count = uCount[mat];
    idx = floor(lum * (count - 1.0) + 0.5);
    if (lum > 0.06) idx = max(idx, 1.0);

    if (mat == ${MAT.ground} && s.b > 0.5) {
      row = uMotifRow;
    } else if (mat == ${MAT.grass}) {
      if (lum < 0.2) idx = 1.0;
      else if (r > 0.93) idx = 2.0;
      else idx = s.b < 0.43 ? 3.0 : (s.b > 0.57 ? 5.0 : 4.0);
    }
    col = mix(uDark[mat], uLight[mat], lum);
    col = mix(col, uWarm, s.a * 0.45);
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
  cols = 1;
  rows = 1;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.target = new THREE.WebGLRenderTarget(1, 1, {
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
        uAtlas: { value: buildGlyphAtlas() },
        uGrid: { value: new THREE.Vector2(1, 1) },
        uCell: { value: new THREE.Vector2(CELL_W, CELL_H) },
        uAtlasRows: { value: ROW_NAMES.length },
        uTime: { value: 0 },
        uRow: { value: rowArr },
        uCount: { value: countArr },
        uDark: { value: dark },
        uLight: { value: light },
        uWarm: { value: new THREE.Color('#ff9a3c') },
        uBg: { value: new THREE.Color('#07060d') },
        uMotifRow: { value: rowIndex('motif') },
        uStarRow: { value: rowIndex('stars') },
      },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: fragment,
      depthTest: false,
      depthWrite: false,
    });
    this.quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material));
  }

  /** Recomputes the character grid for the drawing buffer size. */
  resize(width: number, height: number, pixelRatio: number) {
    const cw = CELL_W * pixelRatio;
    const ch = CELL_H * pixelRatio;
    this.cols = Math.ceil((width * pixelRatio) / cw);
    this.rows = Math.ceil((height * pixelRatio) / ch);
    this.target.setSize(this.cols, this.rows);
    this.material.uniforms.uGrid.value.set(this.cols, this.rows);
    this.material.uniforms.uCell.value.set(cw, ch);
  }

  render(scene: THREE.Scene, camera: THREE.Camera, time: number) {
    this.material.uniforms.uTime.value = time;
    this.renderer.setRenderTarget(this.target);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quadScene, this.quadCamera);
  }
}
