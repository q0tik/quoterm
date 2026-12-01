// The status bar shares its row with other blocks (items, mail, limits): its
// words must shrink to "…" inside its own block, never draw over a neighbour.
import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { byId, draw, fakeCx, host, nodeOf, resetHost, texts } from "./stubs/host.mjs";

const { default: WorkspaceStatus } = await import("../../../defaults/mods/workspace-status/main.js");

const calls = (node) => node.calls.map(([k]) => k);

function shown() {
  return nodeOf(draw(new WorkspaceStatus(), fakeCx()));
}

test("the palette hint names the bound key and shrinks with an ellipsis", () => {
  resetHost();
  host.window = { platform: "macos" };
  host.spaces = [{ active: true, branch: "a-rather-long-branch-name" }];
  host.keys = [{ section: "global", action: "app.palette", keys: "cmd-shift-p" }];
  const root = shown();
  assert.ok(texts(root).includes("⌘⇧P  commands"));
  const hint = byId(root, "palette");
  assert.ok(calls(hint).includes("min_w") && calls(hint).includes("truncate"), "the hint can shrink to …");
});

test("the bar clips to its own block, so a narrow one doesn't spill over the next", () => {
  resetHost();
  host.spaces = [{ active: true, branch: "main" }];
  host.keys = [];
  const root = shown();
  assert.equal(root.id, "workspace-status");
  assert.ok(calls(root).includes("overflow_hidden"), "draws nothing outside its block");
  assert.ok(calls(root).includes("min_w"), "can be narrower than its words");
  assert.ok(texts(root).includes("commands"), "without a binding the hint still says commands");
});
