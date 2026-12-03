// Settings → Office as drawn, and what its clicks do: the choice is saved in
// shared "quoterm.office" and the layout follows at once, no restart.
import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { byId, fakeCx, host, nodeOf, resetHost } from "./stubs/host.mjs";

const { officeSection } = await import("../../../defaults/mods/office/settings.js");
const { pref, placeCommands, onScreen } = await import("../../../defaults/mods/office/lib/place.js");

const LAYOUT = (o = {}) => ({ id: "root", children: [
  { id: "work", children: [
    { id: "panel", hidden: o.panelHidden ?? true, children: [{ id: "panel-body", active: o.active ?? "files", children: [{ id: "files" }, { id: "office-panel" }] }] },
    { id: "office", hidden: o.stripHidden ?? false, size: { px: o.px ?? 160 } },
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

// Settings knows no office: the page is the mod's own view (mod.json "settings").
test("Settings → Office is the office mod's page, not a copy in Settings", () => {
  const manifest = JSON.parse(readFileSync(new URL("../../../defaults/mods/office/mod.json", import.meta.url), "utf8"));
  assert.deepEqual(manifest.settings, { title: "Office", icon: "office.svg" });
  assert.ok(existsSync(new URL("../../../defaults/mods/office/office.svg", import.meta.url)));
  assert.ok(!existsSync(new URL("../../../defaults/frame/settings/office.js", import.meta.url)));
  assert.ok(!existsSync(new URL("../../../defaults/frame/settings/office", import.meta.url)));
});

test("Settings → Office: on, in the tab, this space, everyone, by default", () => {
  fresh();
  const t = section();
  assert.equal(toggle(t).on, true);
  for (const id of ["place-bottom", "place-right", "spaces-current", "spaces-all", "who-all", "who-bots"]) assert.ok(byId(t, `st-office-${id}`), id);
  for (const gone of ["view-band", "scale-2", "theme-day"]) assert.equal(byId(t, `st-office-${gone}`), null, `${gone}: the office's own look is changed in the office`);
  assert.equal(byId(t, "st-office-missing"), null);
});

test("Settings → Office: off hides the strip now; on shows it again", () => {
  fresh();
  host.shared["quoterm.office"] = { place: "bottom", view: "band" };
  click(toggle(section()));
  assert.deepEqual(host.shared["quoterm.office"], { enabled: false, place: "bottom", spaces: "current", who: "all" }, "keys of the office before the canvas are dropped");
  assert.deepEqual(host.runs, [["layout.hide", { id: "office" }]]);
  assert.equal(toggle(section()).on, false, "it reads back what it saved");
  host.runs = [];
  host.layout = LAYOUT({ stripHidden: true });
  click(toggle(section()));
  assert.deepEqual(host.runs, [["layout.show", { id: "office" }]]);
});

test("Settings → Office: the right tab moves it and opens it there; whom it shows moves nothing", () => {
  fresh();
  host.shared["quoterm.office"] = { place: "bottom" };
  click(byId(section(), "st-office-place-right"));
  assert.equal(host.shared["quoterm.office"].place, "right");
  assert.deepEqual(host.runs, [["layout.hide", { id: "office" }], ["layout.select", { stack: "panel-body", child: "office-panel" }], ["layout.show", { id: "panel" }]]);
  fresh({ stripHidden: true });
  click(byId(section(), "st-office-who-bots"));
  click(byId(section(), "st-office-spaces-all"));
  assert.deepEqual(host.shared["quoterm.office"], { enabled: true, place: "right", spaces: "all", who: "bots" });
  assert.deepEqual(host.runs, []);
});

test("Settings → Office: a layout without the place says how to add it", () => {
  fresh();
  host.layout = { id: "root", children: [] };
  assert.ok(byId(section(), "st-office-missing"));
});

test("place.js: the choice's defaults, and where a copy is on screen", () => {
  assert.deepEqual(pref(null), { enabled: true, place: "right", spaces: "current", who: "all" });
  assert.deepEqual(pref({ place: "bottom", who: "bots", scale: 3 }), { enabled: true, place: "bottom", spaces: "current", who: "bots" });
  assert.equal(onScreen(LAYOUT({ panelHidden: false, active: "office-panel" }), "right"), true);
  assert.equal(onScreen(LAYOUT({ panelHidden: false, active: "files" }), "right"), false);
  assert.equal(onScreen(LAYOUT({ stripHidden: true }), "bottom"), false);
  assert.equal(onScreen(null, "window"), true);
  assert.deepEqual(placeCommands(LAYOUT({ panelHidden: false, active: "office-panel" }), { place: "bottom" }), [["layout.hide", { id: "panel" }]]);
});

// The tab bar shows the Office button from mod.json's "tab" condition (it runs
// no office code): it has to say what pref() says about the right panel.
test("mod.json's tab condition shows the Office button exactly while pref() puts the office on the right", () => {
  const { tab } = JSON.parse(readFileSync(new URL("../../../defaults/mods/office/mod.json", import.meta.url), "utf8"));
  assert.equal(tab.shared, "quoterm.office");
  for (const v of [null, {}, { place: "right" }, { place: "bottom" }, { enabled: false }, { enabled: false, place: "bottom" }, { enabled: true, place: "right", who: "bots" }]) {
    const value = { ...tab.default, ...(v ?? {}) };
    const shown = Object.entries(tab.when).every(([k, x]) => value[k] === x);
    const p = pref(v);
    assert.equal(shown, p.enabled && p.place === "right", JSON.stringify(v));
  }
});
