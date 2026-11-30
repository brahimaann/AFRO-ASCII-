import type { CultureId, Value } from '../procgen/cultures';

/**
 * Side deeds, from the NPC narrative bible (section 3). Each is a dilemma
 * between two values the people both hold dear: there is no evil choice,
 * only which good the wanderer puts first.
 *
 *   escort  someone walks with the wanderer to another settlement
 *   ransom  a Collaborator camp nearby holds what was taken; clear it
 *   feud    two sides argue in the square; the wanderer decides at once
 *
 * The choice is made when the deed is taken; the deed ends when the task is
 * done. Real years and famous names are left out: this is Alkebulan.
 */

export type DeedKind = 'escort' | 'ransom' | 'feud';

export interface DeedChoice {
  value: Value;
  /** What the wanderer says or does (button text). */
  label: string;
  /** How it ends, told when the deed is done. */
  done: string;
}

export interface SideDeed {
  id: number;
  people: CultureId;
  kind: DeedKind;
  title: string;
  /** Who asks (a role), and who walks with the wanderer on an escort. */
  asker: string;
  /** The dilemma, as the asker puts it. */
  offer: string;
  a: DeedChoice;
  b: DeedChoice;
  /** What the village says of the wanderer afterwards. */
  memory: string;
}

export const DEEDS: SideDeed[] = [
  // ---- Escort ----
  {
    id: 1,
    people: 'aksum-lalibela',
    kind: 'escort',
    title: 'The Hidden Tabot',
    asker: 'Tabot Guardian',
    offer:
      'The Silence is near the cliff monastery. I must carry the tabot to safety, and my kin come with me. The pilgrim ridge keeps the rite pure but lies open to patrols; the cave path is dark and breaks the rite, but hides us.',
    a: { value: 'Faith', label: 'Take the pilgrim ridge: keep the rite whole', done: 'The tabot crossed the ridge in full sight of heaven, and the chant never broke.' },
    b: { value: 'Kin', label: 'Take the cave path: keep the family alive', done: 'The rite was broken in the dark, but every child came out of the cave breathing.' },
    memory: 'The guardian says the tabot rests safe because of you.',
  },
  {
    id: 2,
    people: 'kel-tagelmust',
    kind: 'escort',
    title: 'The Salt Train',
    asker: 'Azalay Guide',
    offer:
      'Our master wants to sell spare salt at the Collaborator post to buy winter millet. I say we pass the post by, so their scouts never learn our wells. Walk with me and decide where the train turns.',
    a: { value: 'Trade', label: 'Stop at the post: the clan must eat', done: 'The salt sold well. The clan will eat this winter, and the post saw nothing it did not already know.' },
    b: { value: 'Freedom', label: 'Pass it by: the wells stay secret', done: 'The train slipped past the post at night. The wells are still ours alone.' },
    memory: 'The caravans say you rode with the salt.',
  },
  {
    id: 3,
    people: 'ayiti-kromanti',
    kind: 'escort',
    title: "The Horn-Blower's Passage",
    asker: 'Abeng-Blower',
    offer:
      'A column is coming for the stockade on the next ridge. From the summit my abeng warns them in time, but every gun below will see me. From the lower spur I am safe, and the warning comes half-heard.',
    a: { value: 'Honour', label: 'Climb to the summit; draw their fire with me', done: 'The horn rang from the summit. The stockade was ready, and the column broke on it.' },
    b: { value: 'Freedom', label: 'Blow from the spur; live to blow again', done: 'The warning came half-heard, but the blower lives, and the ridge keeps its horn.' },
    memory: 'The ridge sentinels blow a note for you when you pass.',
  },
  {
    id: 4,
    people: 'bioho-choco',
    kind: 'escort',
    title: "The Palenquera's Braids",
    asker: 'Palenquera',
    offer:
      'In my braids I carry a map out for our captured kin, and a gold draft owed to my age-set. The inspectors at the gate are searching hard. If they stop us, only one can survive: I must undo the other.',
    a: { value: 'Kin', label: 'Keep the escape map', done: 'The draft was burned at the gate. The map came through, and our kin will follow it home.' },
    b: { value: 'Trade', label: 'Keep the gold draft', done: 'The map was unbraided and lost. The age-set is paid, and the market stays open to us.' },
    memory: 'The palenqueras pass you the patrol news with your fruit.',
  },
  {
    id: 5,
    people: 'wagadu-manden',
    kind: 'escort',
    title: 'The Envoy Under the Charter',
    asker: 'Djeli',
    offer:
      "An envoy from a rival town carries truce terms. Our neighbours want his blood: his lord raided their granary. The Charter says an envoy risks nothing in Manden. Walk with him, and decide what to do when the kinsmen come.",
    a: { value: 'Honour', label: 'Hold to the Charter: no one touches the envoy', done: 'The envoy crossed unharmed. The kinsmen cursed you, and the griots sang the Charter.' },
    b: { value: 'Kin', label: 'Let the kinsmen hold him for the granary', done: 'The envoy was held until the grain was repaid. The kin are fed; the Charter is bruised.' },
    memory: 'The griots have a stanza now about the envoy and you.',
  },
  {
    id: 6,
    people: 'freemans-coast',
    kind: 'escort',
    title: 'The Surf-Boat Run',
    asker: 'Kru Surf-Captain',
    offer:
      "I hold a white-flag token to carry wounded elders out through the breakers. But a press-barge is hauling our steersmen off in chains, right past us. Break the flag and we free them now; keep it and the elders are safe.",
    a: { value: 'Honour', label: 'Keep the flag: carry the elders', done: 'The flag held. The elders reached the pier, and the parley stands for the next ones.' },
    b: { value: 'Freedom', label: 'Break the flag: free the steersmen', done: 'The barge was boarded and the chains came off. The flag is ash, and the coast cheers.' },
    memory: 'The surf-captains say you know the breakers now.',
  },
  {
    id: 7,
    people: 'ife-edo',
    kind: 'escort',
    title: 'The Nsibidi Staff',
    asker: 'Ekpe Messenger',
    offer:
      'I carry a trade truce in nsibidi across the creek. The water priest forbids masked strangers there during the Owu festival. If we force the passage, the market is saved and the priest is wronged.',
    a: { value: 'Trade', label: 'Cross now: the market needs the truce', done: 'The truce reached the market in time. The water priest will remember the insult.' },
    b: { value: 'Faith', label: 'Wait for the festival to end', done: 'You waited out the festival. The priest blessed the staff, and the truce came late but whole.' },
    memory: 'Nsibidi marks along the creek now point you to the hidden channels.',
  },
  {
    id: 8,
    people: 'asanteman-adinkra',
    kind: 'escort',
    title: "The Stool's Decoy",
    asker: 'Asafo Captain',
    offer:
      'The Silence hunts our sacred stool. The priest carries the true one away; we carry a gilded decoy to draw them off. The surest decoy trail runs through the forbidden ancestral grove.',
    a: { value: 'Honour', label: 'Through the grove: make the trail convincing', done: 'They followed the decoy through the grove and lost the true stool for good.' },
    b: { value: 'Faith', label: 'Around the grove: never tread it', done: 'The grove stayed untouched. The decoy trail was thinner, but the true stool still got away.' },
    memory: 'The forest scouts keep watch on the village since you walked with the decoy.',
  },
  {
    id: 9,
    people: 'uswahilini-kaskazi',
    kind: 'escort',
    title: 'The Sinking Mtepe',
    asker: 'Dhow Nahodha',
    offer:
      'My mtepe is taking water at the reef. She carries a patrician’s ledger-chests and two porters who escaped inland service. To clear the reef I must lighten her: the chests go over, or the porters go ashore where the Collaborators patrol.',
    a: { value: 'Honour', label: 'Throw the chests over', done: 'The ledgers sank and the porters sailed on. The patrician will not forgive you; the harbour will.' },
    b: { value: 'Trade', label: 'Put the porters ashore and hide them', done: 'The cargo came through. The porters were hidden in the mangroves, and the merchant owes you.' },
    memory: 'The shipwrights of the harbour wave you aboard.',
  },
  {
    id: 10,
    people: 'crossing-guilds',
    kind: 'escort',
    title: 'The Pamphlet Wagon',
    asker: 'Sons of Africa Pamphleteer',
    offer:
      'The censors have shut the press, but I have a wagon of fresh testimonies for the packet ship. The broker at the far wharf will clear them through customs only if we burn the tailors’ strike notices hidden under them. Walk with me and decide what reaches the ship.',
    a: { value: 'Freedom', label: 'Keep every page: run the wagon past customs', done: 'Testimonies and strike notices sailed together, past a customs house that never saw them.' },
    b: { value: 'Trade', label: 'Burn the strike notices; clear the testimonies', done: 'The notices burned on the wharf. The testimonies sailed with a clean stamp on every crate.' },
    memory: 'Broadsheets against the Silence go up on the walls each night, and the printers keep a bundle for you.',
  },
  {
    id: 11,
    people: 'janjira-habsha',
    kind: 'escort',
    title: 'The Bargigiri Grain Train',
    asker: 'Bargigiri Guerrilla Tactician',
    offer:
      'I lead grain mules down from the hills to a starving fishing village. My scouts have seen a Collaborator battery, unguarded, its guns turned on the sea fort. We could spike them on the way, but the monsoon floods would take half the mules.',
    a: { value: 'Kin', label: 'Keep to the road: the village must eat', done: 'Every sack came down the hill. The village ate tonight; the battery still stands.' },
    b: { value: 'Honour', label: 'Turn aside and spike the guns', done: 'The guns are spiked and the fort breathes easy. Half the mules were lost to the flood.' },
    memory: 'Bargigiri riders shadow the coast road and wave their spears when you pass.',
  },
  {
    id: 12,
    people: 'yanga-chica',
    kind: 'escort',
    title: 'The Artesa Procession',
    asker: 'Danza de los Diablos Mask-Maker',
    offer:
      'The cyclone cracked our oldest redondo. The dance master wants the cedar artesa carried over the flooded bridge to the vigil before dusk; his grandchildren beg us to leave it and carry the sick elders out first. Walk with us and choose.',
    a: { value: 'Faith', label: 'Carry the artesa to the vigil', done: 'The artesa reached the vigil at dusk, and the dead were danced for. The elders waited in the rain.' },
    b: { value: 'Kin', label: 'Carry the elders out first', done: 'The elders are dry and safe. The artesa waits by the bridge for the waters to fall.' },
    memory: 'The son de artesa plays in the square at evening, and they keep a place for you at the trough.',
  },
  // ---- Ransom and recovery ----
  {
    id: 13,
    people: 'ife-edo',
    kind: 'ransom',
    title: 'The Brass Plaques',
    asker: 'Igun Brass Caster',
    offer:
      'Collaborators carried off our brass plaques, the chronicle of the palace. They sit in a camp outside the village. The guild wants them back on the altars; the Rebels want them melted into weapons against the Silence.',
    a: { value: 'Honour', label: 'Bring the plaques home to the altars', done: 'The plaques hang in the courtyard again, green and gold in the light.' },
    b: { value: 'Trade', label: 'Give the brass to the Rebels for arms', done: 'The brass was melted down. The Rebels are armed, and the courtyard walls stay bare.' },
    memory: 'The brass casters bow when you pass their furnaces.',
  },
  {
    id: 14,
    people: 'kush-dzimbabwe',
    kind: 'ransom',
    title: 'Debt-Break at the Mine',
    asker: 'Dry-Stone Mason',
    offer:
      'A Collaborator camp keeps the ledgers that bind Zogo youths to the mine. Burn them and the youths walk free; but the ledgers also pay the small debt-money that keeps their grandparents in their homes.',
    a: { value: 'Freedom', label: 'Burn every ledger', done: 'The ledgers burned. The youths walked out of the mine and into the hills with the Rebels.' },
    b: { value: 'Kin', label: 'Keep the pay rolls, burn the contracts', done: 'The contracts burned; the pay rolls were kept. The elders keep their homes.' },
    memory: 'The Zogo crews in the plateau towns now nod to you.',
  },
  {
    id: 15,
    people: 'ife-edo',
    kind: 'ransom',
    title: 'The False Oracle',
    asker: 'Babalawo',
    offer:
      'A Collaborator impostor wears the oracle’s name in a cave by the river and sells the people who come for judgment. Free the captives in his camp. Unmask him before the villages, and their faith in the true shrine shakes with him.',
    a: { value: 'Freedom', label: 'Unmask him before everyone', done: 'The captives are free and the impostor is named. The true shrine will need time to heal.' },
    b: { value: 'Faith', label: 'Free them quietly; let the shrine judge him', done: 'The captives slipped home in the night. The shrine dealt with the impostor in its own way.' },
    memory: 'The river tunnels under the cave are open to you now.',
  },
  {
    id: 16,
    people: 'asanteman-adinkra',
    kind: 'ransom',
    title: 'The Stolen Stool',
    asker: 'Blackened Stool Custodian',
    offer:
      'They took our blackened stool and its old custodian to their camp. The village could pay them in grain and risk the lean season, or we take it back by night and risk the old man.',
    a: { value: 'Honour', label: 'Take it back by force', done: 'The stool was taken back by night. The old custodian came home on your shoulder.' },
    b: { value: 'Kin', label: 'Pay in grain, then clear the camp', done: 'The grain bought time; the camp fell anyway. The granary is thin but no one bled.' },
    memory: 'The stool sits on a stone dais in the square, and the drums play when you come.',
  },
  {
    id: 17,
    people: 'freemans-coast',
    kind: 'ransom',
    title: 'The Imprisoned Elders',
    asker: 'Praise House Elder',
    offer:
      'They called the elders of the beach towns to peace talks and locked them up. A magistrate will free them if we sign our timber and harbour over to Profiteer houses. Or we break them out before the ship sails.',
    a: { value: 'Freedom', label: 'Break them out', done: 'The elders walked out of the prison barge. The fishing charters are theirs again.' },
    b: { value: 'Trade', label: 'Sign, then free them and void it', done: 'The concession was signed and voided the same night. The elders are free, and the Profiteers are furious.' },
    memory: 'The surf-captains carry you along the coast for nothing.',
  },
  {
    id: 18,
    people: 'angola-janga',
    kind: 'ransom',
    title: "The Alufá's Jailbreak",
    asker: 'Junta de Alforria Treasurer',
    offer:
      'Our savings chest can buy freedom papers for six dockworkers at dawn, or bribe the turnkey tonight to free our imprisoned alufá before his deportation ship sails. Not both.',
    a: { value: 'Faith', label: 'Free the alufá tonight', done: 'The alufá is free, and his students read the Collaborators’ dispatches for us now.' },
    b: { value: 'Freedom', label: 'Buy the six dockworkers free', done: 'Six dockworkers walk free with papers no court can tear. The alufá will be freed another way.' },
    memory: 'The port’s quiet scholars pass you what the Collaborators write.',
  },
  {
    id: 19,
    people: 'kush-dzimbabwe',
    kind: 'ransom',
    title: 'The Bronze Head',
    asker: 'Kandake Guard',
    offer:
      'Looters hold the trophy-head our queen buried under the temple steps, and a chest of old goldwork. When the tunnel falls, only one crate comes out: the symbol of our defiance, or gold for three villages’ drought grain.',
    a: { value: 'Honour', label: 'Bring back the bronze head', done: 'The head lies under the temple steps again, and the guards walk taller.' },
    b: { value: 'Trade', label: 'Bring back the gold for grain', done: 'Three villages will eat through the drought. The head is lost to the looters.' },
    memory: 'The Kandake guards salute you at the gates.',
  },
  {
    id: 20,
    people: 'janjira-habsha',
    kind: 'ransom',
    title: 'Chains on the Shrine Steps',
    asker: 'Dargah Khadim',
    offer:
      'Collaborator bailiffs hold our agate miners in chains at their camp. Their captain will tear up the debt writs if I give him the shrine’s old agate stone. The dhamal medium would rather bring the chained men to the shrine steps at the festival and shame him before every pilgrim.',
    a: { value: 'Faith', label: 'Free them, then hold the ordeal on the steps', done: 'The chains fell on the shrine steps before the pilgrims. The bailiff fled; the stone stays.' },
    b: { value: 'Trade', label: 'Free them, and pay with the agate stone', done: 'The writs are torn and the miners are home. The shrine’s niche stands empty.' },
    memory: 'At the dargah the khadim ties a thread on your wrist, and no patrol follows you past the gate.',
  },
  {
    id: 21,
    people: 'malambo-chincha',
    kind: 'ransom',
    title: 'The Cofradía Treasury',
    asker: 'Cofradía Mayordoma',
    offer:
      'Profiteer bailiffs took our brotherhood strongbox to their camp. It holds the silver of the procession litter and the ledger of savings that buys our kin out of the vineyards. When you go in, they will run two ways. Tell me now which one you will chase.',
    a: { value: 'Kin', label: 'Chase the ledger: our kin come first', done: 'The ledger is home. Families from the vineyards will walk into the callejón this season. The litter silver is gone.' },
    b: { value: 'Faith', label: 'Chase the silver: the procession must walk', done: 'The litter will shine in the procession. The ledger burned in the camp fire, and the savings must be counted again.' },
    memory: 'The mayordoma keeps a chair for you in the chapel, and the cajón plays when you come.',
  },
  {
    id: 22,
    people: 'freemans-coast',
    kind: 'ransom',
    title: 'The Stolen Deeds of the Praise House',
    asker: 'Praise House Elder',
    offer:
      'A mainland clerk took the island’s land ledger to a guarded camp and will sell the island at auction. We can buy it back, which tells every court the auction was lawful. Or you take it and burn their tax rolls too, and the mainland closes its markets to us.',
    a: { value: 'Kin', label: 'Take it, and burn the tax rolls', done: 'The ledger is home and the tax rolls are ash. The mainland markets are closed to us, and the island is still ours.' },
    b: { value: 'Trade', label: 'Clear the camp, and buy it back clean', done: 'The ledger was bought back with a clean receipt. Trade flows; the courts call the auction lawful.' },
    memory: 'The ring shout opens for you, and the island families send you off with sweetgrass.',
  },
  {
    id: 23,
    people: 'crossing-guilds',
    kind: 'ransom',
    title: 'The Sons of Africa Petition',
    asker: 'Maritime Legal Advocate',
    offer:
      'A free sailor was seized and is held in irons with the kidnappers’ crew on the shore. Wait until morning, I say: a public hearing will expose the whole ring. His crewmates want to go in tonight before the tide turns.',
    a: { value: 'Honour', label: 'Free him, and bring the ring before the hearing', done: 'The sailor is free and the hearing named every kidnapper. The press gangs keep away from this port now.' },
    b: { value: 'Freedom', label: 'Go in tonight with his crewmates', done: 'The sailor was cut free before the tide turned. The ring scattered before anyone could name them.' },
    memory: 'The sailors’ hall stands drinks for you, and the advocate keeps your name in her petitions.',
  },
  {
    id: 24,
    people: 'kel-tagelmust',
    kind: 'ransom',
    title: 'The Captured Imzad',
    asker: 'Imzad Fiddler',
    offer:
      'Silence troopers took our oldest imzad to their camp, and a cleric hostage, to make us register our herds. The cleric swore a truce oath with them: storming the camp breaks it, and bargaining may cost the fiddle.',
    a: { value: 'Honour', label: 'Storm the camp before the imzad is broken', done: 'The imzad came home unbroken. The cleric’s oath did not.' },
    b: { value: 'Faith', label: 'Keep the cleric’s oath and bargain', done: 'The bargain was slow. The cleric’s word held, and the imzad came home scarred but singing.' },
    memory: 'The imzad plays at dusk, and the wells it sings of are marked for you.',
  },
  // ---- Settle a feud ----
  {
    id: 25,
    people: 'wagadu-manden',
    kind: 'feud',
    title: 'The Joking Kinship',
    asker: 'Anfara-Kuma',
    offer:
      'The chief is dead and two clan heads have drawn blades over stolen cattle. One has the law on his side. The old joking kinship could make them laugh and forgive, but the wronged clan must drop its rightful claim.',
    a: { value: 'Kin', label: 'Invoke the joking kinship', done: 'Insults flew until both men laughed. The claim was dropped; the clans now watch the road together.' },
    b: { value: 'Honour', label: 'Hold to the law: the cattle are repaid', done: 'The cattle were repaid to the last calf. The clans are cold, but the law is whole.' },
    memory: 'The two clans share a watch now and say your name kindly.',
  },
  {
    id: 26,
    people: 'ife-edo',
    kind: 'feud',
    title: 'The Debt Hearing',
    asker: 'Ekpe Masquerader',
    offer:
      'A river merchant demands a bankrupt fisherman’s son in service for an unpaid canoe loan. The court’s law upholds the contract. Void it, and the merchant’s guild blockades our docks.',
    a: { value: 'Freedom', label: 'Void the indenture', done: 'The boy went home. The guild’s canoes sit across the dock mouth, but the river remembers.' },
    b: { value: 'Trade', label: 'Uphold the contract, shorten the term', done: 'The contract stands at a third its term. The docks stay open.' },
    memory: 'The river canoes carry you without toll.',
  },
  {
    id: 27,
    people: 'angola-janga',
    kind: 'feud',
    title: 'The Truce Wagon',
    asker: 'Mocambo Steward',
    offer:
      'I would accept the Collaborators’ peace charter to spare our children. The capoeira master would burn their peace wagon rather than leave our kin still in chains. You decide.',
    a: { value: 'Freedom', label: 'Burn the wagon: no partial freedom', done: 'The wagon burned on the road. The mocambo is a citadel now, sharp and ready.' },
    b: { value: 'Kin', label: 'Sign the truce: spare the children', done: 'The truce was signed. The roads are open, and the Collaborators watch closer.' },
    memory: 'The palisade gate opens before you knock.',
  },
  {
    id: 28,
    people: 'kush-dzimbabwe',
    kind: 'feud',
    title: 'The Medium and the Chief',
    asker: 'Svikiro',
    offer:
      'The ancestors tell me to rise against the pylon now. The chief says we have no weapons and will be slaughtered. Speak for one of us.',
    a: { value: 'Faith', label: 'Back the medium: rise', done: 'The mbira fires were lit in the enclosure, and the village marched with the ancestors.' },
    b: { value: 'Honour', label: 'Back the chief: wait and arm', done: 'The village waits and arms. The medium is angry, and everyone is alive.' },
    memory: 'The mbira players in the enclosure play when you come.',
  },
  {
    id: 29,
    people: 'ife-edo',
    kind: 'feud',
    title: "The Calabash of Parrot's Eggs",
    asker: 'Iweguae',
    offer:
      'The council chief is using the sacred calabash rite to topple a ruler who refused the Collaborators’ tolls. The elders warn that exposing him breaks a custom older than the palace. Expose him, or broker a quiet stepping-down?',
    a: { value: 'Honour', label: 'Expose the abuse before the people', done: 'The council chief was named before the people. The custom is shaken; the ruler stands.' },
    b: { value: 'Faith', label: 'Broker it quietly', done: 'The council chief stepped down in silence. The rite was never broken.' },
    memory: 'The palace attendants share their news with you.',
  },
  {
    id: 30,
    people: 'uswahilini-kaskazi',
    kind: 'feud',
    title: 'The Split Baraza',
    asker: 'Baraza Broker',
    offer:
      'Fire swept the newcomer ward. The old stone-house families refuse to let them rebuild in coral, or sit on the harbour bench. Side with the newcomers and the rich dhows sail to other ports.',
    a: { value: 'Kin', label: 'One town: rebuild in coral, one bench', done: 'The ward rose again in coral stone, and both quarters sit on one bench.' },
    b: { value: 'Trade', label: 'Keep the dhows: a separate bench, for now', done: 'The dhows stayed and the harbour is busy. The newcomers wait for their turn.' },
    memory: 'Both quarters of the harbour trade their rumours with you.',
  },
  {
    id: 31,
    people: 'aksum-lalibela',
    kind: 'feud',
    title: 'The Land Hearing',
    asker: 'Shimagile',
    offer:
      'The monastery’s endowment takes harvest tribute to keep its schools and manuscripts. The farmers will not be made tenants while feeding the Silence’s garrisons. Chair the elders’ hearing.',
    a: { value: 'Freedom', label: 'The land is the farmers’ by birthright', done: 'The farmers keep their land, and the valleys fill with volunteers.' },
    b: { value: 'Faith', label: 'Keep the endowment, halve the tribute', done: 'The schools and scrolls are safe. The farmers pay half, and grumble.' },
    memory: 'The farmers of the terraces share their bread with you.',
  },
  {
    id: 32,
    people: 'bioho-choco',
    kind: 'feud',
    title: 'The Creek Blockade',
    asker: 'Ma-Kuagro Captain',
    offer:
      'The elder age-set felled trees across the creek to honour our pact with the Collaborators. The young age-set wants to breach it and raid a sloop full of new runaways. Decide between them.',
    a: { value: 'Freedom', label: 'Breach it: free the runaways', done: 'The sloop was taken and the runaways are home. The pact is broken; the creek is armed.' },
    b: { value: 'Honour', label: 'Keep the pact, smuggle them through the mangroves', done: 'The pact holds. Lookouts slip the runaways through the mangrove cuts by night.' },
    memory: 'Both age-sets row you across the creek.',
  },
  {
    id: 33,
    people: 'yanga-chica',
    kind: 'feud',
    title: 'The Yanga Clause',
    asker: 'San Lorenzo Cabildo Councillor',
    offer:
      'A family has run to us from the cane, and a Collaborator inspector sits in our cabildo. The old truce says we must return runaways. The mayor fears an army will burn our homes if we defy him; the ridge scouts will not hand over a single soul.',
    a: { value: 'Freedom', label: 'Hide the family on the hill plots; send the inspector astray', done: 'The inspector rode off down the wrong trail. The family sleeps in a redondo with a new trapdoor.' },
    b: { value: 'Kin', label: 'Move the family on before he looks', done: 'The family slipped south before dawn with a scout. The town’s homes stand, and the truce holds a while longer.' },
    memory: 'There is a trapdoor in the redondo floor, and they say it is yours if patrols come.',
  },
  {
    id: 34,
    people: 'malambo-chincha',
    kind: 'feud',
    title: 'The Three-Alcalde Schism',
    asker: 'Huachipa Palenque Alcalde',
    offer:
      'Our war alcalde raided a highland mule train to feed the palenque. The spy alcalde says we have made blood enemies of our neighbours, and the militia will come. Pay them back with our scarce silver and make a market pact, or dig in for the siege.',
    a: { value: 'Kin', label: 'Pay restitution and share a market', done: 'The silver went up the mountain. Highland herbs and tacu tacu now sit on the same stalls.' },
    b: { value: 'Freedom', label: 'Keep the silver; fortify the marshes', done: 'The marsh is ringed with stakes and the palenque is free. The highland roads are closed to us.' },
    memory: 'Both the palenque and the highland stalls call you compadre.',
  },
  {
    id: 35,
    people: 'janjira-habsha',
    kind: 'feud',
    title: 'The Jamat and the Writ',
    asker: 'Jamat Council Elder',
    offer:
      'A young boatman went around the jamat to a Collaborator court for a writ and a loan over our shared dhow. The elders say he leaves the dhamal circle unless he tears it up. He says the writ is all that keeps the boat afloat.',
    a: { value: 'Faith', label: 'The jamat judges: he tears up the writ', done: 'The writ was torn before the shrine. He dances in the circle again, and the dhow is shared by all.' },
    b: { value: 'Trade', label: 'Keep the loan; write a shared-crew charter', done: 'The loan stands, and the crew is written in by name. The elders grumble, but the dhow sails.' },
    memory: 'The jamat elders lower their voices when you walk in, and the malunga is played slow for you.',
  },
  {
    id: 36,
    people: 'kel-tagelmust',
    kind: 'feud',
    title: 'The Oasis Cistern',
    asker: 'Amenokal',
    offer:
      'A noble rider will not let a rival salt train water at the cistern until he gets blood for a raided herd. Every day of delay costs both clans their grain, and a tax patrol is coming.',
    a: { value: 'Honour', label: 'A blood-price in silver, not steel', done: 'The price was paid in silver hilts. The rider’s honour is whole, and the train drank.' },
    b: { value: 'Trade', label: 'Water the train now; settle after the patrol', done: 'The train watered and moved before the patrol came. The quarrel waits for another day.' },
    memory: 'Joint caravans of both clans ride the dunes with your blessing.',
  },
];
