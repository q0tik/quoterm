// Settings → Office as drawn, and what its clicks do: the choice is saved in
// shared "quoterm.office" and the layout follows at once, no restart.
import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { byId, fakeCx, host, nodeOf, resetHost } from "./stubs/host.mjs";

const { officeSection } = await import("../../../defaults/frame/settings/office.js");

const LAYOUT = (o = {}) => ({ id: "root", children: [
  { id: "work", children: [
    { id: "panel", hidden: o.panelHidden ?? true, children: [{ id: "panel-body", active: o.active ?? "files", children: [{ id: "files" }, { id: "office-panel" }] }] },
    { id: "office", hidden: o.stripHidden ?? false, size: { px: o.px ?? 120 } },
  ] },
] });
const VIEW = {
  heading: (_t, text) => ({ kind: "heading", args: [text], calls: [] }),
  row: (_t, title, about, control) => ({ kind: "row", args: [title, about], calls: [["child", [nodeOf(control) ?? control]]] }),
  toggle: (_t, id, on, onClick) => ({ kind: "toggle", id, on, args: [], calls: [], handlers: { on_click: onClick } }),
};
const section = () => nodeOf(officeSection(VIEW, {}, fakeCx()));
const toggle = (tree) => tree.calls.flatMap(([, a]) => a).find((n) => n?.kind === "row" && n.args[0] === "Show the office").calls[0][1][0];
const click = (node) => node.handlers.on_click({}, fakeCx());
const fresh = (o) => { resetHost(); host.layout = LAYOUT(o); };

test("Settings → Office: on, the building in the tab, 2×, this space, everyone, by default", () => {
  fresh();
  const t = section();
  assert.equal(toggle(t).on, true);
  for (const id of ["view-band", "view-building", "place-bottom", "place-right", "scale-1", "scale-2", "scale-3", "spaces-current", "spaces-all", "who-all", "who-bots"]) assert.ok(byId(t, `st-office-${id}`), id);
  assert.equal(byId(t, "st-office-missing"), null);
});

test("Settings → Office: off hides the strip now; on shows it again", () => {
  fresh();
  host.shared["quoterm.office"] = { place: "bottom", view: "band", life: true, animals: true };
  click(toggle(section()));
  assert.deepEqual(host.shared["quoterm.office"], { enabled: false, place: "bottom", scale: 2, spaces: "current", who: "all", view: "band", theme: "day", night: true, life: true, animals: true });
  assert.deepEqual(host.runs, [["layout.hide", { id: "office" }]]);
  assert.equal(toggle(section()).on, false, "it reads back what it saved");
  host.runs = [];
  host.layout = LAYOUT({ stripHidden: true });
  click(toggle(section()));
  assert.deepEqual(host.runs, [["layout.show", { id: "office" }]]);
});

test("Settings → Office: the right tab moves it and opens it there; a new size resizes the strip", () => {
  fresh();
  host.shared["quoterm.office"] = { place: "bottom" };
  click(byId(section(), "st-office-place-right"));
  assert.equal(host.shared["quoterm.office"].place, "right");
  assert.deepEqual(host.runs, [["layout.hide", { id: "office" }], ["layout.select", { stack: "panel-body", child: "office-panel" }], ["layout.show", { id: "panel" }]]);
  fresh();
  host.shared["quoterm.office"] = { place: "bottom" };
  click(byId(section(), "st-office-scale-3"));
  assert.equal(host.shared["quoterm.office"].scale, 3);
  assert.deepEqual(host.runs, [["layout.resize", { id: "office", px: 180 }]]);
  fresh({ stripHidden: true });
  click(byId(section(), "st-office-who-bots"));
  click(byId(section(), "st-office-spaces-all"));
  assert.deepEqual(host.shared["quoterm.office"], { enabled: true, place: "right", scale: 2, spaces: "all", who: "bots", view: "building", theme: "day", night: true, life: true, animals: true });
  assert.deepEqual(host.runs, [], "whom it shows moves nothing in the layout");
});

test("Settings → Office: a layout without the place says how to add it", () => {
  fresh();
  host.layout = { id: "root", children: [] };
  assert.ok(byId(section(), "st-office-missing"));
});
const rowOf = (tree, title) => tree.calls.flatMap(([, a]) => a).flat().find((n) => n?.kind === "row" && n.args[0] === title);

test("Settings → Office: Life and Animals switch at once and are kept", () => {
  fresh({ stripHidden: true });
  const t = section();
  assert.equal(rowOf(t, "Life").calls[0][1][0].on, true);
  assert.equal(rowOf(t, "Animals").calls[0][1][0].on, true);
  click(rowOf(t, "Life").calls[0][1][0]);
  assert.equal(host.shared["quoterm.office"].life, false);
  assert.equal(host.shared["quoterm.office"].animals, true);
  assert.equal(rowOf(section(), "Life").calls[0][1][0].on, false, "it reads back what it saved");
  assert.deepEqual(host.runs, [], "a switch moves nothing in the layout");
  click(rowOf(section(), "Animals").calls[0][1][0]);
  assert.equal(host.shared["quoterm.office"].animals, false);
  assert.equal(rowOf(section(), "Animals").calls[0][1][0].on, false);
  click(rowOf(section(), "Animals").calls[0][1][0]);
  click(rowOf(section(), "Life").calls[0][1][0]);
  assert.equal(host.shared["quoterm.office"].life, true);
  assert.equal(host.shared["quoterm.office"].animals, true);
});
