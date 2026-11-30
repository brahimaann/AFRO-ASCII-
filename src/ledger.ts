import type { Honour } from './honour';
import type { Council } from './council';
import { CULTURES } from './procgen/cultures';

/**
 * The griot's ledger (H): the wanderer's Honour, each people's regard for
 * him, the council and who heads it, and the latest word from the capital.
 */
const W = 74;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&#39;');
const cap = (s: string) => s.toLowerCase().replace(/(^|[\s-])\S/g, (m) => m.toUpperCase());

/** Breaks a long row at spaces, indenting what follows. */
function wrap(row: string): string[] {
  if (row.length <= W) return [row];
  const lead = row.match(/^\s*/)![0];
  const out: string[] = [];
  let line = lead;
  for (const w of row.trim().split(' ')) {
    if (line.trim() && line.length + 1 + w.length > W) {
      out.push(line);
      line = lead + '  ';
    }
    line += (line.trim() ? ' ' : '') + w;
  }
  out.push(line);
  return out;
}

export class Ledger {
  readonly el: HTMLPreElement;
  /** More sections (the quest adds its own). */
  readonly sections: (() => string[])[] = [];
  /** The hero's name, once the griot has given it back. */
  name: string | null = null;
  private nextDraw = 0;

  constructor(
    private readonly honour: Honour,
    private readonly council: Council,
  ) {
    this.el = document.createElement('pre');
    this.el.id = 'ledger';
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

  update(t: number) {
    if (this.el.hidden || t < this.nextDraw) return;
    this.nextDraw = t + 0.5;
    this.el.innerHTML = this.lines().map(esc).join('\n').replace(/★/g, '<b>★</b>');
  }

  /** The ledger as plain text rows (also used by tests). */
  lines(): string[] {
    const h = this.honour;
    const rule = '-'.repeat(W);
    const bar = (v: number, max = 100, n = 20) => '[' + '#'.repeat(Math.round((Math.min(v, max) / max) * n)).padEnd(n, '-') + ']';
    const out: string[] = [];
    out.push(`THE GRIOT'S LEDGER`.padEnd(W - 10) + '[H] close');
    out.push(rule);
    out.push(`${this.name ? this.name.toUpperCase() : 'THE WANDERER'}   HONOUR ${String(h.honour).padStart(3)}   BRUTALITY ${String(h.brutality).padStart(3)}   PATH: ${h.path}`);
    const vals = Object.entries(h.values).filter(([, n]) => n > 0);
    if (vals.length) out.push(`WHAT YOU PUT FIRST   ${vals.map(([v, n]) => `${v.toUpperCase()} ${n}`).join('   ')}`);
    const met = [...h.regard.entries()];
    if (met.length) {
      out.push('');
      out.push('HOW THE PEOPLES SEE YOU');
      for (const [p, r] of met) {
        const word = r.honour - r.brutality >= 10 ? 'honoured' : r.brutality > r.honour ? 'feared' : 'watched';
        out.push(`  ${CULTURES[p].name.padEnd(22)} +${String(r.honour).padStart(3)} / -${String(r.brutality).padStart(3)}   ${word}`);
      }
    }
    for (const s of this.sections) {
      const rows = s().flatMap((r) => wrap(r));
      if (rows.length) out.push(rule, ...rows);
    }
    out.push(rule);
    out.push('THE COUNCIL AT KUMBI-SANKORE   (each seat’s Honour is its own deeds)');
    for (const s of this.council.ranked()) {
      const head = s.people === this.council.head ? '★' : ' ';
      out.push(`${head} ${CULTURES[s.people].name.padEnd(20)} ${`${s.title} ${s.name}`.padEnd(26)} ${bar(s.honour, 100, 14)} ${String(s.honour).padStart(3)}`);
    }
    const m = this.council.marshal;
    if (m.unmasked) out.push(`  THE HOST    HUDAS, who called himself Marshal ${m.name}: unmasked at the Solar Spire`);
    else out.push(`  THE HOST    ${`Marshal ${m.name}`.padEnd(26)} ${bar(m.honour, 100, 14)} ${String(m.honour).padStart(3)}  (no people's seat)`);
    const lead = this.council.seat(this.council.head);
    out.push(`  ★ ${cap(CULTURES[lead.people].name)} heads the council.`);
    out.push('');
    out.push('WORD FROM THE CAPITAL');
    const recent = this.council.chronicle.slice(-5).reverse();
    for (const d of recent) {
      const s = this.council.seat(d.people);
      const words = `${s.title} ${s.name} ${d.text} (${d.honour > 0 ? '+' : ''}${d.honour}).`.split(' ');
      let line = `  ${d.honour > 0 ? '+' : '-'}`;
      for (const w of words) {
        if (line.length + 1 + w.length > W) {
          out.push(line);
          line = '    ';
        }
        line += ' ' + w;
      }
      out.push(line);
    }
    return out;
  }
}
