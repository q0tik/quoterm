// The office's model: who is in, where they stand, desks, letters, settings
// and the layout of the picture. Pure functions, no window and no core.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FRESH_MS, counts, distinctLooks, endpoint, flights, people, seat, zoneOf } from "../../../defaults/mods/office/lib/model.js";
import { BAND, PREF, folded, onScreen, placeCommands, pref } from "../../../defaults/mods/office/lib/place.js";
import { DESK_W, LOUNGE_W, anchor, figures, layout } from "../../../defaults/mods/office/lib/scene.js";
import { plan } from "../../../defaults/mods/office/lib/seating.js";
import { ATLAS, SPRITES } from "../../../defaults/mods/office/art/sprites.js";

const T = (address, extra = {}) => ({ address, state: "live", status: "idle", program: { agent: true, name: "Claude Code" }, labels: {}, ...extra });
const A = (address, extra = {}) => ({ address, pane: `p-${address}`, space: "s1", space_name: "demo", tab_name: address, status: "idle", since: null, ...extra });
const byKey = (list) => Object.fromEntries(list.map((p) => [p.key, p]));

test("where someone stands is what they do: desk, queue, lounge, away", () => {
  assert.equal(zoneOf("working", null), "desk");
  assert.equal(zoneOf("blocked", "blocked"), "queue");
  assert.equal(zoneOf("idle", "ask"), "queue", "an item that needs the person beats resting");
  assert.equal(zoneOf("working", "ask"), "queue");
  assert.equal(zoneOf("idle", null), "lounge");
  assert.equal(zoneOf("done", null), "lounge");
  assert.equal(zoneOf(null, null), "away");

  const terminals = [T("t1", { status: "working" }), T("t2", { status: "blocked" }), T("t3"), T("t4", { status: "done" }), T("t5")];
  const agents = [A("t1", { status: "working" }), A("t2", { status: "blocked" }), A("t3"), A("t4", { status: "done" }), A("t5")];
  const items = [{ id: "i1", status: "needs-you", agent: { address: "t5" } }, { id: "i2", status: "in-progress", agent: { address: "t3" } }];
  const p = byKey(people({ terminals, agents, activeSpace: "s1", items }));
  assert.deepEqual(Object.values(p).map((x) => [x.key, x.zone, x.needs]), [
    ["t1", "desk", null], ["t2", "queue", "blocked"], ["t3", "lounge", null], ["t4", "lounge", null], ["t5", "queue", "ask"],
  ]);
});

test("bots: the core's list is who they are; their terminals are the ones labelled bot=<id>; their other terminals are workers, what those start trainees", () => {
  const terminals = [
    T("t1", { labels: { bot: "cto", kind: "direct" }, status: "idle" }),
    T("t2", { labels: { bot: "cto" }, status: "working" }),
    T("t3", { parent: "t2", status: "working", name: "sub" }),
    T("t4", { name: "named", status: "working" }),
    T("t9", { labels: { bot: "gone" }, status: "working" }),
  ];
  const agents = [A("t4", { status: "working" })];
  const bots = [{ id: "cto", name: "[CTO] Kolyamba" }, { id: "qa", name: "[QA] Vera" }];
  const list = people({ terminals, agents, bots, activeSpace: "s1" });
  const p = byKey(list);
  assert.deepEqual(list.map((x) => x.key), ["bot:cto", "t2", "bot:qa", "t4"], "bots first by name, each with its workers after it; a bot the core doesn't know is none, a named agent is an agent");
  assert.equal(p["bot:cto"].address, "t1", "the direct conversation is the bot's own terminal");
  assert.equal(p["bot:cto"].status, "idle", "the bot's own conversation says what the bot does; its workers say theirs");
  assert.equal(p["bot:cto"].team, 1);
  assert.deepEqual([p.t2.kind, p.t2.boss, p.t2.status, p.t2.zone], ["worker", "bot:cto", "working", "desk"]);
  assert.deepEqual(p.t2.kids.map((k) => k.address), ["t3"], "what a worker starts is its trainee");
  assert.equal(p["bot:qa"].role, "QA");
  assert.equal(p["bot:cto"].role, "CTO");
  assert.equal(p["bot:qa"].zone, "away", "a bot with nothing running");
  assert.equal(p["bot:qa"].address, null);
  // A core without bots: a named agent on this computer is a bot, as in the bots panel.
  const old = people({ terminals: [T("t4", { name: "named", status: "working" })], agents, bots: null, activeSpace: "s1" });
  assert.deepEqual(old.map((x) => [x.key, x.kind, x.name]), [["bot:named", "bot", "named"]]);
});

test("an item for a bot's conversation (bot:<id>#thread) puts the bot in the queue with a ?", () => {
  const p = people({ terminals: [T("t1", { labels: { bot: "cto" } })], bots: [{ id: "cto", name: "CTO" }], items: [{ status: "needs-you", agent: { address: "bot:cto#th13" } }] });
  assert.equal(p[0].needs, "ask");
  assert.equal(p[0].zone, "queue");
  const blocked = people({ terminals: [T("t1", { labels: { bot: "cto" }, status: "blocked" })], bots: [{ id: "cto", name: "CTO" }], items: [{ status: "needs-you", agent: { address: "t1" } }] });
  assert.equal(blocked[0].needs, "blocked", "blocked says ! even with an item");
});

test("settings: this space or all; bots only; a bot outside every space is always in", () => {
  const terminals = [T("t1", { status: "working" }), T("t2", { status: "working" }), T("t3", { labels: { bot: "cto" }, status: "working" }), T("t4", { labels: { bot: "qa" } })];
  const agents = [A("t1", { space: "s1" }), A("t2", { space: "s2" }), A("t4", { space: "s2" })];
  const bots = [{ id: "cto", name: "CTO" }, { id: "qa", name: "QA" }];
  const keys = (prefs) => people({ terminals, agents, bots, activeSpace: "s1", prefs }).map((x) => x.key);
  assert.deepEqual(keys({}), ["bot:cto", "t1"], "the shown space, and the bot in the background; qa's terminal is in s2");
  assert.deepEqual(keys({ spaces: "all" }), ["bot:cto", "bot:qa", "t1", "t2"]);
  assert.deepEqual(keys({ spaces: "all", who: "bots" }), ["bot:cto", "bot:qa"]);
});

test("desks: everyone keeps theirs; a newcomer takes the first free one", () => {
  const ps = (keys) => keys.map((key) => ({ key }));
  const a = seat(new Map(), ps(["x", "y", "z"]));
  assert.deepEqual([...a], [["x", 0], ["y", 1], ["z", 2]]);
  const b = seat(a, ps(["x", "z", "w"]));
  assert.deepEqual([...b], [["x", 0], ["z", 2], ["w", 1]], "y left: w takes its desk, z stays at 2");
  const c = seat(b, ps(["w", "x", "z", "y"]));
  assert.deepEqual([...c].sort(), [["w", 1], ["x", 0], ["y", 3], ["z", 2]]);
});

test("looks: two people shown together don't look alike", () => {
  const list = distinctLooks([{ key: "a", look: 3 }, { key: "b", look: 3 }, { key: "c", look: 4 }]);
  assert.deepEqual(list.map((p) => p.look), [3, 4, 5]);
});

test("letters: the first look flies nothing; a new letter flies from sender to reader; notices and old letters don't", () => {
  const now = 1_000_000;
  const everyone = [
    { key: "bot:cto", bot: "cto", name: "CTO", address: "t1", kids: [{ address: "t3" }] },
    { key: "t2", bot: null, name: "review", address: "t2", kids: [] },
  ];
  const first = flights(null, [{ id: "m1", from: "t1", to: "t2", at: now }], everyone, now);
  assert.deepEqual(first.flights, []);
  const letters = [
    { id: "m1", from: "t1", to: "t2", at: now },
    { id: "m2", from: "t3", to: "owner", at: now - 1000 },
    { id: "m3", from: "owner", to: "bot:cto#th7", at: now },
    { id: "m4", from: "mail", to: "owner", at: now },
    { id: "m5", from: "t2", to: "t1", at: now - FRESH_MS - 1 },
    { id: "m6", from: "t8", to: "t2", at: now },
    { id: "m7", from: "t8", to: "t9", at: now },
    { id: "m8", from: "t1", to: "t3", at: now },
  ];
  const r = flights(first.seen, letters, everyone, now);
  assert.deepEqual(r.flights.map((f) => [f.id, f.from, f.to]), [
    ["m2", { kind: "person", key: "bot:cto" }, { kind: "owner" }],
    ["m3", { kind: "owner" }, { kind: "person", key: "bot:cto" }],
    ["m6", { kind: "door" }, { kind: "person", key: "t2" }],
  ], "a helper's letter is its bot's; the core's notice, an old letter, one between strangers (door to door) and one within a bot and its helper don't fly");
  // Between strangers alone: nothing, whatever else is new.
  assert.deepEqual(flights(new Set(), [{ id: "x1", from: "t8", to: "t9", at: now }, { id: "x2", from: "gone", to: "owner-not", at: now }], everyone, now).flights, []);
  assert.equal(flights(r.seen, letters, everyone, now).flights.length, 0, "a letter flies once");
  assert.deepEqual(endpoint(everyone, "CTO"), { kind: "person", key: "bot:cto" });
});

test("counts for the folded bar", () => {
  assert.deepEqual(counts([{ zone: "desk" }, { zone: "queue" }, { zone: "queue" }, { zone: "lounge" }, { zone: "away" }]), { working: 1, waiting: 2, resting: 1, away: 1 });
});

test("settings defaults and bad values", () => {
  assert.equal(PREF, "quoterm.office");
  assert.deepEqual(pref(null), { enabled: true, place: "right", scale: 2, spaces: "current", who: "all", view: "building", theme: "day", night: true, life: true, animals: true }, "the owner's default: the building in the Office tab");
  assert.deepEqual(pref({ enabled: false, place: "bottom", scale: 3, spaces: "all", who: "bots", view: "band", theme: "day", night: true, life: true, animals: true }), { enabled: false, place: "bottom", scale: 3, spaces: "all", who: "bots", view: "band", theme: "day", night: true, life: true, animals: true }, "a choice saved before keeps what it says");
  assert.deepEqual(pref({ place: "left", scale: 7, spaces: 1, who: "x", view: "x" }), { enabled: true, place: "right", scale: 2, spaces: "current", who: "all", view: "building", theme: "day", night: true, life: true, animals: true });
});

const LAYOUT = (o = {}) => ({ id: "root", children: [
  { id: "work", children: [
    { id: "panel", hidden: o.panelHidden ?? true, children: [{ id: "panel-body", active: o.active ?? "files", children: [{ id: "files" }, { id: "office-panel" }] }] },
    { id: "office", hidden: o.stripHidden ?? false, size: { px: o.px ?? 120 } },
  ] },
] });

test("placing: the strip shows only for bottom; the right panel opens on the office when chosen; a new scale resizes the strip", () => {
  assert.deepEqual(placeCommands(LAYOUT(), { place: "bottom" }), []);
  assert.deepEqual(placeCommands(LAYOUT(), { place: "right" }, { reveal: true }), [
    ["layout.hide", { id: "office" }], ["layout.select", { stack: "panel-body", child: "office-panel" }], ["layout.show", { id: "panel" }],
  ]);
  assert.deepEqual(placeCommands(LAYOUT({ stripHidden: true, panelHidden: false, active: "office-panel" }), { place: "bottom" }), [
    ["layout.show", { id: "office" }], ["layout.hide", { id: "panel" }],
  ]);
  assert.deepEqual(placeCommands(LAYOUT(), { enabled: false }), [["layout.hide", { id: "office" }]]);
  assert.deepEqual(placeCommands(LAYOUT(), {}), [["layout.hide", { id: "office" }]], "by default the strip is off: the building is in the tab");
  assert.deepEqual(placeCommands(LAYOUT(), { place: "bottom", scale: 3 }, { resize: true }), [["layout.resize", { id: "office", px: 3 * BAND }]]);
  assert.deepEqual(placeCommands(LAYOUT({ px: 28 }), { place: "bottom", scale: 3 }, { resize: true }), [], "a folded strip stays folded");
  assert.deepEqual(placeCommands({ id: "root" }, { place: "right" }, { reveal: true }), [], "a layout without the blocks");
  assert.equal(folded(LAYOUT({ px: 28 })), true);
  assert.equal(folded(LAYOUT()), false);
  assert.equal(onScreen(LAYOUT(), "bottom"), true);
  assert.equal(onScreen(LAYOUT({ stripHidden: true }), "bottom"), false);
  assert.equal(onScreen(LAYOUT(), "right"), false, "the panel is closed");
  assert.equal(onScreen(LAYOUT({ panelHidden: false, active: "files" }), "right"), false, "the panel shows Files");
  assert.equal(onScreen(LAYOUT({ panelHidden: false, active: "office-panel" }), "right"), true);
});

test("Settings → Office carries an exact copy of place.js", () => {
  const mod = readFileSync(new URL("../../../defaults/mods/office/lib/place.js", import.meta.url));
  const copy = readFileSync(new URL("../../../defaults/frame/settings/office/place.js", import.meta.url));
  assert.ok(mod.equals(copy), "defaults/frame/settings/office/place.js differs from defaults/mods/office/lib/place.js: copy it again");
});

const crowd = () => {
  const terminals = [T("t1", { labels: { bot: "cto" }, status: "working" }), T("t2", { status: "blocked" }), T("t3"), T("t4", { status: "idle" }), T("t5", { status: "working" })];
  const agents = ["t2", "t3", "t4", "t5"].map((a) => A(a, { status: terminals.find((t) => t.address === a).status }));
  const everyone = people({ terminals, agents, bots: [{ id: "cto", name: "CTO" }], activeSpace: "s1", items: [{ status: "needs-you", agent: { address: "t3" } }] });
  return { everyone, seats: plan(everyone).seats, seating: plan(everyone) };
};

test("the picture: lounge, a desk each, the person's office; queue by the person's desk; sitters behind their desks", () => {
  const { everyone, seats, seating } = crowd();
  const s = layout(everyone, seating, { width: 600 });
  assert.equal(s.bands, 1);
  assert.equal(s.h, BAND);
  assert.equal(s.desks.length, everyone.length);
  assert.deepEqual(s.desks.map((d) => d.x), everyone.map((_p, i) => LOUNGE_W + i * DESK_W));
  const spot = (key) => s.spots.get(key);
  assert.equal(spot("bot:cto").pose, "type");
  assert.equal(spot("t5").pose, "type");
  assert.equal(spot("t2").pose, "wait");
  assert.equal(spot("t3").pose, "wait");
  assert.ok(spot("t2").x > spot("t3").x, "the first to wait stands nearest the desk");
  assert.ok(spot("t2").x > s.desks.at(-1).x, "the queue is in the person's office");
  assert.equal(spot("t4").pose, "sofa");
  // Every picture the layout names exists.
  const figs = figures(s, everyone, { walking: new Map([["t4", "left"]]), reading: new Set(["t5"]) });
  for (const n of [...s.nodes, ...figs]) for (const name of [n.sprite, n.walk, n.anim === "type" ? n.sprite.replace(/type0$/, "typebase") : null]) if (name) assert.ok(SPRITES[name], `no sprite ${name}`);
  const sign = (key) => figs.find((n) => n.id === `sign-${key}`);
  assert.equal(sign("t2").sprite, "bubble-blocked");
  assert.equal(sign("t3").sprite, "bubble-ask");
  assert.equal(sign("t2").anim, undefined, "a sign doesn't move on its own");
  assert.match(figs.find((n) => n.id === "p-t4").walk, /^p\d+-walk-left0$/, "on its way: the walking picture");
  assert.equal(figs.find((n) => n.id === "p-t4").sprite.endsWith("-sofa"), true, "and the pose it walks to");
  assert.equal(figs.find((n) => n.id === "p-t5").anim, "type");
  assert.equal(figs.find((n) => n.id === "p-t5").walk, null);
  const letter = figs.find((n) => n.id === "letter-t5");
  assert.ok(letter, "reading at the desk: a letter by the head");
  const plate = s.nodes.find((n) => n.id === "name-t5") ?? { x: -99, y: -99, w: 0, h: 0 };
  assert.ok(letter.y >= plate.y + plate.h || letter.x >= plate.x + plate.w || letter.x + letter.w <= plate.x, "clear of the plate on the wall");
  const desk = s.nodes.find((n) => n.id === `desk-${seats.get("t5")}`);
  assert.ok(figs.find((n) => n.id === "p-t5").z < desk.z, "the desk is drawn over who sits behind it");
  assert.equal(s.nodes.find((n) => n.id === `desk-${seats.get("t2")}`).sprite, "desk-off", "an empty desk's screen is off");
});

test("narrow blocks wrap desks onto more floors; the strip doesn't", () => {
  const { everyone, seating: seats } = crowd();
  const strip = layout(everyone, seats, { width: 200 });
  assert.equal(strip.bands, 1);
  assert.ok(strip.w > 200, "the strip scrolls sideways");
  const panel = layout(everyone, seats, { width: 200, wrap: true });
  assert.ok(panel.bands > 1);
  assert.equal(panel.h, panel.bands * BAND);
  assert.ok(panel.desks.every((d) => d.x + DESK_W <= 200 || d.x === 0));
  // Narrower than the lounge and a desk: the first desk goes to the next floor too.
  const thin = layout(everyone, seats, { width: 130, wrap: true });
  assert.ok(thin.desks.every((d) => d.x + DESK_W <= 130 || d.x === 0), "no desk sticks out of the block");
  assert.equal(thin.w, LOUNGE_W > 130 ? LOUNGE_W : 130);
});

test("letters land on the reader, the person's desk, or the door", () => {
  const { everyone, seating: seats } = crowd();
  const s = layout(everyone, seats, { width: 600 });
  assert.deepEqual(anchor(s, { kind: "owner" }), s.owner);
  assert.deepEqual(anchor(s, { kind: "door" }), s.door);
  const t2 = s.spots.get("t2");
  assert.deepEqual(anchor(s, { kind: "person", key: "t2" }), { x: t2.x + 3, y: t2.y - 2 });
});

test("every sprite and atlas the art lists is a file of that size (tools/office-art/build.ts --check redraws them)", async () => {
  const { readdirSync, statSync } = await import("node:fs");
  const dir = new URL("../../../defaults/mods/office/sprites/", import.meta.url);
  const walk = (d, at = "") => readdirSync(new URL(at, d)).flatMap((f) => (statSync(new URL(at + f, d)).isDirectory() ? walk(d, `${at}${f}/`) : [at + f]));
  const files = walk(dir).filter((f) => f.endsWith(".svg")).sort();
  const listed = [...Object.keys(SPRITES).map((n) => `${n}.svg`), ...Object.keys(ATLAS), "glow.svg"].sort();
  assert.deepEqual(files, listed);
  for (const [name, [w, h]] of [...Object.entries(SPRITES).map(([n, s]) => [`${n}.svg`, s]), ...Object.entries(ATLAS)]) {
    const text = readFileSync(new URL(name, dir), "utf8");
    assert.ok(text.startsWith(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">`), name);
  }
});
