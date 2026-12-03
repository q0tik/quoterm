// QUOTERM: Settings → Agents. How agents started from Quoterm start: a
// permission mode for all agents (Orca's: Each agent's own, Ask for approval,
// Accept edits, Approve for me, Full access), each agent's own mode,
// arguments and environment, and arguments for any command. The page writes
// settings.json (`agents`, `commands`); the app adds them to every program it
// starts from a command (src/launch.rs): new tabs, the New menu, worktrees,
// `herdr-app do tab.new --argv`, and the bots set to Settings (their command
// is rebuilt by the bots panel) with their routines. Each agent's flags per
// mode are programs.json's `permissions` (`knownAgents()` lists them); the
// line under an agent is `launchArgv()` itself, so it shows exactly what runs.

import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { knownAgents, launchArgv } from "herdr";

export const MODES = [
  ["own", "Each agent's own"],
  ["ask", "Ask for approval"],
  ["accept-edits", "Accept edits"],
  ["auto", "Approve for me"],
  ["full-access", "Full access"],
];
const ABOUT = {
  own: "Adds no permission flag: each agent's own config decides.",
  ask: "Asks before edits and commands its settings don't allow.",
  "accept-edits": "Approves file edits and file commands; asks for the rest (Claude).",
  auto: "Reviews approval requests for you; agents without such a mode keep their own.",
  "full-access": "No questions and no sandbox (YOLO): runs every edit and command. Quoterm's default.",
};
/** What agents use when settings.json says nothing (src/launch.rs DEFAULT_MODE). */
export const DEFAULT_MODE = "full-access";

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** `NAME=value NAME2=value` as an object; words that aren't assignments are left out. */
export function parseEnv(text) {
  const env = {};
  for (const w of String(text ?? "").trim().split(/\s+/)) {
    const eq = w.indexOf("=");
    if (eq > 0 && NAME.test(w.slice(0, eq))) env[w.slice(0, eq)] = w.slice(eq + 1);
  }
  return env;
}
export const envText = (env) => Object.entries(isObject(env) ? env : {}).map(([k, v]) => `${k}=${v}`).join(" ");

/** settings.json's `agents` with one change: `set(agents)` edits a copy; empty parts are removed. */
export function editAgents(person, change) {
  const agents = isObject(person.agents) ? { ...person.agents } : {};
  change(agents);
  for (const [k, v] of Object.entries(agents)) {
    if (k === "permissions") continue;
    if (!isObject(v)) continue;
    const a = { ...v };
    if (!a.permissions) delete a.permissions;
    if (!String(a.args ?? "").trim()) delete a.args;
    if (!isObject(a.env) || !Object.keys(a.env).length) delete a.env;
    if (Object.keys(a).length) agents[k] = a;
    else delete agents[k];
  }
  if (Object.keys(agents).length) person.agents = agents;
  else delete person.agents;
}

/** The mode all agents use, and an agent's own (or null: it follows all agents'). */
export const allMode = (person) => (MODES.some(([m]) => m === person.agents?.permissions) ? person.agents.permissions : DEFAULT_MODE);
export const ownMode = (person, key) => {
  const m = person.agents?.[key]?.permissions;
  return MODES.some(([x]) => x === m) ? m : null;
};

class AgentsPage {
  constructor() {
    this.list = null; // knownAgents() with permission modes
    this.failed = false;
    this.all = false; // show the agents that aren't installed too
    this.editing = null; // the agent whose arguments are open
    this.inputs = null;
  }

  /** The inputs; made once, in the view's init (never in render). */
  make() {
    this.inputs = {
      args: InputState.new({ placeholder: "--model sonnet --verbose" }),
      env: InputState.new({ placeholder: "NAME=value NAME2=value" }),
      command: InputState.new({ placeholder: "command" }),
      commandArgs: InputState.new({ placeholder: "arguments, e.g. --yolo" }),
    };
  }

  load(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        // Every agent people start, by a name of its own (`agent` is other programs' too).
        this.list = (await knownAgents()).filter((a) => a.run?.length && !(a.shared ?? []).includes(a.run[0]));
      } catch {
        this.failed = true;
      }
      cx.notify();
    });
  }
}

function segmented(t, id, choices, value, onPick) {
  return h_flex()
    .p(2)
    .gap(2)
    .flex_wrap()
    .rounded(8)
    .border_1()
    .border_color(t.border)
    .bg(t.background)
    .children(
      choices.map(([v, label]) =>
        div()
          .id(`${id}-${v || "default"}`)
          .px(10)
          .py(4)
          .rounded(6)
          .text_size(12.5)
          .cursor_pointer()
          .when(value === v, (el) => el.bg(t.raised).text_color(t.foreground).border_1().border_color(t.border))
          .when(value !== v, (el) => el.text_color(t.muted).hover((s) => s.text_color(t.foreground)))
          .on_click((_e, cx) => onPick(v, cx))
          .child(label),
      ),
    );
}

const mono = (t, id, text) =>
  div().id(id).text_size(12).font_family("monospace").text_color(t.dim).line_height("17px").child(text);

const shJoin = (argv) => argv.map((w) => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(w) ? w : `'${w.replace(/'/g, `'\\''`)}'`)).join(" ");

function agentIcon(t, a) {
  if (!a.icon) return div().size(16);
  return a.tint ? svg(a.icon).size(16).flex_none().text_color(t.foreground) : image(a.icon).size(16).flex_none();
}

function agentBlock(view, page, t, a) {
  const person = view.person;
  const own = ownMode(person, a.key);
  // Permission modes only where the agent has flags for them; arguments and environment for all.
  const hasModes = Object.keys(a.permissions ?? {}).length > 0;
  const modes = [["", "Default"], ["own", "Agent's own"], ...MODES.filter(([m]) => a.permissions?.[m]).map(([m, l]) => [m, m === "ask" ? "Ask" : l])];
  const pick = (v, cx) =>
    view.change((p) => editAgents(p, (agents) => {
      agents[a.key] = { ...(isObject(agents[a.key]) ? agents[a.key] : {}), permissions: v || undefined };
    }), cx);
  const open = page.editing === a.key;
  const mine = isObject(person.agents?.[a.key]) ? person.agents[a.key] : {};
  const extras = [mine.args ? `arguments ${mine.args}` : "", envText(mine.env) ? `environment ${envText(mine.env)}` : ""].filter(Boolean).join(" · ");
  let starts;
  try { starts = shJoin(launchArgv(a.run)); } catch { starts = a.run.join(" "); }
  return v_flex()
    .id(`st-agent-${a.key}`)
    .w_full()
    .gap(8)
    .py(12)
    .border_b(1)
    .border_color(t.border)
    .child(
      h_flex()
        .gap(10)
        .items_center()
        .child(agentIcon(t, a))
        .child(div().text_size(14).text_color(t.foreground).child(a.name))
        .child(div().text_size(12).text_color(t.dim).child(a.installed ? a.run[0] : `${a.run[0]} · not installed`))
        .child(div().flex_1())
        .child(view.button(t, `st-agent-${a.key}-edit`, open ? "Close" : "Arguments…", (_e, cx) => {
          if (open) page.editing = null;
          else {
            page.editing = a.key;
            page.inputs.args.set_value(String(mine.args ?? ""));
            page.inputs.env.set_value(envText(mine.env));
          }
          cx.notify();
        })),
    )
    .when(hasModes, (el) => el.child(segmented(t, `st-agent-${a.key}`, modes, own ?? "", pick)))
    .child(mono(t, `st-agent-${a.key}-starts`, `Starts as: ${starts}`))
    .when(Boolean(extras) && !open, (el) => el.child(div().text_size(12).text_color(t.dim).child(extras)))
    .when(open, (el) =>
      el.child(
        v_flex()
          .gap(6)
          .p(10)
          .rounded(8)
          .border_1()
          .border_color(t.border)
          .bg(t.raised)
          .child(div().text_size(12.5).text_color(t.muted).child("Arguments, added after the permission flags"))
          .child(Input.new(page.inputs.args).id(`st-agent-${a.key}-args`))
          .child(div().text_size(12.5).text_color(t.muted).child("Environment"))
          .child(Input.new(page.inputs.env).id(`st-agent-${a.key}-env`))
          .child(
            h_flex().gap(8).child(view.button(t, `st-agent-${a.key}-save`, "Save", (_e, cx) => {
              const args = page.inputs.args.value().trim();
              const env = parseEnv(page.inputs.env.value());
              page.editing = null;
              view.change((p) => editAgents(p, (agents) => {
                agents[a.key] = { ...(isObject(agents[a.key]) ? agents[a.key] : {}), args, env };
              }), cx);
            })),
          ),
      ),
    );
}

function commandsBlock(view, page, t) {
  const commands = isObject(view.person.commands) ? view.person.commands : {};
  const names = Object.keys(commands).sort();
  const setCommands = (p, change) => {
    const next = isObject(p.commands) ? { ...p.commands } : {};
    change(next);
    if (Object.keys(next).length) p.commands = next;
    else delete p.commands;
  };
  const add = (_e, cx) => {
    const name = page.inputs.command.value().trim();
    const args = page.inputs.commandArgs.value().trim();
    if (!/^[^\s/]+$/.test(name)) return;
    page.inputs.command.set_value("");
    page.inputs.commandArgs.set_value("");
    view.change((p) => setCommands(p, (c) => { if (args) c[name] = args; else delete c[name]; }), cx);
  };
  return v_flex()
    .w_full()
    .children(
      names.map((name) =>
        h_flex()
          .id(`st-command-${name}`)
          .gap(10)
          .py(8)
          .items_center()
          .border_b(1)
          .border_color(t.border)
          .child(div().w(140).flex_none().text_size(13).font_family("monospace").text_color(t.foreground).child(name))
          .child(div().flex_1().min_w(0).text_size(13).font_family("monospace").text_color(t.muted).child(String(commands[name])))
          .child(view.button(t, `st-command-${name}-edit`, "Edit", (_e, cx) => {
            page.inputs.command.set_value(name);
            page.inputs.commandArgs.set_value(String(commands[name]));
            cx.notify();
          }))
          .child(view.button(t, `st-command-${name}-remove`, "×", (_e, cx) => view.change((p) => setCommands(p, (c) => delete c[name]), cx))),
      ),
    )
    .child(
      h_flex()
        .gap(8)
        .pt(10)
        .items_center()
        .child(div().w(140).flex_none().child(Input.new(page.inputs.command).id("st-command-name")))
        .child(div().flex_1().min_w(0).child(Input.new(page.inputs.commandArgs).id("st-command-args")))
        .child(view.button(t, "st-command-add", "Add", add)),
    );
}

/** The page's state and inputs, for the settings view's init. */
export function agentsPage() {
  const page = new AgentsPage();
  page.make();
  return page;
}

export function agentsSection(view, t, cx) {
  const page = view.agentsPage;
  if (!page.list && !page.failed) page.load(cx);
  const mode = allMode(view.person);
  const list = page.list ?? [];
  const shown = list.filter((a) => page.all || a.installed || ownMode(view.person, a.key) || view.person.agents?.[a.key]);
  const hidden = list.length - shown.length;
  return v_flex()
    .w_full()
    .child(view.heading(t, "Agents"))
    .child(
      v_flex()
        .w_full()
        .gap(8)
        .py(12)
        .border_b(1)
        .border_color(t.border)
        .child(div().text_size(14).text_color(t.foreground).child("Permissions for all agents"))
        .child(div().text_size(12.5).line_height("18px").text_color(t.dim).child(
          "What agents started from Quoterm may do without asking: a new tab or the New menu, worktrees, herdr-app do tab.new, and bots set to Settings with their routines. Changes apply to the next start.",
        ))
        .child(segmented(t, "st-agents-mode", MODES, mode, (v, cx) => view.change((p) => editAgents(p, (agents) => { agents.permissions = v; }), cx)))
        .child(div().id("st-agents-mode-about").text_size(12.5).text_color(t.muted).child(ABOUT[mode])),
    )
    .child(div().pt(18).child(view.heading(t, "Any command")))
    .child(div().text_size(12.5).line_height("18px").text_color(t.dim).child(
      "Arguments added whenever Quoterm starts the command, as for agents: say codex → --search, gemini → --yolo. Leading NAME=value words set its environment.",
    ))
    .child(commandsBlock(view, page, t))
    .child(div().pt(22).child(view.heading(t, "Each agent")))
    .child(div().text_size(12.5).line_height("18px").text_color(t.dim).child(
      "Default follows the mode above. Arguments and environment are added every time Quoterm starts the agent; a command that names its own permission flag keeps it.",
    ))
    .when(!page.list && !page.failed, (el) => el.child(div().py(12).text_size(13).text_color(t.dim).child("Looking for installed agents…")))
    .when(page.failed, (el) => el.child(div().py(12).text_size(13).text_color(t.dim).child("Could not check installed agents.")))
    .children(shown.map((a) => agentBlock(view, page, t, a)))
    .when(hidden > 0 || page.all, (el) =>
      el.child(
        h_flex().pt(10).child(view.button(t, "st-agents-all", page.all ? "Only installed agents" : `Show ${hidden} more agents`, (_e, cx) => { page.all = !page.all; cx.notify(); })),
      ),
    )
    .child(div().pt(16).text_size(12.5).line_height("18px").text_color(t.dim).child(
      "A command you type in a shell inside Quoterm runs as you typed it: Quoterm doesn't change your shell.",
    ));
}
