// The Mail window: conversations on the left (as Settings lists its
// sections), the open one on the right with its marks and the answer field.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Textarea, TextView } from "gpui-base";
import { avatar, button, chip, control, enter, icon, iconButton, pill, RISE_PX, TRANSPARENT } from "./kit.js";
import { NOTICE, OWNER, firstLine, mark, when } from "../lib/model.js";

export const WINDOW_W = 860;
export const WINDOW_H = 600;
const LIST_W = 290;

function heading(t, m, unread) {
  return h_flex().px(14).pt(14).pb(10).gap(8).items_center()
    .child(div().text_size(16).font_semibold().child("Mail"))
    .when(unread > 0, (el) => el.child(div().text_size(12).text_color(t.dim).child(`${unread} unread`)))
    .child(div().flex_1())
    .child(iconButton(t, "mail-new", "plus", "New letter", (_e, cx) => m.compose(cx)));
}

function row(t, m, c, now) {
  const person = m.person(c.peer ?? NOTICE);
  const on = m.screen === "thread" && m.thread === c.id;
  const last = c.last;
  const prefix = last.from === OWNER ? "You: " : last.from === NOTICE ? "↩ " : "";
  const bold = c.unread > 0;
  return control(enter(h_flex().id(`mail-th-${c.id}`).gap(10).px(10).py(8).rounded(8).items_center()
    .bg(on ? t.raised : TRANSPARENT).cursor_pointer().hover((s) => s.bg(on ? t.raised : t.hover))
    .on_click((_e, cx) => m.open(c.id, cx))
    .child(avatar(t, person))
    .child(v_flex().flex_1().min_w(0).gap(2)
      .child(h_flex().gap(6).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(13.5).when(bold, (d) => d.font_semibold())
          .text_color(t.foreground).child(person.name))
        .child(div().flex_none().text_size(11).text_color(bold ? t.accent : t.dim).child(when(c.at, now))))
      .child(h_flex().gap(6).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(bold ? t.muted : t.dim)
          .child(`${prefix}${firstLine(last.text, 80)}`))
        .when(Boolean(c.card), (el) => el.child(chip(t, `card ${c.card}`)))
        .when(c.unread > 0, (el) => el.child(pill(t, `mail-unread-${c.id}`, c.unread)))))));
}

function sidebar(t, m, list, unread, now) {
  const body = list.length
    ? list.map((c) => row(t, m, c, now))
    : [div().px(12).py(18).text_size(12.5).line_height("18px").text_color(t.dim)
      .child(m.loading ? "Loading…" : "No mail yet. Agents write to you with mail; start one with +.")];
  return v_flex().flex_none().w(LIST_W).h_full().border_r(1).border_color(t.border)
    .child(heading(t, m, unread))
    .child(div().id("mail-list").flex_1().min_h(0).overflow_y_scroll().child(v_flex().px(6).pb(10).gap(1).children(body)));
}

function header(t, m, person, extra) {
  return h_flex().flex_none().h(58).px(18).gap(10).items_center().border_b(1).border_color(t.border)
    .child(avatar(t, person, 32))
    .child(v_flex().flex_1().min_w(0).gap(1)
      .child(div().truncate().text_size(14).font_semibold().child(person.name))
      .child(div().truncate().text_size(11.5).text_color(t.dim)
        .child([person.place, person.address, person.live ? null : "gone"].filter(Boolean).join(" · "))))
    .children(extra)
    .child(iconButton(t, "mail-close", "x", "Close (Esc)", () => m.dismiss()));
}

function replyRef(t, m, msg, byId) {
  const asked = msg.in_reply_to ? byId.get(msg.in_reply_to) : null;
  if (!asked) return null;
  return h_flex().gap(5).items_center().max_w(460).text_size(11).text_color(t.dim)
    .child(svg(icon("reply")).size(11).text_color(t.dim))
    .child(div().min_w(0).truncate().child(`${asked.from === OWNER ? "You" : m.person(asked.from).name}: ${firstLine(asked.text, 70)}`));
}

const TONE = (t) => ({ dim: t.dim, accent: t.accent, blocked: t.blocked });

function message(t, m, msg, byId, now) {
  const id = `mail-msg-${msg.id}`;
  if (msg.from === NOTICE) {
    return enter(h_flex().id(id).w_full().px(20).py(6).justify_center()
      .child(h_flex().gap(6).px(10).py(4).rounded(7).bg(t.raised).max_w(520).items_center()
        .text_size(11.5).text_color(t.muted)
        .child(svg(icon("undo")).size(12).text_color(t.blocked))
        .child(div().min_w(0).child(msg.text))), RISE_PX);
  }
  const mine = msg.from === OWNER;
  const body = TextView.markdown(id + "-text", msg.text).raw_html(false).selectable(true);
  const bubble = div().max_w(520).px(12).py(8).rounded(10).text_size(13).line_height("19px")
    .bg(mine ? t.selected : t.surface).border_1().border_color(mine ? t.selected : t.border).text_color(t.foreground)
    .child(body);
  const ref = replyRef(t, m, msg, byId);
  const meta = h_flex().gap(6).items_center().text_size(11).text_color(t.dim).child(when(msg.created_ms, now));
  let why = null;
  if (mine) {
    const k = mark(msg);
    const color = TONE(t)[k.tone] ?? t.dim;
    meta.child(h_flex().id(`${id}-mark`).gap(3).items_center().text_color(color)
      .when(Boolean(k.icon) && k.icon !== "check" && k.icon !== "check-check", (el) => el.child(svg(icon(k.icon)).size(11).text_color(color)))
      .child(k.text).opacity(1).transition("opacity", { duration: 220, from: 0.3 }));
    if (k.why) why = div().max_w(520).text_size(11).text_color(color).child(k.tone === "blocked" ? `Returned: ${k.why}. It went nowhere else.` : `Waiting: ${k.why}`);
  } else if (msg.state === "delivered") {
    meta.child(div().size(6).rounded(3).bg(t.accent));
  }
  return enter(v_flex().id(id).w_full().px(20).py(5).gap(4).when(mine, (el) => el.items_end()).when(!mine, (el) => el.items_start())
    .when(Boolean(ref), (el) => el.child(ref))
    .child(bubble)
    .child(meta)
    .when(Boolean(why), (el) => el.child(why)), RISE_PX);
}

function composer(t, m, { placeholder, hint, disabled }) {
  const text = m.draft.value().trim();
  return v_flex().flex_none().px(18).pt(10).pb(14).gap(8).border_t(1).border_color(t.border)
    .child(control(Textarea.new(m.draft).w_full().px(10).py(8).rounded(9).border_1()
      .border_color(m.draftFocused ? t.accent : t.input).bg(t.background).text_size(13).text_color(t.foreground)))
    .child(h_flex().gap(8).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(m.sendError ? t.blocked : t.dim)
        .child(m.sendError ?? hint ?? placeholder))
      .child(button(t, "mail-send", m.sending ? "Sending…" : "Send", (_e, cx) => m.submit(cx),
        { primary: true, disabled: disabled || !text || m.sending, glyph: "send" })));
}

function threadPane(t, m, c, now) {
  const person = m.person(c.peer ?? NOTICE);
  const byId = new Map(c.messages.map((x) => [x.id, x]));
  const route = m.route(c);
  const extra = c.card ? [chip(t, `card ${c.card}`)] : [];
  const gone = route && !m.person(route.to).live;
  const hint = !route
    ? "Nobody to answer here."
    : gone
      ? `${person.name} is gone: mail to it would come back.`
      : route.kind === "reply"
      ? `Answers ${route.id} · ${m.cli} mail reply ${route.id} · ${m.sendKey} to send`
      : `Goes to ${person.name} in this conversation · ${m.sendKey} to send`;
  return v_flex().flex_1().min_w(0).h_full()
    .child(header(t, m, person, extra))
    .child(div().id("mail-msgs").flex_1().min_h(0).overflow_y_scroll().track_scroll(m.scroll).pt(8).pb(8)
      .children(c.messages.map((msg) => message(t, m, msg, byId, now))))
    .child(composer(t, m, { placeholder: "Write an answer…", hint, disabled: !route || gone }));
}

function newPane(t, m, agents) {
  const pick = (a) => {
    const person = m.person(a.address);
    const on = m.selected === a.address;
    return control(h_flex().id(`mail-to-${a.address}`).gap(10).px(10).py(7).rounded(8).items_center()
      .bg(on ? t.raised : TRANSPARENT).border_1().border_color(on ? t.accent : TRANSPARENT)
      .cursor_pointer().hover((s) => s.bg(t.raised)).on_click((_e, cx) => m.choose(a.address, cx))
      .child(avatar(t, person, 28))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_size(13).child(person.name))
        .child(div().truncate().text_size(11.5).text_color(t.dim).child([person.place, a.address].filter(Boolean).join(" · "))))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(a.status ?? "")));
  };
  const picked = m.selected ? m.person(m.selected) : null;
  return v_flex().flex_1().min_w(0).h_full()
    .child(h_flex().flex_none().h(58).px(18).gap(10).items_center().border_b(1).border_color(t.border)
      .child(div().flex_1().text_size(14).font_semibold().child("New letter"))
      .child(iconButton(t, "mail-close", "x", "Close (Esc)", () => m.dismiss())))
    .child(div().px(18).pt(14).pb(6).text_size(12).font_semibold().text_color(t.dim).child("TO"))
    .child(div().id("mail-agents").flex_1().min_h(0).overflow_y_scroll()
      .child(v_flex().px(12).pb(10).gap(2).children(agents.length
        ? agents.map(pick)
        : [div().px(8).py(10).text_size(12.5).text_color(t.dim).child("No agents on this computer. Start one, then write to it here.")])))
    .child(composer(t, m, {
      placeholder: picked ? `To ${picked.name}` : "Choose who gets it",
      hint: picked ? `To ${picked.name} · a new conversation · ${m.sendKey} to send` : "Choose who gets it",
      disabled: !picked,
    }));
}

function emptyPane(t, m) {
  return v_flex().flex_1().min_w(0).h_full()
    .child(h_flex().flex_none().h(58).px(18).items_center().justify_end().child(iconButton(t, "mail-close", "x", "Close (Esc)", () => m.dismiss())))
    .child(v_flex().flex_1().items_center().justify_center().gap(10).text_color(t.dim)
      .child(svg(icon("mail")).size(28).text_color(t.dim))
      .child(div().text_size(13).child(m.unsupported ? "This herdr-core has no mail." : "Choose a conversation, or write a new letter."))
      .when(!m.unsupported, (el) => el.child(button(t, "mail-new-big", "New letter", (_e, cx) => m.compose(cx), { glyph: "plus" }))));
}

export function mailWindow(t, m, { list, unread, agents, now }) {
  const open = m.screen === "thread" ? list.find((c) => c.id === m.thread) : null;
  const right = m.screen === "new" ? newPane(t, m, agents) : open ? threadPane(t, m, open, now) : emptyPane(t, m);
  return enter(h_flex().id("mail").track_focus(m.handle).on_key_down((e, cx) => m.key(e, cx))
    .w(WINDOW_W).h(WINDOW_H).bg(t.popover).text_color(t.foreground)
    .child(sidebar(t, m, list, unread, now))
    .child(right));
}
