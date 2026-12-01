# The office's art

The pictures in `../sprites/` are drawn from Pixel Office, the pixel-art office
plugin for Orca (MIT, `LICENSE` here: Copyright (c) 2026 q0tik and the Pixel
Office contributors). All of its code and art were written for that project;
it carries no third-party sprites or fonts.

`tools/office-art/build.ts` in the Quoterm repository runs Pixel Office's own
drawing code (`tools/office-art/src/`, copied from its `plugin/editor/` and
`plugin/office/skins/` at commit 3d41b9b) and writes each picture as an SVG,
plus their sizes in `sprites.js`. Don't edit them by hand: change the build
and run it again (`bun tools/office-art/build.ts`).
