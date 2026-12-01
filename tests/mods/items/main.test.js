// The items mod's bar and window against a small items core (stubs/core.mjs).
// Numbers (M2…M12) are the tests of quoterm-core docs/plans/agent-items.md §7.3.
process.env.TZ = "UTC";
import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { byId, command, draw, fakeCx, host, nodeOf, resetHost, settle, texts } from "./stubs/host.mjs";
import { AGENT_T7, itemsCore } from "./stubs/core.mjs";

const T0 = Date.UTC(2026, 10, 30, 9, 0, 0);
let clock = T0;
Date.now = () => clock;
const { default: Items, BAR_POLL_MS, WINDOW_POLL_MS, CHANGED } = await import("../../../defaults/mods/items/main.js");

function fresh() {
  resetHost();
  clock = T0;
  const core = itemsCore({ now: () => (clock += 1000) });
  host.hc = core.hc;
  return core;
}

async function start(props = null) {
  host.props = props;
  const cx = fakeCx();
  const view = new Items();
  view.init(props, cx);
  await settle(cx);
  return { view, cx, draw: () => nodeOf(draw(view, cx)) };
}
const poll = async ({ view, cx }) => { view.poll(cx); await settle(cx); };
const click = async (s, id) => {
  const el = byId(s.draw(), id);
  assert.ok(el, `${id} is drawn`);
  assert.ok(el.handlers.on_click, `${id} can be clicked`);
  el.handlers.on_click(null, s.cx);
  await settle(s.cx);
};
/** The item commands the mod ran, without the polls. */
const writes = () => host.hcs.filter((a) => !["ls", "show"].includes(a[1]));

/** One item in needs-you with one question with two options, the window open on it. */
async function asked(core, questions = [{ prompt: "Merge without the review?", options: ["Merge now", { label: "Wait for Monday", detail: "reviewer is back Monday" }], recommended: 2 }]) {
  core.add({ title: "Release 1.4", status: "in-progress" });
  core.agentAsk("i1", questions, { context: "Reviewer is out until Monday." });
  const w = await start({ overlay: "mod-items", item: "i1" });
  return w;
}

test("M2: the bar counts what needs the person, announces only new questions and opens the one item from a notification", async () => {
  const core = fresh();
  core.add({ title: "Old", status: "in-progress" });
  core.agentAsk("i1", [{ prompt: "Old question?" }]);
  const bar = await start();
  assert.deepEqual(host.notes, [], "the first look is silent");
  assert.ok(texts(bar.draw()).includes("1"), "one needs you");
  assert.equal(byId(bar.draw(), "items-button").calls.find(([k]) => k === "tooltip")[1][0], "Items: 1 needs you");

  core.add({ title: "Release 1.4", status: "in-progress" });
  core.agentAsk("i2", [{ prompt: "Merge without the review?", options: ["Merge now", "Wait"] }]);
  await poll(bar);
  assert.deepEqual(host.notes, [{ title: "release needs you", body: "Merge without the review?", level: "info", action: { name: "items.open-i2" } }]);
  await poll(bar);
  assert.equal(host.notes.length, 1, "announced once");
  assert.equal(setBadgeCalls(), 0, "the Dock is the mail's: no badge from items");
});
const setBadgeCalls = () => host.badges.length;

test("M2: an answer that came back is announced as a warning", async () => {
  const core = fresh();
  core.add({ title: "Release 1.4", status: "in-progress" });
  const bar = await start();
  core.items.get("i1").returned = true;
  await poll(bar);
  assert.deepEqual(host.notes.map((n) => [n.title, n.level, n.action.name]), [["Your answer came back: t7 is gone", "warning", "items.open-i1"]]);
});

test("M3: a click on an option of the only question answers at once, without --expected-version", async () => {
  const core = fresh();
  const w = await asked(core);
  // The agent comments between the window's look and the click: the answer still goes.
  core.agentComment("i1", "still waiting on CI");
  await click(w, "items-opt-q1-2");
  assert.deepEqual(writes(), [["item", "answer", "i1", "--question", "q1", "--pick", "2", "--json"]]);
  assert.equal(core.items.get("i1").status, "in-progress", "the last open question answered: back in progress");
  assert.equal(core.mails.length, 1, "one letter to the agent");
  assert.equal(w.view.note, null);
  assert.equal(byId(w.draw(), "items-questions"), null, "no open question left to show");
});

test("M4: with three questions a pick doesn't send; Send answers (2/3) sends one call with two groups", async () => {
  const core = fresh();
  const w = await asked(core, [
    { prompt: "Merge without the review?", options: ["Merge now", "Wait"] },
    { prompt: "Tag as 1.4 or 1.4.0?", options: ["1.4", "1.4.0"], recommended: 1 },
    { prompt: "Anything to add to the notes?" },
  ]);
  await click(w, "items-opt-q1-1");
  await click(w, "items-opt-q2-1");
  assert.deepEqual(writes(), [], "picking sends nothing");
  assert.ok(texts(w.draw()).includes("Send answers (2/3)"));
  await click(w, "items-send-answers");
  assert.deepEqual(writes(), [["item", "answer", "i1", "--question", "q1", "--pick", "1", "--question", "q2", "--pick", "1", "--json"]]);
  assert.equal(core.mails.length, 1, "one answer, one letter");
  assert.equal(core.items.get("i1").status, "needs-you", "q3 still open");
  // q3 has no options: its field is there at once.
  assert.ok(byId(w.draw(), "items-own-field-q3"), "a question without options shows its field");
  w.view.own.get("q3").set_value("Mention the macOS fix");
  await click(w, "items-send-answers");
  assert.deepEqual(writes().at(-1), ["item", "answer", "i1", "--question", "q3", "--text", "Mention the macOS fix", "--json"]);
  assert.equal(core.items.get("i1").status, "in-progress");
});

test("M5: an own answer starting with - goes as --text=-…", async () => {
  const core = fresh();
  const w = await asked(core);
  await click(w, "items-own-q1");
  w.view.own.get("q1").set_value("-v, and only after CI on macOS");
  await click(w, "items-send-answers");
  assert.deepEqual(writes(), [["item", "answer", "i1", "--question", "q1", "--text=-v, and only after CI on macOS", "--json"]]);
});

test("M6: a comment that met a conflict and isn't there goes again on the new version, without a conflict screen", async () => {
  const core = fresh();
  core.add({ title: "Release 1.4", status: "in-progress" });
  const w = await start({ overlay: "mod-items", item: "i1" });
  core.agentComment("i1", "an agent's comment after the window looked");
  w.view.draft.set_value("use the staging DB");
  w.view.comment(w.cx);
  await settle(w.cx);
  const sent = writes();
  assert.deepEqual(sent.map((a) => a.slice(1, 3).concat(a.slice(-2))), [["comment", "i1", "1", "--json"], ["comment", "i1", "2", "--json"]]);
  assert.deepEqual(sent[0].slice(3, 5), ["--text", "use the staging DB"]);
  assert.equal(core.items.get("i1").events.filter((e) => e.by === "owner").length, 1, "one comment written");
  assert.equal(w.view.note, null, "no conflict screen");
  assert.equal(w.view.draft.value(), "", "sent: the draft is cleared");
});

/** A core whose answer to the first `comment` is lost after it wrote, and that
 *  then misses `misses` more calls (restarting). */
function losing(core, misses) {
  let lost = true;
  host.hc = async (args) => {
    if (!lost && misses > 0) { misses -= 1; return { code: 5, stdout: "", stderr: '{"error":{"kind":"unavailable","message":"the core is restarting"}}' }; }
    const r = await core.hc(args);
    if (lost && args[1] === "comment") { lost = false; return { code: 5, stdout: "", stderr: '{"error":{"kind":"unavailable","message":"lost"}}' }; }
    return r;
  };
}

test("M6: a comment whose answer was lost goes again from the same version and is found, not written twice", async () => {
  const core = fresh();
  core.add({ title: "Release 1.4", status: "in-progress" });
  const w = await start({ overlay: "mod-items", item: "i1" });
  losing(core, 1);
  w.view.draft.set_value("use the staging DB");
  w.view.comment(w.cx);
  await settle(w.cx);
  assert.match(w.view.note, /lost/, "the lost answer is said");
  assert.equal(w.view.draft.value(), "use the staging DB", "the draft stays");
  // The person sends again.
  w.view.comment(w.cx);
  await settle(w.cx);
  const tries = writes().filter((a) => a[1] === "comment");
  assert.deepEqual(tries.map((a) => a.at(-2)), ["1", "1"], "the repeat goes from the version first sent");
  assert.ok(host.hcs.some((a) => a[1] === "show" && a.includes("--after") && a.includes("e1")), "after the conflict, read after what was shown");
  assert.equal(core.items.get("i1").events.filter((e) => e.kind === "comment").length, 1, "no duplicate comment");
  assert.equal(w.view.note, null);
  assert.equal(w.view.draft.value(), "");
});

test("M6: a write whose answer was lost is found on the next read of the card, and its draft goes", async () => {
  const core = fresh();
  core.add({ title: "Release 1.4", status: "in-progress" });
  const w = await start({ overlay: "mod-items", item: "i1" });
  losing(core, 0);
  w.view.draft.set_value("use the staging DB");
  w.view.comment(w.cx);
  await settle(w.cx);
  await poll(w);
  assert.equal(w.view.draft.value(), "", "the comment is in the feed: done");
  assert.equal(w.view.note, null);
  assert.equal(writes().filter((a) => a[1] === "comment").length, 1);
});

test("M6: Done and Cancel without their own write say the item changed and keep the reason", async () => {
  const core = fresh();
  core.add({ title: "Release 1.4", status: "in-progress" });
  const w = await start({ overlay: "mod-items", item: "i1" });
  await click(w, "items-cancel");
  w.view.reason.set_value("Not needed");
  core.agentComment("i1", "stop, I'm half way");
  await click(w, "items-dialog-go");
  assert.equal(w.view.note, CHANGED);
  assert.equal(w.view.reason.value(), "Not needed", "the reason stays");
  assert.ok(w.view.dialog, "the dialog stays to decide again");
  assert.equal(core.items.get("i1").status, "in-progress", "nothing was cancelled");
  assert.equal(w.view.item().version, 2, "the card was read again");
  // Decided again on the new version: it goes.
  await click(w, "items-dialog-go");
  assert.equal(core.items.get("i1").status, "cancelled");
  assert.deepEqual(writes().at(-1), ["item", "cancel", "i1", "--reason", "Not needed", "--expected-version", "2", "--json"]);
});

test("M6: an older owner comment with the same words is not the window's own write", async () => {
  const core = fresh();
  core.add({ title: "Release 1.4", status: "in-progress" });
  const it = core.items.get("i1");
  // The owner said it once already, long ago.
  core.hc(["item", "comment", "i1", "--text", "ping", "--json"]);
  const w = await start({ overlay: "mod-items", item: "i1" });
  core.agentComment("i1", "pong");
  w.view.draft.set_value("ping");
  w.view.comment(w.cx);
  await settle(w.cx);
  assert.equal(it.events.filter((e) => e.by === "owner" && e.kind === "comment").length, 2, "sent again on the new version");
});

test("M7: an agent that is gone: options and own answer can't be used; finished from the core is shown as is", async () => {
  const core = fresh();
  const w = await asked(core);
  core.agentGone("i1");
  await poll(w);
  w.view.loadCard(w.cx);
  await settle(w.cx);
  const tree = w.draw();
  assert.equal(byId(tree, "items-opt-q1-1").handlers.on_click, undefined, "the options don't click");
  assert.equal(byId(tree, "items-own-q1").handlers.on_click, undefined);
  assert.ok(texts(tree).some((s) => s.startsWith("release is gone: nothing can reach it")));
  // The window still thought it live (an old look): the core's refusal is shown as it said it.
  core.items.get("i1").agent.live = true;
  await poll(w); w.view.loadCard(w.cx); await settle(w.cx);
  core.agentGone("i1");
  await click(w, "items-opt-q1-1");
  assert.match(w.view.note, /^t7 has finished: the answer would reach nobody/);
});

test("M10: a core without items: the bar shows nothing, the window says so", async () => {
  const core = fresh();
  core.unsupported = true;
  const bar = await start();
  assert.equal(byId(bar.draw(), "items-button"), null);
  const w = await start({ overlay: "mod-items" });
  assert.ok(texts(w.draw()).includes("This core has no items."));
});

test("an empty window says who adds items, without a command line", async () => {
  fresh();
  const w = await start({ overlay: "mod-items" });
  const words = texts(w.draw()).join("\n");
  assert.ok(words.includes("No items yet. Your bots add them, or add one from a bot's card."), words);
  for (const cli of ["qc", "hc", "item add"]) assert.ok(!words.includes(cli), `no "${cli}" in the empty window`);
});

test("M11: a notification's items.open-i2 opens the window on that item; an open window switches itself", async () => {
  const core = fresh();
  core.add({ title: "One", status: "in-progress" });
  core.add({ title: "Two", status: "in-progress" });
  await start();
  await command("open-i2");
  assert.deepEqual(host.runs, [["mod.open", { name: "items" }]]);
  assert.deepEqual(host.shared["quoterm.items.show"], { item: "i2", taken: false });
  const w = await start({ overlay: "mod-items" });
  assert.equal(w.view.selected, "i2");
  assert.equal(host.shared["quoterm.items.show"].taken, true, "taken once");
  w.view.draft.set_value("half a comment");
  await command("open-i1");
  await settle(w.cx);
  assert.equal(host.runs.length, 1, "no second window, no toggle");
  assert.equal(w.view.selected, "i1");
  assert.equal(w.view.draft.value(), "");
  await command("open-i2");
  await settle(w.cx);
  assert.equal(w.view.draft.value(), "half a comment", "each item keeps its draft");
  assert.ok(texts(w.draw()).includes("Two"));
});

test("M11: the bar's button opens the one item that needs the person, else the list", async () => {
  const core = fresh();
  core.add({ title: "One", status: "in-progress" });
  core.agentAsk("i1", [{ prompt: "Go?" }]);
  const bar = await start();
  await click(bar, "items-button");
  assert.deepEqual(host.runs.at(-1), ["items.open-i1", undefined]);
  core.add({ title: "Two", status: "in-progress" });
  core.agentAsk("i2", [{ prompt: "Go too?" }]);
  await poll(bar);
  await click(bar, "items-button");
  assert.deepEqual(host.runs.at(-1), ["items.open", undefined]);
});

test("M12: the bar looks every 4 s, the window every 1.5 s; the card is read again only when it changed", async () => {
  const core = fresh();
  core.add({ title: "Release 1.4", status: "in-progress" });
  const bar = await start();
  assert.deepEqual(bar.cx.timers.map(([ms]) => ms), [BAR_POLL_MS]);
  assert.equal(BAR_POLL_MS, 4000);
  const w = await start({ overlay: "mod-items", item: "i1" });
  assert.deepEqual(w.cx.timers.map(([ms]) => ms), [WINDOW_POLL_MS]);
  assert.equal(WINDOW_POLL_MS, 1500);
  const shows = () => host.hcs.filter((a) => a[1] === "show").length;
  const before = shows();
  await poll(w);
  await poll(w);
  assert.equal(shows(), before, "nothing changed: no show");
  core.agentComment("i1", "progress");
  await poll(w);
  assert.equal(shows(), before + 1, "a newer version: one show");
  core.items.get("i1").returned = true;
  await poll(w);
  assert.equal(shows(), before + 2, "returned turned: one show");
});

test("M12: while the person's letter can still change its mark the card is read on each look", async () => {
  const core = fresh();
  const w = await asked(core);
  await click(w, "items-opt-q1-1");
  const shows = () => host.hcs.filter((a) => a[1] === "show").length;
  const before = shows();
  await poll(w);
  assert.equal(shows(), before + 1, "queued: read again");
  core.mailState("m1", "read");
  await poll(w);
  const read = shows();
  await poll(w);
  assert.equal(shows(), read, "read: final, no more reads");
  assert.ok(texts(w.draw()).includes("✓✓ read"));
});

test("M12: a core restarting isn't an error until it misses twice in a row", async () => {
  const core = fresh();
  core.add({ title: "Release 1.4", status: "in-progress" });
  const bar = await start();
  core.unavailable = 1;
  await poll(bar);
  assert.equal(bar.view.error, null, "one miss: quiet");
  await poll(bar);
  core.unavailable = 2;
  await poll(bar);
  await poll(bar);
  assert.match(bar.view.error, /restarting/);
  assert.equal(byId(bar.draw(), "items-button").calls.find(([k]) => k === "tooltip")[1][0], "Items: the core is restarting (try again)");
  await poll(bar);
  assert.equal(bar.view.error, null, "back: the error goes");
});

test("the window marks what the person looked at, and a hidden window doesn't", async () => {
  const core = fresh();
  core.add({ title: "Release 1.4", status: "in-progress", agent: AGENT_T7 });
  host.window = { platform: "macos", visible: false, active: false };
  const w = await start({ overlay: "mod-items", item: "i1" });
  assert.equal(host.shared["quoterm.items.seen"], undefined);
  host.window = { platform: "macos", visible: true, active: true };
  await poll(w);
  assert.deepEqual(host.shared["quoterm.items.seen"], { i1: "e1" });
  assert.equal(w.view.sendKey, "⌘↩");
});

test("a url link opens with the platform's opener; Esc closes the dialog before the window", async () => {
  const core = fresh();
  core.add({ title: "Release 1.4", status: "in-progress" });
  core.items.get("i1").links.push({ kind: "url", ref: "https://github.com/q0tik/quoterm-core/pull/7", event: "e1" }, { kind: "text", ref: "PR #7", event: "e1" });
  host.window = { platform: "linux", visible: true, active: true };
  const w = await start({ overlay: "mod-items", item: "i1" });
  await click(w, "items-link-0");
  assert.deepEqual(host.execs, [["xdg-open", "https://github.com/q0tik/quoterm-core/pull/7"]]);
  assert.equal(byId(w.draw(), "items-link-1").handlers.on_click, undefined, "text links are only shown");
  await click(w, "items-done");
  w.view.key({ key: "escape" }, w.cx);
  assert.equal(w.view.dialog, null);
  assert.deepEqual(host.closed, []);
  w.view.key({ key: "escape" }, w.cx);
  assert.deepEqual(host.closed, ["mod-items"]);
});

test("Done sends the note with the version shown; the closed item leaves Needs you", async () => {
  const core = fresh();
  const w = await asked(core);
  await click(w, "items-done");
  w.view.reason.set_value("Merged Monday after review");
  await click(w, "items-dialog-go");
  assert.deepEqual(writes(), [["item", "done", "i1", "--note", "Merged Monday after review", "--expected-version", "3", "--json"]]);
  await poll(w);
  assert.equal(core.items.get("i1").status, "done");
  assert.equal(byId(w.draw(), "items-done"), null, "a closed item has no Done… or Cancel…");
  assert.ok(texts(w.draw()).includes("Nothing needs you."));
});

test("M12: a hidden window doesn't look; shown again, its next tick does; the bar looks either way", async () => {
  const core = fresh();
  core.add({ title: "Release 1.4", status: "in-progress" });
  const lists = () => host.hcs.filter((a) => a[1] === "ls").length;
  const tick = async (s) => { const [[, every]] = s.cx.timers; every(s.cx); await settle(s.cx); };
  const w = await start({ overlay: "mod-items", item: "i1" });
  const bar = await start();
  host.window = { platform: "macos", visible: false, active: false };
  const before = lists();
  await tick(w);
  await tick(w);
  assert.equal(lists(), before, "hidden: the window waits");
  core.agentComment("i1", "progress while hidden");
  await tick(w);
  assert.equal(host.hcs.filter((a) => a[1] === "show").length, 1, "nor reads the card");
  await tick(bar);
  assert.equal(lists(), before + 1, "the bar still counts");
  host.window = { platform: "macos", visible: true, active: true };
  await tick(w);
  assert.equal(lists(), before + 2, "shown again: it looks");
  assert.equal(w.view.item().version, 2, "and reads the card that changed");
});
