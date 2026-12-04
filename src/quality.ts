/**
 * Quality tiers, so phones keep a playable frame rate.
 *
 *   high  pixel ratio up to 2, bloom, 4x6 px characters, land streamed 150 m out (desktop)
 *   mid   pixel ratio up to 1.5, bloom, 5x7 px characters, 120 m (phones and tablets start here)
 *   low   pixel ratio 1, no bloom, 6x8 px characters, 95 m
 *
 * ?quality=high|mid|low pins a tier. Otherwise the game watches its own
 * frame time and steps down a tier when frames run long for a few seconds.
 * It never steps back up on its own, so the picture doesn't pulse.
 */

export type Tier = 'high' | 'mid' | 'low';

export interface TierSpec {
  pixelRatio: number;
  bloom: boolean;
  loadR: number;
  dropR: number;
  /** Character cell in CSS pixels: smaller cells, more characters on every figure. */
  cell: [number, number];
  /** Dark outline cells around fighters (four extra scene reads per cell). */
  halo: boolean;
}

export const TIERS: Record<Tier, TierSpec> = {
  high: { pixelRatio: 2, bloom: true, loadR: 150, dropR: 210, cell: [4, 6], halo: true },
  mid: { pixelRatio: 1.5, bloom: true, loadR: 120, dropR: 170, cell: [5, 7], halo: true },
  low: { pixelRatio: 1, bloom: false, loadR: 95, dropR: 140, cell: [6, 8], halo: false },
};

const ORDER: Tier[] = ['high', 'mid', 'low'];
/** Average frame time (s) above which the tier steps down: about 36 fps. */
const SLOW = 1 / 36;
/** Seconds of frames averaged before judging. */
const WINDOW = 3;

export class Quality {
  tier: Tier;
  readonly pinned: boolean;
  /** Called with the new tier whenever it changes. */
  onChange: (t: Tier, spec: TierSpec) => void = () => {};
  private sum = 0;
  private frames = 0;
  /** Seconds to wait before judging (start-up hitches and chunk builds). */
  private grace = 6;

  constructor(touch: boolean) {
    const q = new URLSearchParams(location.search).get('quality') as Tier | null;
    this.pinned = !!q && q in TIERS;
    this.tier = this.pinned ? q! : touch ? 'mid' : 'high';
  }

  get spec(): TierSpec {
    const spec = TIERS[this.tier];
    // ?cell=WxH overrides the character size (look-dev).
    const m = /^(\d+)x(\d+)$/.exec(new URLSearchParams(location.search).get('cell') ?? '');
    return m ? { ...spec, cell: [Number(m[1]), Number(m[2])] } : spec;
  }

  /** Feeds one frame's real duration; may step the tier down. */
  sample(dt: number) {
    if (this.pinned) return;
    if (this.grace > 0) {
      this.grace -= dt;
      return;
    }
    this.sum += dt;
    this.frames++;
    if (this.sum < WINDOW) return;
    const avg = this.sum / this.frames;
    this.sum = 0;
    this.frames = 0;
    const i = ORDER.indexOf(this.tier);
    if (avg > SLOW && i < ORDER.length - 1) this.set(ORDER[i + 1]);
  }

  set(t: Tier) {
    if (t === this.tier) return;
    this.tier = t;
    this.grace = 4;
    this.onChange(t, this.spec);
  }
}
