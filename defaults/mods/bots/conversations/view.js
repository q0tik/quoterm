// The card's Conversations tab (docs/plans/bots.md §3.7, §4.1 in quoterm-core):
// the bot's direct conversation with Terminal and Mail, its tasks, routines
// and asks, each with its state, owed and forgotten letters, and the history
// of letters (`qc mail ls --conversation`). Forgotten letters carry the
// owner's buttons: remind again, no answer needed, restart the conversation.
//
// Data: `qc bots show <id>` through core.js's shared reader (the Routines tab
// reads the same), the letters of the conversations opened or owing, and the
// owner's daily summary. Read on the card's tick, at most every POLL_MS, and
// only while this tab shows.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Textarea, TextareaState } from "gpui-base";
import { agents, run } from "herdr";
import * as core from "./core.js";
import { KINDS, badges, directOf, firstLine, forgottenActions, letters, longDirect, sections, stateOf, titleOf, totals, unanswered, waiting, when } from "./model.js";
import { button, control, section } from "../card/kit.js";

/** Letters shown per conversation; the older ones are a click away. */
const SHOWN = 12;
/** The longest letter text drawn in full. */
const LETTER_MAX = 1200;

export function init(_bot, ctx) {
  const draft = TextareaState.new({ placeholder: "Write to the bot… (it goes into the direct conversation as mail)", rows: 3 });
  draft.set_auto_grow?.(2, 8);
  Object.assign(ctx.state, {
    // Threads whose history is open; the direct conversation's mail view.
    open: new Set(), mailView: false, more: new Set(),
    // Letters per thread: { data, error }.
    mail: new Map(),
    digest: null, digestAt: 0,
    lastPoll: 0, polling: false,
    busy: null, note: null,
    // Start fresh asks once more before archiving the direct conversation.
    confirmFresh: false,
    draft,
    // Cmd/Ctrl+Enter sends what compose() last drew (the direct thread, or the first letter).
    sendNow: null,
  });
  draft.on("submit", (e, cx) => { if (e?.secondary) ctx.state.sendNow?.(cx); });
}

/** About once a second while the tab shows: reread the core every POLL_MS. */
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

/** Reads the bot, the letters of each open or owing conversation, and the summary. */
export async function refresh(bot, ctx, now = Date.now()) {
  const s = ctx.state;
  const f = await core.readBot(bot.id, { qc: ctx.qc, now });
  if (!f.data) return;
  const all = f.data.conversations ?? [];
  const direct = directOf(f.data);
  const want = all.filter((c) => s.open.has(c.thread) || c.owed > 0 || (s.mailView && direct && c.thread === direct.thread));
  await Promise.all(want.map(async (c) => {
    const r = await core.conversationMail(c.address, ctx.qc);
    const old = s.mail.get(c.thread);
    s.mail.set(c.thread, r.ok ? { data: r.json, error: null } : { data: old?.data ?? null, error: r.error });
  }));
  if (now - s.digestAt >= core.DIGEST_MS || !s.digestAt) {
    s.digestAt = now;
    const d = await core.digest(ctx.qc);
    if (d.ok) s.digest = d.json;
  }
}

/** Reads again at once (after an action). */
function soon(bot, ctx, cx) {
  core.forget(bot.id);
  ctx.state.lastPoll = 0;
  tick(bot, ctx, cx);
}

/** Runs one of the owner's actions; says what failed in the tab. */
function act(bot, ctx, cx, key, work, done) {
  const s = ctx.state;
  if (s.busy) return;
  s.busy = key;
  s.note = null;
  cx.notify();
  cx.spawn(async (next) => {
    let r;
    try {
      r = await work();
    } catch (e) {
      r = { ok: false, error: String(e?.message ?? e) };
    }
    s.busy = null;
    if (r.ok) s.note = done ? { text: done, level: "info" } : null;
    else s.note = { text: refusal(r), level: "error" };
    soon(bot, ctx, next);
    next.notify();
  });
}

/** A refusal or failure in the owner's words (§11.4 kinds). */
export function refusal(r) {
  switch (r.kind) {
    case "no_conversation": return "The core wants a conversation for this letter: open one first.";
    case "direct_owner_only": return "Only you and the bot write in the direct conversation.";
    case "not_found": return "The core doesn't know this bot or letter any more.";
    case "unsupported": return `This core can't do that yet: update it (${core.cli()} update).`;
    default: return r.error ? `The core refused: ${r.error}` : "The core didn't answer.";
  }
}

/** Shows a conversation's live terminal: its pane, else a peek; asleep, wakes it. */
export function openTerminal(bot, ctx, cx, c) {
  if (c.terminal) {
    const pane = (agents() ?? []).find((a) => a.address === c.terminal)?.pane;
    if (pane) run("pane.focus", { pane });
    else run("terminal.peek", { terminal: c.terminal });
    return;
  }
  act(bot, ctx, cx, `wake-${c.thread}`, () => core.wake(bot.id, c.thread, ctx.qc), "Waking the conversation: its terminal opens in a moment.");
}

function toggle(set, key) {
  if (set.has(key)) set.delete(key);
  else set.add(key);
}

const TONE = (t, tone) => ({ working: t.working, blocked: t.blocked, done: t.done, idle: t.idle ?? t.dim, accent: t.accent, warning: t.working, dim: t.dim }[tone] ?? t.dim);

function pill(t, id, text, tone) {
  const c = TONE(t, tone);
  return div().id(id).flex_none().px(6).h(18).rounded(5).flex().items_center().bg(c + "22").text_size(10.5).font_semibold().text_color(c).child(text);
}

function dot(t, tone) {
  if (tone === "working") return svg("mods/workspace-chrome/spinner.svg").size(11).flex_none().text_color(t.working).spin(900);
  return div().size(7).flex_none().rounded(4).bg(TONE(t, tone));
}

function lettersOf(ctx, c) {
  const got = ctx.state.mail.get(c.thread);
  return got?.data ? letters(got.data, c) : null;
}

/** One conversation's row: dot, title, state, turns, badges, last activity, buttons. */
function row(t, bot, ctx, c, now) {
  const s = ctx.state;
  const st = stateOf(c);
  const list = lettersOf(ctx, c);
  const open = c.kind === "direct" ? s.mailView : s.open.has(c.thread);
  const id = `bot-conversations-row-${c.thread}`;
  const right = c.kind === "direct"
    ? [
      button(t, `bot-conversations-terminal-${c.thread}`, "Terminal", (_e, cx) => openTerminal(bot, ctx, cx, c)),
      button(t, `bot-conversations-mail-${c.thread}`, open ? "Hide mail" : "Mail", (_e, cx) => { s.mailView = !s.mailView; soon(bot, ctx, cx); cx.notify(); }, { primary: !open }),
    ]
    : [button(t, `bot-conversations-terminal-${c.thread}`, c.terminal ? "Terminal" : "Wake", (_e, cx) => { cx.stop_propagation?.(); openTerminal(bot, ctx, cx, c); }, { disabled: s.busy === `wake-${c.thread}` })];
  const head = h_flex().id(id).w_full().h(34).px(8).gap(8).rounded(7).items_center().flex_none()
    .when(c.kind !== "direct", (el) => control(el.cursor_pointer().hover((x) => x.bg(t.hover))
      .on_click((_e, cx) => { toggle(s.open, c.thread); soon(bot, ctx, cx); cx.notify(); })))
    .child(div().w(12).flex_none().text_color(t.dim)
      .when(c.kind !== "direct", (el) => el.child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11))))
    .child(dot(t, st.tone))
    .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(titleOf(c)))
    .children(badges(c, list).map((b) => pill(t, `${id}-${b.key}`, b.text, b.tone)))
    .child(div().flex_none().text_size(11).text_color(t.dim).child(`${st.text} · ${c.turns ?? 0} ${c.turns === 1 ? "turn" : "turns"}`))
    .child(div().flex_none().w(84).text_size(11).text_color(t.dim).child(when(c.at_ms, now)))
    .children(right);
  const body = [head];
  if (c.kind === "direct") {
    body.push(div().pl(28).text_size(11).text_color(t.dim)
      .child("Terminal: the live conversation, answers aren't tracked. Mail: letters with ✓ marks; a turn ended without an answer shows here."));
    if (longDirect(c)) body.push(fresh(t, bot, ctx, c));
  }
  if (open) body.push(history(t, bot, ctx, c, list, now));
  if (open && c.kind === "direct") body.push(compose(t, bot, ctx, c));
  return v_flex().w_full().gap(2).children(body);
}

/**
 * After LONG_DIRECT turns: offer a fresh direct conversation (§3.8). The
 * owner decides, in two steps: Start fresh… asks again and says first how
 * many letters still wait for the bot's answer, since the old conversation is
 * archived with them (`bots restart` on direct).
 */
function fresh(t, bot, ctx, c) {
  const s = ctx.state;
  const box = h_flex().id("bot-conversations-fresh").ml(28).mt(2).px(10).py(6).gap(10).rounded(6).items_center();
  if (!s.confirmFresh) {
    return box.bg(t.accent + "14")
      .child(div().flex_1().text_size(12).text_color(t.foreground)
        .child(`This conversation is ${c.turns} turns long. A fresh one starts lighter: the old one is archived, the bot keeps its MEMORY.md and a link to it.`))
      .child(button(t, "bot-conversations-fresh-start", "Start fresh…", (_e, cx) => { s.confirmFresh = true; cx.notify(); }, { disabled: Boolean(s.busy) }));
  }
  const waiting = Math.max(c.owed ?? 0, (lettersOf(ctx, c) ?? []).filter((l) => l.toBot && (l.owed || l.forgotten)).length);
  const warn = waiting
    ? `${waiting} ${waiting === 1 ? "letter" : "letters"} to the bot still ${waiting === 1 ? "waits" : "wait"} for an answer. ${waiting === 1 ? "It goes" : "They go"} to the archive with this conversation and won't be answered there: answer them, or mark them No answer needed, first.`
    : "Nothing here waits for an answer.";
  return box.bg((waiting ? t.blocked : t.accent) + "14")
    .child(div().id("bot-conversations-fresh-warning").flex_1().text_size(12).text_color(t.foreground)
      .child(`Start a fresh direct conversation and archive this one? ${warn}`))
    .child(button(t, "bot-conversations-fresh-confirm", "Start fresh", (_e, cx) => {
      s.confirmFresh = false;
      act(bot, ctx, cx, "fresh", () => core.restart(bot.id, c.thread, ctx.qc), "Started a fresh direct conversation.");
    }, { danger: true, disabled: Boolean(s.busy) }))
    .child(button(t, "bot-conversations-fresh-cancel", "Cancel", (_e, cx) => { s.confirmFresh = false; cx.notify(); }));
}

/** A conversation's letters, the latest SHOWN (all on request), oldest first. */
function history(t, bot, ctx, c, list, now) {
  const s = ctx.state;
  const got = s.mail.get(c.thread);
  const id = `bot-conversations-history-${c.thread}`;
  const box = v_flex().id(id).ml(28).mb(6).pl(10).gap(6).border_l(2).border_color(t.border);
  if (!list) return box.child(div().text_size(12).text_color(got?.error ? t.blocked : t.dim).child(got?.error ? `Can't read its letters: ${got.error}` : "Loading letters…"));
  if (!list.length) return box.child(div().text_size(12).text_color(t.dim).child(c.kind === "direct" ? "No letters yet: write one below." : "No letters in this conversation yet."));
  const all = s.more.has(c.thread);
  const shown = all ? list : list.slice(-SHOWN);
  const rows = [];
  if (shown.length < list.length) {
    rows.push(control(div().id(`${id}-more`).text_size(11.5).text_color(t.dim).cursor_pointer().hover((x) => x.text_color(t.foreground))
      .on_click((_e, cx) => { s.more.add(c.thread); cx.notify(); })
      .child(`${list.length - shown.length} earlier letters`)));
  }
  for (const l of shown) rows.push(letter(t, bot, ctx, c, l, now));
  return box.children(rows);
}

function letter(t, bot, ctx, c, l, now) {
  const id = `bot-conversations-letter-${l.id}`;
  const text = l.text.length > LETTER_MAX ? `${l.text.slice(0, LETTER_MAX - 1)}…` : l.text;
  return v_flex().id(id).gap(3).py(2)
    .child(h_flex().gap(6).items_center().text_size(11).text_color(t.dim)
      .child(div().font_semibold().text_color(l.who === "You" ? t.accent : t.foreground).child(l.who === "Bot" ? (bot.fields?.name || bot.id) : l.who))
      .child(div().child(when(l.at, now)))
      .when(Boolean(l.item), (el) => el.child(pill(t, `${id}-item`, `item ${l.item}`, "dim")))
      .when(l.attention, (el) => el.child(pill(t, `${id}-attention`, "attention", "accent")))
      .child(div().flex_1())
      .child(div().id(`${id}-mark`).text_color(TONE(t, l.mark.tone)).child(l.mark.text)))
    .child(div().text_size(12.5).line_height("18px").text_color(t.foreground).child(text))
    .when(l.forgotten && l.toBot, (el) => el.child(actions(t, bot, ctx, c, l)));
}

/** The owner's buttons on a forgotten letter (§3.6 step 5). */
function actions(t, bot, ctx, c, l) {
  const busy = Boolean(ctx.state.busy);
  const work = {
    nudge: () => core.nudge(l.id, ctx.qc),
    ack: () => core.ackFor(l.id, c.address, ctx.qc),
    restart: () => core.restart(bot.id, c.thread, ctx.qc),
  };
  const done = { nudge: "Reminded: the letter is typed to the bot once more.", ack: "Marked: no answer needed.", restart: "Restarting its agent: a fresh one, without the old context, reads the conversation's mail." };
  return h_flex().gap(6).flex_wrap()
    .children(forgottenActions(l, c, core.cli()).map((a) => button(t, `bot-conversations-${a.key}-${l.id}`, a.label,
      (_e, cx) => act(bot, ctx, cx, `${a.key}-${l.id}`, work[a.key], done[a.key]), { disabled: busy, danger: a.key === "restart" }).tooltip(a.tip)));
}

/** The owner's letter into the direct conversation. */
function compose(t, bot, ctx, c) {
  const s = ctx.state;
  const sendNow = (cx) => {
    const text = s.draft.value().trim();
    if (!text || s.busy) return;
    act(bot, ctx, cx, "send", async () => {
      // Before the first letter there is no direct thread: `bot:<id>` alone opens it (§3.2).
      const r = await core.sendDirect(bot.id, c?.thread ?? null, text, ctx.qc);
      if (r.ok) s.draft.set_value("");
      return r;
    }, null);
  };
  s.sendNow = sendNow;
  return v_flex().id("bot-conversations-compose").ml(28).mb(8).gap(6)
    .child(control(div().w_full().child(Textarea.new(s.draft).w_full().px(8).py(6).rounded(6).border_1().border_color(t.input ?? t.border).bg(t.background).text_size(12.5))))
    .child(h_flex().gap(8).items_center()
      .child(div().flex_1().text_size(11).text_color(t.dim).child("Goes to the bot as mail in this conversation; ✓ when typed, ✓✓ when answered."))
      .child(button(t, "bot-conversations-send", s.busy === "send" ? "Sending…" : "Send", (_e, cx) => sendNow(cx), { primary: true, disabled: s.busy === "send" })));
}

/** The "No answer" part: letters the bot owes, from every owing conversation, forgotten first. */
function owing(t, bot, ctx, rec, now) {
  const items = [];
  for (const c of rec.conversations ?? []) {
    if (!(c.owed > 0)) continue;
    const list = lettersOf(ctx, c);
    for (const l of list ? unanswered(list) : []) items.push({ c, l });
  }
  if (!items.length) return null;
  items.sort((a, b) => b.l.forgotten - a.l.forgotten || a.l.at - b.l.at);
  return section(t, "No answer",
    ...items.map(({ c, l }) => v_flex().id(`bot-conversations-owed-${l.id}`).w_full().px(10).py(8).gap(4).rounded(7).bg((l.forgotten ? t.blocked : t.working) + "12")
      .child(h_flex().gap(8).items_center().text_size(11.5)
        .child(div().font_semibold().text_color(l.forgotten ? t.blocked : t.working).child(l.forgotten ? "No answer" : "Owed"))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(`${titleOf(c)} · ${l.who === "You" ? "your letter" : `from ${l.who}`} · ${when(l.at, now)}`)))
      .child(div().text_size(12.5).text_color(t.foreground).child(firstLine(l.text)))
      .when(l.forgotten, (el) => el.child(actions(t, bot, ctx, c, l)))));
}

export function render(bot, ctx, now = Date.now()) {
  const t = ctx.t;
  const s = ctx.state;
  const f = core.feedOf(bot.id);
  const root = v_flex().id("bot-conversations").w_full().gap(4).text_size(12.5);
  if (!f.data) {
    const text = f.unsupported
      ? `Conversations come with the core's bots, and this core has none yet (${core.cli()} bots). Open, above, starts the bot's direct conversation.`
      : f.error ? `Can't read the bot's conversations: ${f.error}` : "Loading conversations…";
    return root.child(div().id("bot-conversations-empty").p(4).line_height("18px").text_color(f.error && !f.unsupported ? t.blocked : t.dim).child(text));
  }
  const rec = f.data;
  const n = totals(rec);
  const groups = sections(rec);
  const wait = waiting(s.digest, bot.id);
  const summary = [`${n.live} of ${n.max} conversations running (direct not counted)`];
  if (n.owed) summary.push(`${n.owed} owed`);
  if (n.forgotten) summary.push(`${n.forgotten} without an answer`);
  const owe = owing(t, bot, ctx, rec, now);
  return root
    .child(h_flex().gap(8).items_center()
      .child(div().id("bot-conversations-summary").flex_1().text_size(12).text_color(t.muted).child(summary.join(" · ")))
      .when(rec.paused, (el) => el.child(pill(t, "bot-conversations-paused", "paused: nothing wakes", "dim"))))
    .when(Boolean(wait), (el) => el.child(div().id("bot-conversations-waiting").px(10).py(6).rounded(6).bg(t.working + "18").text_size(12).text_color(t.foreground).child(wait.text)))
    .when(Boolean(s.note), (el) => el.child(div().id("bot-conversations-note").px(10).py(6).rounded(6).text_size(12)
      .bg((s.note.level === "error" ? t.blocked : t.accent) + "1a").text_color(s.note.level === "error" ? t.blocked : t.foreground).child(s.note.text)))
    .when(Boolean(owe), (el) => el.child(owe))
    .children(KINDS.map(({ kind, title, empty }) => {
      const list = groups[kind];
      return section(t, list.length ? `${title} · ${list.length}` : title,
        ...(list.length ? list.map((c) => row(t, bot, ctx, c, now)) : [div().id(`bot-conversations-none-${kind}`).px(8).text_size(12).text_color(t.dim).child(empty)]),
        // No direct conversation yet: the first letter opens it.
        ...(kind === "direct" && !list.length && !rec.paused ? [compose(t, bot, ctx, null)] : []));
    }));
}
