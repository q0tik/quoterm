// Mail between the person and their agents (herdr-core's `hc mail`), from the
// owner's side. Two copies: one in the status bar keeps an eye on the owner's
// mailbox (count, Dock badge, a notification that opens the conversation);
// one in a window reads and answers. See MAIL.md in herdr-core.
import { View } from "gpui-kit";
import { ScrollHandle, TextareaState } from "gpui-base";
import { agents, checking, closeOverlay, nextCommand, notify, openOverlay, props, setBadge, setShared, shared, terminals, theme, window as appWindow } from "herdr";
import * as core from "./lib/core.js";
import { NOTICE, OWNER, answerRoute, arrivals, conversations, firstLine, recipients, remember, unread, who } from "./lib/model.js";
import { MOD } from "./ui/kit.js";
import { mailBar } from "./ui/bar.js";
import { WINDOW_H, WINDOW_W, mailWindow } from "./ui/window.js";

const BAR_POLL_MS = 4000;
const WINDOW_POLL_MS = 1500;
/** Names of the agents mail went to or came from, kept for when they are gone. */
export const KEY_NAMES = "quoterm.mail.names";

/** Opens the Mail window (one: opening it again replaces it, in its place), on a conversation. */
export function openMail(thread) {
  return openOverlay({ mod: MOD, kind: "window", key: MOD, width: WINDOW_W, height: WINDOW_H, props: thread ? { thread } : {} });
}

export default class Mail extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.inWindow = Boolean(p.overlay);
    Object.assign(this, { data: null, error: null, unsupported: false, loading: true, polling: false });
    if (this.inWindow) this.initWindow(p, cx);
    else this.initBar(cx);
    // A check renders once; it doesn't watch a mailbox.
    if (checking()) return;
    this.poll(cx);
    cx.timer.every(this.inWindow ? WINDOW_POLL_MS : BAR_POLL_MS, (next) => this.poll(next));
  }

  initBar(cx) {
    this.seen = null;
    this.badge = undefined;
    // `mail.open` (your own key or palette entry) and a notification's `mail.open-th7`.
    cx.spawn(async () => {
      for (;;) {
        const c = await nextCommand();
        if (c === "open") openMail(null);
        else if (c.startsWith("open-")) openMail(c.slice("open-".length));
      }
    });
  }

  initWindow(p, cx) {
    this.cli = core.CLI;
    this.sendKey = appWindow()?.platform === "macos" ? "⌘↩" : "Ctrl+Enter";
    this.screen = p.thread ? "thread" : "empty";
    this.thread = p.thread ?? null;
    this.selected = null;
    this.sending = false;
    this.sendError = null;
    this.acking = false;
    this.scrolled = null;
    this.draft = TextareaState.new({ placeholder: "Write an answer…", rows: 3 });
    this.draft.set_auto_grow?.(2, 8);
    this.draftFocused = false;
    this.draft.on("change", (_e, next) => { this.sendError = null; next.notify(); });
    this.draft.on("focus", (_e, next) => { this.draftFocused = true; next.notify(); });
    this.draft.on("blur", (_e, next) => { this.draftFocused = false; next.notify(); });
    // Cmd/Ctrl+Enter sends; Enter is a new line.
    this.draft.on("submit", (e, next) => { if (e?.secondary) this.submit(next); });
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    if (this.thread) this.draft.focus();
    else this.handle.focus();
  }

  // ---- reading the mailbox

  poll(cx) {
    if (this.polling) return;
    this.polling = true;
    cx.spawn(async (next) => {
      const r = await core.list();
      this.polling = false;
      this.take(r, next);
      next.notify();
    });
  }

  take(r, cx) {
    this.loading = false;
    if (!r.ok) {
      this.error = r.error;
      this.unsupported = Boolean(r.unsupported);
      return;
    }
    Object.assign(this, { data: r.json, error: null, unsupported: false });
    const names = remember(shared(KEY_NAMES), this.data.messages, agents());
    if (names) setShared(KEY_NAMES, names);
    if (this.inWindow) this.markRead(cx);
    else this.announce();
  }

  /** The bar: the count on the Dock, and a notification for each conversation with new mail. */
  announce() {
    const messages = this.data?.messages ?? [];
    const count = unread(messages).length;
    const badge = count ? String(count) : null;
    if (badge !== this.badge) setBadge(badge);
    this.badge = badge;
    if (this.seen) {
      for (const { message, count: n } of arrivals(this.seen, messages)) {
        const from = this.person(message.from);
        const notice = message.from === NOTICE;
        notify({
          title: notice ? "Mail returned" : `Mail from ${from.name}`,
          body: n > 1 ? `${n} new · ${firstLine(message.text, 120)}` : firstLine(message.text, 140),
          level: notice ? "warning" : "info",
          action: { name: `${MOD}.open-${message.thread}` },
        });
      }
    }
    this.seen = new Set(messages.filter((m) => m.to === OWNER).map((m) => m.id));
  }

  /** The window: what the owner has open is read. */
  markRead(cx) {
    if (this.screen !== "thread" || this.acking || appWindow()?.visible === false) return;
    const ids = unread(this.current()?.messages).map((m) => m.id);
    if (!ids.length) return;
    this.acking = true;
    cx.spawn(async (next) => {
      await core.ack(ids);
      this.acking = false;
      this.poll(next);
    });
  }

  current() {
    return conversations(this.data).find((c) => c.id === this.thread) ?? null;
  }

  person(address) {
    return who(address, agents(), terminals(), shared(KEY_NAMES) ?? {});
  }

  route(c) {
    return answerRoute(c);
  }

  // ---- acting

  open(thread, cx) {
    if (this.thread !== thread || this.screen !== "thread") this.sendError = null;
    this.screen = "thread";
    this.thread = thread;
    this.draft.focus();
    this.markRead(cx);
    cx.notify();
  }

  compose(cx) {
    this.screen = "new";
    this.sendError = null;
    this.selected = this.selected ?? recipients(agents())[0]?.address ?? null;
    this.draft.focus();
    cx.notify();
  }

  choose(address, cx) {
    this.selected = address;
    this.sendError = null;
    this.draft.focus();
    cx.notify();
  }

  /** The window's close button and Esc. */
  dismiss() {
    closeOverlay(props()?.overlay);
  }

  /** Quoterm closes this copy: a bar leaving the layout takes its count off the Dock. */
  close() {
    if (!this.inWindow && this.badge) setBadge(null);
  }

  key(e, cx) {
    if (e.key !== "escape") return;
    if (this.screen === "new") {
      this.screen = this.thread ? "thread" : "empty";
      this.handle.focus();
    } else this.dismiss();
    cx.stop_propagation();
    cx.notify();
  }

  submit(cx) {
    const text = this.draft.value().trim();
    if (!text || this.sending) return;
    const route = this.screen === "new"
      ? (this.selected ? { kind: "send", to: this.selected } : null)
      : this.screen === "thread" ? answerRoute(this.current() ?? { messages: [], peer: null }) : null;
    if (!route) {
      this.sendError = this.screen === "new" ? "Choose who gets it." : "Nobody to answer in this conversation.";
      cx.notify();
      return;
    }
    this.sending = true;
    this.sendError = null;
    cx.notify();
    cx.spawn(async (next) => {
      const r = route.kind === "reply" ? await core.reply(route.id, text) : await core.send(route.to, text, route.within);
      this.sending = false;
      if (!r.ok) {
        this.sendError = r.error;
        next.notify();
        return;
      }
      const sent = route.kind === "reply" ? r.json.message : r.json;
      if (route.kind === "reply" && r.json.duplicate) this.sendError = `${route.id} was already answered: nothing new went out.`;
      else this.draft.set_value("");
      this.screen = "thread";
      this.thread = sent?.thread ?? this.thread;
      this.poll(next);
      next.notify();
    });
  }

  // ---- drawing

  render(cx) {
    const t = theme();
    const list = conversations(this.data);
    const count = unread(this.data?.messages).length;
    if (!this.inWindow) {
      return mailBar(t, { unread: count, unsupported: this.unsupported, error: this.error, onOpen: () => openMail(this.firstUnread(list)) });
    }
    this.follow(list);
    return mailWindow(t, this, { list, unread: count, agents: recipients(agents()), now: Date.now() });
  }

  /** The bar opens the one conversation that waits for the owner, else the list. */
  firstUnread(list) {
    const waiting = list.filter((c) => c.unread > 0);
    return waiting.length === 1 ? waiting[0].id : null;
  }

  /** Keeps the open conversation scrolled to its newest message. */
  follow(list) {
    const c = this.screen === "thread" ? list.find((x) => x.id === this.thread) : null;
    const key = c ? `${c.id}:${c.messages.length}` : null;
    if (!c || key === this.scrolled) return;
    this.scrolled = key;
    this.scroll.scroll_to_item(c.messages.length - 1);
  }
}
