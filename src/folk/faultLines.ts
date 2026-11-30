import type { CultureId } from '../procgen/cultures';

/**
 * Fault lines (NPC bible, integration rule 1): no people is one mind. Every
 * village is split along one of its people's old quarrels, rolled from its
 * seed, and each resident stands on one side of it. Both sides want good
 * things; they disagree on which comes first.
 *
 * The quarrels come from the bible's gossip and feud deeds. They flare when
 * the Iron Silence presses hard on the land (Heat), and a village whose side
 * deed the wanderer has done speaks of the split as mended.
 */

export interface FaultSide {
  /** Who they are, as the village says it ("the river captains"). */
  name: string;
  /** What one of them says about it. */
  says: string;
}

export interface FaultLine {
  people: CultureId;
  title: string;
  a: FaultSide;
  b: FaultSide;
}

export const FAULT_LINES: FaultLine[] = [
  {
    people: 'wagadu-manden',
    title: 'Griots and Smiths',
    a: { name: 'the griot families', says: 'The Charter is kept by memory. If we forget the old names, no wall will save us.' },
    b: { name: 'the smiths’ forges', says: 'Songs do not turn a blade. The forges should work day and night, and the griots can sing to the hammer.' },
  },
  {
    people: 'wagadu-manden',
    title: 'Old Clans and River Traders',
    a: { name: 'the old clans', says: 'The land was cleared by our grandfathers. It is not for sale to whoever floats down the river with salt.' },
    b: { name: 'the river traders', says: 'Without the river trade this village eats dust. The clans count cattle; we count the boats that keep them alive.' },
  },
  {
    people: 'freemans-coast',
    title: 'Settlers and Surf-Captains',
    a: { name: 'the settler families', says: 'We came back with deeds and schooling. Someone has to keep the books and talk to the courts.' },
    b: { name: 'the surf-captains', says: 'Their paper deeds mean nothing on this beach. Our fathers held this shore before the ships ever came back.' },
  },
  {
    people: 'freemans-coast',
    title: 'Praise House and Brass Band',
    a: { name: 'the Praise House elders', says: 'Keep the shout in the house and the house in the marsh. Loud marching only brings the Silence to our door.' },
    b: { name: 'the brass band', says: 'We played a funeral march for liberty on the quay, and the whole town heard. Hiding never freed anybody.' },
  },
  {
    people: 'ayiti-kromanti',
    title: 'Treaty-Keepers and Ridge-Runners',
    a: { name: 'the treaty-keepers', says: 'The truce keeps the column off our ridge. Break it and they will burn every garden.' },
    b: { name: 'the ridge-runners', says: 'A truce that makes us send back runaways is a chain with a ribbon on it.' },
  },
  {
    people: 'ayiti-kromanti',
    title: 'Lakou and Market Town',
    a: { name: 'the lakou families', says: 'The yard feeds us, the spirits keep us. We owe the market nothing.' },
    b: { name: 'the market women', says: 'The lakou would starve in a dry season without the market. We carry this valley on our heads.' },
  },
  {
    people: 'angola-janga',
    title: 'Truce Brokers and the Unyielding',
    a: { name: 'the truce brokers', says: 'Peace with the coast gives our children a harvest. A free valley at peace beats a free grave.' },
    b: { name: 'the unyielding', says: 'They offered peace for a fence around us. Palmares never asked anyone for permission to be free.' },
  },
  {
    people: 'angola-janga',
    title: 'Roda and Field',
    a: { name: 'the capoeira mestres', says: 'The roda trains our young to move and fight. Every evening in the ring is a day we stay free.' },
    b: { name: 'the field elders', says: 'The ring is lovely, but the manioc does not weed itself. Fighters must eat.' },
  },
  {
    people: 'bioho-choco',
    title: 'Kuagro Lookouts and River Traders',
    a: { name: 'the kuagro lookouts', says: 'Keep the creek closed. Every trader’s canoe is a pair of eyes for the Silence.' },
    b: { name: 'the palenqueras who trade', says: 'We braid the maps and sell the fruit. A closed creek is a hungry creek.' },
  },
  {
    people: 'bioho-choco',
    title: 'Elder and Young Age-Sets',
    a: { name: 'the elder age-set', says: 'Our pact keeps the mangroves quiet. The young would trade our peace for one night of glory.' },
    b: { name: 'the young age-set', says: 'Runaways drown while the elders keep their pact. We were born free to free others.' },
  },
  {
    people: 'ife-edo',
    title: 'Palace Guilds and Free Market',
    a: { name: 'the palace guilds', says: 'The brass casters answer to the palace, as they always have. That is how the chronicle stays true.' },
    b: { name: 'the market associations', says: 'The palace keeps the brass; the market keeps the city fed. Our voice should weigh as much.' },
  },
  {
    people: 'ife-edo',
    title: 'Shrine and Council Hall',
    a: { name: 'the shrine priests', says: 'The oracle speaks for the gods. No council vote can overrule Ifa.' },
    b: { name: 'the town councillors', says: 'The gods are honoured. But the town is ruled by people who can be argued with.' },
  },
  {
    people: 'asanteman-adinkra',
    title: 'Stool Elders and Gold Traders',
    a: { name: 'the stool elders', says: 'The stool holds the soul of the people. It is not a thing to bargain with.' },
    b: { name: 'the gold traders', says: 'We buy the powder and the grain. The elders sit on the stool; we keep the house standing.' },
  },
  {
    people: 'asanteman-adinkra',
    title: 'Two Royal Houses',
    a: { name: 'the elder house', says: 'Our line has held the stool for longer than anyone remembers. That is our right.' },
    b: { name: 'the younger house', says: 'Right is earned in council, not inherited like a cooking pot. The queen mother will say whose turn it is.' },
  },
  {
    people: 'uswahilini-kaskazi',
    title: 'Stone Town and Mud Town',
    a: { name: 'the stone-town patricians', says: 'Our houses keep the ledgers and the lineages. Without our credit no dhow leaves this harbour.' },
    b: { name: 'the mud-town wards', says: 'We crew the dhows and carry the cargo. The patricians sleep behind carved doors while we sleep in the rain.' },
  },
  {
    people: 'uswahilini-kaskazi',
    title: 'Merchants and Mosque School',
    a: { name: 'the merchant houses', says: 'Trade brought the faith here. It can bring silver for a new roof too.' },
    b: { name: 'the mosque school', says: 'Some of that silver comes from the Silence. A clean coin weighs more than a heavy one.' },
  },
  {
    people: 'aksum-lalibela',
    title: 'Rist Farmers and Gult Lords',
    a: { name: 'the rist farmers', says: 'Our fields are ours by birth, father to child. No lord’s writ changes the blood.' },
    b: { name: 'the gult lords', says: 'We keep the roads and the soldiers. The tribute is the price of the peace they plough in.' },
  },
  {
    people: 'aksum-lalibela',
    title: 'Monastery and Market',
    a: { name: 'the monastery', says: 'The tabot is not a thing for markets. Let the world come to us on its knees.' },
    b: { name: 'the market town', says: 'The pilgrims eat our bread and sleep under our roofs. The monks forget who feeds the rite.' },
  },
  {
    people: 'kush-dzimbabwe',
    title: 'Hill Enclosure and Valley Herds',
    a: { name: 'the hill enclosure', says: 'The walls on the hill keep the ancestors and the gold. The valley owes the hill its tribute.' },
    b: { name: 'the valley herders', says: 'The hill eats our cattle and sends down nothing but orders. The herds are the kingdom.' },
  },
  {
    people: 'kush-dzimbabwe',
    title: 'Mine Crews and Elders',
    a: { name: 'the mine crews', says: 'The Zogos broke our debt chains. They are rough, but they stood with us when the elders did not.' },
    b: { name: 'the elders', says: 'Those crews are street thieves. Lean on them today, and tomorrow they own the mine.' },
  },
  {
    people: 'kel-tagelmust',
    title: 'Noble Riders and Caravan Traders',
    a: { name: 'the noble riders', says: 'A blood-debt is a blood-debt. A people that forgets its honour forgets its name.' },
    b: { name: 'the caravan traders', says: 'Every day at the cistern costs a clan its grain. Honour does not fill a waterskin.' },
  },
  {
    people: 'kel-tagelmust',
    title: 'Herders and Oasis Gardeners',
    a: { name: 'the herders', says: 'The desert belongs to those who move with it. Walls and gardens make you a target.' },
    b: { name: 'the oasis gardeners', says: 'The riders rest at our wells and eat our dates, then call us soft.' },
  },
  {
    people: 'malambo-chincha',
    title: 'Callejón and Palenque',
    a: { name: 'the callejón families', says: 'We keep our heads down, save in the cofradía, and buy our kin free one by one.' },
    b: { name: 'the palenque in the marsh', says: 'One by one takes a hundred years. The marsh is free tonight.' },
  },
  {
    people: 'malambo-chincha',
    title: 'Cofradía and the Street',
    a: { name: 'the cofradía officers', says: 'The brotherhood’s savings are sacred. They are not for drums and festejo.' },
    b: { name: 'the festejo players', says: 'They banned our drums, so we play the crates. The cofradía counts coins while our music dies.' },
  },
  {
    people: 'yanga-chica',
    title: 'Cabildo and Cimarrón Scouts',
    a: { name: 'the cabildo', says: 'Our free town lives by the old truce. Defy the inspector and an army comes.' },
    b: { name: 'the cimarrón scouts', says: 'We will not hand back one soul. We lose the trail in the cane, every time.' },
  },
  {
    people: 'yanga-chica',
    title: 'Ejido Trustees and Ranchers',
    a: { name: 'the ejido trustees', says: 'The commons belong to all of us. If they erase us on paper, they take the land next.' },
    b: { name: 'the ranchers', says: 'A deed in my own name is a deed they cannot vote away.' },
  },
  {
    people: 'crossing-guilds',
    title: 'Parlour Abolitionists and Dock Radicals',
    a: { name: 'the parlour patrons', says: 'Petitions and patience win parliaments. Shouting on the docks only gets presses smashed.' },
    b: { name: 'the dock radicals', says: 'Gradual charity is no use to a sailor in irons tonight.' },
  },
  {
    people: 'crossing-guilds',
    title: 'Those Who Sail Home and Those Who Stay',
    a: { name: 'the back-to-Africa society', says: 'Charter a ship and sail home. There is no future for us on these wharves.' },
    b: { name: 'the wharf stewards', says: 'We built these wharves with our bones. Nobody is pushing us off them.' },
  },
  {
    people: 'janjira-habsha',
    title: 'Jamat and the Writ Courts',
    a: { name: 'the jamat elders', says: 'Our disputes are settled in our own courtyard, as they always were.' },
    b: { name: 'the young boatmen', says: 'The jamat cannot lend money for a hull. The writ courts can.' },
  },
  {
    people: 'janjira-habsha',
    title: 'Fort and Shrine',
    a: { name: 'the fort’s gunners', says: 'Thirteen sieges broke on our basalt. Steel and powder keep the shrine standing.' },
    b: { name: 'the shrine keepers', says: 'The fort is strong because the saint watches it. Spend less on powder and more on the dargah.' },
  },
];

/** The fault line a village is split along, by its people and seed. */
export function faultLineFor(people: CultureId, seed: number): FaultLine | null {
  const pool = FAULT_LINES.filter((f) => f.people === people);
  return pool.length ? pool[seed % pool.length] : null;
}
