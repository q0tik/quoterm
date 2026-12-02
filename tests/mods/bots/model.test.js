// Who the bots are, what each row says, and where the panel goes: pure functions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { botOf, firstUnread, listBots, statusOf, urgent } from "../../../defaults/mods/bots/lib/model.js";
import { LEFT, PREF, RIGHT, placeCommands, places, pref } from "../../../defaults/mods/bots/lib/place.js";

const CLAUDE = { name: "Claude Code", icon: "icons/claude.svg", tint: false, agent: true };
const SHELL = { name: "zsh", icon: null, tint: true };
const term = (address, extra = {}) => ({ address, name: "", state: "live", status: "idle", program: CLAUDE, labels: {}, ...extra });

// The core's terminals: two named agents (one in a space, one `hc run --bg`),
// an unnamed agent, a named shell, a finished named agent, another machine's,
// a template's, and helpers.
const TERMINALS = [
  term("t1", { name: "cto", status: "working" }),
  term("t2", { name: "qa", status: "done" }),
  term("t3"),
  term("t4", { name: "notes", status: null, program: SHELL }),
  term("t5", { name: "old", state: "finished" }),
  term("vps/t1", { name: "far" }),
  term("t6", { template: "reviewer", status: "error" }),
  term("t7", { parent: "t1", status: "blocked" }),
  term("t8", { parent: "t7", name: "fixer", status: "working" }),
  term("t9", { parent: "t3", name: "helper" }),
];
const AGENTS = [
  { address: "t1", pane: "p1", focused: true, status: "working", space_name: "quoterm" },
  { address: "t3", pane: "p3", focused: false, status: "idle", space_name: "web" },
];
const MAIL = {
  threads: [
    { id: "th1", peer: "t1", unread: 0, at: 100, title: "Plan for items", labels: {} },
    { id: "th2", peer: "t1", unread: 2, at: 50, title: "Needs a decision", labels: {} },
    { id: "th3", peer: "t2", unread: 1, at: 70, title: "Review done", labels: {} },
    { id: "th4", peer: "t3", unread: 1, at: 80, title: "Not a bot's", labels: {} },
    { id: "th5", peer: "t99", unread: 0, at: 90, title: "Labelled for the cto", labels: { bot: "cto" } },
    { id: "th6", peer: "t8", unread: 0, at: 10, title: "From a helper", labels: {} },
  ],
};

test("a bot is a live agent on this computer with a name, or a template's", () => {
  assert.deepEqual(botOf(TERMINALS[0]), { id: "cto", name: "cto" });
  assert.equal(botOf(TERMINALS[2]), null, "an unnamed agent stays in the Agents list");
  assert.equal(botOf(TERMINALS[3]), null, "a named shell isn't an agent");
  assert.equal(botOf(TERMINALS[4]), null, "a finished one is gone");
  assert.equal(botOf(TERMINALS[5]), null, "another machine's: mail and bots stay on this computer");
  assert.deepEqual(botOf(TERMINALS[6]), { id: "reviewer@t6", name: "reviewer" });
  assert.deepEqual(botOf(term("t20", { labels: { bot: "cto" }, status: null, program: SHELL })), { id: "cto", name: null }, "the core's bot label, whatever runs");
});

test("listBots: by name; each with its status, pane, space, unread mail, conversations and helpers", () => {
  const bots = listBots(TERMINALS, AGENTS, MAIL);
  assert.deepEqual(bots.map((b) => b.name), ["cto", "qa", "reviewer"], "named helpers (fixer, helper) aren't bots of their own");
  const [cto, qa, reviewer] = bots;
  assert.deepEqual(
    { address: cto.address, status: cto.status, pane: cto.pane, focused: cto.focused, space: cto.space, unread: cto.unread },
    { address: "t1", status: "working", pane: "p1", focused: true, space: "quoterm", unread: 2 },
  );
  assert.deepEqual(cto.threads.map((th) => th.id), ["th2", "th1", "th5", "th6"], "unread first, then the latest; by peer, label, or a helper's");
  assert.deepEqual(cto.kids.map((k) => [k.address, k.name, k.status, k.depth]), [["t7", "Claude Code", "blocked", 1], ["t8", "fixer", "working", 2]]);
  assert.deepEqual({ pane: qa.pane, status: qa.status, unread: qa.unread }, { pane: null, status: "idle", unread: 1 }, "an hc run --bg bot: no pane, its done is idle");
  assert.equal(reviewer.status, "blocked", "an error needs the person");
  assert.deepEqual(listBots([], [], null), []);
  assert.deepEqual(listBots(TERMINALS, AGENTS, null)[0].threads, [], "no mail summary: no conversations");
});

test("listBots: terminals labelled bot=<id> are one bot; the first started is its own", () => {
  const bots = listBots([
    term("t12", { labels: { bot: "cto", conv: "th9" }, status: "working", parent: "t11" }),
    term("t11", { labels: { bot: "cto", conv: "th1" }, name: "cto-home" }),
    term("t13", { labels: { bot: "cto", conv: "th8" }, status: "blocked" }),
  ], [], { threads: [{ id: "th9", peer: "t40", unread: 1, at: 1, labels: { bot: "cto" } }] });
  assert.equal(bots.length, 1);
  assert.deepEqual({ id: bots[0].id, name: bots[0].name, address: bots[0].address, unread: bots[0].unread }, { id: "cto", name: "cto-home", address: "t11", unread: 1 });
  assert.deepEqual(bots[0].kids.map((k) => [k.address, k.depth]), [["t12", 1], ["t13", 1]]);
  assert.equal(urgent(bots[0]), "blocked", "folded, the row shows its most urgent helper");
});

test("statusOf keeps the window's word for agents it lists", () => {
  const listed = new Map([["t1", { status: "done" }]]);
  assert.equal(statusOf(term("t1", { status: "idle" }), listed), "done");
  assert.equal(statusOf(term("t2", { status: { state: "working" } }), listed), "working");
  assert.equal(statusOf(term("t2", { status: "error" }), listed), "blocked");
});

test("firstUnread: the conversation the unread count opens", () => {
  const [cto, qa, reviewer] = listBots(TERMINALS, AGENTS, MAIL);
  assert.equal(firstUnread(cto), "th2");
  assert.equal(firstUnread(qa), "th3");
  assert.equal(firstUnread(reviewer), null);
});

// ---- where the panel goes

const LAYOUT = (o = {}) => ({
  id: "root",
  children: [
    { id: "sidebar", children: [{ id: "sidebar-lists", children: [{ id: LEFT, hidden: o.leftHidden ?? false }, { id: "spaces" }] }] },
    { id: "work", children: [{ id: "panel", hidden: o.panelHidden ?? true, children: [{ id: "panel-body", active: o.active ?? "files", children: [{ id: "files" }, { id: "changes" }, { id: RIGHT, hidden: o.rightHidden ?? true }] }] }] },
  ],
});

test("the choice: on and on the left unless set otherwise", () => {
  assert.equal(PREF, "quoterm.bots");
  for (const v of [null, undefined, {}, [], "right", 3]) assert.deepEqual(pref(v), { enabled: true, place: "left" });
  assert.deepEqual(pref({ enabled: false }), { enabled: false, place: "left" });
  assert.deepEqual(pref({ place: "right" }), { enabled: true, place: "right" });
  assert.deepEqual(pref({ place: "top" }), { enabled: true, place: "left" });
});

test("default: a fresh layout already shows the bots on the left; nothing to do", () => {
  assert.deepEqual(placeCommands(LAYOUT(), null), []);
  assert.deepEqual(placeCommands(LAYOUT(), null, true), []);
});

test("off: the left block hides, and the right panel closes if it shows the bots", () => {
  assert.deepEqual(placeCommands(LAYOUT(), { enabled: false }), [["layout.hide", { id: "bots" }]]);
  assert.deepEqual(placeCommands(LAYOUT({ leftHidden: true, panelHidden: false, active: RIGHT, rightHidden: false }), { enabled: false, place: "right" }), [["layout.hide", { id: "panel" }], ["layout.hide", { id: RIGHT }]]);
  assert.deepEqual(placeCommands(LAYOUT({ panelHidden: false, active: "files" }), { enabled: false }), [["layout.hide", { id: "bots" }]], "Files stays open");
});

test("right: the left block hides; chosen just now, the panel opens on the bots", () => {
  assert.deepEqual(placeCommands(LAYOUT(), { place: "right" }), [["layout.hide", { id: "bots" }], ["layout.show", { id: RIGHT }]]);
  assert.deepEqual(placeCommands(LAYOUT(), { place: "right" }, true), [
    ["layout.hide", { id: "bots" }],
    ["layout.show", { id: RIGHT }],
    ["layout.select", { stack: "panel-body", child: RIGHT }],
    ["layout.show", { id: "panel" }],
  ]);
  assert.deepEqual(placeCommands(LAYOUT({ leftHidden: true, panelHidden: false, active: RIGHT, rightHidden: false }), { place: "right" }, true), [], "already there");
});

test("back to the left: the block shows again and the right panel closes", () => {
  assert.deepEqual(placeCommands(LAYOUT({ leftHidden: true, panelHidden: false, active: RIGHT, rightHidden: false }), { place: "left" }), [
    ["layout.show", { id: "bots" }],
    ["layout.hide", { id: "panel" }],
    ["layout.hide", { id: RIGHT }],
  ]);
});

// The tab bar draws a button per child of the right panel the layout shows (it
// knows no mod): the bots' child shows only while they belong there.
test("the bots' child of the right panel hides while they are elsewhere or off, and shows while on the right", () => {
  // A layout from before (the person's own clone): the child was always shown.
  assert.deepEqual(placeCommands(LAYOUT({ rightHidden: false }), null), [["layout.hide", { id: RIGHT }]]);
  assert.deepEqual(placeCommands(LAYOUT({ rightHidden: false }), { enabled: false }), [["layout.hide", { id: "bots" }], ["layout.hide", { id: RIGHT }]]);
  assert.deepEqual(placeCommands(LAYOUT({ leftHidden: true }), { place: "right" }), [["layout.show", { id: RIGHT }]]);
  assert.deepEqual(placeCommands(LAYOUT({ leftHidden: true, rightHidden: false }), { place: "right" }), []);
});

test("a layout without the bots' blocks (the person's own, Terminals) gets no commands", () => {
  const bare = { id: "root", children: [{ id: "panel", hidden: false, children: [{ id: "panel-body", active: "files" }] }] };
  for (const v of [null, { enabled: false }, { place: "right" }]) assert.deepEqual(placeCommands(bare, v, true), []);
  assert.deepEqual(places(bare), { left: false, right: false });
  assert.deepEqual(places(LAYOUT()), { left: true, right: true });
  assert.deepEqual(placeCommands(null, null), []);
});

test("Settings → Bots carries an exact copy of place.js", () => {
  const mod = readFileSync(new URL("../../../defaults/mods/bots/lib/place.js", import.meta.url));
  const copy = readFileSync(new URL("../../../defaults/frame/settings/bots/place.js", import.meta.url));
  assert.ok(mod.equals(copy), "defaults/frame/settings/bots/place.js differs from defaults/mods/bots/lib/place.js: copy it again");
});

test("the shipped main layout has both places, the left one above the projects", () => {
  const main = JSON.parse(readFileSync(new URL("../../../defaults/layouts/main.json", import.meta.url), "utf8"));
  const find = (n, id) => (n?.id === id ? n : (n?.children ?? []).map((c) => find(c, id)).find(Boolean) ?? null);
  const lists = find(main, "sidebar-lists");
  assert.deepEqual(lists.children.map((c) => c.id), ["bots", "spaces", "agents"]);
  assert.deepEqual(find(main, "bots").content, { mod: "bots", props: { place: "left" } });
  assert.ok(!find(main, "bots").hidden, "shown by default");
  assert.deepEqual(find(main, "panel-body").children.map((c) => c.id), ["files", "changes", "bots-panel", "office-panel"]);
  assert.deepEqual(find(main, "bots-panel").content, { mod: "bots", props: { place: "right" } });
  assert.deepEqual(placeCommands(main, null), [], "a clean config needs no command to show the bots on the left");
});

test("listBots: a bot with several terminals is headed by its direct conversation (kind=direct), else the oldest root", () => {
  const T = [
    term("t11", { labels: { bot: "cto", conv: "th1", kind: "task" }, status: "working" }),
    term("t12", { labels: { bot: "cto", conv: "th2", kind: "direct" }, status: "blocked", parent: "t11", name: "cto" }),
    term("t13", { labels: { bot: "cto", conv: "th3", kind: "routine" }, status: "idle" }),
    term("t14", { parent: "t12", status: "working" }),
    term("t15", { parent: "t13", status: "working" }),
  ];
  const agentsIn = [{ address: "t12", pane: "p12", focused: true, status: "blocked", space_name: "hq" }];
  const [cto] = listBots(T, agentsIn, null);
  assert.deepEqual(
    { address: cto.address, status: cto.status, pane: cto.pane, focused: cto.focused, space: cto.space },
    { address: "t12", status: "blocked", pane: "p12", focused: true, space: "hq" },
    "the direct conversation's terminal, though another started it",
  );
  assert.deepEqual(cto.kids.map((k) => [k.address, k.depth]), [["t14", 1], ["t11", 1], ["t13", 1], ["t15", 2]], "every other terminal once, the head never among them");
  // No kind=direct: the oldest root, as before.
  const [plain] = listBots(T.map((t) => (t.labels?.kind === "direct" ? { ...t, labels: { bot: "cto", conv: "th2" } } : t)), agentsIn, null);
  assert.equal(plain.address, "t11");
  assert.deepEqual(plain.kids.map((k) => k.address).sort(), ["t12", "t13", "t14", "t15"]);
});

test("listBots from the core's list (hc bots --json, §11.3): those bots, headed by kind=direct; named agents stay agents", () => {
  const core = [
    { id: "cto", name: "[CTO] Колямба", description: "Технический директор", avatar: "/c/cto/avatar.png", paused: false, error: null,
      conversations: [{ thread: "th7", kind: "direct", terminal: "t32" }] },
    { id: "qa", name: "[QA] Август", description: "", avatar: null, paused: true, error: "bot.md has no command", conversations: [] },
  ];
  const T = [
    term("t31", { labels: { bot: "cto", kind: "task" }, status: "working" }),
    term("t32", { labels: { bot: "cto", kind: "direct" }, status: "idle", parent: "t31" }),
    term("t33", { parent: "t32", name: "fixer", status: "working" }),
    term("t40", { name: "named", status: "idle" }),
    term("t41", { labels: { bot: "gone", kind: "direct" } }),
  ];
  const folders = [{ id: "cto", name: "cto from bot.md", description: "old", avatar: { path: "/c/cto/avatar.png", stamp: "1-2" }, error: null }];
  const bots = listBots(T, [], null, folders, core);
  assert.deepEqual(bots.map((b) => [b.id, b.name, b.address, b.folder]), [
    ["cto", "[CTO] Колямба", "t32", true],
    ["qa", "[QA] Август", null, true],
  ], "only the core's bots: not the named agent, not a terminal of a bot it doesn't know");
  const [cto, qa] = bots;
  assert.equal(cto.description, "Технический директор");
  assert.deepEqual(cto.avatar, { path: "/c/cto/avatar.png", stamp: "1-2" }, "the folder's avatar, with its stamp");
  assert.deepEqual(cto.kids.map((k) => k.address).sort(), ["t31", "t33"]);
  assert.deepEqual([qa.paused, qa.error, qa.avatar], [true, "bot.md has no command", null]);
  // The same terminals without the core's list: the named agent is a bot again (the old way).
  const old = listBots(T, [], null, folders, null);
  assert.deepEqual(old.map((b) => b.id).sort(), ["cto", "gone", "named"]);
  assert.equal(old.find((b) => b.id === "cto").address, "t32", "kind=direct heads it on both paths");
  assert.deepEqual(listBots([], [], null, [], []), [], "an empty list from the core is no bots");
});
