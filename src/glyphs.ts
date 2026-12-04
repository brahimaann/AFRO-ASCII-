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
  straw: 11,
  water: 12,
  vfx: 13,
  /** Iron Silence armour: Collaborator enforcers and captains. */
  iron: 14,
  /** Wrapped cloth and scavenged leather of Interregnum bandits. */
  rags: 15,
  /** Dune sand: the Harmattan Dune Sea beyond the outpost. */
  sand: 16,
  /** Dark wet earth along the river and in low hollows. */
  mud: 17,
  /** Pale packed sediment on the river terraces. */
  bank: 18,
  /** Trodden footpaths and village lanes. */
  path: 19,
  /** Freeman's Coast: tabby, the oyster-shell concrete of forts and seawalls. */
  tabby: 20,
  /** Freeman's Coast: weathered clapboard and pier timber. */
  timber: 21,
  /** Haint blue: porch ceilings and shutters on Freeman's Coast. */
  haint: 22,
  /** Grey moss hanging from the live oaks. */
  moss: 23,
  /** Dry-stone and carved rock: Kush-Dzimbabwe enclosures, Aksum stelae and rock churches. */
  stone: 24,
  /** Coral-lime: the stone towns of Uswahilini-Kaskazi. */
  coral: 25,
  /** Painted trim: adinkra bands, gingerbread fretwork, palace reliefs. Used sparingly (red). */
  paint: 26,
  /** Strike glyphs: the red sparks and pillars where a heavy blow lands. Emissive. */
  strike: 27,
} as const;

/**
 * Glyph sets, one atlas row each, ordered dark to bright (index 0 is blank).
 * Every material draws with its own characters, as in the reference reels.
 */
export const ROWS = {
  ground: ' .:-+~', // sparse: terrain stays in the low end of the ramp
  motif: ' .:=<>+#', // mudcloth-style diamonds on paths and plazas
  grass: " ,'\\|/", // picked by blade lean, not brightness
  cloth: ' .:/=%8#Z', // robes: strokes into dense weave
  skin: ' .-~=oO@',
  banco: ' .:=[]H#@',
  wood: ' .:%&8B@',
  leaves: ' .,:;*o0@', // baobab canopies
  glow: ' .*oO@@@',
  dust: " .'`",
  stars: ' .+*',
  straw: ' .-=+#W@', // woven Fulani hat
  water: ' .~()', // dark basin: glints and ripple arcs
  vfx: ' .:-*+~', // telegraph rings and embers
  iron: ' .:-=+#%@', // riveted armour plates
  rags: " .,;/%&#", // ragged wraps and scarves
  sand: ' .,-~=', // wind ripples on dune faces
  mud: ' .:;%&', // wet, clotted earth
  bank: ' ._-=:', // flat terrace strata
  path: ' .:oO', // packed earth and pebbles underfoot
  tabby: ' .:;o%#', // shell aggregate set in lime
  timber: ' .-=_#', // clapboard courses and pier planks
  haint: ' .:+=*', // painted porch ceilings and shutters
  moss: " .,;!|", // hanging grey moss
  stone: ' .:;=#%', // coursed dry-stone and carved granite
  coral: ' .,:+=#', // lime-washed coral rag
  paint: ' .:*x#', // painted bands and fretwork
  strike: " .'!|I#", // red strike sparks and pillars
  edges: ' -/|\\_', // silhouette strokes from the Sobel pass, by edge angle
} as const;

export type RowName = keyof typeof ROWS;
export const ROW_NAMES = Object.keys(ROWS) as RowName[];
export const ATLAS_COLS = 16;

export function rowIndex(name: RowName): number {
  return ROW_NAMES.indexOf(name);
}

/**
 * Draws every glyph set into one white-on-transparent texture, one atlas
 * cell per screen cell in device pixels, so glyphs are sampled pixel-exact.
 */
export function buildGlyphAtlas(gw: number, gh: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_COLS * gw;
  canvas.height = ROW_NAMES.length * gh;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${Math.round(Math.min(gh * 1.05, gw * 1.6))}px "DejaVu Sans Mono", Menlo, Consolas, monospace`;
  ROW_NAMES.forEach((name, r) => {
    [...ROWS[name]].forEach((ch, c) => {
      ctx.fillText(ch, c * gw + gw / 2, r * gh + gh / 2 + 0.5);
    });
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  return tex;
}
