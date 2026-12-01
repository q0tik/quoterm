// The bot card's Tasks tab: the bot's items (the core's `qc item`, one task
// conversation each) and New task, which gives the bot one:
// `qc item add --bot <id>`. An item opens in the Items window (`items.open-<id>`).
// A tab of card/tabs.js: `render(bot, ctx)`, `tick(bot, ctx, cx)` (see there).
import { div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, Textarea, TextareaState } from "gpui-base";
// The command's name: the bots mod keeps it in conversations/core.js.
import { cli, named } from "../conversations/core.js";

/** The tab looks every so many card ticks (about a second each). */
export const LOOK_TICKS = 2;
/** A lost answer to New task: an item with that title made since this long before is the one sent. */
const SLACK_MS = 5000;

const PASSING = new Set(["unavailable", "busy", "unreachable", "io"]);
const ORDER = ["needs-you", "in-progress", "waiting", "planned", "done", "cancelled"];
const WORDS = { "needs-you": "needs you", "in-progress": "in progress", waiting: "waiting", planned: "planned", done: "done", cancelled: "cancelled" };
const TONE = { "needs-you": "accent", "in-progress": "working", waiting: "blocked", planned: "dim", done: "done", cancelled: "dim" };

/** A text flag; a value starting with "-" goes as `--name=<value>`. */
const flag = (name, value) => (`${value}`.startsWith("-") ? [`--${name}=${value}`] : [`--${name}`, `${value}`]);

/** What `qc item … --json` said: { ok, json } or { ok: false, error, kind, unsupported }. */
export function parse(r) {
  if (r?.code === 0) {
    try { return { ok: true, json: JSON.parse(r.stdout) }; } catch { return { ok: false, error: `${cli()} item said something unexpected` }; }
  }
  const err = `${r?.stderr ?? ""}`.trim();
  if (/unrecognized subcommand|unknown command|invalid subcommand/i.test(err) && /item/.test(err)) return { ok: false, unsupported: true, error: "this core has no items" };
  try {
    const e = JSON.parse(err.split("\n").find((l) => l.startsWith("{")) ?? "").error;
    if (e?.kind) return { ok: false, kind: e.kind, error: `${e.message ?? e.kind}${e.hint ? ` (${e.hint})` : ""}` };
  } catch { /* plain text below */ }
  return { ok: false, error: err.split("\n")[0] || `${cli()} item failed (exit ${r?.code})` };
}

async function call(ctx, args) {
  try { await named(); return parse(await ctx.qc(["item", ...args, "--json"])); } catch (e) { return { ok: false, error: String(e?.message ?? e) }; }
}

/** `qc item ls --agent bot:<id>`: the items of all the bot's conversations. */
export const listArgs = (bot) => ["ls", "--agent", `bot:${bot}`];
/** New task: `qc item add --bot <id> --title … [--description …] --status in-progress|planned`. */
export function addArgs(bot, title, description, status) {
  return ["add", "--bot", bot, ...flag("title", title), ...(description ? flag("description", description) : []), "--status", status];
}

/** The bot's items: open ones by status (Needs you first), then the closed, the latest change first. */
export const sorted = (items) => [...(items ?? [])].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || (b.updated_ms ?? 0) - (a.updated_ms ?? 0));

/** What New task says once the core took it. */
export function added(r, status) {
  const id = r.item?.id ?? "the task";
  if (status === "planned") return `${id} is planned: the bot starts on it when you write to it there, or it moves it on.`;
  return r.terminal ? `${id} started in its own conversation (${r.terminal}).` : `${id} waits for the bot: it starts when one of its conversations frees up.`;
}

function look(bot, ctx, cx) {
  const s = ctx.state;
  if (s.looking) return;
  s.looking = true;
  cx.spawn(async (next) => {
    const r = await call(ctx, listArgs(bot.id));
    s.looking = false;
    s.unsupported = Boolean(r.unsupported);
    if (r.ok) {
      s.items = r.json.items ?? [];
      s.error = null;
      s.misses = 0;
    } else {
      s.misses = (s.misses ?? 0) + 1;
      if (s.items === null) s.items = [];
      // A core restarting is said only when it lasts.
      if (!PASSING.has(r.kind) || s.misses >= 2) s.error = r.error;
    }
    next.notify();
  });
}

/** New task. A lost answer is looked up first: an item with that title made
 *  since it was sent is the one sent (the core's own advice), so it isn't added twice. */
function add(bot, ctx, status, cx) {
  const s = ctx.state;
  const title = s.title.value().trim();
  const description = s.description.value().trim();
  if (!title || s.adding) return;
  s.adding = status;
  s.error = null;
  cx.notify();
  cx.spawn(async (next) => {
    let r = null;
    if (s.sent && s.sent.title === title) {
      const l = await call(ctx, listArgs(bot.id));
      const made = l.ok ? (l.json.items ?? []).find((i) => i.title === title && (i.created_ms ?? 0) >= s.sent.at - SLACK_MS) : null;
      if (made) r = { ok: true, json: { item: made, terminal: null, found: true } };
    }
    if (!r) {
      s.sent = { title, at: Date.now() };
      r = await call(ctx, addArgs(bot.id, title, description, status));
    }
    s.adding = null;
    if (r.ok) {
      s.sent = null;
      s.form = false;
      s.title.set_value("");
      s.description.set_value("");
      ctx.setNote?.(r.json.found ? `${r.json.item.id} was added already.` : added(r.json, status));
      look(bot, ctx, next);
    } else {
      if (!(r.kind == null || PASSING.has(r.kind))) s.sent = null;
      s.error = r.error;
    }
    next.notify();
  });
}

const control = (el) => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation());

function button(t, id, label, onClick, { primary = false, disabled = false } = {}) {
  const on = primary && !disabled;
  return control(div().id(id).h(28).px(12).rounded(7).flex().items_center().flex_none()
    .border_1().border_color(on ? t.solid : t.border).bg(on ? t.solid : t.raised)
    .text_size(12.5).font_medium().text_color(on ? t.solid_foreground : disabled ? t.dim : t.foreground)
    .when(!disabled, (b) => b.cursor_pointer().hover((x) => x.opacity(0.88)).on_click(onClick))
    .child(label));
}

function row(t, ctx, item) {
  const color = t[TONE[item.status] ?? "dim"] ?? t.dim;
  const last = item.last_event;
  const line = last ? `${last.by === "owner" ? "You: " : last.kind === "ask" ? "asked: " : ""}${`${last.text ?? ""}`.split("\n")[0]}` : "";
  return control(h_flex().id(`bot-tasks-row-${item.id}`).w_full().gap(10).px(10).py(7).rounded(8).items_center()
    .cursor_pointer().hover((x) => x.bg(t.hover)).on_click(() => ctx.run(`items.open-${item.id}`))
    .child(div().flex_none().px(6).h(18).rounded(5).flex().items_center().text_size(10.5).font_medium()
      .bg(`${color}22`).text_color(color).child(WORDS[item.status] ?? item.status))
    .child(v_flex().flex_1().min_w(0).gap(1)
      .child(div().truncate().text_size(13).text_color(t.foreground).child(item.title))
      .when(Boolean(line), (el) => el.child(div().truncate().text_size(11.5).text_color(t.dim).child(line))))
    .when(item.open_questions > 0, (el) => el.child(div().flex_none().text_size(11).text_color(t.accent)
      .child(`${item.open_questions} ?`)))
    .child(div().flex_none().text_size(11).text_color(t.dim).child(item.id)));
}

function form(t, bot, ctx) {
  const s = ctx.state;
  const ready = Boolean(s.title.value().trim()) && !s.adding;
  return v_flex().id("bot-tasks-form").w_full().p(12).gap(8).rounded(9).border_1().border_color(t.border).bg(t.raised)
    .child(div().text_size(12.5).font_semibold().child(`A new task for ${bot.fields?.name || bot.id}`))
    .child(control(div().id("bot-tasks-title").w_full().child(Input.new(s.title).w_full().h(28).px(8).rounded(6).border_1()
      .border_color(t.input ?? t.border).bg(t.background).text_size(12.5).text_color(t.foreground))))
    .child(control(div().id("bot-tasks-description").w_full().child(Textarea.new(s.description).w_full().px(8).py(6).rounded(6).border_1()
      .border_color(t.input ?? t.border).bg(t.background).text_size(12.5).text_color(t.foreground))))
    .child(h_flex().gap(8).items_center()
      .child(div().flex_1().min_w(0).text_size(11).text_color(t.dim)
        .child("Its own conversation with the bot: answers and comments go there, never to its direct one."))
      .child(button(t, "bot-tasks-back", "Back", (_e, cx) => { s.form = false; cx.notify(); }))
      .child(button(t, "bot-tasks-plan", s.adding === "planned" ? "Adding…" : "Plan", (_e, cx) => add(bot, ctx, "planned", cx), { disabled: !ready }))
      .child(button(t, "bot-tasks-start", s.adding === "in-progress" ? "Adding…" : "Start now", (_e, cx) => add(bot, ctx, "in-progress", cx), { primary: true, disabled: !ready })));
}

export default {
  id: "tasks",
  title: "Tasks",
  order: 25,
  init(_bot, ctx) {
    const s = ctx.state;
    Object.assign(s, { items: null, error: null, unsupported: false, looking: false, misses: 0, ticks: 0, form: false, adding: null, sent: null });
    s.title = InputState.new({ placeholder: "What should it do?" });
    s.description = TextareaState.new({ placeholder: "Details, and when it's done (optional)", rows: 3 });
    s.title.on("change", (_e, cx) => cx.notify());
  },
  tick(bot, ctx, cx) {
    const s = ctx.state;
    s.ticks += 1;
    if (s.items === null || s.ticks % LOOK_TICKS === 0) look(bot, ctx, cx);
  },
  render(bot, ctx) {
    const t = ctx.t;
    const s = ctx.state;
    const items = sorted(s.items);
    const open = items.filter((i) => i.status !== "done" && i.status !== "cancelled");
    const needs = items.filter((i) => i.status === "needs-you").length;
    const head = h_flex().w_full().gap(8).items_center()
      .child(div().text_size(13).font_semibold().child("Tasks"))
      .child(div().text_size(12).text_color(needs ? t.accent : t.dim)
        .child(needs ? `${needs} need${needs === 1 ? "s" : ""} you · ${open.length} open` : `${open.length} open`))
      .child(div().flex_1())
      .when(!s.form && !s.unsupported, (el) => el.child(button(t, "bot-tasks-new", "New task", (_e, cx) => {
        s.form = true;
        s.title.focus();
        cx.notify();
      }, { primary: true })));
    let body;
    if (s.unsupported) body = [div().text_size(12.5).text_color(t.dim).child("This core has no items: tasks come with a newer core.")];
    else if (s.items === null) body = [div().text_size(12.5).text_color(t.dim).child("Loading…")];
    else if (!items.length) body = [div().id("bot-tasks-empty").text_size(12.5).line_height("18px").text_color(t.dim).child("No tasks yet. New task gives the bot one, in a conversation of its own.")];
    else body = items.map((i) => row(t, ctx, i));
    return v_flex().id("bot-tasks").w_full().gap(8).p(4)
      .child(head)
      .when(Boolean(s.form), (el) => el.child(form(t, bot, ctx)))
      .when(Boolean(s.error), (el) => el.child(div().id("bot-tasks-error").text_size(12).text_color(t.blocked).child(s.error)))
      .child(v_flex().w_full().gap(1).children(body))
      .child(div().text_size(11).text_color(t.dim)
        .child(`A task opens in the Items window. Agents and bots see them with ${cli()} item ls --agent bot:${bot.id}.`));
  },
};
