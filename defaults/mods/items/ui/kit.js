// Small pieces of the Items window, in the Mail window's look (mods don't
// import each other, so this is mail's kit with this mod's icons).
import { div, svg } from "gpui-kit";
import { Input } from "gpui-base";

export const MOD = "items";
export const icon = (name) => `mods/${MOD}/icons/${name}.svg`;

// Things appear the way the Mail window does: a short fade, a few pixels of rise.
export const ENTRANCE = { duration: 180, easing: "ease-out" };
export const RISE_PX = 6;
export const TRANSPARENT = "#00000000";

/** Fades (and lifts) an element in the first time it shows. Give it a stable id. */
export const enter = (el, rise = 0) => {
  const e = el.opacity(1).transition("opacity", { ...ENTRANCE, from: 0 });
  return rise ? e.relative().top(0).transition("top", { ...ENTRANCE, from: rise }) : e;
};

/** A control inside the window: its press doesn't drag the window. */
export const control = (el) => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation());

export function iconButton(t, id, name, label, onClick) {
  return control(div().id(id).size(26).rounded(6).flex().items_center().justify_center().flex_none()
    .cursor_pointer().hover((s) => s.bg(t.hover)).tooltip(label).on_click(onClick)
    .child(svg(icon(name)).size(15).text_color(t.muted)));
}

export function button(t, id, label, onClick, { primary = false, disabled = false, danger = false, glyph = null } = {}) {
  const on = primary && !disabled;
  return control(div().id(id).h(28).px(11).gap(6).rounded(7).flex().items_center().flex_none()
    .border_1().border_color(on ? t.solid : t.border).bg(on ? t.solid : t.raised)
    .text_size(12.5).font_medium().text_color(on ? t.solid_foreground : disabled ? t.dim : danger ? t.blocked : t.foreground)
    .when(!disabled, (b) => b.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(onClick))
    .when(Boolean(glyph), (b) => b.child(svg(icon(glyph)).size(13).text_color(on ? t.solid_foreground : t.muted)))
    .child(label));
}

/** The needs-you count: an accent pill that pops in. */
export const pill = (t, id, n) => enter(div().id(id).flex_none().min_w(18).h(18).px(5).rounded(9).bg(t.accent)
  .flex().items_center().justify_center().text_size(11).font_semibold().text_color(t.accent_foreground).child(String(n)));

export const chip = (t, id, text, { glyph = null, tone = null, onClick = null } = {}) => {
  const color = tone ? t[tone] ?? t.muted : t.muted;
  return control(div().id(id).flex_none().h(18).px(6).gap(4).rounded(5).bg(t.raised)
    .border_1().border_color(t.border).flex().items_center().text_size(10.5).text_color(color)
    .when(Boolean(onClick), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click(onClick))
    .when(Boolean(glyph), (el) => el.child(svg(icon(glyph)).size(10).text_color(color)))
    .child(text));
};

/** An agent's tile: a bot glyph, dimmed when it can't be reached. */
export function avatar(t, agent, size = 30) {
  const live = agent?.live !== false;
  return div().relative().flex_none().size(size).rounded(8).bg(t.raised).border_1().border_color(t.border)
    .flex().items_center().justify_center().opacity(live ? 1 : 0.6)
    .child(svg(icon("bot")).size(size * 0.52).text_color(live ? t.muted : t.dim));
}

/** Status colors: needs you (accent), in progress (working), waiting (blocked), the rest dim. */
export const STATUS_TONE = { "needs-you": "accent", "in-progress": "working", waiting: "blocked", planned: "dim", done: "done", cancelled: "dim" };

export function statusPill(t, id, status, words) {
  const color = t[STATUS_TONE[status] ?? "dim"] ?? t.dim;
  return div().id(id).flex_none().px(6).h(18).rounded(5).flex().items_center().text_size(10.5).font_medium()
    .bg(`${color}22`).text_color(color).child(words);
}

/** A one-line text field. */
export function field(t, id, state, focused = false) {
  return control(div().id(id).w_full().child(Input.new(state).w_full().h(28).px(8).rounded(6).border_1()
    .border_color(focused ? t.accent : t.input ?? t.border).bg(t.background).text_size(12.5).text_color(t.foreground)));
}
