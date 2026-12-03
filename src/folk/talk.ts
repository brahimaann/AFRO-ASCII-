import type * as THREE from 'three';
import { CULTURES } from '../procgen/cultures';
import type { Townsfolk, Folk } from './townsfolk';

/**
 * The talk panel: who you are speaking to, what they say, and numbered
 * replies ([1]-[4] or a tap). While it is open, number keys answer instead
 * of switching stance, and E or Escape ends the talk.
 */
export class TalkPanel {
  readonly el: HTMLDivElement;
  private readonly head: HTMLDivElement;
  private readonly line: HTMLParagraphElement;
  private readonly opts: HTMLDivElement;
  private folk: Folk | null = null;
  private choices: { label: string; run: () => void }[] = [];

  constructor(
    private readonly town: Townsfolk,
    private readonly hero: () => THREE.Vector3,
  ) {
    this.el = document.createElement('div');
    this.el.id = 'talk';
    this.el.hidden = true;
    this.el.innerHTML = '<div class="who"></div><p class="line"></p><div class="opts"></div>';
    this.head = this.el.querySelector('.who')!;
    this.line = this.el.querySelector('.line')!;
    this.opts = this.el.querySelector('.opts')!;
    document.body.appendChild(this.el);
    // Number keys answer while the panel is open; nothing reaches the game.
    addEventListener(
      'keydown',
      (e) => {
        if (this.el.hidden || e.target instanceof HTMLInputElement) return;
        const k = e.key.toLowerCase();
        const n = Number(e.key);
        if (n >= 1 && n <= this.choices.length) this.choices[n - 1].run();
        else if (k === 'escape' || k === 'e') this.close();
        else return;
        e.preventDefault();
        e.stopImmediatePropagation();
      },
      true,
    );
  }

  get open() {
    return !this.el.hidden;
  }

  get speaking(): Folk | null {
    return this.open ? this.folk : null;
  }

  /** Starts a talk with a resident. */
  start(f: Folk) {
    this.folk = f;
    this.el.hidden = false;
    if (f.road) {
      this.roadStep(f, this.town.roadSeen.has(f.road.v.id) ? Infinity : -1);
      return;
    }
    this.setHead(f);
    const state = this.town.deedState(f);
    this.say(state === 'done' ? f.deed!.memory : this.town.greeting(f));
  }

  private setHead(f: Folk) {
    const people = f.from ?? CULTURES[f.site.culture].name;
    const side = this.town.sideOf(f);
    const sub = [f.roleDesc, people, side ? `with ${side}` : ''].filter(Boolean).map(esc).join(' &middot; ');
    this.head.innerHTML = `<b>${esc(f.name.toUpperCase())}</b> &middot; ${esc(f.role)}<span>${sub}</span>`;
  }

  /**
   * A roadside scene: what the wanderer sees (step -1), then each line in
   * turn with its speaker, then how he ends it. Infinity: already heard.
   */
  private roadStep(f: Folk, i: number) {
    const v = f.road!.v;
    const [a, b] = this.town.travellers(v);
    const walkOn = { label: 'Walk on.', run: () => this.close() };
    if (i === Infinity) {
      this.setHead(f);
      this.line.textContent = 'The fire is low. “Go well, wanderer. Remember what you heard here.”';
      this.show([walkOn]);
      return;
    }
    if (i < 0) {
      this.head.innerHTML = `<b>A ROADSIDE FIRE</b> &middot; ${esc(v.title)}<span>${esc(a?.role ?? '')} &middot; ${esc(b?.role ?? '')}</span>`;
      this.line.textContent = v.scene;
      this.show([{ label: 'Sit and listen.', run: () => this.roadStep(f, 0) }, walkOn]);
      return;
    }
    if (i < v.lines.length) {
      const [who, text] = v.lines[i];
      const speaker = who === 0 ? a : b;
      if (speaker) this.setHead(speaker);
      this.line.textContent = text;
      if (i < v.lines.length - 1) {
        this.show([{ label: 'Listen on.', run: () => this.roadStep(f, i + 1) }, walkOn]);
        return;
      }
      this.show([
        { label: `Share the fire and learn from both [${v.value.toUpperCase()}]`, run: () => this.roadEnd(f, 'sit') },
        { label: 'Ask what they know of the Balafon keys', run: () => this.roadEnd(f, 'lead') },
        walkOn,
      ]);
    }
  }

  private roadEnd(f: Folk, choice: 'sit' | 'lead') {
    this.line.textContent = this.town.roadEnd(f, choice, this.hero());
    this.show([{ label: 'Farewell.', run: () => this.close() }]);
  }

  close() {
    this.el.hidden = true;
    this.folk = null;
    this.choices = [];
  }

  /** Shows a line and the replies that fit the moment. */
  private say(text: string) {
    this.line.textContent = text;
    const f = this.folk!;
    const c: { label: string; run: () => void }[] = [];
    c.push({ label: 'What news of the council?', run: () => this.say(this.town.gossip(f)) });
    c.push({ label: 'Have you heard of the Balafon keys?', run: () => this.say(this.town.rumour(f, this.hero())) });
    c.push({ label: 'What divides this village?', run: () => this.say(this.town.fault(f)) });
    if (this.town.memory) c.push({ label: 'Who do you remember here?', run: () => this.say(this.town.remembers(f)) });
    const state = this.town.deedState(f);
    if (state === 'offer') c.push({ label: `You look troubled. (${f.deed!.title})`, run: () => this.offer() });
    if (state === 'mine') {
      if (this.town.canHandIn(f)) c.push({ label: 'The camp is cleared.', run: () => this.say(this.town.complete()) });
      else c.push({ label: 'About the deed...', run: () => this.say(this.town.objective(this.hero()).replace(/&middot;/g, '·') + '. I am counting on you.') });
    }
    c.push({ label: 'Farewell.', run: () => this.close() });
    this.show(c);
  }

  private offer() {
    const f = this.folk!;
    const d = f.deed!;
    this.line.textContent = d.offer;
    this.show([
      { label: `${d.a.label} [${d.a.value.toUpperCase()}]`, run: () => this.take(0) },
      { label: `${d.b.label} [${d.b.value.toUpperCase()}]`, run: () => this.take(1) },
      { label: 'Not now.', run: () => this.say('Then go well. Come back if your road allows it.') },
    ]);
  }

  private take(i: 0 | 1) {
    const f = this.folk!;
    const ended = this.town.accept(f, i, this.hero());
    if (ended) this.say(ended);
    else this.close();
  }

  private show(c: { label: string; run: () => void }[]) {
    this.choices = c;
    this.opts.innerHTML = '';
    c.forEach((o, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = `[${i + 1}] ${o.label}`;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        o.run();
      });
      this.opts.appendChild(b);
    });
  }
}

function esc(s: string) {
  return s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);
}
