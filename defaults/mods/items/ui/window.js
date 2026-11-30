// The Items window: items by status on the left (Needs you first), the open
// one on the right: its feed with the person's marks, its open questions with
// their options, and the comment field.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Textarea, TextView } from "gpui-base";
import { avatar, button, chip, control, enter, field, icon, iconButton, RISE_PX, statusPill, TRANSPARENT } from "./kit.js";
import { OWNER, STATUS_WORDS, agentName, agentsOf, answerText, describe, firstLine, groups, isClosed, mark, openQuestions, preview, reachable, unseen, when } from "../lib/model.js";

export const WINDOW_W = 900;
export const WINDOW_H = 620;
const LIST_W = 320;
/** A description longer than this many lines folds behind More. */
const FOLD_LINES = 6;

const TONE = (t) => ({ dim: t.dim, accent: t.accent, blocked: t.blocked });

// ---- the list

function heading(t, m, c) {
  const agents = agentsOf(m.items());
  const chosen = agents.find((a) => a.address === m.agent);
  return v_flex().px(14).pt(14).pb(8).gap(8)
    .child(h_flex().gap(8).items_center()
      .child(div().text_size(16).font_semibold().child("Items"))
      .when(c.needsYou > 0, (el) => el.child(div().id("items-need-count").text_size(12).text_color(t.accent)
        .child(`${c.needsYou} need${c.needsYou === 1 ? "s" : ""} you`))))
    .when(agents.length > 1 || Boolean(m.agent), (el) => el.child(h_flex().child(chip(t, "items-filter",
      `${chosen ? agentName(chosen) : "All agents"} ▾`, { onClick: (_e, cx) => { m.picking = !m.picking; cx.notify(); } }))));
}

function agentPicker(t, m) {
  const pick = (address, label, live) => control(h_flex().id(`items-agent-${address ?? "all"}`).gap(8).px(10).py(6).rounded(7)
    .items_center().cursor_pointer().bg(m.agent === address ? t.raised : TRANSPARENT).hover((s) => s.bg(t.hover))
    .on_click((_e, cx) => m.filter(address, cx))
    .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(live === false ? t.dim : t.foreground).child(label)));
  return v_flex().px(6).pb(8).gap(1)
    .child(pick(null, "All agents", true))
    .children(agentsOf(m.items()).map((a) => pick(a.address, `${agentName(a)} · ${a.address}`, a.live)));
}

function row(t, m, item, now, seen) {
  const on = m.selected === item.id;
  const bold = unseen(item, seen);
  const chips = [];
  if (item.open_questions > 0) chips.push(chip(t, `items-q-${item.id}`, `${item.open_questions} ?`, { glyph: "help-circle", tone: "accent" }));
  if (item.agent?.live === false) chips.push(chip(t, `items-gone-${item.id}`, "gone"));
  if (item.returned) chips.push(chip(t, `items-returned-${item.id}`, "returned", { glyph: "undo", tone: "blocked" }));
  return control(enter(h_flex().id(`items-row-${item.id}`).gap(10).px(10).py(7).rounded(8).items_center()
    .bg(on ? t.raised : TRANSPARENT).cursor_pointer().hover((s) => s.bg(on ? t.raised : t.hover))
    .on_click((_e, cx) => m.open(item.id, cx))
    .child(avatar(t, item.agent, 28))
    .child(v_flex().flex_1().min_w(0).gap(2)
      .child(h_flex().gap(6).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(13).when(bold, (d) => d.font_semibold())
          .text_color(t.foreground).child(item.title))
        .child(div().flex_none().text_size(11).text_color(bold ? t.accent : t.dim).child(when(item.updated_ms, now))))
      .child(h_flex().gap(5).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(bold ? t.muted : t.dim)
          .child(`${agentName(item.agent)} · ${preview(item)}`))
        .children(chips)))));
}

function group(t, m, g, now, seen) {
  const folded = g.id === "closed" && !m.closedOpen;
  if (!g.items.length && g.id !== "needs-you") return null;
  const head = h_flex().id(`items-group-${g.id}`).px(10).pt(10).pb(4).gap(6).items_center()
    .text_size(11).font_semibold().text_color(g.id === "needs-you" ? t.accent : t.dim)
    .child(`${g.title.toUpperCase()}`)
    .child(div().text_color(t.dim).child(String(g.items.length)))
    .when(g.id === "closed", (el) => control(el.cursor_pointer().on_click((_e, cx) => { m.closedOpen = !m.closedOpen; cx.notify(); })
      .child(div().text_color(t.dim).child(folded ? "▸" : "▾"))));
  const body = g.id === "needs-you" && !g.items.length
    ? [div().px(10).pb(4).text_size(12).text_color(t.dim).child("Nothing needs you.")]
    : folded ? [] : g.items.map((i) => row(t, m, i, now, seen));
  return v_flex().gap(1).child(head).children(body);
}

function sidebar(t, m, c, now, seen) {
  const items = m.items();
  let body;
  if (m.picking) body = [agentPicker(t, m)];
  else if (!items.length) {
    body = [div().px(12).py(18).text_size(12.5).line_height("18px").text_color(t.dim)
      .child(m.loading ? "Loading…" : m.unsupported ? "This core has no items." : m.error ? m.error
        : `No items yet. Agents add them with ${m.cli} item add; a bot's card adds one for the bot.`)];
  } else body = groups(items, m.agent).map((g) => group(t, m, g, now, seen)).filter(Boolean);
  return v_flex().flex_none().w(LIST_W).h_full().border_r(1).border_color(t.border)
    .child(heading(t, m, c))
    .when(Boolean(m.error) && items.length > 0, (el) => el.child(div().px(14).pb(6).text_size(11.5).text_color(t.blocked).child(m.error)))
    .child(div().id("items-list").flex_1().min_h(0).overflow_y_scroll().child(v_flex().px(6).pb(10).children(body)));
}

// ---- the card

function header(t, m, item) {
  const closed = isClosed(item.status);
  const place = [item.agent?.bot ? `bot ${item.agent.bot}` : null, item.agent?.address, item.agent?.live === false ? "gone" : null].filter(Boolean).join(" · ");
  return h_flex().flex_none().h(60).px(18).gap(10).items_center().border_b(1).border_color(t.border)
    .child(avatar(t, item.agent, 32))
    .child(v_flex().flex_1().min_w(0).gap(1)
      .child(h_flex().gap(8).items_center()
        .child(div().id("items-card-title").min_w(0).truncate().text_size(14).font_semibold().child(item.title))
        .child(statusPill(t, "items-card-status", item.status, STATUS_WORDS[item.status] ?? item.status)))
      .child(div().truncate().text_size(11.5).text_color(t.dim)
        .child(`${agentName(item.agent)} · ${place} · ${item.id} · v${item.version}`)))
    .when(!closed, (el) => el
      .child(button(t, "items-done", "Done…", (_e, cx) => m.openDialog("done", cx), { disabled: Boolean(m.busy) }))
      .child(button(t, "items-cancel", "Cancel…", (_e, cx) => m.openDialog("cancel", cx), { disabled: Boolean(m.busy), danger: true })))
    .child(iconButton(t, "items-close", "x", "Close (Esc)", () => m.dismiss()));
}

function details(t, m, item) {
  const parts = [];
  if (item.description) {
    const lines = item.description.split("\n");
    const long = lines.length > FOLD_LINES || item.description.length > 600;
    const open = m.expanded?.has(item.id);
    const text = long && !open ? `${lines.slice(0, FOLD_LINES).join("\n").slice(0, 600)}…` : item.description;
    parts.push(div().text_size(12.5).line_height("18px").text_color(t.foreground)
      .child(TextView.markdown(`items-desc-${item.id}`, text).raw_html(false).selectable(true)));
    if (long) {
      parts.push(control(div().id("items-more").text_size(11.5).text_color(t.accent).cursor_pointer()
        .on_click((_e, cx) => { m.expanded = m.expanded ?? new Set(); if (open) m.expanded.delete(item.id); else m.expanded.add(item.id); cx.notify(); })
        .child(open ? "Less" : "More")));
    }
  }
  if (item.done_means) parts.push(div().text_size(12).text_color(t.muted).child(`Done when: ${item.done_means}`));
  if (item.note) parts.push(div().text_size(12).text_color(t.muted).child(`${STATUS_WORDS[item.status] ?? item.status}: ${item.note}`));
  if (item.links?.length) {
    parts.push(h_flex().gap(5).flex_wrap().children(item.links.map((l, n) => chip(t, `items-link-${n}`, firstLine(l.ref, 60),
      { glyph: "link", onClick: l.kind === "url" ? () => m.openLink(l) : null }))));
  }
  return v_flex().id("items-details").w_full().px(20).pt(12).pb(6).gap(6).children(parts);
}

function markLine(t, id, mail) {
  const k = mark(mail);
  if (!k) return { meta: null, why: null };
  const color = TONE(t)[k.tone] ?? t.dim;
  const meta = h_flex().id(`${id}-mark`).gap(3).items_center().text_color(color)
    .when(k.icon === "clock" || k.icon === "undo" || k.icon === "x", (el) => el.child(svg(icon(k.icon)).size(11).text_color(color)))
    .child(k.text).opacity(1).transition("opacity", { duration: 220, from: 0.3 });
  let why = null;
  if (mail.state === "bounced") why = `Returned: ${k.why}. It went nowhere else.`;
  else if (mail.state === "none") why = `Not sent: ${k.why ?? "nobody to send it to"}.`;
  else if (k.why) why = `Waiting: ${k.why}`;
  return { meta, why: why ? div().max_w(520).text_size(11).text_color(color).child(why) : null };
}

function questionCard(t, q) {
  const state = q.state === "withdrawn" ? `withdrawn (${q.withdrawn?.why ?? "closed"})` : q.state === "answered" ? `→ ${answerText(q, q.answer)}` : "open";
  return v_flex().gap(3).px(10).py(7).rounded(8).bg(t.surface).border_1().border_color(t.border)
    .child(h_flex().gap(6).items_center()
      .child(div().flex_none().text_size(11).font_semibold().text_color(t.dim).child(q.id))
      .child(div().flex_1().min_w(0).text_size(12.5).text_color(q.state === "withdrawn" ? t.dim : t.foreground).child(q.prompt)))
    .children((q.options ?? []).map((o, n) => div().text_size(11.5).text_color(t.muted)
      .child(`${n + 1}. ${o.label}${q.recommended === n + 1 ? " (recommended)" : ""}${o.detail ? ` — ${o.detail}` : ""}`)))
    .child(div().text_size(11).text_color(q.state === "answered" ? t.accent : t.dim).child(state));
}

function event(t, m, item, e, now) {
  const id = `items-ev-${e.id}`;
  const d = describe(e, item);
  const mine = e.by === OWNER;
  const who = mine ? "You" : agentName(item.agent);
  if (e.kind === "status" || e.kind === "created" || e.kind === "edited" || e.kind === "link") {
    const line = `${who} · ${d.line}${d.body ? ` · ${firstLine(d.body, 80)}` : ""} · ${when(e.at_ms, now)}`;
    const { meta, why } = markLine(t, id, e.mail);
    return enter(v_flex().id(id).w_full().px(20).py(4).items_center().gap(2)
      .child(div().px(10).py(3).rounded(7).bg(t.raised).max_w(560).text_size(11.5).text_color(t.muted).child(line))
      .when(Boolean(meta), (el) => el.child(h_flex().text_size(11).child(meta)))
      .when(Boolean(why), (el) => el.child(why)), RISE_PX);
  }
  const bubble = v_flex().max_w(540).px(12).py(8).gap(6).rounded(10).text_size(13).line_height("19px")
    .bg(mine ? t.selected : t.surface).border_1().border_color(mine ? t.selected : t.border).text_color(t.foreground)
    .when(e.kind === "answer", (el) => el.child(div().text_size(11).text_color(t.dim).child("Your answer")))
    .when(Boolean(d.body), (el) => el.child(TextView.markdown(`${id}-text`, d.body).raw_html(false).selectable(true)))
    .when(Boolean(d.questions?.length), (el) => el.children(d.questions.map((q) => questionCard(t, q))));
  const meta = h_flex().gap(6).items_center().text_size(11).text_color(t.dim)
    .child(`${who} · ${when(e.at_ms, now)}`);
  const { meta: mk, why } = markLine(t, id, e.mail);
  if (mk) meta.child(mk);
  return enter(v_flex().id(id).w_full().px(20).py(5).gap(4).when(mine, (el) => el.items_end()).when(!mine, (el) => el.items_start())
    .when(e.kind === "ask", (el) => el.child(h_flex().gap(5).items_center().text_size(11).text_color(t.accent)
      .child(svg(icon("help-circle")).size(11).text_color(t.accent)).child("asked you")))
    .child(bubble)
    .child(meta)
    .when(Boolean(why), (el) => el.child(why)), RISE_PX);
}

function option(t, m, q, o, n, disabled) {
  const picked = m.picks.get(q.id) === n;
  const recommended = q.recommended === n;
  return control(v_flex().id(`items-opt-${q.id}-${n}`).px(10).py(5).rounded(7).gap(1).max_w(260)
    .border_1().border_color(picked || recommended ? t.accent : t.border).bg(picked ? t.selected : t.raised)
    .when(!disabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => m.choose(q, n, cx)))
    .child(h_flex().gap(6).items_center()
      .child(div().text_size(12.5).font_medium().text_color(disabled ? t.dim : t.foreground).child(`${n}. ${o.label}`))
      .when(recommended, (el) => el.child(div().text_size(10).text_color(t.accent).child("recommended"))))
    .when(Boolean(o.detail), (el) => el.child(div().text_size(11).text_color(t.dim).child(o.detail))));
}

function questions(t, m, item) {
  const open = openQuestions(item);
  if (!open.length) return null;
  const gone = !reachable(item);
  const disabled = gone || Boolean(m.busy);
  const blocks = open.map((q) => {
    const own = m.own.get(q.id);
    return v_flex().id(`items-question-${q.id}`).gap(6)
      .child(h_flex().gap(6).items_center()
        .child(svg(icon("help-circle")).size(13).text_color(t.accent))
        .child(div().flex_1().min_w(0).text_size(13).font_semibold().child(q.prompt)))
      .when((q.options ?? []).length > 0, (el) => el.child(h_flex().gap(6).flex_wrap()
        .children(q.options.map((o, i) => option(t, m, q, o, i + 1, disabled)))))
      .child(h_flex().gap(8).items_center()
        .child(control(div().id(`items-own-${q.id}`).text_size(11.5).text_color(disabled ? t.dim : t.accent)
          .when(!disabled, (el) => el.cursor_pointer().on_click((_e, cx) => m.toggleOwn(q, cx)))
          .child(own ? "No own answer" : (q.options ?? []).length ? "Own answer…" : "Answer…"))))
      .when(Boolean(own), (el) => el.child(field(t, `items-own-field-${q.id}`, own)));
  });
  const chosen = m.answers().length;
  const several = open.length > 1 || m.own.size > 0;
  const send = several ? button(t, "items-send-answers", m.busy === "answer" ? "Sending…" : `Send answers (${chosen}/${open.length})`,
    (_e, cx) => m.sendAnswers(cx), { primary: true, disabled: disabled || chosen === 0, glyph: "send" }) : null;
  return v_flex().id("items-questions").flex_none().px(18).py(10).gap(12).border_t(1).border_color(t.border).bg(t.background)
    .children(blocks)
    .when(gone, (el) => el.child(div().text_size(11.5).text_color(t.blocked)
      .child(`${agentName(item.agent)} is gone: nothing can reach it. Cancel it or mark it done.`)))
    .when(m.busy === "answer" && !several, (el) => el.child(div().text_size(11.5).text_color(t.dim).child("Sending…")))
    .when(Boolean(send), (el) => el.child(h_flex().justify_end().child(send)));
}

function dialog(t, m) {
  if (!m.dialog) return null;
  const done = m.dialog.kind === "done";
  const text = m.reason.value().trim();
  return v_flex().id("items-dialog").flex_none().px(18).py(10).gap(8).border_t(1).border_color(t.border).bg(t.raised)
    .child(div().text_size(12.5).font_semibold().child(done ? "Mark it done: a note, if you like" : "Cancel it: why (the agent gets this)"))
    .child(field(t, "items-reason", m.reason))
    .child(h_flex().gap(8).justify_end()
      .child(button(t, "items-dialog-back", "Back", (_e, cx) => { m.dialog = null; cx.notify(); }))
      .child(button(t, "items-dialog-go", m.busy ? "Sending…" : done ? "Done" : "Cancel item", (_e, cx) => m.finish(cx),
        { primary: true, disabled: Boolean(m.busy) || (!done && !text) })));
}

function composer(t, m, item) {
  const text = m.draft.value().trim();
  const gone = !reachable(item);
  const where = item.agent?.bot ? "in this task's conversation" : "in its terminal";
  const hint = gone
    ? `${agentName(item.agent)} is gone: a comment is kept here, nobody gets it.`
    : `Goes to ${agentName(item.agent)} ${where} · ${m.sendKey}`;
  return v_flex().flex_none().px(18).pt(10).pb(14).gap(8).border_t(1).border_color(t.border)
    .child(control(Textarea.new(m.draft).w_full().px(10).py(8).rounded(9).border_1()
      .border_color(m.draftFocused ? t.accent : t.input).bg(t.background).text_size(13).text_color(t.foreground)))
    .child(h_flex().gap(8).items_center()
      .child(div().id("items-note").flex_1().min_w(0).truncate().text_size(11.5).text_color(m.note ? t.blocked : t.dim)
        .child(m.note ?? hint))
      .child(button(t, "items-comment", m.busy === "comment" ? "Sending…" : "Comment", (_e, cx) => m.comment(cx),
        { primary: true, disabled: !text || Boolean(m.busy), glyph: "send" })));
}

function cardPane(t, m, now) {
  const item = m.item();
  if (!item) {
    return v_flex().flex_1().min_w(0).h_full()
      .child(h_flex().flex_none().h(60).px(18).items_center().justify_end().child(iconButton(t, "items-close", "x", "Close (Esc)", () => m.dismiss())))
      .child(v_flex().flex_1().items_center().justify_center().text_size(13).text_color(m.cardError ? t.blocked : t.dim)
        .child(m.cardError ?? "Loading…"));
  }
  const events = m.card?.events ?? [];
  return v_flex().flex_1().min_w(0).h_full()
    .child(header(t, m, item))
    .child(div().id("items-feed").flex_1().min_h(0).overflow_y_scroll().track_scroll(m.scroll).pb(8)
      .child(details(t, m, item))
      .children(events.map((e) => event(t, m, item, e, now))))
    .when(Boolean(questions(t, m, item)), (el) => el.child(questions(t, m, item)))
    .when(Boolean(m.dialog), (el) => el.child(dialog(t, m)))
    .child(composer(t, m, item));
}

function emptyPane(t, m) {
  return v_flex().flex_1().min_w(0).h_full()
    .child(h_flex().flex_none().h(60).px(18).items_center().justify_end().child(iconButton(t, "items-close", "x", "Close (Esc)", () => m.dismiss())))
    .child(v_flex().flex_1().items_center().justify_center().gap(10).text_color(t.dim)
      .child(svg(icon("list-checks")).size(28).text_color(t.dim))
      .child(div().id("items-empty").text_size(13).child(m.unsupported ? "This core has no items." : "Choose an item.")));
}

export function itemsWindow(t, m, { counts, now, seen }) {
  const right = m.selected ? cardPane(t, m, now) : emptyPane(t, m);
  return enter(h_flex().id("items").track_focus(m.handle).on_key_down((e, cx) => m.key(e, cx))
    .w(WINDOW_W).h(WINDOW_H).bg(t.popover).text_color(t.foreground)
    .child(sidebar(t, m, counts, now, seen))
    .child(right));
}
