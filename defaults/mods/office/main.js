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
import { View, div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, checking, closeOverlay, home, layout, nextCommand, openOverlay, props, run, settings, shared, spaces, terminals, theme, window as appWindow } from "herdr";
import * as core from "./lib/core.js";
import { BOTTOM, FOLDED, PREF, folded, onScreen, openHeight, placeCommands, pref } from "./lib/place.js";
import { MAIL_LETTERS, counts, describe, flights, people, seat } from "./lib/model.js";
import { anchor, figures, layout as lay } from "./lib/scene.js";

/** How often the office asks the core for bots and items: the mail bar's pace, a bit slower. */
export const POLL_MS = 5000;
/** Pictures are looked at again every this many polls. */
const AVATAR_EVERY = 12;
/** An envelope's flight, the reading after it, a walk from one place to another. */
export const FLIGHT_MS = 1600;
const READ_MS = 2600;
const WALK_MS = 900;

const SPRITE = (name) => `mods/office/sprites/${name}.svg`;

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
    Object.assign(this, {
      bots: null, items: [], avatars: {}, root: null, polls: 0, polling: false,
      seats: new Map(), seen: null, letters: null, flying: [], spots: new Map(), moves: new Map(), moveSeq: 0,
      width: 0, visible: appWindow()?.visible !== false, applied: null, card: null,
    });
    try { this.seats = new Map(JSON.parse(localStorage.getItem("seats") ?? "[]")); } catch { this.seats = new Map(); }
    if (checking()) return;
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
    if (c.startsWith("card-")) return this.openCard(c.slice("card-".length), cx);
    if (c.startsWith("open-")) {
      const key = c.slice("open-".length);
      const p = pref(shared(PREF));
      const space = spaces().find((x) => x.active)?.id ?? null;
      const everyone = people({ terminals: terminals(), agents: agents(), activeSpace: space, bots: this.bots, items: this.items, prefs: { ...p, spaces: "all" } });
      const who = everyone.find((x) => x.key === key || x.address === key);
      if (who) this.openPerson(who, cx);
    }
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
        const [bots, items] = await Promise.all([core.bots(), core.items()]);
        this.bots = bots;
        this.items = items;
        if (this.polls % AVATAR_EVERY === 0) await this.readAvatars();
        this.polls += 1;
      } finally {
        this.polling = false;
      }
      next.notify();
    });
  }

  async readAvatars() {
    let list = [];
    if (Array.isArray(this.bots)) list = this.bots.map((b) => ({ id: b.id, avatar: b.avatar ?? (b.dir ? `${b.dir}/avatar.png` : null) }));
    else {
      this.root ??= await core.botsRoot(undefined, home());
      const ids = new Set(terminals().map((t) => t.labels?.bot || t.name).filter(Boolean));
      list = [...ids].map((id) => ({ id, avatar: `${this.root}/${id}/avatar.png` }));
    }
    this.avatars = await core.avatars(list);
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
    const seats = seat(this.seats, everyone);
    const text = JSON.stringify([...seats]);
    if (text !== this.seatsText) {
      this.seatsText = text;
      this.seats = seats;
      try { localStorage.setItem("seats", text); } catch { /* a check has no storage */ }
    }
    const s = lay(everyone, seats, { width, wrap });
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

  render() {
    const t = theme();
    const p = pref(shared(PREF));
    if (!checking()) this.follow(p);
    const root = layout();
    if (this.place === "bottom" && folded(root)) return this.bar(t, p);
    const live = this.live();
    const zoom = settings()?.zoom ?? 1;
    const s = p.scale;
    const wrap = this.place !== "bottom";
    const widthArt = Math.max(160, Math.floor((this.width || 900) / zoom / s));
    const now = Date.now();
    const space = spaces().find((x) => x.active)?.id ?? null;
    const everyone = people({ terminals: terminals(), agents: agents(), activeSpace: space, bots: this.bots, items: this.items, prefs: p, avatars: this.avatars });
    const scene = this.scene(everyone, widthArt, wrap, now);
    const walking = new Map([...this.moves].map(([k, m]) => [k, m.dir]));
    const reading = new Set(this.flying.filter((f) => f.to.kind === "person" && now - f.at >= 0).map((f) => f.to.key));
    const byKey = new Map(everyone.map((x) => [x.key, x]));
    const spaceNames = new Map(spaces().map((x) => [x.id, x.name]));

    const nodes = [...scene.nodes, ...figures(scene, everyone, { walking: live ? walking : new Map(), reading: live ? reading : new Set() })].sort((a, b) => a.z - b.z);
    const els = nodes.map((n) => this.node(n, s, t, live, byKey, spaceNames, now));
    if (live) for (const f of this.flying) els.push(this.envelope(f, s));

    const picture = div().id("office-scene").relative().w(scene.w * s).h(scene.h * s).flex_none().children(els);
    const body = div().id("office-root").size_full().relative().bg(t.background)
      .on_size_change((size, cx) => { if (Math.abs(size.width - this.width) > 1) { this.width = size.width; cx.notify(); } });
    const scroller = wrap
      ? div().id("office-scroll").size_full().overflow_y_scroll().child(picture)
      : div().id("office-scroll").size_full().overflow_x_scroll().child(picture);
    return body.child(scroller)
      .when(this.place === "bottom", (el) => el.child(
        div().id("office-fold").absolute().top(4).right(6).size(18).rounded(4).flex().items_center().justify_center()
          .text_size(11).text_color(t.muted).bg(t.chrome).opacity(0.85).cursor_pointer().hover((st) => st.bg(t.hover).text_color(t.foreground))
          .tooltip("Fold the office").on_click(() => this.fold(false)).child("▾")))
      .when(everyone.length === 0, (el) => el.child(
        div().id("office-empty").absolute().left(LOUNGE_HINT * s).top(20 * s).text_size(12).text_color(t.dim)
          .child("Nobody is in yet: agents you start and your bots come to work here.")));
  }

  /** One thing, person, sign or plate, placed in px. */
  node(n, s, t, live, byKey, spaceNames, now) {
    const box = (el) => el.absolute().left(n.x * s).top(n.y * s).w(n.w * s).h(n.h * s);
    if (n.kind === "label") {
      const p = byKey.get(n.key);
      const el = box(div().id(`o-${n.id}`)).text_size(Math.max(9, Math.round(3.6 * s))).line_height(`${n.h * s}px`).truncate()
        .text_color(n.dim ? "#8a7f70" : "#3b3226").font_semibold().child(String(n.text));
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
        .on_click((_e, cx) => this.openPerson(p, cx)).tooltip(describe(p, spaceNames.get(p.space) ?? null, now));
      if (!live) return el.child(image(SPRITE(n.sprite)).size_full());
      const glide = el.transition("left", { duration: WALK_MS, easing: "linear" }).transition("top", { duration: WALK_MS, easing: "linear" });
      if (n.anim === "walk") {
        // Walking until it gets there: the two steps in turn, then nothing more to draw.
        const m = this.moves.get(n.key);
        return glide.child(image(SPRITE(n.sprite)).id(`o-walk0-${m?.seq}`).absolute().size_full())
          .child(image(SPRITE(n.sprite.replace(/0$/, "1"))).id(`o-walk1-${m?.seq}`).absolute().size_full()
            .loop("opacity", { from: 0, to: 1, period: 360, easing: "linear" }));
      }
      if (n.anim === "type") {
        // Typing: the other hands' picture fades in and out over the first.
        return glide.child(image(SPRITE(n.sprite)).absolute().size_full())
          .child(image(SPRITE(n.sprite.replace(/0$/, "1"))).id(`o-type-${n.key}`).absolute().size_full()
            .loop("opacity", { from: 0, to: 1, period: 520, easing: "linear" }));
      }
      return glide.child(image(SPRITE(n.sprite)).size_full());
    }
    if (n.kind === "sign") {
      const el = box(div().id(`o-${n.id}`)).child(image(SPRITE(n.sprite)).size_full());
      return live && n.anim === "sign" ? el.loop("top", { from: n.y * s, to: (n.y - 2) * s, period: 900 }) : el;
    }
    if (n.kind === "kid") {
      const k = n.kid;
      return box(div().id(`o-${n.id}`)).cursor_pointer()
        .on_click((_e, cx) => this.openPerson({ pane: k.pane, address: k.address }, cx)).tooltip(`${k.name}: ${k.status ?? "running"} (a helper)`)
        .child(image(SPRITE(n.sprite)).size_full());
    }
    if (n.id === "boss-desk") {
      return box(div().id(`o-${n.id}`)).cursor_pointer().tooltip("Your desk: what waits for you is in Items")
        .on_click(() => run("mod.open", { name: "items" })).child(image(SPRITE(n.sprite)).size_full());
    }
    return box(image(SPRITE(n.sprite)));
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

  /** The folded strip: a bar with how many work, wait for the person and rest. */
  bar(t, p) {
    const space = spaces().find((x) => x.active)?.id ?? null;
    const everyone = people({ terminals: terminals(), agents: agents(), activeSpace: space, bots: this.bots, items: this.items, prefs: p, avatars: this.avatars });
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
