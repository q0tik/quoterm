# Office art

Draws the `office` mod's pictures (`defaults/mods/office/sprites/*.svg` and
`defaults/mods/office/art/sprites.js`) from Pixel Office's art.

- `src/` is Pixel Office's drawing code and skin packs, copied unchanged from
  the Pixel Office repository (plugin for Orca, MIT, `LICENSE`) at commit
  3d41b9b: `plugin/editor/{art,lamps,accessories,appearance,characters,palette}.ts`
  and `plugin/office/skins/{robots,furries,costumes,accessories}.json`. Every
  picture there was drawn for that project; no third-party sprites or fonts.
- `build.ts` picks 16 looks (8 people, 8 characters from the packs), the poses
  the office uses, the furniture and the signs, and writes each as an SVG of
  rectangles with crisp edges, so the app scales them without blur.
- `preview.ts` lays out a made-up office exactly as the mod does
  (`lib/scene.js`) and saves a PNG, for tuning without the app.

```sh
bun tools/office-art/build.ts                 # write the sprites
bun tools/office-art/build.ts --check         # what `just test` runs
bun tools/office-art/preview.ts office.png 560 --scale 3
```
