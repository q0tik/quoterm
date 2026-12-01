// The office (Quoterm): the person's bots and agents as little people in a
// pixel-art office, after Pixel Office for Orca (its art, MIT: art/README.md).
// Where someone stands is what they are doing: at their desk typing while
// they work, in the queue at the person's desk with a sign while they wait
// for them, in the lounge when they rest. Letters fly between them as
// envelopes. A click on someone opens their terminal; on a bot's plate, its card.
//
// Three copies, one picture: the strip above the status bar (props {place:
// "bottom"}, block `office`), a tab in the right panel ({place: "right"},
// block `office-panel`) and a window (`mod.open {name: "office"}`). Settings →
// Office (shared "quoterm.office", lib/place.js) says which of the first two
// shows. Nothing moves and nothing is asked of the core while the window or
// the block isn't on screen.
import { View, div, image, svg } from "gpui-kit";
import { ScrollHandle, h_flex } from "gpui-base";
import { agents, checking, closeOverlay, home, layout, nextCommand, openOverlay, props, qc, run, setShared, settings, shared, spaces, terminals, theme, window as appWindow } from "herdr";
import * as core from "./lib/core.js";
import * as feed from "./lib/feed.js";
import { HANDS, HAND_STEPS } from "./art/sprites.js";
import { BOTTOM, FOLDED, PREF, folded, onScreen, openHeight, placeCommands, pref } from "./lib/place.js";
import { MAIL_LETTERS, counts, describe, flights, people } from "./lib/model.js";
import { PINS, cleanPins, pin, plan, swap, unpin } from "./lib/seating.js";
import { LEGEND, logRows } from "./lib/maillog.js";
import { cardOf, loadBot } from "./lib/card.js";
import { LOOKS_KEY, LOOK_OPTIONS, applyLooks, cleanLook, lookOf } from "./lib/looks.js";
import { figure as drawLook, typeHands } from "./art/looks.js";
import { ATLAS } from "./art/sprites.js";
import { anchor, figures, layout as lay } from "./lib/scene.js";
import { Scene } from "./lib/scene/index.js";
import { anchorOf } from "./lib/scene/building.js";

/** How often the office asks the core for bots and items: the mail bar's pace, a bit slower. */
export const POLL_MS = 5000;
/** Pictures are looked at again every this many polls. */
const AVATAR_EVERY = 12;
/** An envelope's flight, the reading after it, a walk from one place to another. */
export const FLIGHT_MS = 1600;
const READ_MS = 2600;
export const WALK_MS = 900;
/** Typing: the hands move this often (`.frames`: a redraw per step, not per screen frame). */
export const TYPE_MS = 400;
const BLOCK = "\u2588";

const SPRITE = (name) => `mods/office/sprites/${name}.svg`;
/** Hover this long over someone and their card opens; leave it this long and it closes. */
export const CARD_OPEN_MS = 450;
export const CARD_CLOSE_MS = 350;
/** One card for every copy: the copy that opened it, and whether the pointer is in it. */
const hoverCard = { id: null, key: null, inside: false, owner: null };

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

export default class Office extends View {
  init(_p, cx) {
    const p = props() ?? {};
    this.place = p.overlay ? "window" : p.place === "right" ? "right" : "bottom";
    this.overlay = p.overlay ?? null;
    // A copy may be one of the office's small windows: someone's card
    // (props.card: their key), the look picker (props.look), the log or the
    // legend (props.panel).
    this.cardKey = p.card ?? null;
    this.lookKey = p.look ?? null;
    this.panel = p.panel ?? null;
    if (this.cardKey || this.lookKey || this.panel) this.place = "popup";
    Object.assign(this, {
      bots: null, items: [], avatars: {}, root: null, polling: false, queued: 0, scroll: ScrollHandle.new(),
      seats: new Map(), seen: null, letters: null, flying: [], spots: new Map(), moves: new Map(), moveSeq: 0,
      width: 0, visible: appWindow()?.visible !== false, applied: null, card: null,
      leaving: new Map(), present: new Map(), hoverAt: null, extra: null, swapping: false,
    });
    try { this.seats = new Map(JSON.parse(localStorage.getItem("seats") ?? "[]")); } catch { this.seats = new Map(); }
    if (checking()) return;
    if (this.place === "popup") return this.initPopup(cx);
    this.focus = cx.focus_handle?.() ?? null;
    cx.timer.every(POLL_MS, (next) => this.tick(next));
    this.tick(cx);
    cx.spawn(async (next) => {
      for (;;) this.command(await nextCommand(), next);
    });
  }

  /** `office.<command>` (keys, the palette, `herdr-app do`), as the clicks do:
   *  `open-<key>` (someone's terminal: `bot:<id>` or a terminal's address),
   *  `card-<bot id>`, `fold`, `unfold`. */
  command(c, cx) {
    if (c === "fold" || c === "unfold") return this.place === "bottom" && this.fold(c === "unfold");
    // The building's extensions (decor, life…) take their own commands first.
    if (this.house?.command(c, cx)) return;
    // The building's camera (the tab and the window): `fit` shows it whole (F), `zoom-in`, `zoom-out`.
    if (c === "fit" || c === "zoom-in" || c === "zoom-out") return this.house?.key({ fit: "f", "zoom-in": "+", "zoom-out": "-" }[c], cx);
    // One copy answers what opens a window: the strip, else the tab, else the window.
    if (c === "log" || c === "legend") return this.leads() && this.openPanel(c);
    if (c.startsWith("look-")) return this.leads() && this.openLook(c.slice("look-".length));
    // Someone's card without the pointer (keys, the palette): as resting on them does.
    if (c.startsWith("about-")) {
      if (!this.leads()) return;
      this.hoverAt = null;
      return cx?.spawn?.((next) => this.showCard(c.slice("about-".length), next));
    }
    if (c.startsWith("pin-")) return this.leads() && this.setPin(c.slice("pin-".length), true);
    if (c.startsWith("unpin-")) return this.leads() && this.setPin(c.slice("unpin-".length), false);
    if (c.startsWith("swap-")) {
      const [a, b] = c.slice("swap-".length).split(",");
      return this.leads() && a && b && this.swapSeats(a, b);
    }
    if (c.startsWith("card-")) return this.openCard(c.slice("card-".length), cx);
    if (c.startsWith("open-")) {
      const key = c.slice("open-".length);
      const p = pref(shared(PREF));
      const space = spaces().find((x) => x.active)?.id ?? null;
      const everyone = this.everyone(space, { ...p, spaces: "all" });
      const who = everyone.find((x) => x.key === key || x.address === key);
      if (who) this.openPerson(who, cx);
    }
  }

  /** Everyone shown, in the looks the person chose for them. */
  everyone(space, p) {
    const list = people({ terminals: terminals(), agents: agents(), activeSpace: space, bots: this.bots, items: this.items, prefs: p, avatars: this.avatars });
    return applyLooks(list, shared(LOOKS_KEY));
  }

  /** The copy that answers commands which open a window, so one opens:
   *  the strip when it is on, else the tab, else a window of the office. */
  leads() {
    const p = pref(shared(PREF));
    if (this.place === "popup") return false;
    if (this.place !== "window") return p.enabled && p.place === this.place;
    return !(p.enabled && onScreen(layout(), p.place));
  }

  /** The log of letters or the legend, as a small window by the office. */
  openPanel(panel) {
    openOverlay({ mod: "office", kind: "window", key: `office-${panel}`, width: panel === "log" ? 420 : 460, height: panel === "log" ? 440 : 400, props: { panel } });
  }

  /** The look picker for someone (a bot: `bot:<id>` or its id; anyone by key). */
  openLook(key) {
    const k = key.startsWith("bot:") || !/^[a-z0-9][a-z0-9-]*$/.test(key) || terminals().some((t) => t.address === key) ? key : `bot:${key}`;
    openOverlay({ mod: "office", kind: "window", key: "office-look", width: 560, height: 640, props: { look: k } });
  }

  setPin(key, on) {
    const pins = shared(PINS);
    const seats = this.seating?.seats ?? this.seats;
    setShared(PINS, on ? pin(pins, key, seats) : unpin(pins, key));
  }

  swapSeats(a, b) {
    setShared(PINS, swap(shared(PINS), a, b, this.seating?.seats ?? this.seats));
  }

  /** Whether this copy is the one the person sees now, with the window up. */
  live() {
    const p = pref(shared(PREF));
    if (this.place !== "window" && !(p.enabled && p.place === this.place)) return false;
    const root = layout();
    if (!onScreen(root, this.place)) return false;
    if (this.place === "bottom" && folded(root)) return false;
    return appWindow()?.visible !== false;
  }

  /** Every POLL_MS: notice the window coming back (render restarts the
   *  picture), and while on screen ask the core for bots and items. */
  tick(cx) {
    const visible = appWindow()?.visible !== false;
    if (visible !== this.visible) {
      this.visible = visible;
      cx.notify();
    }
    if (!this.live() || this.polling) return;
    this.polling = true;
    cx.spawn(async (next) => {
      try {
        // One look for every copy on screen (the strip and the window): lib/feed.js.
        const f = await feed.refresh(Date.now(), POLL_MS - 500, (polls) => this.ask(polls));
        Object.assign(this, { bots: f.bots, items: f.items, avatars: f.avatars });
      } finally {
        this.polling = false;
      }
      // A redraw only when the core said something new: what the app knows
      // itself (terminals, agents, shared state) redraws the office on its own.
      const said = JSON.stringify([this.bots, this.items, this.avatars]);
      if (said !== this.said) {
        this.said = said;
        next.notify();
      }
    });
  }

  /** The core's bots and items; their pictures on the first look and every AVATAR_EVERY. */
  async ask(polls) {
    const [bots, items] = await Promise.all([core.bots(), core.items()]);
    return { bots, items, ...(polls % AVATAR_EVERY === 0 ? { avatars: await this.readAvatars(bots) } : {}) };
  }

  async readAvatars(bots) {
    let list = [];
    if (Array.isArray(bots)) list = bots.map((b) => ({ id: b.id, avatar: b.avatar ?? (b.dir ? `${b.dir}/avatar.png` : null) }));
    else {
      this.root ??= await core.botsRoot(undefined, home());
      const ids = new Set(terminals().map((t) => t.labels?.bot || t.name).filter(Boolean));
      list = [...ids].map((id) => ({ id, avatar: `${this.root}/${id}/avatar.png` }));
    }
    return core.avatars(list);
  }

  // Once per start and per change of the choice, the layout follows it (as the bots panel does).
  follow(choice) {
    if (this.place !== "bottom") return;
    const key = JSON.stringify(choice);
    if (key === this.applied) return;
    this.applied = key;
    for (const [name, args] of placeCommands(layout(), choice, { resize: true })) run(name, args);
  }

  // ---- clicks

  openPerson(p, cx) {
    cx?.stop_propagation?.();
    if (p.pane) run("pane.focus", { pane: p.pane });
    else if (p.address) run("terminal.peek", { terminal: p.address });
    else if (p.bot) this.openCard(p.bot, cx);
  }

  openCard(id, cx) {
    cx?.stop_propagation?.();
    if (botsListening(layout())) return run(`bots.card-${id}`);
    // The bots panel isn't there to open it: the card's own window, as AGENTS.md describes it.
    const spec = { mod: "bots", kind: "window", key: "bot-card", width: 900, height: 0.9, props: { bot: id, tab: "settings" } };
    if (this.card) {
      closeOverlay(this.card);
      this.card = null;
      cx?.spawn?.(async (next) => { await next.sleep(150); this.card = openOverlay(spec); });
    } else this.card = openOverlay(spec);
  }

  fold(open) {
    const p = pref(shared(PREF));
    run("layout.resize", { id: BOTTOM, px: open ? openHeight(p.scale) : FOLDED });
  }

  // ---- the picture

  /** Who is where now, the letters in flight and who walks: kept between renders. */
  scene(everyone, width, wrap, now) {
    const seating = plan(everyone, this.seats, cleanPins(shared(PINS)));
    const text = JSON.stringify([...seating.seats]);
    if (text !== this.seatsText) {
      this.seatsText = text;
      this.seats = seating.seats;
      try { localStorage.setItem("seats", text); } catch { /* a check has no storage */ }
    }
    this.seating = seating;
    const s = lay(everyone, seating, { width, wrap });
    // A worker that finished leaves: it walks to the door and is gone.
    const here = new Set(everyone.map((p) => p.key));
    for (const [key, was] of this.present) {
      if (!here.has(key) && was.p.kind === "worker" && was.spot) this.leaving.set(key, { p: was.p, from: was.spot, until: now + WALK_MS * 2, seq: (this.moveSeq += 1) });
    }
    for (const [key, l] of this.leaving) if (l.until <= now || here.has(key)) this.leaving.delete(key);
    this.present = new Map(everyone.map((p) => [p.key, { p, spot: s.spots.get(p.key) ?? null }]));
    // A new place: walk there (the same element glides; a walking picture shows meanwhile).
    for (const p of everyone) {
      const spot = s.spots.get(p.key);
      const was = this.spots.get(p.key);
      if (spot && was && (spot.x !== was.x || spot.y !== was.y)) {
        this.moveSeq += 1;
        this.moves.set(p.key, { seq: this.moveSeq, dir: spot.x < was.x ? "left" : "right", until: now + WALK_MS });
      }
    }
    this.spots = s.spots;
    for (const [key, m] of this.moves) if (m.until <= now) this.moves.delete(key);
    // Letters: new ones fly from where the sender is to where the reader is.
    const letters = shared(MAIL_LETTERS)?.letters ?? null;
    if (letters !== this.letters) {
      this.letters = letters;
      const r = flights(this.seen, letters ?? [], everyone, now);
      this.seen = r.seen;
      for (const f of r.flights) this.flying.push({ ...f, a: anchor(s, f.from), b: anchor(s, f.to) });
    }
    this.flying = this.flying.filter((f) => now - f.at < FLIGHT_MS + READ_MS);
    return s;
  }

  render(cx) {
    const t = theme();
    const p = pref(shared(PREF));
    if (this.place === "popup") return this.popup(t, p, cx);
    if (!checking()) this.follow(p);
    const root = layout();
    if (this.place === "bottom" && folded(root)) return this.bar(t, p);
    if (p.view === "building") return this.building(t, p, cx);
    const live = this.live();
    const zoom = settings()?.zoom ?? 1;
    const s = p.scale;
    const wrap = this.place !== "bottom";
    const widthArt = Math.max(160, Math.floor((this.width || 900) / zoom / s));
    const now = Date.now();
    const space = spaces().find((x) => x.active)?.id ?? null;
    const everyone = this.everyone(space, p);
    const scene = this.scene(everyone, widthArt, wrap, now);
    const walking = new Map([...this.moves].map(([k, m]) => [k, m.dir]));
    const reading = new Set(this.flying.filter((f) => f.to.kind === "person" && now - f.at >= 0).map((f) => f.to.key));
    const byKey = new Map(everyone.map((x) => [x.key, x]));
    const spaceNames = new Map(spaces().map((x) => [x.id, x.name]));

    const nodes = [...scene.nodes, ...figures(scene, everyone, { walking: live ? walking : new Map(), reading: live ? reading : new Set() })].sort((a, b) => a.z - b.z);
    const els = nodes.map((n) => this.node(n, s, t, live, byKey, spaceNames, now));
    if (live) for (const f of this.flying) els.push(this.envelope(f, s));
    if (live) els.push(...this.leavers(scene, s));

    const body = div().id("office-root").size_full().relative().bg(t.background)
      .on_size_change((size, cx) => { if (Math.abs(size.width - this.width) > 1) { this.width = size.width; cx.notify(); } });
    let scroller;
    if (wrap) {
      const picture = div().id("office-scene").relative().w(scene.w * s).h(scene.h * s).flex_none().children(els);
      scroller = div().id("office-scroll").size_full().overflow_y_scroll().child(picture);
    } else {
      // The strip scrolls sideways when it doesn't fit. Everything is placed in the
      // first part; the second is the person's office's room, so the strip can
      // bring it into view when someone new waits for the person.
      // The scroll area's own children, so `scroll_to_item(1)` finds the second.
      scroller = h_flex().id("office-scroll").size_full().items_start().overflow_x_scrollbar().track_scroll(this.scroll)
        .child(div().id("office-scene").relative().w(scene.bossX * s).h(scene.h * s).flex_none().children(els))
        .child(div().id("office-scene-boss").w((scene.w - scene.bossX) * s).h(scene.h * s).flex_none());
      const queued = everyone.filter((x) => x.zone === "queue").length;
      if (queued > this.queued && scene.w > widthArt) this.scroll.scroll_to_item(1);
      this.queued = queued;
    }
    const tool = (id, glyph, tip, x, onClick) => div().id(id).absolute().top(4).right(x).size(18).rounded(4).flex().items_center().justify_center()
      .text_size(11).text_color(t.muted).bg(t.chrome).opacity(0.85).cursor_pointer().hover((st) => st.bg(t.hover).text_color(t.foreground))
      .tooltip(tip).on_click((_e, c) => { c.stop_propagation(); onClick(); }).child(glyph);
    const right = this.place === "bottom" ? 28 : 6;
    return body.child(scroller)
      .child(tool("office-log", "✉", "Letters: who wrote to whom, and when", right + 22, () => this.openPanel("log")))
      .child(tool("office-legend", "?", "What the pictures mean", right, () => this.openPanel("legend")))
      .children(this.sizeTools(tool, right + 44))
      .when(this.place === "bottom", (el) => el.child(
        div().id("office-fold").absolute().top(4).right(6).size(18).rounded(4).flex().items_center().justify_center()
          .text_size(11).text_color(t.muted).bg(t.chrome).opacity(0.85).cursor_pointer().hover((st) => st.bg(t.hover).text_color(t.foreground))
          .tooltip("Fold the office").on_click(() => this.fold(false)).child("▾")))
      .when(everyone.length === 0, (el) => el.child(
        // On a light card, so it reads over the wooden floor in any theme.
        div().id("office-empty").absolute().left(LOUNGE_HINT * s).top(20 * s).px(8).py(3).rounded(6)
          .bg(EMPTY_CARD).text_size(12).text_color(EMPTY_INK)
          .child("Nobody is in yet: agents you start and your bots come to work here.")));
  }

  /** The building (lib/scene): one scene, the strip's rooms in a row or the
   *  tab's and window's camera. Shared "quoterm.office".view = "building". */
  building(t, p, cx) {
    const live = this.live();
    const now = Date.now();
    const space = spaces().find((x) => x.active)?.id ?? null;
    const everyone = this.everyone(space, p);
    const byKey = new Map(everyone.map((x) => [x.key, x]));
    const spaceNames = new Map(spaces().map((x) => [x.id, x.name]));
    this.house ??= new Scene(this.place);
    const office = shared(PREF) ?? {};
    // Letters: the same flights as the band, landing where people are in the building.
    const letters = shared(MAIL_LETTERS)?.letters ?? null;
    if (letters !== this.letters) {
      this.letters = letters;
      const r = flights(this.seen, letters ?? [], everyone, now);
      this.seen = r.seen;
      for (const f of r.flights) this.flying.push({ ...f, a: anchorOf(this.house.spots, f.from), b: anchorOf(this.house.spots, f.to) });
    }
    this.flying = this.flying.filter((f) => now - f.at < FLIGHT_MS + READ_MS);
    const reading = new Set(this.flying.filter((f) => f.to.kind === "person").map((f) => f.to.key));
    const on = {
      hover: (n, on, c) => { const who = byKey.get(n.key); if (n.kind === "person" && who) this.hover(who, on, c); },
      move: (_n, e) => { this.hoverAt = e.position; },
      clickable: (n) => ["person", "kid", "label", "face"].includes(n.kind) || n.item?.type === "ceo-desk",
      click: (n, c) => {
        if (this.house.dragged) { this.house.dragged = false; return; }
        if (n.kind === "person") return this.openPerson(byKey.get(n.key), c);
        if (n.kind === "kid") return this.openPerson({ pane: n.kid.pane, address: n.kid.address }, c);
        if (n.kind === "label" || n.kind === "face") return byKey.get(n.key)?.bot && this.openCard(byKey.get(n.key).bot, c);
        if (n.item?.type === "ceo-desk") return run("mod.open", { name: "items" });
      },
      tooltip: (n) => {
        const who = n.key ? byKey.get(n.key) : null;
        // Someone's card opens on its own when the pointer rests (hover below): no words here.
        if (n.kind === "person" && who) return null;
        if (n.kind === "kid") return `${n.kid.name}: ${n.kid.status ?? "running"} (a helper)`;
        if (n.item?.type === "ceo-desk") return "Your desk: what waits for you is in Items";
        return null;
      },
    };
    const zoom = settings()?.zoom ?? 1;
    const envelopes = live && this.place !== "bottom" && this.house.camera ? this.flying.map((f) => this.envelope(this.screen(f), this.house.camera.zoom)) : [];
    // ✉ the letter log, ? the legend, in the corner as on the band.
    const tool = (id, glyph, tip, x, onClick) => div().id(id).absolute().top(4).right(x).size(18).rounded(4).flex().items_center().justify_center()
      .text_size(11).text_color(t.muted).bg(t.chrome).opacity(0.85).cursor_pointer().hover((st) => st.bg(t.hover).text_color(t.foreground))
      .tooltip(tip).on_click((_e, c) => { c.stop_propagation(); onClick(); }).child(glyph);
    const right = this.place === "bottom" ? 28 : 6;
    const tools = [tool("office-log", "✉", "Letters: who wrote to whom, and when", right + 22, () => this.openPanel("log")), tool("office-legend", "?", "What the pictures mean", right, () => this.openPanel("legend")), ...this.sizeTools(tool, right + 44)];
    const el = this.house.render({ people: everyone, office, theme: t, live, now, scale: p.scale, on, cx, reading: live ? reading : new Set(), zoom, extra: [...envelopes, ...tools], pins: cleanPins(shared(PINS)) });
    if (this.place === "bottom" || !this.focus) return el;
    return el.track_focus(this.focus).on_mouse_down("left", () => this.focus.focus()).on_key_down((e, c) => {
      const key = e.key === "=" ? "+" : e.key;
      if (!e.modifiers?.platform && !e.modifiers?.control && this.house.key(key, c)) c.stop_propagation();
    });
  }

  /** A flight's ends on the camera's screen: envelope() draws in art px × s from 0, so shift them. */
  screen(f) {
    const cam = this.house.camera;
    const v = this.house.view;
    const ox = Math.round(v.width / 2 - cam.x * cam.zoom) / cam.zoom;
    const oy = Math.round(v.height / 2 - cam.y * cam.zoom) / cam.zoom;
    return { ...f, a: { x: f.a.x + ox, y: f.a.y + oy }, b: { x: f.b.x + ox, y: f.b.y + oy } };
  }

  /** ⤢ in the tab opens the office on the whole screen (the window, mod.json's
   *  overlay); ⤡ in that window closes it. */
  sizeTools(tool, x) {
    if (this.place === "right") return [tool("office-expand", "⤢", "The office on the whole screen (Cmd-Shift-O)", x, () => run("mod.open", { name: "office" }))];
    if (this.place === "window" && this.overlay) return [tool("office-shrink", "⤡", "Close the whole-screen office", x, () => closeOverlay(this.overlay))];
    return [];
  }

  /** One thing, person, sign or plate, placed in px. */
  node(n, s, t, live, byKey, spaceNames, now) {
    const box = (el) => el.absolute().left(n.x * s).top(n.y * s).w(n.w * s).h(n.h * s);
    if (n.kind === "label") {
      const p = byKey.get(n.key);
      const pinned = p && cleanPins(shared(PINS))[p.key];
      const el = box(div().id(`o-${n.id}`)).text_size(Math.max(9, Math.round((n.worker ? 3.2 : 3.6) * s))).line_height(`${n.h * s}px`).truncate()
        .text_color(n.dim ? "#8a7f70" : n.worker ? "#5b6b7a" : "#3b3226").when(!n.worker, (e) => e.font_semibold()).child(`${pinned ? "📌" : ""}${n.text}`);
      return p?.bot ? el.cursor_pointer().on_click((_e, cx) => this.openCard(p.bot, cx)).tooltip(`${p.name}: open the bot's card`) : el;
    }
    if (n.kind === "face") {
      const p = byKey.get(n.key);
      return box(div().id(`o-${n.id}`)).rounded(2 * s).overflow_hidden().border(1).border_color("#6e5d4e").cursor_pointer()
        .on_click((_e, cx) => this.openCard(p.bot, cx)).tooltip(`${p.name}: open the bot's card`)
        .child(image(n.avatar).size_full());
    }
    if (n.kind === "person") {
      const p = byKey.get(n.key);
      const el = box(div().id(`o-${n.id}`)).cursor_pointer()
        .on_click((_e, cx) => this.openPerson(p, cx))
        .on_mouse_move((e) => { this.hoverAt = e.position; })
        .on_hover((on, cx) => this.hover(p, on, cx));
      if (p?.lookChoice) {
        // A look the person chose: the art's layers (art/looks.js), in the same pose.
        const [pose, facing] = posed(n.sprite);
        if (!live) return el.child(figureEl(p.lookChoice, pose, facing, s));
      }
      if (!live) return el.child(image(SPRITE(n.sprite)).size_full());
      const glide = el.transition("left", { duration: WALK_MS, easing: "linear" }).transition("top", { duration: WALK_MS, easing: "linear" });
      const pose = this.pose(n, p, s);
      if (n.walk) {
        // On the way: the walking picture, swapped for the pose when it gets
        // there, once, natively; nothing keeps running after.
        const m = this.moves.get(n.key);
        const walker = p?.lookChoice ? figureEl(p.lookChoice, "walk", n.walk.endsWith("left0") ? "left" : "right", s) : image(SPRITE(n.walk));
        return glide
          .child(walker.id(`o-walk-${m?.seq}`).absolute().size_full()
            .opacity(0).transition("opacity", { duration: 80, delay: WALK_MS, from: 1 }))
          .child(pose.id(`o-arrive-${m?.seq}`).opacity(1).transition("opacity", { duration: 80, delay: WALK_MS, from: 0 }));
      }
      return glide.child(pose);
    }
    if (n.kind === "sign") {
      const el = box(div().id(`o-${n.id}`)).child(image(SPRITE(n.sprite)).size_full());
      if (!live) return el;
      // Once, as it appears: it drops in and fades in, then stays still (no
      // loop: a waiting agent may wait for hours). It follows a walk.
      return el.transition("left", { duration: WALK_MS, easing: "linear" })
        .transition("top", { duration: WALK_MS, easing: "ease-out", from: (n.y - 8) * s })
        .opacity(1).transition("opacity", { duration: 400, from: 0 });
    }
    if (n.kind === "zone") {
      return box(div().id(`o-${n.id}`)).rounded(s).bg("#6e5d4e").text_color("#f3ead8").text_size(Math.max(8, Math.round(3 * s))).line_height(`${n.h * s}px`)
        .flex().justify_center().font_semibold().tooltip(`The ${n.zone} zone: "[${n.zone}] …" names sit here`).child(n.zone);
    }
    if (n.kind === "kid") {
      const k = n.kid;
      return box(div().id(`o-${n.id}`)).cursor_pointer()
        .on_click((_e, cx) => this.openPerson({ pane: k.pane, address: k.address }, cx)).tooltip(`${k.name}: ${k.status ?? "running"} (a trainee)`)
        .child(image(SPRITE(n.sprite)).size_full());
    }
    if (n.id === "boss-desk") {
      return box(div().id(`o-${n.id}`)).cursor_pointer().tooltip("Your desk: what waits for you is in Items")
        .on_click(() => run("mod.open", { name: "items" })).child(image(SPRITE(n.sprite)).size_full());
    }
    return box(image(SPRITE(n.sprite)));
  }

  /** Someone's picture in their box. Typing: the picture without hands, and
   *  each hand drawn twice, in turn, with `.frames` (a block glyph shown on
   *  one step and nothing on the other): a redraw every TYPE_MS, not 30 a second. */
  pose(n, p, s) {
    const box = div().absolute().size_full();
    if (p?.lookChoice) {
      // A chosen look typing: the art's picture without what moves, and the
      // hands (each part in its colour) taking turns with `.frames`, as below.
      const hands = n.anim === "type" ? typeHands(p.lookChoice, "down") : null;
      if (!hands) return box.child(figureEl(p.lookChoice, ...posed(n.sprite), s));
      const parts = hands.parts.flatMap((part, k) => part.steps.flatMap((step, i) => step.map(([x, y, w, h]) =>
        div().id(`o-hand-${n.key}-${k}-${i}-${x}-${y}`).absolute().left(x * s).top(y * s).w(w * s).h(h * s).overflow_hidden()
          .font_family("JetBrains Mono").text_size((h + 3) * s).line_height(`${h * s}px`).text_color(part.color)
          .frames(part.steps.map((_st, j) => (j === i ? BLOCK.repeat(Math.max(1, w)) : "")), TYPE_MS))));
      return box.child(layersEl(hands.base, s)).children(parts);
    }
    if (n.anim !== "type") return box.child(image(SPRITE(n.sprite)).size_full());
    const color = HANDS[p.look] ?? "#f2c196";
    const hands = HAND_STEPS.flatMap((step, i) => step.map(([x, y]) =>
      div().id(`o-hand-${n.key}-${x}-${y}`).absolute().left(x * s).top(y * s).w(2 * s).h(s).overflow_hidden()
        .font_family("JetBrains Mono").text_size(4 * s).line_height(`${s}px`).text_color(color)
        .frames(i === 0 ? [BLOCK, ""] : ["", BLOCK], TYPE_MS)));
    return box.child(image(SPRITE(n.sprite.replace(/type0$/, "typebase"))).absolute().size_full()).children(hands);
  }

  /** A letter on its way: it glides from the sender to the reader, then is gone. */
  envelope(f, s) {
    return div().id(`o-mail-${f.id}`).absolute().w(11 * s).h(8 * s)
      .left(f.b.x * s).top(f.b.y * s)
      .transition("left", { duration: FLIGHT_MS, from: f.a.x * s, easing: "ease-in-out" })
      .transition("top", { duration: FLIGHT_MS, from: f.a.y * s, easing: "ease-in-out" })
      .opacity(0).transition("opacity", { duration: 250, delay: FLIGHT_MS, from: 1 })
      .child(image(SPRITE("envelope")).size_full());
  }

  /** Workers that finished, on their way out: once, to the door, then gone. */
  leavers(scene, s) {
    const out = [];
    for (const [key, l] of this.leaving) {
      const left = Math.max(0, l.until - Date.now());
      const d = WALK_MS * 2;
      out.push(div().id(`o-leave-${key}-${l.seq}`).absolute().w(16 * s).h(26 * s)
        .left(scene.door.x * s).top((scene.door.y - 4) * s)
        .transition("left", { duration: d, from: l.from.x * s, easing: "linear" })
        .transition("top", { duration: d, from: l.from.y * s, easing: "linear" })
        .opacity(0).transition("opacity", { duration: 200, delay: Math.max(0, Math.min(d, left) - 200), from: 1 })
        .child(image(SPRITE(`p${l.p.look}-walk-${scene.door.x < l.from.x ? "left" : "right"}0`)).size_full()));
    }
    return out;
  }

  // ---- the card over someone

  /** The pointer rests on someone: their card opens; it leaves: the card closes,
   *  unless the pointer went into the card. */
  hover(p, on, cx) {
    if (on) {
      this.hovering = p.key;
      cx?.spawn?.(async (next) => {
        await next.sleep(CARD_OPEN_MS);
        if (this.hovering === p.key) await this.showCard(p.key, next);
      });
      return;
    }
    if (this.hovering === p.key) this.hovering = null;
    cx?.spawn?.(async (next) => {
      await next.sleep(CARD_CLOSE_MS);
      if (!hoverCard.inside && this.hovering !== hoverCard.key) hideCard();
    });
  }

  async showCard(key, cx) {
    if (hoverCard.id && hoverCard.key === key) return;
    if (hoverCard.id) {
      hideCard();
      await cx.sleep(150);
    }
    const at = this.hoverAt ? { x: this.hoverAt.x + 14, y: this.hoverAt.y + 14 } : undefined;
    hoverCard.key = key;
    hoverCard.inside = false;
    hoverCard.id = openOverlay({ mod: "office", kind: "popup", width: 330, at, props: { card: key } });
  }

  // ---- the office's small windows: someone's card, the look picker, the log, the legend

  initPopup(cx) {
    const f = feed.current();
    Object.assign(this, { bots: f.bots, items: f.items, avatars: f.avatars });
    // What the core knows of a bot (its conversation and last answer): asked
    // while the card is open, never kept.
    const bot = /^bot:(.+)$/.exec(this.cardKey ?? "")?.[1];
    if (bot) cx.spawn(async (next) => { this.extra = await loadBot(bot, qc); next.notify(); });
    // The card and the log follow what happens while they are open.
    if (this.cardKey || this.panel === "log") {
      cx.timer.every(2000, (next) => {
        const g = feed.current();
        Object.assign(this, { bots: g.bots, items: g.items, avatars: g.avatars });
        next.notify();
      });
    }
    this.lookDraft = null;
  }

  close() {
    if (this.overlay) closeOverlay(this.overlay);
    if (hoverCard.id === this.overlay) Object.assign(hoverCard, { id: null, key: null, inside: false });
  }

  popup(t, p, cx) {
    const space = spaces().find((x) => x.active)?.id ?? null;
    const everyone = this.everyone(space, { ...p, spaces: "all", who: "all" });
    if (this.cardKey) return this.cardView(t, everyone);
    if (this.lookKey) return this.lookView(t, everyone);
    return this.panelView(t, everyone);
  }

  frame(t, id, title, body) {
    return div().id(id).size_full().flex().flex_col().bg(t.surface ?? t.background).text_color(t.foreground).text_size(12)
      .child(h_flex().id(`${id}-head`).flex_none().px(12).py(8).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().font_semibold().text_size(13).child(title))
        .child(div().id(`${id}-close`).px(6).rounded(4).cursor_pointer().text_color(t.muted).hover((st) => st.bg(t.hover))
          .on_mouse_down("left", (_e, c) => c.stop_propagation()).on_click(() => this.close()).child("×")))
      .child(div().id(`${id}-body`).flex_1().min_h(0).overflow_y_scroll().px(12).py(8).child(body));
  }

  panelView(t, everyone) {
    if (this.panel === "legend") {
      const rows = LEGEND.map((l, i) => h_flex().id(`office-legend-${i}`).gap(10).py(4).items_center()
        .child(div().flex_none().w(34).h(34).flex().items_center().justify_center()
          .child(l.sprite ? image(SPRITE(l.sprite)).w(l.sprite.startsWith("p") ? 21 : 30).h(l.sprite.startsWith("p") ? 34 : 24) : div().px(4).rounded(3).bg("#6e5d4e").text_color("#f3ead8").text_size(10).child(l.badge)))
        .child(div().flex_1().min_w(0).text_color(t.foreground).child(l.text)));
      return this.frame(t, "office-legend-window", "What the office shows", div().flex().flex_col().children(rows));
    }
    const rows = logRows(shared(MAIL_LETTERS)?.letters, everyone, Date.now());
    const list = rows.length
      ? rows.map((r) => h_flex().id(`office-log-${r.id}`).gap(8).py(3).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().min_w(0).truncate().child(`${r.from} → ${r.to}`))
        .child(div().flex_none().text_color(t.muted).text_size(11).child(r.when)))
      : [div().id("office-log-empty").text_color(t.muted).child("No letters yet. Letters between bots, agents and you show here as they fly: who to whom and when, never what they say.")];
    return this.frame(t, "office-log-window", "Letters", div().flex().flex_col().children(list));
  }

  cardView(t, everyone) {
    const p = everyone.find((x) => x.key === this.cardKey);
    const root = div().id("office-card").size_full().bg(t.surface ?? t.background).text_color(t.foreground).text_size(12).p(12).flex().flex_col().gap(6)
      .on_hover((on, cx) => {
        hoverCard.inside = on;
        if (!on) cx.spawn(async (next) => { await next.sleep(CARD_CLOSE_MS); if (!hoverCard.inside && hoverCard.id === this.overlay) this.close(); });
      });
    if (!p) return root.child(div().text_color(t.muted).child("Gone: nothing of it runs now."));
    const names = new Map(spaces().map((x) => [x.id, x.name]));
    const c = cardOf(p, { everyone, items: this.items, spaceName: names.get(p.space) ?? null, now: Date.now(), extra: this.extra });
    const line = (label, text, id) => (text ? h_flex().id(id).gap(6).items_start().child(div().flex_none().w(74).text_color(t.muted).child(label)).child(div().flex_1().min_w(0).child(text)) : null);
    const btn = (id, label, onClick, primary = false) => div().id(id).px(8).py(3).rounded(5).cursor_pointer().text_size(11.5)
      .bg(primary ? t.solid : t.chrome).text_color(primary ? t.solid_foreground : t.foreground).hover((st) => st.opacity(0.85))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => onClick(cx)).child(label);
    const pins = cleanPins(shared(PINS));
    const others = everyone.filter((x) => x.key !== p.key && x.zone !== "away");
    return root
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().font_semibold().text_size(14).child(c.name))
        .child(div().flex_none().text_color(t.muted).text_size(11).child(c.kind === "worker" ? "worker" : c.kind)))
      .children([
        line("Status", c.since ? `${c.status} for ${c.since}` : c.status, "office-card-status"),
        line("Works at", c.label, "office-card-label"),
        line("Space", c.space, "office-card-space"),
        line("Chat", p.bot ? c.chat ?? (this.extra ? "none yet" : "…") : null, "office-card-chat"),
        line("Last answer", p.bot ? c.last ?? (this.extra ? "none yet" : "…") : null, "office-card-last"),
        line("Workers", c.workers.length ? c.workers.map((w) => `${w.label ?? w.name} (${w.status})`).join(", ") : null, "office-card-workers"),
        line("Trainees", c.trainees ? String(c.trainees) : null, "office-card-trainees"),
        line("Needs you", c.items.length ? c.items.map((i) => i.title).join("; ") : null, "office-card-items"),
      ].filter(Boolean))
      .child(h_flex().gap(6).pt(4).flex_wrap()
        .child(btn("office-card-open", "Open", (cx) => { this.openPerson(p, cx); this.close(); }, true))
        .when(Boolean(p.bot), (el) => el.child(btn("office-card-card", "Card", (cx) => { run(`office.card-${p.bot}`); this.close(); })))
        .child(btn("office-card-look", "Look", () => { this.openLook(p.key); this.close(); }))
        .child(btn("office-card-pin", pins[p.key] ? "Unpin" : "Pin desk", () => run(`office.${pins[p.key] ? "unpin" : "pin"}-${p.key}`)))
        .when(others.length > 0, (el) => el.child(btn("office-card-swap", this.swapping ? "Swap with…" : "Swap", (cx) => { this.swapping = !this.swapping; cx.notify(); }))))
      .when(this.swapping, (el) => el.child(h_flex().gap(4).flex_wrap().children(others.map((o) =>
        btn(`office-card-swap-${o.key}`, o.name, () => { run(`office.swap-${p.key},${o.key}`); this.swapping = false; this.close(); })))));
  }

  lookView(t, everyone) {
    const p = everyone.find((x) => x.key === this.lookKey);
    const saved = shared(LOOKS_KEY)?.[this.lookKey] ?? null;
    const now = cleanLook(this.lookDraft ?? saved ?? lookOf(this.lookKey), lookOf(this.lookKey));
    const o = LOOK_OPTIONS;
    const set = (patch) => {
      const next = cleanLook({ ...now, ...patch }, lookOf(this.lookKey));
      this.lookDraft = next;
      setShared(LOOKS_KEY, { ...(shared(LOOKS_KEY) ?? {}), [this.lookKey]: next });
    };
    const stop = (_e, cx) => cx.stop_propagation();
    const chip = (id, label, on, onClick) => div().id(id).px(8).py(3).rounded(5).cursor_pointer().text_size(11.5)
      .bg(on ? t.solid : t.chrome).text_color(on ? t.solid_foreground : t.foreground).hover((st) => st.opacity(0.85))
      .on_mouse_down("left", stop).on_click(onClick).child(label);
    const swatch = (id, color, on, onClick) => div().id(id).size(20).rounded(4).cursor_pointer().bg(color).border(2).border_color(on ? t.foreground : t.border)
      .on_mouse_down("left", stop).on_click(onClick);
    const row = (title, items) => [div().font_semibold().pt(4).child(title), h_flex().gap(4).flex_wrap().children(items)];
    const groups = [...new Set(o.characters.map((c) => c.group))];
    const character = o.characters.find((c) => c.id === now.character) ?? null;
    const body = div().flex().flex_col().gap(6)
      .child(h_flex().gap(16).items_end()
        .child(figureEl(now, "stand", "down", 4))
        .child(figureEl(now, "type", "down", 4))
        .child(figureEl(now, "walk", "right", 4))
        .child(div().flex_1().text_color(t.muted).child(saved ? "Chosen by you. A bot's avatar stays on its plate." : "Picked by its name until you choose.")))
      .children(row("Character", [chip("office-look-char-person", "Person", !now.character, () => set({ character: "", coat: "" }))]))
      .children(groups.flatMap((g) => [div().text_color(t.muted).text_size(11).child(g),
        h_flex().gap(4).flex_wrap().children(o.characters.filter((c) => c.group === g).map((c) => chip(`office-look-char-${c.id}`, c.name, c.id === now.character, () => set({ character: c.id, coat: c.coats[0].id }))))]))
      .when(Boolean(character), (el) => el.children(row("Coat", character.coats.map((k) => chip(`office-look-coat-${k.id}`, k.name, k.id === now.coat, () => set({ coat: k.id }))))))
      .when(!character, (el) => el
        .children(row("Skin", o.skins.map((c, i) => swatch(`office-look-skin-${i}`, c, i === now.skin, () => set({ skin: i })))))
        .children(row("Hair", o.hairs.map((c, i) => swatch(`office-look-hair-${i}`, c, i === now.hair, () => set({ hair: i })))))
        .children(row("Hair style", o.hairStyles.map((h) => chip(`office-look-style-${h.id}`, h.name, h.id === now.hairStyle, () => set({ hairStyle: h.id })))))
        .children(row("Shirt", o.outfits.map((c, i) => swatch(`office-look-shirt-${i}`, c[0], i === now.outfit, () => set({ outfit: i }))))))
      .children(row("Accessory", o.accessories.map((a) => chip(`office-look-acc-${a.id}`, a.name, a.id === now.accessory, () => set({ accessory: a.id })))))
      .when(Boolean(saved), (el) => el.child(div().pt(6).child(chip("office-look-reset", "Back to the one by name", false, () => {
        const all = { ...(shared(LOOKS_KEY) ?? {}) };
        delete all[this.lookKey];
        this.lookDraft = null;
        setShared(LOOKS_KEY, all);
      }))));
    return this.frame(t, "office-look-window", `How ${p?.name ?? this.lookKey} looks in the office`, body);
  }

  /** The folded strip: a bar with how many work, wait for the person and rest. */
  bar(t, p) {
    const space = spaces().find((x) => x.active)?.id ?? null;
    const everyone = this.everyone(space, p);
    const c = counts(everyone);
    const part = (n, word, color) => (n ? div().text_color(color).child(`${n} ${word}`) : null);
    return h_flex().id("office-bar").size_full().px(10).gap(10).items_center().bg(t.chrome).text_size(12).text_color(t.muted)
      .cursor_pointer().on_click(() => this.fold(true)).tooltip("Open the office")
      .child(div().font_semibold().text_color(t.foreground).child("Office"))
      .children([part(c.waiting, "need you", t.blocked), part(c.working, "working", t.working), part(c.resting, "resting", t.muted)].filter(Boolean))
      .child(div().flex_1())
      .child(div().id("office-unfold").text_color(t.muted).child("▴"));
  }
}

const LOUNGE_HINT = 120;
/** The empty office's words: dark ink on the light paper of the art, readable over the floor. */
export const EMPTY_CARD = "#f3ead8ee";
export const EMPTY_INK = "#3b3226";

/** The pose and facing an old picture's name says: "p3-type0" → ["type", "down"]. */
function posed(sprite) {
  const m = /-(walk-(left|right)0|type0|typebase|sofa|stand|wait|read|mini)$/.exec(String(sprite));
  if (!m) return ["stand", "down"];
  if (m[2]) return ["walk", m[2]];
  return [m[1].startsWith("type") ? "type" : m[1], "down"];
}

/** A look drawn by the art's masks (art/looks.js `figure`), `s` px per art px. */
function figureEl(look, pose, facing, s) {
  return layersEl(drawLook(look, pose, facing, pose === "walk" ? 1 : 0), s);
}

/** Masks stacked in a figure's box: each a piece of an atlas, painted its colour. */
function layersEl(layers, s) {
  return div().relative().w(16 * s).h(26 * s).flex_none().children(layers.map((l) => {
    const [W, H] = ATLAS?.[l.a] ?? [l.w + l.sx, l.h + l.sy];
    return div().absolute().left(l.x * s).top(l.y * s).w(l.w * s).h(l.h * s).overflow_hidden()
      .child(svg(`mods/office/sprites/${l.a}`).absolute().left(-l.sx * s).top(-l.sy * s).w(W * s).h(H * s).text_color(l.c));
  }));
}

function hideCard() {
  if (hoverCard.id) closeOverlay(hoverCard.id);
  Object.assign(hoverCard, { id: null, key: null, inside: false });
}
