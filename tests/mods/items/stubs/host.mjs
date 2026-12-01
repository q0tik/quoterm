// What the items mod asks of Quoterm (a copy of the mail mod's stub, with fields and exec), recorded: elements as trees, host calls as lists.
const NODE = Symbol("node");

const fresh = () => ({
  props: null, shared: {}, agents: [], terminals: [], window: { platform: "linux", visible: true, active: true },
  hc: async () => ({ code: 0, stdout: '{"items":[]}', stderr: "" }),
  coreVersion: "qc 0.1.22-qt.7",
  hcs: [], execs: [], badges: [], notes: [], overlays: [], closed: [], sets: [], runs: [], waiters: [], rendering: false,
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
export const Textarea = { new: (state) => element("Textarea", [state.value()]) };
export const Input = { new: (state) => element("Input", [state.value()]) };
export const TextView = { markdown: (id, text) => element("TextView", [id, text]) };
export const ScrollHandle = { new: () => ({ items: [], scroll_to_item(i) { this.items.push(i); } }) };
const textState = {
  new: (o = {}) => {
    const s = { text: o.value ?? "", handlers: {}, focused: false };
    return {
      value: () => s.text,
      set_value: (v) => { s.text = v; },
      set_auto_grow: () => {},
      on: (event, f) => { s.handlers[event] = f; return true; },
      focus: () => { s.focused = true; },
      blur: () => { s.focused = false; },
      fire: (event, payload, cx) => s.handlers[event]?.(payload, cx),
      state: s,
    };
  },
};
export const TextareaState = textState;
export const InputState = textState;

const THEME = new Proxy({}, { get: (_t, key) => (typeof key === "string" ? `theme.${key}` : undefined) });
export const theme = () => THEME;
export const props = () => host.props;
export const checking = () => false;
export const agents = () => host.agents;
export const terminals = () => host.terminals;
export const window = () => host.window;
export const shared = (key) => host.shared[key] ?? null;
// As in the runtime, a render may only describe the view: no redraw request, no shared change.
const notWhileRendering = (what) => { if (host.rendering) throw new Error(`${what} while rendering`); };
export const setShared = (key, value) => { notWhileRendering("setShared"); host.sets.push([key, value]); host.shared[key] = value; };
export const setBadge = (text) => { host.badges.push(text); return null; };
export const notify = (n) => { host.notes.push(n); return `n${host.notes.length}`; };
export const openOverlay = (spec) => { host.overlays.push(spec); return `o${host.overlays.length}`; };
export const closeOverlay = (id) => { host.closed.push(id); return null; };
export const nextCommand = () => new Promise((resolve) => { host.waiters.push(resolve); });
/** A mod command (`mail.open-th2`) reaches every copy that waits for one, as `send_command` does. */
export async function command(c) {
  const waiting = host.waiters.splice(0);
  for (const resolve of waiting) resolve(c);
  await new Promise((r) => setTimeout(r, 0));
}
/** Renders as the runtime does: a notify or shared change in it is an error. */
export function draw(view, cx) {
  host.rendering = true;
  try { return view.render(cx); } finally { host.rendering = false; }
}
export const run = (name, args) => { host.runs.push([name, args]); return null; };
// The app's `qc()` runs the core; `--version` (the mods ask it once for the core's
// name) answers from `host.coreVersion` and isn't recorded. `hc` is its old name.
export const qc = (args) => {
  if (args.length === 1 && args[0] === "--version") return Promise.resolve({ code: 0, stdout: `${host.coreVersion}\n`, stderr: "" });
  host.hcs.push(args);
  return host.hc(args);
};
export const hc = qc;
export const exec = async (cmd, args) => { host.execs.push([cmd, ...args]); return { code: 0, stdout: "", stderr: "" }; };

export function fakeCx() {
  const cx = { pending: [], notified: 0, timers: [], stopped: 0 };
  cx.spawn = (run) => { cx.pending.push(Promise.resolve().then(() => run(cx))); };
  cx.notify = () => { notWhileRendering("cx.notify"); cx.notified += 1; };
  cx.timer = { every: (ms, run) => { cx.timers.push([ms, run]); } };
  cx.focus_handle = () => ({ focus() {} });
  cx.stop_propagation = () => { cx.stopped += 1; };
  return cx;
}

/** Runs spawned work until nothing new starts (a command loop stays waiting). */
export async function settle(cx) {
  for (let i = 0; i < 20 && cx.pending.length; i += 1) {
    const running = cx.pending.splice(0);
    await Promise.race([Promise.all(running), new Promise((r) => setTimeout(r, 20))]);
  }
}

/** Every string drawn in a tree, in order: what a person reads. */
export function texts(node, out = []) {
  if (node == null || node.kind === "svg" || node.kind === "image") return out;
  for (const a of node.args ?? []) if (typeof a === "string") out.push(a); else if (a && typeof a === "object" && a.calls) texts(a, out);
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

/** The element drawn with this id. */
export function byId(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const a of node.args ?? []) { const f = byId(a, id); if (f) return f; }
  for (const [, args] of node.calls ?? []) for (const a of args.flat()) { const f = byId(a, id); if (f) return f; }
  return null;
}
