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

- **The hamlet:** `src/procgen/hamlet.ts` places a hamlet east of the courtyard by seeded rejection sampling. It avoids the road, the plaza, steep ground, sand, mud, banks and existing colliders. The full settlement layout comes next.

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
