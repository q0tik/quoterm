// QUOTERM: the bar's and panel's motion: fills grow in and slide natively, a
// group breathes while it is read, the panel fades and rises in on each open.
import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeCx, host, nodeOf, resetHost, settle } from "./stubs/host.mjs";
import { read } from "./_util.js";

process.env.TZ = "UTC";
Date.now = () => Date.UTC(2026, 10, 4, 8, 0, 0);
const { default: Limits } = await import("../../../defaults/mods/limits/main.js");
const { FILL_MOTION } = await import("../../../defaults/mods/limits/ui/kit.js");
const { FETCHING_PULSE } = await import("../../../defaults/mods/limits/ui/bar.js");
const { PANEL_ENTRANCE, PANEL_RISE_PX } = await import("../../../defaults/mods/limits/ui/panel.js");

const ok = (stdout) => ({ code: 0, stdout });
const HELPERS = {
  "claude-usage.sh": () => ok(read("claude-get-usage.max.json")),
  "codex-limits.sh": () => ok(read("codex-app-server.plus.json")),
  "agy-limits.sh": () => ({ code: 127, stdout: "" }),
};

function nodes(node, out = []) {
  if (node == null || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    node.forEach((n) => nodes(n, out));
    return out;
  }
  if (node.calls) {
    out.push(node);
    for (const [, args] of node.calls) nodes(args, out);
  }
  return out;
}

const call = (node, name) => node.calls.filter(([n]) => n === name).map(([, args]) => args);
const idOf = (node) => call(node, "id")[0]?.[0];

function open() {
  resetHost();
  host.exec = async (_bin, args) => (HELPERS[args[0].split("/").pop()] ?? (() => ({ code: 1, stdout: "" })))(args);
  const cx = fakeCx();
  const view = new Limits();
  view.init({}, cx);
  const draw = () => nodeOf(view.render(cx));
  return { cx, view, draw };
}

function barAndPanel(tree) {
  const card = nodes(tree).find((n) => n.kind === "HoverCard");
  const [trigger] = call(card, "trigger")[0];
  const [panel] = call(card, "content")[0];
  return { trigger, panel };
}

async function settled() {
  const s = open();
  await settle(s.cx);
  s.view.width = 2000;
  return barAndPanel(s.draw());
}

const fills = (tree) => nodes(tree).filter((n) => (idOf(n) ?? "").startsWith("ul-fill-"));

test("every fill has a stable id and grows from empty to its reading, natively", async () => {
  const { trigger, panel } = await settled();
  for (const [where, tree] of [["bar", trigger], ["panel", panel]]) {
    const found = fills(tree);
    assert.ok(found.length > 0, `${where} has fills`);
    for (const fill of found) {
      assert.match(idOf(fill), new RegExp(`^ul-fill-${where}-`), "the id says where it is drawn");
      assert.deepEqual(call(fill, "transition"), [["width", FILL_MOTION]], idOf(fill));
    }
  }
  assert.deepEqual(FILL_MOTION, { duration: 550, easing: "ease-out", from: 0 });
});

test("fill ids name the provider and window, are unique, and the bar's never meet the panel's", async () => {
  const { trigger, panel } = await settled();
  const bar = fills(trigger).map(idOf);
  const inPanel = fills(panel).map(idOf);
  assert.ok(bar.includes("ul-fill-bar-claude-weekly_all"), bar.join(", "));
  assert.ok(bar.includes("ul-fill-bar-codex-codex:primary"), bar.join(", "));
  assert.ok(inPanel.includes("ul-fill-panel-claude-weekly_all"), inPanel.join(", "));
  assert.equal(new Set(bar).size, bar.length, "bar ids are unique");
  assert.equal(new Set(inPanel).size, inPanel.length, "panel ids are unique");
  assert.deepEqual(bar.filter((id) => inPanel.includes(id)), []);
});

test("a provider's group breathes while its limits are read, and stops when they arrive", async () => {
  const s = open();
  const group = (tree, id) => nodes(barAndPanel(tree).trigger).find((n) => idOf(n) === `ul-${id}`);
  const reading = s.draw();
  for (const id of ["claude", "codex"]) {
    assert.deepEqual(call(group(reading, id), "loop"), [["opacity", FETCHING_PULSE]], `${id} pulses while fetching`);
  }
  await settle(s.cx);
  const read = s.draw();
  for (const id of ["claude", "codex"]) assert.deepEqual(call(group(read, id), "loop"), [], `${id} is still once read`);
});

test("the panel fades in and rises a few pixels each time it opens", async () => {
  const { panel } = await settled();
  assert.equal(idOf(panel), "ul-panel-body");
  assert.deepEqual(call(panel, "opacity"), [[1]]);
  assert.deepEqual(call(panel, "top"), [[0]]);
  assert.deepEqual(call(panel, "transition"), [
    ["opacity", { ...PANEL_ENTRANCE, from: 0 }],
    ["top", { ...PANEL_ENTRANCE, from: PANEL_RISE_PX }],
  ]);
  assert.deepEqual(PANEL_ENTRANCE, { duration: 160, easing: "ease-out" });
  assert.equal(PANEL_RISE_PX, 6);
});
