// The office mod with Pixel Office's own renderer (plugin/office.js) running in
// node on stand-ins of Quoterm: it starts on the shipped map, shows the
// people Quoterm has, opens terminals, the legend, someone's look, keeps the
// plugin's storage in shared state, starts again when the person's office
// files change, and stops while it isn't on screen.
process.env.TZ = "UTC";
import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { byId, calls, host, nodeOf, resetHost, texts } from "./stubs/host.mjs";

const { default: Office, forgetCommands } = await import("../../../defaults/mods/office/main.js");
const { STORE } = await import("../../../defaults/mods/office/lib/orca.js");
const { resetFeed } = await import("../../../defaults/mods/office/lib/feed.js");

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** A context whose sleeps are short real ones: the plugin's loop runs, the test goes on. */
function liveCx() {
  const cx = { tasks: [], notified: 0, timers: [], stopped: 0 };
  cx.spawn = (run) => {
    cx.tasks.push(Promise.resolve().then(() => run(cx)).catch((e) => (cx.error = e)));
  };
  cx.notify = () => (cx.notified += 1);
  cx.sleep = (ms) => wait(Math.min(ms, 2));
  cx.timer = { every: (ms, run) => cx.timers.push([ms, run]), after: () => {} };
  cx.focus_handle = () => ({ focus() {} });
  cx.stop_propagation = () => (cx.stopped += 1);
  return cx;
}

const AGENTS = [{ address: "t1", status: "working", app: "claude", space: "s1", pane: "p1", since: 0 }, { address: "t2", status: "idle", app: "codex", space: "s2", pane: "p2", pane_name: "release", since: 0 }];

/** The office in a window (the shipped map), its people: bot cto (t1) and agent t2. */
async function open(props = { overlay: "o1" }, before = () => {}) {
  resetHost();
  // The core's answers are module state shared by copies: each test starts without them.
  resetFeed();
  forgetCommands();
  before();
  host.props = props;
  host.layout = { id: "root", children: [] };
  host.spaces = [{ id: "s1", active: true }, { id: "s2", active: false }];
  host.agents = AGENTS;
  host.terminals = [{ address: "t1", state: "live", labels: { bot: "cto", kind: "direct" }, name: "cto" }, { address: "t2", state: "live", name: "release" }];
  host.hc = async (args) => (args[0] === "bots" ? { code: 0, stdout: JSON.stringify({ bots: [{ id: "cto", name: "[CTO] Kolyamba" }] }), stderr: "" } : { code: 0, stdout: '{"items":[]}', stderr: "" });
  const cx = liveCx();
  const view = new Office();
  view.init(null, cx);
  view.screen.width = 1600;
  view.screen.height = 1000;
  view.shim.resized();
  for (let i = 0; i < 200 && !view.office; i += 1) await wait(5);
  await view.office.starting;
  await wait(20);
  return { view, cx, tick: async () => { for (const [, run] of cx.timers) run(cx); await wait(20); } };
}

const close = (s) => s.view.close();

test("it starts on the shipped map and shows the people of the space it is in", async () => {
  const s = await open();
  try {
    assert.equal(s.view.error, null);
    assert.equal(s.view.office.ui.notice, null, "no notice: the map and packs loaded");
    assert.ok(host.reads.includes("/home/me/.config/quoterm/office/map.json"), "the person's folder first");
    assert.ok(host.reads.includes("/home/me/.config/quoterm/mods/office/office/map.json"), "then the plugin's own");
    await s.tick();
    assert.deepEqual(s.view.office.keys().sort(), ["cto"], "t2 is in another space");
    host.shared["quoterm.office"] = { spaces: "all" };
    await s.tick();
    assert.deepEqual(s.view.office.keys().sort(), ["cto", "t2"], "Settings → Office: every space, at once");
    const hud = s.view.office.ui.hud.rows.flat().map((x) => x.text).join("");
    assert.match(hud, /ботов: 2/);
    const tree = nodeOf(s.view.render(s.cx));
    assert.ok(calls(tree, "child").some(({ args }) => args[0]?.kind === "canvas"), "the office's canvas");
    assert.ok(texts(tree).includes("Легенда"), "the plugin's toolbar");
  } finally {
    await close(s);
  }
});

test("a click on someone opens their terminal; a bot without one, its card", async () => {
  const s = await open();
  try {
    await s.tick();
    s.view.shim.env.clicked("cto");
    assert.deepEqual(host.runs.at(-1), ["pane.focus", { pane: "p1" }]);
    assert.equal(await s.view.office.panelClick("open", {}), undefined);
    // The bot's terminal in no pane (Quoterm lists no agent for it): it opens on top.
    host.agents = [];
    await s.tick();
    s.view.shim.env.clicked("cto");
    assert.deepEqual(host.runs.at(-1), ["terminal.peek", { terminal: "t1" }]);
    host.terminals = [];
    host.agents = [];
    await s.tick();
    // Its card is the bots mod's, wherever its panel is (or with none on screen: mod.json "commands").
    const overlays = host.overlays.length;
    for (const choice of [undefined, { enabled: false }, { enabled: true, place: "right" }]) {
      host.shared["quoterm.bots"] = choice;
      s.view.shim.env.clicked("cto");
      assert.deepEqual(host.runs.at(-1), ["bots.card-cto", undefined]);
    }
    assert.equal(host.overlays.length, overlays, "the office opens no card window itself");
  } finally {
    await close(s);
  }
});

test("a click on someone in the canvas opens their terminal: the pointer through the plugin's own hit test", async () => {
  const s = await open();
  try {
    await s.tick();
    // Where cto stands: the pointer over the office (window px) until the plugin's tooltip names them.
    const spot = scan(s, () => tip(s).includes("Kolyamba"));
    assert.ok(spot, "cto is in the office");
    assert.equal(s.view.shim.cursor, "pointer");
    const before = host.runs.length;
    s.view.pointer("pointerdown", { local_position: spot });
    s.view.pointer("pointerup", { local_position: spot });
    assert.deepEqual(host.runs.slice(before), [["pane.focus", { pane: "p1" }]]);
    assert.equal(s.view.office.ui.panel?.kind, "bot", "and the plugin's own panel for them");
  } finally {
    await close(s);
  }
});

/** The first window px where `found()` holds as the pointer passes over the office. */
function scan(s, found, step = 3) {
  const k = host.scale;
  for (let y = 2; y < 1000 / k; y += step) {
    for (let x = 2; x < 1600 / k; x += step) {
      s.view.pointer("pointermove", { local_position: { x, y } });
      if (found()) return { x, y };
    }
  }
  return null;
}
const tip = (s) => (s.view.office.ui.tooltip?.lines ?? []).flat().map((x) => x.text).join("");
const click = (s, at) => {
  s.view.pointer("pointerdown", { local_position: at });
  s.view.pointer("pointerup", { local_position: at });
};

const CTO_CORE = {
  id: "cto", name: "[CTO] Kolyamba", avatar: "/bots/cto/avatar.png",
  conversations: [
    { thread: "th7", kind: "direct", address: "bot:cto#th7", at_ms: 1000 },
    { thread: "th13", kind: "task", address: "bot:cto#th13", item: "i13", title: "Релиз 1.4", at_ms: 2000 },
    { thread: "th1", kind: "task", address: "bot:cto#th1", at_ms: 3000, archived: true },
  ],
};

test("a bot's panel: its picture and its current chat, from the core", async () => {
  const s = await open();
  try {
    host.hc = async (args) => {
      if (args[0] === "bots") return { code: 0, stdout: JSON.stringify({ bots: [CTO_CORE] }), stderr: "" };
      if (args[0] === "mail" && args[3] === "bot:cto#th13") {
        const messages = [
          { id: "m1", from: "owner", to: "bot:cto#th13", text: "Как релиз?", created_ms: 1 },
          { id: "m2", from: "bot:cto#th13", to: "owner", text: "Жду CI,   потом тег.", created_ms: 2 },
        ];
        return { code: 0, stdout: JSON.stringify({ messages }), stderr: "" };
      }
      return { code: 0, stdout: '{"items":[]}', stderr: "" };
    };
    host.exec = async (cmd, args) => (cmd === "sh" && args.includes("/bots/cto/avatar.png") ? { code: 0, stdout: "cto .office/avatars/cto-1-2.png\n", stderr: "" } : { code: 1, stdout: "", stderr: "" });
    await s.tick();
    await wait(30);
    const spot = scan(s, () => tip(s).includes("Kolyamba"));
    click(s, spot);
    for (let i = 0; i < 100 && s.view.office.ui.panel?.model?.chat?.kind !== "ok"; i += 1) await wait(5);
    const chat = s.view.office.ui.panel.model.chat;
    assert.deepEqual([chat.title, chat.lastSaid, chat.chats], ["задача i13 · Релиз 1.4", "Жду CI, потом тег.", 2], "the latest open conversation, what the bot last said there");
    const tree = nodeOf(s.view.render(s.cx));
    const avatar = byId(tree, "bot-avatar");
    assert.equal(avatar?.kind, "image");
    assert.equal(avatar.args[0], ".office/avatars/cto-1-2.png", "the bot's picture, copied into the app's folder");
  } finally {
    await close(s);
  }
});

test("the office knows nothing of where the bots panel is: neither its choice nor its blocks", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../../../defaults/mods/office/main.js", import.meta.url), "utf8");
  for (const word of ["quoterm.bots", "bots-panel", '"bots"', "bot-card"]) assert.ok(!src.includes(word), word);
});

test("the owner's desk opens Items; a bot's plate at its desk, its card", async () => {
  const s = await open();
  try {
    await s.tick();
    const desk = scan(s, () => tip(s).includes("Items"));
    assert.ok(desk, "the owner's desk says what it opens");
    assert.equal(s.view.shim.cursor, "pointer");
    click(s, desk);
    assert.deepEqual(host.runs.at(-1), ["mod.open", { name: "items" }]);
    // A plate for cto (its look's «Табличка»), seen close up as the plugin draws plates.
    s.view.office.openLook("cto");
    s.view.office.plateInput("CTO");
    await s.view.office.panelClick("close", {});
    // Close to cto's desk: Cmd+wheel over cto.
    const cto = scan(s, () => tip(s).includes("Kolyamba"));
    for (let i = 0; i < 6; i += 1) s.view.wheel({ local_position: cto, delta: { x: 0, y: 120 }, modifiers: { platform: true } });
    await wait(30);
    const plate = scan(s, () => tip(s).includes("карточка бота"), 2);
    assert.ok(plate, "cto's plate says it opens the card");
    click(s, plate);
    assert.deepEqual(host.runs.at(-1), ["bots.card-cto", undefined], "its card, from the bots mod (no bots panel here)");
  } finally {
    await close(s);
  }
});

test("office.open-<key> opens someone outside the shown space too", async () => {
  const s = await open();
  try {
    await s.tick();
    assert.deepEqual(s.view.office.keys().sort(), ["cto"], "t2 is in another space");
    s.view.command("open-t2", s.cx);
    assert.deepEqual(host.runs.at(-1), ["pane.focus", { pane: "p2" }]);
    s.view.command("open-cto", s.cx);
    assert.deepEqual(host.runs.at(-1), ["pane.focus", { pane: "p1" }], "a bot by its id");
  } finally {
    await close(s);
  }
});

test("the legend draws over the journal, in the plugin's page order", async () => {
  const s = await open();
  try {
    s.view.command("journal", s.cx);
    s.view.command("legend", s.cx);
    const tree = nodeOf(s.view.render(s.cx));
    // The panels over the canvas (each in its place of the left column, so look inside).
    const layer = calls(tree, "children").map(({ args }) => args[0]).find((kids) => kids.some((n) => byId(n, "legend")) && kids.some((n) => byId(n, "journal")));
    const at = (id) => layer.findIndex((n) => byId(n, id));
    assert.ok(at("journal") >= 0, "both are open");
    assert.ok(at("legend") > at("journal"), "the legend is later, so on top");
  } finally {
    await close(s);
  }
});

test("a command reaching two copies acts once; the same one again acts again", async () => {
  const s = await open();
  const other = new Office();
  other.init(null, liveCx());
  try {
    s.view.command("legend", s.cx);
    other.command("legend", s.cx);
    assert.ok(s.view.office.ui.legend, "the app sent it to both copies: once");
    s.view.command("legend", s.cx);
    other.command("legend", s.cx);
    assert.equal(s.view.office.ui.legend, null, "pressed again at once: it closes");
    const labels = [s.view.office.ui.zoom];
    for (let i = 0; i < 2; i += 1) {
      s.view.command("zoom-in", s.cx);
      labels.push(s.view.office.ui.zoom);
    }
    assert.equal(new Set(labels).size, 3, `Cmd-+ twice zooms twice: ${labels.join(" → ")}`);
  } finally {
    await other.close();
    await close(s);
  }
});

test("the legend and the journal open by command (Cmd-Alt-L is office.legend) and draw as panels", async () => {
  const s = await open();
  try {
    s.view.command("legend", s.cx);
    assert.ok(s.view.office.ui.legend);
    const tree = nodeOf(s.view.render(s.cx));
    assert.ok(byId(tree, "legend"));
    assert.ok(texts(tree).some((t) => t.includes("Кабинет CEO")));
    s.view.command("legend", s.cx);
    assert.equal(s.view.office.ui.legend, null);
    s.view.command("journal", s.cx);
    assert.ok(byId(nodeOf(s.view.render(s.cx)), "journal"));
  } finally {
    await close(s);
  }
});

test("office.look-<key>: the window opens on the bot's appearance editor; a choice is kept in shared state", async () => {
  const s = await open({ overlay: "o1", look: "bot:cto" });
  try {
    await s.tick();
    for (let i = 0; i < 50 && s.view.office.ui.panel?.kind !== "appearance"; i += 1) await wait(5);
    const panel = s.view.office.ui.panel;
    assert.equal(panel.kind, "appearance");
    assert.equal(panel.key, "cto", "props.look bot:cto is the plugin's desk cto");
    await s.view.office.panelClick("set", { field: "accessory", value: panel.accessory.at(-1).value });
    await wait(10);
    assert.ok(host.shared[STORE]?.["appearance:cto"], "the look is in the plugin's storage (its key), in shared state");
    s.view.afterTurn(s.cx);
    assert.equal(s.view.plateKey, "cto", "the plate field follows the editor");
    assert.ok(byId(nodeOf(s.view.render(s.cx)), "side-panel"));
  } finally {
    await close(s);
  }
});

test("a change in ~/.config/quoterm/office starts the office again on it", async () => {
  const s = await open();
  try {
    const before = s.view.shim;
    host.files["/home/me/.config/quoterm/office/map.json"] = null;
    const w = host.watches.find((x) => x.path === "/home/me/.config/quoterm/office");
    assert.ok(w, "it watches the person's office folder");
    w.fire(["/home/me/.config/quoterm/office/map.json"]);
    for (let i = 0; i < 100 && s.view.shim === before; i += 1) await wait(5);
    assert.notEqual(s.view.shim, before, "a new copy of the office");
    assert.equal(before.previews.size, 0, "the old one let go");
  } finally {
    await close(s);
  }
});

test("~/.config/quoterm/office made after the start: the office starts again on what was put in it", async () => {
  const s = await open(undefined, () => (host.watchReject = true));
  try {
    const before = s.view.shim;
    host.files["/home/me/.config/quoterm/office/map.json"] = '{"name":"Mine"}';
    host.watchReject = false;
    for (let i = 0; i < 200 && s.view.shim === before; i += 1) await wait(5);
    assert.notEqual(s.view.shim, before, "no change event needed: the folder's coming is the change");
    assert.ok(host.watches.some((w) => w.path === "/home/me/.config/quoterm/office"), "and it is watched from then on");
  } finally {
    await close(s);
  }
});

test("hidden (the window, or the tab's panel closed): the plugin hears it and the core isn't asked", async () => {
  const s = await open({ place: "right" });
  try {
    host.window = { visible: false };
    const asked = host.hcs.length;
    await s.tick();
    assert.equal(s.view.shim.env.document.visibilityState, "hidden");
    assert.equal(host.hcs.length, asked);
  } finally {
    await close(s);
  }
});

test("the wheel pans, Cmd+wheel and a pinch zoom: GPUI's events as the browser's to the plugin", async () => {
  const s = await open();
  try {
    const zoom = () => Number(texts(nodeOf(s.view.render(s.cx))).find((t) => /^\d+(\.\d+)?×$/.test(t))?.slice(0, -1));
    const at = { local_position: { x: 800, y: 500 } };
    const start = zoom();
    assert.ok(start > 0, "the zoom label");
    for (let i = 0; i < 3; i += 1) s.view.wheel({ ...at, delta: { x: 0, y: -120 }, modifiers: {} });
    await wait(30);
    assert.equal(zoom(), start, "a plain wheel pans");
    for (let i = 0; i < 3; i += 1) s.view.wheel({ ...at, delta: { x: 0, y: 120 }, modifiers: { platform: true } });
    await wait(30);
    const zoomedIn = zoom();
    assert.ok(zoomedIn > start, `Cmd+wheel up zooms in: ${start} → ${zoomedIn}`);
    for (let i = 0; i < 3; i += 1) s.view.pinch({ ...at, delta: -0.5 });
    await wait(30);
    assert.ok(zoom() < zoomedIn, "fingers together zoom out");
  } finally {
    await close(s);
  }
});

// ---- the office in the app's center (mod.open: a window `in: "tab"`)

test("mod.json opens the office in the app's center, in place of the tab's terminals", async () => {
  const { readFile } = await import("node:fs/promises");
  const meta = JSON.parse(await readFile(new URL("../../../defaults/mods/office/mod.json", import.meta.url), "utf8"));
  assert.equal(meta.overlay.kind, "window");
  assert.equal(meta.overlay.in, "tab", "drawn in the block showing the tab, not floating");
  assert.equal(meta.overlay.width, undefined, "as big as that block");
});

test("a press on the office is the office's: it never reaches the window to drag it, and a drag pans the office", async () => {
  const s = await open();
  try {
    await s.tick();
    const root = byId(nodeOf(s.view.render(s.cx)), "office-root");
    const stopped = s.cx.stopped;
    root.handlers.on_mouse_down({ local_position: { x: 400, y: 300 } }, s.cx);
    root.handlers.on_mouse_up({ local_position: { x: 400, y: 300 } }, s.cx);
    assert.equal(s.cx.stopped, stopped + 1, "the press stops at the office");
    // The whole office fits at the start (nothing to pan): closer, around cto.
    const cto = scan(s, () => tip(s).includes("Kolyamba"));
    for (let i = 0; i < 3; i += 1) s.view.wheel({ local_position: cto, delta: { x: 0, y: 120 }, modifiers: { platform: true } });
    await wait(30);
    const before = scan(s, () => tip(s).includes("Kolyamba"));
    assert.ok(before, "cto is in the office");
    // Grab the floor beside cto and drag 120 px right (the office is as tall as the view: no room up or down).
    const from = { x: before.x - 30, y: before.y };
    const to = { x: from.x + 120, y: from.y };
    root.handlers.on_mouse_down({ local_position: from }, s.cx);
    for (let i = 1; i <= 4; i += 1) root.handlers.on_mouse_move({ local_position: { x: from.x + 30 * i, y: from.y }, pressed_button: "left" }, s.cx);
    root.handlers.on_mouse_up({ local_position: to }, s.cx);
    await wait(30);
    const after = scan(s, () => tip(s).includes("Kolyamba"));
    assert.ok(after, "cto is still in sight");
    assert.ok(Math.abs(after.x - before.x - 120) <= 6 && Math.abs(after.y - before.y) <= 6, `the office moved with the pointer: ${JSON.stringify(before)} → ${JSON.stringify(after)}`);
  } finally {
    await close(s);
  }
});

test("Esc in the center closes it; with the office's own panel open, that panel first", async () => {
  const s = await open();
  try {
    await s.tick();
    s.view.office.openLook("cto");
    assert.equal(s.view.office.ui.panel?.kind, "appearance");
    s.view.key({ key: "escape", modifiers: {} }, s.cx);
    assert.equal(s.view.office.ui.panel, null, "the panel closed");
    assert.deepEqual(host.closed, [], "the office stays");
    const stopped = s.cx.stopped;
    s.view.key({ key: "escape", modifiers: {} }, s.cx);
    assert.deepEqual(host.closed, ["o1"], "then Esc closes the office");
    assert.equal(s.cx.stopped, stopped + 1, "and goes no further");
  } finally {
    await close(s);
  }
});

test("in the center a click on someone with a pane closes the office, so their pane shows", async () => {
  const s = await open();
  try {
    await s.tick();
    s.view.shim.env.clicked("cto");
    assert.deepEqual(host.closed, ["o1"]);
    assert.deepEqual(host.runs.at(-1), ["pane.focus", { pane: "p1" }]);
    // Without a pane the terminal opens on top of the office, which stays.
    host.agents = [];
    await s.tick();
    s.view.shim.env.clicked("cto");
    assert.deepEqual(host.closed, ["o1"]);
    assert.deepEqual(host.runs.at(-1), ["terminal.peek", { terminal: "t1" }]);
  } finally {
    await close(s);
  }
  const tab = await open({ place: "right" });
  try {
    await tab.tick();
    tab.view.shim.env.clicked("cto");
    assert.deepEqual(host.closed, [], "the tab's office is beside the panes: nothing to close");
  } finally {
    await close(tab);
  }
});

test("office.look-<bot> with the office in the center opens the look there, not another window", async () => {
  const s = await open();
  try {
    await s.tick();
    s.view.command("look-cto", s.cx);
    assert.equal(s.view.office.ui.panel?.kind, "appearance");
    assert.equal(s.view.office.ui.panel.key, "cto");
    assert.deepEqual(host.overlays, []);
  } finally {
    await close(s);
  }
});

// ---- one office, two places: the center's map, the right tab's control panel

/** The layout with the right panel open on the office's tab. */
const RIGHT_SHOWN = { id: "root", children: [{ id: "panel", hidden: false, children: [{ id: "panel-body", active: "office-panel", children: [{ id: "office-panel" }] }] }] };

/** The office in the center (s) and the right tab's copy beside it, the tab shown. */
async function openBoth() {
  const s = await open();
  host.layout = RIGHT_SHOWN;
  host.props = { place: "right" };
  const rcx = liveCx();
  const right = new Office();
  right.init(null, rcx);
  right.screen.width = 600;
  right.screen.height = 900;
  right.shim.resized();
  for (let i = 0; i < 200 && !right.office; i += 1) await wait(5);
  await s.tick();
  for (const [, run] of rcx.timers) run(rcx);
  await wait(20);
  return { s, right, rcx, drawn: () => nodeOf(right.render(rcx)), center: () => nodeOf(s.view.render(s.cx)) };
}

const canvases = (tree) => calls(tree, "child").filter(({ args }) => args[0]?.kind === "canvas").length;

test("the office in the center with the right tab shown: one map, in the center; the tab is its control panel", async () => {
  const b = await openBoth();
  try {
    const tab = b.drawn();
    assert.ok(byId(tab, "office-control"), "the tab is the control panel");
    assert.equal(canvases(tab), 0, "no second map in the tab");
    assert.equal(b.right.live(), false, "the tab's own plugin sleeps: one renderer");
    assert.ok(texts(tab).includes("Весь офис") && texts(tab).some((t) => /^Тема/.test(t)), "the controls are in the tab");
    assert.ok(texts(tab).some((t) => t.startsWith("Журнал")) && texts(tab).includes("Легенда"), "the journal and the legend, as sections");
    const center = b.center();
    assert.equal(canvases(center), 1, "the map is in the center");
    assert.ok(!texts(center).includes("Весь офис") && !texts(center).includes("Легенда"), "the controls aren't drawn over the map too");
    // The tab's buttons act on the center's office: one state.
    const zoom = b.s.view.office.ui.zoom;
    const plus = calls(tab, "child").map(({ node }) => node).find((n) => texts(n).length === 1 && texts(n)[0] === "+" && n.handlers.on_click);
    plus.handlers.on_click({}, b.rcx);
    assert.notEqual(b.s.view.office.ui.zoom, zoom, "+ in the tab zooms the center's office");
    // The journal and the legend open in the tab, not over the map.
    b.s.view.command("journal", b.s.cx);
    b.s.view.command("legend", b.s.cx);
    assert.ok(byId(b.drawn(), "journal") && texts(b.drawn()).some((t) => t.includes("Кабинет CEO")), "open in the tab");
    assert.ok(!byId(b.center(), "journal") && !byId(b.center(), "legend"), "not over the map");
  } finally {
    await b.right.close();
    await close(b.s);
  }
});

test("a click on a bot in the center shows its page in the right tab; the office stays", async () => {
  const b = await openBoth();
  try {
    const spot = scan(b.s, () => tip(b.s).includes("Kolyamba"));
    assert.ok(spot, "cto is in the office");
    const runs = host.runs.length;
    click(b.s, spot);
    assert.equal(b.s.view.office.ui.panel?.kind, "bot");
    assert.deepEqual(host.runs.slice(runs), [], "no pane shown: the click chose them");
    assert.deepEqual(host.closed, [], "the office stays in the center");
    const tab = b.drawn();
    assert.ok(byId(tab, "side-panel"), "their page is in the tab");
    assert.ok(texts(tab).includes("Открыть терминал"), "with «Открыть терминал»");
    assert.ok(!byId(b.center(), "side-panel"), "not over the map");
  } finally {
    await b.right.close();
    await close(b.s);
  }
});

test("the right panel hidden: the center has its panels over the map; the office closed: the tab is the small office again", async () => {
  const b = await openBoth();
  try {
    host.layout = { id: "root", children: [{ id: "panel", hidden: true, children: [{ id: "panel-body", active: "office-panel", children: [{ id: "office-panel" }] }] }] };
    assert.ok(texts(b.center()).includes("Весь офис"), "the controls over the map, as before");
    host.layout = RIGHT_SHOWN;
    assert.ok(!texts(b.center()).includes("Весь офис"));
    await close(b.s);
    const tab = b.drawn();
    assert.equal(byId(tab, "office-control"), null, "closed: no control panel");
    assert.equal(canvases(tab), 1, "the small office's map again");
    assert.equal(b.right.live(), true, "its plugin wakes");
  } finally {
    await b.right.close();
    await close(b.s);
  }
});
