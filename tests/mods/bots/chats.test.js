// A bot's chats: the list under the bot in the sidebar (Home first, unread,
// waiting for you), the chat window in the center (tabs, feed with the agent's
// folded steps, composer), and what they ask of the core: a new chat, a letter,
// read on opening, stop. The core is canned; the transcript is a temporary file.
import "./stubs/hooks.mjs";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { byId, draw, fakeCx, finish, host, nodeOf, resetHost, texts } from "./stubs/host.mjs";

const model = await import("../../../defaults/mods/bots/chats/model.js");
const { ChatWindow, openChat, newChat } = await import("../../../defaults/mods/bots/chats/window.js");
const { chatRows, chatsFor } = await import("../../../defaults/mods/bots/chats/sidebar.js");
const { default: Bots } = await import("../../../defaults/mods/bots/main.js");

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

