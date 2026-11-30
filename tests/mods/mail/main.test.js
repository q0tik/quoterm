process.env.TZ = "UTC";
import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { byId, command, draw, fakeCx, host, nodeOf, resetHost, settle, texts } from "./stubs/host.mjs";

const T0 = Date.UTC(2026, 10, 30, 9, 0, 0);
Date.now = () => T0 + 3600e3;
const { default: Mail } = await import("../../../defaults/mods/mail/main.js");

const msg = (id, thread, from, to, state, extra = {}) => ({ id, thread, from, to, text: `text of ${id}`, state, attempts: 0, created_ms: T0 + Number(id.slice(1)) * 1000, ...extra });
const reply = (data) => ({ code: 0, stdout: JSON.stringify(data), stderr: "" });
const AGENTS = [
  { address: "t5", tab_name: "release", space_name: "demo", status: "idle", program: { name: "Claude Code", icon: null, tint: true } },
  { address: "t4", tab_name: "reviewer", space_name: "demo", status: "working", program: { name: "Claude Code", icon: null, tint: true } },
  { address: "vps/t2", tab_name: "far", space_name: "vps", status: "idle", program: { name: "Codex", icon: null, tint: true } },
];
// The core's terminals: the agents above, a bot started with `hc run --bg`
// outside every space, a plain shell, and a finished agent.
const TERMINALS = [
  { address: "t5", name: "", state: "live", status: "idle", program: { name: "Claude Code", icon: null, tint: true } },
  { address: "t4", name: "", state: "live", status: "working", program: { name: "Claude Code", icon: null, tint: true } },
  { address: "vps/t2", name: "far", state: "live", status: "idle", program: { name: "Codex", icon: null, tint: true } },
  { address: "t9", name: "nightly", state: "live", status: "idle", program: { name: "Claude Code", icon: null, tint: true } },
  { address: "t8", name: "", state: "live", status: null, program: { name: "zsh", icon: null, tint: true } },
  { address: "t7", name: "old", state: "finished", status: null, program: { name: "Claude Code", icon: null, tint: true } },
];

/** A mailbox the stub core answers from, changed by what the mod sends. */
function core(messages, threads = []) {
  const box = { messages: structuredClone(messages), threads };
  host.hc = async (args) => {
    const [, verb] = args;
    if (verb === "ls") return reply(box);
    if (verb === "ack") {
      const ids = args.slice(2, args.indexOf("--json"));
      for (const m of box.messages) if (ids.includes(m.id)) m.state = "read";
      return reply({ messages: box.messages.filter((m) => ids.includes(m.id)) });
    }
    const words = args.slice(args.indexOf("--") + 1);
    const next = `m${box.messages.length + 1}`;
    if (verb === "reply") {
      const asked = box.messages.find((m) => m.id === words[0]);
      const answer = msg(next, asked.thread, "owner", asked.from, "queued", { text: words[1], in_reply_to: asked.id });
      asked.state = "answered";
      box.messages.push(answer);
      return reply({ duplicate: false, message: answer });
    }
    if (verb === "send") {
      const within = args.includes("--in") ? args[args.indexOf("--in") + 1] : null;
      const sent = msg(next, within ?? `th${box.messages.length + 1}`, "owner", words[0], "queued", { text: words[1] });
      box.messages.push(sent);
      return reply(sent);
    }
    return { code: 1, stdout: "", stderr: "unexpected" };
  };
  return box;
}

async function start(props = null) {
  host.props = props;
  host.agents = AGENTS;
  host.terminals = TERMINALS;
  const cx = fakeCx();
  const view = new Mail();
  view.init(props, cx);
  await settle(cx);
  return { view, cx, draw: () => nodeOf(draw(view, cx)) };
}

const poll = async ({ view, cx }) => { view.poll(cx); await settle(cx); };

test("the bar counts unread mail on the Dock and announces only mail that came after it started", async () => {
  resetHost();
  const box = core([msg("m1", "th1", "t5", "owner", "delivered"), msg("m2", "th2", "t4", "owner", "read")]);
  const s = await start();
  assert.deepEqual(host.badges, ["1"]);
  assert.deepEqual(host.notes, [], "what waited before is counted, not announced");
  assert.deepEqual(texts(s.draw()), ["1"]);

  box.messages.push(msg("m3", "th2", "t4", "owner", "delivered"), msg("m4", "th2", "t4", "owner", "delivered"));
  await poll(s);
  assert.deepEqual(host.badges, ["1", "3"]);
  assert.equal(host.notes.length, 1, "one notification per conversation");
  assert.deepEqual(host.notes[0], { title: "Mail from reviewer", body: "2 new · text of m4", level: "info", action: { name: "mail.open-th2" } });

  for (const m of box.messages) m.state = "read";
  await poll(s);
  assert.deepEqual(host.badges, ["1", "3", null], "all read: the badge goes");
  await poll(s);
  assert.equal(host.badges.length, 3, "set when it changes, not on every look");
});

test("a bounce is announced as mail that came back", async () => {
  resetHost();
  const box = core([msg("m1", "th1", "owner", "t6", "delivered")]);
  const s = await start();
  box.messages[0].state = "bounced";
  box.messages.push(msg("m2", "th1", "mail", "owner", "delivered", { text: "m1 to t6 bounced: t6 was removed. It went nowhere else." }));
  await poll(s);
  assert.deepEqual([host.notes[0].title, host.notes[0].level, host.notes[0].action.name], ["Mail returned", "warning", "mail.open-th1"]);
});

test("a notification's click (mail.open-th2) opens the window, the way the key does, on that conversation", async () => {
  resetHost();
  core([]);
  await start();
  await command("open-th2");
  assert.deepEqual(host.runs, [["mod.open", { name: "mail" }]]);
  assert.deepEqual(host.shared["quoterm.mail.show"], { thread: "th2", taken: false });
  const w = await start({ overlay: "mod-mail" });
  assert.deepEqual([w.view.screen, w.view.thread], ["thread", "th2"]);
  assert.equal(host.shared["quoterm.mail.show"].taken, true, "taken once");
  assert.equal(host.shared["quoterm.mail.window"].id, "mod-mail");
});

test("the bar's button opens the one conversation waiting, else the list, by the notification's own command", async () => {
  resetHost();
  core([msg("m1", "th1", "t5", "owner", "delivered")]);
  const s = await start();
  byId(s.draw(), "mail-button").handlers.on_click(null, s.cx);
  assert.deepEqual(host.runs.at(-1), ["mail.open-th1", undefined]);
  await command("open-th1");
  assert.deepEqual(host.runs.at(-1), ["mod.open", { name: "mail" }]);
  assert.equal(host.shared["quoterm.mail.show"].thread, "th1");
});

test("with the window open, a notification switches it to that conversation and keeps the drafts", async () => {
  resetHost();
  core([msg("m1", "th1", "t5", "owner", "read"), msg("m2", "th2", "t4", "owner", "read")]);
  const w = await start({ overlay: "mod-mail" });
  w.view.open("th1", w.cx);
  w.view.draft.set_value("half an answer");
  const bar = await start();
  await command("open-th2");
  assert.deepEqual(host.runs, [], "no second window, no toggle");
  w.draw();
  assert.deepEqual([w.view.screen, w.view.thread, w.view.draft.value()], ["thread", "th2", ""]);
  w.view.open("th1", w.cx);
  assert.equal(w.view.draft.value(), "half an answer");
  void bar;
});

test("the key (mod.open:mail) is a toggle: the window it opened says so, and closing it clears that", async () => {
  resetHost();
  core([]);
  const w = await start({ overlay: "mod-mail" });
  assert.equal(host.shared["quoterm.mail.window"].id, "mod-mail");
  w.view.close(w.cx);
  assert.equal(host.shared["quoterm.mail.window"], null);
  const keys = JSON.parse(readFileSync(new URL("../../../defaults/keys.json", import.meta.url), "utf8"));
  const mac = JSON.parse(readFileSync(new URL("../../../defaults/keys.macos.json", import.meta.url), "utf8"));
  assert.equal(keys.global["ctrl-shift-m"], "mod.open:mail");
  assert.equal(mac.global["cmd-shift-m"], "mod.open:mail");
});

test("a core without mail: the bar shows nothing and announces nothing", async () => {
  resetHost();
  host.hc = async () => ({ code: 2, stdout: "", stderr: "error: unrecognized subcommand 'mail'" });
  const s = await start();
  assert.deepEqual(texts(s.draw()), []);
  assert.equal(byId(s.draw(), "mail-button"), null);
  assert.deepEqual(host.badges, []);
});

const THREAD = [
  msg("m1", "th1", "t5", "owner", "answered", { text: "Ready to tag v1.4?" }),
  msg("m2", "th1", "owner", "t5", "read", { text: "Yes, tag it.", in_reply_to: "m1" }),
  msg("m3", "th1", "t5", "owner", "delivered", { text: "Tagged. Publish the notes?", in_reply_to: "m2" }),
  msg("m4", "th1", "owner", "t5", "delivered", { text: "Wait for CI." }),
  msg("m5", "th2", "t4", "owner", "delivered", { text: "Review done." }),
];

test("the window lists conversations: who, the last line, the time, unread first, the card", async () => {
  resetHost();
  core(THREAD, [{ id: "th2", labels: { card: "12" }, created_ms: T0 }]);
  const s = await start({ overlay: "o1" });
  const list = texts(byId(s.draw(), "mail-list"));
  // Both wait for the owner: the latest first.
  assert.deepEqual(list, ["reviewer", "09:00", "Review done.", "card 12", "1", "release", "09:00", "You: Wait for CI.", "1"]);
  assert.deepEqual(host.hcs.filter((a) => a[1] === "ack"), [], "nothing open: nothing marked read");
});

test("opening a conversation marks the owner's mail in it read, and shows ✓ and ✓✓ on their own", async () => {
  resetHost();
  const box = core(THREAD);
  const s = await start({ overlay: "o1", thread: "th1" });
  assert.deepEqual(host.hcs.find((a) => a[1] === "ack"), ["mail", "ack", "m3", "--json"]);
  assert.equal(box.messages.find((m) => m.id === "m3").state, "read");
  const pane = texts(byId(s.draw(), "mail-msgs"));
  assert.ok(pane.includes("✓✓ read"), pane.join("|"));
  assert.ok(pane.includes("✓ delivered"), pane.join("|"));
  assert.ok(pane.includes("release: Ready to tag v1.4?"), "an answer shows what it answers");
  assert.ok(pane.includes("You: Yes, tag it."));
});

test("the window doesn't mark mail read while nobody can see it", async () => {
  resetHost();
  core(THREAD);
  host.window = { platform: "macos", visible: false };
  await start({ overlay: "o1", thread: "th1" });
  assert.equal(host.hcs.find((a) => a[1] === "ack"), undefined);
});

test("an answer goes out as mail reply to the agent's last message, in its conversation", async () => {
  resetHost();
  const box = core(THREAD);
  const s = await start({ overlay: "o1", thread: "th1" });
  s.view.draft.set_value("  Publish them.  ");
  s.view.submit(s.cx);
  await settle(s.cx);
  assert.deepEqual(host.hcs.find((a) => a[1] === "reply"), ["mail", "reply", "--json", "--", "m3", "Publish them."]);
  const sent = box.messages.at(-1);
  assert.deepEqual([sent.thread, sent.to, sent.in_reply_to], ["th1", "t5", "m3"]);
  assert.equal(s.view.draft.value(), "", "the field empties once it went out");
});

test("Cmd/Ctrl+Enter sends; a plain Enter is a new line", async () => {
  resetHost();
  core(THREAD);
  const s = await start({ overlay: "o1", thread: "th1" });
  s.view.draft.set_value("Go.");
  s.view.draft.fire("submit", { secondary: false }, s.cx);
  await settle(s.cx);
  assert.equal(host.hcs.find((a) => a[1] === "reply"), undefined);
  s.view.draft.fire("submit", { secondary: true }, s.cx);
  await settle(s.cx);
  assert.deepEqual(host.hcs.find((a) => a[1] === "reply").slice(-2), ["m3", "Go."]);
});

test("nothing to reply to (already answered): it goes to the same agent with --in the conversation", async () => {
  resetHost();
  core(THREAD.filter((m) => m.id !== "m3" && m.id !== "m4"));
  const s = await start({ overlay: "o1", thread: "th1" });
  s.view.draft.set_value("One more thing.");
  s.view.submit(s.cx);
  await settle(s.cx);
  assert.deepEqual(host.hcs.find((a) => a[1] === "send"), ["mail", "send", "--in", "th1", "--json", "--", "t5", "One more thing."]);
});

test("a refused answer stays in the field with the reason", async () => {
  resetHost();
  core(THREAD);
  const s = await start({ overlay: "o1", thread: "th1" });
  const ok = host.hc;
  host.hc = async (args) => (args[1] === "reply" ? { code: 3, stdout: "", stderr: '{"error":{"kind":"not_found","message":"no message \\"m3\\"","hint":""}}' } : ok(args));
  s.view.draft.set_value("Publish.");
  s.view.submit(s.cx);
  await settle(s.cx);
  assert.equal(s.view.sendError, 'no message "m3"');
  assert.equal(s.view.draft.value(), "Publish.");
});

test("a new letter: agents on this computer to choose from, then a new conversation with the chosen one", async () => {
  resetHost();
  const box = core([]);
  const s = await start({ overlay: "o1" });
  s.view.compose(s.cx);
  const tree = s.draw();
  assert.ok(byId(tree, "mail-to-t5") && byId(tree, "mail-to-t4"));
  assert.equal(byId(tree, "mail-to-vps/t2"), null, "mail stays on this computer");
  byId(tree, "mail-to-t4").handlers.on_click(null, s.cx);
  s.view.draft.set_value("Review x.rs");
  s.view.submit(s.cx);
  await settle(s.cx);
  assert.deepEqual(host.hcs.find((a) => a[1] === "send"), ["mail", "send", "--json", "--", "t4", "Review x.rs"]);
  assert.deepEqual([s.view.screen, s.view.thread], ["thread", box.messages[0].thread]);
});

test("a returned letter says so, and why; an agent that is gone can't be written to", async () => {
  resetHost();
  core([
    msg("m1", "th1", "owner", "t6", "bounced", { text: "Still there?", why: "t6 has finished" }),
    msg("m2", "th1", "mail", "owner", "read", { text: "m1 to t6 bounced: t6 has finished. It went nowhere else.", in_reply_to: "m1" }),
  ]);
  host.shared["quoterm.mail.names"] = { t6: { name: "notes", place: "Claude Code · demo" } };
  const s = await start({ overlay: "o1", thread: "th1" });
  const all = texts(s.draw());
  assert.ok(all.includes("returned"), all.join("|"));
  assert.ok(all.includes("Returned: t6 has finished. It went nowhere else."));
  assert.ok(all.includes("notes"), "the name it had");
  assert.ok(all.includes("notes is gone: mail to it would come back."));
  s.view.draft.set_value("Hello?");
  byId(s.draw(), "mail-send").handlers.on_click?.(null, s.cx);
  await settle(s.cx);
  assert.equal(host.hcs.find((a) => a[1] === "send" || a[1] === "reply"), undefined);
});

test("names of agents mail mentions are kept for when they are gone", async () => {
  resetHost();
  core([msg("m1", "th1", "t5", "owner", "delivered")]);
  await start();
  assert.deepEqual(host.shared["quoterm.mail.names"], { t5: { name: "release", place: "Claude Code · demo", icon: null, tint: true } });
});

test("Esc leaves a new letter, then closes the window", async () => {
  resetHost();
  core([]);
  const s = await start({ overlay: "o7" });
  s.view.compose(s.cx);
  s.view.key({ key: "escape" }, s.cx);
  assert.equal(s.view.screen, "empty");
  s.view.key({ key: "escape" }, s.cx);
  assert.deepEqual(host.closed, ["o7"]);
});

test("the bar leaving the layout takes its count off the Dock", async () => {
  resetHost();
  core([msg("m1", "th1", "t5", "owner", "delivered")]);
  const s = await start();
  s.view.close(s.cx);
  assert.deepEqual(host.badges, ["1", null]);
});

test("a new letter goes to any agent the core has, in a space or not, and to nobody until chosen", async () => {
  resetHost();
  core([]);
  const s = await start({ overlay: "o1" });
  s.view.compose(s.cx);
  const tree = s.draw();
  for (const t of ["t5", "t4", "t9"]) assert.ok(byId(tree, `mail-to-${t}`), `${t} can get mail`);
  assert.ok(texts(byId(tree, "mail-to-t9")).includes("nightly"), "a bot outside every space, by its core name");
  for (const t of ["t8", "t7", "vps/t2"]) assert.equal(byId(tree, `mail-to-${t}`), null, `${t} has no mailbox here`);
  assert.equal(s.view.selected, null, "nobody chosen for the owner");
  assert.equal(byId(tree, "mail-send").handlers.on_click, undefined, "Send waits for a choice");
  s.view.draft.set_value("For whom?");
  s.view.submit(s.cx);
  await settle(s.cx);
  assert.equal(host.hcs.find((a) => a[1] === "send"), undefined);
  assert.equal(s.view.sendError, "Choose who gets it.");
});

test("each conversation keeps its own draft: text typed in one never goes to another", async () => {
  resetHost();
  core([msg("m1", "th1", "t5", "owner", "read", { text: "A?" }), msg("m2", "th2", "t4", "owner", "read", { text: "B?" })]);
  const s = await start({ overlay: "o1", thread: "th1" });
  s.view.draft.set_value("for A");
  s.view.open("th2", s.cx);
  assert.equal(s.view.draft.value(), "", "B starts empty");
  s.view.compose(s.cx);
  assert.equal(s.view.draft.value(), "", "so does a new letter");
  s.view.draft.set_value("new one");
  s.view.open("th2", s.cx);
  s.view.draft.set_value("for B");
  s.view.submit(s.cx);
  await settle(s.cx);
  assert.deepEqual(host.hcs.find((a) => a[1] === "reply"), ["mail", "reply", "--json", "--", "m2", "for B"]);
  s.view.open("th1", s.cx);
  assert.equal(s.view.draft.value(), "for A");
  s.view.compose(s.cx);
  assert.equal(s.view.draft.value(), "new one");
});

test("moving on while an answer goes out: it clears only its own draft and doesn't pull the window back", async () => {
  resetHost();
  core([msg("m1", "th1", "t5", "owner", "read"), msg("m2", "th2", "t4", "owner", "read")]);
  const s = await start({ overlay: "o1", thread: "th1" });
  const answered = host.hc;
  let release;
  host.hc = (args) => (args[1] === "reply" ? new Promise((r) => { release = () => r(answered(args)); }) : answered(args));
  s.view.draft.set_value("to A");
  s.view.submit(s.cx);
  s.view.open("th2", s.cx);
  s.view.draft.set_value("still typing to B");
  await new Promise((r) => setTimeout(r, 0)); // the reply is on its way
  release();
  await settle(s.cx);
  assert.deepEqual([s.view.thread, s.view.draft.value()], ["th2", "still typing to B"]);
  s.view.open("th1", s.cx);
  assert.equal(s.view.draft.value(), "", "A's draft went out");
});

test("mail is marked read only while the window is in front: visible and active", async () => {
  resetHost();
  core(THREAD);
  host.window = { platform: "macos", visible: true, active: false };
  const s = await start({ overlay: "o1", thread: "th1" });
  assert.equal(host.hcs.find((a) => a[1] === "ack"), undefined, "behind another app: still unread, so the bar announces it");
  host.window = { platform: "macos", visible: true, active: true };
  await poll(s);
  assert.deepEqual(host.hcs.find((a) => a[1] === "ack"), ["mail", "ack", "m3", "--json"]);
});

const AS_TERMINAL = { code: 3, stdout: "", stderr: '{"error":{"kind":"not_an_agent","message":"t3 has no agent reporting status now, so it has no mailbox","hint":"…"}}' };

test("started inside a core terminal, the app is refused as that terminal: the window says why and stops acking", async () => {
  resetHost();
  core(THREAD);
  const ok = host.hc;
  host.hc = async (args) => (args[1] === "reply" || args[1] === "ack" ? AS_TERMINAL : ok(args));
  const s = await start({ overlay: "o1", thread: "th1" });
  assert.match(s.view.sendError, /HC_TERMINAL_ID/);
  await poll(s);
  await poll(s);
  assert.equal(host.hcs.filter((a) => a[1] === "ack").length, 1, "asked once, not on every look");
  s.view.draft.set_value("Publish.");
  s.view.submit(s.cx);
  await settle(s.cx);
  assert.match(s.view.sendError, /Start Quoterm from the Dock/);
  assert.equal(s.view.draft.value(), "Publish.");
});

test("a window left in shared state by an earlier run isn't open: the bar opens one", async () => {
  resetHost();
  core([]);
  host.shared["quoterm.mail.window"] = { id: "mod-mail", run: "an earlier run" };
  await start();
  await command("open-th1");
  assert.deepEqual(host.runs, [["mod.open", { name: "mail" }]]);
});

test("a notification for another conversation switches an open window without touching it in render", async () => {
  resetHost();
  core([msg("m1", "th1", "t5", "owner", "read"), msg("m2", "th2", "t4", "owner", "delivered")]);
  const w = await start({ overlay: "mod-mail" });
  w.view.open("th1", w.cx);
  await start();
  await command("open-th2");
  await settle(w.cx);
  assert.equal(w.view.thread, "th2");
  assert.ok(texts(w.draw()).includes("text of m2"), "drawn on the next render, which only describes it");
  assert.deepEqual(host.hcs.find((a) => a[1] === "ack"), ["mail", "ack", "m2", "--json"]);
});

test("a lasting refusal of ack (not_yours: started from an agent's terminal) is said once and not retried", async () => {
  resetHost();
  core(THREAD);
  const ok = host.hc;
  host.hc = async (args) => (args[1] === "ack"
    ? { code: 3, stdout: "", stderr: '{"error":{"kind":"not_yours","message":"m3 is addressed to owner, not t3","hint":""}}' }
    : ok(args));
  const s = await start({ overlay: "o1", thread: "th1" });
  for (let i = 0; i < 3; i += 1) await poll(s);
  assert.equal(host.hcs.filter((a) => a[1] === "ack").length, 1);
  assert.equal(host.hcs.length, 5, "the first look, the ack, and one look per poll: no loop");
  assert.match(s.view.sendError, /HC_TERMINAL_ID/);
});

test("another lasting refusal is shown as the core said it", async () => {
  resetHost();
  core(THREAD);
  const ok = host.hc;
  host.hc = async (args) => (args[1] === "ack"
    ? { code: 3, stdout: "", stderr: '{"error":{"kind":"not_found","message":"no message \\"m3\\"","hint":""}}' }
    : ok(args));
  const s = await start({ overlay: "o1", thread: "th1" });
  await poll(s);
  assert.equal(host.hcs.filter((a) => a[1] === "ack").length, 1);
  assert.equal(s.view.sendError, 'The core refused: no message "m3"');
});

test("no answer from the core is tried again, at most once per look", async () => {
  resetHost();
  core(THREAD);
  const ok = host.hc;
  let down = true;
  host.hc = async (args) => (args[1] === "ack" && down ? { code: 1, stdout: "", stderr: "cannot connect" } : ok(args));
  const s = await start({ overlay: "o1", thread: "th1" });
  assert.equal(host.hcs.filter((a) => a[1] === "ack").length, 1);
  assert.equal(host.hcs.length, 2, "no look right after a failed ack");
  assert.match(s.view.sendError, /isn't answering/);
  await poll(s);
  assert.equal(host.hcs.filter((a) => a[1] === "ack").length, 2, "the next look tries again");
  down = false;
  await poll(s);
  assert.equal(host.hcs.filter((a) => a[1] === "ack").length, 3);
  assert.equal(host.hcs.at(-1)[1], "ls", "after it went through, one look");
  assert.equal(s.view.sendError, null, "the trouble is gone with it");
});

// What `hc mail ack … --json` prints when the core is restarting (exit 5, the error as JSON).
const RESTARTING = {
  code: 5,
  stdout: "",
  stderr: '{"error":{"hint":"run the command again; terminals kept running","kind":"unavailable","message":"the core restarted while this ran (an update?)"}}\n',
};

test("the core restarting (kind unavailable) is passing: ack is tried again on the next look, and the note goes once it works", async () => {
  resetHost();
  core(THREAD);
  const ok = host.hc;
  let restarting = true;
  host.hc = async (args) => (args[1] === "ack" && restarting ? RESTARTING : ok(args));
  const s = await start({ overlay: "o1", thread: "th1" });
  assert.equal(host.hcs.filter((a) => a[1] === "ack").length, 1);
  assert.equal(host.hcs.length, 2, "no look right after it failed");
  assert.equal(s.view.sendError, "The core isn't answering, so this isn't marked read yet; trying again.");
  await poll(s);
  assert.equal(host.hcs.filter((a) => a[1] === "ack").length, 2, "once per look");
  restarting = false;
  await poll(s);
  assert.equal(host.hcs.filter((a) => a[1] === "ack").length, 3);
  assert.equal(s.view.sendError, null, "read now: nothing to say");
  await poll(s);
  assert.equal(host.hcs.filter((a) => a[1] === "ack").length, 3, "nothing left to mark");
});

test("a passing ack failure doesn't replace an answer's own error", async () => {
  resetHost();
  core(THREAD);
  const ok = host.hc;
  host.hc = async (args) => (args[1] === "ack" ? RESTARTING : ok(args));
  const s = await start({ overlay: "o1", thread: "th1" });
  s.view.sendError = "m3 was already answered: nothing new went out.";
  await poll(s);
  assert.equal(s.view.sendError, "m3 was already answered: nothing new went out.");
});

test("refusal: the core saying no holds; the core not answering passes", async () => {
  const { refusal, AS_TERMINAL } = await import("../../../defaults/mods/mail/main.js");
  for (const kind of ["unavailable", "busy", "unreachable", "io"]) assert.equal(refusal({ kind, error: "x" }), null, kind);
  assert.equal(refusal({ error: "cannot run hc" }), null, "no answer at all");
  assert.equal(refusal({ kind: "not_yours", error: "x" }), AS_TERMINAL);
  assert.equal(refusal({ kind: "not_found", error: "no message" }), "The core refused: no message");
});

// QUOTERM: the bots panel reads the owner's conversations from the bar, not from the core.
test("the bar shares the conversations in short (quoterm.mail.peers), only when they change; the window doesn't", async () => {
  resetHost();
  const box = core([msg("m1", "th1", "t5", "owner", "delivered", { text: "Which first?\nmore" }), msg("m2", "th2", "owner", "t4", "read")], [{ id: "th2", labels: { bot: "qa" } }]);
  const s = await start();
  const peers = () => host.sets.filter(([k]) => k === "quoterm.mail.peers");
  assert.deepEqual(peers().map(([, v]) => v), [{
    threads: [
      { id: "th1", peer: "t5", unread: 1, at: box.messages[0].created_ms, title: "Which first?", labels: {} },
      { id: "th2", peer: "t4", unread: 0, at: box.messages[1].created_ms, title: "text of m2", labels: { bot: "qa" } },
    ],
  }]);
  await poll(s);
  assert.equal(peers().length, 1, "nothing changed: not written again");
  box.messages[0].state = "read";
  await poll(s);
  assert.equal(peers().length, 2);
  assert.equal(peers()[1][1].threads[0].unread, 0);
  assert.ok(!JSON.stringify(peers()).includes("more"), "never the letters themselves");

  resetHost();
  core([msg("m1", "th1", "t5", "owner", "delivered")]);
  await start({ overlay: "o1" });
  assert.deepEqual(host.sets.filter(([k]) => k === "quoterm.mail.peers"), [], "one writer: the bar");
});
