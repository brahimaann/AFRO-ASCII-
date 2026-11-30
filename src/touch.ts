/**
 * Touch controls for phones and tablets.
 *
 *   left thumb   a floating stick: move; pushed to the rim, sprint
 *   right thumb  STRIKE, GUARD (hold), DASH, CHORD; a contextual DUEL / RISE
 *   top bar      tap a stance to switch; MAP and LEDGER buttons
 *   free screen  one-finger drag turns the camera; pinch zooms
 *
 * The module only reports intent. main.ts maps it onto the same actions the
 * keyboard and mouse use, so both stay in step.
 */

export interface TouchActions {
  attack(): void;
  parryDown(): void;
  parryUp(): void;
  dash(): void;
  chord(): void;
  /** The context button: standoff when offered, rise when fallen. */
  context(): void;
  map(): void;
  ledger(): void;
  turn(dx: number): void;
  zoom(scale: number): void;
  unlock(): void;
}

/** True on devices whose main pointer is a finger (or with ?touch=1). */
export function wantsTouch(): boolean {
  const q = new URLSearchParams(location.search).get('touch');
  if (q === '1') return true;
  if (q === '0') return false;
  return matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1;
}

const STICK_R = 52;

export class TouchControls {
  readonly root: HTMLDivElement;
  /** Stick vector, x right and y down the screen, length 0..1. */
  readonly stick = { x: 0, y: 0, active: false };
  private readonly ctx: HTMLButtonElement;
  private stickId = -1;
  private stickOrigin = { x: 0, y: 0 };
  private readonly base: HTMLDivElement;
  private readonly knob: HTMLDivElement;
  private readonly looks = new Map<number, { x: number; y: number }>();
  private pinch0 = 0;

  constructor(private readonly a: TouchActions) {
    document.body.classList.add('touch');
    this.root = div('touch-ui');
    this.base = div('stick-base');
    this.knob = div('stick-knob');
    this.base.appendChild(this.knob);
    this.base.hidden = true;
    const pad = div('touch-pad');
    const btn = (label: string, cls: string, down: () => void, up?: () => void) => {
      const b = document.createElement('button');
      b.className = `tbtn ${cls}`;
      b.textContent = label;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        b.classList.add('down');
        this.a.unlock();
        down();
      });
      const release = (e: Event) => {
        e.preventDefault();
        b.classList.remove('down');
        up?.();
      };
      b.addEventListener('pointerup', release);
      b.addEventListener('pointercancel', release);
      b.addEventListener('pointerleave', (e) => b.classList.contains('down') && release(e));
      return b;
    };
    pad.append(
      btn('STRIKE', 'strike', () => this.a.attack()),
      btn('GUARD', 'guard', () => this.a.parryDown(), () => this.a.parryUp()),
      btn('DASH', 'dash', () => this.a.dash()),
      btn('CHORD', 'chord', () => this.a.chord()),
    );
    this.ctx = btn('DUEL', 'context', () => this.a.context());
    this.ctx.hidden = true;
    const corner = div('touch-corner');
    corner.append(btn('MAP', 'small', () => this.a.map()), btn('LEDGER', 'small', () => this.a.ledger()));
    this.root.append(this.base, pad, this.ctx, corner);
    document.body.appendChild(this.root);
    // A rotate hint for phones held upright.
    const rotate = div('rotate-hint');
    rotate.textContent = 'TURN YOUR PHONE SIDEWAYS';
    document.body.appendChild(rotate);

    // The stick floats: it appears wherever the left thumb lands.
    // Elsewhere, fingers turn the camera and pinch to zoom.
    const surface = this.root;
    surface.addEventListener('pointerdown', (e) => {
      if (e.target !== surface) return;
      e.preventDefault();
      this.a.unlock();
      if (e.clientX < innerWidth * 0.45 && this.stickId < 0) {
        this.stickId = e.pointerId;
        this.stickOrigin = { x: e.clientX, y: e.clientY };
        this.base.hidden = false;
        this.base.style.transform = `translate(${e.clientX - STICK_R}px, ${e.clientY - STICK_R}px)`;
        this.moveStick(e.clientX, e.clientY);
      } else {
        this.looks.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.looks.size === 2) this.pinch0 = this.spread();
      }
      try {
        surface.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic pointers (tests) have nothing to capture.
      }
    });
    surface.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.stickId) return this.moveStick(e.clientX, e.clientY);
      const last = this.looks.get(e.pointerId);
      if (!last) return;
      if (this.looks.size === 1) this.a.turn(e.clientX - last.x);
      last.x = e.clientX;
      last.y = e.clientY;
      if (this.looks.size === 2) {
        const s = this.spread();
        if (this.pinch0 > 0 && s > 0) this.a.zoom(this.pinch0 / s);
        this.pinch0 = s;
      }
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId === this.stickId) {
        this.stickId = -1;
        this.stick.x = this.stick.y = 0;
        this.stick.active = false;
        this.base.hidden = true;
      }
      this.looks.delete(e.pointerId);
      this.pinch0 = this.looks.size === 2 ? this.spread() : 0;
    };
    surface.addEventListener('pointerup', end);
    surface.addEventListener('pointercancel', end);
  }

  private spread() {
    const [p, q] = [...this.looks.values()];
    return p && q ? Math.hypot(p.x - q.x, p.y - q.y) : 0;
  }

  private moveStick(x: number, y: number) {
    let dx = x - this.stickOrigin.x;
    let dy = y - this.stickOrigin.y;
    const d = Math.hypot(dx, dy);
    if (d > STICK_R) {
      dx = (dx / d) * STICK_R;
      dy = (dy / d) * STICK_R;
    }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    this.stick.x = dx / STICK_R;
    this.stick.y = dy / STICK_R;
    this.stick.active = true;
  }

  /** Pushed to the rim: sprint. */
  get sprinting() {
    return this.stick.active && Math.hypot(this.stick.x, this.stick.y) > 0.92;
  }

  /** Shows the context button with a label, or hides it. */
  setContext(label: string | null) {
    this.ctx.hidden = !label;
    if (label && this.ctx.textContent !== label) this.ctx.textContent = label;
  }
}

function div(cls: string) {
  const d = document.createElement('div');
  d.className = cls;
  return d;
}
