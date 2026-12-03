import type { Honour } from './honour';
import type { Council } from './council';
import { CULTURES } from './procgen/cultures';
import type { Figure } from './folk/memory';

/**
 * The griot's song of the journey, sung when Hudas falls. It changes with
 * the wanderer's Honour and Brutality, with the peoples who honour him, and
 * with whoever heads the council now that the Marshal is gone.
 *
 * The hero has had no name all game. Until the player gives one, the song
 * stops at the griot's question; with a name, the song is sung through.
 */
export function griotSong(honour: Honour, council: Council, name: string | null = null, remembered: Figure[] = []): string[] {
  const cap = (s: string) => s.toLowerCase().replace(/(^|[\s-])\S/g, (m) => m.toUpperCase());
  const friends = [...honour.regard.entries()]
    .filter(([, r]) => r.honour > r.brutality)
    .sort((a, b) => b[1].honour - b[1].brutality - (a[1].honour - a[1].brutality))
    .slice(0, 3)
    .map(([p]) => cap(CULTURES[p].name));
  const feared = [...honour.regard.entries()].filter(([, r]) => r.brutality > r.honour).map(([p]) => cap(CULTURES[p].name));
  const head = council.seat(council.head);
  const m = council.marshal;
  const lines: string[] = ['THE GRIOT SINGS', ''];
  lines.push('Listen. The Great Balafon at the Solar Spire is whole again,');
  lines.push('and its seven keys ring from the Spire to the sea.');
  lines.push('');
  lines.push(`Marshal ${m.name} led the host and kept the Charter in the light,`);
  lines.push('and in the dark he was Hudas, who sold the Confederation by the piece.');
  lines.push('He fell at the foot of the Spire to a wanderer with no name.');
  lines.push('');
  if (honour.path === 'SHADOW') {
    lines.push('But the wanderer walked in Shadow. Where he passed, the crews he cut down');
    lines.push('are mourned, and mothers hush their children with his footsteps.');
    lines.push('The land is whole. The song of the one who mended it is a hard song.');
  } else if (honour.honour >= 40) {
    lines.push('He walked in Oneness. He broke the pylons, answered duels openly,');
    lines.push('and stood with the weak against the Silence. So the griot gives him');
    lines.push('back his name, and with it the title his line was born to: Mansa.');
  } else {
    lines.push('He walked quietly, and the land does not yet know him well.');
  }
  lines.push('');
  if (remembered.length) {
    lines.push('And the griot sang the old names beside his deeds:');
    for (const f of remembered) lines.push(`  ${f.verse} (${f.short})`);
    lines.push('');
  }
  if (!name) {
    lines.push('The griot turns to the wanderer and asks the one thing');
    lines.push('no song has held until now: what is your name?');
    return lines;
  }
  lines.push(heroLine(honour, name));
  lines.push('');
  if (friends.length) lines.push(`${friends.join(', ')} will tell of him at their fires.`);
  if (feared.length) lines.push(`${feared.join(', ')} will bar their gates when he comes.`);
  lines.push(`${cap(CULTURES[head.people].name)} heads the council, its ${head.title} ${head.name} holding the most Honour.`);
  lines.push('');
  lines.push(`HONOUR ${honour.honour}   BRUTALITY ${honour.brutality}   PATH ${honour.path}`);
  return lines;
}

/** Whether the song gives the wanderer the title Mansa. */
export function isMansa(honour: Honour) {
  return honour.path !== 'SHADOW' && honour.honour >= 40;
}

/** The line that names him, by the path he walked. */
function heroLine(honour: Honour, name: string) {
  const up = name.toUpperCase();
  if (honour.path === 'SHADOW') return `His name is ${up}. The griot sings it low, and does not sing it twice.`;
  if (isMansa(honour)) return `His name is ${up}. Mansa ${up}, and the drums take it up from town to town.`;
  return `His name is ${up}. The griot keeps it for a song not yet finished.`;
}
