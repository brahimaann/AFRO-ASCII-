# Sundiata Protocol

An original, story-driven action game set in **Manden Nova**, a fictional afrofuturist Mande kingdom on the upper Niger where sound is power. Kandia Diabaté, an apprentice griot, fights to sing the kingdom's erased history back into the world.

Everything on screen is drawn with text characters, in real time, in the browser.

![Kandia in the Sahel grass below the banco towers](docs/milestone-1.png)

## How the renderer works

1. The 3D scene is rendered into a small buffer with one pixel per character cell. Each pixel stores brightness, a material id, an extra value (grass lean or floor motif) and warm lantern light.
2. A full-screen pass turns each cell into a glyph. Every material has its own glyph set and colour ramp (`src/glyphs.ts`, `src/asciiPass.ts`), so grass reads as `/ | \`, banco walls as `H # ]`, Kandia's robe as `s z S Z`.
3. Edges between materials get a brightness boost, and lantern light tints nearby glyphs warm.

## Run it

```bash
npm install
npm run dev      # open the printed localhost URL
npm run build    # type-check and build to dist/
```

Controls: WASD or arrows to move, Shift to sprint, Q / E to turn the camera, mouse wheel to zoom.
