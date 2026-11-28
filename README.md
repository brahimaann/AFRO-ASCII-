# Sundiata Protocol

An original, story-driven action game set in **Kumbi-Sankore**, a fictional afrofuturist West African confederation where the Sudano-Sahelian empires never fractured and sound is power. The Iron Silence has cut the Kora Grid and is erasing the people's memory; a griot who lost his voice to them fights to retune it with a blade that sings.

Everything on screen is drawn with text characters, in real time, in the browser.

![The hero casting a resonance ring in the courtyard, beside the water basin](docs/courtyard.png)

## How the renderer works

1. The 3D scene is rendered into a small buffer with one pixel per character cell. Each pixel stores brightness, a material id, an extra value (grass lean or floor motif) and warm lantern light.
2. A full-screen pass turns each cell into a glyph. Every material has its own glyph set and colour ramp (`src/glyphs.ts`, `src/asciiPass.ts`), so grass reads as `/ | \`, banco walls as `H # ]`, the hero's robe as `s z S Z`.
3. A Sobel filter on scene depth draws silhouette strokes (`- / | \`) on the nearer side of every depth step.
4. Lighting keeps three value tiers: dark ground, mid architecture, bright hero. A cool moon casts shadows from a depth map that follows the player, amber lamps pool light with quadratic falloff, and the hero has a Fresnel rim light.
5. A bloom pass runs after the ASCII pass. Emissive glyphs (braziers, the Ngoni-Blade, effects) are pushed above 1.0 so only they bleed light into neighbouring cells.
6. Cells are 7 x 9 px (about 270 columns at 1080p) and the glyph atlas is rebuilt at the exact device-pixel cell size, so glyphs stay crisp.

## Run it

```bash
npm install
npm run dev      # open the printed localhost URL
npm run build    # type-check and build to dist/
```

Controls: WASD or arrows to move, Shift to sprint, Space for a resonance ring, Q / E to turn the camera, mouse wheel to zoom.
