import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { enter, icon } from "./kit.js";

/** The status bar's items button: a checklist, and how many items need the person. */
export function itemsBar(t, { needsYou, tip, unsupported, error, onOpen }) {
  const shell = h_flex().id("items-bar").size_full().px(8).items_center().justify_end()
    .bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8);
  // A core without items: nothing to show, and nothing to click.
  if (unsupported) return shell;
  return shell.child(h_flex().id("items-button").h(20).px(6).gap(5).rounded(5).items_center()
    .cursor_pointer().hover((s) => s.bg(t.hover)).tooltip(tip)
    .on_click((_e, cx) => onOpen(cx))
    .child(svg(icon("list-checks")).size(13).text_color(needsYou ? t.accent : error ? t.dim : t.muted))
    .when(needsYou > 0, (el) => el.child(enter(div().id("items-bar-count").h(15).min_w(15).px(4).rounded(8).bg(t.accent)
      .flex().items_center().justify_center().text_size(10.5).font_semibold().text_color(t.accent_foreground)
      .child(String(needsYou))))));
}
