// tools/office/build.ts --check compares the bundle with the plugin's build:
// Bun's comments naming each source by its path from where it ran must not
// make it differ when the checkouts or the folder it runs in move.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { placeless } from "../../../tools/office/placeless.js";

const bunOutput = (prefix, tools) => `// ${prefix}/plugin/engine/world.ts\nexport const a = 1;\n// ${prefix}/plugin/editor/art.ts\n// not a path\n// ${tools}/tools/office/office.ts\nconst b = "// x.ts";\n`;

test("the bundle names its sources the same from any folder, for any checkout", () => {
  const cases = [
    // Run in the repository, the plugin beside it (as when it was made).
    { cwd: "/w/quoterm/tang", plugin: "../../orca-pixel-office/v4/plugin", repo: "/w/quoterm/tang", text: bunOutput("../../orca-pixel-office/v4", ".") },
    // Run from somewhere else, both checkouts elsewhere.
    { cwd: "/tmp/run", plugin: "/src/po/plugin", repo: "/home/x/quoterm", text: bunOutput("../../src/po", "../../home/x/quoterm") },
  ];
  const out = cases.map((c) => placeless(c.text, c.plugin, c.repo, c.cwd));
  assert.equal(out[0], out[1]);
  assert.match(out[0], /^\/\/ @plugin\/engine\/world\.ts$/m);
  assert.match(out[0], /^\/\/ tools\/office\/office\.ts$/m);
  assert.match(out[0], /^\/\/ not a path$/m, "other comments stay");
});

test("the shipped bundle names no folder outside the plugin and the repository", () => {
  const bundle = readFileSync(new URL("../../../defaults/mods/office/plugin/office.js", import.meta.url), "utf8");
  const sources = bundle.match(/^\/\/ \S+\.ts$/gm) ?? [];
  assert.ok(sources.length > 30, "Bun's source comments are there");
  for (const line of sources) assert.match(line, /^\/\/ (@plugin\/|tools\/office\/)/, line);
});
