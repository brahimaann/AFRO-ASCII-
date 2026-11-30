import type { CultureId, Value } from '../procgen/cultures';

/**
 * Roadside vignettes, from the NPC narrative bible (section 4). Out on the
 * road between settlements the wanderer comes on two travellers from
 * different peoples sharing a fire. They talk; he listens; at the end he
 * either sits with them and learns from both, or asks what they know of the
 * keys.
 *
 * The world remembers its famous people by name here, but the lines carry no
 * real years.
 */

export interface Traveller {
  /** A people of the Confederation, or the city underworld. */
  people: CultureId | 'underworld';
  role: string;
}

export interface Vignette {
  id: number;
  title: string;
  a: Traveller;
  b: Traveller;
  /** The scene as the wanderer comes on it. */
  scene: string;
  /** Who speaks (0 = a, 1 = b) and what they say, in order. */
  lines: [0 | 1, string][];
  /** What sitting with them teaches. */
  value: Value;
  /** What the wanderer takes away if he sits with them. */
  learned: string;
}

export const VIGNETTES: Vignette[] = [
  {
    id: 1,
    title: 'The Ocean Dhow and the Sea-Fort Admiral',
    a: { people: 'janjira-habsha', role: 'Nawab-Admiral' },
    b: { people: 'uswahilini-kaskazi', role: 'Mtepe Dhow Captain' },
    scene:
      'In a sheltered cove an admiral polishes a brass astrolabe on an upturned crate. Across the embers a dhow captain unrolls a salt-stained chart, and behind them a sewn hull creaks in the low tide.',
    lines: [
      [1, 'Your basalt sea fort drank cannonballs and turned back thirteen sieges. But the Silence barges fire no iron. They throw a dead-wind chord that freezes my oarsmen at their benches. Kimya kingi kina mshindo mkuu: great silence hides a great blow.'],
      [0, 'Stone is stone, on our coast or on these reefs. When their dampeners close in we do not answer hush with hush. We blow the conch and beat the dhamaal until the basalt itself shakes.'],
      [0, 'Hu sabaya. No outside engine can quiet a rhythm forged in the fire of Bava Gor.'],
    ],
    value: 'Honour',
    learned: 'Answer the hush with the drum, and the stone answers with you.',
  },
  {
    id: 2,
    title: 'The Praise House and the Banco Granary',
    a: { people: 'freemans-coast', role: 'Praise House Elder' },
    b: { people: 'wagadu-manden', role: 'Djeli' },
    scene:
      'Under a roadside baobab at sunset an elder hums a deep spiritual, her palms keeping a counter-beat on her knees. Beside her a griot rests his fingers on the soundboard of his kora.',
    lines: [
      [1, 'You sing of a river your eyes never saw. Yet your measure holds the very rhythm of the water-song we play when a sovereign crosses over.'],
      [0, 'We lost the old words when they dragged us over the salt water, child. But hunnuh mus tek cyare de root fa heal de tree.'],
      [0, 'The foot don’t forget how to shuffle round the Praise House ring. They couldn’t cut the song out of our chest.'],
    ],
    value: 'Kin',
    learned: 'The root remembers what the branch forgets.',
  },
  {
    id: 3,
    title: 'The Mountain Scout and the Mangrove Canoeist',
    a: { people: 'yanga-chica', role: 'Mountain Scout' },
    b: { people: 'bioho-choco', role: 'Palenquera Canoeist' },
    scene:
      'Where a mountain trail meets a mangrove creek, a scout in clay-red cloth crouches in the cane. Below, a palenquera holds her paddle flat against the current, her dugout piled with fruit and baskets.',
    lines: [
      [0, 'Collaborator lookouts raised a brass dampening post on the low bridge downriver. They are prying open every boat bound for the upper palenques. The same trap they tried in the old ambush.'],
      [1, 'Let them search the baskets.'],
      [1, 'King Benkos taught us to braid escape maps into our hair and hide steel in our bread. A mountain scout owns the ridge, compadre. A river woman owns the tide.'],
    ],
    value: 'Freedom',
    learned: 'Hide the map where they never think to look: in plain sight.',
  },
  {
    id: 4,
    title: 'The Rock-Chiseler and the Dry-Stone Master',
    a: { people: 'aksum-lalibela', role: 'Rock-Chiseler' },
    b: { people: 'kush-dzimbabwe', role: 'Dry-Stone Mason' },
    scene:
      'At an old granite quarry under a flat-topped amba, a highland mason strikes his chisel and listens to the ring of the stone. Across the fire a mason from the plateau fits an unmortared wedge into a rising course.',
    lines: [
      [0, 'You mix no lime, lay no wet mud, drive no iron pegs. How does your Great Enclosure stand through the plateau rains with nothing to bind it?'],
      [1, 'Mortar cracks when the earth moves. We dress each block so it leans on its brother: bound by weight and balance.'],
      [1, 'Your churches are carved down into the living rock; our walls rise up from the earth. Different chisels. Neither lets the Silence in.'],
    ],
    value: 'Kin',
    learned: 'Each stone leans on its brother, and the wall stands.',
  },
  {
    id: 5,
    title: 'The Kente Weaver and the Printshop Abolitionist',
    a: { people: 'asanteman-adinkra', role: 'Kente Weaver' },
    b: { people: 'crossing-guilds', role: 'Sons of Africa Pamphleteer' },
    scene:
      'In a lantern-lit warehouse a weaver works the treadles of a narrow-strip loom, locking gold, black and crimson into tight bands. At an oak table a pamphleteer pulls the lever of an iron hand-press.',
    lines: [
      [0, 'You print your protests in black ink, word chasing word. My people weave our history into the cloth itself. See this zigzag, Nkyinkyim: life is never a straight line. Twist and adapt, and outlast the storm.'],
      [1, 'Equiano and Cugoano showed that a printed testimony can turn an empire’s parliament upside down.'],
      [1, 'Your cloth speaks to your people; my press speaks to their courts. Put your symbols to our type, and Soumba Kanté will not own enough ink or iron to bury the truth.'],
    ],
    value: 'Freedom',
    learned: 'A truth told two ways is twice as hard to silence.',
  },
  {
    id: 6,
    title: 'The Capoeira Mestre and the Donso Hunter',
    a: { people: 'angola-janga', role: 'Mestre de Capoeira' },
    b: { people: 'wagadu-manden', role: 'Donso Hunter' },
    scene:
      'In a forest clearing a mestre braces his berimbau against his belly and sends a metallic buzz into the mist. Across the ashes a hunter, hung with leather amulets, cleans his long gun.',
    lines: [
      [1, 'You move in circles when you fight, sway like a reed before you strike. A hunter stands still as a termite mound until the beast steps into his sights.'],
      [0, 'Outside Palmares, if an overseer saw you practise steel, he hanged you. So we turned fighting into dance and signals into rhythm.'],
      [0, 'When the Iron Silence marches into this forest, your stillness gives them a target. My dance leaves them striking at smoke.'],
    ],
    value: 'Freedom',
    learned: 'Be still when you hunt; be smoke when you are hunted.',
  },
  {
    id: 7,
    title: 'The Takoba Swordmaster and the Brass Caster',
    a: { people: 'kel-tagelmust', role: 'Takoba Swordmaster' },
    b: { people: 'ife-edo', role: 'Igun Brass Caster' },
    scene:
      'At an oasis forge where sand meets red laterite, a veiled warrior draws his straight takoba to look at the marks near the hilt. Beside the clay furnace a caster holds a glowing crucible in iron tongs.',
    lines: [
      [1, 'Your blade is clean and sharp, traveller. But iron rusts to dust once the forest rains come. Brass stays bright for ever. Our guild casts the palace’s history in metal, so no one can erase our names.'],
      [0, 'Sand scours bronze, smith, as rain rots leather. My blade has crossed the Dust Sea ten times because it is light and carried by a man who owns no house.'],
      [0, 'Your brass anchors your palace walls; my steel rides with the wind. Both cut Collaborator iron.'],
    ],
    value: 'Honour',
    learned: 'Carry what lasts, and carry it light.',
  },
  {
    id: 8,
    title: 'The Ridge Sentinel and the Zogo Captain',
    a: { people: 'ayiti-kromanti', role: 'Abeng-Blower' },
    b: { people: 'underworld', role: 'Zogo Street Captain' },
    scene:
      'On the broken span of an old aqueduct a maroon sentinel stands with a polished cow-horn at his hip. Down in a rain-slick alley a young Zogo captain tests a braided-wire sling.',
    lines: [
      [0, 'You fight in alley mud over coins lifted from Collaborator pockets. In the mountains we held out for generations for freedom entire: no taxes, no masters, no council but our own.'],
      [1, 'Your mountains sound quiet, old man. Down here the Silence bolted its dampening towers right onto our doorstep.'],
      [1, 'We had no ridges to hide behind, so we learned to hide in their shadows and break their debt chains with iron pipe while they slept. You hold the high ground. We own the dark.'],
    ],
    value: 'Freedom',
    learned: 'The ridge and the alley fight the same war.',
  },
  {
    id: 9,
    title: 'The Marimba Master and the Door Carver',
    a: { people: 'bioho-choco', role: 'Marimbero' },
    b: { people: 'uswahilini-kaskazi', role: 'Mlango Door Carver' },
    scene:
      'On a stilt pavilion over an estuary a marimbero shaves thin curls from his bamboo resonators. Beside him a carver taps a gouge with a mallet, cutting lotus and chain into a heavy door lintel.',
    lines: [
      [0, 'You carve chains into doors thick enough to stop a ram. Our stilt houses hang only palm mats that let the river breeze and every neighbour’s voice right through.'],
      [1, 'A Swahili door is not only to keep enemies out, my friend. It tells every traveller down the lane its household’s lineage, oaths and voyages.'],
      [1, 'Your marimba sings your history to the river. My chisel carves ours into timber for a hundred years.'],
    ],
    value: 'Trade',
    learned: 'A house that tells its story is a house that is remembered.',
  },
  {
    id: 10,
    title: 'The Mbira Medium and the Ring Shout Singer',
    a: { people: 'kush-dzimbabwe', role: 'Mbira Player' },
    b: { people: 'freemans-coast', role: 'Ring Shout Leader' },
    scene:
      'Beside a quiet stone altar in the woods, a musician’s thumbs pluck twenty-two iron keys inside a calabash, a sound like rain on dry leaves. Across the earthen ring a singer slides her feet without ever crossing them.',
    lines: [
      [0, 'The iron keys call the ancestor spirits down. When the rhythm locks on the third cycle, they speak through the medium’s mouth.'],
      [1, 'We call them the same way in the Praise House, child. Never cross your feet. Keep the circle turning, clap your hands, stomp the wood until the spirit comes down and shakes the room.'],
      [1, 'You strike iron keys; we strike our pine floor. The same holy light fills the ring.'],
    ],
    value: 'Faith',
    learned: 'Iron key or pine floor, the ancestors hear the same call.',
  },
  {
    id: 11,
    title: 'The Decimista and the Qene Poet',
    a: { people: 'malambo-chincha', role: 'Decimista' },
    b: { people: 'aksum-lalibela', role: 'Qene Poet' },
    scene:
      'Outside a Collaborator customs post at midnight, a decimista perched on a cajón taps a socabón beat and improvises ten lines that have two dockworkers smothering laughs. Across the coffee pot a qene master listens.',
    lines: [
      [1, 'The sergeant walked right past your bench and nodded at your verse. He heard a tribute to the port’s new warehouse. Your dockworkers heard which gate has a broken lock.'],
      [0, 'In the callejón we learned to fold sharp steel inside ten rhyming lines: smile at the overseer while warning the street.'],
      [1, 'In the highlands we call that sem ena worq, wax and gold: wax on the surface for the occupier, the gold of truth beneath one turned word. Teach me your meter tonight, brother, and I will teach your cofradía to slip orders past the censors inside a dinner blessing.'],
    ],
    value: 'Faith',
    learned: 'Wax for the censor, gold for the people.',
  },
  {
    id: 12,
    title: 'The Artesa Dancer and the Imzad Matriarch',
    a: { people: 'yanga-chica', role: 'Son de Artesa Dancer' },
    b: { people: 'kel-tagelmust', role: 'Imzad Fiddler' },
    scene:
      'Under a crescent moon a dancer stamps on an upturned cedar trough, heel-strikes booming like surf. By the fire a matriarch draws a horsehair bow across the single string of her imzad, a desert lament over his thunder.',
    lines: [
      [0, 'When the Silence plants its dampening masts, they expect a village to curl up like dry leather. My grandmother told me a trough turned upside down is a boat on dry land. Stamp hard enough and even the forgotten third root shakes the earth.'],
      [1, 'We say that when the music changes, the dance must change too.'],
      [1, 'Your heels strike the earth to hold your home fast; my one string rides the wind to carry our riders over empty sand. Play together at the next oasis, and no spire on this plateau will hold its pitch.'],
    ],
    value: 'Kin',
    learned: 'Heel and string together: one holds fast, one carries far.',
  },
];
