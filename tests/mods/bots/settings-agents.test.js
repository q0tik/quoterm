// QUOTERM: Settings → Agents (defaults/frame/settings/agents.js): what each
// click writes to settings.json, and the line that shows how an agent starts
// (the host's launchArgv, here the stub's reduced copy of src/launch.rs).
import "./stubs/hooks.mjs";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { byId, fakeCx, host, nodeOf, resetHost, settle, texts } from "./stubs/host.mjs";

const page = await import("../../../defaults/frame/settings/agents.js");
const { div, h_flex } = await import("./stubs/host.mjs");

const CLAUDE = { key: "claude", name: "Claude Code", icon: "icons/claude.svg", tint: false, run: ["claude"], installed: true,
  permissions: { ask: "--permission-mode manual", "accept-edits": "--permission-mode acceptEdits", auto: "--permission-mode auto", "full-access": "--dangerously-skip-permissions" } };
const AGY = { key: "antigravity", name: "Antigravity", run: ["agy"], installed: false, permissions: { auto: "--mode auto", "full-access": "--dangerously-skip-permissions" } };
const PI = { key: "pi", name: "Pi", run: ["pi"], installed: true, permissions: {}, shared: [] };
const CURSOR = { key: "cursor", name: "Cursor", run: ["agent"], installed: true, permissions: { "full-access": "--yolo" }, shared: ["agent"] };

// The Settings window's pieces the page uses; change() edits `person` as main.js does.
function fakeView(person = {}) {
  const view = {
    person,
    agentsPage: page.agentsPage(),
    heading: (_t, text) => div().child(text),
    button: (_t, id, label, onClick) => div().id(id).on_click(onClick).child(label),
    change(edit, cx) {
      const next = JSON.parse(JSON.stringify(view.person));
      edit(next);
      view.person = next;
      host.settings = next;
      cx?.notify?.();
    },
  };
  host.settings = person;
  return view;
}

async function drawn(view) {
  const cx = fakeCx();
  page.agentsSection(view, {}, cx);
  await settle(cx);
  return () => nodeOf(page.agentsSection(view, {}, cx));
}
const click = (node, cx = fakeCx()) => node.handlers.on_click({}, cx);

beforeEach(() => {
  resetHost();
  host.known = [CLAUDE, AGY, PI, CURSOR];
});

test("all agents: full access by default; a click writes agents.permissions and the line follows", async () => {
  const view = fakeView({ zoom: 1 });
  const tree = await drawn(view);
  assert.deepEqual(texts(byId(tree(), "st-agents-mode-about")), ["No questions and no sandbox (YOLO): runs every edit and command. Quoterm's default."]);
  assert.deepEqual(texts(byId(tree(), "st-agent-claude-starts")), ["Starts as: claude --dangerously-skip-permissions"]);
  click(byId(tree(), "st-agents-mode-ask"));
  assert.deepEqual(view.person, { zoom: 1, agents: { permissions: "ask" } });
  assert.deepEqual(texts(byId(tree(), "st-agent-claude-starts")), ["Starts as: claude --permission-mode manual"]);
});

test("each agent: its modes only, Default follows all agents; Pi (no modes) gets arguments only; a shared name isn't listed", async () => {
  const view = fakeView({ agents: { permissions: "ask" } });
  const tree = await drawn(view);
  assert.ok(byId(tree(), "st-agent-pi-edit"), "Pi: arguments and environment (review #46 round 1)");
  assert.equal(byId(tree(), "st-agent-pi-default"), null, "but no permission modes");
  assert.equal(byId(tree(), "st-agent-cursor"), null, "`agent` is other programs' name too: Settings → Agents doesn't reach it");
  assert.equal(byId(tree(), "st-agent-antigravity"), null, "not installed: behind Show more");
  click(byId(tree(), "st-agents-all"));
  for (const id of ["default", "own", "auto", "full-access"]) assert.ok(byId(tree(), `st-agent-antigravity-${id}`), id);
  assert.equal(byId(tree(), "st-agent-antigravity-ask"), null, "agy has no ask flag");
  click(byId(tree(), "st-agent-claude-full-access"));
  assert.deepEqual(view.person.agents, { permissions: "ask", claude: { permissions: "full-access" } });
  click(byId(tree(), "st-agent-claude-default"));
  assert.deepEqual(view.person.agents, { permissions: "ask" }, "Default removes the agent's own");
});

test("each agent: arguments and environment are saved as agents.<key>.args and env", async () => {
  const view = fakeView({});
  const tree = await drawn(view);
  click(byId(tree(), "st-agent-claude-edit"));
  view.agentsPage.inputs.args.set_value("--model haiku --verbose");
  view.agentsPage.inputs.env.set_value("DEBUG=1 not-env X_Y=a=b");
  click(byId(tree(), "st-agent-claude-save"));
  assert.deepEqual(view.person, { agents: { claude: { args: "--model haiku --verbose", env: { DEBUG: "1", X_Y: "a=b" } } } });
  click(byId(tree(), "st-agent-claude-edit"));
  assert.equal(view.agentsPage.inputs.env.value(), "DEBUG=1 X_Y=a=b", "opens with what's saved");
  view.agentsPage.inputs.args.set_value("");
  view.agentsPage.inputs.env.set_value("");
  click(byId(tree(), "st-agent-claude-save"));
  assert.deepEqual(view.person, {}, "emptied: nothing left behind");
});

test("any command: add, edit and remove command → arguments", async () => {
  const view = fakeView({});
  const tree = await drawn(view);
  view.agentsPage.inputs.command.set_value("gemini");
  view.agentsPage.inputs.commandArgs.set_value("--yolo");
  click(byId(tree(), "st-command-add"));
  view.agentsPage.inputs.command.set_value("codex");
  view.agentsPage.inputs.commandArgs.set_value("--search");
  click(byId(tree(), "st-command-add"));
  assert.deepEqual(view.person.commands, { gemini: "--yolo", codex: "--search" });
  assert.ok(texts(tree()).includes("--yolo"));
  click(byId(tree(), "st-command-gemini-edit"));
  assert.equal(view.agentsPage.inputs.commandArgs.value(), "--yolo");
  click(byId(tree(), "st-command-gemini-remove"));
  click(byId(tree(), "st-command-codex-remove"));
  assert.deepEqual(view.person, {});
});
