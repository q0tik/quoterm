// The bot card: a window with the bot's face (avatar, name, purpose, whether
// it runs, Open) over its tabs. Opened by `openCard(id, tab)`, or by any mod
// with the same openOverlay (see AGENTS.md, Bots). Tabs come from tabs.js; this
// file only reads the bot, keeps each tab's state and draws the frame.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, checking, closeOverlay, nextCommand, openOverlay, qc, home, run, setShared, shared, terminals, theme, window as appWindow } from "herdr";
import { botsRoot, listFolders, readBot, settingsOf, avatarAsset } from "../lib/botfiles.js";
import { directOf, openDirect } from "../lib/open.js";
import { openWindow } from "../lib/windows.js";
import { tabById, tabsFor } from "./tabs.js";
import { button, control, iconButton, tag, tile } from "./kit.js";
import { pausedOf } from "../lib/extras.js";

export const CARD = { kind: "window", key: "bot-card", width: 900, height: 0.9 };

/** Opens a bot's card on a tab ("settings" by default); an open card switches to it. */
export function openCard(bot, tab = "settings", sleep = null) {
  return openWindow({ mod: "bots", ...CARD, props: { bot, tab } }, sleep);
}

/** Reads what the card shows of a bot: its files, its listing and its settings. */
export async function load(id) {
  const root = await botsRoot();
  const [files, listing] = await Promise.all([readBot(root, id), listFolders(root).then((all) => all.find((b) => b.id === id) ?? null)]);
  return { ...files, root, listing, settings: settingsOf(files.fields) };
}

/** How often the card looks again: a pending reload, and the shown tab's tick. */
export const TICK_MS = 1000;
/** Every so many ticks the card rereads the bot's files (the bot edits its memory too). */
export const REREAD_TICKS = 5;

export class Card {
  init(p, cx) {
    this.id = p.bot;
    this.overlay = p.overlay ?? null;
    this.tab = p.tab ?? "settings";
    this.bot = null;
    this.error = null;
    this.note = null;
    this.asset = null;
    this.stale = false;
    this.loading = false;
    // Each tab's ctx (and its state), made the first time it shows.
    this.ctxs = new Map();
    cx.spawn(async (next) => this.load(next));
    // One timer: a reload asked for, and the shown tab's tick (not while the window is hidden).
    if (checking()) return;
    cx.timer.every(TICK_MS, (next) => this.tick(next));
    cx.spawn(async (next) => {
      for (;;) {
        await this.command(await nextCommand(), next);
        next.notify();
      }
    });
  }

  /** `bots.bot-<id>.<command>` for this card's bot: `avatar-<name>` goes to Settings' avatar block. */
  async command(c, cx) {
    const prefix = `bot-${this.id}.`;
    if (!c.startsWith(prefix) || !this.bot) return;
    const name = c.slice(prefix.length);
    const tab = tabById("settings");
    if (!tab?.command) return;
    this.show(tab.id, cx);
    await tab.command(this.view(), this.ctxFor(tab), name, cx);
  }

  async load(cx) {
    this.loading = true;
    this.stale = false;
    try {
      this.bot = await load(this.id);
      this.error = null;
      this.asset = await avatarAsset(this.id, this.bot.listing?.avatar ?? null);
    } catch (e) {
      this.error = String(e?.message ?? e);
    }
    this.loading = false;
    // The shown tab starts here, out of render: its init may make text states.
    this.show(this.tab, cx);
    cx.notify();
  }

  /** Switches to a tab and starts it the first time: init, then at once its first tick (its
   *  first read, even in a window that isn't visible). From a load, a click or a tick, never from render. */
  show(id, cx = null) {
    if (!this.bot) return;
    const list = tabsFor(this.view());
    const tab = list.find((x) => x.id === id) ?? list[0];
    if (!tab) return;
    this.tab = tab.id;
    const fresh = !this.ctxs.has(tab.id);
    const ctx = this.ctxFor(tab);
    if (fresh && cx) tab.tick?.(this.view(), ctx, cx);
  }

  /** Rereads the bot on the next tick (within a second). */
  reload() {
    this.stale = true;
  }

  tick(cx) {
    this.ticks = (this.ticks ?? 0) + 1;
    if (this.ticks % REREAD_TICKS === 0) this.stale = true;
    if (this.stale && !this.loading) cx.spawn(async (next) => this.load(next));
    if (!this.bot) return;
    // A tab registered while the card was open, or a when() that changed: start what shows.
    if (!this.ctxs.has(this.tab)) this.show(this.tab, cx);
    if (appWindow()?.visible === false) return;
    const tab = tabById(this.tab);
    const ctx = tab && this.ctxs.get(tab.id);
    if (ctx) tab.tick?.(this.view(), ctx, cx);
  }

  setNote(text, level = "info") {
    this.note = text ? { text, level } : null;
  }

  ctxFor(tab) {
    if (!this.ctxs.has(tab.id)) {
      const ctx = {
        t: theme(), state: {},
        reload: () => this.reload(),
        setNote: (text, level) => this.setNote(text, level),
        open: (id) => this.show(id),
        close: () => this.dismiss(),
        run, qc, shared, setShared,
      };
      this.ctxs.set(tab.id, ctx);
      tab.init?.(this.view(), ctx);
    }
    const ctx = this.ctxs.get(tab.id);
    ctx.t = theme();
    return ctx;
  }

  /** The bot as tabs get it: its files, plus `live` (its running direct terminal, or null). */
  view() {
    return { ...this.bot, live: directOf(terminals(), this.id), asset: this.asset };
  }

  dismiss() {
    for (const [id, ctx] of this.ctxs) tabById(id)?.close?.(this.bot, ctx);
    this.ctxs.clear();
    if (this.overlay) closeOverlay(this.overlay);
  }

  close() {
    for (const [id, ctx] of this.ctxs) tabById(id)?.close?.(this.bot, ctx);
  }

  async open(cx) {
    try {
      const r = await openDirect(this.view(), { terminals: terminals(), agents: agents(), homeDir: home(), sleep: (ms) => cx.sleep(ms), knows: (a) => terminals().some((t) => t.address === a) });
      this.setNote(r.action === "started" ? "Started its direct conversation." : null);
    } catch (e) {
      this.setNote(`Couldn't open: ${e?.message ?? e}`, "error");
    }
    cx.notify();
  }

  header(t, bot) {
    const live = bot.live;
    const paused = pausedOf(bot.fields);
    const name = bot.fields?.name || bot.id;
    return h_flex().flex_none().px(18).pt(16).pb(12).gap(14).items_center()
      .child(tile(t, bot, this.asset, 56))
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(h_flex().gap(8).items_center()
          .child(div().id("bot-card-name").truncate().text_size(17).font_semibold().text_color(t.foreground).child(name))
          .child(div().id("bot-card-state").flex_none().px(6).h(18).rounded(5).flex().items_center().text_size(10.5).font_medium()
            .bg((live ? t.working : t.dim) + "22").text_color(live ? t.working : t.dim)
            .child(live ? "running" : "not running"))
          .when(paused && !live, (el) => el.child(tag(t, "paused", t.blocked))))
        .child(div().truncate().text_size(12.5).text_color(t.muted).child(bot.fields?.description || "No purpose yet: Settings → Purpose."))
        .child(div().truncate().text_size(11).text_color(t.dim).child(bot.dir)))
      // How the bot looks in the office (its character, coat, accessory): the office's window, on its appearance editor.
      .child(button(t, "bot-card-look", "Office look", () => openOverlay({ mod: "office", kind: "window", key: "office-look", width: 0.9, height: 0.9, props: { look: `bot:${bot.id}` } })))
      .child(button(t, "bot-card-open", live ? "Show" : "Open", (_e, cx) => { cx.spawn(async (next) => this.open(next)); }, { primary: true, disabled: Boolean(bot.error) || (paused && !live) }))
      .child(iconButton(t, "bot-card-close", "mods/workspace-chrome/x.svg", "Close", () => this.dismiss()));
  }

  tabsBar(t, list) {
    return h_flex().flex_none().px(14).gap(2).border_b(1).border_color(t.border)
      .children(list.map((tab) => control(div().id(`bot-card-tab-${tab.id}`).px(10).py(7).text_size(12.5).cursor_pointer()
        .border_b(2).border_color(tab.id === this.tab ? t.accent : "#00000000")
        .text_color(tab.id === this.tab ? t.foreground : t.muted).hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => { this.show(tab.id, cx); this.note = null; cx.notify(); })
        .child(tab.title))));
  }

  render() {
    const t = theme();
    const frame = v_flex().id("bot-card").size_full().bg(t.popover ?? t.background).text_color(t.foreground).text_size(13);
    if (this.error) return frame.p(18).child(div().text_color(t.blocked).child(`Can't read the bot ${this.id}: ${this.error}`));
    if (!this.bot) return frame.p(18).child(div().text_color(t.dim).child("Loading…"));
    const bot = this.view();
    const list = tabsFor(bot);
    const tab = list.find((x) => x.id === this.tab) ?? list[0];
    const note = this.note ?? (bot.error ? { text: `bot.md: ${bot.error}. It won't start until that's fixed.`, level: "error" } : null);
    return frame
      .child(this.header(t, bot))
      .when(Boolean(note), (el) => el.child(div().id("bot-card-note").mx(18).mb(8).px(10).py(6).rounded(6).text_size(12)
        .bg((note.level === "error" ? t.blocked : t.accent) + "1a").text_color(note.level === "error" ? t.blocked : t.foreground).child(note.text)))
      .child(this.tabsBar(t, list))
      .child(div().id("bot-card-body").flex_1().min_h(0).overflow_y_scrollbar()
        .child(v_flex().px(18).py(12).child(this.body(t, bot, tab))));
  }

  // The tab's own view; one not started yet (it starts on the next tick) waits a moment.
  body(t, bot, tab) {
    if (!tab) return div().child("No tabs.");
    const ctx = this.ctxs.get(tab.id);
    if (!ctx) return div().text_color(t.dim).child("Loading…");
    ctx.t = t;
    return tab.render(bot, ctx);
  }
}
