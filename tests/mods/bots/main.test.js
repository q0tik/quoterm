// The bots panel and Settings → Bots as drawn, and what their clicks do.
import "./stubs/hooks.mjs";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { byId, draw, fakeCx, host, nodeOf, resetHost, texts } from "./stubs/host.mjs";

const { default: Bots } = await import("../../../defaults/mods/bots/main.js");
const { botsSection } = await import("../../../defaults/frame/settings/bots.js");

const CLAUDE = { name: "Claude Code", icon: "icons/claude.svg", tint: false, agent: true };
const term = (address, extra = {}) => ({ address, name: "", state: "live", status: "idle", program: CLAUDE, labels: {}, ...extra });
const TERMINALS = [term("t1", { name: "cto", status: "working" }), term("t2", { name: "qa", status: "blocked" }), term("t3"), term("t4", { parent: "t1", status: "working" })];
const AGENTS = [{ address: "t1", pane: "p1", focused: false, status: "working", space_name: "quoterm" }, { address: "t3", pane: "p3", status: "idle", space_name: "web" }];
const MAIL = { threads: [{ id: "th1", peer: "t1", unread: 2, at: 5, title: "Items: which first?", labels: {} }, { id: "th2", peer: "t2", unread: 0, at: 4, title: "Review", labels: {} }] };
const LAYOUT = (o = {}) => ({
  id: "root",
  children: [
    { id: "sidebar", size: { px: o.sidebar ?? 268 }, children: [{ id: "sidebar-lists", children: [{ id: "bots", hidden: o.leftHidden ?? false }, { id: "spaces" }] }] },
    { id: "work", children: [{ id: "panel", hidden: o.panelHidden ?? true, children: [{ id: "panel-body", active: o.active ?? "files", children: [{ id: "files" }, { id: "changes" }, { id: "bots-panel", hidden: o.rightHidden ?? true }] }] }] },
  ],
});

beforeEach(() => {
  resetHost();
  Object.assign(host, { terminals: TERMINALS, agents: AGENTS, layout: LAYOUT(), shared: { "quoterm.mail.peers": MAIL } });
});

function copy(place = "left") {
  host.props = { place };
  const view = new Bots();
  const cx = fakeCx();
  view.init(host.props, cx);
  return { view, cx, tree: () => nodeOf(draw(view, cx)) };
}
const click = (node, cx = fakeCx()) => node.handlers.on_click({}, cx);

test("by default (a clean config) the left copy lists the bots, with status, space and unread mail", () => {
  const { tree } = copy("left");
  const t = tree();
  const words = texts(t);
  assert.ok(words.includes("Bots"), words.join("|"));
  for (const id of ["bot-cto", "bot-qa", "bot-unread-cto", "bot-thread-th1", "bot-thread-th2", "bot-kid-t4"]) assert.ok(byId(t, id), id);
  assert.equal(byId(t, "bot-t3"), null, "an unnamed agent isn't a bot");
  assert.ok(words.includes("cto") && words.includes("· quoterm") && words.includes("Items: which first?") && words.includes("Needs you"), words.join("|"));
  assert.ok(texts(byId(t, "bot-unread-cto")).includes("2"));
  assert.deepEqual(host.runs, [], "nothing to move in a clean layout");
});

test("a click opens the bot's terminal: its pane, else a peek; a conversation opens in Mail", () => {
  const { tree } = copy("left");
  click(byId(tree(), "bot-cto"));
  click(byId(tree(), "bot-qa"));
  click(byId(tree(), "bot-kid-t4"));
  click(byId(tree(), "bot-thread-th2"));
  const cx = fakeCx();
  click(byId(tree(), "bot-unread-cto"), cx);
  assert.equal(cx.stopped, 1, "the count doesn't also open the terminal");
  assert.deepEqual(host.runs, [
    ["pane.focus", { pane: "p1" }],
    ["terminal.peek", { terminal: "t2" }],
    ["terminal.peek", { terminal: "t4" }],
    ["mail.open-th2", undefined],
    ["mail.open-th1", undefined],
  ]);
});

test("folding a bot hides its conversations and helpers, and is kept", () => {
  const { view, tree } = copy("left");
  const cx = fakeCx();
  byId(tree(), "bot-fold-cto").handlers.on_click({}, cx);
  assert.equal(cx.stopped, 1);
  const t = tree();
  assert.equal(byId(t, "bot-thread-th1"), null);
  assert.equal(byId(t, "bot-kid-t4"), null);
  assert.deepEqual(JSON.parse(host.storage.folded), ["cto"]);
  assert.ok(view.folded.has("cto"));
  assert.ok(byId(copy("left").tree(), "bot-cto") && byId(copy("left").tree(), "bot-thread-th1") === null, "a new copy keeps it folded");
});

test("no bots: a short line and New bot, no Import from Orca and no CLI commands anywhere", async () => {
  host.terminals = [term("t3")];
  const t = copy("left").tree();
  const words = texts(t).join(" ");
  assert.match(words, /No bots yet/);
  assert.doesNotMatch(words, /\bhc\b|\bqc\b|--name|templates/, words);
  assert.doesNotMatch(words, /Orca|Import/, words);
  assert.equal(byId(t, "bots-empty-import"), null);
  assert.ok(byId(t, "bots-empty-new"));
  const settings = texts(section()).join(" ");
  assert.doesNotMatch(settings, /\bhc\b|\bqc\b|--name|templates/, settings);
});

test("the panel's header has New bot and Settings, not Import from Orca", () => {
  const t = copy("left").tree();
  assert.ok(byId(t, "bots-new") && byId(t, "bots-settings"));
  assert.equal(byId(t, "bots-import"), null);
  assert.doesNotMatch(JSON.stringify(t), /Orca|import\.svg/);
});

test("the narrow sidebar shows an icon and status per bot", () => {
  host.layout = LAYOUT({ sidebar: 76 });
  const t = copy("left").tree();
  assert.ok(byId(t, "bot-cto") && byId(t, "bot-qa"));
  assert.equal(byId(t, "bot-thread-th1"), null);
  assert.ok(!texts(t).includes("Bots"));
});

test("off: the left copy hides its block once, and says why for the moment it shows", () => {
  host.shared["quoterm.bots"] = { enabled: false, place: "left" };
  const { tree } = copy("left");
  const t = tree();
  tree();
  assert.deepEqual(host.runs, [["layout.hide", { id: "bots" }]], "once per change, not per frame");
  assert.equal(byId(t, "bot-cto"), null);
  assert.match(texts(t).join(" "), /The bots are off/);
});

test("right: the left copy hides itself; the right copy lists the bots", () => {
  host.shared["quoterm.bots"] = { enabled: true, place: "right" };
  const left = copy("left");
  assert.equal(byId(left.tree(), "bot-cto"), null);
  assert.deepEqual(host.runs, [["layout.hide", { id: "bots" }], ["layout.show", { id: "bots-panel" }]]);
  host.runs = [];
  host.layout = LAYOUT({ leftHidden: true, panelHidden: false, active: "bots-panel", rightHidden: false });
  const right = copy("right");
  assert.ok(byId(right.tree(), "bot-cto"));
  assert.deepEqual(host.runs, []);
});

test("a change of the choice moves the panel without a restart", () => {
  const left = copy("left");
  left.tree();
  assert.deepEqual(host.runs, []);
  host.shared["quoterm.bots"] = { enabled: true, place: "right" };
  left.tree();
  assert.deepEqual(host.runs, [["layout.hide", { id: "bots" }], ["layout.show", { id: "bots-panel" }]]);
  host.layout = LAYOUT({ leftHidden: true, rightHidden: false });
  host.shared["quoterm.bots"] = { enabled: true, place: "left" };
  left.tree();
  assert.deepEqual(host.runs.slice(2), [["layout.show", { id: "bots" }], ["layout.hide", { id: "bots-panel" }]]);
});

// ---- Settings → Bots

// The Settings window's pieces, recorded: botsSection draws with them.
const VIEW = {
  heading: (_t, text) => ({ kind: "heading", args: [text], calls: [] }),
  row: (_t, title, about, control) => ({ kind: "row", args: [title, about], calls: [["child", [nodeOf(control) ?? control]]] }),
  button: (_t, id, label, onClick) => ({ kind: "div", id, args: [], calls: [["child", [label]]], handlers: { on_click: onClick } }),
  toggle: (_t, id, on, onClick) => ({ kind: "toggle", id, on, args: [], calls: [], handlers: { on_click: onClick } }),
};
const section = () => nodeOf(botsSection(VIEW, {}, fakeCx()));
const toggle = (tree) => tree.calls.flatMap(([, a]) => a).find((n) => n?.kind === "row" && n.args[0] === "Show bots").calls[0][1][0];

test("Settings → Bots: on, on the left, by default", () => {
  const t = section();
  assert.equal(toggle(t).on, true);
  assert.ok(byId(t, "st-bots-left") && byId(t, "st-bots-right"));
  assert.equal(byId(t, "st-bots-missing"), null);
  assert.ok(nodeOf(draw({ render: () => botsSection(VIEW, {}, fakeCx()) }, fakeCx())));
});

test("Settings → Bots: off saves the choice and takes the panel away now", () => {
  click(toggle(section()));
  assert.deepEqual(host.shared["quoterm.bots"], { enabled: false, place: "left" });
  assert.deepEqual(host.runs, [["layout.hide", { id: "bots" }]]);
  assert.equal(toggle(section()).on, false, "it reads back what it saved");
});

test("Settings → Bots: the top right tab moves them and shows them there; left brings them back", () => {
  click(byId(section(), "st-bots-right"));
  assert.deepEqual(host.shared["quoterm.bots"], { enabled: true, place: "right" });
  assert.deepEqual(host.runs, [
    ["layout.hide", { id: "bots" }],
    ["layout.show", { id: "bots-panel" }],
    ["layout.select", { stack: "panel-body", child: "bots-panel" }],
    ["layout.show", { id: "panel" }],
  ]);
  host.runs = [];
  host.layout = LAYOUT({ leftHidden: true, panelHidden: false, active: "bots-panel", rightHidden: false });
  click(byId(section(), "st-bots-left"));
  assert.deepEqual(host.shared["quoterm.bots"], { enabled: true, place: "left" });
  assert.deepEqual(host.runs, [["layout.show", { id: "bots" }], ["layout.hide", { id: "panel" }], ["layout.hide", { id: "bots-panel" }]]);
});

test("Settings → Bots: a layout without the place says how to add it", () => {
  host.layout = { id: "root", children: [] };
  assert.ok(byId(section(), "st-bots-missing"));
  host.shared["quoterm.bots"] = { enabled: false };
  assert.equal(byId(section(), "st-bots-missing"), null, "off needs no place");
});

test("Settings → Bots: importing from Orca lives here, and opens the import window", () => {
  const t = section();
  const go = byId(t, "st-bots-import");
  assert.ok(go, "a row to bring bots over from Orca");
  assert.match(texts(t).join(" "), /from Orca/);
  click(go);
  assert.deepEqual(host.runs, [["bots.import", undefined]]);
});
