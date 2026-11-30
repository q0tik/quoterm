import { div, image, svg } from "gpui-kit";

export const MOD = "mail";
export const icon = (name) => `mods/${MOD}/icons/${name}.svg`;

// Things appear the way the limits panel does: a short fade, a few pixels of rise.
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

export function button(t, id, label, onClick, { primary = false, disabled = false, glyph = null } = {}) {
  const on = primary && !disabled;
  return control(div().id(id).h(30).px(12).gap(6).rounded(7).flex().items_center().flex_none()
    .border_1().border_color(on ? t.solid : t.border).bg(on ? t.solid : t.raised)
    .text_size(12.5).font_medium().text_color(on ? t.solid_foreground : disabled ? t.dim : t.foreground)
    .when(!disabled, (b) => b.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(onClick))
    .when(Boolean(glyph), (b) => b.child(svg(icon(glyph)).size(13).text_color(on ? t.solid_foreground : t.muted)))
    .child(label));
}

/** The unread count: an accent pill that pops in. */
export const pill = (t, id, n) => enter(div().id(id).flex_none().min_w(18).h(18).px(5).rounded(9).bg(t.accent)
  .flex().items_center().justify_center().text_size(11).font_semibold().text_color(t.accent_foreground).child(String(n)));

const STATUS = { working: "working", blocked: "blocked", done: "done", idle: "idle" };

/** An agent's tile: its program's icon, a status dot when it is live. */
export function avatar(t, person, size = 30) {
  const glyph = person.icon
    ? (person.tint ? svg(person.icon).size(size * 0.52).text_color(t.foreground) : image(person.icon).size(size * 0.52))
    : svg(icon("bot")).size(size * 0.52).text_color(person.live ? t.muted : t.dim);
  const dot = person.live && STATUS[person.status]
    ? div().absolute().right(-1).bottom(-1).size(9).rounded(5).border_2().border_color(t.popover).bg(t[STATUS[person.status]])
    : null;
  return div().relative().flex_none().size(size).rounded(8).bg(t.raised).border_1().border_color(t.border)
    .flex().items_center().justify_center().opacity(person.live ? 1 : 0.6)
    .child(glyph).when(Boolean(dot), (el) => el.child(dot));
}

export const chip = (t, text, glyph = "tag") => div().flex_none().h(18).px(6).gap(4).rounded(5).bg(t.raised)
  .border_1().border_color(t.border).flex().items_center().text_size(10.5).text_color(t.muted)
  .child(svg(icon(glyph)).size(10).text_color(t.dim)).child(text);
