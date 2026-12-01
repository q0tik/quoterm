// The building view of the office: one scene, three cameras. The tab and
// the window show the whole building, panned and zoomed by the person (the
// wheel, a pinch, a drag, F); the strip shows its rooms side by side.
//
// main.js keeps one Scene per copy and calls `render` from its own render.
// Nothing runs on its own: the scene asks for one redraw at the next step
// anyone needs (a pose's frame, an extension's step), and only while the
// copy is on screen; hidden, it draws still and asks for nothing.
//
// Modules: world.js (the map), path.js (walks), camera.js, strip.js,
// people.js (who stands where), building.js (the building's nodes),
// layers.js (how extensions plug in), view.js (nodes to elements), art.js
// (pictures), ext/ (decor, themes, night, animals, life).
import { div } from "gpui-kit";
import { CameraInput, clampCamera, fitCamera } from "./camera.js";
import { ERRORS, SIZE, WORLD, load } from "./world.js";
import * as config from "./config.js";
import * as rooms from "./rooms.js";
import { loadPacks } from "./packs.js";
import { stripLayout } from "./strip.js";
import { assignDesks, placePeople } from "./people.js";
import { buildingNodes } from "./building.js";
import { ask, compose, nextStep, placeAll, stepAll, uiAll } from "./layers.js";
import { drawFrame } from "./view.js";
import { EXTENSIONS } from "./ext/index.js";
import * as art from "./art.js";

/** While the map is being read, the copy looks again this often. */
export const OPENING_MS = 500;
/** A walk from one spot to another, straight there. */
export const WALK_MS = 900;

// One reading of the map for every copy; again after a reload (config.js).
let loading = null;
const wakers = new Set();
// Counted, so a wake that comes before a copy waits (the map read at once) isn't lost.
let wakes = 0;
const wakeAll = () => { wakes += 1; for (const w of [...wakers]) w(); };
config.onReload(() => { loading = Promise.all([load(), loadPacks()]).then(wakeAll, wakeAll); });
rooms.onReady(wakeAll);
/** Reads the map once (the first copy to draw asks; the rest wait for the same). */
export function ensureWorld() {
  loading ??= Promise.all([load(), loadPacks()]).then(wakeAll, wakeAll);
  return loading;
}

const store = {
  get(key) { try { return JSON.parse(localStorage.getItem(key) ?? "null"); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* a check has no storage */ } },
};

export class Scene {
  /** `place`: "bottom" | "right" | "window"; `exts`: the extensions (tests pass their own). */
  constructor(place, { exts = EXTENSIONS } = {}) {
    this.place = place;
    this.exts = exts;
    this.input = new CameraInput();
    this.camera = store.get(`camera-${place}`);
    this.view = { width: 0, height: 0 };
    this.desks = new Map(Object.entries(store.get("desks") ?? {}));
    this.spots = new Map();
    this.moves = new Map();
    this.timer = null;
    this.frameState = null;
  }

  /** Everything the frame knows (layers.js `frame`). */
  frame({ people, office = {}, theme = null, live = true, now = Date.now() }) {
    const d = new Date(now);
    return { now, hour: d.getHours() + d.getMinutes() / 60, people, spots: this.spots, desks: this.desks, place: this.place, live, office: office ?? {}, theme, world: SIZE };
  }

  /** Where everyone is now; walks start where a spot changed. */
  placeEveryone(frame) {
    const desks = assignDesks(frame.people, this.desks, frame.pins ?? {});
    if (JSON.stringify([...desks]) !== JSON.stringify([...this.desks])) {
      this.desks = desks;
      store.set("desks", Object.fromEntries(desks));
    }
    const spots = placeAll(frame, placePeople(frame.people, desks), this.exts);
    for (const [key, s] of spots) {
      const was = this.spots.get(key);
      if (was && (was.x !== s.x || was.y !== s.y)) {
        this.moves.set(key, { dir: s.x < was.x ? "left" : "right", until: frame.now + (s.glide ?? WALK_MS) });
        spots.set(key, { ...s, glide: s.glide ?? WALK_MS });
      }
    }
    for (const [key, m] of this.moves) if (m.until <= frame.now) this.moves.delete(key);
    // A worker that is gone walks out from where it was.
    this.leaving ??= new Map();
    const here = new Set(frame.people.map((p) => p.key));
    for (const [key, was] of this.spots) {
      const p = this.present?.get(key);
      if (!here.has(key) && p?.kind === "worker") this.leaving.set(key, { key, look: p.lookChoice ?? art.defaultLook(key), from: was, ms: WALK_MS * 2, until: frame.now + WALK_MS * 2, seq: (this.leaveSeq = (this.leaveSeq ?? 0) + 1) });
    }
    for (const [key, l] of this.leaving) if (l.until <= frame.now || here.has(key)) this.leaving.delete(key);
    this.present = new Map(frame.people.map((p) => [p.key, p]));
    this.spots = spots;
    frame.spots = spots;
    return spots;
  }

  /** The frame's nodes, extensions included. */
  nodes(frame, { reading = new Set() } = {}) {
    const walking = new Map([...this.moves].map(([k, m]) => [k, m.dir]));
    const theme = frame.office?.theme === "loft" ? "loft" : "day";
    return compose(frame, buildingNodes({ leaving: frame.live ? [...(this.leaving?.values() ?? [])] : [], people: frame.people, spots: this.spots, desks: this.desks, walking: frame.live ? walking : new Map(), reading, theme }), this.exts);
  }

  /**
   * The copy's picture. `people`, `office` (shared "quoterm.office"),
   * `theme`, `live`, `now`, `scale` (Settings → Office: the strip's zoom is
   * scale / 2), `on` (view.js clicks), `cx` (to ask for the next step),
   * `reading` (keys reading a letter), `zoom` (the app's, for event px).
   */
  render({ people, office, theme, live, now = Date.now(), scale = 2, on = {}, cx = null, reading, zoom = 1, extra = [], pins = {} }) {
    // Files are read and watched only for a copy on screen: one that is off
    // (another tab, a folded strip, a check of the shipped mods) asks for nothing.
    if (live) this.hook(cx);
    if (!WORLD) {
      if (live) {
        ensureWorld();
        // Until the map is read, look again now and then (only while it is read).
        cx?.timer?.after?.(OPENING_MS, (next) => next.notify());
      }
      return div().id("office-building").size_full().p(12).bg(theme?.background ?? "#16131f").text_color(theme?.muted ?? "#999").text_size(12)
        .child(ERRORS.length ? `The office's map.json has mistakes: ${ERRORS.slice(0, 5).join("; ")}` : "Opening the office…");
    }
    const frame = this.frame({ people, office, theme, live, now });
    frame.pins = pins;
    // The first frame on screen steps once; later steps run in the timer below,
    // off the render (a wave's paths take longer than a render's budget).
    if (live && !this.stepped) {
      this.stepped = true;
      stepAll(frame, this.exts.filter((e) => this.due(e, now)));
    }
    this.placeEveryone(frame);
    frame.desks = this.desks;
    const nodes = this.nodes(frame, { reading });
    // The quickest pose that takes turns sets the pace (never under FRAME_MIN_MS).
    const paces = live ? nodes.filter((n) => n.frames && n.frames.list.length > 1).map((n) => n.frames.ms) : [];
    this.schedule(cx, nextStep(frame, this.exts, paces.length ? Math.min(...paces) : null), live);
    this.frameState = { frame, nodes };
    // Extensions answer clicks, hovers and what can be clicked first; main.js after.
    const mine = on;
    on = {
      ...mine,
      clickable: (n) => ask(frame, this.exts, "clickable", n, frame) ?? mine.clickable?.(n) ?? false,
      click: (n, c) => (ask(frame, this.exts, "click", n, frame, c) === true ? undefined : mine.click?.(n, c)),
      tooltip: (n) => ask(frame, this.exts, "tooltip", n, frame) ?? mine.tooltip?.(n) ?? null,
    };
    extra = [...extra, ...uiAll(frame, this.exts, { view: this.view, theme, cx, place: this.place, zoom })];
    const body = div().id("office-building").size_full().relative().overflow_hidden().bg(theme?.background ?? "#16131f")
      .on_size_change((size, c) => {
        const v = { width: size.width / zoom, height: size.height / zoom };
        if (Math.abs(v.width - this.view.width) > 1 || Math.abs(v.height - this.view.height) > 1) {
          this.view = v;
          c.notify();
        }
      });
    if (!this.view.width) return body;
    if (this.place === "bottom") {
      const busy = (r) => [...this.spots.values()].some((s) => s.x < r.x + r.w && s.x + s.w > r.x && s.y < r.y + r.h && s.y + s.h > r.y);
      const layout = stripLayout({ height: this.view.height, zoom: scale / 2, busy });
      this.layout = layout;
      const row = div().id("office-row").relative().w(layout.width).h(layout.height).flex_none().children(drawFrame(nodes, { kind: "strip", layout }, { now, live, on }));
      return body.child(div().id("office-strip-scroll").size_full().overflow_x_scrollbar().child(row)).children(extra);
    }
    this.camera = this.camera ? clampCamera(this.camera, this.view, SIZE) : fitCamera(this.view, SIZE);
    const els = drawFrame(nodes, { kind: "camera", camera: this.camera, view: this.view }, { now, live, on });
    return body
      .on_scroll_wheel((e, c) => this.move(this.input.wheel(this.camera, e, this.view, SIZE, zoom), c))
      .on_pinch((e, c) => this.move(this.input.pinch(this.camera, e, this.view, SIZE, zoom), c))
      .on_mouse_down("left", (e) => this.input.down(e, zoom))
      .on_mouse_move((e, c) => this.move(this.input.move(this.camera, e, this.view, SIZE, zoom), c))
      .on_mouse_up("left", () => { this.dragged = this.input.up(); })
      .children(els).children(extra);
  }

  /** This copy redraws when the map is read again or a picture of the building is ready. */
  hook(cx) {
    if (this.hooked || !cx?.spawn) return;
    this.hooked = true;
    config.watch(cx);
    let seen = wakes;
    cx.spawn(async (next) => {
      for (;;) {
        if (wakes === seen) await new Promise((resolve) => { const w = () => { wakers.delete(w); resolve(); }; wakers.add(w); });
        seen = wakes;
        next.notify();
      }
    });
  }

  /** `office.<name>` for the extensions: true when one took it. */
  command(name, cx) {
    // The office's files changed by hand: read them all again.
    if (name === "reload") {
      config.reload();
      return true;
    }
    const frame = this.frameState?.frame ?? this.frame({ people: [], live: false });
    return ask(frame, this.exts, "command", name, frame, cx) === true;
  }

  /** A key for the camera ("f", "+", "-", arrows): true when it moved. */
  key(key, cx) {
    if (this.place === "bottom" || !this.view.width) return false;
    const next = this.input.key(this.camera ?? fitCamera(this.view, SIZE), key, this.view, SIZE);
    if (!next) return false;
    this.move(next, cx);
    return true;
  }

  move(camera, cx) {
    if (!camera) return;
    this.camera = camera;
    store.set(`camera-${this.place}`, camera);
    cx?.notify?.();
  }

  /** Whether an extension's step is due now (each keeps its own pace on the one clock). */
  due(e, now) {
    if (!e.step) return false;
    this.lastStep ??= new Map();
    const want = e.stepMs?.(this.frameState?.frame ?? {}) ?? null;
    if (want == null) return false;
    const last = this.lastStep.get(e.id) ?? 0;
    if (now - last < want - 50) return false;
    this.lastStep.set(e.id, now);
    return true;
  }

  /** One redraw at the next step, if anything wants one; none while hidden. */
  schedule(cx, ms, live) {
    if (!cx?.timer || !live || ms == null) return;
    const at = Date.now() + ms;
    if (this.timer && this.timer <= at) return;
    this.timer = at;
    cx.timer.after(ms, (next) => {
      this.timer = null;
      // The extensions step here, then the office draws what they moved.
      const last = this.frameState?.frame;
      if (last?.live) {
        const now = Date.now();
        const d = new Date(now);
        stepAll({ ...last, now, hour: d.getHours() + d.getMinutes() / 60 }, this.exts.filter((e) => this.due(e, now)));
      }
      next.notify();
    });
  }
}
