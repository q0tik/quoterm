// The New menu (defaults/mods/new-menu) starts an agent as that agent: `agent` on
// tab.new, so Settings → Agents reaches Cursor though its CLI's name, `agent`, is
// other programs' too (review #46 round 2). Uses the bots' host stubs.
import "./stubs/hooks.mjs";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { byId, draw, fakeCx, host, nodeOf, resetHost } from "./stubs/host.mjs";

const { default: NewMenu } = await import("../../../defaults/mods/new-menu/main.js");

const CURSOR = { key: "cursor", name: "Cursor", icon: "icons/cursor.svg", tint: true, run: ["agent"], installed: true, permissions: { "full-access": "--yolo" }, shared: ["agent"] };

beforeEach(() => {
  resetHost();
  Object.assign(host, { props: { overlay: "o1" }, spaces: [{ id: "sp1", active: true }], shared: { "new-menu.agents": { "": [CURSOR] } } });
});

test("the New menu starts Cursor as Cursor: tab.new gets agent: \"cursor\" with its argv", () => {
  const view = new NewMenu();
  const cx = fakeCx();
  view.init(host.props, cx);
  byId(nodeOf(draw(view, cx)), "cursor").handlers.on_click({}, cx);
  assert.deepEqual(host.runs.at(-1), ["tab.new", { space: "sp1", argv: ["agent"], agent: "cursor" }]);
});
