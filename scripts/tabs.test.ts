import { afterAll, beforeEach, expect, setSystemTime, test } from "bun:test";
import { readFile } from "node:fs/promises";
import * as registry from "../defaults/mods/new-menu/registry.js";

// Exercise the shipped tab bar's wheel handler without a window or a core.
type Handler = (event: unknown) => void;
class Element {
  nodes: Element[] = [];
  calls: Record<string, unknown[]> = {};
  findById(id: string): Element | undefined {
    if (this.calls.id?.[0] === id) return this;
    for (const child of this.nodes) {
      const found = child?.findById?.(id);
      if (found) return found;
    }
  }
  constructor() {
    const proxy: Element = new Proxy(this, {
      get: (target, key: string) => key in target ? Reflect.get(target, key) : (...args: unknown[]) => {
        if (key === "child") target.nodes.push(args[0] as Element);
        else if (key === "children") target.nodes.push(...(args[0] as Element[]));
        else if (key === "when") { if (args[0]) (args[1] as (el: Element) => void)(proxy); }
        else target.calls[key] = args;
        return proxy;
      },
    });
    return proxy;
  }
}
const source = await readFile(new URL("../defaults/mods/tabs/main.js", import.meta.url), "utf8");
const element = () => new Element();
const commands: string[] = [];
const store: Record<string, string> = {};
// QUOTERM: what shared() and layout() answer, for the Bots tab.
const sharedState: Record<string, unknown> = {};
let layoutState: unknown = null;
const manifests: Record<string, string> = {};
const values: Record<string, unknown> = {
  View: class {}, div: element, svg: element, image: element, h_flex: element,
  ScrollHandle: { new: () => ({ scroll_to_item() {} }) },
  spaces: () => [{ id: "s1", active: true, tabs: [{ id: "t1", name: "a" }, { id: "t2", name: "b", active: true }, { id: "t3", name: "c" }] }],
  panes: () => [], run(command: string) { commands.push(command); }, openOverlay() {}, theme: () => ({}),
  window: () => null, shared: (key: string) => sharedState[key] ?? null, layout: () => layoutState, settings: () => ({ zoom: 1 }),
  // QUOTERM: the panel mods' mod.json, as the app's folder has them.
  appHome: () => "/app", readTextFile: async (path: string) => manifests[path] ?? null,
  localStorage: { getItem: (key: string) => store[key] ?? null, setItem(key: string, value: string) { store[key] = value; } },
};
const Tabs = new Function(...Object.keys(values), source.replace(/^import .*;\n/gm, "").replace("export default class Tabs", "return class Tabs"))(...Object.values(values));

let now = 1_000_000;
function wheel() {
  const view = new Tabs();
  view.init();
  // The mod is plain JS: its handler's shape is the documented ScrollWheelEvent listener.
  const handler = (view.render() as Element).calls.on_scroll_wheel[0] as Handler;
  return (y: number, touch_phase = "moved", lines?: number, ms = 8) => {
    now += ms;
    setSystemTime(new Date(now));
    handler({ delta: { x: 0, y }, delta_lines: lines === undefined ? undefined : { x: 0, y: lines }, touch_phase });
  };
}
beforeEach(() => { commands.length = 0; });
// Bun runs every test file in one process: give the later ones the real clock.
afterAll(() => setSystemTime());

test("a short touchpad swipe switches one tab", () => {
  const send = wheel();
  for (let i = 0; i < 12; i++) send(-6);
  expect(commands).toEqual(["tab.next"]);
});

test("a nudge below the threshold switches nothing", () => {
  const send = wheel();
  for (let i = 0; i < 3; i++) send(-5);
  expect(commands).toEqual([]);
});

test("each notch of a smooth-scrolling mouse switches one tab", () => {
  const send = wheel();
  // macOS smooths one notch into about 28 events of 1 px.
  for (let i = 0; i < 28; i++) send(-1, "moved", undefined, 10);
  send(-1, "moved", undefined, 700);
  for (let i = 0; i < 27; i++) send(-1, "moved", undefined, 10);
  expect(commands).toEqual(["tab.next", "tab.next"]);
});

test("a long swipe keeps switching, a tab per 60 px", () => {
  const send = wheel();
  // 20 px for the first tab, then 60 px each: 400 px is seven tabs.
  for (let i = 0; i < 40; i++) send(10, "moved", undefined, 40);
  expect(commands).toEqual(Array(7).fill("tab.prev"));
});

test("a fast flick shows each tab it passes for at least 100 ms", () => {
  const send = wheel();
  // 1200 px within 240 ms: enough for twenty tabs, time for three.
  for (let i = 0; i < 30; i++) send(-40);
  expect(commands).toEqual(["tab.next", "tab.next", "tab.next"]);
});

test("a pause or a turn starts a new gesture", () => {
  const send = wheel();
  for (let i = 0; i < 12; i++) send(-6);
  send(-30, "moved", undefined, 400);
  for (let i = 0; i < 4; i++) send(-5);
  for (let i = 0; i < 12; i++) send(6, "moved", undefined, 20);
  expect(commands).toEqual(["tab.next", "tab.next", "tab.prev"]);
});

test("each wheel notch switches one tab", () => {
  const send = wheel();
  send(-20, "moved", -1);
  send(-20, "moved", -1);
  send(2, "moved", 0.1);
  expect(commands).toEqual(["tab.next", "tab.next", "tab.prev"]);
});

const label = new Function("View", `${source.replace(/^import .*;\n/gm, "").replace("export default class Tabs", "class Tabs")}; return label;`)(class {});

const claude = { program: { name: "Claude Code", key: "claude", agent: true }, title: "my-task" };

test("opening an agent from the + menu leaves the tab label free to follow the shell and the next agent", async () => {
  const menuSource = await readFile(new URL("../defaults/mods/new-menu/main.js", import.meta.url), "utf8");
  const launches: { name?: string; space: string; argv: string[] }[] = [];
  const globals = {
    ...values, ...registry, home: () => "/home/pat", appHome: () => "/app", readTextFile: async () => null,
    v_flex: element, keys: () => [], props: () => ({}), closeOverlay() {},
    run(command: string, args: typeof launches[number]) {
      expect(command).toBe("tab.new");
      launches.push(args);
    },
  };
  const Menu = new Function(...Object.keys(globals), menuSource.replace(/^import .*;\n/gm, "").replace("export default class NewMenu", "return class NewMenu"))(...Object.values(globals));
  const menu = new Menu();
  menu.agents = [{ ...claude.program, run: ["claude"], installed: true }];
  const root: Element = menu.render();
  (root.findById("claude")!.calls.on_click[0] as () => void)();
  (root.calls.on_key_down[0] as Handler)({ key: "1", modifiers: {} });

  expect(launches).toHaveLength(2);
  for (const launch of launches) {
    expect(launch.space).toBe("s1");
    expect(launch.argv).toEqual(["claude"]);
    const tab = { name: launch.name || "2", named: Boolean(launch.name) };
    expect(label(tab, { program: claude.program })).toBe("Claude Code");
    expect(label(tab, { program: { name: "bash" } })).toBe("bash");
    expect(label(tab, { program: { key: "codex", name: "Codex", agent: true } })).toBe("Codex");
  }
});

// QUOTERM: Claude starts on the account Settings → Accounts made the default.
test("the + menu starts Claude on the default account through env, and as is on the CLI's own login", async () => {
  const menuSource = await readFile(new URL("../defaults/mods/new-menu/main.js", import.meta.url), "utf8");
  const work = { id: "claude-work", provider: "claude", name: "Work", configDir: "/home/pat/.local/share/quoterm/accounts/claude/work", hidden: false };
  const launch = (accounts: unknown, local = true) => {
    const launches: string[][] = [];
    const globals = {
      ...values, ...registry, home: () => "/home/pat", appHome: () => "/app", readTextFile: async () => null,
      shared: (key: string) => (key === registry.KEY_ACCOUNTS ? accounts : null),
      v_flex: element, keys: () => [], props: () => ({}), closeOverlay() {},
      run(command: string, args: { argv: string[] }) {
        expect(command).toBe("tab.new");
        launches.push(args.argv);
      },
    };
    const Menu = new Function(...Object.keys(globals), menuSource.replace(/^import .*;\n/gm, "").replace("export default class NewMenu", "return class NewMenu"))(...Object.values(globals));
    const menu = new Menu();
    menu.local = local;
    menu.agents = [{ ...claude.program, run: ["claude"], installed: true }, { key: "codex", name: "Codex", run: ["codex", "--no-daemon"], installed: true }];
    const root: Element = menu.render();
    (root.findById("claude")!.calls.on_click[0] as () => void)();
    (root.findById("codex")!.calls.on_click[0] as () => void)();
    return { launches, shown: root.findById("account-claude") };
  };
  const chosen = launch({ version: 1, accounts: [work], defaults: { claude: "claude-work" } });
  expect(chosen.launches).toEqual([["env", `CLAUDE_CONFIG_DIR=${work.configDir}`, "claude"], ["codex", "--no-daemon"]]);
  expect(chosen.shown).toBeTruthy();
  // No default chosen, a hidden default, no registry, or a space on another machine: as is.
  for (const [accounts, local] of [[{ version: 1, accounts: [work], defaults: {} }, true], [{ version: 1, accounts: [{ ...work, hidden: true }], defaults: { claude: "claude-work" } }, true], [null, true], [{ version: 1, accounts: [work], defaults: { claude: "claude-work" } }, false]] as const) {
    const plain = launch(accounts, local);
    expect(plain.launches).toEqual([["claude"], ["codex", "--no-daemon"]]);
    expect(plain.shown).toBeFalsy();
  }
});

// QUOTERM: Codex starts on its default account the same way, with CODEX_HOME.
test("the + menu starts Codex on its default account through env CODEX_HOME, and as is on Codex's own login", async () => {
  const menuSource = await readFile(new URL("../defaults/mods/new-menu/main.js", import.meta.url), "utf8");
  const work = { id: "codex-work", provider: "codex", name: "Work", configDir: "/home/pat/.local/share/quoterm/accounts/codex/work", hidden: false };
  const launch = (accounts: unknown) => {
    const launches: string[][] = [];
    const globals = {
      ...values, ...registry, home: () => "/home/pat", appHome: () => "/app", readTextFile: async () => null,
      shared: (key: string) => (key === registry.KEY_ACCOUNTS ? accounts : null),
      v_flex: element, keys: () => [], props: () => ({}), closeOverlay() {},
      run(command: string, args: { argv: string[] }) {
        expect(command).toBe("tab.new");
        launches.push(args.argv);
      },
    };
    const Menu = new Function(...Object.keys(globals), menuSource.replace(/^import .*;\n/gm, "").replace("export default class NewMenu", "return class NewMenu"))(...Object.values(globals));
    const menu = new Menu();
    menu.local = true;
    menu.agents = [{ ...claude.program, run: ["claude"], installed: true }, { key: "codex", name: "Codex", run: ["codex", "--no-daemon"], installed: true }];
    const root: Element = menu.render();
    (root.findById("claude")!.calls.on_click[0] as () => void)();
    (root.findById("codex")!.calls.on_click[0] as () => void)();
    return { launches, shown: root.findById("account-codex"), claudeShown: root.findById("account-claude") };
  };
  const chosen = launch({ version: 1, accounts: [work], defaults: { codex: "codex-work" } });
  expect(chosen.launches).toEqual([["claude"], ["env", `CODEX_HOME=${work.configDir}`, "codex", "--no-daemon"]]);
  expect(chosen.shown).toBeTruthy();
  expect(chosen.claudeShown).toBeFalsy();
  for (const accounts of [{ version: 1, accounts: [work], defaults: {} }, { version: 1, accounts: [{ ...work, hidden: true }], defaults: { codex: "codex-work" } }]) {
    const plain = launch(accounts);
    expect(plain.launches).toEqual([["claude"], ["codex", "--no-daemon"]]);
    expect(plain.shown).toBeFalsy();
  }
});

test("a tab Herdr named after its agent follows the agent's session title", () => {
  expect(label({ name: "Claude Code", named: true }, claude)).toBe("my-task");
  expect(label({ name: "", named: false }, claude)).toBe("my-task");
  expect(label({ name: "", named: false }, { ...claude, title: "✦ [web] login" })).toBe("[web] login");
  expect(label({ name: "Claude Code", named: true }, { ...claude, title: "renamed-task" })).toBe("renamed-task");
});

test("an empty OSC title published as the terminal address keeps the program label", () => {
  for (const terminal of ["t2", "remote/t2"]) {
    const lead = { ...claude, terminal, title: terminal };
    expect(label({ name: "2", named: false }, lead)).toBe("Claude Code");
    expect(label({ name: "Claude Code", named: true }, lead)).toBe("Claude Code");
    expect(label({ name: "fix login", named: true }, lead)).toBe("fix login");
    expect(label({ name: "2", named: false }, { ...lead, title: "renamed-task" })).toBe("renamed-task");
  }
});

test("a name the person gave stays", () => {
  expect(label({ name: "fix login", named: true }, claude)).toBe("fix login");
});

test("a title that says nothing new keeps the tab's own name", () => {
  expect(label({ name: "Claude Code", named: true }, { ...claude, title: "Claude Code" })).toBe("Claude Code");
  expect(label({ name: "Claude Code", named: true }, { ...claude, title: "me@build-box" })).toBe("Claude Code");
  expect(label({ name: "", named: false }, { ...claude, title: "" })).toBe("Claude Code");
  expect(label({ name: "", named: false }, { ...claude, title: "~/src/api" })).toBe("Claude Code");
  expect(label({ name: "", named: false }, { ...claude, title: "✦ /tmp" })).toBe("Claude Code");
});

test("a shell's title never replaces its tab's name", () => {
  const shell = { program: { name: "zsh", key: "zsh" }, title: "vim notes.md" };
  expect(label({ name: "", named: false }, shell)).toBe("zsh");
  expect(label({ name: "notes", named: true }, shell)).toBe("notes");
  expect(label({ name: "", named: false }, undefined)).toBe("Terminal");
});

// QUOTERM: the right panel's buttons come from the layout: one per child of
// `panel-body` it shows, named and drawn from its mod's mod.json. The tab bar
// knows no panel mod by name; a mod.json "tab" condition says when it shows.
test("the panel buttons are the shown children of the layout's right panel, named from their mod.json", async () => {
  for (const [mod, json] of Object.entries({
    files: { title: "Files", icon: "mods/files/file.svg", pick: true },
    changes: { title: "Changes", icon: "mods/changes/changes.svg", pick: true },
    bots: { title: "Bots", icon: "mods/bots/bot.svg", tab: { shared: "quoterm.bots", default: { enabled: true, place: "left" }, when: { enabled: true, place: "right" } } },
    office: { title: "Office", icon: "mods/office/office.svg" },
    notes: {},
  })) manifests[`/app/mods/${mod}/mod.json`] = JSON.stringify(json);
  const block = (id: string, mod: string, extra = {}) => ({ id, type: "block", content: { mod }, ...extra });
  const children = [block("files", "files"), block("changes", "changes"), block("bots-panel", "bots"), block("office-panel", "office"), block("my-notes", "notes", { title: "Notes" })];
  const view = new Tabs();
  view.init();
  const buttons = () => {
    const root = view.render() as Element;
    return ["files", "changes", "bots-panel", "office-panel", "my-notes"].filter(id => root.findById(`panel-${id}`)).map(id => {
      const b = root.findById(`panel-${id}`)!;
      return [id, b.nodes.at(-1), b.nodes.length === 2 ? b.nodes[0]!.calls : null];
    });
  };
  try {
    layoutState = { id: "root", children: [{ id: "panel", hidden: true, children: [{ id: "panel-body", active: "files", children }] }] };
    commands.length = 0;
    expect(buttons()).toEqual([]);
    await Bun.sleep(0);
    expect(commands).toEqual([]);
    const shown = buttons();
    // The bots' "tab" condition: on the left by default, so no button.
    expect(shown.map(b => [b[0], b[1]])).toEqual([["files", "Files"], ["changes", "Changes"], ["office-panel", "Office"], ["my-notes", "Notes"]]);
    // A mod.json without a title or an icon: the node's title, no icon.
    expect(shown[3][2]).toBeNull();
    // The welcome's pick (shared "workspace.panels") turns Files and Changes on and off, nothing else.
    sharedState["workspace.panels"] = ["changes"];
    expect(buttons().map(b => b[0])).toEqual(["changes", "office-panel", "my-notes"]);
    sharedState["workspace.panels"] = [];
    expect(buttons().map(b => b[0])).toEqual(["office-panel", "my-notes"]);
    delete sharedState["workspace.panels"];
    // The choice its "tab" names brings the button; no copy of the mod runs anything.
    sharedState["quoterm.bots"] = { enabled: true, place: "right" };
    expect(buttons().map(b => b[0])).toEqual(["files", "changes", "bots-panel", "office-panel", "my-notes"]);
    sharedState["quoterm.bots"] = { enabled: false, place: "right" };
    expect(buttons().map(b => b[0])).toEqual(["files", "changes", "office-panel", "my-notes"]);
    sharedState["quoterm.bots"] = { place: "right" };
    // A child the person hid (layout.hide) stays hidden whatever the choice.
    children[3] = { ...children[3], hidden: true };
    expect(buttons().map(b => b[0])).toEqual(["files", "changes", "bots-panel", "my-notes"]);
    const bots = (view.render() as Element).findById("panel-bots-panel")!;
    commands.length = 0;
    (bots.calls.on_click[0] as () => void)();
    expect(commands).toEqual(["layout.select", "layout.show"]);
    layoutState = { id: "root", children: [] };
    expect(buttons()).toEqual([]);
  } finally {
    delete sharedState["workspace.panels"];
    delete sharedState["quoterm.bots"];
    layoutState = null;
  }
});

// QUOTERM: the shipped main layout after an update. Its .state keeps only what
// the person changed, so the merged tree is the shipped one; with the bots on
// the right and the office off, neither mod has a copy on screen (the left
// block and the strip are hidden, the right panel is closed), and the tab bar
// still shows Bots and no Office, from their own mod.json and the choices.
test("after an update of main, the bots' and the office's buttons follow the choices with no copy of either on screen", async () => {
  const shipped = JSON.parse(await readFile(new URL("../defaults/layouts/main.json", import.meta.url), "utf8"));
  for (const mod of ["files", "changes", "bots", "office"]) {
    manifests[`/app/mods/${mod}/mod.json`] = await readFile(new URL(`../defaults/mods/${mod}/mod.json`, import.meta.url), "utf8");
  }
  // What an old .state of main says: the panel was closed, the left block hidden.
  const state: Record<string, { hidden?: boolean }> = { panel: { hidden: true }, bots: { hidden: true } };
  const merge = (node: any): any => ({ ...node, ...(state[node.id] ?? {}), ...(node.children ? { children: node.children.map(merge) } : {}) });
  const view = new Tabs();
  view.init();
  const buttons = () => {
    const root = view.render() as Element;
    return ["files", "changes", "bots-panel", "office-panel"].filter(id => root.findById(`panel-${id}`));
  };
  try {
    layoutState = merge(shipped.root ?? shipped);
    sharedState["quoterm.bots"] = { enabled: true, place: "right" };
    sharedState["quoterm.office"] = { enabled: false, place: "right" };
    buttons();
    await Bun.sleep(0);
    expect(buttons()).toEqual(["files", "changes", "bots-panel"]);
    // The defaults (nothing chosen): the bots on the left, the office on the right.
    delete sharedState["quoterm.bots"];
    delete sharedState["quoterm.office"];
    expect(buttons()).toEqual(["files", "changes", "office-panel"]);
    // The office in the strip, the bots off: neither button.
    sharedState["quoterm.office"] = { place: "bottom" };
    sharedState["quoterm.bots"] = { enabled: false };
    expect(buttons()).toEqual(["files", "changes"]);
  } finally {
    delete sharedState["quoterm.bots"];
    delete sharedState["quoterm.office"];
    layoutState = null;
  }
});

// QUOTERM: a mod.json is read where the mod lives: the app's screens in frame/.
test("a frame screen in the right panel is named from frame/<name>/mod.json", async () => {
  manifests["/app/frame/notes/mod.json"] = JSON.stringify({ title: "Frame notes" });
  const view = new Tabs();
  view.init();
  try {
    layoutState = { id: "root", children: [{ id: "panel", hidden: true, children: [{ id: "panel-body", active: "n", children: [{ id: "n", type: "block", content: { mod: "frame-notes" } }] }] }] };
    view.render();
    await Bun.sleep(0);
    expect((view.render() as Element).findById("panel-n")!.nodes.at(-1)).toBe("Frame notes");
  } finally {
    layoutState = null;
  }
});

test("the tab bar names no panel mod and reads no mod's settings", () => {
  for (const name of ["office", "bots", "files", "changes", "quoterm."]) expect(source).not.toContain(name);
});
