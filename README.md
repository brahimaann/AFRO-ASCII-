# Sundiata Protocol

An original, story-driven action game set in **Kumbi-Sankore**, a fictional afrofuturist West African confederation where the Sudano-Sahelian empires never fractured and sound is power. The Iron Silence has cut the Kora Grid and is erasing the people's memory; a griot who lost his voice to them fights to retune it with a blade that sings.

Everything on screen is drawn with text characters, in real time, in the browser.

![The hero in the Sahel grass below the banco towers](docs/milestone-1.png)

## How the renderer works

1. The 3D scene is rendered into a small buffer with one pixel per character cell. Each pixel stores brightness, a material id, an extra value (grass lean or floor motif) and warm lantern light.
2. A full-screen pass turns each cell into a glyph. Every material has its own glyph set and colour ramp (`src/glyphs.ts`, `src/asciiPass.ts`), so grass reads as `/ | \`, banco walls as `H # ]`, the hero's robe as `s z S Z`.
3. Edges between materials get a brightness boost, and lantern light tints nearby glyphs warm.

## Run it

```bash
npm install
npm run dev      # open the printed localhost URL
npm run build    # type-check and build to dist/
```

Controls: WASD or arrows to move, Shift to sprint, Q / E to turn the camera, mouse wheel to zoom.
