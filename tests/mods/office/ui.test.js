// The office's windows and clicks for work (PR A): the log and the legend,
// the card that opens over someone, pins and swaps, the look picker, and
// workers walking out when they finish.
import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { byId, calls, draw, fakeCx, host, nodeOf, resetHost, settle, texts } from "./stubs/host.mjs";

let clock = Date.UTC(2026, 11, 1, 12, 0, 0);
Date.now = () => clock;
const { default: Office } = await import("../../../defaults/mods/office/main.js");
const { resetFeed } = await import("../../../defaults/mods/office/lib/feed.js");

const T = (address, extra = {}) => ({ address, state: "live", status: "idle", program: { agent: true, name: "Claude Code" }, labels: {}, ...extra });
const A = (address, extra = {}) => ({ address, pane: `p-${address}`, space: "s1", space_name: "demo", tab_name: address, status: "idle", since: null, ...extra });
const LAYOUT = () => ({ id: "root", children: [{ id: "work", children: [
  { id: "panel", hidden: true, children: [{ id: "panel-body", active: "files", children: [{ id: "files" }, { id: "office-panel" }] }] },
  { id: "office", hidden: false, size: { px: 120 } },
] }] });

function world({ extra = [] } = {}) {
  resetHost();
  resetFeed();
  host.layout = LAYOUT();
  host.shared["quoterm.office"] = { place: "bottom", view: "band" };
  host.spaces = [{ id: "s1", name: "demo", active: true }];
  host.terminals = [T("t1", { labels: { bot: "cto", kind: "direct" }, status: "working" }), T("t3", { status: "working" }), T("t5", { parent: "t3", status: "working", name: "fixer" }), ...extra];
  host.agents = [A("t3", { status: "working" }), A("t5", { status: "working" })];
  host.hc = async (args) => {
    if (args[0] === "bots" && args[1] === "show") return { code: 0, stdout: JSON.stringify({ conversations: [{ thread: "th1", kind: "direct", state: "live", at_ms: 2, address: "bot:cto#th1" }] }), stderr: "" };
    if (args[0] === "bots") return { code: 0, stdout: JSON.stringify({ bots: [{ id: "cto", name: "[CTO] Kolyamba" }] }), stderr: "" };
    if (args[0] === "item") return { code: 0, stdout: JSON.stringify({ items: [] }), stderr: "" };
    if (args[0] === "mail") return { code: 0, stdout: JSON.stringify({ messages: [{ id: "m1", from: "bot:cto#th1", text: "All green.", created_ms: 1 }] }), stderr: "" };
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

test("the empty office's words read over the floor: dark on a light card", async () => {
  resetHost();
  resetFeed();
  host.layout = LAYOUT();
  host.shared["quoterm.office"] = { place: "bottom", view: "band" };
  host.spaces = [{ id: "s1", name: "demo", active: true }];
  const s = await start();
  const empty = byId(s.draw(), "office-empty");
  const bg = calls(empty, "bg")[0]?.args[0];
  const ink = calls(empty, "text_color")[0]?.args[0];
  assert.equal(bg, "#f3ead8ee");
  assert.equal(ink, "#3b3226");
});

test("✉ and ? open the letter log and the legend as small windows of the office", async () => {
  world();
  const s = await start();
  const tree = s.draw();
  byId(tree, "office-log").handlers.on_click({}, fakeCx());
  byId(tree, "office-legend").handlers.on_click({}, fakeCx());
  assert.deepEqual(host.overlays.map((o) => [o.mod, o.kind, o.key, o.props.panel]), [["office", "window", "office-log", "log"], ["office", "window", "office-legend", "legend"]]);
});

test("the log window: who to whom and when, never the text; empty, it says what it will show", async () => {
  world();
  const empty = await start({ overlay: "o1", panel: "log" });
  assert.ok(texts(empty.draw()).some((x) => x.startsWith("No letters yet")));
  host.shared["quoterm.mail.letters"] = { letters: [{ id: "m1", from: "owner", to: "bot:cto#th1", at: clock - 60000, text: "the secret plan" }, { id: "m2", from: "t5", to: "owner", at: clock - 1000 }] };
  const s = await start({ overlay: "o1", panel: "log" });
  await s.view.tick?.(s.cx);
  const words = texts(s.draw()).join(" | ");
  assert.match(words, /fixer \(demo\) → You/);
  assert.match(words, /You → /);
  assert.ok(!words.includes("secret"), "never what they say");
  byId(s.draw(), "office-log-window-close").handlers.on_click({}, fakeCx());
  assert.deepEqual(host.closed, ["o1"]);
});

test("the legend window names every picture", async () => {
  world();
  const s = await start({ overlay: "o2", panel: "legend" });
  const words = texts(s.draw()).join(" | ");
  for (const w of ["working", "needs you", "Items", "idle or done", "worker", "trainee", "letter", "zone"]) assert.ok(words.includes(w), w);
});

test("hovering someone opens their card by the pointer; it says the bot's chat and last answer; its buttons act", async () => {
  world();
  const s = await start();
  await settle(s.cx);
  const tree = s.draw();
  const bot = byId(tree, "o-p-bot:cto");
  bot.handlers.on_mouse_move({ position: { x: 300, y: 700 } });
  bot.handlers.on_hover(true, s.cx);
  await settle(s.cx);
  const pop = host.overlays.at(-1);
  assert.deepEqual([pop.mod, pop.kind, pop.props.card, pop.at], ["office", "popup", "bot:cto", { x: 314, y: 714 }]);
  // From the keyboard too: office.about-<key>.
  s.view.command("about-t3", s.cx);
  await settle(s.cx);
  assert.deepEqual(host.overlays.at(-1).props, { card: "t3" });
  const card = await start({ overlay: "o9", card: "bot:cto" });
  await settle(card.cx);
  const words = texts(card.draw()).join(" | ");
  for (const w of ["[CTO] Kolyamba", "working", "Direct with you", "All green."]) assert.ok(words.includes(w), `${w} in ${words}`);
  const agent = await start({ overlay: "o8", card: "t3" });
  const its = texts(agent.draw()).join(" | ");
  assert.match(its, /Workers \| demo \(working\)/, "an agent's card lists its workers by where they work");
  assert.ok(!its.includes("Last answer"), "the core's conversations are bots'");
  byId(card.draw(), "office-card-pin").handlers.on_click({}, fakeCx());
  assert.deepEqual(host.runs.at(-1), ["office.pin-bot:cto", undefined]);
  byId(card.draw(), "office-card-swap").handlers.on_click({}, card.cx);
  byId(card.draw(), "office-card-swap-t3").handlers.on_click({}, fakeCx());
  assert.deepEqual(host.runs.at(-1), ["office.swap-bot:cto,t3", undefined]);
  byId(card.draw(), "office-card-look").handlers.on_click({}, fakeCx());
  assert.deepEqual(host.overlays.at(-1).props, { look: "bot:cto" }, "Look opens the picker for them");
  byId(card.draw(), "office-card-open").handlers.on_click({}, fakeCx());
  assert.deepEqual(host.runs.find((r) => r[0] === "terminal.peek"), ["terminal.peek", { terminal: "t1" }]);
});

test("pins and swaps: the strip keeps them in shared quoterm.office.pins and seats by them; the plate shows 📌", async () => {
  world();
  const s = await start();
  s.draw();
  const before = new Map(s.view.seating.seats);
  s.view.command("swap-bot:cto,t3", s.cx);
  assert.deepEqual(host.shared["quoterm.office.pins"], { "bot:cto": before.get("t3"), t3: before.get("bot:cto") });
  const tree = s.draw();
  assert.equal(s.view.seating.seats.get("bot:cto"), before.get("t3"));
  assert.ok(texts(byId(tree, "o-name-bot:cto")).some((x) => x.startsWith("📌")));
  s.view.command("unpin-bot:cto", s.cx);
  assert.deepEqual(Object.keys(host.shared["quoterm.office.pins"]), ["t3"]);
  s.view.command("pin-t5", s.cx);
  assert.equal(host.shared["quoterm.office.pins"].t5, s.view.seating.seats.get("t5"), "pinned where it sits");
  // A window over a shown strip leaves commands to the strip: one window opens.
  const win = await start({ overlay: "w1" });
  win.view.command("look-cto", win.cx);
  assert.equal(host.overlays.filter((o) => o.key === "office-look").length, 0);
  s.view.command("look-cto", s.cx);
  assert.deepEqual(host.overlays.at(-1).props, { look: "bot:cto" });
});

test("the look picker: a character and its coat, a person's colours, an accessory, kept in quoterm.office.looks; the office draws it", async () => {
  world();
  const picker = await start({ overlay: "o3", look: "bot:cto" });
  byId(picker.draw(), "office-look-char-furries:fox").handlers.on_click({}, fakeCx());
  assert.equal(host.shared["quoterm.office.looks"]["bot:cto"].character, "furries:fox");
  assert.equal(byId(picker.draw(), "office-look-skin-0"), null, "a character has coats, not skin");
  const coat = calls(picker.draw(), "id").map((c) => c.args[0]).filter((id) => String(id).startsWith("office-look-coat-"))[1];
  byId(picker.draw(), coat).handlers.on_click({}, fakeCx());
  assert.equal(`office-look-coat-${host.shared["quoterm.office.looks"]["bot:cto"].coat}`, coat);
  byId(picker.draw(), "office-look-acc-cap").handlers.on_click({}, fakeCx());
  assert.equal(host.shared["quoterm.office.looks"]["bot:cto"].accessory, "cap");
  byId(picker.draw(), "office-look-char-person").handlers.on_click({}, fakeCx());
  byId(picker.draw(), "office-look-skin-2").handlers.on_click({}, fakeCx());
  byId(picker.draw(), "office-look-style-3").handlers.on_click({}, fakeCx());
  const look = host.shared["quoterm.office.looks"]["bot:cto"];
  assert.deepEqual([look.character, look.skin, look.hairStyle, look.accessory], ["", 2, 3, "cap"]);
  // The office draws the chosen look with the art's masks; others keep their picture.
  const s = await start();
  const tree = s.draw();
  const masks = calls(byId(tree, "o-p-bot:cto"), "child").filter((c) => c.args[0]?.kind === "svg" || JSON.stringify(c.args[0] ?? "").includes("mods/office/sprites/a/"));
  assert.ok(masks.length > 0, "the bot is drawn in masks");
  assert.ok(!JSON.stringify(byId(tree, "o-p-t3")).includes("mods/office/sprites/a/"), "the rest keep their pictures");
  // At work, its hands take turns natively: a few glyphs step, nothing loops, no timer.
  const hands = calls(byId(tree, "o-p-bot:cto"), "frames");
  assert.ok(hands.length >= 2, "its hands step with .frames");
  assert.ok(hands.every((h) => h.args[1] === 400));
  byId(picker.draw(), "office-look-reset").handlers.on_click({}, fakeCx());
  assert.deepEqual(host.shared["quoterm.office.looks"], {});
});

test("a worker that finished walks to the door, once, and is gone", async () => {
  world();
  const s = await start();
  const tree = s.draw();
  assert.ok(byId(tree, "o-p-t5"), "the worker at its desk");
  assert.ok(byId(tree, "o-name-t5"), "its plate");
  host.terminals = host.terminals.map((t) => (t.address === "t5" ? { ...t, state: "exited" } : t));
  host.agents = host.agents.filter((a) => a.address !== "t5");
  const out = s.draw();
  assert.equal(byId(out, "o-p-t5"), null);
  const leaving = calls(out, "id").find((c) => String(c.args[0]).startsWith("o-leave-t5-"));
  assert.ok(leaving, "on its way out");
  assert.equal(calls(leaving.node, "transition").length, 3, "a walk and a fade, each once");
  clock += 5000;
  assert.equal(calls(s.draw(), "id").find((c) => String(c.args[0]).startsWith("o-leave-t5-")), undefined, "then gone");
});
