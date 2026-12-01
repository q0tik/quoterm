# Office art

Draws all of Pixel Office's art into the `office` mod (`defaults/mods/office`):
people and characters, accessories, animals, furniture, floors and walls, the
two themes and the night. Pixel Office is the pixel-art office plugin for Orca
(MIT, `LICENSE`; the same file is `defaults/mods/office/art/LICENSE`). Every
picture there was drawn for that project; no third-party sprites or fonts.

- `src/` is Pixel Office's code and data, copied unchanged from its repository
  at commit 3d41b9b: `plugin/editor/{art,lamps,accessories,appearance,characters,palette,skins,theme,windows,daylight}.ts`,
  `plugin/engine/{catalog,lights,animals,world,path}.ts`, `plugin/office/skins/*.json`,
  `plugin/office/animals/*.json`, and its offices' maps (`plugin/office/map.json`,
  `examples/offices/*/map.json`) as `src/maps/*.json`, for the sizes furniture comes in.
- `labels.ts`: the plugin paints with `P` (the palette), the look and the coat.
  The build gives every such colour a label instead (`@deskTop`, `%skin`,
  `$fur`; a fixed colour stays `#rrggbb`), so one painting says which colour
  every pixel takes from what.
- `atlas.ts`: a painting split into one mask per label, kept once, packed into
  atlases (`sprites/a/*.svg`, one path each). The mod draws a mask with
  `svg(atlas).text_color(colour)`: sharp at any zoom, in any colour, so looks,
  coats, themes, decor variants and the night are parameters, not copies.
- `figures.ts`: 5 hair styles of a person and the 61 characters of the skin
  packs, in every pose, facing and frame (`KEYS`). An accessory is a layer of
  its own over any of them: the pixels it changes over every shape; the build
  checks every (shape, accessory, picture) against the plugin drawing it whole.
- `things.ts`: every type of the catalog in the sizes the offices use, every
  facing, built-in variant, state (screen on, papers, lit, at work, occupied,
  night with 4 city seeds, a window into the next room, the glow pass) and
  ambient frame (looped, 12 at most), and the decor variants of the packs.
- `extras.ts`: floor and wall tiles, doors, screens (7 kinds × 48 frames),
  signs, clouds, the 3 × 5 font, the clock's hands, the animals.
- `build.ts` writes the atlases and `art/data/*.js`, whole pictures of the
  offices' furniture in both themes (`sprites/img/`, at most 4 frames), the
  lamp glow, and the pictures the mod used before (`legacy.ts`).
- `art.test.ts` draws every picture with the mod's own `art/*.js` from the
  atlas files and compares it with the plugin, pixel for pixel; checks that
  two builds give the same bytes, the same as in the repo; and that the mod
  weighs at most 3 MB.
- `world.ts` reads the building from `src/office/map.json` (Pixel Office's
  map, plus a `strip` order for the strip's row of rooms) with Pixel Office's
  own `src/engine/{world,catalog,path}.ts`, writes it as data the mod reads
  (`defaults/mods/office/art/world.js`) and bakes the building's pictures
  into `defaults/mods/office/rooms/`: the walls and doors in 16 × 16 tile
  pieces, a patch of every floor kind and a row of every wall style.
- `preview.ts` lays out a made-up office as the mod's old strip does.

```sh
bun tools/office-art/build.ts                   # write the files
bun tools/office-art/build.ts --check           # byte for byte and the 3 MB budget (just test-mods)
bun tools/office-art/build.ts --sheet out/      # contact sheets of every picture
bun test tools/office-art                       # the mod's art against the plugin (just test-mods)
bun tools/office-art/world.ts                   # the building: art/world.js and rooms/ (--check in just test-mods)
bun tools/office-art/preview.ts office.png 560 --scale 3
```

Why masks and not PNG: GPUI's `image()` samples linearly, so a PNG blurs at
2–4×, and a whole picture per look, coat, accessory, theme and variant would
take tens of megabytes. Masks in SVG stay sharp and take their colour while
the mod runs, as the plugin does; everything fits in about 2 MB.
