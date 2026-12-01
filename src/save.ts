import type { CultureId } from './procgen/cultures';
import type { Stance } from './player';
import type { Deed } from './honour';
import type { QuestPhase } from './quest';

/**
 * The journey, kept in the browser between visits.
 *
 * A save holds the world seed (the continent and the council are rolled from
 * it), where the hero stands, his Honour and the peoples' regard, how long the
 * council has lived (it is replayed from the seed to that time), the quest,
 * the home pylon, and the hero's name once the griot has given it back.
 *
 *   ?seed=N   plays that seed and never touches the save (tests, sharing)
 *   ?new=1    throws the save away and starts a new journey
 *
 * Browser storage can be missing or blocked (private windows); the game then
 * plays without saving.
 */

export interface SaveData {
  v: 1;
  seed: number;
  savedAt: number;
  /** Seconds played across visits. */
  played: number;
  name: string | null;
  hero: { x: number; z: number; hp: number; nyama: number; stance: Stance; learned: Stance[] };
  honour: { honour: number; brutality: number; deeds: Deed[]; regard: [CultureId, { honour: number; brutality: number }][] };
  councilTime: number;
  quest: { phase: QuestPhase; keys: { known: boolean; taken: boolean }[]; letters: string[] };
  pylonBroken: boolean;
  /** Side deeds done (settlement id, deed id, choice), what the wanderer put first, roadside scenes heard. Older saves lack it. */
  /** Iron Silence Heat by land (heat.ts). Older saves lack it. */
  heat?: [CultureId, number][];
  /** Land pylons broken, by settlement id (pylons.ts). Older saves lack it. */
  pylons?: string[];
  /** The chapters, the journal, the Regent's proclamation. */
  /** Short names of the remembered figures. */
  remembered?: string[];
  story?: { chapter: number; journal: string[]; hands: number; keysSung?: number; proclamation: { site: string; done: boolean } | null };
  folk?: { done: [string, number, 0 | 1][]; values: Record<string, number>; roads?: number[] };
}

const KEY = 'sundiata-protocol/journey';

function params() {
  return new URLSearchParams(location.search);
}

/** False when the URL pins a seed: such games are never saved. */
export function savingEnabled(): boolean {
  return !params().has('seed');
}

export function loadSave(): SaveData | null {
  if (!savingEnabled()) return null;
  try {
    if (params().get('new') === '1') {
      localStorage.removeItem(KEY);
      return null;
    }
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as SaveData;
    return d && d.v === 1 && typeof d.seed === 'number' ? d : null;
  } catch {
    return null;
  }
}

export function writeSave(d: SaveData): boolean {
  if (!savingEnabled()) return false;
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
    return true;
  } catch {
    return false;
  }
}

export function clearSave() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}

/** Cleans a typed name: letters, spaces, hyphens and apostrophes, 2 to 24 long. */
export function cleanName(raw: string): string | null {
  const s = raw
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}' -]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
  return s.length >= 2 ? s : null;
}
