// What the bots mod and Settings → Bots ask of Quoterm, recorded: elements as
// trees, host calls as lists. The mail mod's stub host, with layout() and localStorage.
// Files and programs are real: exec runs the program, readTextFile/writeTextFile use
// the disk (tests point home/appHome at a temporary folder).
import { AsyncLocalStorage } from "node:async_hooks";
import { execFile } from "node:child_process";
import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
const NODE = Symbol("node");

const fresh = () => ({
  props: null, shared: {}, agents: [], terminals: [], layout: null, storage: {}, window: { platform: "linux", visible: true, active: true },
  hc: async () => ({ code: 0, stdout: '{"messages":[],"threads":[]}', stderr: "" }),
  coreVersion: "qc 0.1.22-qt.7",
  home: "/nonexistent-home", appHome: "/nonexistent-app", execs: [], writes: [], env: {}, pickers: [], picked: null,
  hcs: [], badges: [], notes: [], overlays: [], closed: [], sets: [], runs: [], waiters: [], rendering: false,
  settings: {}, launches: [], beforeWrite: null,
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
export const InputState = {
  new: (o = {}) => {
    notWhileRendering("InputState.new(...)");
    const s = { text: o.value ?? "", handlers: {}, placeholder: o.placeholder ?? "" };
    return {
      value: () => s.text,
      set_value: (v) => { s.text = v; },
      on: (event, f) => { s.handlers[event] = f; return true; },
      focus: () => {}, blur: () => {},
      /** A person typing: the value changes and "change" fires. */
      type: (v, cx) => { s.text = v; s.handlers.change?.({}, cx); },
      state: s,
    };
  },
};
export const TextView = { markdown: (id, text) => element("TextView", [id, text]) };
export const ScrollHandle = { new: () => ({ items: [], scroll_to_item(i) { this.items.push(i); } }) };
export const Scrollbar = { vertical: (id) => element("scrollbar", [id]) };
export const TextareaState = {
  new: (o = {}) => {
    notWhileRendering("TextareaState.new(...)");
    const s = { text: o.value ?? "", handlers: {}, focused: false };
    return {
      value: () => s.text,
      set_value: (v) => { s.text = v; },
      set_auto_grow: () => {},
      type: (v, cx) => { s.text = v; s.handlers.change?.({}, cx); },
      on: (event, f) => { s.handlers[event] = f; return true; },
      focus: () => { s.focused = true; },
      blur: () => { s.focused = false; },
      fire: (event, payload, cx) => s.handlers[event]?.(payload, cx),
      state: s,
    };
  },
};

const THEME = new Proxy({}, { get: (_t, key) => (typeof key === "string" ? `theme.${key}` : undefined) });
export const theme = () => THEME;
export const layout = () => host.layout;
// The runtime's per-mod storage, a global in mods.
globalThis.localStorage = {
  getItem: (k) => host.storage[k] ?? null,
  setItem: (k, v) => { host.storage[k] = String(v); },
  removeItem: (k) => { delete host.storage[k]; },
};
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
// The task a cx.spawn runs, so a command loop waiting here counts as idle for finish().
const running = new AsyncLocalStorage();
export const nextCommand = () => {
  const task = running.getStore();
  if (task) task.listening = true;
  return new Promise((resolve) => {
    host.waiters.push((c) => { if (task) task.listening = false; resolve(c); });
  });
};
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
// The window's spaces, panes and key bindings (the New menu reads them): host.spaces etc.
export const spaces = () => host.spaces ?? [];
export const panes = () => host.panes ?? [];
export const keys = () => host.keys ?? [];
export const home = () => host.home;
/** The folder picker: host.picked answers it (null: the person cancelled). */
export const pickFolder = async (o) => { host.pickers.push(o); return host.picked ?? null; };
/** The file picker: host.pickedFiles answers it (null: the person cancelled). */
export const pickFiles = async (o) => { host.pickers.push(o); return host.pickedFiles ?? null; };
export const appHome = () => host.appHome;
export const exec = (command, args = [], options = {}) => {
  host.execs.push([command, args]);
  return new Promise((resolve, reject) => {
    execFile(command, args, { cwd: options.cwd, env: { ...process.env, HOME: host.home, ...host.env }, encoding: "utf8" }, (error, stdout, stderr) => {
      if (error && typeof error.code !== "number") return reject(error);
      resolve({ code: error ? error.code : 0, stdout, stderr });
    });
  });
};
export async function readTextFile(path) {
  try { return readFileSync(path, "utf8"); } catch { return null; }
}
export async function writeTextFile(path, text, expected) {
  host.beforeWrite?.(path);
  const now = existsSync(path) ? readFileSync(path, "utf8") : null;
  if (now !== expected) throw new Error(`stale snapshot: ${path}`);
  host.writes.push(path);
  writeFileSync(`${path}.tmp`, text);
  renameSync(`${path}.tmp`, path);
  return null;
}
// The app's launchArgv (src/launch.rs), reduced to permission modes: the flags of the
// shipped programs.json, the mode forced (a bot's own) or from host.settings (settings.json:
// agents.<key>.permissions, agents.permissions, else full access), right after the program.
const PROGRAMS = JSON.parse(readFileSync(new URL("../../../../defaults/programs.json", import.meta.url), "utf8")).programs;
export const launchArgv = (argv, o = {}) => {
  host.launches.push([argv, o?.permissions ?? null]);
  let at = 0;
  if (argv[0] === "env") for (at = 1; /^[A-Za-z_]\w*=/.test(argv[at] ?? ""); at += 1);
  const name = argv[at];
  const key = Object.keys(PROGRAMS).find((k) => k === name || (PROGRAMS[k].match ?? []).includes(name));
  const recipes = PROGRAMS[key]?.permissions;
  if (!recipes) return argv;
  const s = host.settings?.agents ?? {};
  const mode = o?.permissions ?? s[key]?.permissions ?? s.permissions ?? "full-access";
  return [...argv.slice(0, at + 1), ...(recipes[mode] ?? "").split(" ").filter(Boolean), ...argv.slice(at + 1)];
};
// The app's launchPermissions (src/launch.rs repermit): the agent's permission flags
// (programs.json's permission_flags and its recipes' flags) and their values swapped
// for the mode's; every other word stays. host.beforeWrite(path) runs before a write.
export const launchPermissions = (argv, o = {}) => {
  let at = 0;
  if (argv[0] === "env") for (at = 1; /^[A-Za-z_]\w*=/.test(argv[at] ?? ""); at += 1);
  const name = argv[at];
  const key = Object.keys(PROGRAMS).find((k) => k === name || (PROGRAMS[k].match ?? []).includes(name));
  const e = PROGRAMS[key];
  if (!e || (e.shared ?? []).includes(name)) return argv;
  const flags = { ...(e.permission_flags ?? {}) };
  for (const r of Object.values(e.permissions ?? {})) {
    const w = r.split(" ");
    w.forEach((x, i) => { if ((i === 0 && x.startsWith("-")) || x.startsWith("--")) flags[x] ??= Boolean(w[i + 1] && !w[i + 1].startsWith("-")); });
  }
  const rest = [];
  for (let i = at + 1; i < argv.length; i += 1) {
    const f = argv[i].split("=")[0];
    if (!(f in flags)) rest.push(argv[i]);
    else if (flags[f] && !argv[i].includes("=")) i += 1;
  }
  const s = host.settings?.agents ?? {};
  const mode = o?.permissions ?? s[key]?.permissions ?? s.permissions ?? "full-access";
  return [...argv.slice(0, at + 1), ...(e.permissions?.[mode] ?? "").split(" ").filter(Boolean), ...rest];
};
// The app's launchSkill (src/launch.rs with_skill): host.skill(argv) when a test sets one,
// else the argv as it is (no kit).
export const launchSkill = (argv) => (host.skill ? host.skill(argv) : argv);
/** knownAgents(): host.known (the app's startable programs), installed or not. */
export const knownAgents = async () => host.known ?? [];
/** host.watch(path) answers a watch when set (a promise); else a watch never fires. */
export const watchFolder = (path) => {
  const p = host.watch ? host.watch(path) : new Promise(() => {});
  p.cancel = () => {};
  return p;
};
// The app's `qc()` runs the core; `--version` (the mods ask it once for the core's
// name) answers from `host.coreVersion` and isn't recorded. `hc` is its old name.
export const qc = (args) => {
  if (args.length === 1 && args[0] === "--version") return Promise.resolve({ code: 0, stdout: `${host.coreVersion}\n`, stderr: "" });
  host.hcs.push(args);
  return host.hc(args);
};
export const hc = qc;

export function fakeCx() {
  const cx = { pending: [], tasks: [], notified: 0, timers: [], stopped: 0 };
  cx.spawn = (run) => {
    const task = { done: false, listening: false, error: null };
    cx.tasks.push(task);
    const p = running.run(task, () => Promise.resolve().then(() => run(cx)));
    // A failure is kept for finish() to throw, never an unhandled rejection.
    cx.pending.push(p.then(() => {}, (e) => { task.error = e ?? new Error("rejected"); }).finally(() => { task.done = true; }));
  };
  cx.notify = () => { notWhileRendering("cx.notify"); cx.notified += 1; };
  cx.timer = { every: (ms, run) => { cx.timers.push([ms, run]); } };
  cx.focus_handle = () => ({ focus() {} });
  cx.stop_propagation = () => { cx.stopped += 1; };
  // A short sleep passes at once; a long one (a poll's wait) never ends in a test.
  cx.sleep = (ms) => (ms >= 1000 ? new Promise(() => {}) : Promise.resolve());
  return cx;
}

/** Runs spawned work until nothing new starts (a command loop stays waiting). */
export async function settle(cx) {
  for (let i = 0; i < 20 && cx.pending.length; i += 1) {
    const running = cx.pending.splice(0);
    await Promise.race([Promise.all(running), new Promise((r) => setTimeout(r, 20))]);
  }
}

/** Runs spawned work to the end (a command loop waiting for its next command
 *  counts as done). Throws the first task's failure, and after `ms` names what
 *  still runs instead of hanging the test. */
export async function finish(cx, ms = 30000) {
  const end = Date.now() + ms;
  const late = (what) => new Error(`finish: ${what} still running after ${ms} ms`);
  // A bare { pending } (no tasks known): wait for those promises themselves.
  if (!cx.tasks) {
    while (cx.pending.length) {
      const now = cx.pending.splice(0);
      let timer;
      const out = new Promise((_r, reject) => { timer = setTimeout(() => reject(late(`${now.length} promise(s)`)), Math.max(0, end - Date.now())); });
      try { await Promise.race([Promise.all(now), out]); } finally { clearTimeout(timer); }
    }
    return;
  }
  const failed = () => cx.tasks.find((t) => t.error);
  const busy = () => cx.tasks.filter((t) => !t.done && !t.listening).length;
  for (;;) {
    // Each pending promise is its task's (it never rejects: a failure is kept on the
    // task), so the tasks' state says when they're done; a command loop never settles.
    cx.pending.splice(0);
    const bad = failed();
    if (bad) throw bad.error;
    if (busy() === 0) return;
    if (Date.now() > end) throw late(`${busy()} task(s)`);
    await new Promise((r) => setTimeout(r, 2));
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
