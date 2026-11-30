// Small pieces the card and its tabs share: buttons, fields, sections. Same
// look as the Mail window (a control's press doesn't drag the window).
import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { initials, tint } from "../lib/botfiles.js";

export const TRANSPARENT = "#00000000";

/** A control inside the card window: its press doesn't drag the window. */
export const control = (el) => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation());

export function button(t, id, label, onClick, { primary = false, disabled = false, danger = false } = {}) {
  const on = primary && !disabled;
  return control(div().id(id).h(28).px(12).gap(6).rounded(7).flex().items_center().flex_none()
    .border_1().border_color(on ? t.solid : t.border).bg(on ? t.solid : t.raised)
    .text_size(12.5).font_medium().text_color(on ? t.solid_foreground : disabled ? t.dim : danger ? t.blocked : t.foreground)
    .when(!disabled, (b) => b.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(onClick))
    .child(label));
}

export function iconButton(t, id, path, label, onClick) {
  return control(div().id(id).size(26).rounded(6).flex().items_center().justify_center().flex_none()
    .cursor_pointer().hover((s) => s.bg(t.hover)).tooltip(label).on_click(onClick)
    .child(svg(path).size(14).text_color(t.muted)));
}

/** A labelled row: the label and a hint on the left, the control on the right. */
export function row(t, label, hint, control_) {
  return h_flex().w_full().py(7).gap(14).items_start()
    .child(v_flex().w(170).flex_none().gap(2)
      .child(div().text_size(12.5).font_medium().text_color(t.foreground).child(label))
      .when(Boolean(hint), (el) => el.child(div().text_size(11).line_height("15px").text_color(t.dim).child(hint))))
    .child(div().flex_1().min_w(0).child(control_));
}

/** A one-line text field over an InputState. */
export function field(t, id, state, focused = false) {
  return control(div().id(id).w_full().child(Input.new(state).w_full().h(28).px(8).rounded(6).border_1()
    .border_color(focused ? t.accent : t.input ?? t.border).bg(t.background).text_size(12.5).text_color(t.foreground)));
}

/** Choices side by side; the chosen one raised. */
export function segmented(t, id, options, value, onPick) {
  return control(h_flex().id(id).p(2).gap(2).rounded(8).border_1().border_color(t.border).bg(t.background).flex_wrap()
    .children(options.map(([v, label]) => div().id(`${id}-${v || "none"}`).px(10).py(3).rounded(6).text_size(12).cursor_pointer()
      .when(v === value, (el) => el.bg(t.raised).text_color(t.foreground).border_1().border_color(t.border))
      .when(v !== value, (el) => el.text_color(t.muted).hover((s) => s.text_color(t.foreground)))
      .on_click((_e, cx) => onPick(v, cx))
      .child(label))));
}

export function section(t, title, ...children) {
  return v_flex().w_full().pt(14).gap(2)
    .child(div().pb(4).text_size(11.5).font_semibold().text_color(t.dim).child(title))
    .children(children.filter(Boolean));
}

/** A line of code-like text that wraps (the final command). */
export const mono = (t, id, text) => div().id(id).w_full().p(8).rounded(6).bg(t.background).border_1().border_color(t.border)
  .text_size(11.5).line_height("16px").font_family("monospace").text_color(t.muted).child(text);

/** A bot's picture (`asset`: an image() path) or its initials on a colored circle, `size` px. */
export function tile(t, bot, asset, size = 56) {
  if (asset) return image(asset).size(size).flex_none().rounded(size / 2);
  return div().size(size).flex_none().rounded(size / 2).bg(tint(t, bot.id)).flex().items_center().justify_center()
    .text_size(Math.round(size * 0.38)).font_semibold().text_color(t.background).child(initials(bot.fields?.name || bot.name || bot.id));
}

/** Save and Revert, with the last error: at the top of a tab that edits files. Ids: `<id>-save`, `<id>-revert`, `<id>-error`. */
export function saveBar(t, id, state, onSave, onRevert) {
  return h_flex().pb(4).gap(8).items_center()
    .child(button(t, `${id}-save`, state.saved ? "Saved" : "Save", onSave, { primary: !state.saved, disabled: state.saved }))
    .when(!state.saved, (el) => el.child(button(t, `${id}-revert`, "Revert", onRevert)))
    .when(Boolean(state.error), (el) => el.child(div().id(`${id}-error`).flex_1().min_w(0).text_size(12).text_color(t.blocked).child(state.error)));
}

/** An on/off switch. */
export function toggle(t, id, on, onClick) {
  return control(div().id(id).w(30).h(18).p(2).flex_none().rounded(9).cursor_pointer().flex().items_center()
    .bg(on ? t.accent : t.border).when(on, (el) => el.justify_end())
    .on_click(onClick)
    .child(div().size(14).rounded(7).bg(on ? t.accent_foreground ?? t.background : t.muted)));
}

/** A small label in a row ("linked", "paused"). */
export const tag = (t, text, color = null) => div().flex_none().px(6).h(18).rounded(5).flex().items_center()
  .text_size(10.5).font_medium().bg((color ?? t.dim) + "22").text_color(color ?? t.muted).child(text);
