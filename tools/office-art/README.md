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
  `examples/offices/*/map.json`) as `src/maps/*.json`, for the sizes furniture comes in,
  and its example packs (`docs/examples/*.json`) as `src/examples/`, for
  `decor-compat.test.ts`: the mod's skin packs and decor choices (`lib/skins.js`) read
  every one of them as the plugin's own `src/editor/skins.ts` does.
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
  ambient frame (its real period up to 140 frames; 24 for twinkles by a hash), and the decor variants of the packs.
- `extras.ts`: floor and wall tiles, doors, screens (7 kinds × 48 frames),
  signs, clouds, the 3 × 5 font, the clock's hands, the animals.
- `rig.ts`: for packs read while the mod runs. Every picture key is drawn once
  with a probe character and probe accessories (each part pixel labelled with
  its place), and the plugin's paint calls are cut into segments: body (masks),
  a part of the character, the accessory view, each with the shift (and mirror)
  that lays it. `art/looks.js` paints a pack's rows by these, so any character or
  accessory in the plugin's format is drawn as the plugin draws it.
- `build.ts` writes the atlases and `art/data/*.js`, whole pictures of the
  offices' furniture in both themes (`sprites/img/`, at most 4 frames), the
  lamp glow, and the pictures the mod used before (`legacy.ts`).
- `art.test.ts` also draws all 61 built-in characters in every coat, and
  people, with accessories given as their packs' JSON, the pack way, and
  compares them with the plugin; and species objects for the animals.
- `art.test.ts` draws every picture with the mod's own `art/*.js` from the
  atlas files and compares it with the plugin, pixel for pixel; checks that
  two builds give the same bytes, the same as in the repo; and that the mod
  weighs at most 3 MB.
- `port.ts` writes Pixel Office's own engine code the mod runs
  (`src/engine/{catalog,world,path}.ts`, types taken out) to
  `defaults/mods/office/lib/plugin/`: the mod reads the person's map.json
  (`~/.config/quoterm/office/map.json`, else the plugin's own in
  `mods/office/packs/`) with the plugin's parser while the app runs, and
  makes the rooms' pictures from the art then (`lib/scene/rooms.js`).
- `preview.ts` lays out a made-up office as the mod's old strip does.

```sh
bun tools/office-art/build.ts                   # write the files
bun tools/office-art/build.ts --check           # byte for byte and the 3 MB budget (just test-mods)
bun tools/office-art/build.ts --sheet out/      # contact sheets of every picture
bun test tools/office-art                       # the mod's art against the plugin (just test-mods)
bun tools/office-art/port.ts                    # the plugin's engine as the mod runs it (--check in just test-mods)
bun tools/office-art/preview.ts office.png 560 --scale 3
```

Why masks and not PNG: GPUI's `image()` samples linearly, so a PNG blurs at
2–4×, and a whole picture per look, coat, accessory, theme and variant would
take tens of megabytes. Masks in SVG stay sharp and take their colour while
the mod runs, as the plugin does; everything fits in about 2 MB.
