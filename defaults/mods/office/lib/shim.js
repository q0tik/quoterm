// The browser Pixel Office's renderer expects, as little of it as it uses: its
// canvases (Quoterm's Canvas), input events, a size observer, the device pixel
// ratio, whether the tab is shown, timers and animation frames, fetch for its
// office files, and Orca's storage and plugin calls (given by the caller).
// One per copy of the office: its timers stop with it.
//
// Timers run on one loop per copy (`run(cx)`): it sleeps until the next one is
// due, and a new timer wakes it. While the canvas isn't on screen, animation
// frames wait and intervals fire at most once a second, as a browser does with
// a hidden tab; the plugin's scheduler then stops its own timer.
import { Canvas } from "gpui-kit";

/** How often a hidden copy looks whether it is shown again, and the slowest an interval runs then. */
export const HIDDEN_POLL_MS = 1000;
/** How long past its wake-up the loop may stay silent before it counts as stopped. */
export const STALL_MS = 3000;

/** A plain listener list: `on(type, fn)`, `emit(type, event)`. */
function listeners() {
  const all = new Map();
  return {
    on(type, fn) {
      if (!all.has(type)) all.set(type, []);
      all.get(type).push(fn);
    },
    emit(type, event) {
      for (const fn of all.get(type) ?? []) fn(event);
    },
  };
}

/**
 * The office's environment: `env` for `startOffice(env)`, and what the mod
 * drives it with.
 *
 * - `screen`: the `Canvas.screen()` the mod shows.
 * - `dpr()`: device pixels per CSS pixel: the display's scale times the app's zoom.
 * - `shown()`: whether the app's window is visible.
 * - `orca`: `{ storage, plugin: { request, on } }` (lib/adapter.js).
 * - `readFile(name)`: an office file's text (`map.json`, `skins/loft.json`…), or null.
 * - `changed()`, `clicked(key)`, `clickedPlate(key)`, `clickedThing(type)`: told to the mod.
 */
export function makeShim({ screen, dpr, shown, orca, readFile, changed, clicked, clickedPlate = () => {}, clickedThing = () => {}, now = () => Date.now() }) {
  const events = listeners();
  const docEvents = listeners();
  const winEvents = listeners();
  const observers = [];
  const previews = new Map();
  let visibility = "visible";

  const style = {};
  let cursor = "grab";
  const canvas = {
    get width() { return screen.width; },
    set width(_v) { /* the element sizes a shown canvas */ },
    get height() { return screen.height; },
    set height(_v) {},
    get clientWidth() { return screen.width / dpr(); },
    get clientHeight() { return screen.height / dpr(); },
    style: new Proxy(style, {
      set(target, key, value) {
        target[key] = value;
        if (key === "cursor" && value !== cursor) {
          cursor = value;
          changed();
        }
        return true;
      },
    }),
    get cursor() { return cursor; },
    getContext: (kind) => screen.getContext(kind),
    addEventListener: (type, fn) => events.on(type, fn),
    getBoundingClientRect: () => ({ left: 0, top: 0, x: 0, y: 0, width: screen.width / dpr(), height: screen.height / dpr() }),
    setPointerCapture() {},
    releasePointerCapture() {},
    get __canvas() { return screen.__canvas; },
  };

  // Timers: id → { at, every, fn }. Animation frames: callbacks waiting for the next turn.
  const timers = new Map();
  let frames = [];
  let nextId = 1;
  let wake = null;
  let stopped = false;
  // The loop's generation, and when it means to turn next (now while turning, Infinity while
  // waiting to be poked): a turn QuickJS cut for running past its time budget ends the loop's
  // task with an error no catch sees, and the mod starts the loop again (`stalled()`).
  let loop = 0;
  let nextTurn = 0;
  const poke = () => {
    const w = wake;
    wake = null;
    w?.();
  };
  const add = (fn, ms, every) => {
    const id = nextId++;
    const step = Math.max(0, Number(ms) || 0);
    timers.set(id, { at: now() + step, every: every ? Math.max(1, step) : 0, fn });
    poke();
    return id;
  };

  const visible = () => visibility !== "hidden";
  const document = {
    get visibilityState() { return visibility; },
    createElement(tag) {
      if (tag !== "canvas") throw new TypeError(`office: no <${tag}> here`);
      return new Canvas(300, 150);
    },
    addEventListener: (type, fn) => docEvents.on(type, fn),
    documentElement: { style: {} },
    body: { style: {}, append() {} },
  };
  const window = {
    get devicePixelRatio() { return dpr(); },
    get innerWidth() { return screen.width / dpr(); },
    get innerHeight() { return screen.height / dpr(); },
    addEventListener: (type, fn) => winEvents.on(type, fn),
  };

  const env = {
    document,
    window,
    canvas,
    orca,
    fetch: async (url) => {
      const name = /(?:^|\/)office\/(.+)$/.exec(String(url))?.[1] ?? null;
      const text = name ? await readFile(name) : null;
      if (text === null) return { ok: false, status: 404, json: async () => null, text: async () => "" };
      return { ok: true, status: 200, json: async () => JSON.parse(text), text: async () => text };
    },
    requestAnimationFrame: (fn) => {
      frames.push(fn);
      poke();
      return frames.length;
    },
    setInterval: (fn, ms) => add(fn, ms, true),
    clearInterval: (id) => timers.delete(id),
    setTimeout: (fn, ms) => add(fn, ms, false),
    clearTimeout: (id) => timers.delete(id),
    matchMedia: () => ({ matches: false }),
    ResizeObserver: class {
      constructor(fn) { this.fn = fn; }
      observe() { observers.push(this.fn); }
    },
    changed,
    clicked,
    clickedPlate,
    clickedThing,
    preview(key, w, h) {
      // The plugin paints in art pixels on a canvas in memory; the panel shows it
      // bigger on a canvas of its own (lib/panels.js, `showPreviews`).
      let p = previews.get(key);
      if (!p || p.art.width !== w || p.art.height !== h) {
        p?.art.release();
        p = { art: new Canvas(w, h), screen: p?.screen ?? Canvas.screen(), w, h };
        previews.set(key, p);
      }
      return p.art;
    },
  };

  /** Whether the canvas is on screen; a change is the plugin's `visibilitychange`. */
  const checkVisible = () => {
    const next = shown() && (screen.visible || screen.width === 0) ? "visible" : "hidden";
    if (next === visibility) return;
    visibility = next;
    docEvents.emit("visibilitychange", {});
    poke();
  };

  // The canvas's size as the observers last heard it: a shown canvas takes its
  // element's size when it is painted, which may be after the element's own
  // size-change (a new canvas in an element that kept its size).
  let seen = { width: -1, height: -1 };
  const observe = () => {
    seen = { width: screen.width, height: screen.height };
    for (const fn of observers) fn();
  };

  /** One turn: the visibility and size, then due timers, then animation frames (only while shown). */
  const turn = () => {
    checkVisible();
    if (screen.width !== seen.width || screen.height !== seen.height) observe();
    const t = now();
    for (const [id, timer] of [...timers]) {
      if (timer.at > t || !timers.has(id)) continue;
      if (timer.every) timer.at = t + (visible() ? timer.every : Math.max(timer.every, HIDDEN_POLL_MS));
      else timers.delete(id);
      try { timer.fn(); } catch (error) { console.error(`office: ${error?.stack ?? error}`); }
    }
    if (visible() && frames.length) {
      const due = frames;
      frames = [];
      for (const fn of due) {
        try { fn(t); } catch (error) { console.error(`office: ${error?.stack ?? error}`); }
      }
    }
  };
  /** How long the loop may sleep: until a timer is due, a frame is waiting, or (hidden) the next look. */
  const sleepFor = () => {
    let due = Infinity;
    for (const timer of timers.values()) due = Math.min(due, timer.at);
    let ms = due === Infinity ? Infinity : Math.max(0, due - now());
    if (frames.length && visible()) ms = 0;
    if (!visible() || frames.length) ms = Math.min(ms, HIDDEN_POLL_MS);
    return ms;
  };

  return {
    env,
    previews,
    /** The copy's loop: `cx.spawn((cx) => shim.run(cx, after))`; `after(cx)` runs after each
     *  turn (the mod redraws its panels there). Ends with `stop()`. */
    async run(cx, after) {
      const mine = ++loop;
      while (!stopped && mine === loop) {
        nextTurn = now();
        turn();
        after?.(cx);
        const ms = sleepFor();
        nextTurn = ms === 0 ? now() + 16 : now() + ms;
        if (ms === 0) {
          // An animation frame: give the window its turn first (about 60 a second at most).
          await cx.sleep(16);
        } else if (ms === Infinity) {
          await new Promise((resolve) => { wake = resolve; });
        } else {
          await Promise.race([cx.sleep(Math.ceil(ms)), new Promise((resolve) => { wake = resolve; })]);
        }
        wake = null;
      }
    },
    /** The loop stopped turning (a turn cut short, see `loop`): `run` it again; the old one, if it wakes, ends. */
    stalled() {
      return !stopped && loop > 0 && now() - nextTurn > STALL_MS;
    },
    stop() {
      stopped = true;
      timers.clear();
      frames = [];
      poke();
      for (const p of previews.values()) {
        p.art.release();
        p.screen.release();
      }
      previews.clear();
    },
    /** The element was resized, or shown again: the plugin's ResizeObserver. */
    resized() {
      checkVisible();
      observe();
    },
    /** Input, in the canvas's CSS pixels (`clientX`/`clientY`), as the browser sends it. */
    input(type, event) {
      events.emit(type, event);
      poke();
    },
    key(event) {
      winEvents.emit("keydown", event);
      poke();
    },
    checkVisible,
    get cursor() { return cursor; },
  };
}
