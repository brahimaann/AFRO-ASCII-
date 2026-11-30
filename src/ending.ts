import type { Honour } from './honour';
import type { Council } from './council';
import { CULTURES } from './procgen/cultures';

/**
 * The griot's song of the journey, sung when Hudas falls. It changes with
 * the wanderer's Honour and Brutality, with the peoples who honour him, and
 * with whoever heads the council now that the Marshal is gone.
 */
export function griotSong(honour: Honour, council: Council): string[] {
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
    lines.push('The griot keeps his name a little longer, for a song not finished.');
  }
  lines.push('');
  if (friends.length) lines.push(`${friends.join(', ')} will tell of him at their fires.`);
  if (feared.length) lines.push(`${feared.join(', ')} will bar their gates when he comes.`);
  lines.push(`${cap(CULTURES[head.people].name)} heads the council, its ${head.title} ${head.name} holding the most Honour.`);
  lines.push('');
  lines.push(`HONOUR ${honour.honour}   BRUTALITY ${honour.brutality}   PATH ${honour.path}`);
  lines.push('');
  lines.push('[ENTER] keep wandering');
  return lines;
}
