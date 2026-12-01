// The office as drawn, its clicks, and what it costs: nothing asked of the core
// and nothing moving while the window is hidden or the office isn't on screen.
import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { byId, calls, draw, fakeCx, host, nodeOf, resetHost, settle, texts } from "./stubs/host.mjs";

let clock = Date.UTC(2026, 11, 1, 12, 0, 0);
Date.now = () => clock;
const { default: Office, POLL_MS, FLIGHT_MS, TYPE_MS, WALK_MS } = await import("../../../defaults/mods/office/main.js");
const { resetFeed } = await import("../../../defaults/mods/office/lib/feed.js");

const T = (address, extra = {}) => ({ address, state: "live", status: "idle", program: { agent: true, name: "Claude Code" }, labels: {}, ...extra });
const A = (address, extra = {}) => ({ address, pane: `p-${address}`, space: "s1", space_name: "demo", tab_name: address, status: "idle", since: null, ...extra });
const LAYOUT = (o = {}) => ({ id: "root", children: [
  { id: "sidebar", children: [{ id: "bots", hidden: o.botsHidden ?? false }] },
  { id: "work", children: [
    { id: "panel", hidden: o.panelHidden ?? true, children: [{ id: "panel-body", active: o.active ?? "files", children: [{ id: "files" }, { id: "office-panel" }] }] },
    { id: "office", hidden: o.stripHidden ?? false, size: { px: o.px ?? 120 } },
  ] },
] });

/** A core with one bot and items; every call is recorded in host.hcs. */
function world({ visible = true, layout = LAYOUT(), office = undefined } = {}) {
  resetHost();
  resetFeed();
  host.window.visible = visible;
  host.layout = layout;
  // The band's tests: the compact strip and one floor (the defaults are the building in the tab).
  host.shared["quoterm.office"] = { place: "bottom", view: "band", ...(office ?? {}) };
  host.spaces = [{ id: "s1", name: "demo", active: true }];
  host.terminals = [T("t1", { labels: { bot: "cto", kind: "direct" }, status: "working" }), T("t2", { status: "blocked" }), T("t3", { status: "working" }), T("t4")];
  host.agents = [A("t2", { status: "blocked" }), A("t3", { status: "working" }), A("t4")];
  host.hc = async (args) => {
    if (args[0] === "bots") return { code: 0, stdout: JSON.stringify({ bots: [{ id: "cto", name: "[CTO] Kolyamba", dir: "/b/cto" }] }), stderr: "" };
    if (args[0] === "item") return { code: 0, stdout: JSON.stringify({ items: [{ id: "i1", status: "needs-you", agent: { address: "t4" } }] }), stderr: "" };
    return { code: 1, stdout: "", stderr: "unexpected" };
  };
}

async function start(props = { place: "bottom" }) {
  host.props = props;
  const cx = fakeCx();
  const view = new Office();
  view.init(props, cx);
  await settle(cx);
  return { view, cx, draw: () => nodeOf(draw(view, cx)) };
}
const tick = async (s) => { s.view.tick(s.cx); await settle(s.cx); };
const moving = (tree) => calls(tree, "loop").length + calls(tree, "transition").length + calls(tree, "frames").length;

test("hidden window: no core calls and nothing moves; shown again: it looks and moves", async () => {
  world({ visible: false });
  const s = await start();
  assert.equal(s.cx.timers[0][0], POLL_MS);
  assert.ok(POLL_MS >= 4000, "never more often than the mail bar");
  await tick(s);
  await tick(s);
  assert.deepEqual(host.hcs, [], "nothing asked while hidden");
  const still = s.draw();
  assert.equal(moving(still), 0, "no loops or transitions while hidden");
  assert.ok(calls(still, "child").length > 0, "a still picture is drawn");

  host.window.visible = true;
  const before = s.cx.notified;
  await tick(s);
  assert.ok(s.cx.notified > before, "coming back redraws");
  assert.deepEqual(host.hcs.map((a) => a.join(" ")).sort(), ["bots --json", "item ls --json"]);
  const live = s.draw();
  assert.ok(calls(live, "frames").length > 0, "typing hands move");
  assert.ok(byId(live, "o-p-bot:cto"), "the bot from hc bots");
});

test("folded strip, another place, or turned off: no core calls and no motion", async () => {
  for (const [why, setup] of [
    ["folded", { layout: LAYOUT({ px: 28 }) }],
    ["placed on the right", { office: { place: "right" } }],
    ["off", { office: { enabled: false } }],
    ["strip hidden", { layout: LAYOUT({ stripHidden: true }) }],
  ]) {
    world(setup);
    const s = await start();
    await tick(s);
    assert.deepEqual(host.hcs, [], `${why}: nothing asked`);
    assert.equal(moving(s.draw()), 0, `${why}: nothing moves`);
  }
  // The right panel's copy, its tab shown.
  world({ office: { place: "right" }, layout: LAYOUT({ panelHidden: false, active: "office-panel" }) });
  await start({ place: "right" });
  assert.equal(host.hcs.length, 2, "the right panel's copy looks when its tab shows");
});

test("folded: a bar with the counts; a click opens it at the chosen scale", async () => {
  world({ layout: LAYOUT({ px: 28 }), office: { scale: 3 } });
  const s = await start();
  const bar = s.draw();
  assert.deepEqual(texts(bar), ["Office", "1 need you", "2 working", "1 resting", "▴"], "from what the window knows (folded, the core isn't asked): t2 blocked; the bot and t3 at work; t4 resting");
  bar.handlers.on_click();
  assert.deepEqual(host.runs.at(-1), ["layout.resize", { id: "office", px: 180 }]);
  world();
  const open = await start();
  byId(open.draw(), "office-fold").handlers.on_click();
  assert.deepEqual(host.runs.at(-1), ["layout.resize", { id: "office", px: 28 }]);
});

test("clicks: a person shows their terminal; a bot's name its card", async () => {
  world();
  const s = await start();
  const tree = s.draw();
  const cx = fakeCx();
  byId(tree, "o-p-t3").handlers.on_click(null, cx);
  assert.deepEqual(host.runs.at(-1), ["pane.focus", { pane: "p-t3" }]);
  byId(tree, "o-p-bot:cto").handlers.on_click(null, cx);
  assert.deepEqual(host.runs.at(-1), ["terminal.peek", { terminal: "t1" }], "a bot in the background: a peek");
  byId(tree, "o-name-bot:cto").handlers.on_click(null, cx);
  assert.equal(host.runs.at(-1)[0], "bots.card-cto", "the bots panel opens its card");
  // Without the bots panel, the card's own window.
  host.layout = LAYOUT({ botsHidden: true });
  byId(s.draw(), "o-name-bot:cto").handlers.on_click(null, cx);
  assert.equal(host.overlays.at(-1).mod, "bots");
  assert.deepEqual(host.overlays.at(-1).props, { bot: "cto", tab: "settings" });
  assert.equal(host.overlays.at(-1).key, "bot-card");
});

test("a new letter flies as an envelope from the sender to the reader, natively, then is gone", async () => {
  world();
  host.shared["quoterm.mail.letters"] = { letters: [{ id: "m1", from: "t3", to: "owner", at: clock - 5000 }] };
  const s = await start();
  assert.equal(byId(s.draw(), "o-mail-m1"), null, "what was there before isn't news");
  host.shared["quoterm.mail.letters"] = { letters: [{ id: "m1", from: "t3", to: "owner", at: clock - 5000 }, { id: "m2", from: "t3", to: "t2", at: clock }] };
  const tree = s.draw();
  const env = byId(tree, "o-mail-m2");
  assert.ok(env, "m2 flies");
  const tr = Object.fromEntries(env.calls.filter(([k]) => k === "transition").map(([, [prop, policy]]) => [prop, policy]));
  const left = env.calls.find(([k]) => k === "left")[1][0];
  assert.equal(tr.left.duration, FLIGHT_MS);
  assert.ok(tr.left.from < left, "from t3's desk on the left to t2 in the queue on the right");
  assert.equal(tr.opacity.delay, FLIGHT_MS, "it fades when it lands, with no timer");
  assert.equal(byId(tree, "o-mail-m1"), null);
  clock += 10000;
  assert.equal(byId(s.draw(), "o-mail-m2"), null, "gone after landing and reading");
  // While hidden, letters are noted but don't fly.
  host.window.visible = false;
  host.shared["quoterm.mail.letters"] = { letters: [{ id: "m3", from: "t3", to: "t2", at: clock }] };
  assert.equal(byId(s.draw(), "o-mail-m3"), null);
});

test("Needs you: a ! over whoever is blocked, a ? over one with an item; each appears once, then stays still", async () => {
  world();
  const s = await start();
  const tree = s.draw();
  const sign = (key) => byId(tree, `o-sign-${key}`);
  assert.equal(sign("t2").calls.find(([k]) => k === "child")[1][0].args[0], "mods/office/sprites/bubble-blocked.svg");
  assert.equal(sign("t4").calls.find(([k]) => k === "child")[1][0].args[0], "mods/office/sprites/bubble-ask.svg");
  const tr = sign("t2").calls.filter(([k]) => k === "transition").map(([, [prop, policy]]) => [prop, policy]);
  assert.ok(tr.some(([prop, policy]) => prop === "top" && policy.from != null), "it drops in as it appears");
  assert.ok(tr.some(([prop, policy]) => prop === "opacity" && policy.from === 0 && policy.duration <= 2000), "and fades in, once");
  assert.equal(sign("t3"), null);
});

test("waiting for hours costs no redraws: nothing loops, typing steps every TYPE_MS, a walk ends by itself", async () => {
  world();
  const s = await start();
  const tree = s.draw();
  assert.equal(calls(tree, "loop").length, 0, "no loop anywhere: two waiting, one typing, the rest resting");
  const steps = calls(tree, "frames");
  assert.equal(steps.length, 4 * 2, "two typists (the bot and t3), two hands each, two places each");
  for (const { args } of steps) {
    assert.ok(args[1] >= 300 && args[1] <= 500, "a step every 300–500 ms, not every screen frame");
    assert.deepEqual(args[0].filter(Boolean), ["\u2588"], "a hand, then nothing, or the other way round");
  }
  assert.ok(TYPE_MS >= 300 && TYPE_MS <= 500);
  // Every transition there runs once: none of them waits for a timer of ours.
  for (const { args } of calls(tree, "transition")) assert.ok(args[1].duration <= WALK_MS, "short and once");
  // t4 stops waiting and goes to rest: it walks there, the swap at the end is native, once.
  host.hc = async (args) => (args[0] === "bots" ? { code: 0, stdout: JSON.stringify({ bots: [{ id: "cto", name: "CTO" }] }), stderr: "" } : { code: 0, stdout: JSON.stringify({ items: [] }), stderr: "" });
  resetFeed();
  await tick(s);
  const walking = s.draw();
  const walker = byId(walking, "o-p-t4");
  const swaps = calls(walker, "transition").filter(({ args }) => args[0] === "opacity");
  assert.deepEqual(swaps.map(({ args }) => args[1].delay), [WALK_MS, WALK_MS], "the walking picture goes and the pose comes when it arrives");
  assert.equal(calls(walking, "loop").length, 0, "walking legs don't loop either");
  clock += WALK_MS + 10;
  assert.equal(calls(byId(s.draw(), "o-p-t4"), "transition").filter(({ args }) => args[0] === "opacity").length, 0, "after the walk: just the pose");
});

test("the strip and the window open together ask the core once per poll", async () => {
  world();
  const strip = await start();
  const win = await start({ overlay: "o1" });
  assert.equal(host.hcs.length, 2, "one bots and one items call for both copies");
  await tick(win);
  await tick(strip);
  assert.equal(host.hcs.length, 2, "the next tick within POLL_MS reuses the answers");
  assert.ok(byId(win.draw(), "o-p-bot:cto"), "the window shows what the strip's look found");
  clock += POLL_MS;
  await tick(strip);
  await tick(win);
  assert.equal(host.hcs.length, 4, "a poll later: one look again, for both");
});

test("a strip too narrow scrolls to the person's office when someone starts waiting", async () => {
  world({ office: { scale: 3 } });
  const s = await start();
  s.view.width = 600;
  s.draw();
  assert.deepEqual(s.view.scroll.items, [1], "the office's room comes into view: two wait");
  s.draw();
  assert.deepEqual(s.view.scroll.items, [1], "not again while the queue stays");
  host.terminals.push(T("t9", { status: "blocked" }));
  host.agents.push(A("t9", { status: "blocked" }));
  s.draw();
  assert.deepEqual(s.view.scroll.items, [1, 1], "a third one waits: shown again");
  world({ office: { scale: 1 } });
  const wide = await start();
  wide.view.width = 2000;
  wide.draw();
  assert.deepEqual(wide.view.scroll.items, [], "it fits: no scrolling");
});

test("the layout follows the choice once per start and per change", async () => {
  world({ office: { place: "right" } });
  const s = await start();
  s.draw();
  s.draw();
  assert.deepEqual(host.runs, [["layout.hide", { id: "office" }]]);
  host.layout = LAYOUT({ stripHidden: true });
  host.shared["quoterm.office"] = { place: "bottom", scale: 3 };
  s.draw();
  assert.deepEqual(host.runs.slice(1), [["layout.show", { id: "office" }], ["layout.resize", { id: "office", px: 180 }]]);
});

test("the building view: the window draws the building through main.js; a click on someone shows their terminal", async () => {
  world({ office: { view: "building", place: "right" } });
  const s = await start({ overlay: "o1" });
  s.draw();
  // The plugin's own map.json from the mod's packs: the person has none.
  await (await import("../../../defaults/mods/office/lib/scene/index.js")).ensureWorld();
  s.view.house.view = { width: 900, height: 600 };
  s.draw();
  s.view.house.prepare(s.cx);
  const tree = s.draw();
  assert.ok(byId(tree, "office-building"), "the building, not the band");
  const someone = byId(tree, "o-p-t3");
  assert.ok(someone, "an agent at work is drawn");
  someone.handlers.on_click({}, s.cx);
  assert.deepEqual(host.runs.at(-1), ["pane.focus", { pane: "p-t3" }]);
});

test("the building keeps what the band tells about work: ✉ and ?, the card on hover, workers' plates, a chosen look", async () => {
  world({ office: { view: "building", place: "right" } });
  host.terminals.push(T("t6", { parent: "t3", status: "working", name: "fixer" }));
  host.agents.push(A("t6", { status: "working" }));
  host.shared["quoterm.office.looks"] = { t3: { character: "furries:fox", coat: "red", accessory: "cap" } };
  const s = await start({ overlay: "o1" });
  s.draw();
  await (await import("../../../defaults/mods/office/lib/scene/index.js")).ensureWorld();
  s.view.house.view = { width: 900, height: 600 };
  s.draw();
  s.view.house.prepare(s.cx);
  const tree = s.draw();
  assert.ok(byId(tree, "office-log") && byId(tree, "office-legend"), "the letter log and the legend");
  assert.ok(byId(tree, "o-p-t6"), "a worker is someone of its own");
  assert.equal(texts(byId(tree, "o-name-t6")).join(""), "demo", "its plate: its space");
  // The chosen look is drawn from the art: a fox, not the one by name.
  const art = await import("../../../defaults/mods/office/lib/scene/art.js");
  const { cleanLook } = await import("../../../defaults/mods/office/lib/looks.js");
  const look = cleanLook({ character: "furries:fox", coat: "red", accessory: "cap" }, art.defaultLook("t3"));
  const drawn = calls(byId(tree, "o-p-t3"), "text_color").map((c) => c.args[0]);
  const facing = s.view.house.spots.get("t3").facing;
  const layers = art.typeHands(look, facing)?.base ?? art.figure(look, "type", facing, 0).layers;
  for (const l of layers) assert.ok(drawn.includes(l.c), `the fox's ${l.c}, in its coat, typing`);
  const plain = art.figure(art.defaultLook("t3"), "type", facing, 0).layers.map((l) => l.c);
  assert.ok(plain.some((c) => !drawn.includes(c)), "not the look by name");
  const someone = byId(tree, "o-p-t3");
  someone.handlers.on_mouse_move({ position: { x: 10, y: 20 } });
  someone.handlers.on_hover(true, s.cx);
  await settle(s.cx);
  assert.deepEqual(host.overlays.at(-1).props, { card: "t3" }, "resting on someone opens their card");
});

test("⤢ in the tab opens the office on the whole screen; ⤡ there closes it", async () => {
  world({ office: { view: "building", place: "right" }, layout: LAYOUT({ panelHidden: false, active: "office-panel" }) });
  const tab = await start({ place: "right" });
  tab.draw();
  await (await import("../../../defaults/mods/office/lib/scene/index.js")).ensureWorld();
  tab.view.house.view = { width: 600, height: 500 };
  tab.draw();
  tab.view.house.prepare(tab.cx);
  byId(tab.draw(), "office-expand").handlers.on_click({}, fakeCx());
  assert.deepEqual(host.runs.at(-1), ["mod.open", { name: "office" }]);
  const win = await start({ overlay: "w7" });
  win.draw();
  win.view.house.view = { width: 900, height: 600 };
  win.draw();
  win.view.house.prepare(win.cx);
  assert.equal(byId(win.draw(), "office-expand"), null);
  byId(win.draw(), "office-shrink").handlers.on_click({}, fakeCx());
  assert.deepEqual(host.closed, ["w7"]);
  const { readFileSync } = await import("node:fs");
  const mod = JSON.parse(readFileSync(new URL("../../../defaults/mods/office/mod.json", import.meta.url), "utf8"));
  assert.ok(mod.overlay.width <= 1 && mod.overlay.width >= 0.95 && mod.overlay.height >= 0.95, "the window takes the whole screen");
});

test("a look at the core redraws the office only when the core said something new", async () => {
  world();
  const s = await start();
  await tick(s);
  const before = s.cx.notified;
  clock += POLL_MS;
  await tick(s);
  clock += POLL_MS;
  await tick(s);
  assert.equal(s.cx.notified, before, "the same bots and items: no redraw");
  const old = host.hc;
  host.hc = async (args) => (args[0] === "item" ? { code: 0, stdout: JSON.stringify({ items: [] }), stderr: "" } : old(args));
  clock += POLL_MS;
  await tick(s);
  assert.equal(s.cx.notified, before + 1, "an item answered: one redraw");
});

test("decor's click on someone (office.look-<key>) opens the look picker from the building in the tab", async () => {
  world({ office: { view: "building", place: "right" }, layout: LAYOUT({ panelHidden: false, active: "office-panel" }) });
  const tab = await start({ place: "right" });
  tab.draw();
  host.overlays.length = 0;
  tab.view.command("look-t3", tab.cx);
  assert.deepEqual(host.overlays.map((o) => [o.mod, o.key, o.props.look]), [["office", "office-look", "t3"]]);
});
