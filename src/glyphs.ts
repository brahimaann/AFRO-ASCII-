import * as THREE from 'three';

/**
 * Material ids written into the scene buffer. The ASCII pass looks each id up
 * to find its glyph set (an atlas row) and its colour ramp.
 */
export const MAT = {
  sky: 0,
  ground: 1,
  grass: 2,
  cloth: 3,
  skin: 4,
  banco: 5,
  wood: 6,
  glow: 7,
  dust: 8,
  accent: 9,
  leaves: 10,
} as const;

/**
 * Glyph sets, one atlas row each, ordered dark to bright (index 0 is blank).
 * Every material draws with its own characters, as in the reference reels.
 */
export const ROWS = {
  ground: ' .,:;-=+',
  motif: ' .:=<>+#', // mudcloth-style diamonds on paths and plazas
  grass: " ,'\\|/", // picked by blade lean, not brightness
  cloth: ' .:szSZ#',
  skin: ' .-~=oO@',
  banco: ' .:=[]H#',
  wood: ' .:%&8B@',
  glow: ' .*oO@@@',
  dust: " .'`",
  stars: ' .+*',
} as const;

export type RowName = keyof typeof ROWS;
export const ROW_NAMES = Object.keys(ROWS) as RowName[];
export const ATLAS_COLS = 16;

export function rowIndex(name: RowName): number {
  return ROW_NAMES.indexOf(name);
}

/** Draws every glyph set into one white-on-transparent texture. */
export function buildGlyphAtlas(): THREE.CanvasTexture {
  const gw = 32;
  const gh = 48;
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_COLS * gw;
  canvas.height = ROW_NAMES.length * gh;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${Math.floor(gh * 0.78)}px "DejaVu Sans Mono", Menlo, Consolas, monospace`;
  ROW_NAMES.forEach((name, r) => {
    [...ROWS[name]].forEach((ch, c) => {
      ctx.fillText(ch, c * gw + gw / 2, r * gh + gh / 2 + 2);
    });
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}
