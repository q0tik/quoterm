// The bot card's Tasks tab (defaults/mods/bots/tasks/tab.js) against the small
// items core: the bot's items, New task (`hc item add --bot`, quoterm-core
// docs/plans/agent-items.md §11.2) and its lost-answer rule (§11.4).
import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { byId, fakeCx, hc, host, nodeOf, resetHost, run, settle, texts, theme } from "./stubs/host.mjs";
import { itemsCore } from "./stubs/core.mjs";

const { default: tab, addArgs, LOOK_TICKS } = await import("../../../defaults/mods/bots/tasks/tab.js");
const BOT = { id: "cto", fields: { name: "[CTO] Колямба" }, dir: "/tmp/bots/cto" };

/** The tab as the card drives it: init once, a tick a second, render each frame. */
async function open(core) {
  resetHost();
  host.hc = core.hc;
  const notes = [];
  const ctx = { t: theme(), state: {}, hc, run, shared: () => null, setShared: () => null, setNote: (text, level) => notes.push([text, level ?? "info"]), open: () => {}, close: () => {}, reload: () => {} };
  const cx = fakeCx();
  tab.init(BOT, ctx);
  const s = {
    ctx, cx, notes,
    tick: async () => { tab.tick(BOT, ctx, cx); await settle(cx); },
    draw: () => { host.rendering = true; try { return nodeOf(tab.render(BOT, ctx)); } finally { host.rendering = false; } },
    click: async (id) => { const el = byId(s.draw(), id); assert.ok(el?.handlers.on_click, `${id} can be clicked`); el.handlers.on_click(null, cx); await settle(cx); },
  };
  await s.tick();
  return s;
}

test("the tab lists the bot's items from all its conversations, Needs you first, and opens one in the Items window", async () => {
  const core = itemsCore();
  const cto = (th) => ({ address: `bot:cto#${th}`, name: "[CTO] Колямба", live: true, bot: "cto" });
  core.add({ title: "Audit the deps", agent: cto("th13"), status: "in-progress" });
  core.add({ title: "Pick a name", agent: cto("th14"), status: "in-progress" });
  core.agentAsk("i2", [{ prompt: "A or B?", options: ["A", "B"] }]);
  core.add({ title: "Someone else's", status: "in-progress" });
  const s = await open(core);
  assert.deepEqual(host.hcs[0], ["item", "ls", "--agent", "bot:cto", "--json"]);
  const shown = texts(s.draw());
  assert.ok(shown.includes("1 needs you · 2 open"));
  assert.ok(shown.indexOf("Pick a name") < shown.indexOf("Audit the deps"), "needs you first");
  assert.ok(!shown.includes("Someone else's"));
  await s.click("bot-tasks-row-i2");
  assert.deepEqual(host.runs, [["items.open-i2", undefined]]);
  for (let i = 0; i < LOOK_TICKS * 2; i += 1) await s.tick();
  assert.equal(host.hcs.filter((a) => a[1] === "ls").length, 3, `a look every ${LOOK_TICKS} ticks`);
});

test("New task: Start now adds an in-progress item for the bot and says where it started; Plan adds a planned one", async () => {
  const core = itemsCore();
  const s = await open(core);
  assert.ok(texts(s.draw()).includes("No tasks yet. New task gives the bot one, in a conversation of its own."));
  await s.click("bot-tasks-new");
  assert.equal(byId(s.draw(), "bot-tasks-start").handlers.on_click, undefined, "no title: nothing to add");
  s.ctx.state.title.set_value("Audit the deps");
  s.ctx.state.description.set_value("-all of them, and say which are stale");
  await s.click("bot-tasks-start");
  assert.deepEqual(host.hcs.find((a) => a[1] === "add"),
    ["item", "add", "--bot", "cto", "--title", "Audit the deps", "--description=-all of them, and say which are stale", "--status", "in-progress", "--json"]);
  assert.deepEqual(s.notes, [["i1 started in its own conversation (t22).", "info"]]);
  assert.equal(s.ctx.state.form, false, "the form closes");
  assert.ok(texts(s.draw()).includes("Audit the deps"));
  await s.click("bot-tasks-new");
  s.ctx.state.title.set_value("Later: tidy the README");
  await s.click("bot-tasks-plan");
  assert.deepEqual(host.hcs.filter((a) => a[1] === "add").at(-1), ["item", "add", "--bot", "cto", "--title", "Later: tidy the README", "--status", "planned", "--json"]);
  assert.match(s.notes.at(-1)[0], /^i2 is planned/);
  assert.equal(core.items.get("i2").agent.address, "bot:cto#th102", "a task conversation of its own");
});

test("New task whose answer was lost isn't added twice: the item with that title is looked up first", async () => {
  const core = itemsCore();
  const s = await open(core);
  let lost = true;
  host.hc = async (args) => {
    const r = await core.hc(args);
    if (lost && args[1] === "add") { lost = false; return { code: 5, stdout: "", stderr: '{"error":{"kind":"unavailable","message":"the core is restarting"}}' }; }
    return r;
  };
  await s.click("bot-tasks-new");
  s.ctx.state.title.set_value("Audit the deps");
  await s.click("bot-tasks-start");
  assert.match(s.ctx.state.error, /restarting/);
  assert.equal(s.ctx.state.title.value(), "Audit the deps", "the title stays");
  await s.click("bot-tasks-start");
  assert.equal(core.items.size, 1, "one item");
  assert.equal(host.hcs.filter((a) => a[1] === "add").length, 1, "not sent again");
  assert.deepEqual(s.notes, [["i1 was added already.", "info"]]);
});

test("a refusal is shown as the core says it; a core without items says tasks need a newer one", async () => {
  const core = itemsCore();
  const s = await open(core);
  await s.click("bot-tasks-new");
  s.ctx.state.title.set_value("x");
  const other = { ...BOT, id: "ghost" };
  // The bot was deleted while the card was open.
  const el = byId(nodeOf(tab.render(other, s.ctx)), "bot-tasks-start");
  el.handlers.on_click(null, s.cx);
  await settle(s.cx);
  assert.equal(s.ctx.state.error, "no bot ghost (hc bots)");
  core.unsupported = true;
  const t = await open(core);
  assert.ok(texts(t.draw()).includes("This herdr-core has no items: tasks come with a newer core."));
  assert.equal(byId(t.draw(), "bot-tasks-new"), null);
  assert.deepEqual(addArgs("cto", "T", "", "planned"), ["add", "--bot", "cto", "--title", "T", "--status", "planned"]);
});

test("the tab is one of the card's tabs: id, title, order and render(bot, ctx)", () => {
  assert.deepEqual([tab.id, tab.title, tab.order, typeof tab.render, typeof tab.tick, typeof tab.init], ["tasks", "Tasks", 25, "function", "function", "function"]);
  assert.match(tab.id, /^[a-z0-9-]+$/);
});
