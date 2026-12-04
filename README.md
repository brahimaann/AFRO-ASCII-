# Sundiata Protocol

An original, story-driven action game set in **Kumbi-Sankore**, a fictional afrofuturist West African confederation where the Sudano-Sahelian empires never fractured and sound is power. The Iron Silence has cut the Kora Grid and is erasing the people's memory; a griot who lost his voice to them fights to retune it with a blade that sings.

Everything on screen is drawn with text characters, in real time, in the browser.

![The hero casting a resonance ring in the courtyard, beside the water basin](docs/gemini-fixes.png)

## How the renderer works

1. The 3D scene is rendered into a small buffer at twice the character grid (2x2 samples per cell). Each cell keeps the highest-priority material in its block (emissive, then hero, then props, then grass, then ground), so thin shapes never fall between cells. Each pixel stores brightness, a material id, an extra value (grass lean or floor motif) and warm lantern light.
2. A full-screen pass turns each cell into a glyph. Every material has its own glyph set and colour ramp (`src/glyphs.ts`, `src/asciiPass.ts`), so grass reads as `/ | \`, banco walls as `H # ]`, the hero's robe as `s z S Z`.
3. A Sobel filter on scene depth draws silhouette strokes (`- / | \`) on the nearer side of every depth step.
4. Lighting keeps three value tiers: dark ground, mid architecture, bright hero. A cool moon casts shadows from a depth map that follows the player, amber lamps pool light with quadratic falloff, and the hero has a Fresnel rim light.
5. A bloom pass runs after the ASCII pass. Emissive glyphs (braziers, the Ngoni-Blade, effects) are pushed above 1.0 so only they bleed light into neighbouring cells.
6. The water basin shows a planar reflection: the scene is drawn a second time, mirrored about the water level, and water cells draw the reflected material's own glyphs at 45% brightness between the ripple arcs.
7. Cells are 7 x 9 px (about 270 columns at 1080p) and the glyph atlas is rebuilt at the exact device-pixel cell size, so glyphs stay crisp.

## Woodblock shading and palette lock

The scene writes two buffers in one pass (GLSL3 multiple render targets):
- **Base buffer (RGBA8):** brightness, material, extra and lamp amount.
- **Light buffer (RGBA16F):** coloured lamp light. Braziers are amber; tower lanterns are gold.

Moon and ambient light fall into four flat woodblock bands. Cloth and canopies wrap the light (half-Lambert); banco walls stay hard-faceted.

The ASCII pass then locks each glyph's hue to the nearest of the palette colours in OKLab, with chroma weighted 1.35x, and keeps the glyph's own lightness.

| Before | After |
|---|---|
| ![before](docs/render-before.png) | ![after](docs/render-woodblock-oklab.png) |

## The drained courtyard

A Collaborator extraction pylon stands behind the captain's post. While it stands, the courtyard is drained to ash and slate. Only embers, the Ngoni-Blade and telegraphs keep their colour.

Break its dampener plates with the blade and it rings true again as a Kora node. A signal-green and gold wave then sweeps outward, and colour returns wherever it passes.

| Drained | Wave | Restored |
|---|---|---|
| ![drained](docs/restore-drained.png) | ![wave](docs/restore-wave.png) | ![restored](docs/restore-restored.png) |

### Lighting
- The shader takes the 16 lights nearest the player, sorted on the CPU each frame. These include tower lanterns, braziers, the pylon and the blade's gold bounce light.
- There are four analytic ring emitters: the chord, parry shockwaves and the restoration wave.

## Readability pass

- Surfaces in shadow fall toward Deep Indigo (#1C2951), while lamplit surfaces stay warm.
- The hero's boubou, skin and straw take only a little of the lamp tint, so he reads bone white.
- Flat ground and facades leave empty cells, which gives the scene negative space.
- Bloom is gentler (glow 2.2, strength 0.55), so braziers keep their glyphs. Each fire instead casts a soft, flickering screen-space halo behind its glyphs.
- A dark Sobel carve sits on the far side of depth edges.
- Basin reflections are legible.
- Grass thins and shortens into a bare-earth band before it reaches the plaza and road. Rings ripple the grass as they pass.

| Before | After |
|---|---|
| ![before](docs/readability-before.png) | ![after](docs/readability-after.png) |

## Resolution, layering and combos

This pass came from a phone playtest and a set of reference reels. In the playtest the hero was about 3x3 characters, the fights felt lopsided, and the first Balafon key was out of reach.

**Resolution and layering**
- Every quality tier sets its own character size: *high* 4x6 CSS px, *mid* 5x7, *low* 6x8. The old size was 7x9. Figures are now built from hundreds of glyphs. `?cell=WxH` overrides the size for look-dev.
- A dim layer of each cell's own colour sits behind its glyph, so walls, ground and bodies read as lit masses instead of letters on black. Open ground leaves fewer empty cells.
- Fighters get a one-cell dark outline wherever they stand in front of something, so they lift off busy ground. It is off on *low*.
- Walls, beams and canopies between the camera and the hero are cut away in a dithered cone (`shared.uCut`). He can no longer vanish under a live oak.
- The camera sits closer: 44 on a desktop, 38 on a phone. The mouse wheel and pinch still zoom out to 110.
- Stone, coral and painted trim had been drawn with the wrong glyphs and colours, because the material tables stopped at 24 entries. They now cover all 28.

| Before | After |
|---|---|
| ![before](docs/hires-before.png) | ![after](docs/hires-after.png) |
| ![phone before](docs/phone-before.png) | ![phone after](docs/phone-after.png) |

**Fairer fights**
- Only one foe winds up at the hero at a time. The others circle and wait their turn.
- Iron Silence enforcers and captains hit less hard (16 and 20) and give a little more to the blade (armour 0.6, Kora posture 0.6 and 0.5).
- The hero gets his breath back: after 5 s without being struck he heals 4 HP/s, and each foe he fells gives back 8 HP.
- A fallen hero rises at the last place he stood unhurt with no fight close by, not back at the outpost. A lost fight at a key restarts at the key.
- An arrow at the screen's edge points to the next key (or the Spire) and shows how far it is.

**Combos**
- **Stance mixes.** Switch stance (1-4, or tap it on a phone) while a swing is out, then strike. The new stance's first swing comes out fast, with a bonus of its own: Kora into Djembe is FALLING RAIN, Kora into Talking Drum is STRING SNAP, Djembe into Talking Drum is THUNDER SPEAKS (it counts as a counter), Djembe into Kora is DRUM ROLL, Talking Drum into Kora is RIVER RUN, Talking Drum into Djembe is HEAVY ANSWER, and into or out of the Masenqo are BOWED NOTE and RETURNING NOTE.
- **Wind Step.** A strike straight out of a dash lunges further and hits harder.
- **Chain.** Each landed hit adds to a chain that adds 3% damage per hit, up to +36%. It lasts 2.6 s between hits, and a hit taken ends it. The counter shows on the right once it reaches 3.
- **Finishers** are named on screen: KORA CASCADE, DOUBLE BEAT, LONG NOTE, and ANSWERING DRUM for a parry counter.
- **Feedback.** Damage numbers rise off whoever is struck (bone, gold for heavy, red when the hero is hurt, green when he heals). GUARD BROKEN shows when posture breaks. Heavy blows, broken guards and kills throw red strike sparks and a column of red glyphs.

![A Kora-into-Djembe mix breaking an enforcer's guard](docs/combo-mix.png)

`npm run test:combo` checks the mixes, Wind Step, the chain, the one-at-a-time rule and rising near the key. It also has a scripted player walk to the first key and beat its guards twice, once parrying and once only mashing attacks.

## The land around the outpost

The land is generated on the CPU with [FastNoiseLite](https://github.com/Auburn/FastNoiseLite) (`src/procgen/terrain.ts`):

- **Savanna:** rolling laterite near the outpost. The outpost core and the road stay level.
- **The Harmattan Dune Sea:** long ridged dunes rise to the north and around the edges. Moonlit faces glow ochre, and the hollows sink to indigo.
- **The river:** it meanders down the west side.
  - Its bed is clamped below the 0.06 waterline.
  - Pale bank terraces mark its edge.
  - You can wade in it.
- **Biomes:** each fragment picks sand, mud or bank glyphs from per-vertex biome weights.
- **Water:** `src/waterMaterial.ts` covers both the basin and the river. The river has streaks drifting downstream, and a wake forms around the hero.
- **Grass:** it is either a dense, tall stealth patch or sparse short tufts, never in between.
- **Chunks:** the terrain is 25 chunks of 40×40 units. Normals come from the height function, so shading has no seams.

| Courtyard | River | Dune Sea |
|---|---|---|
| ![courtyard](docs/terrain-courtyard.png) | ![river](docs/terrain-river.png) | ![dunes](docs/terrain-dunes.png) |

## Banco compounds (building grammar)

`src/procgen/buildingGrammar.ts` is a small shape grammar for Sudano-Sahelian banco compounds:

```
Compound -> House + Granary* + YardWall?
House    -> Body + Facade x4 + Roofline
Facade   -> Pilaster* + TorRow* + Door? (front only)
Roofline -> Parapet + Merlon* (corners and pilaster tips)
Granary  -> Drum + ThatchCone
```

- **Seeded:** every rule draws from the compound's own seed, so the same village builds on every load.
- **Instanced:** parts are batched into one `InstancedMesh` per part kind per 40-unit chunk, so the five-compound hamlet (320 parts) costs 32 draw calls.
- **Toron beams:** they are flagged as detail, and the Sobel pass skips edges next to them. They also sit on a coarse 1.2-unit grid, so they read as dotted rows instead of fizzing strokes.
![The hamlet](docs/hamlet.png)

- **The hamlet:** `src/procgen/hamlet.ts` places a hamlet east of the courtyard by seeded rejection sampling. It avoids the road, the plaza, steep ground, sand, mud, banks, footpaths and existing colliders.

## Settlement layout

`src/procgen/settlement.ts` lays out the villages and the paths between them. All of it is seeded, so the map is the same on every load.

1. **Sites:** the outpost gate (the outer end of the road) and the east hamlet are fixed. Three more village sites are found by rejection sampling, clear of the river and the walled core. The terrain then levels a pad under each village, which leaves a flat pan where a village sits in the dunes.
2. **Graph:** a Delaunay triangulation of the sites (Bowyer–Watson), then its minimum spanning tree (Kruskal), plus the shortest leftover edge so there is one loop.
3. **Paths:** each link is routed by A* over a 2 m grid. Slopes, dunes and mud cost more, and fording the river costs a lot. Ground an earlier path already wore is cheap, so paths merge like real desire lines. The routes are then Chaikin-smoothed and draped on the terrain.
4. **Lanes:** each village lays out its lanes by wave function collapse on a 4×4 grid of 11 m cells, with 16 lane tiles. Lanes must open where a path arrives at the village edge and nowhere else on the border. Lanes cut off from every entrance are cleared. Paths stop at the edge and join the lane there.
5. **Houses:** every open cell next to a lane gets a grammar-built compound with its door facing the lane. The compound is expanded once into a scratch sink first, and kept only if none of its walls land on a lane or a neighbour. The busiest crossing becomes the village square, with a brazier.

Footpaths have their own material, with pale pebbled glyphs (` .:oO`), so the network reads at night against the laterite and the sand.

![Settlement map: sites, paths and village lanes](docs/settlement-map.png)

![A village in the north: houses along the lanes, a brazier on the square](docs/settlement-village.png)

![A path leaving the outpost](docs/settlement-paths.png)

## Alkebulan: a seeded, streamed continent

The world is no longer a fixed map. Every new game rolls a fresh continent, **Alkebulan**, from one seed. Add `?seed=N` to the URL to replay a seed; the console logs the seed each game. The hand-built outpost stays at the centre and blends into the rolled land between 88 and 128 m out.

- **Continent (`src/procgen/continent.ts`):** the seed decides which way the sea lies, how far the shore is, how the shoreline bends into bays and headlands, and where the border between peoples runs. Height, biome and culture are plain functions of (x, z), so any piece of land can be rebuilt on demand and always comes out the same.
- **Two peoples for now:**
  - **Wagadu-Manden:** Sahel savanna and dune fields around the outpost. Villages are banco compounds facing a shared square with a baobab at its heart.
  - **Freeman's Coast:** the tidal marsh and barrier shore of the Remembered. Villages are streets of shotgun houses with haint-blue porches and a praise house at the head of the street. The coast's port town adds a tabby fort, a lighthouse and a pier.
- **Culture profiles (`src/procgen/cultures.ts`):** each people is data: name, values, motifs, accent colours, map glyph, trees, grass and a settlement builder. The generator never hard-codes a people, so adding one means adding a profile (and a grammar when its architecture is new).
- **Streaming (`src/procgen/stream.ts`):** the land is built in 40 m chunks around the hero and dropped behind them. Each chunk holds its terrain, river, sea, grass, trees and any settlement centred in it, with colliders and lights added and removed as it loads. Building is spread over frames under a time budget (about 6 ms a chunk on a software GPU).
- **Map:** press **N** for an ASCII chart of the land around you, drawn from the same functions the world is built from. The HUD names the place and the people as you cross into them.

![Hope Landing, a Freeman's Coast port: shotgun houses, the lighthouse and the sea](docs/alkebulan-port.png)

![Samaba, a Wagadu-Manden village: a compound and the baobab on the square](docs/alkebulan-manden.png)

![The N map: savanna, dunes, the coast marsh, the shore and the sea](docs/alkebulan-map.png)

## The main quest: the Great Balafon and Hudas

`src/quest.ts`. The Iron Silence broke the Great Balafon at the **Solar Spire** and scattered its seven bronze keys. The Spire is the one landmark that stands in the same place on every seed, north of Kumbi-Sankore.

- **Seven keys, seven peoples:** the seed puts each key in a different people's land (never Wagadu-Manden), on a plinth just outside one of their nearer villages. So every playthrough reaches them in a new order.
- **Finding them:** the griot knows where the first key is. Each key taken reveals the next through a letter found on an agent, and coming within 120 m of a key also reveals it. Known keys show on the map (`k`), in the HUD (`KEYS n/7 · place, distance and bearing`) and in the ledger.
- **Hudas's agents oppose the wanderer:**
  - Iron Silence agents gather at a key when he comes near: 2 at first, up to 4 later, with a captain leading the larger squads.
  - The key can only be taken once they are down.
  - About 25 s after each key, more agents come after him.
- **The letters** close in on Hudas key by key: council ink, Soumba Kanté answering to someone on the council, the host's war chest, and finally the Marshal's own hand.
- **Hudas, met only at the end:** the council has a **Marshal of the host**, a general with no people's seat (so he never heads the council). His public deeds are spotless and his Honour stands high.
  - When the wanderer brings all seven keys to the Spire, the Marshal comes to "receive them for the council". He is Hudas.
  - The ledger unmasks him and his Honour drops to 0.
  - He fights as a far tougher captain (520 HP). The letterboxed standoff (`E`) works against him.
- **The ending:** when Hudas falls, the griot sings the journey. The song changes with the hero's path (Oneness or Shadow), the peoples who honour or fear him, and which people now heads the council. A key returned is worth +8 Honour, and Hudas +20.

![The griot's song](docs/griot-song.png)

## The fifteen peoples

Every people of the Confederation now has land on Alkebulan, each with its own biome and its own building grammar (`src/procgen/peoples.ts`, `src/procgen/peoplesGrammar.ts`). The seed lays them out (`src/procgen/continent.ts`):

- **The heart:** Wagadu-Manden stays at the centre around Kumbi-Sankore.
- **The shore:** it is shared in long stretches. Freeman's Coast sits straight out from the outpost. The seed orders the others along the shore.
- **Inland:** the other peoples lie in a shuffled ring beyond Wagadu-Manden, a warped power diagram with 60 m blends at the borders. Kel Tagelmust always takes the northern slot, past the Dune Sea.

| People | Biome | Architecture |
|---|---|---|
| Ayiti-Kromanti | Volcanic hills behind the beach, palms | Gingerbread houses around a peristil with its painted centre pole, inside a hilltop stockade |
| Uswahilini-Kaskazi | Low coral shelf with sand drifts, palms | Coral-stone houses with carved doors along two crossing lanes, a pillar tomb |
| Bioho-Choco | Mangrove flats barely above the tide | Stilt houses on a boardwalk, ladders down to the water |
| Ife-Edo | Rainforest | Impluvium compounds (four wings sloping into a court, red relief panels), a bronze shrine |
| Asanteman-Adinkra | Hill forest | Four-room courtyard houses with steep thatch and a painted adinkra band, a stool house |
| Angola Janga | Forest ridges | Quilombo houses around a capoeira roda, inside a palisade |
| Aksum-Lalibela | Flat-topped ambas with sheer escarpments, acacias | Tukuls around either a field of stelae or a cross-shaped rock-hewn church in its trench |
| Kush-Dzimbabwe | Granite plateau with kopjes | A dry-stone enclosure with a chevron band and a conical tower, daga huts, steep pyramids |
| Kel Tagelmust | Great dunes and white salt pans | Leather tents around a well |
| Malambo-Chincha | Coastal desert flats and drifts, green irrigated valleys | A callejón of flat-roofed adobe houses, the cofradía chapel with its bell gable at the head |
| Yanga-Chica | Sierra foothills, forest | Round redondos with tall thatch cones around the artesa dance-trough, a cabildo council house |
| The Crossing Guilds | Grassy cliff tops above the sea, live oaks | A terraced brick street with slate roofs and chimneys along the shore, a guild hall and printshop, a pier |
| Janjira-Habsha | Black basalt headlands, palms | Basalt houses shoulder to shoulder around a domed dargah with a green flag, a sea-fort bastion |

- **Profiles:** each people has its dossier values, motifs and accents, a map glyph, its own place names and person names, and a council seat title (Colonel, Ganga, Kuntigi, Ohene, Ras, Mambo, Amenokal...). Malambo-Chincha, Yanga-Chica, the Crossing Guilds and Janjira-Habsha are the bible's four diaspora expansions, with seats for a Mayordomo, a Comisario, a Guild Speaker and a Nawab. All fifteen sit on the council.
- **Materials:** three new ones: dry-stone, coral-lime and a sparing painted red.
- **New trees:** palms, rainforest giants, mangroves and umbrella acacias.
- **Masenqo, the bow stance:** a master in any Aksum-Lalibela village teaches it the first time the wanderer arrives. It goes on key **4**.
  - It looses a narrow note that strikes at up to 15 m with light damage.
  - Each shot takes a half-step back.
  - Its parry window is shorter.
- **The map (N):** draws each people with its own glyph and colour, and the legend lists the peoples on the chart.

![The peoples, seed 42](docs/peoples.png)

![The four diaspora peoples' villages](docs/diaspora.png)

## Honour and the council

Kills feed the director's heat. **Honour** is different: it records what the wanderer's deeds mean (`src/honour.ts`). Press **H** for the griot's ledger.

- **His deeds:** breaking a pylon (+12), winning a standoff (+6), felling the Iron Silence (+2), felling it while it fights an Underworld crew (+3 more, "stood with the Zogos"), and felling attackers inside a village (+1, "defended").
- **Brutality:** cutting down an Underworld fighter who never raised a hand to him (+4). Fighting back against a crew that attacks him is neither. Brutality also adds heat, so word of a killer brings more squads.
- **Regard:** each deed also lands with the people whose land it happened on, so each people's view of him is earned where they can see it.
- **The council (`src/council.ts`):** every people sits one member at Kumbi-Sankore. Each member's Honour comes from **their own deeds**, never the wanderer's: every 45 to 90 s of game time one of them acts (upholds the Manden Charter, shelters refugees, takes Iron Silence money, silences a griot), weighted by their integrity and their people's values. **The people whose member holds the most Honour heads the council**, and the headship changes hands when that changes. The council and its chronicle replay with the seed.
- **HUD:** Honour sits beside Nyama, with Shadow when Brutality is non-zero. Word from the capital and changes of headship show as callouts.

![The griot's ledger](docs/honour-ledger.png)

## Townsfolk, rumours and side deeds

Every village has people now: four residents, or six in a port, rolled from the settlement's seed. They come from Brahima's *Living World and NPC Narrative Bible*, which is the source for all of this (`src/folk/bible.json`, `src/folk/deeds.ts`).

- **Names** follow each people's own grammar. Examples: a Manden given name and jamu; an Akan day-name "of the Oyoko clan"; an Ethiopian given name with the father's name and Ato or Wäyzero before it; a Kel Tagelmust name with "ag" or "welet" and the confederation; Afro-Peruvian and Afro-Mexican names with both the father's and the mother's surnames; a Siddi name with the fort or shrine town the family comes from. Generated villagers never carry a famous historical full name, and the lines carry no real years.
- **Roles** come from the bible's village roles, such as a numu smith, a qene poet, a palenquera or an azalay guide.
- **Talking.** Walk up to someone and press **E**, or TALK on a phone. You get a greeting chosen to favour the values that people holds most. Then you can ask:
  - **[1] What news of the council?** The answer is either the bible's council gossip or what a real council member did lately.
  - **[2] Have you heard of the Balafon keys?** A rumour from the key's people names a real key you don't yet know, with its distance and direction, and marks it on the chart.
  - **[3] You look troubled.** One resident per village carries a side deed.
- **Side deeds** are all 36 of the bible's dilemmas, at least one for each of the 15 peoples. Each one pits two good values against each other (Honour, Kin, Trade, Faith, Freedom). You choose which comes first, then do the task:
  - **escort:** the asker walks with you to another village, marked `!` on the chart;
  - **ransom:** clear a Collaborator camp of three, then go back to the asker;
  - **settle a feud:** it is decided on the spot.

  A finished deed gives Honour 10, or 14 if the value you chose is one that people holds most. It adds a point to what you put first, which the ledger shows. Afterwards the asker greets you with what the village remembers. Finished deeds are saved.

![Talking with a tabot guardian in Aksum-Lalibela](docs/townsfolk.png)

### Roadside fires

The bible's twelve roadside vignettes are on the road now (`src/folk/vignettes.ts`). After about 320 m of walking, away from any village, a fire is lit a little way ahead, marked `*` on the chart. Two travellers from different peoples sit at it. One is a mbira player and a ring shout leader; another is a decimista and a qene poet; another is a maroon sentinel and a Zogo street captain. The wanderer gets the one whose people's land he is in, when there is one left.

- Press **E** by either of them. You see the scene, then they talk in turn, and the header shows who is speaking.
- At the end, **share the fire**: you learn what both of them know, for 4 Honour and a point to the value they share. Or **ask about the keys**: you get a rumour that marks the nearest unknown key.
- Walking away before the end leaves the scene for later. A scene you have heard never comes again, and the ledger counts them. Heard scenes are saved.
- The travellers name famous figures, such as Benkos, Equiano and Cugoano. The lines carry no years.

![A ring shout leader at a roadside fire](docs/roadside.png)

## Heat and fault lines

**Heat** (`src/heat.ts`) is how hard the Iron Silence presses on each people's land, from 0 to 100. Each land starts at its own level, rolled from the seed, and the HUD shows the Heat where you stand next to Honour. Press **H** for every land's Heat.

- **What raises it**, in the land where it happens:
  - Brutality: +10, because word of a killer travels;
  - taking a key: +12;
  - winning a duel: +4;
  - striking the Silence: +2.
- **What lowers it:**
  - breaking a pylon: -20, because its dampener stops;
  - a side deed: -15;
  - sharing a roadside fire: -5;
  - defending a village: -2;
  - Hudas's fall: -30 in every land.
- **Drift:** Heat moves back toward the land's own level by one point every 40 s.
- **The crews follow the Heat.** The Zogos, Sea People and Rebels take the wanderer according to the Heat of the land they stand in:
  - **calm** (under 30): they are **allies**. They never go for him, and they still fall on any Silence patrol they meet.
  - **watched** (30 to 64): they are **wary** and only fight if he comes too close.
  - **crackdown** (65 and over): there is a price on his head, so they **attack on sight**.
  - Strike one of a crew and the whole crew turns on him, whatever the Heat. A callout tells you when a land changes band.
- **Squads on the open road:** away from the outpost, the open road sends squads past him every so often. The hotter the land, the more often they come, and the more of them are Iron Silence patrols.

**Fault lines** (`src/folk/faultLines.ts`): the bible says no people is one mind. Every village is split along one of two old quarrels of its people, rolled from its seed. Examples:
- rist farmers against gult lords in Aksum-Lalibela;
- stone town against mud town on the Swahili coast;
- truce brokers against the unyielding in Angola Janga;
- the jamat against the writ courts in Janjira-Habsha.

Each resident stands on one side, which shows in the talk panel. Ask **What divides this village?** to hear their half. Under crackdown the quarrel flares. Once you have done the village's side deed, both sides "sit at one fire".

## Pylons across Alkebulan

The outpost pylon is no longer the only one (`src/pylons.ts`). About a third of the villages in every land have an Iron Silence extraction pylon standing 45 to 55 m outside them, placed by the world seed. On seed 42 that is 86 of the 261 villages within 2.4 km, in 13 of the 15 lands.

- **Ash:** each standing pylon drains the ground around it to grey ash, 34 m across, so you can see it from a distance once the outpost pylon has fallen. It is marked `Y` on the chart once you have been near it.
- **Guards:** two Iron Silence enforcers walk round each pylon, or three under crackdown.
- **Breaking one** (strike it, as at the outpost):
  - a green and gold wave heals its ash;
  - Honour +12;
  - the land's Heat drops by 20;
  - a callout gives the land's tally, for example "PYLONS BROKEN 2 OF 5".
- **Saved:** broken pylons are saved, and the ledger lists the tally for each land.
- **Outpost pylon:** breaking it now cools Wagadu-Manden's Heat too, instead of raising it.

![A pylon's ash past the edge of a restored village](docs/pylon.png)

## The story in chapters, and Hudas's agents

The main quest is told in five chapters that open as the keys of the Great
Balafon come home. Each one shows as a banner at the top of the screen (the
game never stops for it) and goes into the journal, **THE STORY SO FAR**, in
the ledger [H].

| Chapter | Opens at | What happens |
|---|---|---|
| I · The Land Remembers Nothing | the start | the Balafon is broken and its keys scattered |
| II · Hands of the Regent | 1 key | named agents walk the roads, one at a time, with two enforcers |
| III · The Regent's Voice | 3 keys | Soumba Kanté speaks under guard in a village, marked `!` on the chart |
| IV · The Seal of the Host | 5 keys | the orders carry the seal of the Confederation's own host |
| V · The Solar Spire | 7 keys | bring the keys home, and see who comes for them |

**Hands of the Regent** are Confederation folk who sold their own to the Iron
Silence. They come from any land and carry that people's names, because no
people is cast as villains. Fell one (Honour +6) and they confess something
that points a little closer to Hudas, and give up where a key lies.

**Soumba Kanté**, the Regent, is the Iron Silence's public face and cannot be
fought yet. Walk into the square where she speaks, hear her out, and she rides
off under guard. What she lets slip points at her patron.

![Soumba Kanté's proclamation](docs/regent.png)

Run `npm run test:story` for the headless check (9 checks).

### The finale at the Solar Spire

Bring all seven keys to the Spire and the Marshal of the host walks up to take
them. He speaks first. What the wanderer learned on the road answers him: the
Hands' confessions, the last letter in his own hand, and Soumba Kanté's words
if you heard her. Then he is named **Hudas** and the duel begins.

- **Confessions count.** Each Hand of the Regent who confessed before falling
  costs him 25 life when the duel starts (150 at most).
- **The Regent rides in.** At about 60% of his life Soumba Kanté arrives with
  three of her guard.
- **The council sees.** At about 30% riders from Kumbi-Sankore crest the
  ridge with the council's griots. The Marshal never fights where the council
  can see: his guard breaks twice as fast, he swings harder and sooner, and the
  Regent lays down her seal.
- A blow or a standoff during his speech cuts it short.

Run `npm run test:finale` for the headless check (7 checks).

## The remembered

A hundred historical figures of Africa and the diaspora live in the
Confederation's memory: sovereigns and strategists, midwives and smiths,
jurists, poets, maroon captains, saints and musicians, six or seven for each of
the fifteen peoples (`src/folk/figures.json`, from the research dossier). They
are never met. They are remembered, and no year ever appears in game text.

- **Memorials.** Every village and town keeps a carved stone to one of its
  people's figures. Stand by it and press [E] to read who they were and the
  griot's verse for them.
- **Talk.** Ask a resident "Who do you remember here?". Now and then they
  speak of a figure across the sea who mirrors one of their own: Benkos Biohó
  and Gaspar Yanga, Mbuya Nehanda and Cécile Fatiman.
- **The keys.** Each key of the Great Balafon rings for one of seven figures,
  from Tin Hinan (the Key of First Crossing) to Philip Simmons (the Key of the
  Singing Iron).
- **The council** now and then raises a cup to one of them.
- **The griot's song** sings the verses of those the wanderer remembered.
- The ledger [H] counts **THE REMEMBERED**, and the save keeps them.

Villagers still never carry these names.

![A memorial in a village](docs/memorial.png)

Run `npm run test:memory` for the headless check (7 checks).

## Saving the journey, and his name

The journey is saved in the browser every 15 seconds, at each key and each broken pylon, and when the page is closed or hidden. A save holds:
- the world seed, so the same Alkebulan comes back;
- where the hero stands, his health, nyama, stance and the stances he has learned;
- his Honour, Brutality, recent deeds and how each people sees him;
- the hour the council has lived to. The council is rolled from the seed, so it is replayed to exactly the same seats, deeds and head;
- the keys known and taken, Hudas's letters, the quest phase and the home pylon;
- the hero's name, once he has one.

A returning player is greeted by the griot with CONTINUE or NEW JOURNEY. NEW JOURNEY asks twice before it forgets everything. `?new=1` also starts over. `?seed=N` plays that seed without loading or writing the save, so tests and shared seeds never touch your journey. If you quit mid-duel, the Marshal comes for the keys again when you return to the Spire.

![The griot remembers you](docs/welcome.png)

**The name.** The hero has no name all game. When Hudas falls, the griot sings the song of the journey and stops to ask the one thing no song has held: his name. The player types it, and the song is sung through with it. Walking in Oneness with Honour 40 or more makes him Mansa. In Shadow the griot sings the name low. Otherwise the name is kept for a song not yet finished. From then on the ledger carries his name.

![The griot asks his name](docs/naming.png)

## Playing on a phone

Open https://brahimaann.github.io/AFRO-ASCII-/ on a phone and hold it sideways. Phones and tablets get touch controls on their own (`?touch=1` forces them on a desktop, `?touch=0` turns them off):

![Touch controls on a phone held sideways](docs/mobile.png)

- **Left thumb:** a stick appears wherever the thumb lands. Push it to the rim to sprint.
- **Right thumb:** STRIKE, GUARD (hold it), DASH and CHORD.
- **Middle button:** shows only when it has something to do. It reads DUEL when a standoff is offered, STRIKE during one, RISE when fallen, and CLOSE on the griot's song.
- **Top bar:** tap a stance to switch. MAP and LEDGER sit in the corner.
- **Anywhere else:** drag one finger to turn the camera, pinch to zoom.

On the first touch the game goes fullscreen and locks landscape where the browser allows it (Android Chrome). Held upright, it asks you to turn the phone.

**Add to home screen.** The game is an installable web app with a manifest, an icon and a service worker. Installed, it opens fullscreen with no browser bar and plays offline once it has been loaded.

**Quality tiers.** Desktops start on *high*: pixel ratio up to 2, bloom, 4x6 px characters, and land streamed 150 m out. Phones start on *mid*: pixel ratio 1.5, bloom, 5x7 px characters, 120 m. Below that is *low*: pixel ratio 1, no bloom, 6x8 px characters, no fighter outline, 95 m. When frames average under about 36 fps for three seconds, the game steps down a tier. It never steps back up, so the picture doesn't pulse. `?quality=high|mid|low` pins a tier.

## Playtest

`npm run build`, then `npx vite preview --port 4173` and `npm run test:feel`. It runs headless Chromium with `?director=off&seed=42` and checks walking, stances, the chord, a timed parry, an unparried strike, the pylon, the standoff, Honour and Brutality deeds, the council, the ledger, that all fifteen peoples get villages on three seeds, the Masenqo stance, the seven keys, taking a key, and the whole finale (all keys, the Marshal unmasked, the duel, the song, naming the hero), with no console errors. `--only parry,standoff` runs just those.

`npm run test:touch` plays the same build on an emulated Pixel 7 held sideways, driving it only with touch. It checks:
- touch mode switches on,
- the stick walks and sprints,
- STRIKE, GUARD, CHORD and the right-side drag and pinch all work,
- tapping a stance switches to it,
- the middle button offers DUEL and RISE,
- MAP and LEDGER open their panels,
- the manifest loads and the service worker registers,
- the portrait hint appears.

`--shots` also refreshes docs/mobile.png.

`npm run test:folk` visits villages on seed 42. It checks that residents have the right names and roles and that talking works, including gossip and a rumour that marks a key. It then finishes a feud, an escort and a ransom deed, and sits through a roadside fire. `npm run test:heat` checks Heat by land, the deeds that move it, an allied crew that never attacks, a struck crew that turns, crews that attack on sight under crackdown, fault lines, pylon placement, breaking a land pylon (ash healed, Heat cooled, saved), and that Heat is saved. `npm run test:story` opens the five chapters with the keys, fells a Hand of the Regent (confession, Honour, a key revealed), hears Soumba Kanté out, and checks the journal is saved. `npm run test:finale` plays the Spire finale through: the speech, the reveal weakened by confessions, the Regent's guard, the council's witness and Hudas's fall.

`npm run test:save` plays an unseeded game, takes a key, breaks the pylon, names the hero and reloads. It checks that the seed, Honour, council, keys, letters, stance, name and position all come back. It also checks that `?seed=` leaves the save alone and that NEW JOURNEY forgets it.

## Animation: mocap-ready hero

The hero now moves on a 19-joint skeleton with Mixamo joint names (`src/anim/rig.json`). His body parts are rigid shapes on the joints, which stay crisp as glyphs.

- **Animator (`src/anim/animator.ts`):** an `AnimationMixer` that blends idle and run by speed. Swings, parry, dash, stagger and death play on top with short crossfades.
- **Timing:** the game still owns all timing. Each attack clip carries `contact`/`release` markers, and the animator stretches the clip so the blade connects exactly when the swing becomes active. Hit-stop freezes it too.
- **Starter clips:** twelve hand-keyed clips (`src/anim/clips`, from `tools/make-starter-clips.mjs`), posed pose-to-pose so they read in glyph cells.
- **Mocap:** `tools/bvh2clip.mjs` turns a `.bvh` from HY-Motion, MoMask, video2mocap, MocapAnything, CMU or Mixamo into a game clip.
  - It retargets the take, drops fingers and face, turns it to face forward and skips reference T-pose frames.
  - It exaggerates arms and torso, snaps the take to its key poses and finds the timing markers.
  - `npm run check:anim` round-trips every clip through a different skeleton (within 0.5°).
- **Preview:** `tools/preview/` scrubs any clip on a plainly shaded hero.

![Clip preview: six frames of kora_1](docs/anim-preview-kora1.png)

The full workflow, with a text prompt for every move, is in [docs/motion-pipeline.md](docs/motion-pipeline.md).

![Starter clips in game: idle, Kora windup and cut, Kora overhead, Djembe smash, thrust, parry](docs/anim-poses.png)

## Run it

**Play in the browser:** https://brahimaann.github.io/AFRO-ASCII-/ (rebuilt from `main` on every merge by `.github/workflows/pages.yml`).

```bash
npm install
npm run dev      # open the printed localhost URL
npm run build    # type-check and build to dist/
```

## Controls

| Input | Action |
|---|---|
| WASD / arrows | Move (camera-relative) |
| Shift (hold) | Sprint |
| L, or a quick Shift tap while moving | Dash (brief invulnerability) |
| J / left click | Attack (chain depends on stance) |
| K / right click | Parry when an enemy's eye goes solid (freezes time for a beat, builds nyama). Hold to guard: blocks 75% of a hit, but not the captain's slam |
| N | Open the map of Alkebulan |
| M | Mute sound |
| 1 / 2 / 3 | Djembe (heavy, breaks guards) / Talking Drum (parry and counter) / Kora (fast chain) |
| Space | Silencing Chord: stuns bandits nearby, costs 30 nyama |
| E (when prompted) | Call a standoff with the Iron Silence Captain, then strike with J on his flash |
| Q / E | Turn the camera |
| Mouse wheel | Zoom |
| R | Rise again after falling |
| P / B | Look-dev: toggle the palette hue lock / the woodblock bands |

## Combat

![Combat](docs/combat-overview.png)

Two bandit scouts pick through the courtyard. An Iron Silence enforcer and a captain hold the north side.
- **Scouts** fall to the chord.
- **Armoured troops** shrug off the chord. They need Djembe blows or Talking Drum parries to break their guard.
- **The captain** telegraphs an unblockable slam with an amber ground ring. Dash out of it.

![Captain slam telegraph](docs/captain-standoff.png)

### The Underworld and the skirmish director

![Underworld lineup: Sea People, Rebels, Zogos, a scout and an enforcer](docs/underworld-lineup.png)

Beyond the walls, `src/director.ts` keeps the land busy. The Underworld fights the hero and the Iron Silence, and the Iron Silence fights them back.
- **Sea People** (river raiders) throw a harpoon on a line. It reaches about 4.8 m, and a hit or a guarded hit reels you in.
- **Rebels** (tech scavengers) carry a bootleg spark rig that flickers `* ~`. Parry their baton and the rig overloads: they are stunned, and everyone within 3.6 m is shocked, friend or foe.
- **Zogos** (syndicate toughs) fight dirty. One attack in three is a sand throw; dash through it or you're blinded and lose aim assist for 1.6 s. A third of their other attacks are feints that drop just before the eye goes solid, so a parry on the tell leaves you open.
- **Silhouettes are modular and seeded:** turban, hood or goggles, one shoulder plate (never two), a trailing scarf, and a kind signature (harpoon, spark rig, notched cleaver).

![A Zogo squad and an Iron Silence patrol collide](docs/underworld-skirmish.png)

**How the director works:**
- A threat budget fills over time. Squads cost budget: bandits 10, scavengers 10, raiders 12, an Iron Silence patrol 16.
- Heat rises with the hero's kills of roaming units, with the land's restoration (+6), and slowly with time. Every 5 heat is a tier (max 3). Higher tiers fill the budget faster, allow more squads at once, and add members to each squad.
- Squads walk the footpaths there and back; raiders walk the river bank at a ford. They spawn at the far end of a route, at least 34 m from the hero.
- **Three-way collisions:** when a squad is out on its own, the director saves budget and sends a rival squad down the same road from the other end (or from the nearest village to the raiders' ford). They meet, fight, and the hero can arrive to a brawl. A callout names both sides when it happens within 45 m.
- Fighters pick the hero over a rival only if he's their quarry and the rival isn't clearly closer. Whoever hurt them last gets their attention. Rival blows can't be parried and do 80% damage, so skirmishes last long enough to find.
- After the pylon falls, Iron Silence retaliation patrols and scavengers coming for the freed tech become more likely.
- Squads out of sight move on after 30 s of quiet (or three minutes), so the land keeps churning. Respawning clears the squads but keeps the heat.
- The outpost garrison and its bandit lookouts keep an uneasy truce, so Act I's courtyard plays as before.
- `?director=off` turns the director off (used by the combat tests). `game.director.stage(at)` puts two rival squads head to head for testing.

### Feel

![A Kora hit: the scout flashes and sparks fly](docs/combat-hit-flash.png)
- **Aim assist:** a swing turns toward the best enemy in a cone around the stick, or around your facing when standing still. It lunges to reach the enemy, or plants if you're already touching.
- **Every connect shows:**
  - hit-stop: 0.05 s for a light hit, 0.08 s for a heavy one, 0.12 s for a kill
  - the enemy's body flashes and gets knocked back
  - sparks fly at the contact point
  - the screen shakes
  - a hit sound plays
- **Misses only make a whoosh,** so you can always tell a hit from a miss.
- **Defense reads at a glance:**
  - An enemy's eye builds through its windup, then goes solid exactly when a parry would land. A "tick" plays at the same moment.
  - A parry clangs and flashes gold.
  - A guarded hit knocks.
  - Taking a hit flashes red.
- **Fluid inputs:**
  - Presses during a dash, parry or stagger are buffered for 0.25 s.
  - You can attack or dash straight out of a guard.
- **Sound:** every sound is synthesised in `src/audio.ts` with WebAudio. There are no sample files.
