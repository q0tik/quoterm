// The building view of the office: one scene, three cameras. The tab and
// the window show the whole building, panned and zoomed by the person (the
// wheel, a pinch, a drag, F); the strip shows its rooms side by side.
//
// main.js keeps one Scene per copy and calls `render` from its own render.
// Nothing runs on its own: the scene asks for one redraw at the next step
// anyone needs (a pose's frame, an extension's step), and only while the
// copy is on screen; hidden, it draws still and asks for nothing.
//
// A render has 50 ms in the app's interpreter, so it only draws. The frame is
// worked out in a task (`prepare`: where everyone is, the extensions' steps
// and nodes, the art), which has ten times that; the building's still part is
// drawn by retained views of its own (still.js) that rebuild only when it
// changes. A render that finds its frame out of date asks for a `prepare`
// and draws the last one meanwhile.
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
import { HIGH, MOVING_PARTS, MOVING_VIEWS, PartView, QUICK, STILL_PARTS, isStill, partition, scenes, split, stillSig, withCovers } from "./still.js";
import { Z } from "./layers.js";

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

let sceneIds = 0;

/** What a frame is worked out from, in a word: a render that sees another asks for a new one. */
function inputSig(a, view) {
  const people = (a.people ?? []).map((p) => [p.key, p.zone, p.status, p.needs, p.look, p.lookChoice ?? null, p.name, p.label ?? null, p.avatar ?? null, p.kind, p.boss ?? null, (p.kids ?? []).map((k) => k.address)]);
  return JSON.stringify([people, a.office ?? {}, a.pins ?? {}, [...(a.reading ?? [])], Boolean(a.live), a.theme?.background ?? null, a.scale ?? 2, view.width, view.height]);
}

export class Scene {
  /** `place`: "bottom" | "right" | "window"; `exts`: the extensions (tests pass their own). */
  constructor(place, { exts = EXTENSIONS } = {}) {
    this.id = `scene-${(sceneIds += 1)}`;
    scenes.set(this.id, this);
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
    return compose(frame, buildingNodes({ leaving: frame.live ? [...(this.leaving?.values() ?? [])] : [], people: frame.people, spots: this.spots, desks: this.desks, walking: frame.live ? walking : new Map(), walkingUntil: new Map([...this.moves].map(([k, m]) => [k, m.until])), reading, theme }), this.exts);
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
    this.args = { people, office, theme, live, now, scale, reading: reading ?? new Set(), zoom, pins };
    // Worked out in a task (prepare): a render only asks for it, and only on
    // screen (hidden, the copy keeps its last picture and asks for nothing).
    // A redraw someone else asked for (an extension's picture ready, a decor
    // pick) may change the frame too: it gets a new one as well.
    const ours = this.ours;
    this.ours = false;
    if (live && (!ours || this.prepared?.sig !== inputSig(this.args, this.view))) this.want(cx);
    const p = this.prepared;
    const body = div().id("office-building").size_full().relative().overflow_hidden().bg(theme?.background ?? "#16131f")
      .on_size_change((size, c) => {
        const v = { width: size.width / zoom, height: size.height / zoom };
        if (Math.abs(v.width - this.view.width) > 1 || Math.abs(v.height - this.view.height) > 1) {
          this.view = v;
          this.ours = true;
          c.notify();
          for (const sv of [...(this.stillViews ?? []), ...(this.movingViews ?? [])]) c.notify(sv);
        }
      });
    if (!this.view.width || !p) return body;
    const frame = p.frame;
    // Extensions answer clicks, hovers and what can be clicked first; main.js after.
    const mine = on;
    this.on = {
      ...mine,
      clickable: (n) => ask(frame, this.exts, "clickable", n, frame) ?? mine.clickable?.(n) ?? false,
      click: (n, c) => (ask(frame, this.exts, "click", n, frame, c) === true ? undefined : mine.click?.(n, c)),
      tooltip: (n) => ask(frame, this.exts, "tooltip", n, frame) ?? mine.tooltip?.(n) ?? null,
    };
    extra = [...extra, ...uiAll(frame, this.exts, { view: this.view, theme, cx, place: this.place, zoom })];
    // The picture is the part views' (still.js); without them yet (a check), drawn here.
    const views = this.stillViews ? [...this.stillViews, ...this.movingViews] : null;
    if (this.place === "bottom") {
      const layout = p.layout;
      this.layout = layout;
      const row = div().id("office-row").relative().w(layout.width).h(layout.height).flex_none()
        .children(views ?? drawFrame(p.nodes, { kind: "strip", layout }, { now, live, on: this.on }));
      return body.child(div().id("office-strip-scroll").size_full().overflow_x_scrollbar().child(row)).children(extra);
    }
    this.camera = this.camera ? clampCamera(this.camera, this.view, SIZE) : fitCamera(this.view, SIZE);
    const els = views ?? drawFrame(p.nodes, { kind: "camera", camera: this.camera, view: this.view }, { now, live, on: this.on });
    return body
      .on_scroll_wheel((e, c) => this.move(this.input.wheel(this.camera, e, this.view, SIZE, zoom), c))
      .on_pinch((e, c) => this.move(this.input.pinch(this.camera, e, this.view, SIZE, zoom), c))
      .on_mouse_down("left", (e) => this.input.down(e, zoom))
      .on_mouse_move((e, c) => this.move(this.input.move(this.camera, e, this.view, SIZE, zoom), c))
      .on_mouse_up("left", () => { this.dragged = this.input.up(); })
      .children(els).children(extra);
  }

  /** A `prepare` soon, once, from a task. */
  want(cx) {
    if (this.pending || !cx?.timer?.after) return;
    this.pending = true;
    cx.timer.after(0, (next) => {
      this.pending = false;
      this.prepare(next);
    });
  }

  /**
   * Works the frame out, in a task: the extensions' steps (`step`: the step
   * timer's turn, or the first frame on screen), where everyone is, every
   * node; the still part goes to its views (told to rebuild only when it
   * changed), what moves stays for the copy's render, which is told to draw.
   */
  prepare(cx, { step = false } = {}) {
    const a = this.args;
    if (!WORLD || !a) return;
    const now = step ? Date.now() : a.now;
    const frame = this.frame({ people: a.people, office: a.office, theme: a.theme, live: a.live, now });
    frame.pins = a.pins;
    if (a.live && (step || !this.stepped)) {
      this.stepped = true;
      stepAll(frame, this.exts.filter((e) => this.due(e, now)));
    }
    this.placeEveryone(frame);
    frame.desks = this.desks;
    const nodes = this.nodes(frame, { reading: a.reading });
    const still = nodes.filter(isStill);
    // Who walks now (legs taking turns: `frames.stride`) is the quick view's, with what stands
    // in front of them; the night and what is over it the top view's; the rest in parts.
    const walking = (n) => a.live && n.frames?.stride && n.z < Z.night;
    const quick = withCovers(nodes.filter((n) => !isStill(n) && walking(n)), still);
    const moving = withCovers(nodes.filter((n) => !isStill(n) && !walking(n) && n.z < Z.night), still);
    const high = nodes.filter((n) => !isStill(n) && n.z >= Z.night);
    let layout = null;
    if (this.place === "bottom" && this.view.height) {
      const busy = (r) => [...this.spots.values()].some((s) => s.x < r.x + r.w && s.x + s.w > r.x && s.y < r.y + r.h && s.y + s.h > r.y);
      layout = stripLayout({ height: this.view.height, zoom: (a.scale ?? 2) / 2, busy });
    }
    const sig = stillSig(still) + (layout ? JSON.stringify(layout.cells.map((c) => [c.id, c.x, c.w])) : "");
    const changed = sig !== this.prepared?.stillSig;
    this.prepared = {
      sig: inputSig(a, this.view), frame, nodes, layout, stillSig: sig,
      parts: changed ? partition(still) : this.prepared.parts,
      moving: [...split(moving, MOVING_PARTS), quick, high],
    };
    this.frameState = { frame, nodes };
    // The part views are made here (a task may make them; a render may not).
    if (!this.stillViews && cx?.new) {
      this.stillViews = Array.from({ length: STILL_PARTS }, (_, part) => cx.new(PartView, { scene: this.id, layer: "still", part }));
      this.movingViews = Array.from({ length: MOVING_VIEWS }, (_, part) => cx.new(PartView, { scene: this.id, layer: "moving", part }));
    } else {
      if (changed) for (const v of this.stillViews ?? []) cx?.notify?.(v);
      for (const v of this.movingViews ?? []) cx?.notify?.(v);
    }
    // The quickest pose that takes turns sets the pace (never under FRAME_MIN_MS).
    const paces = a.live ? nodes.filter((n) => n.frames && n.frames.list.length > 1 && !n.frames.stride).map((n) => n.frames.ms) : [];
    this.schedule(cx, nextStep(frame, this.exts, paces.length ? Math.min(...paces) : null), a.live);
    this.stride(cx, quick);
    this.ours = true;
    cx?.notify?.();
  }

  /**
   * The walkers' legs: while someone walks, their view alone is redrawn every
   * stride (the plugin's four frames a tile), until the last of them arrives.
   * One chain of timers at a time; nothing when nobody walks.
   */
  stride(cx, quick) {
    const walkers = quick.filter((n) => n.frames?.stride);
    this.strideUntil = walkers.length ? Math.max(...walkers.map((n) => n.frames.until ?? 0)) : 0;
    this.strideMs = walkers.length ? Math.min(...walkers.map((n) => n.frames.ms)) : 0;
    if (!walkers.length || this.striding || !cx?.timer?.after) return;
    this.striding = true;
    const tick = (next) => {
      const view = this.movingViews?.[QUICK];
      if (!view || !this.args?.live || Date.now() >= this.strideUntil) {
        this.striding = false;
        return;
      }
      next.notify(view);
      next.timer.after(this.strideMs, tick);
    };
    cx.timer.after(this.strideMs, tick);
  }

  /** One part view's picture: its share of the still or the moving part, through the same camera or strip. */
  drawPart(layer, part) {
    const p = this.prepared;
    const box = div().id(`office-${layer}-${part}`).absolute().left(0).top(0);
    if (!p || !this.view.width) return box.size_full();
    const nodes = (layer === "still" ? p.parts : p.moving)[part] ?? [];
    // The quick view shows each walker's legs as they are now (its own redraws), the rest as the frame was.
    const opts = { now: layer === "moving" && part === QUICK ? Date.now() : p.frame.now, live: p.frame.live, on: this.on ?? {} };
    if (this.place === "bottom" && p.layout) return box.w(p.layout.width).h(p.layout.height).children(drawFrame(nodes, { kind: "strip", layout: p.layout }, opts));
    const camera = this.camera ?? fitCamera(this.view, SIZE);
    return box.size_full().children(drawFrame(nodes, { kind: "camera", camera, view: this.view }, opts));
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
        // The part views draw the rooms' pictures too: a picture ready is theirs to draw.
        for (const v of [...(this.stillViews ?? []), ...(this.movingViews ?? [])]) next.notify(v);
        // A piece just made is drawn under the picture it replaces until the app has read it: again then.
        const left = rooms.warmLeft();
        if (left > 0 && next.sleep) {
          await next.sleep(left);
          for (const v of [...(this.stillViews ?? []), ...(this.movingViews ?? [])]) next.notify(v);
        }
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
    this.ours = true;
    cx?.notify?.();
    // The part views draw through the same camera.
    for (const v of [...(this.stillViews ?? []), ...(this.movingViews ?? [])]) cx?.notify?.(v);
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
      // The extensions step here, in a task, and the office draws what they moved.
      if (this.args?.live) this.prepare(next, { step: true });
      else next.notify();
    });
  }
}
