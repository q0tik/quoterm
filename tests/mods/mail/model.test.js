process.env.TZ = "UTC";
import { test } from "node:test";
import assert from "node:assert/strict";
import "./stubs/hooks.mjs";
import { answerRoute, arrivals, conversations, firstLine, mark, peerOf, remember, unread, when, who } from "../../../defaults/mods/mail/lib/model.js";

// core.js imports the host's `hc`: load it once the stub host answers for it.
const { mailArgs, parseResult } = await import("../../../defaults/mods/mail/lib/core.js");

const T0 = Date.UTC(2026, 10, 30, 9, 0, 0);
const msg = (id, thread, from, to, state, extra = {}) => ({ id, thread, from, to, text: `text of ${id}`, state, attempts: 0, created_ms: T0 + Number(id.slice(1)) * 1000, ...extra });

const MAIL = {
  messages: [
    msg("m1", "th1", "t5", "owner", "answered", { answer: "m2" }),
    msg("m2", "th1", "owner", "t5", "read", { in_reply_to: "m1" }),
    msg("m3", "th2", "t4", "owner", "delivered"),
    msg("m4", "th3", "owner", "t6", "bounced", { why: "t6 was removed" }),
    msg("m5", "th3", "mail", "owner", "delivered", { in_reply_to: "m4", text: "m4 to t6 bounced: t6 was removed. It went nowhere else." }),
    msg("m6", "th1", "t5", "owner", "delivered", { in_reply_to: "m2" }),
  ],
  threads: [{ id: "th1", labels: {}, created_ms: T0 }, { id: "th2", labels: { card: "12" }, created_ms: T0 }, { id: "th3", labels: {}, created_ms: T0 }],
};

test("unread: mail delivered to the owner and not read yet, notices too", () => {
  assert.deepEqual(unread(MAIL.messages).map((m) => m.id), ["m3", "m5", "m6"]);
  assert.deepEqual(unread(undefined), []);
});

test("conversations: unread first, then the latest; each with its peer, last line, count and card", () => {
  const list = conversations(MAIL);
  assert.deepEqual(list.map((c) => [c.id, c.peer, c.last.id, c.unread, c.card]), [
    ["th1", "t5", "m6", 1, null],
    ["th3", "t6", "m5", 1, null],
    ["th2", "t4", "m3", 1, "12"],
  ]);
  const read = conversations({ ...MAIL, messages: MAIL.messages.filter((m) => m.thread !== "th1") });
  assert.deepEqual(read.map((c) => c.id), ["th3", "th2"], "same unread: the latest first");
});

test("peer: the agent on the other side, never the core's notices", () => {
  assert.equal(peerOf(MAIL.messages.filter((m) => m.thread === "th3")), "t6");
  assert.equal(peerOf([msg("m9", "th9", "mail", "owner", "delivered")]), null);
});

test("marks: ✓ delivered, ✓✓ read or answered, waiting with why, returned with why", () => {
  assert.equal(mark(msg("m1", "th", "owner", "t1", "delivered")).text, "✓ delivered");
  assert.equal(mark(msg("m1", "th", "owner", "t1", "read")).text, "✓✓ read");
  assert.equal(mark(msg("m1", "th", "owner", "t1", "answered")).text, "✓✓ answered");
  assert.deepEqual(mark(msg("m1", "th", "owner", "t1", "queued", { why: "its agent is not in front" })), { icon: "clock", text: "waiting", tone: "dim", why: "its agent is not in front" });
  const back = mark(msg("m1", "th", "owner", "t1", "bounced", { why: "t1 has finished" }));
  assert.deepEqual([back.text, back.tone, back.why], ["returned", "blocked", "t1 has finished"]);
});

test("an answer replies to the agent's last message to the owner while it waits", () => {
  const th1 = conversations(MAIL).find((c) => c.id === "th1");
  assert.deepEqual(answerRoute(th1), { kind: "reply", id: "m6", to: "t5" });
});

test("once that is answered, or when the owner wrote first, it goes to the same agent in the same conversation", () => {
  const answered = conversations({ messages: MAIL.messages.filter((m) => m.thread === "th1" && m.id !== "m6"), threads: [] })[0];
  assert.deepEqual(answerRoute(answered), { kind: "send", to: "t5", within: "th1" });
  const mine = conversations({ messages: [msg("m1", "th7", "owner", "t2", "delivered")], threads: [] })[0];
  assert.deepEqual(answerRoute(mine), { kind: "send", to: "t2", within: "th7" });
  const notices = conversations({ messages: [msg("m1", "th8", "mail", "owner", "delivered")], threads: [] })[0];
  assert.equal(answerRoute(notices), null);
});

test("a notice is never what an answer replies to", () => {
  const th3 = conversations(MAIL).find((c) => c.id === "th3");
  assert.deepEqual(answerRoute(th3), { kind: "send", to: "t6", within: "th3" });
});

test("arrivals: new unread mail since the last look, one per conversation with how many", () => {
  const seen = new Set(["m1", "m3"]);
  const news = arrivals(seen, [...MAIL.messages, msg("m7", "th1", "t5", "owner", "delivered")]);
  assert.deepEqual(news.map((a) => [a.message.id, a.count]), [["m5", 1], ["m7", 2]]);
  assert.deepEqual(arrivals(new Set(MAIL.messages.map((m) => m.id)), MAIL.messages), []);
});

test("when: the time today, Yesterday, a date, a date with its year", () => {
  assert.equal(when(T0, T0 + 3600e3), "09:00");
  assert.equal(when(T0 - 86400e3, T0), "Yesterday");
  assert.equal(when(T0 - 5 * 86400e3, T0), "Nov 25");
  assert.equal(when(Date.UTC(2025, 0, 3), T0), "Jan 3, 2025");
});

test("firstLine: the first line with text, shortened", () => {
  assert.equal(firstLine("\n  hello\nworld"), "hello");
  assert.equal(firstLine("x".repeat(20), 10), `${"x".repeat(9)}…`);
});

const AGENT = { address: "t5", tab_name: "release", space_name: "demo", status: "idle", program: { name: "Claude Code", icon: "icons/claude.svg", tint: false } };

test("who: a named tab names the agent; an unnamed one falls back to its program", () => {
  assert.deepEqual(who("t5", [AGENT], []), { name: "release", place: "Claude Code · demo", live: true, status: "idle", address: "t5", icon: "icons/claude.svg", tint: false });
  assert.equal(who("t5", [{ ...AGENT, tab_name: "3" }], []).name, "Claude Code");
  assert.equal(who("t5", [{ ...AGENT, pane_name: "lead" }], []).name, "lead");
  assert.equal(who("owner", [], []).name, "You");
});

test("who: an agent that is gone keeps the name remembered for it, else its address", () => {
  const known = remember({}, MAIL.messages, [AGENT]);
  assert.deepEqual(known, { t5: { name: "release", place: "Claude Code · demo", icon: "icons/claude.svg", tint: false } });
  assert.equal(remember(known, MAIL.messages, [AGENT]), null, "nothing new: nothing to save");
  const gone = who("t5", [], [], known);
  assert.deepEqual([gone.name, gone.live], ["release", false]);
  assert.deepEqual([who("t9", [], []).name, who("t9", [], []).live], ["t9", false]);
  assert.equal(who("t9", [], [{ address: "t9", name: "build", state: "finished" }]).live, false);
});

test("the CLI: words go after --, so a message starting with - stays a message", () => {
  assert.deepEqual(mailArgs(["reply"], ["m3", "-1 is wrong"]), ["mail", "reply", "--json", "--", "m3", "-1 is wrong"]);
  assert.deepEqual(mailArgs(["ls", "--mailbox", "owner"]), ["mail", "ls", "--mailbox", "owner", "--json"]);
});

test("the CLI's answers: JSON, its error with the hint, a core without mail", () => {
  assert.deepEqual(parseResult({ code: 0, stdout: '{"messages":[]}', stderr: "" }), { ok: true, json: { messages: [] } });
  const err = parseResult({ code: 3, stdout: "", stderr: '{"error":{"kind":"finished","message":"t6 has finished","hint":"nothing was sent"}}' });
  assert.deepEqual(err, { ok: false, error: "t6 has finished (nothing was sent)", kind: "finished" });
  const old = parseResult({ code: 2, stdout: "", stderr: "error: unrecognized subcommand 'mail'\n\nUsage: hc <COMMAND>" });
  assert.equal(old.unsupported, true);
  assert.equal(parseResult({ code: 1, stdout: "", stderr: "" }).error, "qc mail failed (exit 1)");
});

test("the command is qc; a core from before the rename (`--version` says hc …) is named hc", async () => {
  const core = await import("../../../defaults/mods/mail/lib/core.js");
  assert.equal(core.cliOf("qc 0.1.22-qt.7\n"), "qc");
  assert.equal(core.cliOf("hc 0.1.22-qt.6\n"), "hc");
  assert.equal(core.cliOf(""), "qc", "unknown: the renamed core's name");
  core.forgetCli();
  assert.equal(await core.learnCli(async () => ({ code: 0, stdout: "hc 0.1.22-qt.6\n" })), "hc");
  assert.equal(core.parseResult({ code: 1, stdout: "", stderr: "" }).error, "hc mail failed (exit 1)");
  core.forgetCli();
  assert.equal(await core.learnCli(async () => { throw new Error("no core"); }), "qc", "no answer: qc");
  core.forgetCli();
  assert.equal(await core.learnCli(async () => ({ code: 0, stdout: "qc 0.1.22-qt.7\n" })), "qc");
});

test("recipients: terminals here whose agent reports status, the window's agents first", async () => {
  const { recipients } = await import("../../../defaults/mods/mail/lib/model.js");
  const terminals = [
    { address: "t9", state: "live", status: "idle" },
    { address: "t4", state: "live", status: { state: "working" } },
    { address: "t5", state: "live", status: "done" },
    { address: "t8", state: "live", status: null },
    { address: "t7", state: "finished", status: "idle" },
    { address: "vps/t2", state: "live", status: "idle" },
  ];
  assert.deepEqual(recipients(terminals, [{ address: "t5" }, { address: "t4" }]), [
    { address: "t5", status: "done" },
    { address: "t4", status: "working" },
    { address: "t9", status: "idle" },
  ]);
});

// QUOTERM: the summary the bots panel reads.
test("peers: every unread conversation, then the latest, up to PEERS_KEEP; a first line, no letters", async () => {
  const { PEERS_KEEP, peers } = await import("../../../defaults/mods/mail/lib/model.js");
  assert.deepEqual(peers(MAIL).threads.map((th) => [th.id, th.peer, th.unread, th.title]), [
    ["th1", "t5", 1, "text of m1"],
    ["th3", "t6", 1, "text of m4"],
    ["th2", "t4", 1, "text of m3"],
  ]);
  assert.deepEqual(peers(MAIL).threads[2].labels, { card: "12" });
  assert.deepEqual(peers(null), { threads: [] });
  const many = { messages: Array.from({ length: PEERS_KEEP + 5 }, (_, i) => msg(`m${i + 1}`, `th${i + 1}`, "t5", "owner", i < 2 ? "delivered" : "read")), threads: [] };
  const kept = peers(many).threads;
  assert.equal(kept.length, PEERS_KEEP);
  assert.deepEqual(kept.slice(0, 2).map((th) => th.id), ["th2", "th1"], "unread ones are always kept");
});
