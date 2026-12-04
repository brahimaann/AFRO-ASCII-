import * as THREE from 'three';

/**
 * Combat read-outs drawn over the ASCII view: damage numbers that rise off
 * whoever was struck, named moves, the chain counter, and an arrow at the
 * screen's edge pointing the way to the next key.
 */

interface Pop {
  el: HTMLDivElement;
  at: THREE.Vector3;
  age: number;
  life: number;
  drift: number;
  /** Rows up, so pops spawned together stack instead of overlapping. */
  lane: number;
}

const MAX_POPS = 24;

export class CombatPopups {
  private readonly layer = document.createElement('div');
  private readonly pops: Pop[] = [];
  private readonly v = new THREE.Vector3();
  private readonly chainEl = document.createElement('div');
  private readonly arrowEl = document.createElement('div');
  private chainShown = -1;

  constructor() {
    this.layer.id = 'popups';
    this.chainEl.id = 'chain';
    this.arrowEl.id = 'waypoint';
    this.arrowEl.innerHTML = '<span class="arrow">&#9650;</span><span class="label"></span>';
    document.body.append(this.layer, this.chainEl, this.arrowEl);
  }

  /**
   * kind: 'hit' (bone), 'heavy' (gold), 'hurt' (red), 'heal' (green),
   * 'move' (a named move, gold and larger), 'break' (a broken guard).
   */
  spawn(at: THREE.Vector3, text: string, kind: 'hit' | 'heavy' | 'hurt' | 'heal' | 'move' | 'break') {
    if (this.pops.length >= MAX_POPS) this.remove(0);
    const el = document.createElement('div');
    el.className = `pop ${kind}`;
    el.textContent = text;
    this.layer.appendChild(el);
    const big = kind === 'move' || kind === 'break';
    // Named moves and broken guards stack in rows; numbers drift sideways.
    const lane = big ? this.pops.filter((p) => p.lane >= 0 && p.age < 0.6).length : -1;
    this.pops.push({ el, at: at.clone(), age: 0, life: big ? 1.1 : 0.75, drift: big ? 0 : (Math.random() - 0.5) * 30, lane });
  }

  private remove(i: number) {
    this.pops[i].el.remove();
    this.pops.splice(i, 1);
  }

  /** Chain counter: hidden under 3 hits. */
  chain(n: number, bonus: number) {
    if (n === this.chainShown) return;
    this.chainShown = n;
    if (n < 3) {
      this.chainEl.classList.remove('on');
      return;
    }
    this.chainEl.innerHTML = `<b>${n}</b> CHAIN <span>x${bonus.toFixed(2)}</span>`;
    this.chainEl.classList.add('on');
    // Restart the pulse.
    this.chainEl.classList.remove('pulse');
    void this.chainEl.offsetWidth;
    this.chainEl.classList.add('pulse');
  }

  /** Points at a goal: over it when on screen, pinned to the edge when not. */
  waypoint(camera: THREE.Camera, goal: THREE.Vector3 | null, label: string) {
    if (!goal) {
      this.arrowEl.hidden = true;
      return;
    }
    this.arrowEl.hidden = false;
    const w = innerWidth;
    const h = innerHeight;
    this.v.copy(goal).project(camera);
    const behind = this.v.z > 1;
    let x = this.v.x;
    let y = this.v.y;
    if (behind) {
      x = -x;
      y = -y;
    }
    const inside = !behind && Math.abs(x) < 0.9 && Math.abs(y) < 0.85;
    const angle = Math.atan2(-y, x);
    if (!inside) {
      // Push the point out to the edge of an inset rectangle.
      const s = 1 / Math.max(Math.abs(x) / 0.9, Math.abs(y) / 0.8, 1e-3);
      x *= s;
      y *= s;
    }
    const px = ((x + 1) / 2) * w;
    const py = ((1 - y) / 2) * h;
    this.arrowEl.style.transform = `translate(${px}px, ${py}px)`;
    const arrow = this.arrowEl.firstElementChild as HTMLElement;
    arrow.style.transform = inside ? 'rotate(180deg)' : `rotate(${angle + Math.PI / 2}rad)`;
    (this.arrowEl.lastElementChild as HTMLElement).textContent = label;
    this.arrowEl.classList.toggle('inside', inside);
  }

  update(dt: number, camera: THREE.Camera) {
    const w = innerWidth;
    const h = innerHeight;
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const p = this.pops[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.remove(i);
        continue;
      }
      this.v.copy(p.at).project(camera);
      const k = p.age / p.life;
      const x = ((this.v.x + 1) / 2) * w + p.drift * k;
      const y = ((1 - this.v.y) / 2) * h - 46 * k - 10 - Math.max(0, p.lane) * 26;
      const scale = k < 0.12 ? 1.5 - (k / 0.12) * 0.5 : 1;
      p.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${scale})`;
      p.el.style.opacity = String(k > 0.65 ? 1 - (k - 0.65) / 0.35 : 1);
    }
  }
}
