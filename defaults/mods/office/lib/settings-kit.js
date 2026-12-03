// QUOTERM: a page in Settings, drawn as Settings draws its own pages: this
// mod's page (mod.json "settings") is its own view beside Settings' list, so it
// carries these few pieces of Settings' look (frame/settings/main.js).

import { div } from "gpui-kit";
import { v_flex, h_flex, Scrollbar } from "gpui-base";

/** The pieces a page's sections draw with: `kit.row(t, title, about, control)` and so on. */
export const kit = {
  heading(t, text) {
    return div().pt(6).pb(8).text_size(12).font_semibold().text_color(t.dim).child(text.toUpperCase());
  },

  // One setting: what it is on the left, the control on the right.
  row(t, title, about, control) {
    return h_flex().w_full().gap(16).py(12).items_center().border_b(1).border_color(t.border)
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(div().text_size(14).text_color(t.foreground).child(title))
        .when(Boolean(about), (el) => el.child(div().text_size(12.5).line_height("18px").text_color(t.dim).child(about))))
      .child(div().flex_none().child(control));
  },

  button(t, id, label, onClick) {
    return div().id(id).px(12).py(5).rounded(7).border_1().border_color(t.border).bg(t.raised).cursor_pointer()
      .text_size(13).text_color(t.foreground).hover((s) => s.bg(t.hover)).on_click(onClick).child(label);
  },

  toggle(t, id, on, onClick) {
    return div().id(id).w(36).h(20).rounded(10).p(2).cursor_pointer().bg(on ? t.accent : t.hover).flex()
      .when(on, (el) => el.justify_end()).on_click(onClick)
      .child(div().w(16).h(16).rounded(8).bg(on ? t.accent_foreground : t.muted));
  },
};

/** The page: its body scrolls under a bar that always shows, as in Settings. */
export function page(body) {
  return div().relative().size_full().min_w(0)
    .child(div().id("st-body").size_full().overflow_y_scroll().child(div().px(28).py(22).child(body)))
    .child(Scrollbar.vertical("st-body").mode("always").absolute().inset_0());
}
