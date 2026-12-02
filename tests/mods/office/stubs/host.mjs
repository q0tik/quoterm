// What the office mod asks of Quoterm, recorded: elements as trees, host calls as lists.
const NODE = Symbol("node");

const fresh = () => ({
  props: null, shared: {}, agents: [], terminals: [], spaces: [], layout: null, zoom: 1,
  window: { platform: "macos", visible: true, active: true },
  hc: async () => ({ code: 0, stdout: "{}", stderr: "" }),
  exec: async () => ({ code: 0, stdout: "", stderr: "" }),
  reads: [],
  hcs: [], execs: [], overlays: [], closed: [], sets: [], runs: [], waiters: [], rendering: false,
  files: {}, writes: [], watches: [], reads: [], canvases: [], scale: 2, screenVisible: true,
});
export const host = fresh();
export const resetHost = () => Object.assign(host, fresh());

const isElement = (x) => typeof x === "function" && x[NODE] != null;
export const nodeOf = (drawn) => drawn[NODE];

function element(kind, args = []) {
  const node = { kind, args: args.map((a) => (isElement(a) ? a[NODE] : a)), calls: [], handlers: {} };
  const self = new Proxy(function stub() {}, {
    get(_t, key) {
      if (key === NODE) return node;
      return (...callArgs) => {
        if (key === "when") {
          if (callArgs[0]) callArgs[1](self);
          return self;
        }
        if (key === "hover") return self;
        if (key === "children" && !Array.isArray(callArgs[0])) throw new Error("children wants an array");
        for (const a of callArgs) if (typeof a === "function" && !isElement(a)) node.handlers[key] = a;
        if (key === "id") node.id = callArgs[0];
        node.calls.push([key, callArgs.map((a) => (isElement(a) ? a[NODE] : Array.isArray(a) ? a.map((x) => (isElement(x) ? x[NODE] : x)) : a))]);
        return self;
      };
    },
  });
  return self;
}

export function View() {}
export const div = () => element("div");
export const h_flex = () => element("h_flex");
export const v_flex = () => element("v_flex");
export const svg = (path) => element("svg", [path]);
export const image = (path) => element("image", [path]);
export const ScrollHandle = { new: () => ({ items: [], scroll_to_item(i) { this.items.push(i); } }) };
export const Scrollbar = { vertical: (id) => element("scrollbar", [id]) };
export const canvas = (surface) => element("canvas", [surface?.id ?? null]);
export const Input = { new: (state) => element("input", [state?.id ?? null]) };
let inputs = 0;
export const InputState = {
  new: (options = {}) => {
    const st = { id: `input${(inputs += 1)}`, text: options.value ?? "", handlers: {}, sets: [] };
    st.value = () => st.text;
    st.set_value = (v) => { st.text = v; st.sets.push(v); st.handlers.change?.({}, fakeCx()); };
    st.on = (event, fn) => { st.handlers[event] = fn; return true; };
    st.release = () => true;
    return st;
  },
};

/** A 2D context that draws nothing and records how many calls it got. */
function context(c) {
  const ctx = { calls: 0, canvas: c };
  return new Proxy(ctx, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === "measureText") return (text) => ({ width: String(text).length * 6, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 });
      if (key === "getImageData" || key === "createImageData") return (...a) => { const w = a.length >= 4 ? a[2] : a[0]?.width ?? a[0]; const h = a.length >= 4 ? a[3] : a[0]?.height ?? a[1]; return { width: w, height: h, data: new Uint8ClampedArray(Math.max(0, w * h * 4)) }; };
      if (key === "getTransform") return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      if (key === "createLinearGradient" || key === "createRadialGradient" || key === "createPattern") return () => ({ addColorStop() {} });
      if (key === "isPointInPath") return () => false;
      return (...args) => { target.calls += 1; void args; };
    },
    set(target, key, value) { target[key] = value; return true; },
  });
}
let canvases = 0;
/** Quoterm's Canvas, without pixels: sizes, contexts, release; `screen()` is shown when `host.screen` says so. */
export class Canvas {
  constructor(width = 300, height = 150) {
    this.id = `c${(canvases += 1)}`;
    this.width = width;
    this.height = height;
    this.released = false;
    this.ctx = context(this);
    host.canvases.push(this);
  }
  static screen() {
    const c = new Canvas(0, 0);
    c.shown = true;
    Object.defineProperty(c, "scale", { get: () => host.scale });
    Object.defineProperty(c, "visible", { get: () => host.screenVisible });
    return c;
  }
  getContext() { return this.ctx; }
  release() { this.released = true; }
}

const THEME = new Proxy({}, { get: (_t, key) => (typeof key === "string" ? `theme.${key}` : undefined) });
export const theme = () => THEME;
export const props = () => host.props;
export const checking = () => false;
export const agents = () => host.agents;
export const terminals = () => host.terminals;
export const spaces = () => host.spaces;
export const layout = () => host.layout;
export const settings = () => ({ zoom: host.zoom });
export const window = () => host.window;
export const home = () => "/home/me";
export const appHome = () => "/home/me/.config/quoterm";
export const shared = (key) => host.shared[key] ?? null;
const notWhileRendering = (what) => { if (host.rendering) throw new Error(`${what} while rendering`); };
export const setShared = (key, value) => { notWhileRendering("setShared"); host.sets.push([key, value]); host.shared[key] = value; };
export const openOverlay = (spec) => { host.overlays.push(spec); return `o${host.overlays.length}`; };
export const closeOverlay = (id) => { host.closed.push(id); return null; };
export const nextCommand = () => new Promise((resolve) => { host.waiters.push(resolve); });
export function draw(view, cx) {
  host.rendering = true;
  try { return view.render(cx); } finally { host.rendering = false; }
}
export const run = (name, args) => { host.runs.push([name, args]); return null; };
export const hc = (args) => { host.hcs.push(args); return host.hc(args); };
export const qc = hc;
// Files: host.files first (path → text), then the mod's own shipped files
// under the app's folder (mods/office/… is the repository's defaults/mods/office/…).
const MODS = "/home/me/.config/quoterm/mods/";
const REPO_MODS = new URL("../../../../defaults/mods/", import.meta.url);
export const readTextFile = async (path) => {
  host.reads.push(path);
  if (path in host.files) return host.files[path];
  if (path.startsWith(MODS)) {
    const { readFileSync, existsSync } = await import("node:fs");
    const real = new URL(path.slice(MODS.length), REPO_MODS);
    return existsSync(real) ? readFileSync(real, "utf8") : null;
  }
  return null;
};
export const writeTextFile = async (path, text, expected) => {
  if ((host.files[path] ?? null) !== expected) throw new Error("stale");
  host.writes.push(path);
  host.files[path] = text;
  return null;
};
export const watchFolder = (path) => {
  if (host.watchReject) return Promise.reject(new Error("no such folder"));
  let cancel;
  const p = new Promise((resolve) => { cancel = () => resolve([]); host.watches.push({ path, fire: (paths) => resolve(paths) }); });
  p.cancel = cancel;
  return p;
};
export const exec = (cmd, args, opts) => { host.execs.push([cmd, args, opts]); return host.exec(cmd, args, opts); };

export function fakeCx() {
  const cx = { pending: [], notified: 0, timers: [], afters: [], stopped: 0 };
  cx.spawn = (run) => { cx.pending.push(Promise.resolve().then(() => run(cx))); };
  cx.notify = (target) => { notWhileRendering("cx.notify"); if (target) cx.notifiedViews = (cx.notifiedViews ?? 0) + 1; else cx.notified += 1; };
  cx.sleep = () => Promise.resolve();
  cx.timer = { every: (ms, run) => { cx.timers.push([ms, run]); }, after: (ms, run) => { cx.afters.push([ms, run]); } };
  cx.focus_handle = () => ({ focus() {} });
  // A retained nested view: drawn where it is mounted, as it is then (the app draws it on its own).
  cx.new = (Class, props) => {
    const view = new Class(props);
    view.init?.(props, cx);
    return new Proxy(function entity() {}, {
      get(_t, key) {
        if (key === NODE) return view.render(cx)[NODE];
        if (key === "set_props") return (p) => view.update?.(p);
        if (key === "release") return () => true;
        if (key === "view") return view;
        return undefined;
      },
    });
  };
  cx.stop_propagation = () => { cx.stopped += 1; };
  return cx;
}

export async function settle(cx) {
  for (let i = 0; i < 20 && cx.pending.length; i += 1) {
    const running = cx.pending.splice(0);
    await Promise.race([Promise.all(running), new Promise((r) => setTimeout(r, 20))]);
  }
}

/** Every call of `name` anywhere in a tree, with the node it was on. */
export function calls(node, name, out = []) {
  if (!node || typeof node !== "object") return out;
  for (const [k, args] of node.calls ?? []) {
    if (k === name) out.push({ node, args });
    for (const a of args.flat()) calls(a, name, out);
  }
  for (const a of node.args ?? []) calls(a, name, out);
  return out;
}

/** The element drawn with this id. */
export function byId(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const a of node.args ?? []) { const f = byId(a, id); if (f) return f; }
  for (const [, args] of node.calls ?? []) for (const a of args.flat()) { const f = byId(a, id); if (f) return f; }
  return null;
}

/** Every string drawn in a tree, in order. */
export function texts(node, out = []) {
  if (node == null || node.kind === "svg" || node.kind === "image") return out;
  for (const [name, args] of node.calls ?? []) {
    if (name === "child" || name === "children") {
      for (const a of args.flat()) {
        if (typeof a === "string") out.push(a);
        else if (a && typeof a === "object" && a.calls) texts(a, out);
      }
    }
  }
  return out;
}

/** A scene drawn as the app would: render, the frame worked out in its task, render again. */
export function renderReady(scene, args) {
  const cx = args.cx ?? fakeCx();
  scene.render({ ...args, cx });
  // The task the render asked for (a timer of 0 ms) is this one: done here.
  cx.afters = cx.afters.filter(([ms]) => ms !== 0);
  scene.pending = false;
  scene.prepare(cx);
  return scene.render({ ...args, cx });
}
