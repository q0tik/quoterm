// Mail between the person and their agents (the core's `qc mail`), from the
// owner's side. Two copies: one in the status bar keeps an eye on the owner's
// mailbox (count, Dock badge, a notification that opens the conversation);
// one in a window reads and answers. See MAIL.md in quoterm-core.
import { View } from "gpui-kit";
import { ScrollHandle, TextareaState } from "gpui-base";
import { agents, checking, closeOverlay, nextCommand, notify, props, run, setBadge, setShared, shared, terminals, theme, window as appWindow } from "herdr";
import * as core from "./lib/core.js";
import { NOTICE, OWNER, answerRoute, arrivals, conversations, firstLine, letters, ownerPart, peers, recipients, remember, unread, who } from "./lib/model.js";
import { MOD } from "./ui/kit.js";
import { mailBar } from "./ui/bar.js";
import { mailWindow } from "./ui/window.js";

const BAR_POLL_MS = 4000;
const WINDOW_POLL_MS = 1500;
/** Names of the agents mail went to or came from, kept for when they are gone. */
export const KEY_NAMES = "quoterm.mail.names";
/** The open Mail window: `{ id, run }`, `run` being the run of the app (and of
 *  this code) that opened it. Shared state outlives the app; windows don't. */
export const KEY_WINDOW = "quoterm.mail.window";
// Module code runs once per app start and per reload, for every copy at once.
const RUN = `${Date.now()}-${Math.random()}`;

/** The Mail window open now, if one is. */
export function openWindow() {
  const w = shared(KEY_WINDOW);
  return w && w.run === RUN ? w.id : null;
}
/** The conversations in short, for other mods (the bots panel): see `peers`. */
export const KEY_PEERS = "quoterm.mail.peers";
/** The latest letters between anyone in short, for other mods (the office): see `letters`. */
export const KEY_LETTERS = "quoterm.mail.letters";
/** A conversation for a window about to open: `{ thread, taken }`; it takes it once. */
export const KEY_SHOW = "quoterm.mail.show";

/** The bar's part of `mail.open[-<thread>]`: with no window, open one with
 *  `mod.open` (as the key and the palette do, so the key closes it again) on
 *  that conversation. An open window gets the same command and switches itself. */
export function showMail(thread) {
  if (openWindow()) return;
  if (thread) setShared(KEY_SHOW, { thread, taken: false });
  run("mod.open", { name: MOD });
}

/** Why the core refuses the owner's mail from this app, in words. */
export const AS_TERMINAL = "Quoterm was started inside a terminal of the core (QC_TERMINAL_ID, or HC_TERMINAL_ID from an older core, is set), so the core takes its mail for that terminal's. Start Quoterm from the Dock or your launcher to write as yourself.";

/** Kinds that say the core couldn't answer now (`unavailable`: it is starting,
 *  restarting or stopped; `busy`; a machine `unreachable`; `io`): it will again. */
const PASSING = new Set(["unavailable", "busy", "unreachable", "io"]);

/** Said while a passing failure keeps mail from being marked read. */
export const PASSING_ACK = "The core isn't answering, so this isn't marked read yet; trying again.";

/** A refusal from the core (it answered no, with any other kind) holds until
 *  something changes outside the window: said once, not retried. A passing
 *  failure, or no answer at all, is null: tried again on the next look. */
export function refusal(r) {
  if (r.kind === "not_an_agent" || r.kind === "not_yours") return AS_TERMINAL;
  return r.kind && !PASSING.has(r.kind) ? `The core refused: ${r.error}` : null;
}

export default class Mail extends View {
  /** The core's command as people type it here (`qc`, or `hc` for an older core). */
  get cli() { return core.cli(); }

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
    // `mail.open` (the envelope, your own key or palette entry) and a notification's `mail.open-th7`.
    cx.spawn(async () => {
      for (;;) {
        const c = await nextCommand();
        if (c === "open") showMail(null);
        else if (c.startsWith("open-")) showMail(c.slice("open-".length));
      }
    });
  }

  initWindow(p, cx) {
    this.sendKey = appWindow()?.platform === "macos" ? "⌘↩" : "Ctrl+Enter";
    const show = shared(KEY_SHOW);
    const thread = p.thread ?? (show && !show.taken ? show.thread : null);
    if (show && !show.taken) setShared(KEY_SHOW, { ...show, taken: true });
    this.screen = thread ? "thread" : "empty";
    this.thread = thread;
    this.selected = null;
    // Each conversation (and the new letter) keeps its own draft.
    this.drafts = new Map();
    this.ackRefused = null;
    // A passing failure to mark mail read, shown until an ack goes through.
    this.ackTrouble = null;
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
    if (!checking()) setShared(KEY_WINDOW, { id: p.overlay, run: RUN });
    // The same `mail.open-th7` the bar gets: an open window switches here, out of render.
    cx.spawn(async (next) => {
      for (;;) this.command(await nextCommand(), next);
    });
    if (this.thread) this.draft.focus();
    else this.handle.focus();
  }

  // ---- reading the mailbox

  poll(cx) {
    if (this.polling) return;
    this.polling = true;
    cx.spawn(async (next) => {
      // The bar reads every mailbox at once (the office's letters come from the
      // same look); the window, and a core from before --all, the owner's alone.
      const all = !this.inWindow && !this.ownerOnly;
      let r = all ? await core.listAll() : await core.list();
      if (all && core.noAll(r)) {
        this.ownerOnly = true;
        r = await core.list();
      }
      if (r.ok && all && !this.ownerOnly) r = { ...r, all: r.json, json: ownerPart(r.json) };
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
    else {
      this.announce();
      this.share(r.all ?? null);
    }
  }

  /** The bar: the conversations in short for other mods, and (from `--all`) the
   *  latest letters between anyone, each written when it changes. */
  share(all = null) {
    const next = peers(this.data);
    const text = JSON.stringify(next);
    if (text !== this.shared) {
      this.shared = text;
      setShared(KEY_PEERS, next);
    }
    if (!all) return;
    const flown = letters(all);
    const said = JSON.stringify(flown);
    if (said === this.letters) return;
    this.letters = said;
    setShared(KEY_LETTERS, flown);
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

  /** The window: what the owner has open in front of them is read. A window
   *  hidden or in the background leaves it unread, so the bar still announces it. */
  markRead(cx) {
    const w = appWindow();
    if (this.screen !== "thread" || this.acking || this.ackRefused || !w?.visible || !w?.active) return;
    const ids = unread(this.current()?.messages).map((m) => m.id);
    if (!ids.length) return;
    this.acking = true;
    cx.spawn(async (next) => {
      const r = await core.ack(ids);
      this.acking = false;
      if (r.ok) {
        if (this.ackTrouble && this.sendError === this.ackTrouble) this.sendError = null;
        this.ackTrouble = null;
        this.poll(next);
      } else if (refusal(r)) {
        this.ackRefused = this.sendError = refusal(r);
      } else {
        // The next look tries again, not sooner.
        const was = this.ackTrouble;
        this.ackTrouble = PASSING_ACK;
        if (!this.sendError || this.sendError === was) this.sendError = this.ackTrouble;
      }
      next.notify();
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

  /** Whose draft the field holds now: a conversation's, the new letter's, or none. */
  draftKey(screen = this.screen, thread = this.thread) {
    return screen === "new" ? "new" : screen === "thread" ? thread : null;
  }

  /** Moves to another screen, putting the field's text back in its own draft. */
  go(screen, thread) {
    const was = this.draftKey();
    if (was) this.drafts.set(was, this.draft.value());
    if (this.draftKey(screen, thread) !== was) this.sendError = this.ackRefused ?? this.ackTrouble;
    this.screen = screen;
    this.thread = thread;
    this.draft.set_value(this.drafts.get(this.draftKey()) ?? "");
  }

  open(thread, cx) {
    this.go("thread", thread);
    this.draft.focus();
    this.markRead(cx);
    cx.notify();
  }

  /** A new letter: nobody is chosen for the owner; Send waits for a choice. */
  compose(cx) {
    this.go("new", this.thread);
    this.selected = null;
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

  /** Quoterm closes this copy: a bar leaving the layout takes its count off the
   *  Dock; a window says it is gone, so the bar opens a new one next time. */
  close() {
    if (!this.inWindow && this.badge) setBadge(null);
    if (this.inWindow && openWindow() === props()?.overlay) setShared(KEY_WINDOW, null);
  }

  key(e, cx) {
    if (e.key !== "escape") return;
    if (this.screen === "new") {
      this.go(this.thread ? "thread" : "empty", this.thread);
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
    // The owner may move on while it goes out: what follows touches only this draft.
    const key = this.draftKey();
    cx.notify();
    cx.spawn(async (next) => {
      const r = route.kind === "reply" ? await core.reply(route.id, text) : await core.send(route.to, text, route.within);
      this.sending = false;
      const here = this.draftKey() === key;
      if (!r.ok) {
        if (here) this.sendError = refusal(r) === AS_TERMINAL ? AS_TERMINAL : r.error;
        next.notify();
        return;
      }
      const sent = route.kind === "reply" ? r.json.message : r.json;
      if (route.kind === "reply" && r.json.duplicate) {
        if (here) this.sendError = `${route.id} was already answered: nothing new went out.`;
      } else {
        this.drafts.delete(key);
        if (here) this.draft.set_value("");
        // A new letter's conversation opens once it exists.
        if (here && key === "new" && sent?.thread) this.go("thread", sent.thread);
      }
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
      const thread = this.firstUnread(list);
      return mailBar(t, { unread: count, unsupported: this.unsupported, error: this.error, onOpen: () => run(`${MOD}.open${thread ? `-${thread}` : ""}`) });
    }
    this.follow(list);
    return mailWindow(t, this, { list, unread: count, agents: recipients(terminals(), agents()), now: Date.now() });
  }

  /** A command for the window: `open-th7` (a notification, the envelope) shows
   *  that conversation, the drafts kept. */
  command(c, cx) {
    if (c.startsWith("open-")) this.open(c.slice("open-".length), cx);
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
