# The office's art

Every picture of this mod comes from Pixel Office, the pixel-art office plugin
for Orca (MIT, `LICENSE` here: Copyright (c) 2026 q0tik and the Pixel Office
contributors). All of its code and art were written for that project; it
carries no third-party sprites or fonts.

`tools/office-art/build.ts` in the Quoterm repository runs Pixel Office's own
drawing code (`tools/office-art/src/`, copied unchanged from its `plugin/` at
commit 3d41b9b) and writes:

- `../sprites/a/*.svg`: atlases of one-colour masks, and `data/*.js`: which
  masks make each picture and which colour each takes. The modules here
  colour them while the mod runs:
  - `looks.js`: people and the 61 characters of its skin packs, every coat,
    pose, facing and frame, accessories as a layer of their own;
  - `things.js`: furniture of its catalog in every variant and state, the
    decor variants of its packs, floors, walls, doors, screens, signs, clouds,
    the clock and the notice board;
  - `animals.js`: the cat, the dog and the parrot in every coat;
  - `palette.js`: the themes «Дневной офис» and «Тёмный лофт», the hours of
    the day, the night's city behind the windows and how lamps shine.
- `../sprites/img/*.svg`: whole pictures of the plugin's offices' furniture
  in both themes, and `../sprites/glow.svg`, a lamp's soft light.
- `../sprites/<name>.svg` and `sprites.js`: the pictures the mod drew before
  (PR #24), their sizes, and the atlases' sizes (`ATLAS`).

Packs read while the mod runs, in Pixel Office's own format (`office/skins/*.json`,
`office/animals/*.json`): `looks.js` `addPack(pack, json)` takes a pack's
characters and accessories, and `figure()` draws a new one (or a built-in one
the pack changes) from its rows, in the plugin's paint order that the build
recorded (`RIG`, `tools/office-art/rig.ts`). A character or an accessory can also
be given to `figure()` as an object. `animals.js` draws a species object as the
plugin parses it; `things.js` takes a decor variant `{ base, palette, sprite }` and
a theme object. Built-in ones keep their atlases (fewer nodes); both ways draw
the same pixels.

Don't edit the generated files by hand: change the build and run it again
(`bun tools/office-art/build.ts`). `palette.js`, `looks.js`, `things.js` and
`animals.js` are written by hand; `tools/office-art/art.test.ts` checks that
they draw every picture exactly as Pixel Office does.
