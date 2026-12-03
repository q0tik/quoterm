// The chat window, in the app's center (a window `in: "tab"`), laid out as
// Orca's native chat: the open chats as tabs on top, the chat's head (the bot,
// the chat, what its agent does), the feed (your letters on the right, the
// bot's on the left in markdown, its work between them as folded steps), and
// the composer (attach, send, stop) at the bottom.
//
// Which chats are open is shared state (model.js KEY_TABS), so the sidebar,
// commands and this window agree: opening a chat while the window shows only
// switches its tab. One window at a time; module state is every copy's.
import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle, Textarea, TextareaState, TextView } from "gpui-base";
import { agents, checking, closeOverlay, nextCommand, openOverlay, pickFiles, run, setShared, shared, terminals, theme, window as appWindow } from "herdr";
import { botsRoot, initials, listFolders, readBot, refreshAvatars, tint } from "../lib/botfiles.js";
import * as core from "./core.js";
import {
  KEY_TABS, NOTICE, OWNER, WORDS, ICONS, callLabel, category, chatsOf, feedOf, isImage, lettersOf, markOf, noticeOf, parseInto,
  readPlan, runKey, runTitle, sentDraft, splitAttachments, tabKey, tabsOf, transcriptState, typedOf, unreadIds, wholeLines,
  withAttachments, withChat, withDraft, withoutTab, withTyped, workingFor,
} from "./model.js";

/** The window: in the center, one at a time (its key). */
export const CHAT_WINDOW = { kind: "window", key: "bot-chats", in: "tab" };
const ICON = (name) => `mods/bots/chats/icons/${name}.svg`;
const COLUMN = 760;
/** How often the window looks whether another chat was opened (the sidebar, a command). */
const TICK_MS = 250;
const TRANSPARENT = "#00000000";
/** The longest wait between looks for a chat's transcript while none is found. */
const SEARCH_MAX_MS = 60_000;
/** How often the bots' avatars are looked at again (a new picture shows within this). */
const AVATARS_MS = 30_000;

/** Whether the chat shows the bot's agent's steps: Claude Code's transcript is read; other
 *  agents' steps are in their terminal. */
export const stepsShown = (bot) => !bot?.agent || bot.agent === "claude";

/** The chat windows alive now (0 or 1): opening a chat only switches its tab then. */
const alive = new Set();

/** Shows the window: the open one, else a new one. */
export function showWindow() {
  if (alive.size) {
    for (const w of alive) w.reveal();
    return null;
  }
  return openOverlay({ mod: "bots", ...CHAT_WINDOW, props: { chats: true } });
}

/** Opens a bot's chat (its Home Chat without a thread, once it has one) in the window. */
export function openChat(bot, thread) {
  setShared(KEY_TABS, withChat(shared(KEY_TABS), bot, thread));
  return showWindow();
}

/** A new chat with the bot: a tab with nothing sent yet; the first letter opens the chat.
 *  `home`: the bot's Home Chat, before it has one (its first letter opens it). */
export function newChat(bot, home = false) {
  setShared(KEY_TABS, withDraft(shared(KEY_TABS), bot, `new-${Date.now().toString(36)}`, home));
  return showWindow();
}

const control = (el) => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation());

export class ChatWindow {
  init(p, cx) {
    this.overlay = p.overlay ?? null;
    this.bots = null;
    this.titles = {};
    this.error = null;
    // Per chat (tab key): its letters, its agent's steps and where they were read from (stateOf).
    this.chat = new Map();
    // The bots' files (their cwd), read once.
    this.botFiles = new Map();
    // The bots' avatars, as the sidebar draws them: bot id → { key, path } (refreshAvatars).
    this.avatars = new Map();
    this.avatarsAt = 0;
    // The tab the composer shows; each tab's unsent text and files are kept in its tab (KEY_TABS).
    this.shownKey = null;
    this.typedDirty = false;
    // Runs of steps unfolded or folded by hand: runKey → open.
    this.runs = new Map();
    this.sending = false;
    this.stopping = null;
    this.note = null;
    this.polling = false;
    this.scroll = ScrollHandle.new();
    this.draft = TextareaState.new({ placeholder: WORDS.placeholder, rows: 2 });
    this.draft.set_auto_grow?.(2, 10);
    this.draft.on("submit", (e, next) => { if (e?.secondary) this.submit(next); });
    this.draft.on("change", (_e, next) => { this.typedDirty = true; next.notify(); });
    this.sendKey = appWindow()?.platform === "macos" ? "⌘↩" : "Ctrl+Enter";
    this.swapDraft();
    if (checking()) return;
    this.focus = cx.focus_handle?.() ?? null;
    alive.add(this);
    this.cx = cx;
    cx.spawn(async (next) => this.poll(next, true));
    cx.timer.every(TICK_MS, (next) => this.tick(next));
    cx.spawn(async (next) => {
      for (;;) {
        await this.command(await nextCommand(), next);
        next.notify();
      }
    });
    this.draft.focus?.();
  }

  close() {
    alive.delete(this);
    // What is typed stays with its tab for the next time the window opens.
    this.saveTyped();
  }

  /** Brought forward again (a chat opened from the sidebar): the composer takes the keyboard. */
  reveal() {
    this.draft.focus?.();
  }


  /** `bots.chats-send`, `bots.chats-stop`, `bots.chats-steps` (unfold or fold every run), `bots.chats-type.<text>` (the composer's text), `bots.chats-close-tab`. */
  async command(c, cx) {
    if (c === "chats-send") return this.submit(cx);
    if (c === "chats-stop") return this.stop(cx);
    if (c === "chats-steps") {
      const runs = this.feed().filter((i) => i.type === "steps");
      const open = !runs.every((r) => this.isOpen(r));
      for (const r of runs) this.runs.set(runKey(r), open);
      return null;
    }
    if (c.startsWith("chats-type.")) {
      this.draft.set_value(c.slice("chats-type.".length));
      this.saveTyped();
      return null;
    }
    if (c === "chats-close-tab" && this.active()) return this.closeTab(tabKey(this.active()));
    return null;
  }

  // ------------------------------------------------------------ state

  tabs() { return tabsOf(shared(KEY_TABS)); }

  active() {
    const s = this.tabs();
    return s.tabs.find((t) => tabKey(t) === s.active) ?? null;
  }

  botOf(id) { return (this.bots ?? []).find((b) => b.id === id) ?? null; }

  /** The chat a tab shows, as the sidebar lists it, or null (a new chat, or not read yet). */
  chatOf(tab) {
    if (!tab?.thread) return null;
    const bot = this.botOf(tab.bot);
    return bot ? chatsOf(bot, this.titles).find((c) => c.thread === tab.thread) ?? null : null;
  }

  /** A chat's state: its letters (`mail`), what reading it said (`error`), the letters acked;
   *  its transcripts (`found`), how far each was read (`seen`), the steps parsed from them
   *  (`parse`, `events`), and when to look for its transcript again (`searchSig`, `retryAt`). */
  stateOf(key) {
    if (!this.chat.has(key)) {
      this.chat.set(key, {
        mail: null, error: null, acked: new Set(),
        found: [], seen: new Map(), parse: transcriptState(), events: [], searchSig: null, retryAt: 0, backoff: 0, searches: 0,
      });
    }
    return this.chat.get(key);
  }

  feed() {
    const tab = this.active();
    const chat = this.chatOf(tab);
    if (!chat) return [];
    const st = this.stateOf(tabKey(tab));
    const letters = lettersOf(st.mail, chat.address, chat.thread);
    return feedOf(letters, st.events, { working: chat.live === "replying" });
  }

  isOpen(r) {
    const k = runKey(r);
    return this.runs.has(k) ? this.runs.get(k) : r.live;
  }

  // ------------------------------------------------------------ reading

  tick(cx) {
    const now = Date.now();
    if (this.typedDirty) this.saveTyped();
    // Nobody sees the chat while the app's window is hidden: nothing is read.
    if (appWindow()?.visible === false) return;
    // Another chat opened from outside: its draft, its feed now, at its end.
    if (this.swapDraft()) {
      cx.spawn(async (next) => this.poll(next, true));
      return;
    }
    if (now - (this.lastPoll ?? 0) >= core.POLL_MS) cx.spawn(async (next) => this.poll(next));
    else if (now - (this.lastDraw ?? 0) >= 1000 && this.chatOf(this.active())?.live === "replying") {
      // "Working for 12s" counts on.
      this.lastDraw = now;
      cx.notify();
    }
  }

  /** Rereads the bots and the shown chat: its letters and its agent's steps; acks what you now see. */
  async poll(cx, first = false, fresh = false) {
    if (this.polling) return;
    this.polling = true;
    this.lastPoll = Date.now();
    try {
      const r = await core.readChats(undefined, { fresh });
      if (r.bots) this.bots = r.bots;
      if (r.titles) this.titles = r.titles;
      this.error = r.error ?? null;
      if (Date.now() - this.avatarsAt >= AVATARS_MS) await this.readAvatars();
      const tab = this.active();
      const chat = this.chatOf(tab);
      if (chat) await this.readChat(tab, chat);
    } finally {
      this.polling = false;
    }
    if (first) this.toBottom();
    cx.notify();
  }

  async readAvatars() {
    this.avatarsAt = Date.now();
    const folders = await botsRoot().then((root) => listFolders(root)).catch(() => []);
    await refreshAvatars(this.avatars, folders);
  }

  async readChat(tab, chat) {
    const key = tabKey(tab);
    const st = this.stateOf(key);
    const m = await core.chatMail(chat.address);
    if (m.ok) {
      const before = st.mail?.messages?.length ?? 0;
      st.mail = m.json;
      st.error = null;
      if ((m.json?.messages?.length ?? 0) > before && this.atBottom !== false) this.toBottom();
    } else st.error = m.error;
    const letters = lettersOf(st.mail, chat.address, chat.thread);
    // Read by opening: the bot's letters to you in this chat, while the window shows it.
    const ids = unreadIds(letters).filter((id) => !st.acked.has(id));
    if (ids.length && appWindow()?.visible !== false) {
      // Marked acked once the core says so; else the next look tries again.
      const r = await core.ack(ids);
      if (r.ok) for (const id of ids) st.acked.add(id);
      st.ackError = r.ok ? null : r.error;
    }
    await this.readSteps(tab, chat, st, letters);
    for (const l of letters) for (const f of splitAttachments(l.text).files) if (isImage(f) && !this.media?.has(f)) await this.copyMedia(f);
  }

  /**
   * The agent's steps from its transcripts. They are looked for when a letter
   * comes or the agent's status changes (a woken agent starts a new one); while
   * none is found, again after a wait that doubles up to SEARCH_MAX_MS. Each
   * transcript found is read once (its last TRANSCRIPT_TAIL bytes), then only
   * what is written to it after.
   */
  async readSteps(tab, chat, st, letters) {
    const bot = this.botOf(tab.bot);
    if (!bot || !stepsShown(bot)) return;
    if (!this.botFiles.has(bot.id)) this.botFiles.set(bot.id, await botsRoot().then((root) => readBot(root, bot.id)).catch(() => null));
    const now = Date.now();
    const sig = `${letters.length}|${chat.status ?? ""}|${chat.terminal ?? ""}`;
    if (sig !== st.searchSig || (!st.found.length && now >= st.retryAt)) {
      const terminalCwd = (terminals() ?? []).find((x) => x.address === chat.terminal)?.cwd ?? null;
      const found = await core.findTranscripts(bot, this.botFiles.get(bot.id), chat.address, letters, { terminalCwd });
      st.searchSig = sig;
      st.searches += 1;
      st.found = [...new Set([...st.found, ...found.map((f) => f.path)])];
      if (found.length) st.backoff = 0;
      else {
        st.backoff = Math.min(Math.max(core.POLL_MS * 2, st.backoff * 2), SEARCH_MAX_MS);
        st.retryAt = now + st.backoff;
      }
    }
    if (!st.found.length) return;
    for (const f of await core.statFiles(st.found)) {
      const plan = readPlan(st.seen.get(f.path), f.size, core.TRANSCRIPT_TAIL);
      if (!plan) continue;
      const chunk = await core.readChunk(f.path, plan.from, plan.length);
      const { text, offset } = wholeLines(chunk, plan.from, plan.length);
      parseInto(st.parse, text);
      st.seen.set(f.path, { offset });
    }
    st.events = st.parse.events;
  }

  async copyMedia(file) {
    this.media ??= new Map();
    this.media.set(file, null);
    this.media.set(file, await core.mediaOf(file));
  }

  /** The feed shows its end on the next frame (its last row, past the working line). */
  toBottom() {
    this.wantBottom = true;
  }

  /** The composer keeps each tab's draft in its tab: a tab switch puts the shown one away and takes the new one's. */
  swapDraft() {
    const key = this.active() ? tabKey(this.active()) : null;
    if (key === this.shownKey) return false;
    this.saveTyped();
    const d = key ? typedOf(shared(KEY_TABS), key) : { text: "", files: [] };
    this.draft.set_value(d.text);
    this.attached = d.files;
    this.shownKey = key;
    this.note = null;
    return true;
  }

  /** The shown tab's unsent text and files into its tab (shared), so a closed window keeps them. */
  saveTyped() {
    this.typedDirty = false;
    if (!this.shownKey) return;
    const value = shared(KEY_TABS);
    const kept = typedOf(value, this.shownKey);
    const text = this.draft.value();
    const files = this.attached ?? [];
    if (kept.text === text && kept.files.length === files.length && kept.files.every((f, i) => f === files[i])) return;
    setShared(KEY_TABS, withTyped(value, this.shownKey, text, files));
  }

  // ------------------------------------------------------------ acting

  pick(key, cx) {
    setShared(KEY_TABS, { ...this.tabs(), active: key });
    if (this.swapDraft()) cx.spawn(async (next) => this.poll(next, true));
  }

  closeTab(key) {
    const next = withoutTab(shared(KEY_TABS), key);
    if (key === this.shownKey) this.shownKey = null;
    setShared(KEY_TABS, next);
    if (!next.tabs.length && this.overlay) closeOverlay(this.overlay);
    return null;
  }

  attach(cx) {
    cx.spawn(async (next) => {
      const files = await pickFiles({ prompt: "Attach", multiple: true }).catch(() => null);
      if (files?.length) {
        this.attached = [...new Set([...(this.attached ?? []), ...files])];
        this.saveTyped();
        for (const f of files) if (isImage(f)) await this.copyMedia(f);
      }
      next.notify();
    });
  }

  submit(cx) {
    const tab = this.active();
    const text = this.draft.value().trim();
    const files = this.attached ?? [];
    if (!tab || this.sending || (!text && !files.length)) return null;
    const letter = withAttachments(text, files);
    const key = tabKey(tab);
    const chat = this.chatOf(tab);
    this.sending = true;
    this.note = null;
    cx.notify();
    cx.spawn(async (next) => {
      let r;
      // A new chat: --new with its title; the first Home Chat: the bot's own address.
      if (!tab.thread && tab.home) r = await core.send(`bot:${tab.bot}`, letter);
      else if (!tab.thread) r = await core.newChat(tab.bot, letter);
      else r = await core.send(chat?.address ?? `bot:${tab.bot}#${tab.thread}`, letter);
      this.sending = false;
      if (r.ok) {
        // The tab it was sent from: shown, its composer empties (unless typed on since);
        // put away (another tab picked meanwhile), its kept draft does.
        const shown = this.shownKey === key;
        if (shown) {
          if (this.draft.value().trim() === text) this.draft.set_value("");
          this.attached = (this.attached ?? []).filter((f) => !files.includes(f));
          this.saveTyped();
        } else {
          const kept = typedOf(shared(KEY_TABS), key);
          if (kept.text.trim() === text) setShared(KEY_TABS, withTyped(shared(KEY_TABS), key, "", kept.files.filter((f) => !files.includes(f))));
        }
        const thread = core.threadOf(r.json);
        if (!tab.thread && thread) {
          setShared(KEY_TABS, sentDraft(shared(KEY_TABS), key, thread));
          if (shown) this.shownKey = tabKey({ bot: tab.bot, thread });
        }
        this.atBottom = true;
        await this.poll(next, false, true);
        if (shown) this.toBottom();
      } else {
        this.note = { level: "error", text: r.error ? `Not sent: ${r.error}` : "Message not sent" };
      }
      next.notify();
    });
    return null;
  }

  stop(cx) {
    const chat = this.chatOf(this.active());
    if (!chat?.terminal || chat.live !== "replying") return null;
    this.stopping = chat.key;
    cx.notify();
    cx.spawn(async (next) => {
      const r = await core.interrupt(chat.terminal);
      if (!r.ok) {
        this.stopping = null;
        this.note = { level: "error", text: "Couldn't stop the agent." };
      }
      await this.poll(next);
      next.notify();
    });
    return null;
  }

  /** The chat's terminal: its pane, else a peek; asleep, it wakes. */
  terminal(chat, cx) {
    if (chat.terminal) {
      const pane = (agents() ?? []).find((a) => a.address === chat.terminal)?.pane;
      if (pane) run("pane.focus", { pane });
      else run("terminal.peek", { terminal: chat.terminal });
      return;
    }
    cx.spawn(async (next) => {
      const r = await core.wake(chat.bot, chat.thread);
      this.note = r.ok ? { level: "info", text: "Waking the chat: its terminal opens in a moment." } : { level: "error", text: r.error };
      next.notify();
    });
  }

  key(e, cx) {
    if (e.key === "escape" && this.overlay) {
      closeOverlay(this.overlay);
      cx.stop_propagation();
    }
  }

  // ------------------------------------------------------------ drawing

  /** The bot's face: its avatar (the sidebar's picture), else its initials on its color. */
  face(t, botId, size) {
    const asset = this.avatars.get(botId)?.path;
    if (asset) return image(asset).size(size).flex_none().rounded(size / 2);
    const bot = this.botOf(botId);
    return div().size(size).flex_none().rounded(size / 2).bg(tint(t, botId)).flex().items_center().justify_center()
      .text_size(Math.max(8, Math.round(size * 0.42))).font_semibold().text_color(t.background).child(initials(bot?.name || botId).slice(0, size < 20 ? 1 : 2));
  }

  badge(t, live, size = 7) {
    if (live === "replying") return svg(ICON("spinner")).size(size + 4).flex_none().text_color(t.working).spin(900);
    if (live === "needs-you") return div().size(size).flex_none().rounded(size).bg(t.blocked);
    return null;
  }

  tabStrip(t, s) {
    const tabs = s.tabs.map((tab) => {
      const key = tabKey(tab);
      const on = key === s.active;
      const chat = this.chatOf(tab);
      const title = chat?.title ?? (tab.thread ? tab.thread : tab.home ? WORDS.home : WORDS.untitled);
      const name = this.botOf(tab.bot)?.name ?? tab.bot;
      const live = chat ? this.badge(t, chat.live) : null;
      return control(h_flex().id(`chat-tab-${key}`).h(30).pl(10).pr(4).gap(6).max_w(230).rounded(7).items_center().flex_none()
        .bg(on ? t.raised : TRANSPARENT).when(on, (el) => el.border_1().border_color(t.border))
        .cursor_pointer().hover((x) => x.bg(on ? t.raised : t.hover))
        .tooltip(`${name} · ${title}`)
        .on_click((_e, cx) => this.pick(key, cx))
        .child(this.face(t, tab.bot, 16))
        .child(div().min_w(0).truncate().text_size(12.5).text_color(on ? t.foreground : t.muted)
          .when(Boolean(chat?.unread) && !on, (el) => el.font_semibold().text_color(t.foreground)).child(title))
        .when(Boolean(live), (el) => el.child(live))
        .child(div().id(`chat-tab-close-${key}`).size(18).flex_none().rounded(4).flex().items_center().justify_center()
          .text_color(t.dim).hover((x) => x.bg(t.hover).text_color(t.foreground)).tooltip("Close tab")
          .on_click((_e, cx) => { cx.stop_propagation(); this.closeTab(key); cx.notify(); })
          .child(svg(ICON("x")).size(11))));
    });
    const tab = this.active();
    return h_flex().id("chat-tabs").flex_none().h(42).px(8).gap(4).items_center().border_b(1).border_color(t.border).bg(t.chrome ?? t.background)
      .child(h_flex().id("chat-tab-list").flex_1().min_w(0).gap(4).items_center().overflow_x_scroll().children(tabs))
      .when(Boolean(tab), (el) => el.child(control(div().id("chat-new").size(26).flex_none().rounded(6).flex().items_center().justify_center()
        .cursor_pointer().hover((x) => x.bg(t.hover)).tooltip(`${WORDS.newChat} with ${this.botOf(tab.bot)?.name ?? tab.bot}`)
        .on_click((_e, cx) => { newChat(tab.bot); cx.notify(); })
        .child(svg(ICON("square-pen")).size(14).text_color(t.muted)))))
      .child(control(div().id("chat-close").size(26).flex_none().rounded(6).flex().items_center().justify_center()
        .cursor_pointer().hover((x) => x.bg(t.hover)).tooltip("Close (Esc)")
        .on_click(() => { if (this.overlay) closeOverlay(this.overlay); })
        .child(svg(ICON("x")).size(14).text_color(t.muted))));
  }

  head(t, tab, chat) {
    const bot = this.botOf(tab.bot);
    const name = bot?.name ?? tab.bot;
    const status = !chat ? (tab.home ? "Home Chat: your first message starts it" : "New chat: your first message starts it")
      : chat.live === "replying" ? WORDS.replying
        : chat.live === "needs-you" ? WORDS.waiting
          : chat.state === "asleep" ? "Asleep: a message wakes it"
            : chat.state === "paused" || bot?.paused ? "Paused" : "Idle";
    const tone = chat?.live === "replying" ? t.working : chat?.live === "needs-you" ? t.blocked : t.dim;
    return h_flex().id("chat-head").flex_none().h(52).px(18).gap(10).items_center().border_b(1).border_color(t.border)
      .child(this.face(t, tab.bot, 28))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(h_flex().gap(6).items_center().min_w(0)
          .child(div().flex_none().text_size(14).font_semibold().text_color(t.foreground).child(name))
          .child(div().min_w(0).truncate().text_size(13).text_color(t.muted).child(`· ${chat?.title ?? (tab.home ? WORDS.home : WORDS.untitled)}`)))
        .child(h_flex().gap(5).items_center()
          .when(Boolean(chat && this.badge(t, chat.live, 6)), (el) => el.child(this.badge(t, chat.live, 6)))
          .child(div().id("chat-status").text_size(11.5).text_color(tone).child(status))))
      .when(Boolean(chat), (el) => el.child(control(div().id("chat-terminal").h(26).px(9).gap(5).rounded(6).flex().items_center().flex_none()
        .border_1().border_color(t.border).bg(t.raised).cursor_pointer().hover((x) => x.opacity(0.88))
        .tooltip(chat.terminal ? "The agent's terminal" : "Wake the chat and open its terminal")
        .on_click((_e, cx) => this.terminal(chat, cx))
        .child(svg(ICON("square-terminal")).size(13).text_color(t.muted))
        .child(div().text_size(12).text_color(t.foreground).child("Terminal")))));
  }

  attachmentsOf(t, files, id) {
    if (!files.length) return null;
    return h_flex().id(id).gap(6).flex_wrap().children(files.map((f, i) => {
      const pic = isImage(f) ? this.media?.get(f) : null;
      if (pic) {
        const { w, h } = core.fit(pic);
        return div().id(`${id}-${i}`).w(w).h(h).flex_none().rounded(8).overflow_hidden().border_1().border_color(t.border).tooltip(f)
          .child(image(pic.path).w(w).h(h));
      }
      return h_flex().id(`${id}-${i}`).h(24).px(8).gap(5).rounded(6).items_center().bg(t.raised).border_1().border_color(t.border)
        .tooltip(f).child(svg(ICON("paperclip")).size(11).text_color(t.dim))
        .child(div().max_w(220).truncate().text_size(11.5).text_color(t.muted).child(f.split("/").pop()));
    }));
  }

  letter(t, l, chat, now) {
    const id = `chat-letter-${l.id}`;
    const { text, files } = splitAttachments(l.text);
    const at = timeOf(l.created_ms, now);
    if (l.from === NOTICE) {
      // The core's own line (a turn ended unanswered, a letter returned): a note, not a bubble.
      const n = noticeOf(text, this.botOf(chat.bot)?.name ?? chat.bot);
      return h_flex().id(id).w_full().py(4).gap(8).items_center()
        .child(div().flex_1().h(1).bg(t.border))
        .child(h_flex().id(`${id}-notice`).flex_none().max_w(520).gap(6).items_center().text_size(11.5)
          .text_color(n.kind === "unanswered" ? t.blocked : t.muted)
          .child(div().min_w(0).truncate().child(n.text))
          .child(div().flex_none().text_color(t.dim).child(at)))
        .child(div().flex_1().h(1).bg(t.border));
    }
    if (l.from === OWNER) {
      const mark = markOf(l);
      const color = mark.tone === "accent" ? t.accent : mark.tone === "blocked" ? t.blocked : t.dim;
      return v_flex().id(id).w_full().py(6).gap(4).items_end()
        .when(Boolean(text), (el) => el.child(div().max_w(560).px(12).py(8).rounded(14).bg(t.raised).border_1().border_color(t.border)
          .text_size(13).line_height("19px").text_color(t.foreground)
          .child(TextView.markdown(`${id}-text`, text).raw_html(false).selectable(true))))
        .when(files.length > 0, (el) => el.child(this.attachmentsOf(t, files, `${id}-files`)))
        .child(h_flex().gap(6).text_size(11).text_color(t.dim).child(at).child(div().id(`${id}-mark`).text_color(color).child(mark.text)));
    }
    const who = l.from === chat.address ? (this.botOf(chat.bot)?.name ?? chat.bot) : l.from;
    return v_flex().id(id).w_full().py(6).gap(4).items_start()
      .child(h_flex().gap(6).items_center().text_size(11).text_color(t.dim)
        .child(this.face(t, chat.bot, 16)).child(div().font_medium().text_color(t.muted).child(who)).child(at))
      .child(div().w_full().text_size(13.5).line_height("21px").text_color(t.foreground)
        .child(TextView.markdown(`${id}-text`, text || " ").raw_html(false).selectable(true)))
      .when(files.length > 0, (el) => el.child(this.attachmentsOf(t, files, `${id}-files`)));
  }

  /** A run of the agent's work, folded under its header (Orca's tool-run row): its calls, then
   *  what it wrote on its screen. Never a bubble: the bot's answer is its letter. */
  steps(t, r) {
    const key = runKey(r);
    const id = `chat-steps-${key}`;
    const open = this.isOpen(r);
    const pending = r.live && (r.calls.some((c) => !c.done) || !r.calls.length);
    const failed = r.calls.filter((c) => c.error).length;
    const glyph = r.calls.length ? ICONS[category(r.calls[0].name)] ?? "wrench" : "message-square";
    const head = control(h_flex().id(`${id}-head`).h(26).gap(7).px(4).rounded(6).items_center().cursor_pointer()
      .hover((x) => x.bg(t.hover))
      .on_click((_e, cx) => { this.runs.set(key, !open); cx.notify(); })
      .child(svg(ICON(`chevron-${open ? "down" : "right"}`)).size(11).flex_none().text_color(t.dim))
      .child(pending ? svg(ICON("spinner")).size(12).flex_none().text_color(t.working).spin(900)
        : svg(ICON(glyph)).size(12).flex_none().text_color(t.dim))
      .child(div().min_w(0).truncate().text_size(12.5).text_color(t.muted).child(runTitle(r, pending)))
      .when(failed > 0, (el) => el.child(div().flex_none().text_size(11).text_color(t.blocked).child(`${failed} failed`))));
    const body = !open ? null : v_flex().id(`${id}-list`).pl(22).gap(1)
      .children(r.calls.map((c) => h_flex().id(`${id}-${c.id}`).h(22).gap(7).items_center()
        .child(c.done || !r.live ? svg(ICON(ICONS[category(c.name)] ?? "wrench")).size(12).flex_none().text_color(c.error ? t.blocked : t.dim)
          : svg(ICON("spinner")).size(12).flex_none().text_color(t.working).spin(900))
        .child(div().flex_none().text_size(12).font_medium().text_color(t.foreground).child(c.name))
        .child(div().min_w(0).truncate().text_size(12).font_family("monospace").text_color(t.dim).child(callLabel(c.input)))))
      .children(r.notes.map((n, i) => div().id(`${id}-note-${i}`).py(2).text_size(12).line_height("17px").text_color(t.muted)
        .child(TextView.markdown(`${id}-note-${i}-text`, n.text).raw_html(false).selectable(true))));
    return v_flex().id(id).w_full().py(2).gap(2).child(head).when(Boolean(body), (el) => el.child(body));
  }

  feedView(t, tab, chat, now) {
    const st = chat ? this.stateOf(tabKey(tab)) : null;
    const bot = this.botOf(tab.bot);
    const name = bot?.name ?? tab.bot;
    const items = chat ? this.feed() : [];
    const rows = [];
    if (!items.length) {
      const loading = chat && !st.mail && !st.error;
      rows.push(v_flex().id("chat-empty").w_full().pt(80).gap(10).items_center()
        .child(this.face(t, tab.bot, 44))
        .child(div().text_size(16).font_semibold().text_color(t.foreground).child(chat ? chat.title : WORDS.newChat))
        .child(div().max_w(420).text_size(13).line_height("19px").text_color(t.dim)
          .child(loading ? "Loading…" : st?.error ? `Can't read this chat: ${st.error}` : `Ask ${name} anything. It remembers what matters across chats.`)));
    }
    for (const it of items) rows.push(it.type === "letter" ? this.letter(t, it.letter, chat, now) : this.steps(t, it));
    if (chat && bot && !stepsShown(bot) && items.length) {
      // Only Claude Code's transcript is read: other agents' work is in their terminal.
      rows.push(h_flex().id("chat-steps-elsewhere").py(4).gap(7).items_center()
        .child(svg(ICON("square-terminal")).size(12).flex_none().text_color(t.dim))
        .child(div().text_size(12).text_color(t.dim).child(`${bot.name ?? bot.id}'s steps are in its terminal (Terminal, above): this chat shows them for Claude agents only.`)));
    }
    if (chat?.live === "replying") {
      const since = (agents() ?? []).find((a) => a.address === chat.terminal)?.since ?? null;
      const stopping = this.stopping === chat.key;
      rows.push(h_flex().id("chat-working").py(6).gap(7).items_center()
        .child(svg(ICON("spinner")).size(12).text_color(t.working).spin(900))
        .child(div().text_size(12.5).text_color(t.muted).child(stopping ? WORDS.stopping : workingFor(since, now))));
    } else if (this.stopping && chat?.key === this.stopping) this.stopping = null;
    // Each row a direct child of the scroll area, so the feed scrolls to its last one (toBottom).
    rows.push(div().id("chat-feed-end").h(18));
    if (this.wantBottom) {
      // Asked for since the last frame: the scroll moves after this frame's layout.
      this.wantBottom = false;
      this.scroll.scroll_to_item(rows.length - 1);
    }
    return v_flex().id("chat-feed").flex_1().min_h(0).w_full().pt(14).items_center().overflow_y_scroll().track_scroll(this.scroll)
      .children(rows.map((r) => div().w_full().max_w(COLUMN).px(20).py(1).child(r)));
  }

  composer(t, tab, chat) {
    const text = this.draft.value().trim();
    const files = this.attached ?? [];
    const working = chat?.live === "replying";
    const hint = this.note?.text ?? (tab.thread ? `${this.sendKey} to send` : `${this.sendKey} to send · starts a new chat`);
    const canSend = Boolean(text || files.length) && !this.sending;
    const action = working && !canSend
      ? control(div().id("chat-stop").size(30).flex_none().rounded(15).flex().items_center().justify_center()
        .bg(t.foreground).cursor_pointer().hover((x) => x.opacity(0.85)).tooltip(WORDS.stop)
        .on_click((_e, cx) => this.stop(cx))
        .child(svg(ICON("square")).size(12).text_color(t.background)))
      : control(div().id("chat-send").size(30).flex_none().rounded(15).flex().items_center().justify_center()
        .bg(canSend ? t.foreground : t.border).tooltip(`${WORDS.send} (${this.sendKey})`)
        .when(canSend, (el) => el.cursor_pointer().hover((x) => x.opacity(0.85)).on_click((_e, cx) => this.submit(cx)))
        .child(this.sending ? svg(ICON("spinner")).size(13).text_color(t.background).spin(900) : svg(ICON("arrow-up")).size(15).text_color(canSend ? t.background : t.dim)));
    return h_flex().flex_none().w_full().justify_center().px(20).pb(16).pt(6)
      .child(v_flex().id("chat-composer").w_full().max_w(COLUMN).px(12).pt(10).pb(8).gap(6).rounded(16).border_1()
        .border_color(t.border).bg(t.raised)
        .when(files.length > 0, (el) => el.child(h_flex().id("chat-attached").gap(6).flex_wrap().children(files.map((f, i) =>
          h_flex().id(`chat-attached-${i}`).h(24).pl(8).pr(4).gap(5).rounded(6).items_center().bg(t.background).border_1().border_color(t.border).tooltip(f)
            .child(div().max_w(220).truncate().text_size(11.5).text_color(t.muted).child(f.split("/").pop()))
            .child(control(div().id(`chat-attached-${i}-x`).size(16).rounded(4).flex().items_center().justify_center().cursor_pointer()
              .hover((x) => x.bg(t.hover)).tooltip("Remove attachment")
              .on_click((_e, cx) => { this.attached = files.filter((x) => x !== f); this.saveTyped(); cx.notify(); })
              .child(svg(ICON("x")).size(10).text_color(t.dim))))))))
        .child(control(div().w_full().child(Textarea.new(this.draft).w_full().text_size(13.5).text_color(t.foreground).bg(TRANSPARENT).border_0())))
        .child(h_flex().gap(8).items_center()
          .child(control(div().id("chat-attach").size(28).flex_none().rounded(14).flex().items_center().justify_center()
            .cursor_pointer().hover((x) => x.bg(t.hover)).tooltip(WORDS.attach)
            .on_click((_e, cx) => this.attach(cx))
            .child(svg(ICON("paperclip")).size(14).text_color(t.muted))))
          .child(div().id("chat-hint").flex_1().min_w(0).truncate().text_size(11.5)
            .text_color(this.note?.level === "error" ? t.blocked : t.dim).child(hint))
          .child(action)));
  }

  render(cx) {
    const t = theme();
    const s = this.tabs();
    const tab = this.active();
    const now = Date.now();
    let root = v_flex().id("chat-window").size_full().bg(t.background).text_color(t.foreground);
    if (this.focus) root = root.track_focus(this.focus).on_key_down((e, c) => this.key(e, c));
    root = root.child(this.tabStrip(t, s));
    if (!tab) {
      return root.child(v_flex().flex_1().items_center().justify_center().gap(8)
        .child(div().text_size(14).text_color(t.dim).child("No chat open. Pick one under a bot on the left, or + for a new one.")));
    }
    const chat = this.chatOf(tab);
    if (tab.thread && !chat && this.bots) {
      return root.child(v_flex().flex_1().items_center().justify_center()
        .child(div().text_size(13).text_color(t.dim).child(`${tab.bot} has no chat ${tab.thread} any more.`)));
    }
    return root.child(this.head(t, tab, chat)).when(Boolean(this.problem(tab)), (el) => el.child(this.problemLine(t, tab)))
      .child(this.feedView(t, tab, chat, now)).child(this.composer(t, tab, chat));
  }

  /** What went wrong reading the chat: the core's own words, or null. */
  problem(tab) {
    if (this.error) return `The core: ${this.error}`;
    const st = tab && this.chat.get(tabKey(tab));
    if (st?.error && st.mail) return `Can't read this chat: ${st.error}`;
    if (st?.ackError) return `Can't mark it read: ${st.ackError}`;
    return null;
  }

  problemLine(t, tab) {
    return h_flex().id("chat-error").flex_none().w_full().px(18).py(5).gap(6).items_center().border_b(1).border_color(t.border)
      .child(div().size(6).flex_none().rounded(3).bg(t.blocked))
      .child(div().min_w(0).truncate().text_size(11.5).text_color(t.blocked).child(this.problem(tab)));
  }
}

const pad = (n) => String(n).padStart(2, "0");
/** 14:05 today, else Nov 28 14:05. */
export function timeOf(ms, now) {
  if (!ms) return "";
  const d = new Date(ms);
  const n = new Date(now);
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (d.toDateString() === n.toDateString()) return time;
  return `${d.toLocaleString("en", { month: "short" })} ${d.getDate()} ${time}`;
}
