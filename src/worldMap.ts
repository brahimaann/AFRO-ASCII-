import * as THREE from 'three';
import type { Continent, SiteSpec } from './procgen/continent';
import type { Terrain } from './procgen/terrain';
import { CULTURES } from './procgen/cultures';

/**
 * The wanderer's map: a parchment-style ASCII chart of Alkebulan around the
 * hero, drawn from the same functions the world is built from. N opens it.
 *
 *   ~ sea   = river   . shore   " Wagadu-Manden savanna   ^ dunes
 *   ; Freeman's Coast marsh   n village   H port   X the outpost   @ you
 */
const COLS = 71;
const ROWS = 35;
/** Metres per map column; rows are taller, like the screen's character cells. */
const SX = 16;
const SZ = SX * (9 / 7);

const COLOURS: Record<string, string> = {
  '~': '#3A4F7A',
  '=': '#86BCD0',
  '.': '#B9A98C',
  '"': '#C88A3B',
  '^': '#E0B36A',
  ';': '#4B9560',
  n: '#FF9E3D',
  H: '#F2C94C',
  X: '#A64B2A',
  '@': '#E6DFD3',
  k: '#F2C94C',
  '!': '#4B9560',
  '*': '#FF9E3D',
};

/** Each people's map glyph in its first accent colour (the two first peoples keep their own). */
const GLYPH_COLOUR = new Map(Object.values(CULTURES).map((p) => [p.mapGlyph, p.accents[0]]));

export class WorldMap {
  readonly el: HTMLPreElement;
  /** Extra marks on the chart (the quest's keys and the Spire). */
  markers: () => { x: number; z: number; ch: string }[] = () => [];
  private nextDraw = 0;

  constructor(
    private readonly continent: Continent,
    private readonly terrain: Terrain,
  ) {
    this.el = document.createElement('pre');
    this.el.id = 'worldmap';
    this.el.hidden = true;
    document.body.appendChild(this.el);
  }

  get open() {
    return !this.el.hidden;
  }

  toggle() {
    this.el.hidden = !this.el.hidden;
    this.nextDraw = 0;
  }

  /** Redraws about twice a second while open. */
  update(t: number, hero: THREE.Vector3) {
    if (this.el.hidden || t < this.nextDraw) return;
    this.nextDraw = t + 0.5;
    this.el.innerHTML = this.render(hero);
  }

  /** The chart as text rows (also used by tests). */
  grid(hero: THREE.Vector3): string[] {
    const c = this.continent;
    const t = this.terrain;
    const rows: string[][] = [];
    for (let r = 0; r < ROWS; r++) {
      const row: string[] = [];
      for (let q = 0; q < COLS; q++) {
        const x = hero.x + (q - (COLS - 1) / 2) * SX;
        const z = hero.z + (r - (ROWS - 1) / 2) * SZ;
        const shore = c.region(x, z).shore;
        let ch: string;
        if (t.riverDist(x, z) < 6 && shore < 0) ch = '=';
        else if (c.isSea(x, z)) ch = '~';
        else if (shore > -18) ch = '.';
        else {
          const p = CULTURES[c.culture(x, z)];
          ch = t.biomeAt(x, z).sand > 0.5 && (p.id === 'wagadu-manden' || p.id === 'kel-tagelmust') ? '^' : p.mapGlyph;
        }
        row.push(ch);
      }
      rows.push(row);
    }
    const plot = (x: number, z: number, ch: string) => {
      const q = Math.round((x - hero.x) / SX + (COLS - 1) / 2);
      const r = Math.round((z - hero.z) / SZ + (ROWS - 1) / 2);
      if (q >= 0 && q < COLS && r >= 0 && r < ROWS) rows[r][q] = ch;
    };
    const reach = Math.hypot(COLS * SX, ROWS * SZ) / 2;
    const sites: SiteSpec[] = c.sitesNear(hero.x, hero.z, reach, (x, z) => t.riverDist(x, z));
    for (const s of sites) plot(s.x, s.z, s.kind === 'town' ? 'H' : 'n');
    plot(0, -10, 'X');
    for (const m of this.markers()) plot(m.x, m.z, m.ch);
    plot(hero.x, hero.z, '@');
    return rows.map((r) => r.join(''));
  }

  private render(hero: THREE.Vector3): string {
    const grid = this.grid(hero);
    const colour = (ch: string) => COLOURS[ch] ?? GLYPH_COLOUR.get(ch) ?? '#E6DFD3';
    const esc = (ch: string) => (ch === "'" ? '&#39;' : ch === '&' ? '&amp;' : ch);
    const lines = grid.map((line) => [...line].map((ch) => `<span style="color:${colour(ch)}">${esc(ch)}</span>`).join(''));
    const here = CULTURES[this.continent.culture(hero.x, hero.z)];
    const head = `ALKEBULAN &middot; SEED ${this.continent.seed} &middot; YOU STAND IN ${here.name.replace("'", '&#39;')}`;
    // The legend names only the peoples on the chart.
    const seen = new Set(grid.join(''));
    const peoples = Object.values(CULTURES)
      .filter((p) => seen.has(p.mapGlyph))
      .map((p) => `<span style="color:${colour(p.mapGlyph)}">${esc(p.mapGlyph)}</span> ${p.name.replace("'", '&#39;')}`);
    const legend = `~ sea  = river  . shore  ^ dunes  n village  H port  X outpost  * Solar Spire  k a key  ! a deed  @ you  &middot;  [N] close\n${peoples.join('   ')}`;
    return `${head}\n\n${lines.join('\n')}\n\n${legend}`;
  }
}
