// A bot's chats: the list under the bot in the sidebar (Home first, unread,
// waiting for you), the chat window in the center (tabs, feed with the agent's
// folded steps, composer), and what they ask of the core: a new chat, a letter,
// read on opening, stop. The core is canned; the transcript is a temporary file.
import "./stubs/hooks.mjs";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, mkdirSync, realpathSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { byId, draw, fakeCx, finish, host, nodeOf, resetHost, texts } from "./stubs/host.mjs";

const model = await import("../../../defaults/mods/bots/chats/model.js");
const { ChatWindow, openChat, newChat } = await import("../../../defaults/mods/bots/chats/window.js");
const { chatRows, chatsFor } = await import("../../../defaults/mods/bots/chats/sidebar.js");
const { default: Bots } = await import("../../../defaults/mods/bots/main.js");
const chatCore = await import("../../../defaults/mods/bots/chats/core.js");

const NOW = 1796100700000;
const conv = (thread, kind, extra = {}) => ({ thread, kind, address: `bot:cto#${thread}`, terminal: null, state: "asleep", status: null, turns: 1, unread: 0, owed: 0, at_ms: NOW - 3600000, ...extra });
const CTO = {
  id: "cto", name: "CTO", description: "", dir: "/tmp/bots/cto", agent: "claude", paused: false, error: null, live: 1, max_live: 4, owed: 0, forgotten: 0,
  conversations: [
    conv("th9", "ask", { from: "owner", unread: 1, at_ms: NOW - 120000 }),
    conv("th7", "direct", { terminal: "t15", state: "live", status: "idle", at_ms: NOW - 7200000 }),
    conv("th12", "ask", { from: "owner", terminal: "t21", state: "live", status: "working", at_ms: NOW - 30000 }),
    conv("th13", "task", { item: "i13", terminal: "t22", state: "live", status: "blocked", at_ms: NOW - 600000 }),
  ],
};
const TITLES = { threads: [{ id: "th9", labels: { bot: "cto", kind: "ask", from: "owner", title: "Release plan" } }, { id: "th12", labels: { title: "Fix the CI" } }], messages: [] };
const MAIL_TH9 = {
  messages: [
    { id: "m1", thread: "th9", from: "owner", to: "bot:cto#th9", text: "What is 2+2?", state: "answered", created_ms: NOW - 300000 },
    { id: "m2", thread: "th9", from: "bot:cto#th9", to: "owner", text: "**4**", state: "delivered", created_ms: NOW - 120000 },
  ],
  threads: [],
};
const ok = (v) => ({ code: 0, stdout: JSON.stringify(v), stderr: "" });

function core(over = {}) {
  host.hc = async (args) => {
    const a = args.join(" ");
    for (const [prefix, answer] of Object.entries(over)) if (a.startsWith(prefix)) return typeof answer === "function" ? answer(args) : answer;
    if (a.startsWith("bots")) return ok({ bots: [CTO] });
    if (a.startsWith("mail ls --label from=owner")) return ok(TITLES);
    if (a.startsWith("mail ls --conversation bot:cto#th9")) return ok(MAIL_TH9);
    if (a.startsWith("mail ls")) return ok({ messages: [], threads: [] });
    if (a.startsWith("mail send")) return ok({ id: "m50", thread: args.includes("--new") ? "th40" : "th9", state: "queued" });
    return ok({});
  };
}

beforeEach(() => {
  resetHost();
  chatCore.forgetChats?.();
  core();
  host.home = mkdtempSync(join(tmpdir(), "chats-home-"));
  host.appHome = mkdtempSync(join(tmpdir(), "chats-app-"));
});

/** Whether anything drawn in the node is bold. */
function bold(node) {
  if (!node || typeof node !== "object") return false;
  for (const [k, args] of node.calls ?? []) {
    if (k === "font_semibold") return true;
    for (const a of args.flat()) if (a && typeof a === "object" && a.calls && bold(a)) return true;
  }
  return false;
}
const calls = (prefix) => host.hcs.filter((a) => a.join(" ").startsWith(prefix));

test("a bot's chats: Home Chat first, then by last activity; titles from the chat's label; state as Orca words it", () => {
  const list = model.chatsOf(CTO, model.titlesOf(TITLES));
  assert.deepEqual(list.map((c) => c.thread), ["th7", "th12", "th9", "th13"]);
  assert.deepEqual(list.map((c) => c.title), ["Home Chat", "Fix the CI", "Release plan", "Task i13"]);
  assert.deepEqual(list.map((c) => c.live), [null, "replying", null, "needs-you"]);
  assert.equal(list.find((c) => c.thread === "th9").unread, 1);
  assert.deepEqual(model.summaryOf(list), { unread: 1, needsYou: true, replying: true });
  assert.equal(model.shortAgo(NOW - 30000, NOW), "now");
  assert.equal(model.shortAgo(NOW - 120000, NOW), "2m");
  assert.equal(model.shortAgo(NOW - 7200000, NOW), "2h");
  assert.equal(model.titleFrom("  Ship the release\nwith notes"), "Ship the release");
  assert.equal(model.titleFrom("x".repeat(100)).length, model.TITLE_MAX);
});

test("the sidebar lists the bot's chats under it: unread bold with a dot, waiting for you said, + starts a new chat", async () => {
  host.props = { place: "left" };
  host.terminals = [
    { address: "t15", name: "cto", state: "live", status: "idle", labels: { bot: "cto", kind: "direct" }, program: { agent: true } },
    { address: "t21", name: "cto", state: "live", status: "working", labels: { bot: "cto", kind: "ask" }, program: { agent: true } },
    { address: "t30", name: "helper", state: "live", status: "working", parent: "t21", program: { agent: true } },
  ];
  const view = new Bots();
  const cx = fakeCx();
  view.init(host.props, cx);
  // The chats' first read (the loop then waits POLL_MS, which a test never reaches).
  for (let i = 0; i < 20 && !view.chats?.bots; i += 1) await new Promise((r) => setTimeout(r, 5));
  view.core = [CTO];
  const t = nodeOf(draw(view, cx));
  for (const id of ["bot-chat-cto#th7", "bot-chat-cto#th12", "bot-chat-cto#th9", "bot-chat-cto#th13", "bot-chat-unread-cto#th9", "bot-new-chat-cto"]) assert.ok(byId(t, id), id);
  assert.equal(byId(t, "bot-thread-th1"), null, "no conversations from the mail bar");
  assert.equal(byId(t, "bot-kid-t21"), null, "a chat's terminal is in its chat, not under the bot");
  assert.ok(byId(t, "bot-kid-t30"), "what a chat's agent started still shows");
  const words = texts(t);
  assert.ok(words.includes("Home Chat") && words.includes("Release plan") && words.includes("Fix the CI"), words.join("|"));
  assert.ok(texts(byId(t, "bot-chat-cto#th13")).includes("Waiting for you"));
  assert.ok(bold(byId(t, "bot-chat-cto#th9")), "an unread chat is bold");
  assert.equal(bold(byId(t, "bot-chat-cto#th7")), false);
  // Folded, the bot still says it has unread chats.
  view.fold("cto", fakeCx());
  const folded = nodeOf(draw(view, cx));
  assert.ok(byId(folded, "bot-chats-unread-cto") && !byId(folded, "bot-chat-cto#th9"));
  view.fold("cto", fakeCx());
  // A click on a chat: the window in the center, on that chat.
  byId(t, "bot-chat-cto#th9").handlers.on_click({}, fakeCx());
  assert.equal(host.overlays.length, 1);
  assert.deepEqual({ ...host.overlays[0], props: undefined }, { mod: "bots", kind: "window", key: "bot-chats", in: "tab", props: undefined });
  assert.deepEqual(host.shared[model.KEY_TABS], { tabs: [{ bot: "cto", thread: "th9" }], active: "cto#th9" });
  // +: a new chat's tab, nothing sent yet.
  const plus = fakeCx();
  byId(t, "bot-new-chat-cto").handlers.on_click({}, plus);
  assert.equal(plus.stopped, 1, "+ doesn't also open the Home Chat");
  const tabs = host.shared[model.KEY_TABS];
  assert.equal(tabs.tabs.length, 2);
  assert.equal(tabs.tabs[1].thread, null);
  assert.equal(tabs.active, `cto#${tabs.tabs[1].draft}`);
  // The bot's own row opens its Home Chat.
  byId(t, "bot-cto").handlers.on_click({}, fakeCx());
  assert.equal(host.shared[model.KEY_TABS].active, "cto#th7");
});

test("chatRows: past the first few only unread or waiting chats show, with Show all", async () => {
  const many = { ...CTO, conversations: Array.from({ length: 9 }, (_, i) => conv(`th${i + 1}`, i ? "ask" : "direct", { from: "owner", at_ms: NOW - i * 1000, unread: i === 8 ? 2 : 0 })) };
  const list = model.chatsOf(many, {});
  const rows = chatRows((await import("herdr")).theme(), "cto", list, { now: NOW, onAll: () => {} }).map((r) => nodeOf(r).id);
  assert.deepEqual(rows, ["bot-chat-cto#th1", "bot-chat-cto#th2", "bot-chat-cto#th3", "bot-chat-cto#th4", "bot-chat-cto#th5", "bot-chat-cto#th9", "bot-chats-more-cto"]);
  assert.deepEqual(chatsFor({ chats: { bots: [many], titles: {} } }, "cto").length, 9);
  assert.equal(chatsFor({ chats: { bots: [many], titles: {} } }, "qa"), null);
});

async function windowOn(tabs) {
  host.shared[model.KEY_TABS] = tabs;
  host.props = { chats: true, overlay: "o9" };
  const w = new Bots();
  const cx = fakeCx();
  w.init(host.props, cx);
  await finish(cx);
  return { w: w.screen, cx, tree: () => nodeOf(draw(w, cx)) };
}

test("opening a chat shows its letters and marks the bot's unread letters read", async () => {
  const { tree } = await windowOn({ tabs: [{ bot: "cto", thread: "th9" }], active: "cto#th9" });
  const t = tree();
  for (const id of ["chat-tab-cto#th9", "chat-head", "chat-letter-m1", "chat-letter-m2", "chat-composer", "chat-attach", "chat-send"]) assert.ok(byId(t, id), id);
  const words = texts(t);
  assert.ok(words.includes("CTO") && words.includes("· Release plan") && words.includes("✓✓ answered"), words.join("|"));
  assert.deepEqual(calls("mail ack"), [["mail", "ack", "m2", "--json"]]);
});

test("a letter in a chat goes to that chat's address; a new chat's first letter opens it with --new and its title", async () => {
  const { w, cx } = await windowOn({ tabs: [{ bot: "cto", thread: "th9" }], active: "cto#th9" });
  w.draft.set_value("And 3+3?");
  w.submit(cx);
  await finish(cx);
  assert.deepEqual(calls("mail send"), [["mail", "send", "--json", "--", "bot:cto#th9", "And 3+3?"]]);
  assert.equal(w.draft.value(), "");

  newChat("cto");
  const draft = host.shared[model.KEY_TABS].active;
  w.tick(cx);
  await finish(cx);
  w.draft.set_value("Plan the release\nfor Friday");
  host.pickedFiles = ["/tmp/shot.png"];
  w.attach(cx);
  await finish(cx);
  w.submit(cx);
  await finish(cx);
  assert.deepEqual(calls("mail send").at(-1), ["mail", "send", "--new", "--label", "title=Plan the release", "--json", "--", "bot:cto", "Plan the release\nfor Friday\n\nAttached: /tmp/shot.png"]);
  const tabs = host.shared[model.KEY_TABS];
  assert.equal(tabs.active, "cto#th40", "the new chat's tab now shows its thread");
  assert.ok(!tabs.tabs.some((x) => `${x.bot}#${x.draft}` === draft));
  assert.deepEqual(tabs.tabs.map((x) => x.thread), ["th9", "th40"]);
});

test("two chats in tabs: a tab click switches the chat and keeps each one's draft; closing a tab shows its neighbour", async () => {
  const { w, cx, tree } = await windowOn({ tabs: [{ bot: "cto", thread: "th9" }, { bot: "cto", thread: "th12" }], active: "cto#th9" });
  w.draft.set_value("half a thought");
  byId(tree(), "chat-tab-cto#th12").handlers.on_click({}, cx);
  assert.equal(host.shared[model.KEY_TABS].active, "cto#th12");
  assert.equal(w.draft.value(), "");
  byId(tree(), "chat-tab-cto#th9").handlers.on_click({}, cx);
  assert.equal(w.draft.value(), "half a thought");
  await finish(cx);
  // th12 works: the stop button stands for send, and stops its terminal.
  byId(tree(), "chat-tab-cto#th12").handlers.on_click({}, cx);
  await finish(cx);
  const t = tree();
  assert.ok(byId(t, "chat-stop") && byId(t, "chat-working"), "working: stop and the working line");
  byId(t, "chat-stop").handlers.on_click({}, cx);
  await finish(cx);
  assert.deepEqual(calls("interrupt"), [["interrupt", "t21", "--json"]]);
  byId(tree(), "chat-tab-close-cto#th12").handlers.on_click({}, cx);
  assert.equal(host.shared[model.KEY_TABS].active, "cto#th9");
  byId(tree(), "chat-tab-close-cto#th9").handlers.on_click({}, cx);
  assert.deepEqual(host.closed, ["o9"], "the last tab closed closes the window");
});

const line = (o) => JSON.stringify(o);
const TRANSCRIPT = [
  line({ type: "user", uuid: "u0", timestamp: new Date(NOW - 299000).toISOString(), message: { content: '<qc conversation="bot:cto#th9" kind="ask">…</qc>' } }),
  line({ type: "assistant", uuid: "a1", timestamp: new Date(NOW - 290000).toISOString(), message: { content: [{ type: "tool_use", id: "x1", name: "Bash", input: { command: "git log -1" } }] } }),
  line({ type: "user", uuid: "u1", timestamp: new Date(NOW - 289000).toISOString(), message: { content: [{ type: "tool_result", tool_use_id: "x1", is_error: false }] } }),
  line({ type: "assistant", uuid: "a2", timestamp: new Date(NOW - 280000).toISOString(), message: { content: [{ type: "tool_use", id: "x2", name: "Read", input: { file_path: "/repo/README.md" } }] } }),
  line({ type: "user", uuid: "u2", timestamp: new Date(NOW - 279000).toISOString(), message: { content: [{ type: "tool_result", tool_use_id: "x2", is_error: true }] } }),
  line({ type: "assistant", uuid: "a3", timestamp: new Date(NOW - 200000).toISOString(), message: { content: [{ type: "tool_use", id: "x3", name: "Bash", input: { command: "qc mail reply m1 \"**4**\"" } }] } }),
  line({ type: "assistant", uuid: "a4", isSidechain: true, timestamp: new Date(NOW - 199000).toISOString(), message: { content: [{ type: "tool_use", id: "x4", name: "Bash", input: { command: "ls" } }] } }),
  line({ type: "assistant", uuid: "a5", timestamp: new Date(NOW - 100000).toISOString(), message: { content: [{ type: "tool_use", id: "x5", name: "Grep", input: { pattern: "TODO" } }] } }),
].join("\n");

test("the agent's steps from its transcript: folded between letters with Orca's sentence, its mail reply left out, unfolded on a click", async () => {
  // The bot's agents run in its folder; Claude keeps the transcript under its projects.
  const dir = join(host.home, ".claude", "projects", model.projectDir(CTO.dir));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "s1.jsonl"), TRANSCRIPT);
  writeFileSync(join(dir, "other.jsonl"), line({ type: "user", message: { content: "another chat" } }));
  const events = model.parseTranscript(TRANSCRIPT);
  assert.deepEqual(events.map((e) => e.id), ["x1", "x2", "x3", "x5"]);
  assert.deepEqual(events.map((e) => e.error), [false, true, false, false]);
  const feed = model.feedOf(model.lettersOf(MAIL_TH9, "bot:cto#th9", "th9"), events, { working: true });
  assert.deepEqual(feed.map((i) => i.type), ["letter", "steps", "letter", "steps"]);
  assert.equal(model.runSentence(feed[1].calls), "Ran 1 command and read 1 file");
  assert.equal(feed[3].live, true);
  assert.equal(model.runSentence(feed[3].calls, true), "Searching 1 time");
  assert.equal(model.runSentence([{ name: "Bash" }, { name: "Read" }, { name: "Edit" }, { name: "Bash" }]), "Ran 2 commands, read 1 file, and edited 1 file");

  const { cx, tree } = await windowOn({ tabs: [{ bot: "cto", thread: "th9" }], active: "cto#th9" });
  let t = tree();
  const head = byId(t, "chat-steps-x1-head");
  assert.ok(head, "the steps run is drawn");
  assert.ok(texts(head).includes("Ran 1 command and read 1 file") && texts(head).includes("1 failed"), texts(head).join("|"));
  assert.equal(byId(t, "chat-steps-x1-list"), null, "folded at first");
  head.handlers.on_click({}, cx);
  t = tree();
  const list = byId(t, "chat-steps-x1-list");
  assert.ok(list && texts(list).includes("git log -1") && texts(list).includes("/repo/README.md"), texts(list ?? {}).join("|"));
  assert.ok(!texts(t).some((w) => w.includes("qc mail reply")), "the reply is the letter, not a step");
});

test("a chat of a bot without core chats keeps the old sidebar; a core with them shows no Mail threads", () => {
  assert.equal(model.tabsOf({ tabs: [{ bot: "cto" }, { bot: "cto", thread: "th1" }, { bot: "cto", thread: "th1" }], active: "x" }).tabs.length, 1);
  assert.deepEqual(model.withoutTab({ tabs: [{ bot: "a", thread: "t1" }, { bot: "a", thread: "t2" }, { bot: "a", thread: "t3" }], active: "a#t2" }, "a#t2").active, "a#t3");
  assert.deepEqual(model.splitAttachments("hi\n\nAttached: /a b.png\nAttached: /c.txt"), { text: "hi", files: ["/a b.png", "/c.txt"] });
  assert.equal(model.withAttachments("", ["/x.png"]), "Attached: /x.png");
  assert.deepEqual(model.unreadIds(MAIL_TH9.messages), ["m2"]);
  openChat("cto", "th9");
  openChat("cto", "th9");
  assert.equal(host.shared[model.KEY_TABS].tabs.length, 1, "a chat opens once");
});

test("a bot without a Home Chat: its row opens one, and the first letter goes to bot:<id> (no --new), opening its direct conversation", async () => {
  const bare = { ...CTO, conversations: [] };
  core({ bots: ok({ bots: [bare] }), "mail send": ok({ id: "m60", thread: "th70", state: "queued" }) });
  host.props = { place: "left" };
  const view = new Bots();
  view.init(host.props, fakeCx());
  for (let i = 0; i < 20 && !view.chats?.bots; i += 1) await new Promise((r) => setTimeout(r, 5));
  view.openChatOf("cto", null);
  const tab = host.shared[model.KEY_TABS].tabs.at(-1);
  assert.equal(tab.home, true);
  const { w, cx, tree } = await windowOn(host.shared[model.KEY_TABS]);
  assert.ok(texts(tree()).includes("· Home Chat"));
  w.draft.set_value("Hi");
  w.submit(cx);
  await finish(cx);
  assert.deepEqual(calls("mail send").at(-1), ["mail", "send", "--json", "--", "bot:cto", "Hi"]);
  assert.equal(host.shared[model.KEY_TABS].active, "cto#th70");
});

test("a picture sent with a letter shows in the chat: copied into the app's folder, at its proportions", async () => {
  const pic = join(host.home, "shot.png");
  // A 4 × 2 PNG.
  writeFileSync(pic, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAYAAAB/qH1jAAAAEElEQVR42mNk+M9QzwAEABcCAf8cCUMrAAAAAElFTkSuQmCC", "base64"));
  const mail = { messages: [{ id: "m9", thread: "th9", from: "owner", to: "bot:cto#th9", text: `Look\n\nAttached: ${pic}\nAttached: /tmp/notes.txt`, state: "delivered", created_ms: NOW - 1000 }], threads: [] };
  core({ "mail ls --conversation bot:cto#th9": ok(mail) });
  const { tree } = await windowOn({ tabs: [{ bot: "cto", thread: "th9" }], active: "cto#th9" });
  const t = tree();
  const shown = byId(t, "chat-letter-m9-files-0");
  assert.ok(shown, "the picture");
  assert.ok(shown.calls.some(([k, a]) => k === "w" && a[0] === 4) && shown.calls.some(([k, a]) => k === "h" && a[0] === 2), JSON.stringify(shown.calls));
  const { fit } = await import("../../../defaults/mods/bots/chats/core.js");
  assert.deepEqual(fit({ w: 1280, h: 820 }), { w: 320, h: 205 }, "a big one shrinks, its proportions kept");
  assert.ok(texts(byId(t, "chat-letter-m9-files-1")).includes("notes.txt"), "another file is a chip");
  assert.deepEqual(texts(byId(t, "chat-letter-m9")).filter((w) => w.includes("Attached")), [], "the Attached lines aren't text");
});


// ---------------------------------------------------------------- review, round 1

const failed = (kind, message) => ({ code: 1, stdout: "", stderr: JSON.stringify({ error: { kind, message } }) });
const ENDED = { id: "m3", thread: "th9", from: "mail", to: "owner", text: "bot:cto#th9 ended its turn without answering m1", state: "delivered", created_ms: NOW - 100000 };

test("the core's notice that the bot ended its turn unanswered is unread too: opening the chat acks it, and it shows as a note, not a bubble", async () => {
  assert.deepEqual(model.unreadIds([...MAIL_TH9.messages, ENDED]), ["m2", "m3"]);
  assert.deepEqual(model.noticeOf(ENDED.text, "CTO"), { kind: "unanswered", text: "CTO ended its turn without answering", about: "m1" });
  core({ "mail ls --conversation bot:cto#th9": ok({ messages: [...MAIL_TH9.messages, ENDED], threads: [] }) });
  const { tree } = await windowOn({ tabs: [{ bot: "cto", thread: "th9" }], active: "cto#th9" });
  assert.deepEqual(calls("mail ack"), [["mail", "ack", "m2", "m3", "--json"]]);
  const t = tree();
  const note = byId(t, "chat-letter-m3-notice");
  assert.ok(note && texts(note).includes("CTO ended its turn without answering"), texts(byId(t, "chat-letter-m3") ?? {}).join("|"));
  assert.equal(byId(t, "chat-letter-m3-mark"), null, "no bubble with a mark");
  assert.equal(byId(t, "chat-letter-m3-text"), null, "no markdown bubble");
});

test("an ack the core refuses is tried again on the next look, and said in the window; an ack that went through isn't sent again", async () => {
  let n = 0;
  core({ "mail ack": () => (++n === 1 ? failed("busy", "the mail book is busy") : ok({ messages: [] })) });
  const { w, cx, tree } = await windowOn({ tabs: [{ bot: "cto", thread: "th9" }], active: "cto#th9" });
  assert.equal(calls("mail ack").length, 1);
  assert.ok(texts(byId(tree(), "chat-error")).some((x) => x.includes("the mail book is busy")));
  await w.poll(cx);
  assert.equal(calls("mail ack").length, 2, "tried again");
  assert.equal(byId(tree(), "chat-error"), null);
  await w.poll(cx);
  assert.equal(calls("mail ack").length, 2, "acked once it went through");
});

test("a core that can't be read is said in the chat window and under the bots", async () => {
  core({ bots: failed("io", "no holder: holder did not start") });
  const { tree } = await windowOn({ tabs: [{ bot: "cto", thread: "th9" }], active: "cto#th9" });
  assert.ok(texts(byId(tree(), "chat-error")).some((x) => x.includes("no holder")), texts(tree()).join("|"));
  chatCore.forgetChats?.();
  host.props = { place: "left" };
  const view = new Bots();
  const cx = fakeCx();
  view.init(host.props, cx);
  for (let i = 0; i < 20 && !view.chats?.error; i += 1) await new Promise((r) => setTimeout(r, 5));
  view.core = [CTO];
  assert.ok(texts(byId(nodeOf(draw(view, cx)), "bot-chats-error")).some((x) => x.includes("no holder")));
});

test("the sidebar and the chat window share one read of the core; titles are read once; nothing is read while the app's window is hidden", async () => {
  host.props = { place: "left" };
  const view = new Bots();
  view.init(host.props, fakeCx());
  for (let i = 0; i < 20 && !view.chats?.bots; i += 1) await new Promise((r) => setTimeout(r, 5));
  // The list's own read of the bots' folders (`coreBots`) is another matter: count from here.
  const before = calls("bots").length;
  const { w, cx } = await windowOn({ tabs: [{ bot: "cto", thread: "th9" }], active: "cto#th9" });
  await w.poll(cx);
  assert.equal(calls("bots").length, before, "the sidebar's read serves the window");
  assert.equal(calls("mail ls --label").length, 1);
  await w.poll(cx, false, true);
  assert.equal(calls("bots").length, before + 1, "a fresh read after a letter");
  assert.equal(calls("mail ls --label").length, 1, "titles known: not read again");
  host.window.visible = false;
  await w.poll(cx, false, true);
  w.tick(cx);
  await finish(cx);
  assert.equal(calls("bots").length, before + 1, "hidden: nothing read");
});

test("the transcript is looked for when a letter comes or the status changes, not on every look; found through a link to the bot's folder", async () => {
  // The bot's folder is a link; Claude Code names the project after the real folder.
  const real = realpathSync(mkdtempSync(join(tmpdir(), "chats-real-")));
  const link = join(mkdtempSync(join(tmpdir(), "chats-link-")), "cto");
  symlinkSync(real, link);
  const bot = { ...CTO, dir: link };
  const dir = join(host.home, ".claude", "projects", model.projectDir(real));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "other.jsonl"), `${line({ type: "user", uuid: "o1", message: { content: "another chat" } })}\n`);
  const at = new Date(NOW) / 1000;
  utimesSync(join(dir, "other.jsonl"), at, at);
  let mail = MAIL_TH9;
  core({ bots: () => ok({ bots: [bot] }), "mail ls --conversation bot:cto#th9": () => ok(mail) });
  const { w, cx } = await windowOn({ tabs: [{ bot: "cto", thread: "th9" }], active: "cto#th9" });
  const greps = () => host.execs.filter(([c]) => c === "grep").length;
  assert.equal(greps(), 1);
  await w.poll(cx);
  await w.poll(cx);
  assert.equal(greps(), 1, "not found: not looked for again on every look");
  // The bot answers: a letter, and its transcript now.
  writeFileSync(join(dir, "s1.jsonl"), `${TRANSCRIPT}\n`);
  utimesSync(join(dir, "s1.jsonl"), at, at);
  mail = { ...MAIL_TH9, messages: [...MAIL_TH9.messages, { id: "m4", thread: "th9", from: "bot:cto#th9", to: "owner", text: "more", state: "read", created_ms: NOW - 50000 }] };
  await w.poll(cx);
  assert.equal(greps(), 2, "a new letter: looked for again");
  assert.deepEqual(w.stateOf("cto#th9").events.map((e) => e.id), ["x1", "x2", "x3", "x5"], "found under the real folder's name");
  assert.deepEqual(chatCore.botCwds({ dir: "/b/cto" }, { fields: { cwd: "work" } }), ["/b/cto/work", "/b/cto"], "a relative cwd is the bot folder's");
});

test("a transcript is read once, then only what is written to it after", async () => {
  const dir = join(host.home, ".claude", "projects", model.projectDir(CTO.dir));
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "s1.jsonl");
  writeFileSync(file, `${TRANSCRIPT}\n`);
  const { w, cx } = await windowOn({ tabs: [{ bot: "cto", thread: "th9" }], active: "cto#th9" });
  const tails = () => host.execs.filter(([c, a]) => c === "sh" && String(a[1]).startsWith("tail -c"));
  assert.equal(tails().length, 1);
  assert.equal(w.stateOf("cto#th9").events.length, 4);
  await w.poll(cx);
  assert.equal(tails().length, 1, "nothing new: not read again");
  const size = statSync(file).size;
  appendFileSync(file, `${line({ type: "assistant", uuid: "a6", timestamp: new Date(NOW - 50000).toISOString(), message: { content: [{ type: "tool_use", id: "x6", name: "Edit", input: { file_path: "/repo/a.js" } }] } })}\n`);
  await w.poll(cx);
  assert.equal(tails().length, 2);
  assert.equal(tails()[1][1][4], String(size + 1), "read from where the last read ended");
  assert.deepEqual(w.stateOf("cto#th9").events.map((e) => e.id), ["x1", "x2", "x3", "x5", "x6"]);
  // A line still being written is read again whole next time.
  assert.deepEqual(model.wholeLines('{"a":1}\n{"b":', 10, 13), { text: '{"a":1}\n', offset: 18 });
  assert.equal(model.utf8Length("я→😀"), 2 + 3 + 4);
  assert.deepEqual(model.readPlan(null, 10 * 1024 * 1024, 4 * 1024 * 1024), { from: 6 * 1024 * 1024, length: 4 * 1024 * 1024, fresh: true });
  assert.equal(model.readPlan({ offset: 10 }, 10, 100), null);
});

test("a picture's size is its pixels, not a JPEG's density", () => {
  assert.deepEqual(chatCore.sizeOf("JPEG image data, JFIF standard 1.01, resolution (DPI), density 72x72, segment length 16, baseline, precision 8, 640x480, components 3"), { w: 640, h: 480 });
  assert.deepEqual(chatCore.sizeOf("/x/a.jpg\n  pixelWidth: 1600\n  pixelHeight: 1200\n"), { w: 1600, h: 1200 });
  assert.deepEqual(chatCore.sizeOf("PNG image data, 1280 x 820, 8-bit/color RGBA, non-interlaced"), { w: 1280, h: 820 });
  assert.equal(chatCore.sizeOf("ASCII text"), null);
});

test("what is typed and attached stays with its tab when the window closes, and comes back when it opens", async () => {
  const first = await windowOn({ tabs: [{ bot: "cto", thread: "th9" }], active: "cto#th9" });
  first.w.draft.type("half a thought", first.cx);
  host.pickedFiles = ["/tmp/notes.txt"];
  first.w.attach(first.cx);
  await finish(first.cx);
  first.w.close();
  assert.deepEqual(host.shared[model.KEY_TABS].tabs[0], { bot: "cto", thread: "th9", text: "half a thought", files: ["/tmp/notes.txt"] });
  const again = await windowOn(host.shared[model.KEY_TABS]);
  assert.equal(again.w.draft.value(), "half a thought");
  assert.deepEqual(again.w.attached, ["/tmp/notes.txt"]);
  assert.ok(byId(again.tree(), "chat-attached-0"));
});

test("a letter sent from a new chat's tab empties that tab, not the one picked while it went, and doesn't pull it to the front", async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  core({ "mail send": () => gate.then(() => ok({ id: "m50", thread: "th40", state: "queued" })) });
  const { w, cx, tree } = await windowOn({ tabs: [{ bot: "cto", thread: "th9" }, { bot: "cto", thread: null, draft: "d1" }], active: "cto#d1" });
  w.draft.set_value("Plan the release");
  w.submit(cx);
  byId(tree(), "chat-tab-cto#th9").handlers.on_click({}, cx);
  w.draft.type("about th9", cx);
  release();
  await finish(cx);
  const tabs = host.shared[model.KEY_TABS];
  assert.equal(tabs.active, "cto#th9", "the tab picked meanwhile stays in front");
  assert.equal(w.draft.value(), "about th9", "its text stays");
  assert.deepEqual(tabs.tabs.map((x) => x.thread), ["th9", "th40"]);
  assert.equal(tabs.tabs[1].text, undefined, "the sent tab is empty");
  assert.equal(w.shownKey, "cto#th9");
});

test("a codex or agy bot's chat says its steps are in its terminal, and reads no transcript", async () => {
  core({ bots: ok({ bots: [{ ...CTO, agent: "codex" }] }) });
  const { tree } = await windowOn({ tabs: [{ bot: "cto", thread: "th9" }], active: "cto#th9" });
  const note = byId(tree(), "chat-steps-elsewhere");
  assert.ok(note && texts(note).some((x) => x.includes("in its terminal")));
  assert.equal(host.execs.filter(([c]) => c === "grep").length, 0);
});

/** The pictures drawn in a node: image() paths. */
function images(node, out = []) {
  if (!node || typeof node !== "object") return out;
  if (node.kind === "image") out.push(node.args[0]);
  for (const a of node.args ?? []) if (a && typeof a === "object") images(a, out);
  for (const [, args] of node.calls ?? []) for (const a of args.flat()) if (a && typeof a === "object") images(a, out);
  return out;
}

test("the bot's avatar shows in the chat as in the sidebar: its tabs, its head, its letters and a new chat's first screen", async () => {
  const bf = await import("../../../defaults/mods/bots/lib/botfiles.js");
  const root = join(host.home, "bots");
  mkdirSync(join(root, "cto"), { recursive: true });
  writeFileSync(join(root, "cto/bot.md"), "---\nname: CTO\ncommand: claude\n---\nYou are the CTO.\n");
  writeFileSync(join(root, "cto/avatar.png"), "png");
  bf.resetRoot(root);
  try {
    const { tree } = await windowOn({ tabs: [{ bot: "cto", thread: "th9" }, { bot: "cto", thread: null, draft: "new-1" }], active: "cto#th9" });
    let t = tree();
    const face = images(byId(t, "chat-head"))[0];
    assert.match(face ?? "", /^\.bots\/avatars\/cto-\d+-3\.png$/, "the head draws the avatar");
    assert.deepEqual(images(byId(t, "chat-tab-cto#th9")), [face], "the chat's tab");
    assert.deepEqual(images(byId(t, "chat-tab-cto#new-1")), [face], "a new chat's tab");
    assert.deepEqual(images(byId(t, "chat-letter-m2")), [face], "the bot's letter");
    assert.ok(!texts(byId(t, "chat-head")).includes("C"), "no initials beside it");
    // The same copy the sidebar draws.
    const sidebar = new Map();
    await bf.refreshAvatars(sidebar, await bf.listFolders(root));
    assert.equal(sidebar.get("cto").path, face);

    host.shared[model.KEY_TABS] = { tabs: [{ bot: "cto", thread: null, draft: "new-1" }], active: "cto#new-1" };
    t = tree();
    assert.deepEqual(images(byId(t, "chat-empty")), [face], "a new chat's first screen");
  } finally {
    bf.resetRoot();
  }
});

test("a bot without a picture keeps its initials in the chat", async () => {
  const { tree } = await windowOn({ tabs: [{ bot: "cto", thread: "th9" }], active: "cto#th9" });
  const t = tree();
  assert.deepEqual(images(t), []);
  assert.ok(texts(byId(t, "chat-head")).includes("CT"), texts(byId(t, "chat-head")).join("|"));
});

// The owner's ask, the bot's agent answering by mail, then saying on its screen what it did
// (and, typed the same letter again, that it already answered): only the letter is the bot's answer.
const NOISY = [
  line({ type: "assistant", uuid: "n1", timestamp: new Date(NOW - 290000).toISOString(), message: { content: [{ type: "tool_use", id: "y1", name: "Bash", input: { command: "qc mail ls --thread th9" } }] } }),
  line({ type: "user", uuid: "n2", timestamp: new Date(NOW - 289000).toISOString(), message: { content: [{ type: "tool_result", tool_use_id: "y1" }] } }),
  line({ type: "assistant", uuid: "n3", timestamp: new Date(NOW - 121000).toISOString(), message: { content: [{ type: "tool_use", id: "y2", name: "Bash", input: { command: "qc mail reply m1 \"**4**\"" } }] } }),
  line({ type: "assistant", uuid: "n4", timestamp: new Date(NOW - 119000).toISOString(), message: { content: [{ type: "text", text: "4, answered in thread th9 (message m2, delivered)." }] } }),
  line({ type: "user", uuid: "n5", timestamp: new Date(NOW - 118000).toISOString(), message: { content: '<qc mail="m1" from="owner" thread="th9">What is 2+2?</qc>' } }),
  line({ type: "assistant", uuid: "n6", timestamp: new Date(NOW - 116000).toISOString(), message: { content: [{ type: "text", text: "I already answered m1 (m2); this one came again." }] } }),
].join("\n");

test("what the agent wrote on its screen is no bubble: it folds behind the turn's bar, and unfolds on a click", async () => {
  const feed = model.feedOf(model.lettersOf(MAIL_TH9, "bot:cto#th9", "th9"), model.parseTranscript(NOISY));
  assert.deepEqual(feed.map((i) => i.type), ["letter", "steps", "letter", "steps"]);
  assert.equal(model.runTitle(feed[3]), "Worked for 4s", "from the bot's letter to its last word");
  assert.equal(model.runTitle(feed[3], true), "Working…");
  assert.equal(model.duration(185000), "3m 5s");

  const dir = join(host.home, ".claude", "projects", model.projectDir(CTO.dir));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "s1.jsonl"), `${NOISY}\n`);
  const { cx, tree } = await windowOn({ tabs: [{ bot: "cto", thread: "th9" }], active: "cto#th9" });
  let t = tree();
  const said = (w) => w.includes("answered in thread th9") || w.includes("came again");
  assert.ok(!texts(t).some(said), `folded: ${texts(t).join("|")}`);
  const markdown = (n, out = []) => {
    if (!n || typeof n !== "object") return out;
    if (n.kind === "TextView") out.push(n.args[1]);
    for (const [, args] of n.calls ?? []) for (const a of args.flat()) markdown(a, out);
    return out;
  };
  assert.deepEqual(markdown(byId(t, "chat-letter-m2")), ["**4**"], "the bot's bubble is its letter only");
  const key = model.runKey(feed[3]);
  const head = byId(t, `chat-steps-${key}-head`);
  assert.ok(head && texts(head).includes("Worked for 4s"), texts(head ?? {}).join("|"));
  head.handlers.on_click({}, cx);
  t = tree();
  const list = byId(t, `chat-steps-${key}-list`);
  assert.ok(list && texts(list).some(said), texts(list ?? {}).join("|"));
  assert.ok(!texts(byId(t, "chat-letter-m2")).some(said), "never in the bot's letter");
});
