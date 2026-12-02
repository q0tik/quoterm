// A bot's chats under it in the bots list, as Orca's sidebar lists them: the
// Home Chat first, then the rest by their last activity; each with its glyph
// (a spinner while the bot replies, a dot while it waits for you), its title
// (bold while unread) and its age. A click opens the chat in the center; "+"
// on the bot starts a new one. The list reads the core itself (`readChats`,
// every POLL_MS, one read shared with the chat window; none while the app's
// window is hidden), so it needs nothing from other mods.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { shared, window as appWindow } from "herdr";
import { readChats, POLL_MS } from "./core.js";
import { KEY_TABS, WORDS, chatsOf, shortAgo, tabsOf } from "./model.js";
import { newChat, openChat } from "./window.js";

/** Chats shown under a bot before "Show all"; the window lists the rest as you open them. */
export const SHOWN = 5;

const ICON = (name) => `mods/bots/chats/icons/${name}.svg`;
const KIND_ICON = { direct: "house", task: "list-todo", routine: "calendar-clock" };

/**
 * Keeps `view.chats` (`{ bots, titles, error }`) fresh: reads the core now and
 * every POLL_MS while `shown()` and the app's window is visible, redrawing after
 * each read. `bots` stays null for a core without bots.
 */
export function followChats(view, cx, shown = () => true) {
  view.chats ??= { bots: null, titles: {}, error: null };
  cx.spawn(async (next) => {
    for (;;) {
      // A copy whose list isn't shown (the bots are in the other place) reads nothing; nor
      // does any while the app's window is hidden.
      if (!shown() || appWindow()?.visible === false) {
        await next.sleep(POLL_MS);
        continue;
      }
      const r = await readChats().catch((e) => ({ bots: null, titles: null, error: String(e?.message ?? e) }));
      if (r?.bots) view.chats.bots = r.bots;
      if (r?.titles) view.chats.titles = r.titles;
      view.chats.error = r?.error ?? null;
      next.notify();
      await next.sleep(POLL_MS);
    }
  });
}

/** The bot's chats as the core lists them, or null when the core doesn't know the bot. */
export function chatsFor(view, botId) {
  const b = (view.chats?.bots ?? []).find((x) => x.id === botId);
  return b ? chatsOf(b, view.chats.titles ?? {}) : null;
}

/** The line under the bots when the core couldn't be read: what it said (none when all is well). */
export function chatsProblem(t, view) {
  const error = view.chats?.error;
  if (!error) return [];
  return [h_flex().id("bot-chats-error").px(8).py(4).gap(6).flex_none().items_center()
    .child(div().size(6).flex_none().rounded(3).bg(t.blocked))
    .child(div().min_w(0).truncate().text_size(11.5).text_color(t.blocked).tooltip(error).child(`Chats: ${error}`))];
}

/** The tab in front of the chat window, if any (its row reads as current). */
const front = () => tabsOf(shared(KEY_TABS)).active;

function glyph(t, c) {
  const icon = svg(ICON(KIND_ICON[c.kind] ?? "message-square")).size(12).text_color(t.dim);
  const badge = c.live === "replying"
    ? svg(ICON("spinner")).size(8).text_color(t.working).spin(900)
    : c.live === "needs-you" ? div().size(6).rounded(3).bg(t.blocked) : null;
  return div().relative().size(14).flex_none().flex().items_center().justify_center()
    .tooltip(c.live === "replying" ? `${c.home ? WORDS.home : "Chat"} · ${WORDS.replying}` : c.live === "needs-you" ? `${c.home ? WORDS.home : "Chat"} · ${WORDS.waiting}` : c.home ? WORDS.home : "Chat")
    .child(icon)
    .when(Boolean(badge), (el) => el.child(div().absolute().right(-3).bottom(-3).child(badge)));
}

/** One chat's row under its bot. */
export function chatRow(t, c, now, active = front()) {
  const on = c.key === active;
  const end = c.live === "needs-you"
    ? div().flex_none().text_size(10.5).font_medium().text_color(t.blocked).child(WORDS.waiting)
    : div().flex_none().text_size(10.5).text_color(c.unread ? t.accent : t.dim).child(shortAgo(c.at, now));
  return h_flex()
    .id(`bot-chat-${c.key}`)
    .pl(34)
    .pr(8)
    .h(26)
    .flex_none()
    .gap(7)
    .rounded(7)
    .items_center()
    .text_size(12.5)
    .when(on, (el) => el.bg(t.selected))
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .on_click(() => openChat(c.bot, c.thread))
    .child(glyph(t, c))
    .child(div().flex_1().min_w(0).truncate().text_color(c.unread || on ? t.foreground : t.muted)
      .when(c.unread > 0 || on, (el) => el.font_semibold()).child(c.title))
    .when(c.unread > 0, (el) => el.child(div().id(`bot-chat-unread-${c.key}`).size(6).flex_none().rounded(3).bg(t.accent)))
    .child(end);
}

/** The rows under a bot: its chats (SHOWN of them, the rest a click away) and "New chat". */
export function chatRows(t, botId, chats, { now = Date.now(), all = false, onAll = null } = {}) {
  const active = front();
  const shown = all ? chats : chats.slice(0, SHOWN);
  const rows = shown.map((c) => chatRow(t, c, now, active));
  // Unread or waiting chats below the cut still show.
  if (!all) for (const c of chats.slice(SHOWN)) if (c.unread > 0 || c.live === "needs-you") rows.push(chatRow(t, c, now, active));
  const hidden = chats.length - rows.length;
  if (hidden > 0 && onAll) {
    rows.push(div().id(`bot-chats-more-${botId}`).pl(34).h(22).flex_none().flex().items_center().text_size(11.5).text_color(t.dim)
      .cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click(onAll).child(`Show all · ${hidden} more`));
  }
  if (!chats.length) {
    rows.push(h_flex().id(`bot-chats-hi-${botId}`).pl(34).pr(8).h(26).flex_none().gap(7).rounded(7).items_center().text_size(12.5)
      .cursor_pointer().hover((s) => s.bg(t.hover)).on_click(() => newChat(botId))
      .child(svg(ICON("plus")).size(12).flex_none().text_color(t.dim))
      .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(WORDS.newChat)));
  }
  return rows;
}

/** The "+" on a bot's row: a new chat with it, one click. */
export function newChatButton(t, botId, name) {
  return div()
    .id(`bot-new-chat-${botId}`)
    .flex_none()
    .text_color(t.dim)
    .cursor_pointer()
    .hover((s) => s.text_color(t.foreground))
    .tooltip(`${WORDS.newChat} with ${name}`)
    .on_click((_e, cx) => {
      cx.stop_propagation();
      newChat(botId);
    })
    .child(svg(ICON("square-pen")).size(12));
}
