// What the bots mod's avatar block asks of Quoterm, with `exec` real: its helpers and
// the fake CLIs on PATH run as processes, so their calls can be counted.
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";

const NODE = Symbol("node");

const fresh = () => ({
  props: null, shared: {}, home: "/nowhere", appHome: "/nowhere", env: {}, execs: [], closed: [], waiters: [], coreVersion: "qc 0.1.22-qt.7",
  window: { platform: "linux", visible: true, active: true },
});
export const host = fresh();
export const resetHost = () => Object.assign(host, fresh());

const isElement = (x) => typeof x === "function" && x[NODE] != null;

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
export const nodeOf = (drawn) => drawn[NODE];

export function View() {}
export const div = () => element("div");
export const h_flex = () => element("h_flex");
export const v_flex = () => element("v_flex");
export const svg = (path) => element("svg", [path]);
export const image = (path) => element("image", [path]);
export const InputState = {
  new: (o = {}) => {
    const s = { text: o.value ?? "", handlers: {} };
    return {
      value: () => s.text, set_value: (v) => { s.text = v; }, on: (e, f) => { s.handlers[e] = f; return true; }, focus() {}, blur() {}, state: s,
      /** A person typing: the value changes and "change" fires. */
      type: (v, cx) => { s.text = v; s.handlers.change?.({}, cx); },
    };
  },
};
export const Input = { new: (state) => element("Input", [state.value()]) };

const THEME = new Proxy({}, { get: (_t, key) => (typeof key === "string" ? `theme.${key}` : undefined) });
export const theme = () => THEME;
export const props = () => host.props;
export const checking = () => false;
export const window = () => host.window;
export const home = () => host.home;
/** The app's `qc()`: only `--version` is asked here (the core's name picks its bots folder). */
export const qc = async (args) => (args.length === 1 && args[0] === "--version" ? { code: 0, stdout: `${host.coreVersion}\n`, stderr: "" } : { code: 1, stdout: "", stderr: "no core in this test" });
export const appHome = () => host.appHome;
export const shared = (key) => host.shared[key] ?? null;
export const closeOverlay = (id) => { host.closed.push(id); return null; };
export const nextCommand = () => new Promise((resolve) => { host.waiters.push(resolve); });
export const readTextFile = async (path) => readFile(path, "utf8").catch(() => null);

export function exec(cmd, args = [], opts = {}) {
  host.execs.push([cmd, ...args]);
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { env: { ...process.env, ...host.env }, timeout: opts.timeout ?? 30000, maxBuffer: 8 << 20 }, (error, stdout, stderr) => {
      if (error && typeof error.code !== "number") return reject(error);
      resolve({ code: error ? error.code : 0, stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), clear: () => store.clear() };

/** A mod command (`bots.bot-cto.avatar-generate`) reaches the copy waiting for one. */
export async function command(c) {
  for (const resolve of host.waiters.splice(0)) resolve(c);
  await new Promise((r) => setTimeout(r, 0));
}

export function fakeCx() {
  const cx = { tasks: [], notified: 0, stopped: 0 };
  cx.spawn = (run) => {
    const task = { done: false };
    task.promise = Promise.resolve().then(() => run(cx)).finally(() => { task.done = true; });
    cx.tasks.push(task);
  };
  cx.notify = () => { cx.notified += 1; };
  cx.timer = { every() {}, after() {} };
  cx.focus_handle = () => ({ focus() {} });
  cx.stop_propagation = () => { cx.stopped += 1; };
  return cx;
}

/** Waits until every task this copy spawned is done but its command loop. */
export async function settle(cx, ms = 30000) {
  const end = Date.now() + ms;
  for (;;) {
    await new Promise((r) => setTimeout(r, 20));
    const open = cx.tasks.filter((t) => !t.done).length;
    if (open <= 1) return;
    if (Date.now() > end) throw new Error(`${open} tasks still running`);
  }
}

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

export function byId(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const a of node.args ?? []) { const f = byId(a, id); if (f) return f; }
  for (const [, args] of node.calls ?? []) for (const a of args.flat()) { const f = byId(a, id); if (f) return f; }
  return null;
}

export function images(node, out = []) {
  if (!node || typeof node !== "object") return out;
  if (node.kind === "image") out.push(node.args[0]);
  for (const a of node.args ?? []) images(a, out);
  for (const [, args] of node.calls ?? []) for (const a of args.flat()) images(a, out);
  return out;
}
