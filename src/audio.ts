/**
 * Combat sound, synthesised with WebAudio (no sample files). Every cue is a
 * few oscillators or a burst of filtered noise with a short envelope:
 * - whoosh: a swing that cuts air (bandpassed noise sweeping up)
 * - hit / heavy / kill: a low thud with a bright click on top
 * - clang: a parry, metallic partials that ring briefly
 * - block: a dull knock, guard absorbed it
 * - hurt: the hero takes a hit
 * - tell: an enemy starts its windup (a talking-drum pitch bend)
 * - now: the parry window opens (a short bright tick)
 * The context starts on the first key or click (browsers require a gesture).
 */
export class CombatAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  muted = false;

  /** Call from a key or pointer handler. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    // A gentle compressor keeps stacked hits from clipping.
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 0.5;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
  }

  private ready() {
    return this.ctx && this.master && this.noise && !this.muted ? this.ctx : null;
  }

  private env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  private burst(type: BiquadFilterType, f0: number, f1: number, q: number, peak: number, decay: number, delay = 0) {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + decay);
    const g = ctx.createGain();
    this.env(g, t, peak, 0.004, decay);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t);
    src.stop(t + decay + 0.05);
  }

  private tone(type: OscillatorType, f0: number, f1: number, peak: number, decay: number, delay = 0) {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + decay);
    const g = ctx.createGain();
    this.env(g, t, peak, 0.003, decay);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + decay + 0.05);
  }

  /** A swing: heavier stances sound lower and longer. */
  whoosh(weight = 0.5) {
    this.burst('bandpass', 500 + 400 * (1 - weight), 2600 - 1000 * weight, 1.2, 0.35, 0.12 + 0.1 * weight);
  }

  /** A blade connecting. kill adds a ringing tail. */
  hit(heavy = false, kill = false) {
    this.tone('sine', heavy ? 140 : 190, 55, heavy ? 0.9 : 0.7, heavy ? 0.22 : 0.14);
    this.burst('highpass', 3000, 1500, 0.7, heavy ? 0.5 : 0.35, 0.05);
    this.burst('bandpass', 900, 300, 1.5, 0.4, 0.09);
    if (kill) this.tone('triangle', 660, 330, 0.25, 0.5, 0.03);
  }

  /** A clean parry: bright metal. */
  clang() {
    for (const [f, a] of [
      [1240, 0.35],
      [1870, 0.25],
      [2630, 0.18],
      [3310, 0.12],
    ] as const) this.tone('triangle', f, f * 0.985, a, 0.45);
    this.burst('highpass', 5000, 3000, 0.7, 0.35, 0.06);
  }

  /** Guard absorbed a hit. */
  block() {
    this.tone('square', 220, 120, 0.25, 0.09);
    this.burst('lowpass', 1400, 400, 0.8, 0.45, 0.1);
  }

  /** The hero is hit. */
  hurt() {
    this.tone('sawtooth', 120, 45, 0.55, 0.25);
    this.burst('lowpass', 800, 200, 0.7, 0.6, 0.18);
  }

  /** An enemy begins its windup: a talking-drum pitch bend. */
  tell(slam = false) {
    this.tone('sine', slam ? 70 : 110, slam ? 150 : 210, slam ? 0.7 : 0.45, slam ? 0.35 : 0.16);
  }

  /** The parry window opens: press now. */
  now() {
    this.tone('square', 1760, 1760, 0.12, 0.05);
  }

  /** The Silencing Chord: a deep drum with a gold shimmer. */
  chord() {
    this.tone('sine', 90, 40, 0.9, 0.6);
    for (const f of [523, 659, 784]) this.tone('triangle', f, f, 0.12, 0.8, 0.02);
  }

  dash() {
    this.burst('bandpass', 1800, 600, 0.9, 0.25, 0.14);
  }
}
