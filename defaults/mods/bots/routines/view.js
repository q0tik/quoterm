// The card's Routines tab (docs/plans/bots.md §6.4 in quoterm-core): each of
// the bot's routines with its schedule in words, the next run, the last run's
// mark and a switch; Run now (`qc routines run`), Edit (text, schedule with
// examples, fresh, notify, missed), History (the routine's conversation as
// runs), New and Delete. Editing is writing `routines/<name>.md`; the core
// rereads it each minute.
//
// What the core says of them (next run, last run, thread) comes from
// `qc bots show` through the reader the Conversations tab shares.
import { div } from "gpui-kit";
import { h_flex, v_flex, Textarea, TextareaState } from "gpui-base";
import * as core from "../conversations/core.js";
import { when } from "../conversations/model.js";
import { button, control, row, section, segmented } from "../card/kit.js";
import { DEFAULTS, NAME, SCHEDULES, lastMark, merge, newRoutine, originText, parseRoutine, runMark, runs, writeRoutine } from "./model.js";
import { listRoutineFiles, removeRoutine, routineOrigins, saveRoutine } from "./files.js";

export function init(_bot, ctx) {
  Object.assign(ctx.state, {
    files: null, filesError: null,
    // Who made each routine and when: name -> { by, at_ms }; asked once per name.
    origins: {}, asked: new Set(),
    lastPoll: 0, polling: false,
    // Routines whose history is open, and their letters: name -> { data, error }.
    history: new Set(), mail: new Map(),
    edit: null, removing: null,
    busy: null, note: null,
  });
}

/** About once a second while the tab shows: the files and the core every POLL_MS. */
export function tick(bot, ctx, cx, now = Date.now()) {
  const s = ctx.state;
  if (s.polling || now - s.lastPoll < core.POLL_MS) return;
  s.polling = true;
  s.lastPoll = now;
  cx.spawn(async (next) => {
    try {
      await refresh(bot, ctx, now);
    } finally {
      s.polling = false;
    }
    next.notify();
  });
}

export async function refresh(bot, ctx, now = Date.now()) {
  const s = ctx.state;
  const [files, f] = await Promise.all([
    listRoutineFiles(bot.dir).then((x) => { s.filesError = null; return x; }, (e) => { s.filesError = String(e?.message ?? e); return s.files; }),
    core.readBot(bot.id, { qc: ctx.qc, now }),
  ]);
  s.files = files ?? [];
  const fresh = s.files.map((x) => x.name).filter((n) => !s.asked.has(n));
  if (fresh.length) {
    for (const n of fresh) s.asked.add(n);
    Object.assign(s.origins, await routineOrigins(bot.dir, fresh));
  }
  const list = merge(s.files, f.data?.routines, s.origins);
  await Promise.all(list.filter((r) => s.history.has(r.name) && r.thread).map(async (r) => {
    const got = await core.conversationMail(address(bot, r), ctx.qc);
    const old = s.mail.get(r.name);
    s.mail.set(r.name, got.ok ? { data: got.json, error: null } : { data: old?.data ?? null, error: got.error });
  }));
}

const address = (bot, r) => `bot:${bot.id}#${r.thread}`;

function soon(bot, ctx, cx) {
  core.forget(bot.id);
  ctx.state.lastPoll = 0;
  tick(bot, ctx, cx);
}

/** Runs an action; its failure shows in the tab, its success as `done`. */
function act(bot, ctx, cx, key, work, done) {
  const s = ctx.state;
  if (s.busy) return;
  s.busy = key;
  s.note = null;
  cx.notify();
  cx.spawn(async (next) => {
    try {
      const r = await work();
      if (r && r.ok === false) s.note = { text: r.text ?? (r.error ? `The core refused: ${r.error}` : "The core didn't answer."), level: "error" };
      else s.note = done ? { text: typeof done === "function" ? done(r) : done, level: "info" } : null;
    } catch (e) {
      s.note = { text: String(e?.message ?? e), level: "error" };
    }
    s.busy = null;
    soon(bot, ctx, next);
    next.notify();
  });
}

/** Opens the editor on a routine (or a new one with `name` null). */
export function startEdit(ctx, r) {
  const parsed = r ? parseRoutine(r.text) : parseRoutine(newRoutine());
  const fields = { ...DEFAULTS, ...parsed.fields };
  const name = TextareaState.new({ placeholder: "name: a-z, 0-9 and -", rows: 1, value: r?.name ?? "" });
  const schedule = TextareaState.new({ placeholder: "weekly mon 10:00", rows: 1, value: fields.once ? "" : fields.every ?? "" });
  const once = TextareaState.new({ placeholder: "2026-12-12T10:00 (instead of a schedule)", rows: 1, value: fields.once ?? "" });
  const body = TextareaState.new({ placeholder: "What the bot does on each run; it answers this letter with the result.", rows: 6, value: parsed.body });
  body.set_auto_grow?.(4, 16);
  ctx.state.edit = { isNew: !r, base: r?.text ?? null, original: r?.name ?? null, name, schedule, once, body, fields, error: null };
}

/** The editor's file: its text, or an error. */
export function edited(e) {
  const name = e.isNew ? e.name.value().trim() : e.original;
  if (!NAME.test(name)) return { error: "A routine's name is 1-32 of a-z, 0-9 and -, starting with a letter or digit." };
  const every = e.schedule.value().trim();
  const once = e.once.value().trim();
  const changes = { every: once ? null : every, once: once || null, missed: e.fields.missed, fresh: e.fields.fresh, notify: e.fields.notify, enabled: e.fields.enabled };
  const text = writeRoutine(e.base, changes, e.body.value());
  const err = parseRoutine(text).error;
  return err ? { error: err } : { name, text };
}

function save(bot, ctx, cx) {
  const e = ctx.state.edit;
  const out = edited(e);
  if (out.error) {
    e.error = out.error;
    cx.notify();
    return;
  }
  if (e.isNew && (ctx.state.files ?? []).some((f) => f.name === out.name)) {
    e.error = `There is already a routine ${out.name}.`;
    cx.notify();
    return;
  }
  act(bot, ctx, cx, "save", async () => {
    try {
      await saveRoutine(bot.dir, out.name, out.text, e.base);
    } catch (err) {
      // Someone else (the bot, a hand edit) changed it since: keep the edit open.
      e.error = `Not saved: ${err?.message ?? err}. It changed on disk; reopen it to see theirs.`;
      return { ok: false, text: `Not saved: routines/${out.name}.md changed on disk.` };
    }
    ctx.state.edit = null;
    return { ok: true };
  }, `Saved ${out.name}. The core reads it within a minute.`);
}

function toggleEnabled(bot, ctx, cx, r) {
  act(bot, ctx, cx, `enable-${r.name}`, async () => {
    await saveRoutine(bot.dir, r.name, writeRoutine(r.text, { enabled: r.enabled ? "no" : "yes" }), r.text);
    return { ok: true };
  }, r.enabled ? `${r.name} is off: it won't run until switched on.` : `${r.name} is on.`);
}

const TONE = (t, tone) => ({ working: t.working, blocked: t.blocked, done: t.done, accent: t.accent, dim: t.dim }[tone] ?? t.dim);

function toggle(t, id, on, onClick, disabled) {
  return control(div().id(id).w(30).h(17).flex_none().rounded(9).p(2).flex().items_center()
    .bg(on ? t.accent : t.border).when(on, (el) => el.justify_end())
    .when(!disabled, (el) => el.cursor_pointer().on_click(onClick))
    .child(div().size(13).rounded(7).bg(t.background)));
}

function routineRow(t, bot, ctx, r, now) {
  const s = ctx.state;
  const id = `bot-routines-${r.name}`;
  const mark = lastMark(r.last);
  const busy = Boolean(s.busy);
  const open = s.history.has(r.name);
  const sub = [r.schedule];
  if (r.enabled && r.next_ms) sub.push(`next ${when(r.next_ms, now)}`);
  if (!r.enabled) sub.push("off");
  if (r.fields.fresh === "no") sub.push("continues the last conversation");
  const origin = originText(r.origin, now);
  if (origin) sub.push(origin);
  const lines = [
    h_flex().id(id).w_full().py(8).gap(10).items_center()
      .child(toggle(t, `${id}-enabled`, r.enabled, (_e, cx) => toggleEnabled(bot, ctx, cx, r), busy || Boolean(r.error && !r.fields.every && !r.fields.once && !r.fields.on)))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().truncate().text_size(12.5).font_medium().text_color(r.enabled ? t.foreground : t.muted).child(r.name))
        .child(div().truncate().text_size(11.5).text_color(t.dim).child(sub.join(" · "))))
      .child(div().id(`${id}-last`).flex_none().text_size(11.5).text_color(TONE(t, mark.tone))
        .child(r.last?.at_ms ? `${mark.text} · ${when(r.last.at_ms, now)}` : mark.text))
      .child(button(t, `${id}-run`, s.busy === `run-${r.name}` ? "Starting…" : "Run now", (_e, cx) => act(bot, ctx, cx, `run-${r.name}`,
        () => core.runRoutine(bot.id, r.name, ctx.qc), (x) => `Started ${r.name}: letter ${x?.json?.message ?? ""} in its conversation.`), { disabled: busy || !r.seen }))
      .child(button(t, `${id}-edit`, "Edit", (_e, cx) => { startEdit(ctx, r); cx.notify(); }, { disabled: busy }))
      .child(button(t, `${id}-history`, open ? "Hide history" : "History", (_e, cx) => {
        if (open) s.history.delete(r.name); else s.history.add(r.name);
        soon(bot, ctx, cx);
        cx.notify();
      }, { disabled: !r.thread && !open })),
  ];
  if (mark.why) lines.push(div().id(`${id}-failed`).pl(40).text_size(11.5).text_color(t.blocked).child(`The last run didn't start: ${mark.why}`));
  if (r.error) lines.push(div().id(`${id}-error`).pl(40).text_size(11.5).text_color(t.blocked).child(`routines/${r.name}.md: ${r.error}`));
  else if (!r.seen) lines.push(div().id(`${id}-unseen`).pl(40).text_size(11.5).text_color(t.dim).child("The core hasn't listed it yet: it reads routines once a minute (or this core has none yet)."));
  if (open) lines.push(history(t, bot, ctx, r, now));
  return v_flex().w_full().border_b(1).border_color(t.border).children(lines);
}

/** The routine's runs, latest first: when, the mark, the answer's first line (§6.3). */
function history(t, bot, ctx, r, now) {
  const got = ctx.state.mail.get(r.name);
  const id = `bot-routines-${r.name}-runs`;
  const box = v_flex().id(id).pl(40).pb(8).gap(4);
  if (!got?.data) return box.child(div().text_size(12).text_color(got?.error ? t.blocked : t.dim).child(got?.error ? `Can't read its runs: ${got.error}` : "Loading runs…"));
  const list = runs(got.data.messages, address(bot, r));
  if (!list.length) return box.child(div().text_size(12).text_color(t.dim).child("No runs yet."));
  return box.children(list.slice(0, 20).map((entry) => {
    const m = runMark(entry);
    const said = entry.kind === "run"
      ? entry.answers[entry.answers.length - 1]?.text ?? ""
      : entry.kind === "failed" ? entry.why ?? ""
        : String(entry.text).replace(/^routine skipped \([^)]*\):?\s*/, "");
    return h_flex().id(`${id}-${entry.id}`).gap(8).items_start().text_size(12)
      .child(div().w(110).flex_none().text_color(t.dim).child(when(entry.at, now)))
      .child(div().w(150).flex_none().text_color(TONE(t, m.tone)).child(m.text))
      .child(div().flex_1().min_w(0).text_color(entry.kind === "run" ? t.foreground : t.muted).child(String(said).split("\n").find((l) => l.trim()) ?? ""));
  }));
}

function editor(t, bot, ctx) {
  const e = ctx.state.edit;
  const pick = (key) => (v, cx) => { e.fields[key] = v; cx.notify(); };
  const area = (id, state) => control(div().id(id).w_full().child(Textarea.new(state).w_full().px(8).py(5).rounded(6).border_1().border_color(t.input ?? t.border).bg(t.background).text_size(12.5)));
  return v_flex().id("bot-routines-editor").w_full().mt(6).p(12).gap(2).rounded(8).border_1().border_color(t.border).bg(t.raised)
    .child(div().pb(4).text_size(12.5).font_semibold().child(e.isNew ? "New routine" : `Edit ${e.original}`))
    .when(e.isNew, (el) => el.child(row(t, "Name", "The file routines/<name>.md; never changes.", area("bot-routines-edit-name", e.name))))
    .child(row(t, "Schedule", "Local time.", v_flex().gap(4)
      .child(area("bot-routines-edit-every", e.schedule))
      .child(h_flex().gap(4).flex_wrap().children(SCHEDULES.map((x, i) => control(div().id(`bot-routines-edit-example-${i}`).px(6).py(2).rounded(5).border_1().border_color(t.border)
        .text_size(11).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
        .on_click((_ev, cx) => { e.schedule.set_value(x); e.once.set_value(""); cx.notify(); }).child(x)))))))
    .child(row(t, "Or once", "One run at this time, instead of a schedule.", area("bot-routines-edit-once", e.once)))
    .child(row(t, "Each run", "A fresh agent, or the one from the last run.", segmented(t, "bot-routines-edit-fresh", [["yes", "Fresh"], ["no", "Continue"]], e.fields.fresh, pick("fresh"))))
    .child(row(t, "Tell me", "Attention: only when the bot answers with --attention.", segmented(t, "bot-routines-edit-notify", [["attention", "When it asks"], ["always", "Always"], ["never", "Never"]], e.fields.notify, pick("notify"))))
    .child(row(t, "Missed runs", "While the Mac slept: run once within 6 h, or skip.", segmented(t, "bot-routines-edit-missed", [["once", "Run once"], ["skip", "Skip"]], e.fields.missed, pick("missed"))))
    .child(div().pt(6).text_size(12).font_medium().child("Text of each run"))
    .child(area("bot-routines-edit-body", e.body))
    .child(h_flex().pt(10).gap(8).items_center()
      .child(button(t, "bot-routines-edit-save", ctx.state.busy === "save" ? "Saving…" : "Save", (_ev, cx) => save(bot, ctx, cx), { primary: true, disabled: Boolean(ctx.state.busy) }))
      .child(button(t, "bot-routines-edit-cancel", "Cancel", (_ev, cx) => { ctx.state.edit = null; cx.notify(); }))
      .when(!e.isNew, (el) => el.child(ctx.state.removing === e.original
        ? button(t, "bot-routines-edit-remove-sure", "Delete for good", (_ev, cx) => act(bot, ctx, cx, "remove", async () => {
          await removeRoutine(bot.dir, e.original);
          ctx.state.edit = null;
          ctx.state.removing = null;
          return { ok: true };
        }, `Deleted ${e.original}.`), { danger: true })
        : button(t, "bot-routines-edit-remove", "Delete", (_ev, cx) => { ctx.state.removing = e.original; cx.notify(); }, { danger: true })))
      .when(Boolean(e.error), (el) => el.child(div().id("bot-routines-edit-error").flex_1().text_size(12).text_color(t.blocked).child(e.error))));
}

export function render(bot, ctx, now = Date.now()) {
  const t = ctx.t;
  const s = ctx.state;
  const f = core.feedOf(bot.id);
  const root = v_flex().id("bot-routines").w_full().gap(2).text_size(12.5);
  if (s.files == null) return root.child(div().p(4).text_color(t.dim).child("Loading routines…"));
  const list = merge(s.files, f.data?.routines, s.origins);
  const off = f.unsupported || (f.data && !Array.isArray(f.data.routines));
  return root
    .child(h_flex().gap(8).items_center()
      .child(div().flex_1().text_size(12).line_height("17px").text_color(t.muted)
        .child("A routine is a letter the core sends the bot on a schedule, into the routine's own conversation; the answer and every run stay there, never in the direct one."))
      .child(button(t, "bot-routines-new", "New routine", (_e, cx) => { startEdit(ctx, null); cx.notify(); }, { disabled: Boolean(s.edit) })))
    .when(off, (el) => el.child(div().id("bot-routines-nocore").px(10).py(6).rounded(6).bg(t.working + "18").text_size(12).text_color(t.foreground)
      .child(`This core doesn't run routines yet: the files are kept and run once it does (${core.cli()} routines).`)))
    .when(Boolean(s.filesError), (el) => el.child(div().text_size(12).text_color(t.blocked).child(`Can't read routines/: ${s.filesError}`)))
    .when(Boolean(s.note), (el) => el.child(div().id("bot-routines-note").px(10).py(6).rounded(6).text_size(12)
      .bg((s.note.level === "error" ? t.blocked : t.accent) + "1a").text_color(s.note.level === "error" ? t.blocked : t.foreground).child(s.note.text)))
    .when(Boolean(s.edit), (el) => el.child(editor(t, bot, ctx)))
    .child(section(t, list.length ? `Routines · ${list.length}` : "Routines",
      ...(list.length ? list.map((r) => routineRow(t, bot, ctx, r, now))
        : [div().id("bot-routines-none").text_size(12).text_color(t.dim).child("No routines yet. New routine writes routines/<name>.md in the bot's folder; the bot can add one there too.")])));
}
