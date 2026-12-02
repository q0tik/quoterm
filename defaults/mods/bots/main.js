// Bots (Quoterm): the person's named agents, as Orca lists its bots above the
// projects. Each shows its status and unread mail; under it, its conversations
// and helpers. Settings → Bots turns the panel off or moves it: on the left
// above the projects (block `bots`) or as a tab at the top right (`bots-panel`).
// Bots also live as folders (the core's `bots/<id>/`): those show even when
// not running; a click opens the bot's card (card/card.js), whose tabs come
// from card/tabs.js. The same mod draws the card (props {bot, tab}) and the
// Import from Orca window (props {import: true}).
import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, checking, closeOverlay, home, launchPermissions, layout, nextCommand, notify, props, run, shared, terminals, theme, watchFolder } from "herdr";
import { MAIL_PEERS, firstUnread, listBots, urgent } from "./lib/model.js";
import { PREF, placeCommands, pref } from "./lib/place.js";
import { avatarAsset, botsRoot, coreBots, initials, listFolders, syncInherited, tint } from "./lib/botfiles.js";
import { Card, openCard } from "./card/card.js";
import { ImportScreen, openImport } from "./import/screen.js";
import { NewBotScreen, openNewBot } from "./card/new.js";
import { copyScript, importOne, listOrca } from "./import/orca.js";
import { openDirect } from "./lib/open.js";
import { readBot } from "./lib/botfiles.js";
import { ChatWindow, newChat, openChat } from "./chats/window.js";
import { chatRows, chatsFor, chatsProblem, followChats, newChatButton } from "./chats/sidebar.js";
import { summaryOf } from "./chats/model.js";

export { openCard, openImport, openNewBot, openChat, newChat };
/** How often the panel looks at the bots' folders when a watch isn't available. */
const FOLDERS_POLL_MS = 15000;

/** The copy started for a command draws nothing. */
const UNSEEN = { render: () => div() };

/** Conversations shown under a bot; the rest are in the Mail window. */
const THREADS = 3;

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The program's icon from the app's table: a one-color glyph or a picture.
function icon(p, size, color) {
  if (!p?.icon) return svg("mods/bots/bot.svg").size(size).flex_none().text_color(color);
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

// A window opened from a click: through cx.spawn, so the one it replaces can go first (see lib/windows.js).
function later(cx, open) {
  if (cx?.spawn) cx.spawn(async (next) => open((ms) => next.sleep(ms)));
  else open(null);
}

/** Opens a bot's (or a helper's) terminal: its pane, or a peek when it has none.
 *  A bot with nothing running opens its card. */
export function openTerminal(b, cx = null) {
  if (b.pane) run("pane.focus", { pane: b.pane });
  else if (b.address) run("terminal.peek", { terminal: b.address });
  else if (b.folder) later(cx, (sleep) => openCard(b.id, "settings", sleep));
}

/** Opens a conversation in the Mail window, through the mail mod's bar. */
export const openThread = (id) => run(`mail.open-${id}`);

export default class Bots extends View {
  init(_p, cx) {
    const p = props() ?? {};
    if (p.bot) {
      this.screen = new Card();
      return this.screen.init(p, cx);
    }
    if (p.new) {
      this.screen = new NewBotScreen();
      return this.screen.init(p, cx);
    }
    if (p.import) {
      this.screen = new ImportScreen();
      return this.screen.init(p, cx);
    }
    if (p.chats) {
      this.screen = new ChatWindow();
      return this.screen.init(p, cx);
    }
    if (p.command) {
      // Started by the app for `bots.<command>` while no bots copy shows
      // (mod.json "commands"): drawn nowhere, runs it, then closes.
      Object.assign(this, { screen: UNSEEN, runner: true, folders: [], core: null, assets: new Map() });
      if (!checking()) {
        cx.spawn(async (next) => {
          await this.command(p.command, next);
          closeOverlay(p.overlay);
        });
      }
      return;
    }
    this.screen = null;
    this.folders = [];
    // `qc bots --json`'s list, or null for a core without it (lib/model.js listBots).
    this.core = null;
    this.assets = new Map();
    this.place = props()?.place === "right" ? "right" : "left";
    // Each bot's chats, from the core (chats/sidebar.js); null until read, and for a core without bots.
    this.chats = null;
    this.allChats = new Set();
    if (!checking()) {
      this.watchFolders(cx);
      followChats(this, cx, () => {
        const c = pref(shared(PREF));
        return c.enabled && c.place === this.place;
      });
      cx.spawn(async (next) => {
        for (;;) await this.command(await nextCommand(), next);
      });
    }
    try { this.folded = new Set(JSON.parse(localStorage.getItem("folded") ?? "[]")); } catch { this.folded = new Set(); }
    this.applied = null;
  }

  close(cx) {
    return this.screen?.close?.(cx);
  }

  /** `bots.<command>` (keys, the palette, `herdr-app do`), for the copy where the bots show
   *  (or, for the ones mod.json "commands" lists, the one the app starts when none does):
   *  `import` (the window), `import-<orca folder>` (that Orca bot, now), `new` (the New bot window), `card-<id>[.<tab>]`, `open-<id>`,
   *  `chat-<id>[.<thread>]` (a chat in the center; its Home Chat without a thread), `new-chat-<id>`. */
  async command(c, cx) {
    const choice = pref(shared(PREF));
    if (!this.runner && !(choice.enabled && choice.place === this.place)) return;
    try {
      if (c.startsWith("chat-")) {
        const [id, thread] = c.slice("chat-".length).split(".");
        this.openChatOf(id, thread || null);
      } else if (c.startsWith("new-chat-")) newChat(c.slice("new-chat-".length));
      else if (c === "import") await openImport((ms) => cx.sleep(ms));
      else if (c === "new") await openNewBot((ms) => cx.sleep(ms));
      else if (c.startsWith("import-")) {
        const root = await botsRoot();
        const b = (await listOrca(root)).find((x) => x.folder === c.slice("import-".length));
        if (!b) throw new Error(`no Orca bot ${c.slice("import-".length)} in ~/.orca/bots`);
        await importOne(b, root, copyScript());
        await this.readFolders(root);
        await openCard(b.id, "settings", (ms) => cx.sleep(ms));
      } else if (c.startsWith("card-")) {
        // card-<id>, or card-<id>.<tab>
        const [id, tab] = c.slice("card-".length).split(".");
        await openCard(id, tab || "settings", (ms) => cx.sleep(ms));
      }
      else if (c.startsWith("open-")) {
        const root = await botsRoot();
        const bot = await readBot(root, c.slice("open-".length));
        await openDirect(bot, { terminals: terminals(), agents: agents(), homeDir: home(), sleep: (ms) => cx.sleep(ms), knows: (a) => terminals().some((t) => t.address === a) });
      }
    } catch (e) {
      notify({ title: "Bots", body: String(e?.message ?? e), level: "error" });
    }
    cx.notify();
  }

  // Bots whose permissions follow Settings → Agents: their command's permission
  // flags swapped when what Settings → Agents gives the bots' agents changed
  // since the last look (launchPermissions reads settings.json), which comes
  // with each read of the folders (lib/botfiles.js syncInherited). Both panels
  // may run it; a write checks what it replaces, and a bot someone wrote
  // meanwhile is tried again on the next look.
  // Null when nothing changed (no wait added to the folders' loop), else the sync's promise.
  followLaunch(root) {
    const key = JSON.stringify([...["claude", "codex", "agy"].map((a) => launchPermissions([a])), (this.folders ?? []).map((f) => f.id)]);
    if (key === this.launchSeen) return null;
    if (!this.folders?.length) {
      this.launchSeen = key;
      return null;
    }
    return syncInherited(root, launchPermissions, this.folders).then((r) => { if (!r.failed) this.launchSeen = key; }, () => {});
  }

  // The bots' folders and the core's list of them: read now, again on each
  // change under the folders, and at least every FOLDERS_POLL_MS.
  watchFolders(cx) {
    cx.spawn(async (next) => {
      const root = await botsRoot();
      for (;;) {
        await this.readFolders(root);
        const synced = this.followLaunch(root);
        if (synced) await synced;
        next.notify();
        // No folder yet (or no watch to be had): look again in a while, never in a busy loop.
        const watch = watchFolder(root);
        const seen = watch.then(() => "changed", () => "failed");
        const why = await Promise.race([seen, next.sleep(FOLDERS_POLL_MS).then(() => "timeout")]);
        watch.cancel?.();
        if (why === "failed") await next.sleep(FOLDERS_POLL_MS);
      }
    });
  }

  async readFolders(root) {
    [this.folders, this.core] = await Promise.all([listFolders(root).catch(() => []), coreBots().catch(() => null)]);
    for (const f of this.folders) {
      const key = f.avatar ? `${f.id}:${f.avatar.stamp}` : null;
      if (key && this.assets.get(f.id)?.key === key) continue;
      this.assets.set(f.id, { key, path: key ? await avatarAsset(f.id, f.avatar) : null });
    }
  }

  // The bot's face in the list: its avatar, else its program's icon, else initials.
  face(t, b, size) {
    const asset = this.assets?.get(b.id)?.path;
    if (asset) return image(asset).size(size).flex_none().rounded(size / 2);
    if (b.program?.icon || !b.folder) return icon(b.program, size, t.foreground);
    return div().size(size).flex_none().rounded(size / 2).bg(tint(t, b.id)).flex().items_center().justify_center()
      .text_size(Math.round(size * 0.42)).font_semibold().text_color(t.background).child(initials(b.name).slice(0, 1));
  }

  fold(id, cx) {
    this.folded.has(id) ? this.folded.delete(id) : this.folded.add(id);
    localStorage.setItem("folded", JSON.stringify([...this.folded]));
    cx.notify();
  }

  // Once per start and per change of the choice, the layout follows it: a
  // layout reset or an older click doesn't keep the bots where they no longer go.
  follow(choice) {
    const key = JSON.stringify(choice);
    if (key === this.applied) return;
    this.applied = key;
    for (const [name, args] of placeCommands(layout(), choice)) run(name, args);
  }

  status(t, s, compact = false) {
    if (s === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).mx(1).flex_none().text_color(t.working).spin(900);
    if (s === "blocked" && compact) return div().size(14).flex_none().rounded(4).bg(t.blocked + "26").text_size(10.5).font_bold().text_color(t.blocked).flex().items_center().justify_center().child("!");
    if (s === "blocked") return div().flex_none().px(6).h(18).rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
    if (s === "idle") return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
    return div().size(7).mx(3).flex_none().rounded(4).bg(s === "done" ? t.done : t.dim + "00");
  }

  unread(t, b) {
    return h_flex()
      .id(`bot-unread-${b.id}`)
      .flex_none()
      .h(18)
      .px(5)
      .gap(3)
      .rounded(5)
      .items_center()
      .bg(t.accent + "22")
      .text_size(10.5)
      .font_semibold()
      .text_color(t.accent)
      .cursor_pointer()
      .tooltip(`${b.unread} unread: open the conversation`)
      .on_click((_e, cx) => {
        cx.stop_propagation();
        openThread(firstUnread(b));
      })
      .child(svg("mods/bots/mail.svg").size(11).flex_none())
      .child(String(b.unread));
  }

  row(t, b) {
    const open = !this.folded.has(b.id);
    const more = b.threads.length + b.kids.length + (b.chats?.length ?? 0) > 0;
    const shown = open ? b.status : urgent(b);
    return h_flex()
      .id(`bot-${b.id}`)
      .px(8)
      .h(30)
      .flex_none()
      .rounded(8)
      .items_center()
      .gap(8)
      .when(b.focused, (el) => el.bg(t.selected))
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      // With the core's chats, the bot opens its Home Chat (its terminal is in the chat's head).
      .on_click((_e, cx) => (b.chats ? this.openChatOf(b.id, null) : openTerminal(b, cx)))
      .child(
        div()
          .id(`bot-fold-${b.id}`)
          .w(12)
          .flex_none()
          .text_color(t.dim)
          .when(more, (el) => el
            .hover((s) => s.text_color(t.foreground))
            .on_click((_e, cx) => {
              cx.stop_propagation();
              this.fold(b.id, cx);
            })
            .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11))),
      )
      .child(this.face(t, b, 16))
      .child(h_flex().flex_1().min_w(0).gap(5).items_center()
        .child(div().min_w(0).truncate().text_color((b.status === "idle" || !b.address) && !b.focused ? t.muted : t.foreground).child(b.name))
        .when(Boolean(b.space), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(`· ${b.space}`))))
      .when(b.unread > 0 && !b.chats, (el) => el.child(this.unread(t, b)))
      // Folded, its chats' unread letters still show: a dot.
      .when(Boolean(b.chats) && !open && b.unread > 0, (el) => el.child(div().id(`bot-chats-unread-${b.id}`).size(6).flex_none().rounded(3).bg(t.accent)))
      .when(Boolean(b.chats), (el) => el.child(newChatButton(t, b.id, b.name)))
      .when(b.folder, (el) => el.child(div()
        .id(`bot-card-${b.id}`)
        .flex_none()
        .text_color(t.dim)
        .cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .tooltip("The bot's card: settings, soul and memory")
        .on_click((_e, cx) => {
          cx.stop_propagation();
          later(cx, (sleep) => openCard(b.id, "settings", sleep));
        })
        .child(svg("mods/workspace-chrome/settings.svg").size(12))))
      .when(Boolean(b.paused) && !b.address, (el) => el.child(div().id(`bot-paused-${b.id}`).flex_none().px(5).h(16).rounded(4)
        .bg(t.dim + "22").text_size(10).text_color(t.dim).flex().items_center().child("paused")))
      .child(this.status(t, shown));
  }

  thread(t, th) {
    return h_flex()
      .id(`bot-thread-${th.id}`)
      .pl(34)
      .pr(8)
      .h(26)
      .flex_none()
      .gap(7)
      .rounded(7)
      .items_center()
      .text_size(12.5)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => openThread(th.id))
      .child(svg("mods/bots/mail.svg").size(12).flex_none().text_color(th.unread ? t.accent : t.dim))
      .child(div().flex_1().min_w(0).truncate().text_color(th.unread ? t.foreground : t.muted).child(th.title || th.id))
      .when(th.unread > 0, (el) => el.child(div().size(6).flex_none().rounded(3).bg(t.accent)));
  }

  kid(t, k) {
    return h_flex()
      .id(`bot-kid-${k.address}`)
      .pl(22 + k.depth * 12)
      .pr(8)
      .h(26)
      .flex_none()
      .gap(7)
      .rounded(7)
      .items_center()
      .text_size(12.5)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => openTerminal(k))
      .child(icon(k.program, 13, t.muted))
      .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(k.name))
      .child(this.status(t, k.status, true));
  }

  /** Opens a bot's chat; its Home Chat without a thread (a new chat before it has one). */
  openChatOf(id, thread) {
    const chats = chatsFor(this, id) ?? [];
    const target = thread ?? chats.find((c) => c.home)?.thread ?? null;
    if (target) openChat(id, target);
    else newChat(id, true);
  }

  rows(t, bot) {
    const chats = chatsFor(this, bot.id);
    const b = chats ? { ...bot, chats, threads: [], ...this.chatSummary(chats, bot) } : bot;
    if (this.folded.has(b.id)) return [this.row(t, b)];
    if (chats) {
      const all = this.allChats.has(b.id);
      return [
        this.row(t, b),
        ...chatRows(t, b.id, chats, { all, onAll: (_e, cx) => { this.allChats.add(b.id); cx.notify(); } }),
        // A chat's own terminal is its chat's (Terminal in its head); what that agent started still shows.
        ...b.kids.filter((k) => !chats.some((c) => c.terminal === k.address)).map((k) => this.kid(t, k)),
      ];
    }
    const threads = b.threads.slice(0, THREADS).map((th) => this.thread(t, th));
    const rest = b.threads.length - THREADS;
    return [
      this.row(t, b),
      ...threads,
      ...(rest > 0 ? [div().id(`bot-more-${b.id}`).pl(34).h(22).flex_none().flex().items_center().text_size(11.5).text_color(t.dim).cursor_pointer()
        .hover((s) => s.text_color(t.foreground)).on_click(() => run("mail.open")).child(`${rest} more in Mail`)] : []),
      ...b.kids.map((k) => this.kid(t, k)),
    ];
  }

  // A bot's line from its chats: unread over them, and the status a folded row shows.
  chatSummary(chats, b) {
    const s = summaryOf(chats);
    return { unread: s.unread, status: s.needsYou ? "blocked" : s.replying ? "working" : b.status };
  }

  // The narrow sidebar: an icon and a status per bot.
  compact(t, bots) {
    return v_flex().id("bots-list").size_full().min_h(0).bg(t.chrome).pt(6).gap(2).overflow_y_scrollbar()
      .children(bots.map((b) => h_flex()
        .id(`bot-${b.id}`)
        .h(26)
        .mx(6)
        .px(4)
        .rounded(6)
        .flex_none()
        .items_center()
        .justify_between()
        .when(b.focused, (el) => el.bg(t.selected))
        .hover((s) => s.bg(t.hover))
        .tooltip(b.name)
        .on_click((_e, cx) => openTerminal(b, cx))
        .child(this.face(t, b, 14))
        .child(this.status(t, urgent(b), true))));
  }

  render(cx) {
    if (this.screen) return this.screen.render(cx);
    const t = theme();
    const choice = pref(shared(PREF));
    this.follow(choice);
    const here = choice.enabled && choice.place === this.place;
    if (!here) {
      // Hidden by the layout commands above; says why for the moment it shows.
      return v_flex().size_full().bg(t.chrome).p(16).text_size(12).text_color(t.dim)
        .child(choice.enabled ? "The bots are on the left: Settings → Bots." : "The bots are off: Settings → Bots.");
    }
    const bots = listBots(terminals(), agents(), shared(MAIL_PEERS), this.folders, this.core);
    const narrow = this.place === "left" && (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;
    if (narrow) return this.compact(t, bots);
    const header = h_flex()
      .px(16)
      .h(36)
      .pt(10)
      .flex_none()
      .items_center()
      .gap(6)
      .child(div().text_size(11.5).font_medium().text_color(t.dim).child("Bots"))
      .when(bots.length > 0, (el) => el.child(div().text_size(11).text_color(t.dim).child(String(bots.length))))
      .child(div().flex_1())
      .child(
        div()
          .id("bots-new")
          .text_color(t.dim)
          .cursor_pointer()
          .hover((s) => s.text_color(t.foreground))
          .tooltip("New bot")
          .on_click((_e, cx) => later(cx, (sleep) => openNewBot(sleep)))
          .child(svg("mods/workspace-chrome/plus.svg").size(13)),
      )
      .child(
        div()
          .id("bots-settings")
          .text_color(t.dim)
          .cursor_pointer()
          .hover((s) => s.text_color(t.foreground))
          .tooltip("Where the bots show: Settings → Bots")
          .on_click(() => run("app.settings", { section: "bots" }))
          .child(svg("mods/workspace-chrome/settings.svg").size(13)),
      );
    // No commands here: the CLI's name is the core's business (conversations/core.js).
    const empty = v_flex()
      .id("bots-empty")
      .px(16)
      .pt(4)
      .gap(8)
      .items_start()
      .child(div().text_size(12).line_height("17px").text_color(t.dim).child("No bots yet. Make one: a name, a soul and a memory."))
      .child(h_flex().gap(6).flex_wrap().child(
        div()
          .id("bots-empty-new")
          .h(26)
          .px(10)
          .gap(6)
          .rounded(6)
          .flex()
          .items_center()
          .border_1()
          .border_color(t.border)
          .bg(t.raised)
          .text_size(12)
          .font_medium()
          .cursor_pointer()
          .hover((s) => s.opacity(0.88))
          .on_click((_e, cx) => later(cx, (sleep) => openNewBot(sleep)))
          .child(svg("mods/workspace-chrome/plus.svg").size(12).text_color(t.muted))
          .child("New bot"),
      ));
    return v_flex()
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .text_size(13)
      // On the left, a line above the projects, as the Agents list has above itself.
      .when(this.place === "left", (el) => el.border_b(1).border_color(t.border))
      .child(header)
      .when(bots.length === 0, (el) => el.child(empty))
      .child(v_flex().id("bots-list").flex_1().min_h(0).px(8).pb(6).overflow_y_scrollbar().children([...chatsProblem(t, this), ...bots.flatMap((b) => this.rows(t, b))]));
  }
}
