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

## Honour and the council

Kills feed the director's heat. **Honour** is different: it records what the wanderer's deeds mean (`src/honour.ts`). Press **H** for the griot's ledger.

- **His deeds:** breaking a pylon (+12), winning a standoff (+6), felling the Iron Silence (+2), felling it while it fights an Underworld crew (+3 more, "stood with the Zogos"), and felling attackers inside a village (+1, "defended").
- **Brutality:** cutting down an Underworld fighter who never raised a hand to him (+4). Fighting back against a crew that attacks him is neither. Brutality also adds heat, so word of a killer brings more squads.
- **Regard:** each deed also lands with the people whose land it happened on, so each people's view of him is earned where they can see it.
- **The council (`src/council.ts`):** every people sits one member at Kumbi-Sankore. Each member's Honour comes from **their own deeds**, never the wanderer's: every 45 to 90 s of game time one of them acts (upholds the Manden Charter, shelters refugees, takes Iron Silence money, silences a griot), weighted by their integrity and their people's values. **The people whose member holds the most Honour heads the council**, and the headship changes hands when that changes. The council and its chronicle replay with the seed.
- **HUD:** Honour sits beside Nyama, with Shadow when Brutality is non-zero. Word from the capital and changes of headship show as callouts.

![The griot's ledger](docs/honour-ledger.png)

## Playtest

`npm run build`, then `npx vite preview --port 4173` and `npm run test:feel`. It runs headless Chromium with `?director=off&seed=42` and checks walking, stances, the chord, a timed parry, an unparried strike, the pylon, the standoff, Honour and Brutality deeds, the council and the ledger, with no console errors. `--only parry,standoff` runs just those.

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
