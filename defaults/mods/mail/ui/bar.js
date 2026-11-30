import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { enter, icon } from "./kit.js";

/** The status bar's mail button: the envelope, and how many letters wait. */
export function mailBar(t, { unread, unsupported, error, onOpen }) {
  const shell = h_flex().id("mail-bar").size_full().px(8).items_center().justify_end()
    .bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8);
  // A core without mail: nothing to show, and nothing to click.
  if (unsupported) return shell;
  const tip = error ? `Mail: ${error}` : unread ? `Mail: ${unread} unread` : "Mail";
  return shell.child(h_flex().id("mail-button").h(20).px(6).gap(5).rounded(5).items_center()
    .cursor_pointer().hover((s) => s.bg(t.hover)).tooltip(tip)
    .on_click((_e, cx) => onOpen(cx))
    .child(svg(icon("mail")).size(13).text_color(unread ? t.accent : error ? t.dim : t.muted))
    .when(unread > 0, (el) => el.child(enter(div().id("mail-bar-count").h(15).min_w(15).px(4).rounded(8).bg(t.accent)
      .flex().items_center().justify_center().text_size(10.5).font_semibold().text_color(t.accent_foreground)
      .child(String(unread))))));
}
