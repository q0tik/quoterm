// The office (Quoterm): the person's bots and agents as little people in
// Pixel Office, Orca's pixel-art office (plugin/office.js: its renderer and
// engine, unchanged, MIT: plugin/LICENSE). Quoterm draws it on a canvas
// (gpui-kit `canvas`); lib/shim.js is the little of a browser it expects,
// lib/orca.js the Orca plugin API it talks to, served from Quoterm's
// terminals, agents, bots, items and letters (lib/people.js, lib/adapter.js),
// and lib/panels.js its overlays (HUD, toolbars, tooltip, legend, journal,
// side panel) as Quoterm elements.
//
// Three copies, one office: the strip above the status bar (props {place:
// "bottom"}, block `office`), a tab in the right panel ({place: "right"},
// block `office-panel`) and the whole office in the app's center, in place
// of the tab's terminals (`mod.open {name: "office"}`: a window `in: "tab"`,
// mod.json), which Esc, ✕ or ⌘⇧O again close.
// One office, two places: while the office is open in the center and the
// right panel shows its Office tab, that tab is the office's control panel
// (lib/panels.js controlPanel: the controls, the chosen person's page, the
// journal, the legend) and the map is only in the center. The tab's copy
// then draws from the center's office (one state, one renderer) and its own
// plugin sleeps; closed, the tab is the small office again.
// Settings → Office (shared "quoterm.office", lib/place.js) says which of the
// first two shows. Nothing moves and nothing is asked of the core while a
// copy isn't on screen. The office's files (map.json, skins/, animals/,
// agents.json) are the person's `~/.config/quoterm/office/` when there, else
// the plugin's own (office/); a change there starts the office again.
import { View, div, Canvas, canvas } from "gpui-kit";
import { InputState, h_flex } from "gpui-base";
import { agents, appHome, checking, closeOverlay, home, layout, nextCommand, openOverlay, props, readTextFile, run, settings, setShared, shared, spaces, terminals, watchFolder, window as appWindow } from "herdr";
import { startOffice, iconFor, NO_AGENT } from "./plugin/office.js";
import { makeShim } from "./lib/shim.js";
import { makeOrca, STORE } from "./lib/orca.js";
import { deskKey } from "./lib/adapter.js";
import { controlPanel, makeBadges, overlays, showPreviews } from "./lib/panels.js";
import { MAIL_LETTERS, people } from "./lib/people.js";
import * as core from "./lib/core.js";
import * as feed from "./lib/feed.js";
import { currentChat } from "./lib/chat.js";
import { BOTTOM, FOLDED, OPEN, PREF, folded, onScreen, placeCommands, pref } from "./lib/place.js";

/** How often the office asks the core for bots and items (the mail bar's pace, a bit slower). */
export const POLL_MS = 5000;
/** Bots' pictures are looked at on the first poll and every this many (they change rarely). */
export const AVATAR_EVERY = 12;
/** How often a copy on screen looks at the terminals, agents and letters it shows. */
export const LOOK_MS = 1000;
/** How often to look again for ~/.config/quoterm/office while it isn't there. */
const MISSING_MS = 2000;
/** A file the office reads: a path under its folder, nothing above it. */
const FILE = /^[a-z0-9][a-z0-9._-]*(\/[a-z0-9][a-z0-9._-]*)*$/i;
/** The side of a tool button (⤢, ✕, ▾) in the top right corner, px. */
const TOOL = 26;
/** GPUI's key names as the browser's. */
const KEYS = { escape: "Escape", left: "ArrowLeft", right: "ArrowRight", up: "ArrowUp", down: "ArrowDown" };

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

/** Where the bots panel's copy listens for `bots.card-<id>` now, if anywhere. */
function botsListening(root) {
  const b = shared("quoterm.bots");
  if (b?.enabled === false) return false;
  if (b?.place === "right") {
    const panel = find(root, "panel");
    return Boolean(find(root, "bots-panel") && panel && !panel.hidden && find(root, "panel-body")?.active === "bots-panel");
  }
  const left = find(root, "bots");
  return Boolean(left && !left.hidden);
}

/** Every copy of the office loaded now (module code is shared by a build's copies). */
const copies = new Set();
/** The last command handed on and the copies it reached: the app sends a
 *  command to every copy it shows, so the same command reaching another copy
 *  at once is that one again, while one reaching a copy it already reached is
 *  a new one (Cmd-+ twice zooms twice). */
let lastCommand = { c: null, at: 0, reached: new Set() };
/** How soon the copies get the same delivery (they wake on one turn of the app). */
const SAME_DELIVERY_MS = 150;
/** For tests: no command handed on yet. */
export const forgetCommands = () => {
  lastCommand = { c: null, at: 0, reached: new Set() };
};

/** The office open in the app's center (`mod.open office`), if any: the one the right tab controls then. */
function centerCopy() {
  return [...copies].find((x) => x.center && !x.closed) ?? null;
}

/** Whether the right panel shows the office's tab now (its copy is in its place). */
function rightShown() {
  return [...copies].some((x) => x.place === "right" && x.placed());
}

/** Copies waiting for the center's office to change (the right tab draws from it). */
let waiting = [];
/** The center's office changed (or opened, or closed): the copies drawing from it draw again. */
function changed() {
  const w = waiting;
  waiting = [];
  for (const resolve of w) resolve();
}
const nextChange = () => new Promise((resolve) => waiting.push(resolve));

/** The copy a command acts on: the window when one is open, else the copy on screen. */
function target() {
  const live = [...copies].filter((x) => x.office && x.placed());
  return live.find((x) => x.place === "window") ?? live[0] ?? null;
}

export default class Office extends View {
  init(_p, cx) {
    const p = props() ?? {};
    this.overlay = p.overlay ?? null;
    this.place = this.overlay ? "window" : p.place === "bottom" ? "bottom" : "right";
    // `office.look-<key>`: this window opens on someone's appearance editor.
    this.look = typeof p.look === "string" ? p.look : null;
    // The office in the app's center (mod.json `in: "tab"`), not the look's own window.
    this.center = this.place === "window" && !this.look;
    Object.assign(this, { bots: null, items: [], avatars: {}, root: null, polling: false, dirty: false, visible: appWindow()?.visible !== false, applied: null, office: null, shim: null, data: null, error: null, closed: false, plateKey: null, settingPlate: false });
    this.screen = Canvas.screen();
    this.badges = makeBadges(iconFor, NO_AGENT, Canvas);
    if (checking()) return;
    this.focus = cx.focus_handle?.() ?? null;
    // In the center the office is what's shown: its keys (F, arrows, Esc) are its own from the start.
    if (this.place === "window") this.focus?.focus();
    // «Табличка на столе»: one field, kept while the editor is open (InputState only here or in handlers).
    this.plate = InputState.new({ placeholder: "" });
    this.plate.on("change", () => {
      if (!this.settingPlate) this.office?.plateInput(this.plate.value());
    });
    copies.add(this);
    this.start(cx);
    cx.timer.every(LOOK_MS, (next) => this.tick(next));
    // The right tab draws from the center's office: it draws again when that changes.
    this.splitShown = null;
    if (this.place === "right" || this.center) {
      cx.spawn(async (next) => {
        while (!this.closed) {
          await nextChange();
          if (this.closed) return;
          // The tab draws the center's office anew; the center itself only when the tab came or went.
          const split = this.split();
          if ((split && this.place === "right") || split !== this.splitShown) next.notify();
        }
      });
    }
    if (this.center) changed();
    cx.spawn(async (next) => {
      for (;;) this.command(await nextCommand(), next);
    });
    this.watch(cx);
  }

  /** A fresh copy of the plugin's office (on start, and when its files change). */
  start(cx) {
    this.shim?.stop();
    const data = makeOrca({ shared, setShared, open: (who) => this.openPerson(who), chat: (key) => this.chatOf(key) });
    const shim = makeShim({
      screen: this.screen,
      dpr: () => this.dpr(),
      shown: () => this.live(),
      orca: data.orca,
      readFile: (name) => this.readFile(name),
      changed: () => {
        this.dirty = true;
      },
      clicked: (key) => {
        // With the control panel on the right, a click on someone shows their page there
        // (the plugin's own panel); «Открыть терминал» on it opens them.
        if (this.split()) return;
        const who = data.find(String(key).replace(/^w:/, ""));
        if (who) this.openPerson(who);
      },
      // A bot's plate at its desk: its card; the owner's desk: what waits for them, in Items.
      clickedPlate: (key) => {
        const who = data.find(key);
        if (who?.bot) this.openCard(who.bot, cx);
      },
      clickedThing: (type) => {
        if (type === "ceo-desk") run("mod.open", { name: "items" });
      },
    });
    Object.assign(this, { data, shim, office: null, error: null, plateKey: null });
    this.feedData();
    startOffice(shim.env).then(
      (o) => {
        if (this.shim !== shim) return;
        this.office = o;
        this.dirty = true;
        if (this.center) changed();
        if (this.look) o.starting.then(() => this.shim === shim && o.openLook(deskKey(this.look)));
      },
      (error) => {
        this.error = String(error?.message ?? error);
        this.dirty = true;
      },
    );
    this.runShim(cx);
  }

  /** The plugin's loop on this copy's tasks. */
  runShim(cx) {
    const shim = this.shim;
    cx.spawn((next) => shim.run(next, (c) => this.afterTurn(c)));
  }

  async close() {
    copies.delete(this);
    this.closed = true;
    if (this.center) changed();
    this.shim?.stop();
    this.badges.release();
    this.screen.release();
  }

  /** Device pixels per CSS pixel of the plugin: the display's scale times the app's zoom. */
  dpr() {
    return (this.screen.scale || 1) * this.zoom();
  }

  zoom() {
    const z = Number(settings()?.zoom);
    return z > 0 ? z : 1;
  }

  /** An office file: the person's folder first, else the plugin's own. */
  async readFile(name) {
    if (!FILE.test(name) || name.split("/").includes("..")) return null;
    const own = await readTextFile(`${appHome()}/office/${name}`).catch(() => null);
    if (own !== null) return own;
    return readTextFile(`${appHome()}/mods/office/office/${name}`).catch(() => null);
  }

  /** `~/.config/quoterm/office/` changed (or appeared): the office starts again on it. */
  watch(cx) {
    const dir = `${appHome()}/office`;
    cx.spawn(async (next) => {
      let missing = false;
      while (!this.closed) {
        const w = watchFolder(dir);
        if (missing) {
          // The folder wasn't there: a watch that holds now means it came, with what was put in it.
          const holds = await Promise.race([w.then(() => true, () => false), next.sleep(500).then(() => true)]);
          if (!holds) {
            await next.sleep(MISSING_MS);
            continue;
          }
          missing = false;
          await next.sleep(250);
          if (this.closed) return w.cancel?.();
          this.start(next);
          next.notify();
        }
        let changed;
        try {
          changed = await w;
        } catch {
          missing = true;
          await next.sleep(MISSING_MS);
          continue;
        }
        if (this.closed) return w.cancel?.();
        if (changed.length) {
          // A save is often several writes: let them land.
          await next.sleep(250);
          this.start(next);
          next.notify();
        }
      }
    });
  }

  /** Whether this copy is the one the person sees now, with the window up.
   *  The right tab's copy sleeps while it is the center's control panel. */
  live() {
    return appWindow()?.visible !== false && this.placed() && !(this.place === "right" && centerCopy());
  }

  /** One office, two places: the office in the center with the right tab
   *  shown. For the tab's copy: it is the control panel; for the center's:
   *  its controls and side panels are there, not over the map. */
  split() {
    if (this.place === "right") return this.placed() && Boolean(centerCopy()?.office);
    return this.center && Boolean(this.office) && rightShown();
  }

  /** Whether this copy is the one in its place now (Settings → Office, the layout), the window aside. */
  placed() {
    if (this.place === "window") return true;
    const p = pref(shared(PREF));
    if (!(p.enabled && p.place === this.place)) return false;
    const root = layout();
    if (!onScreen(root, this.place)) return false;
    return !(this.place === "bottom" && folded(root));
  }

  /** Every LOOK_MS while on screen: who is there (and the core's bots and items every POLL_MS). */
  tick(cx) {
    const visible = appWindow()?.visible !== false;
    if (visible !== this.visible) {
      this.visible = visible;
      cx.notify();
    }
    // The right panel shown or hidden while the office is in the center: the center follows.
    if (this.center && this.split() !== this.splitShown) cx.notify();
    this.shim?.checkVisible();
    if (this.shim?.stalled()) {
      console.warn("office: a turn of the plugin's loop ran past its time and was cut; the loop goes on");
      this.runShim(cx);
    }
    if (!this.live()) return;
    this.data?.storeChanged(shared(STORE));
    this.feedData();
    if (this.polling) return;
    this.polling = true;
    cx.spawn(async (next) => {
      try {
        // One look for every copy on screen (the strip and the window): lib/feed.js.
        const f = await feed.refresh(Date.now(), POLL_MS - 500, async (polls) => {
          const [bots, items] = await Promise.all([core.bots(), core.items()]);
          return { bots, items, ...(polls % AVATAR_EVERY === 0 ? { avatars: await this.readAvatars(bots) } : {}) };
        });
        Object.assign(this, { bots: f.bots, items: f.items, avatars: f.avatars });
        this.feedData();
      } finally {
        this.polling = false;
      }
      next.notify();
    });
  }

  /** Bots' pictures copied into the app's folder (image() shows only those): `{ [id]: path }`. */
  async readAvatars(bots) {
    let list = [];
    if (Array.isArray(bots)) list = bots.map((b) => ({ id: b.id, avatar: b.avatar ?? (b.dir ? `${b.dir}/avatar.png` : null) }));
    else {
      // A core without `qc bots`: the bots' folders by the names of their terminals.
      this.root ??= await core.botsRoot(undefined, home());
      const ids = new Set(terminals().map((t) => t.labels?.bot || t.name).filter(Boolean));
      list = [...ids].map((id) => ({ id, avatar: `${this.root}/${id}/avatar.png` }));
    }
    return core.avatars(list);
  }

  /** Everyone Quoterm has, as Settings → Office filters them (`over` changes the choice). */
  everyone(over = {}) {
    const p = { ...pref(shared(PREF)), ...over };
    const space = spaces().find((x) => x.active)?.id ?? null;
    return people({ terminals: terminals(), agents: agents(), activeSpace: space, bots: this.bots, items: this.items, prefs: p, avatars: this.avatars });
  }

  /** The people, items and letters, in the plugin's shapes (lib/orca.js posts what changed). */
  feedData() {
    if (!this.data) return;
    this.data.update({ everyone: this.everyone(), agents: agents(), items: this.items, letters: shared(MAIL_LETTERS)?.letters ?? null });
  }

  /** «Текущий чат» of a bot's panel: its latest conversation and what it last wrote there. */
  async chatOf(key) {
    const id = this.data?.find(key)?.bot ?? null;
    const bot = id && Array.isArray(this.bots) ? this.bots.find((b) => b.id === id) ?? null : null;
    if (!bot) return { ok: false, reason: this.bots === null ? "ядро не отдаёт ботов (qc bots)" : "ядро не знает этого бота" };
    const latest = (bot.conversations ?? []).filter((c) => c?.thread && !c.archived).sort((a, b) => (b.at_ms ?? 0) - (a.at_ms ?? 0))[0];
    const letters = latest ? await core.letters(latest.address ?? `bot:${bot.id}#${latest.thread}`) : null;
    return currentChat(bot, letters);
  }

  /** After each turn of the plugin's timers: its panels changed, so they draw again. */
  afterTurn(cx) {
    if (!this.dirty) return;
    this.dirty = false;
    const panel = this.office?.ui.panel;
    // The plate field follows whose look is open.
    const key = panel?.kind === "appearance" && panel.plate ? panel.key : null;
    if (key !== this.plateKey) {
      this.plateKey = key;
      this.settingPlate = true;
      this.plate?.set_value(key ? panel.plate.value ?? "" : "");
      this.settingPlate = false;
    }
    if (this.shim) showPreviews(this.shim.previews);
    cx.notify();
    if (this.center) changed();
  }

  // Once per start and per change of the choice, the layout follows it (as the bots panel does):
  // the strip's copy, and the right tab's while it shows (it hides itself when the office is off
  // or in the strip).
  follow() {
    if (this.place === "window") return;
    const choice = shared(PREF);
    const key = JSON.stringify(choice ?? null);
    if (key === this.applied) return;
    this.applied = key;
    for (const [name, args] of placeCommands(layout(), choice)) run(name, args);
  }

  // ---- commands and clicks

  /** `office.<command>` (keys, the palette, `herdr-app do`): the app hands it to
   *  every copy it shows, which may not be the one the person looks at (the
   *  tab's copy while the window is open), so it goes on to that one, once. */
  command(c, cx) {
    if (c === "reload") return this.start(cx);
    const now = Date.now();
    if (lastCommand.c === c && now - lastCommand.at < SAME_DELIVERY_MS && !lastCommand.reached.has(this)) {
      lastCommand.reached.add(this);
      return;
    }
    lastCommand = { c, at: now, reached: new Set([this]) };
    const to = target() ?? this;
    to.act(c, to === this ? cx : null);
  }

  act(c, cx) {
    const o = this.office;
    if (c === "fold" || c === "unfold") return this.fold(c === "unfold");
    if (c.startsWith("look-")) return this.openLook(c.slice("look-".length));
    if (c.startsWith("open-")) {
      // Anyone Quoterm has, also outside the shown space: a command names them.
      const key = c.slice("open-".length);
      const who = this.everyone({ spaces: "all" }).find((x) => x.key === key || x.address === key || x.key === `bot:${key}`);
      return who && this.openPerson(who);
    }
    // The rest acts on the office the person sees.
    if (!o || !this.placed()) return;
    if (c === "legend") o.toggleLegend();
    else if (c === "journal") o.toggleJournal();
    else if (c === "fit") o.fit();
    else if (c === "zoom-in") o.zoomBy(1);
    else if (c === "zoom-out") o.zoomBy(-1);
    else if (c === "decor" || c === "life" || c === "theme" || c === "follow" || c === "overflow") this.toolbar(c);
    else if (c.startsWith("hour-")) {
      // Shows the office at another hour of the day (`hour-22`), `hour-now` back to the clock.
      const h = Number(c.slice("hour-".length));
      globalThis.__pixelOfficeHour = Number.isInteger(h) && h >= 0 && h < 24 ? h : undefined;
      o.invalidate();
    } else if (c.startsWith("click-") || c.startsWith("hover-")) {
      // A click or the pointer at x,y (the office's px): what a mouse does, for checks without one.
      const [x, y] = c.slice(6).split(",").map(Number);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const at = { clientX: x, clientY: y, button: 0, pointerId: 1, preventDefault() {} };
      this.shim.input("pointermove", { ...at, type: "pointermove" });
      if (c.startsWith("click-")) {
        this.shim.input("pointerdown", { ...at, type: "pointerdown" });
        this.shim.input("pointerup", { ...at, type: "pointerup" });
      }
    } else if (c.startsWith("key-")) {
      // A key the office hears (`key-f`, `key-escape`), with Shift as `key-shift-d`.
      const shift = c.startsWith("key-shift-");
      const k = c.slice(shift ? 10 : 4);
      this.shim.key({ key: KEYS[k] ?? (shift ? k.toUpperCase() : k), shiftKey: shift, preventDefault() {} });
    }
    else if (c.startsWith("act-")) {
      // A panel's button by its action (`act-appearance`, `act-pin`…), for checks without a mouse.
      const [action, json] = c.slice(4).split(":");
      let data = {};
      try {
        data = json ? JSON.parse(decodeURIComponent(json)) : {};
      } catch {
        return;
      }
      void o.panelClick(action, data);
    }
    this.dirty = true;
    cx?.notify?.();
    if (this.center) changed();
  }

  /** A toolbar button of the plugin's, by what it does. */
  toolbar(what) {
    const word = { decor: "Оформление", life: "Жизнь", theme: "Тема", follow: "Следить", overflow: "Без стола" }[what];
    const b = [...this.office.ui.top.items, ...this.office.ui.controls.items].find((x) => x.textContent.includes(word));
    b?.click();
  }

  /** `look-<key>`: the office's window, opened on someone's appearance editor
   *  (a bot: `bot:<id>` or its id; anyone else by key). The office open in
   *  the center opens it there. */
  openLook(key) {
    const k = key.startsWith("bot:") || terminals().some((t) => t.address === key) ? key : `bot:${key}`;
    if (this.place === "window" && this.office) return void this.office.openLook(deskKey(k));
    openOverlay({ mod: "office", kind: "window", key: "office-look", width: 0.9, height: 0.9, props: { look: k } });
  }

  /** Someone's terminal; a bot with none running, its card. The office in
   *  the center covers the panes: it closes, so the pane shows. */
  openPerson(p, cx) {
    if (p.pane && this.place === "window" && this.overlay) closeOverlay(this.overlay);
    if (p.pane) run("pane.focus", { pane: p.pane });
    else if (p.address) run("terminal.peek", { terminal: p.address });
    else if (p.bot) this.openCard(p.bot, cx);
    else return false;
    return true;
  }

  openCard(id, cx) {
    if (botsListening(layout())) return run(`bots.card-${id}`);
    // The bots panel isn't there to open it: the card's own window.
    const spec = { mod: "bots", kind: "window", key: "bot-card", width: 900, height: 0.9, props: { bot: id, tab: "settings" } };
    if (this.card) {
      closeOverlay(this.card);
      this.card = null;
      cx?.spawn?.(async (next) => {
        await next.sleep(150);
        this.card = openOverlay(spec);
      });
    } else this.card = openOverlay(spec);
  }

  fold(open) {
    run("layout.resize", { id: BOTTOM, px: open ? OPEN : FOLDED });
  }

  // ---- input, as the browser hands it to the plugin's canvas

  /** A pointer event at the office's px (the app's zoom taken out). */
  pointer(type, e) {
    if (!this.shim) return;
    const k = this.zoom();
    const p = e?.local_position ?? e?.position ?? { x: 0, y: 0 };
    const m = e?.modifiers ?? {};
    this.shim.input(type, { type, clientX: p.x / k, clientY: p.y / k, button: 0, pointerId: 1, shiftKey: Boolean(m.shift), ctrlKey: Boolean(m.control), metaKey: Boolean(m.platform), altKey: Boolean(m.alt), preventDefault() {} });
  }

  wheel(e) {
    const k = this.zoom();
    const p = e.local_position ?? e.position ?? { x: 0, y: 0 };
    const m = e.modifiers ?? {};
    // GPUI's delta follows the fingers (down: positive); the browser's deltaY scrolls the page (down: positive).
    this.shim?.input("wheel", { type: "wheel", clientX: p.x / k, clientY: p.y / k, deltaX: -(e.delta?.x ?? 0) / k, deltaY: -(e.delta?.y ?? 0) / k, deltaMode: 0, ctrlKey: Boolean(m.control), metaKey: Boolean(m.platform), shiftKey: Boolean(m.shift), preventDefault() {} });
  }

  pinch(e) {
    const k = this.zoom();
    const p = e.local_position ?? e.position ?? { x: 0, y: 0 };
    // A browser hands a pinch over as a ctrl+wheel: fingers apart (delta > 0) is a negative deltaY.
    this.shim?.input("wheel", { type: "wheel", clientX: p.x / k, clientY: p.y / k, deltaX: 0, deltaY: -(e.delta ?? 0) * 100, deltaMode: 0, ctrlKey: true, metaKey: false, preventDefault() {} });
  }

  key(e, cx) {
    if (!this.shim || e.modifiers?.platform) return;
    const m = e.modifiers ?? {};
    const raw = String(e.key ?? "");
    const key = KEYS[raw] ?? (raw.length === 1 ? (m.shift ? (e.key_char ?? raw.toUpperCase()) : raw) : raw);
    const ui = this.office?.ui;
    const busy = Boolean(ui?.panel || ui?.pinBanner);
    let used = false;
    this.shim.key({ key, shiftKey: Boolean(m.shift), ctrlKey: Boolean(m.control), altKey: Boolean(m.alt), metaKey: false, preventDefault() { used = true; } });
    // Esc closes the office's own panel first; with none open, the office's window.
    if (key === "Escape" && !used && !busy && this.overlay) {
      closeOverlay(this.overlay);
      return cx.stop_propagation();
    }
    if (used || (key === "Escape" && busy) || (m.shift && /^d$/i.test(raw))) cx.stop_propagation();
  }

  // ---- the picture

  render(cx) {
    if (!checking()) this.follow();
    const split = this.split();
    if (split !== this.splitShown) {
      this.splitShown = split;
      // The other place follows at once (the center drops or takes back its panels).
      changed();
    }
    const c = split && this.place === "right" ? centerCopy() : null;
    if (c) return this.controls(c);
    const o = this.office;
    const P = o?.palette;
    if (this.place === "bottom" && folded(layout())) return this.bar(P);
    let root = div()
      .id("office-root")
      .size_full()
      .relative()
      .overflow_hidden()
      .bg(P?.floor ?? "#1b1d22")
      .when(this.shim?.cursor === "pointer", (el) => el.cursor_pointer())
      .when(this.shim?.cursor === "grabbing", (el) => el.cursor_grabbing())
      .when(this.shim?.cursor !== "pointer" && this.shim?.cursor !== "grabbing", (el) => el.cursor_grab())
      .child(canvas(this.screen).size_full().on_size_change(() => this.shim?.resized()))
      .on_mouse_down("left", (e, c) => {
        // A press on the office is the office's (a drag pans it): it never drags the window it's in.
        c?.stop_propagation?.();
        this.focus?.focus();
        this.pointer("pointerdown", e);
      })
      .on_mouse_up("left", (e) => this.pointer("pointerup", e))
      .on_mouse_move((e) => {
        // Let go outside the office: the drag ends as the browser's pointer capture would end it.
        if (e.pressed_button !== "left" && this.dragging) this.pointer("pointercancel", e);
        this.dragging = e.pressed_button === "left";
        this.pointer("pointermove", e);
      })
      .on_hover((on) => {
        if (!on) this.pointer("pointerleave", null);
      })
      .on_scroll_wheel((e) => this.wheel(e))
      .on_pinch((e) => this.pinch(e));
    if (this.focus) root = root.track_focus(this.focus).on_key_down((e, c) => this.key(e, c));
    // ⤢ the office in the center (the tab, the strip); ✕ closes it; ▾ folds the strip.
    const tools = (split || !o?.ui.panel) && !o?.ui.debug ? this.tools(P) : [];
    // The HUD and its buttons keep clear of the tools in the top right corner.
    const reserve = tools.length ? tools.length * TOOL + (tools.length - 1) * 4 + 8 : 0;
    if (o && this.shim) root = root.children(overlays(o, { previews: this.shim.previews, plate: this.plate, badges: this.badges, avatarOf: (key) => this.data?.find(key)?.avatar ?? null, reserve, split }));
    if (this.error) root = root.child(div().absolute().top(10).left(10).px(10).py(6).rounded(6).bg("#000000cc").text_color("#ffb4a8").text_size(12).child(`Офис не открылся: ${this.error}`));
    if (tools.length) root = root.child(h_flex().absolute().top(10).right(10).gap(4).children(tools));
    return root;
  }

  /** The right tab while the office is in the center: its control panel, on the center's office. */
  controls(c) {
    return controlPanel(c.office, {
      previews: c.shim.previews,
      plate: c.plate,
      badges: this.badges,
      avatarOf: (key) => c.data?.find(key)?.avatar ?? null,
      close: c.overlay ? () => closeOverlay(c.overlay) : null,
    });
  }

  tools(P) {
    const tool = (id, glyph, tip, onClick) =>
      div()
        .id(id)
        .size(TOOL)
        .rounded(4)
        .flex()
        .items_center()
        .justify_center()
        .text_size(13)
        .bg(P?.tag ?? "#2b2f37")
        .text_color(P?.tagText ?? "#e8e9eb")
        .cursor_pointer()
        .tooltip(tip)
        .on_mouse_down("left", (_e, c) => c.stop_propagation())
        .on_click((_e, c) => {
          c.stop_propagation();
          onClick();
        })
        .child(glyph);
    const out = [];
    if (this.place !== "window") out.push(tool("office-expand", "⤢", "Офис на весь экран (Cmd-Shift-O)", () => run("mod.open", { name: "office" })));
    if (this.place === "window" && this.overlay) out.push(tool("office-shrink", "✕", "Закрыть офис (Esc)", () => closeOverlay(this.overlay)));
    if (this.place === "bottom") out.push(tool("office-fold", "▾", "Свернуть офис", () => this.fold(false)));
    return out;
  }

  /** The folded strip: a bar that unfolds it. */
  bar(P) {
    return h_flex()
      .id("office-bar")
      .size_full()
      .px(10)
      .gap(8)
      .items_center()
      .bg(P?.labelBack ?? "#1b1d22")
      .text_color(P?.tagText ?? "#e8e9eb")
      .text_size(12)
      .cursor_pointer()
      .on_click(() => this.fold(true))
      .child(div().child("▴"))
      .child(div().child("Office"));
  }
}

