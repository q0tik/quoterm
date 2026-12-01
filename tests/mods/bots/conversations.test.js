// The card's Conversations tab (stream A2, bots.md §3.6, §3.7, §4.1, §11.3):
// the model over the core's JSON, the exact command lines, one shared read of
// `hc bots show` with no faster polling than the mail bar, and the tab as
// drawn with its buttons. The core is the canned one in stubs/core.mjs.
import "./stubs/hooks.mjs";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { byId, draw, fakeCx, finish, host, nodeOf, resetHost, texts } from "./stubs/host.mjs";
import { BOTS, MAIL_TASK, fakeHc } from "./stubs/core.mjs";

const herdr = await import("herdr");
const core = await import("../../../defaults/mods/bots/conversations/core.js");
const model = await import("../../../defaults/mods/bots/conversations/model.js");
const view = await import("../../../defaults/mods/bots/conversations/view.js");
const { default: tab } = await import("../../../defaults/mods/bots/conversations/tab.js");
const { tabById } = await import("../../../defaults/mods/bots/card/tabs.js");

const CTO = BOTS.bots[0];
const NOW = 1796100700000;
const clone = (x) => JSON.parse(JSON.stringify(x));
const ok = (v) => ({ code: 0, stdout: JSON.stringify(v), stderr: "" });
const refuse = (kind, message = kind) => ({ code: 1, stdout: "", stderr: JSON.stringify({ error: { kind, message } }) });
const DIRECT_MAIL = {
  messages: [
    { id: "m1", thread: "th7", from: "owner", to: "bot:cto#th7", text: "Как дела с релизом?", state: "answered", created_ms: 1796099000000 },
    { id: "m2", thread: "th7", from: "bot:cto#th7", to: "owner", text: "Релиз готов, жду CI.", state: "read", created_ms: 1796099100000 },
    { id: "m3", thread: "th7", from: "owner", to: "bot:cto#th7", text: "Отлично", state: "delivered", created_ms: 1796099200000 },
  ],
  threads: [],
};

/** The core as the tab sees it: the canned answers, `over` first. */
function coreWith(over = {}) {
  host.hc = async (args) => {
    const a = args.join(" ");
    for (const [prefix, answer] of Object.entries(over)) if (a.startsWith(prefix)) return typeof answer === "function" ? answer(args) : answer;
    return fakeHc(args);
  };
}

let ctx;
beforeEach(() => {
  resetHost();
  fakeHc.calls = [];
  core.forget();
  coreWith();
  ctx = { t: herdr.theme(), state: {}, qc: herdr.qc, run: herdr.run, shared: herdr.shared, setShared: herdr.setShared, setNote() {}, reload() {}, open() {}, close() {} };
  view.init({ id: "cto" }, ctx);
});

const bot = { id: "cto", dir: "/nonexistent/cto", fields: { name: "[CTO] Колямба" } };
const calls = () => host.hcs.map((a) => a.join(" "));
async function tick(now = NOW) {
  const cx = fakeCx();
  view.tick(bot, ctx, cx, now);
  await finish(cx);
  return cx;
}
const tree = () => nodeOf(view.render(bot, ctx, NOW));
const click = async (id) => {
  const node = byId(tree(), id);
  assert.ok(node, `${id} is drawn`);
  const cx = fakeCx();
  node.handlers.on_click({}, cx);
  await finish(cx);
  return cx;
};

// ---------------------------------------------------------------- the model

test("sections: direct, tasks, routines and asks of the §11.3 bot, owed first", () => {
  const s = model.sections(CTO);
  assert.deepEqual(Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.map((c) => c.thread)])), { direct: ["th7"], task: ["th13"], routine: ["th20"], ask: ["th30"], other: [] });
  const many = { conversations: [
    { thread: "th1", kind: "task", at_ms: 3, owed: 0, unread: 0 },
    { thread: "th2", kind: "task", at_ms: 1, owed: 2, unread: 0 },
    { thread: "th3", kind: "task", at_ms: 2, owed: 0, unread: 1 },
  ] };
  assert.deepEqual(model.sections(many).task.map((c) => c.thread), ["th2", "th3", "th1"]);
  assert.equal(model.directOf(CTO).thread, "th7");
  assert.deepEqual(model.KINDS.map((k) => k.kind), ["direct", "task", "routine", "ask"]);
});

test("titles and states in words", () => {
  const [direct, task, routine, ask] = CTO.conversations;
  assert.deepEqual([direct, task, routine, ask].map(model.titleOf), ["Direct with you", "Task i13", "Routine weekly-audit", "Ask from bot:qa#th4"]);
  assert.deepEqual(model.stateOf(direct), { text: "idle", tone: "idle" });
  assert.deepEqual(model.stateOf(task), { text: "asleep", tone: "dim" });
  assert.deepEqual(model.stateOf(ask), { text: "working", tone: "working" });
  assert.equal(model.stateOf({ state: "busy" }).text, "waits for a free place");
  assert.equal(model.stateOf({ state: "live", status: "blocked" }).text, "needs you");
});

test("a conversation's letters follow §2.2: its thread, or to/from its address; items' letters kept", () => {
  const mail = { messages: [
    ...MAIL_TASK.messages,
    { id: "m60", thread: "th30", from: "bot:cto#th13", to: "bot:qa#th4", text: "asked elsewhere", state: "delivered", created_ms: 1796100450000 },
    { id: "m61", thread: "th99", from: "t21", to: "bot:cto#th13", text: "a worker's report", state: "delivered", created_ms: 1796100460000 },
    { id: "m62", thread: "th7", from: "owner", to: "bot:cto#th7", text: "not this one", state: "delivered", created_ms: 1796100470000 },
  ] };
  const list = model.letters(mail, CTO.conversations[1]);
  assert.deepEqual(list.map((l) => l.id), ["m42", "m57", "m60", "m61"]);
  assert.equal(list[1].item, "i13");
  assert.equal(list[0].who, "You");
  assert.equal(list[2].who, "Bot");
  assert.equal(list[3].who, "t21");
});

test("marks: ✓ delivered, ✓✓ read or answered, owed, and no answer that an answer clears (§3.6, §3.7)", () => {
  const m = (o) => model.mark({ id: "m1", state: "delivered", ...o });
  assert.equal(m({}).text, "✓ delivered");
  assert.equal(m({ state: "read" }).text, "✓✓ read");
  assert.equal(m({ state: "answered" }).text, "✓✓ answered");
  assert.equal(m({ owed_ms: 1 }).text, "owed");
  assert.equal(m({ owed_ms: 1, nudged_ms: 2 }).text, "owed · reminded");
  assert.equal(m({ owed_ms: 1, forgotten_ms: 3 }).text, "no answer");
  assert.equal(m({ owed_ms: 1, forgotten_ms: 3, state: "answered" }).text, "✓✓ answered", "the answer clears the mark");
  assert.equal(m({ state: "queued", why: "waking" }).text, "waiting · waking the conversation");
  assert.equal(m({ state: "queued", why: "bot_busy" }).text, "waiting · the bot has 4 conversations running");
  const list = model.letters(MAIL_TASK, CTO.conversations[1]);
  assert.deepEqual(model.unanswered(list).map((l) => [l.id, l.forgotten]), [["m42", true]]);
  assert.deepEqual(model.badges(CTO.conversations[1], list).map((b) => b.text), ["no answer · 1", "1 unread"]);
  assert.deepEqual(model.badges(CTO.conversations[1]).map((b) => b.text), ["owed · 1", "1 unread"], "before the letters load: the count from hc bots");
});

test("the daily summary and the long direct conversation", () => {
  assert.equal(model.waiting({ bots: [] }, "cto"), null);
  assert.equal(model.waiting({ bots: [{ bot: "cto", to_owner_unread: [], forgotten: [], needs_you: [] }] }, "cto"), null);
  assert.equal(model.waiting({ bots: [{ bot: "cto", to_owner_unread: ["m70"], forgotten: ["m42"], needs_you: ["i12"] }] }, "cto").text,
    "Waiting over a day: 1 unread from the bot, 1 without its answer, 1 question on tasks.");
  assert.equal(model.longDirect({ kind: "direct", turns: 59 }), false);
  assert.equal(model.longDirect({ kind: "direct", turns: 60 }), true);
  assert.equal(model.longDirect({ kind: "task", turns: 200 }), false);
});

// ---------------------------------------------------------------- the command lines

test("every command line the tab runs, as §11.3-§11.4 and the coordinator fixed them", async () => {
  await core.botShow("cto");
  await core.wake("cto", "th7");
  await core.restart("cto", "th13");
  await core.conversationMail("bot:cto#th13");
  await core.nudge("m42");
  await core.ackFor("m42", "bot:cto#th13");
  await core.sendDirect("cto", "th7", "-привет");
  await core.sendDirect("cto", null, "hi");
  await core.digest();
  await core.routinesOf("cto");
  await core.runRoutine("cto", "weekly-audit");
  assert.deepEqual(calls(), [
    "bots show cto --json",
    "bots wake cto th7 --json",
    "bots restart cto th13 --json",
    "mail ls --conversation bot:cto#th13 --json",
    "mail nudge m42 --json",
    "mail ack m42 --for bot:cto#th13 --json",
    "mail send --in th7 --json -- bot:cto -привет",
    "mail send --json -- bot:cto hi",
    "mail digest --json",
    "routines --bot cto --json",
    "routines run cto/weekly-audit --json",
  ]);
});

test("answers: JSON, a refusal by kind, a core without the command", () => {
  assert.deepEqual(core.parse(ok({ a: 1 })), { ok: true, json: { a: 1 } });
  assert.equal(core.parse(refuse("no_conversation")).kind, "no_conversation");
  const old = core.parse({ code: 2, stdout: "", stderr: "error: unrecognized subcommand 'bots'\n" });
  assert.equal(old.unsupported, true);
  assert.equal(view.refusal({ kind: "direct_owner_only" }), "Only you and the bot write in the direct conversation.");
});

test("one read of hc bots show for both tabs, no faster than the mail bar (POLL_MS)", async () => {
  assert.ok(core.POLL_MS >= 4000, "the mail bar polls every 4 s");
  await Promise.all([core.readBot("cto", { now: NOW }), core.readBot("cto", { now: NOW })]);
  await core.readBot("cto", { now: NOW + 1000 });
  assert.equal(calls().filter((c) => c.startsWith("bots show")).length, 1, "a read in flight and a fresh one are shared");
  await core.readBot("cto", { now: NOW + core.POLL_MS });
  assert.equal(calls().filter((c) => c.startsWith("bots show")).length, 2);
});

// ---------------------------------------------------------------- the tab

test("the tab registers in the card as conversations, with tick", () => {
  assert.equal(tabById("conversations").render, tab.render);
  assert.equal(tabById("conversations").tick, view.tick);
  assert.equal(tab.order, 20);
  assert.equal(typeof tab.tick, "function");
});

test("drawn: summary, the four kinds, and the owed letter under No answer with the owner's buttons", async () => {
  assert.ok(texts(tree()).includes("Loading conversations…"));
  await tick();
  const t = tree();
  const words = texts(t);
  for (const w of ["2 of 4 conversations running (direct not counted) · 1 owed · 1 without an answer", "Direct · 1", "Tasks · 1", "Routines · 1", "Asks · 1",
    "Direct with you", "Task i13", "Routine weekly-audit", "Ask from bot:qa#th4", "No answer", "Terminal", "Mail", "Wake"]) assert.ok(words.includes(w), `${w}: ${words.join("|")}`);
  // The owing conversation's letters were read without opening it; none other was.
  assert.deepEqual(calls().filter((c) => c.startsWith("mail ls")), ["mail ls --conversation bot:cto#th13 --json"]);
  assert.ok(byId(t, "bot-conversations-owed-m42"));
  for (const id of ["bot-conversations-nudge-m42", "bot-conversations-ack-m42", "bot-conversations-restart-m42"]) assert.ok(byId(t, id), id);
  assert.ok(texts(byId(t, "bot-conversations-row-th13")).includes("no answer · 1"));
  assert.ok(texts(byId(t, "bot-conversations-row-th30")).includes("working · 1 turn"));
});

test("the buttons on a forgotten letter: remind again, no answer needed, restart the conversation", async () => {
  await tick();
  await click("bot-conversations-nudge-m42");
  await click("bot-conversations-ack-m42");
  await click("bot-conversations-restart-m42");
  const acts = calls().filter((c) => /nudge|ack|restart/.test(c));
  assert.deepEqual(acts, ["mail nudge m42 --json", "mail ack m42 --for bot:cto#th13 --json", "bots restart cto th13 --json"]);
  assert.match(ctx.state.note.text, /Restarting its agent/);
});

test("a forgotten letter in direct: Remind again and No answer needed, never a restart (it would archive the letter)", async () => {
  const bot2 = clone(CTO);
  bot2.conversations[0].owed = 1;
  const forgotten = { messages: [{ id: "m5", thread: "th7", from: "owner", to: "bot:cto#th7", text: "Ты забыл", state: "delivered", created_ms: 1796099000000, owed_ms: 1796099100000, forgotten_ms: 1796099700000 }] };
  coreWith({ "bots show": ok(bot2), "mail ls --conversation bot:cto#th7": ok(forgotten), "mail ls --conversation bot:cto#th13": ok({ messages: [] }) });
  await tick();
  const t = tree();
  assert.ok(byId(t, "bot-conversations-owed-m5"), "it shows under No answer");
  assert.ok(byId(t, "bot-conversations-nudge-m5") && byId(t, "bot-conversations-ack-m5"));
  assert.equal(byId(t, "bot-conversations-restart-m5"), null);
  assert.deepEqual(model.forgottenActions({ id: "m5" }, CTO.conversations[0]).map((a) => a.key), ["nudge", "ack"]);
  assert.deepEqual(model.forgottenActions({ id: "m42" }, CTO.conversations[1]).map((a) => a.key), ["nudge", "ack", "restart"]);
  assert.match(model.forgottenActions({ id: "m42" }, CTO.conversations[1])[2].tip, /conversation and its letters stay/);
});

test("owed counts as the core counts it: a letter queued again after the agent slept is still owed", () => {
  const c = CTO.conversations[1];
  const mail = { messages: [
    { id: "m1", thread: "th13", from: "owner", to: c.address, text: "a", state: "queued", created_ms: 1, owed_ms: 2 },
    { id: "m2", thread: "th13", from: "owner", to: c.address, text: "b", state: "delivered", created_ms: 3, owed_ms: 4 },
    { id: "m3", thread: "th13", from: "owner", to: c.address, text: "c", state: "read", created_ms: 5, owed_ms: 6 },
    { id: "m4", thread: "th13", from: "owner", to: c.address, text: "d", state: "bounced", created_ms: 7, owed_ms: 8, forgotten_ms: 9 },
  ] };
  const list = model.letters(mail, c);
  assert.deepEqual(model.unanswered(list).map((l) => l.id), ["m1", "m2"]);
  assert.equal(model.mark(mail.messages[0]).text, "owed · typed again when it wakes");
  assert.equal(model.mark(mail.messages[3]).text, "returned", "a returned letter isn't forgotten");
  assert.deepEqual(model.badges({ ...c, owed: 2 }, list).map((b) => b.text), ["owed · 2", "1 unread"], "the badge and No answer agree");
});

test("Terminal shows the live direct terminal (its pane, else a peek); an asleep conversation wakes", async () => {
  await tick();
  host.agents = [{ address: "t15", pane: "p7" }];
  await click("bot-conversations-terminal-th7");
  host.agents = [];
  await click("bot-conversations-terminal-th7");
  await click("bot-conversations-terminal-th30");
  const cx = await click("bot-conversations-terminal-th13");
  assert.deepEqual(host.runs, [["pane.focus", { pane: "p7" }], ["terminal.peek", { terminal: "t15" }], ["terminal.peek", { terminal: "t22" }]]);
  assert.ok(calls().includes("bots wake cto th13 --json"));
  assert.equal(cx.stopped, 1, "the button doesn't also fold the row");
});

test("Mail opens the direct conversation's letters with marks, and writes into it", async () => {
  coreWith({ "mail ls --conversation bot:cto#th7": ok(DIRECT_MAIL) });
  await tick();
  assert.equal(byId(tree(), "bot-conversations-compose"), null, "closed until Mail");
  await click("bot-conversations-mail-th7");
  await tick(NOW + core.POLL_MS);
  const t = tree();
  const words = texts(t);
  for (const w of ["Как дела с релизом?", "✓✓ answered", "Релиз готов, жду CI.", "[CTO] Колямба", "Отлично", "✓ delivered", "Hide mail"]) assert.ok(words.includes(w), `${w}: ${words.join("|")}`);
  assert.ok(byId(t, "bot-conversations-compose"));
  ctx.state.draft.set_value("Сколько ещё ждать?");
  await click("bot-conversations-send");
  assert.ok(calls().includes("mail send --in th7 --json -- bot:cto Сколько ещё ждать?"), calls().join("\n"));
  assert.equal(ctx.state.draft.value(), "", "sent: the draft empties");
});

test("no direct conversation yet: the first letter goes to bot:<id> and opens it", async () => {
  const fresh = clone(CTO);
  fresh.conversations = fresh.conversations.filter((c) => c.kind !== "direct");
  coreWith({ "bots show": ok(fresh) });
  await tick();
  const t = tree();
  assert.ok(byId(t, "bot-conversations-none-direct"));
  assert.ok(byId(t, "bot-conversations-compose"));
  ctx.state.draft.set_value("Привет");
  await click("bot-conversations-send");
  assert.ok(calls().includes("mail send --json -- bot:cto Привет"), calls().join("\n"));
});

test("a refused letter keeps the draft and says why", async () => {
  coreWith({ "mail send": refuse("direct_owner_only"), "mail ls --conversation bot:cto#th7": ok(DIRECT_MAIL) });
  await tick();
  await click("bot-conversations-mail-th7");
  ctx.state.draft.set_value("text");
  await click("bot-conversations-send");
  assert.equal(ctx.state.draft.value(), "text");
  assert.ok(texts(tree()).includes("Only you and the bot write in the direct conversation."));
});

test("a task's row opens its history: items' letters marked, the older ones a click away", async () => {
  await tick();
  await click("bot-conversations-row-th13");
  const words = texts(tree());
  assert.ok(words.includes("item i13"), words.join("|"));
  assert.ok(words.includes("i13 …"));
  const many = { messages: Array.from({ length: 15 }, (_, i) => ({ id: `m${100 + i}`, thread: "th20", from: "owner", to: "bot:cto#th20", text: `run ${i}`, state: "answered", created_ms: 1796000000000 + i })) };
  coreWith({ "mail ls --conversation bot:cto#th20": ok(many) });
  await click("bot-conversations-row-th20");
  await tick(NOW + core.POLL_MS);
  let w = texts(tree());
  assert.ok(w.includes("3 earlier letters") && !w.includes("run 0") && w.includes("run 14"), w.join("|"));
  await click("bot-conversations-history-th20-more");
  w = texts(tree());
  assert.ok(w.includes("run 0"));
});

test("after 60 turns the direct row offers a fresh conversation, asked twice and warned of unanswered letters first", async () => {
  const long = clone(CTO);
  long.conversations[0].turns = 60;
  long.conversations[0].owed = 2;
  coreWith({ "bots show": ok(long) });
  await tick();
  assert.ok(byId(tree(), "bot-conversations-fresh"));
  await click("bot-conversations-fresh-start");
  assert.ok(!calls().includes("bots restart cto th7 --json"), "one click only asks");
  const warning = texts(byId(tree(), "bot-conversations-fresh-warning")).join(" ");
  assert.match(warning, /2 letters to the bot still wait for an answer/);
  await click("bot-conversations-fresh-cancel");
  assert.equal(byId(tree(), "bot-conversations-fresh-confirm"), null);
  await click("bot-conversations-fresh-start");
  await click("bot-conversations-fresh-confirm");
  assert.ok(calls().includes("bots restart cto th7 --json"));
  core.forget();
  coreWith();
  await tick(NOW + core.POLL_MS);
  assert.equal(byId(tree(), "bot-conversations-fresh"), null, "34 turns: nothing offered");
});

test("the owner's summary shows when something waits over a day, read once a minute", async () => {
  coreWith({ "mail digest": ok({ since_ms: 0, bots: [{ bot: "cto", to_owner_unread: ["m70"], forgotten: [], needs_you: [] }] }) });
  await tick();
  assert.ok(texts(tree()).includes("Waiting over a day: 1 unread from the bot."));
  await tick(NOW + core.POLL_MS);
  assert.equal(calls().filter((c) => c.startsWith("mail digest")).length, 1);
  await tick(NOW + core.DIGEST_MS);
  assert.equal(calls().filter((c) => c.startsWith("mail digest")).length, 2);
});

test("ticks closer than POLL_MS don't read again", async () => {
  await tick(NOW);
  await tick(NOW + 1000);
  await tick(NOW + 3000);
  assert.equal(calls().filter((c) => c.startsWith("bots show")).length, 1);
  await tick(NOW + core.POLL_MS);
  assert.equal(calls().filter((c) => c.startsWith("bots show")).length, 2);
});

test("a core without bots: the tab says so and nothing breaks", async () => {
  coreWith({ "bots show": { code: 2, stdout: "", stderr: "error: unrecognized subcommand 'bots'\n" } });
  await tick();
  const words = texts(tree());
  assert.ok(words.some((w) => w.startsWith("Conversations come with the core's bots")), words.join("|"));
  assert.equal(calls().filter((c) => c.startsWith("mail ls")).length, 0);
});

test("render neither notifies nor changes shared state", async () => {
  await tick();
  host.rendering = true;
  try { view.render(bot, ctx, NOW); } finally { host.rendering = false; }
  assert.deepEqual(host.sets, []);
});

test("the commands a person reads name qc, or hc for a core from before the rename", () => {
  assert.match(model.forgottenActions({ id: "m5" }, CTO.conversations[0])[0].tip, /\(qc mail nudge m5\)/);
  assert.match(model.forgottenActions({ id: "m5" }, CTO.conversations[0], "hc")[1].tip, /\(hc mail ack m5 --for /);
});
