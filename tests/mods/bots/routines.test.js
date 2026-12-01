// The card's Routines tab (stream A2, bots.md §6.1, §6.3, §6.4, §11.1, §11.3):
// the routine file's format kept on save, schedules in words, the last run's
// mark, the runs of its conversation, and the tab over real files in a
// temporary bot folder with the canned core of stubs/core.mjs.
import "./stubs/hooks.mjs";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { byId, fakeCx, finish, host, nodeOf, resetHost, texts } from "./stubs/host.mjs";
import { BOTS, ROUTINES, fakeHc } from "./stubs/core.mjs";

const herdr = await import("herdr");
const core = await import("../../../defaults/mods/bots/conversations/core.js");
const m = await import("../../../defaults/mods/bots/routines/model.js");
const files = await import("../../../defaults/mods/bots/routines/files.js");
const view = await import("../../../defaults/mods/bots/routines/view.js");
const { default: tab } = await import("../../../defaults/mods/bots/routines/tab.js");
const { tabById } = await import("../../../defaults/mods/bots/card/tabs.js");

const NOW = 1796100700000;
// The tab's own reads (after an action) take Date.now(): the clock stands at NOW, so a
// test that ticks NOW + POLL_MS later isn't behind them once the real date passes NOW.
const realNow = Date.now;
Date.now = () => NOW;
const AUDIT = `---
every: weekly mon 10:00
missed: once
fresh: yes
notify: attention
enabled: yes
on: item-idle
---
Проведи еженедельный аудит процесса: что застряло, что закрыто, что повторяется.
Итог — в ответ на это письмо.
`;
const ok = (v) => ({ code: 0, stdout: JSON.stringify(v), stderr: "" });
const RUNS = {
  messages: [
    { id: "m70", thread: "th20", from: "mail", to: "owner", text: "routine skipped (paused): the bot was paused at 10:00", state: "read", created_ms: 1794560400000 },
    { id: "m80", thread: "th20", from: "owner", to: "bot:cto#th20", text: "Проведи аудит", state: "answered", created_ms: 1795165200000 },
    { id: "m81", thread: "th20", from: "bot:cto#th20", to: "owner", text: "Застряли i12 и i14.\nПодробно…", state: "read", created_ms: 1795165800000 },
    { id: "m88", thread: "th20", from: "owner", to: "bot:cto#th20", text: "Проведи аудит", state: "delivered", created_ms: 1795770000000, owed_ms: 1795770300000, forgotten_ms: 1795770900000 },
    { id: "m84", thread: "th20", from: "mail", to: "owner", text: "routine skipped (missed): the Mac slept through 10:00", state: "read", created_ms: 1795300000000 },
    { id: "m89", thread: "th20", from: "mail", to: "owner", text: "routine failed: bot.md has no command", state: "delivered", created_ms: 1795780000000 },
  ],
};

function coreWith(over = {}) {
  host.hc = async (args) => {
    const a = args.join(" ");
    for (const [prefix, answer] of Object.entries(over)) if (a.startsWith(prefix)) return answer;
    return fakeHc(args);
  };
}

let dir, ctx, bot;
beforeEach(() => {
  resetHost();
  fakeHc.calls = [];
  core.forget();
  coreWith();
  dir = join(mkdtempSync(join(tmpdir(), "bots-routines-")), "cto");
  mkdirSync(join(dir, "routines"), { recursive: true });
  writeFileSync(join(dir, "routines/weekly-audit.md"), AUDIT);
  bot = { id: "cto", dir, fields: { name: "[CTO] Колямба" } };
  ctx = { t: herdr.theme(), state: {}, qc: herdr.qc, run: herdr.run, shared: herdr.shared, setShared: herdr.setShared, setNote() {}, reload() {}, open() {}, close() {} };
  view.init(bot, ctx);
});

const calls = () => host.hcs.map((a) => a.join(" "));
async function tick(now = NOW) {
  const cx = fakeCx();
  view.tick(bot, ctx, cx, now);
  await finish(cx);
}
const tree = () => nodeOf(view.render(bot, ctx, NOW));
async function click(id) {
  const node = byId(tree(), id);
  assert.ok(node, `${id} is drawn`);
  const cx = fakeCx();
  node.handlers.on_click({}, cx);
  await finish(cx);
  return cx;
}
const read = (name) => readFileSync(join(dir, `routines/${name}.md`), "utf8");

// ---------------------------------------------------------------- the file

test("a routine file: the §6.1 header and the text of each run", () => {
  const r = m.parseRoutine(AUDIT);
  assert.equal(r.error, null);
  assert.deepEqual(r.fields, { every: "weekly mon 10:00", missed: "once", fresh: "yes", notify: "attention", enabled: "yes", on: "item-idle" });
  assert.match(r.body, /^Проведи еженедельный аудит/);
  assert.match(r.body, /Итог — в ответ на это письмо\.$/);
});

test("a save changes only what was edited: order, unknown fields (on:) and the text kept", () => {
  const off = m.writeRoutine(AUDIT, { enabled: "no" });
  assert.equal(off, AUDIT.replace("enabled: yes", "enabled: no"));
  const once = m.writeRoutine(AUDIT, { every: null, once: "2026-12-12T10:00" }, "Проверь 12.12");
  assert.equal(once, "---\nmissed: once\nfresh: yes\nnotify: attention\nenabled: yes\non: item-idle\nonce: 2026-12-12T10:00\n---\nПроверь 12.12\n");
  assert.equal(m.writeRoutine(m.writeRoutine(AUDIT, {}), {}), m.writeRoutine(AUDIT, {}), "stable");
  assert.equal(m.parseRoutine(m.newRoutine()).error, null, "a new routine is valid as written");
});

test("what is surely wrong, and only that: the core judges schedules and dates", () => {
  assert.equal(m.check({}), "needs every:, once: or on: (when it runs)");
  assert.equal(m.check({ on: "forgotten" }), null, "an event alone is a routine (c3 routines.rs:163)");
  assert.match(m.check({ every: "daily", once: "2026-12-12" }), /both/);
  assert.equal(m.check({ every: "sometimes" }), null, "the core's to refuse, with its own words");
  assert.equal(m.check({ once: "tomorrow" }), null);
  assert.match(m.check({ every: "hourly", notify: "loud" }), /notify: is attention or always or never/);
  assert.equal(m.check({ every: "hourly" }, "  \n"), "the text is empty: it is the letter each run sends");
  assert.equal(m.parseRoutine("no header").error, "no header (--- … ---)");
  assert.equal(m.parseRoutine("---\nevery: hourly\n").error, "the header has no closing ---");
  assert.equal(m.parseRoutine("---\nevery: hourly\n---\n").error, "the text is empty: it is the letter each run sends");
  assert.equal(m.parseRoutine("---\non: forgotten\n---\nНапомни владельцу\n").error, null);
});

test("header keys keep their case, as the core reads them: Check: isn't check:", () => {
  const text = "---\nevery: hourly\nCheck: test -f /tmp/x\n---\nHi\n";
  const r = m.parseRoutine(text);
  assert.deepEqual(r.fields, { every: "hourly", Check: "test -f /tmp/x" });
  assert.equal(r.fields.check, undefined);
  assert.equal(m.writeRoutine(text, { enabled: "no" }), "---\nevery: hourly\nCheck: test -f /tmp/x\nenabled: no\n---\nHi\n");
});

test("schedules in words; day names in any case, cron with names, all left to the core", () => {
  assert.equal(m.human({ every: "hourly" }), "Every hour");
  assert.equal(m.human({ every: "daily 08:30" }), "Every day at 08:30");
  assert.equal(m.human({ every: "weekdays 09:00" }), "Weekdays at 09:00");
  assert.equal(m.human({ every: "weekly mon 10:00" }), "Every Monday at 10:00");
  assert.equal(m.human({ every: "weekly MON 10:00" }), "Every Monday at 10:00");
  assert.equal(m.human({ every: "0 9 * * mon-fri" }), "Cron 0 9 * * mon-fri");
  assert.equal(m.human({ once: "2026-12-12T10:00" }), "Once, 2026-12-12 10:00");
  assert.equal(m.human({ on: "forgotten" }), "When a letter to the bot is forgotten");
  for (const every of ["weekly MON 10:00", "0 9 * * mon-fri", "0 9 * JAN *"]) assert.equal(m.check({ every }), null, every);
});

test("the last run's mark (§11.3 last)", () => {
  assert.equal(m.lastMark(null).text, "Never ran");
  assert.equal(m.lastMark(ROUTINES.routines[0].last).text, "✓✓ answered");
  assert.equal(m.lastMark({ state: "delivered", owed: true }).text, "No answer");
  assert.equal(m.lastMark({ state: "delivered", skipped: "missed" }).text, "Skipped: missed while off");
  assert.equal(m.lastMark({ state: null, skipped: "paused" }).text, "Skipped: the bot was paused");
});

test("a run that could not start is a failure with its reason, not a skip and not a letter (last.failed)", () => {
  // The core's notice is the message; its state (delivered, unread) says nothing of the run.
  const failed = { message: "m95", at_ms: 1795780000000, state: "delivered", owed: false, skipped: null, failed: "no bot \"cto\"; see hc bots" };
  assert.deepEqual(m.lastMark(failed), { text: "Failed to start", tone: "blocked", why: "no bot \"cto\"; see hc bots" });
  assert.equal(m.lastMark({ ...failed, failed: null }).text, "✓ delivered, no answer yet", "failed: null is an ordinary run");
  assert.equal(m.lastMark({ state: "delivered", skipped: "missed", failed: null }).why, undefined, "a skip has no failure");
  const [entry] = m.runs([{ id: "m95", thread: "th20", from: "mail", to: "owner", text: "routine failed: no bot \"cto\"; see hc bots", state: "delivered", created_ms: 1 }], "bot:cto#th20");
  assert.equal(entry.kind, "failed");
  assert.deepEqual(m.runMark(entry), { text: "Failed to start", tone: "blocked", why: "no bot \"cto\"; see hc bots" });
});

test("the list shows a failed last run as a failure, with its reason", async () => {
  const failed = { ...ROUTINES.routines[0], last: { message: "m95", at_ms: 1795780000000, state: "delivered", owed: false, skipped: null, failed: "bot.md has no command" } };
  coreWith({ "bots show": ok({ ...BOTS.bots[0], routines: [failed] }) });
  await tick();
  const t = tree();
  assert.ok(texts(byId(t, "bot-routines-weekly-audit-last")).some((w) => w.startsWith("Failed to start · ")), texts(t).join("|"));
  assert.deepEqual(texts(byId(t, "bot-routines-weekly-audit-failed")), ["The last run didn't start: bot.md has no command"]);
});

test("the history is the whole conversation (§6.3): runs, and skips before the first run and after an answered one", () => {
  const list = m.runs(RUNS.messages, "bot:cto#th20");
  assert.deepEqual(list.map((e) => [e.id, e.kind]), [["m89", "failed"], ["m88", "run"], ["m84", "skipped"], ["m80", "run"], ["m70", "skipped"]], "latest first");
  assert.deepEqual(list.map((e) => m.runMark(e).text), ["Failed to start", "No answer", "Skipped: missed while off", "✓✓ answered", "Skipped: the bot was paused"]);
  assert.equal(list[3].answers[0].id, "m81");
});

test("the list: files with what the core says of them; one it doesn't list yet, and one off", () => {
  const list = m.merge([{ name: "weekly-audit", text: AUDIT }, { name: "standup", text: "---\nevery: weekdays 09:00\nenabled: no\n---\nhi\n" }], ROUTINES.routines);
  assert.deepEqual(list.map((r) => [r.name, r.seen, r.enabled, r.next_ms, r.thread]), [["standup", false, false, null, null], ["weekly-audit", true, true, 1796374800000, "th20"]]);
});

// ---------------------------------------------------------------- files

test("files: list, save over the text shown only, remove", async () => {
  assert.deepEqual((await files.listRoutineFiles(dir)).map((f) => f.name), ["weekly-audit"]);
  writeFileSync(join(dir, "routines/Bad Name.md"), "x");
  writeFileSync(join(dir, "routines/notes.txt"), "x");
  assert.deepEqual((await files.listRoutineFiles(dir)).map((f) => f.name), ["weekly-audit"], "only routines/<name>.md");
  await assert.rejects(files.saveRoutine(dir, "weekly-audit", "x", "not what is there"), /stale/);
  await files.saveRoutine(dir, "standup", m.newRoutine("Стендап"), null);
  assert.match(read("standup"), /every: daily 09:00/);
  await files.removeRoutine(dir, "standup");
  assert.equal(existsSync(join(dir, "routines/standup.md")), false);
  await assert.rejects(files.saveRoutine(dir, "../x", "x", null), /name/);
  const fresh = join(mkdtempSync(join(tmpdir(), "bots-routines-")), "qa");
  mkdirSync(fresh);
  await files.saveRoutine(fresh, "first", m.newRoutine(), null);
  assert.ok(existsSync(join(fresh, "routines/first.md")), "routines/ is made when missing");
});

// ---------------------------------------------------------------- the tab

test("the tab registers in the card as routines, with tick", () => {
  assert.equal(tabById("routines").render, tab.render);
  assert.equal(tabById("routines").tick, view.tick);
  assert.equal(tab.order, 30);
});

test("drawn: name, schedule in words, next run, last run's mark, switch and buttons", async () => {
  assert.ok(texts(tree()).includes("Loading routines…"));
  await tick();
  const t = tree();
  const words = texts(t);
  assert.ok(words.includes("weekly-audit") && words.includes("Routines · 1"), words.join("|"));
  assert.ok(words.some((w) => w.startsWith("Every Monday at 10:00 · next ")), words.join("|"));
  assert.ok(texts(byId(t, "bot-routines-weekly-audit-last")).some((w) => w.startsWith("✓✓ answered · ")));
  for (const id of ["bot-routines-weekly-audit-enabled", "bot-routines-weekly-audit-run", "bot-routines-weekly-audit-edit", "bot-routines-weekly-audit-history", "bot-routines-new"]) assert.ok(byId(t, id), id);
  assert.deepEqual(calls(), ["bots show cto --json"], "one read: bots show carries the routines");
});

test("Run now runs it in its conversation (hc routines run cto/weekly-audit)", async () => {
  await tick();
  await click("bot-routines-weekly-audit-run");
  assert.ok(calls().includes("routines run cto/weekly-audit --json"));
  assert.equal(ctx.state.note.text, "Started weekly-audit: letter m91 in its conversation.");
});

test("the switch writes enabled: no into the file, and back", async () => {
  await tick();
  await click("bot-routines-weekly-audit-enabled");
  assert.equal(read("weekly-audit"), AUDIT.replace("enabled: yes", "enabled: no"));
  await tick(NOW + core.POLL_MS);
  assert.ok(texts(tree()).some((w) => w.includes("Every Monday at 10:00 · off")));
  await click("bot-routines-weekly-audit-enabled");
  assert.equal(read("weekly-audit"), AUDIT);
});

test("Edit: an example schedule, Continue and Never, saved into the same file with on: kept", async () => {
  await tick();
  await click("bot-routines-weekly-audit-edit");
  assert.ok(byId(tree(), "bot-routines-editor"));
  await click("bot-routines-edit-example-2");
  byId(tree(), "bot-routines-edit-fresh-no").handlers.on_click({}, fakeCx());
  byId(tree(), "bot-routines-edit-notify-never").handlers.on_click({}, fakeCx());
  await click("bot-routines-edit-save");
  assert.equal(read("weekly-audit"), AUDIT.replace("every: weekly mon 10:00", "every: weekdays 09:00").replace("fresh: yes", "fresh: no").replace("notify: attention", "notify: never"));
  assert.equal(ctx.state.edit, null);
});

test("Edit refuses an empty text and a file changed meanwhile; a schedule is the core's to judge, and its error shows", async () => {
  await tick();
  await click("bot-routines-weekly-audit-edit");
  ctx.state.edit.body.set_value("   ");
  await click("bot-routines-edit-save");
  assert.match(texts(tree()).join("|"), /the text is empty/);
  assert.equal(read("weekly-audit"), AUDIT);
  ctx.state.edit.body.set_value("Аудит");
  ctx.state.edit.schedule.set_value("hourly");
  writeFileSync(join(dir, "routines/weekly-audit.md"), AUDIT.replace("10:00", "11:00"));
  await click("bot-routines-edit-save");
  assert.match(ctx.state.edit.error, /changed on disk/);
  assert.match(read("weekly-audit"), /11:00/, "theirs kept");
  // A schedule this screen can't read is saved; the core says what's wrong, and that shows.
  await click("bot-routines-edit-cancel");
  await tick(NOW + core.POLL_MS);
  await click("bot-routines-weekly-audit-edit");
  ctx.state.edit.schedule.set_value("every other tuesday");
  await click("bot-routines-edit-save");
  assert.match(read("weekly-audit"), /every: every other tuesday/);
  const broken = { ...ROUTINES.routines[0], next_ms: null, error: "\"every other tuesday\": use hourly, daily HH:MM, weekdays HH:MM, weekly mon HH:MM or 5 cron fields" };
  coreWith({ "bots show": ok({ ...BOTS.bots[0], routines: [broken] }) });
  core.forget();
  await tick(NOW + 2 * core.POLL_MS);
  assert.match(texts(byId(tree(), "bot-routines-weekly-audit-error")).join(""), /use hourly, daily HH:MM/);
});

test("the core's error wins over the local one; an on: routine is no error, and its switch works", async () => {
  assert.equal(m.merge([{ name: "x", text: "---\nevery: hourly\nnotify: loud\n---\nhi\n" }], [{ name: "x", error: "notify: \"loud\" (attention, always or never)" }])[0].error, "notify: \"loud\" (attention, always or never)");
  assert.equal(m.merge([{ name: "x", text: "---\nevery: hourly\n---\nhi\n" }], [{ name: "x", error: null }])[0].error, null);
  writeFileSync(join(dir, "routines/nudge-me.md"), "---\non: forgotten\n---\nНапомни владельцу о забытом письме.\n");
  await tick();
  const t = tree();
  assert.equal(byId(t, "bot-routines-nudge-me-error"), null);
  assert.ok(texts(t).some((w) => w.startsWith("When a letter to the bot is forgotten")), texts(t).join("|"));
  await click("bot-routines-nudge-me-enabled");
  assert.match(read("nudge-me"), /enabled: no/);
});

test("New routine writes routines/<name>.md; a taken or bad name is refused", async () => {
  await tick();
  await click("bot-routines-new");
  ctx.state.edit.name.set_value("weekly-audit");
  await click("bot-routines-edit-save");
  assert.equal(ctx.state.edit.error, "There is already a routine weekly-audit.");
  ctx.state.edit.name.set_value("Стендап");
  await click("bot-routines-edit-save");
  assert.match(ctx.state.edit.error, /name is 1-32/);
  ctx.state.edit.name.set_value("standup");
  ctx.state.edit.body.set_value("Что вчера, что сегодня, что мешает.");
  await click("bot-routines-edit-save");
  assert.equal(read("standup"), "---\nevery: daily 09:00\nmissed: once\nfresh: yes\nnotify: attention\nenabled: yes\n---\nЧто вчера, что сегодня, что мешает.\n");
  await tick(NOW + core.POLL_MS);
  const words = texts(tree());
  assert.ok(words.includes("standup") && words.includes("Routines · 2"));
  assert.ok(words.some((w) => w.startsWith("The core hasn't listed it yet")), "the core doesn't know it yet");
  assert.equal(byId(tree(), "bot-routines-standup-run").calls.some(([k]) => k === "on_click"), false, "Run now waits for the core");
});

test("Delete asks once more, then removes the file", async () => {
  await tick();
  await click("bot-routines-weekly-audit-edit");
  await click("bot-routines-edit-remove");
  assert.ok(existsSync(join(dir, "routines/weekly-audit.md")), "one click doesn't delete");
  await click("bot-routines-edit-remove-sure");
  assert.equal(existsSync(join(dir, "routines/weekly-audit.md")), false);
});

test("History reads the routine's conversation and lists its runs, latest first", async () => {
  coreWith({ "mail ls --conversation bot:cto#th20": ok(RUNS) });
  await tick();
  await click("bot-routines-weekly-audit-history");
  assert.ok(calls().includes("mail ls --conversation bot:cto#th20 --json"), calls().join("\n"));
  const box = byId(tree(), "bot-routines-weekly-audit-runs");
  const words = texts(box);
  assert.ok(words.indexOf("No answer") < words.indexOf("✓✓ answered"), words.join("|"));
  assert.ok(words.includes("Застряли i12 и i14."), words.join("|"));
  assert.ok(words.includes("Skipped: missed while off") && words.includes("the Mac slept through 10:00"), words.join("|"));
  assert.ok(words.includes("Skipped: the bot was paused") && words.includes("Failed to start") && words.includes("bot.md has no command"), words.join("|"));
});

test("a core without routines: the files still show, with a word that they run once it does", async () => {
  coreWith({ "bots show": { code: 2, stdout: "", stderr: "error: unrecognized subcommand 'bots'\n" } });
  await tick();
  const t = tree();
  assert.ok(byId(t, "bot-routines-nocore"));
  assert.ok(texts(t).includes("weekly-audit"));
  assert.ok(byId(t, "bot-routines-weekly-audit-unseen"));
});

test("who made a routine and when (§6.4): the commit that added it in a git folder, else the file's birth", async () => {
  // Not a repository: the file's birth time.
  const plain = await files.routineOrigins(dir, ["weekly-audit"]);
  assert.equal(plain["weekly-audit"].by, null);
  assert.ok(Math.abs(plain["weekly-audit"].at_ms - realNow()) < 5 * 60 * 1000, JSON.stringify(plain));
  // A repository: the author of the commit that added it, at its time.
  const git = (...a) => execFileSync("git", ["-C", dir, ...a], { env: { ...process.env, GIT_AUTHOR_NAME: "Колямба", GIT_AUTHOR_EMAIL: "cto@bots", GIT_COMMITTER_NAME: "Колямба", GIT_COMMITTER_EMAIL: "cto@bots", GIT_AUTHOR_DATE: "2026-11-20T10:00:00Z", GIT_COMMITTER_DATE: "2026-11-20T10:00:00Z" } });
  git("init", "-q");
  git("add", "routines/weekly-audit.md");
  git("commit", "-q", "-m", "routine");
  writeFileSync(join(dir, "routines/later.md"), "---\nevery: hourly\n---\nhi\n");
  const o = await files.routineOrigins(dir, ["weekly-audit", "later", "missing"]);
  assert.deepEqual(o["weekly-audit"], { by: "Колямба", at_ms: Date.parse("2026-11-20T10:00:00Z") });
  assert.equal(o.later.by, null, "not committed yet: its file time");
  assert.equal(o.missing, undefined);
  await tick();
  const words = texts(tree());
  assert.ok(words.some((w) => w.includes("added by Колямба, Nov 20")), words.join("|"));
  assert.ok(words.some((w) => w.includes("· file made ")), words.join("|"));
  assert.equal(m.originText(null, NOW), null);
});
