// A1, part 2: New bot, skills, MCP, notifications and pause (plan §4.2, §11.1).
// Real bot folders in a temporary home; the card's tabs driven by their handlers.
import "./stubs/hooks.mjs";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, readlinkSync, existsSync, lstatSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { byId, draw, fakeCx, finish, host, nodeOf, resetHost, texts } from "./stubs/host.mjs";

const bf = await import("../../../defaults/mods/bots/lib/botfiles.js");
const ex = await import("../../../defaults/mods/bots/lib/extras.js");
const { openDirect } = await import("../../../defaults/mods/bots/lib/open.js");
const { listBots } = await import("../../../defaults/mods/bots/lib/model.js");
const { default: Bots } = await import("../../../defaults/mods/bots/main.js");

let home, root;
beforeEach(async () => {
  resetHost();
  home = mkdtempSync(join(tmpdir(), "bots-extras-"));
  Object.assign(host, { home, appHome: join(home, ".config/quoterm"), env: { XDG_CONFIG_HOME: "" } });
  mkdirSync(host.appHome, { recursive: true });
  bf.resetRoot();
  root = await bf.botsRoot();
  await bf.createBot(root, "cto", { name: "[CTO] Колямба", command: "claude", agent: "claude" });
});

async function view(props) {
  host.props = { overlay: "o1", ...props };
  const v = new Bots();
  const cx = fakeCx();
  v.init(host.props, cx);
  // The panel watches its folder for good: its work isn't waited for.
  if (props.place) cx.pending.length = 0;
  else await finish(cx);
  return { v, cx, tree: () => nodeOf(draw(v, cx)) };
}
const click = async (node) => { const cx = fakeCx(); node.handlers.on_click({}, cx); await finish(cx); };
// The card's shown tab: started (its init), ticked once (its first read) and drawn.
async function tab(id) {
  const c = await view({ bot: "cto", tab: id });
  const cx = fakeCx();
  c.v.screen.tick(cx);
  await finish(cx);
  return c;
}

// ---- pure

test("a new bot's id comes from a latin name; a Cyrillic one has none", () => {
  assert.equal(ex.idFrom("[CTO] Kolyamba"), "kolyamba");
  assert.equal(ex.idFrom("Sales Bot 2"), "sales-bot-2");
  assert.equal(ex.idFrom("[CTO] Колямба"), "");
});

test("notify: absent is all on; a list, or none", () => {
  assert.equal(ex.notifyOf({}).size, 5);
  assert.deepEqual([...ex.notifyOf({ notify: "done owed" })], ["done", "owed"]);
  assert.equal(ex.notifyOf({ notify: "none" }).size, 0);
  assert.equal(ex.notifyField(new Set(["blocked", "done", "failed", "owed", "digest"])), "");
  assert.equal(ex.notifyField(new Set()), "none");
  assert.equal(ex.notifyField(new Set(["digest", "blocked"])), "blocked digest");
  assert.equal(ex.pausedOf({ paused: "yes" }), true);
  assert.equal(ex.pausedOf({}), false);
});

test("MCP: a command line or a URL; the files each agent reads", () => {
  assert.deepEqual(ex.serverFrom("gh", `npx -y "@scope/server gh" --token-env 'A B'`), { name: "gh", command: "npx", args: ["-y", "@scope/server gh", "--token-env", "A B"] });
  assert.deepEqual(ex.serverFrom("web", "https://mcp.example.com/sse"), { name: "web", type: "http", url: "https://mcp.example.com/sse" });
  assert.throws(() => ex.serverFrom("bad name", "x"), /letters, digits/);
  assert.throws(() => ex.serverFrom("x", " "), /command or URL/);
  assert.throws(() => ex.words(`a "b`), /quote/);
  const servers = [{ name: "gh", command: "npx", args: ["-y", "x"], env: { TOKEN_FILE: "/t" } }, { name: "web", type: "http", url: "https://e" }];
  assert.deepEqual(ex.parseMcp(ex.mcpJson(servers)), servers);
  assert.equal(ex.codexToml(servers).split("\n").slice(2).join("\n"),
    '[mcp_servers.gh]\ncommand = "npx"\nargs = ["-y", "x"]\nenv = { TOKEN_FILE = "/t" }\n\n[mcp_servers.web]\nurl = "https://e"\n');
});

// ---- New bot

test("New bot: the form makes the folder of §11.1 and opens the new bot's card", async () => {
  host.shared["quoterm.accounts"] = { version: 1, accounts: [{ id: "claude-work", provider: "claude", name: "Work", configDir: "/x/work", hidden: false }], defaults: {} };
  const { v, tree } = await view({ new: true });
  const st = v.screen.state;
  st.inputs.name.type("[QA] Август", fakeCx());
  assert.equal(st.inputs.id.value(), "", "a Cyrillic name gives no id");
  await click(byId(tree(), "bots-new-create"));
  assert.match(st.error, /Give it an id/);
  st.inputs.id.type("qa", fakeCx());
  st.inputs.description.type("Принимает работу", fakeCx());
  await click(byId(tree(), "bots-new-agent-codex"));
  st.inputs.model.type("gpt-5.5", fakeCx());
  assert.equal(texts(byId(tree(), "bots-new-command")).join(""), "codex --no-daemon -m gpt-5.5 -a untrusted --disable image_generation");
  await click(byId(tree(), "bots-new-create"));
  assert.equal(st.error, null);
  const dir = join(root, "qa");
  const b = bf.parseBotMd(readFileSync(join(dir, "bot.md"), "utf8"));
  assert.deepEqual(b.fields, { name: "[QA] Август", description: "Принимает работу", command: "codex --no-daemon -m gpt-5.5 -a untrusted --disable image_generation", agent: "codex", model: "gpt-5.5", permissions: "ask" });
  assert.match(b.body, /You are the bot \[QA\] Август/);
  for (const f of ["SOUL.md", "MEMORY.md", "AGENTS.md", ".agents/mcp.json"]) assert.ok(existsSync(join(dir, f)), f);
  assert.equal(readlinkSync(join(dir, "CLAUDE.md")), "AGENTS.md");
  assert.deepEqual(host.closed, ["o1"], "the form closes");
  assert.deepEqual(host.overlays.at(-1).props, { bot: "qa", tab: "settings" }, "and the card opens");
  // An id that's taken is refused; a latin name gives its id; a Claude account goes in.
  const again = await view({ new: true });
  again.v.screen.state.inputs.name.type("QA", fakeCx());
  await click(byId(again.tree(), "bots-new-create"));
  assert.match(again.v.screen.state.error, /already a bot qa/);
  const third = await view({ new: true });
  third.v.screen.state.inputs.name.type("Seller", fakeCx());
  await click(byId(third.tree(), "bots-new-account-claude-work"));
  await click(byId(third.tree(), "bots-new-create"));
  assert.equal(bf.parseBotMd(readFileSync(join(root, "seller/bot.md"), "utf8")).fields.command, "env CLAUDE_CONFIG_DIR=/x/work claude --permission-mode manual");
});

test("the panel's + and the empty panel's New bot open the form; bots.new too", async () => {
  host.layout = { id: "root", children: [{ id: "sidebar", size: { px: 268 }, children: [{ id: "sidebar-lists", children: [{ id: "bots" }, { id: "spaces" }] }] }] };
  const p = await view({ place: "left" });
  await click(byId(p.tree(), "bots-empty-new"));
  assert.equal(host.overlays.at(-1).key, "bots-new");
  await p.v.readFolders(root);
  await click(byId(p.tree(), "bots-new"));
  assert.equal(host.overlays.at(-1).key, "bots-new");
  await p.v.command("new", fakeCx());
  assert.equal(host.overlays.at(-1).key, "bots-new");
});

// ---- skills

test("skills: listed with own/linked, turned off and on, a shared one added by a link, a linked one removed", async () => {
  const dir = join(root, "cto");
  mkdirSync(join(dir, ".agents/skills/spec"), { recursive: true });
  writeFileSync(join(dir, ".agents/skills/spec/SKILL.md"), "---\nname: spec\ndescription: Writes specs.\n---\nbody\n");
  mkdirSync(join(home, ".agents/skills/beads"), { recursive: true });
  writeFileSync(join(home, ".agents/skills/beads/SKILL.md"), "# Beads\nTracks issues.\n");
  mkdirSync(join(home, "elsewhere/review"), { recursive: true });
  writeFileSync(join(home, "elsewhere/review/SKILL.md"), "---\ndescription: Reviews.\n---\n");
  mkdirSync(join(home, "not-a-skill"), { recursive: true });
  const { tree } = await tab("skills");
  let t = tree();
  assert.ok(texts(byId(t, "bot-skills-spec")).includes("Writes specs."));
  assert.ok(texts(byId(t, "bot-skills-spec")).includes("own"));
  assert.ok(byId(t, "bot-skills-add-beads"), "the owner's shared skill is offered");
  // Off and on again.
  await click(byId(t, "bot-skills-spec-on"));
  assert.ok(existsSync(join(dir, ".agents/skills-off/spec/SKILL.md")) && !existsSync(join(dir, ".agents/skills/spec")));
  await click(byId(tree(), "bot-skills-spec-on"));
  assert.ok(existsSync(join(dir, ".agents/skills/spec/SKILL.md")));
  // A shared one: a link, not a copy.
  await click(byId(tree(), "bot-skills-add-beads"));
  assert.equal(readlinkSync(join(dir, ".agents/skills/beads")), join(home, ".agents/skills/beads"));
  t = tree();
  assert.ok(texts(byId(t, "bot-skills-beads")).includes("linked"));
  assert.equal(byId(t, "bot-skills-add-beads"), null, "offered no more");
  assert.ok(existsSync(join(dir, ".claude/skills/beads/SKILL.md")), "Claude sees it through .claude/skills");
  // From a folder the person picks; one without SKILL.md is refused.
  host.picked = join(home, "not-a-skill");
  await click(byId(tree(), "bot-skills-add-folder"));
  assert.match(texts(byId(tree(), "bot-skills-error")).join(""), /has no SKILL.md/);
  host.picked = join(home, "elsewhere/review");
  await click(byId(tree(), "bot-skills-add-folder"));
  assert.equal(readlinkSync(join(dir, ".agents/skills/review")), join(home, "elsewhere/review"));
  assert.equal(byId(tree(), "bot-skills-error"), null);
  // Removing a linked one drops the link only; the bot's own has no Remove.
  await click(byId(tree(), "bot-skills-review-remove"));
  assert.ok(!existsSync(join(dir, ".agents/skills/review")) && existsSync(join(home, "elsewhere/review/SKILL.md")));
  assert.equal(byId(tree(), "bot-skills-spec-remove"), null);
});

// ---- MCP

test("MCP: a server added and removed; mcp.json, .codex/config.toml and .agents/mcp_config.json follow", async () => {
  const dir = join(root, "cto");
  const { v, tree } = await tab("skills");
  const st = v.screen.ctxs.get("skills").state;
  st.name.type("github", fakeCx());
  st.line.type("npx -y @modelcontextprotocol/server-github", fakeCx());
  await click(byId(tree(), "bot-mcp-add"));
  const json = JSON.parse(readFileSync(join(dir, ".agents/mcp.json"), "utf8"));
  assert.deepEqual(json, { mcpServers: { github: { command: "npx", args: ["-y", "@modelcontextprotocol/server-github"] } } });
  assert.match(readFileSync(join(dir, ".codex/config.toml"), "utf8"), /\[mcp_servers\.github\]\ncommand = "npx"/);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, ".agents/mcp_config.json"), "utf8")), json);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, ".mcp.json"), "utf8")), json, "Claude's .mcp.json is the same file");
  assert.ok(lstatSync(join(dir, ".mcp.json")).isSymbolicLink());
  assert.ok(texts(byId(tree(), "bot-mcp-github")).some((w) => w.includes("server-github")));
  st.name.type("github", fakeCx());
  st.line.type("https://x", fakeCx());
  await click(byId(tree(), "bot-mcp-add"));
  assert.match(texts(byId(tree(), "bot-mcp-error")).join(""), /already a server github/);
  await click(byId(tree(), "bot-mcp-github-remove"));
  assert.deepEqual(JSON.parse(readFileSync(join(dir, ".agents/mcp.json"), "utf8")), { mcpServers: {} });
  assert.doesNotMatch(readFileSync(join(dir, ".codex/config.toml"), "utf8"), /github/);
});

test("MCP: a broken mcp.json is said, not overwritten", async () => {
  const dir = join(root, "cto");
  writeFileSync(join(dir, ".agents/mcp.json"), "{ broken");
  const { tree } = await tab("skills");
  assert.match(texts(byId(tree(), "bot-mcp-error")).join(""), /isn't valid JSON/);
  assert.equal(readFileSync(join(dir, ".agents/mcp.json"), "utf8"), "{ broken");
});

// ---- notifications and pause

test("notifications: each switch rewrites bot.md's notify: at once", async () => {
  const { v, tree } = await tab("notify");
  await click(byId(tree(), "bot-notify-done"));
  assert.equal(bf.parseBotMd(readFileSync(join(root, "cto/bot.md"), "utf8")).fields.notify, "blocked failed owed digest");
  const cx = fakeCx();
  for (let i = 0; i < 5; i += 1) v.screen.tick(cx);
  await finish(cx);
  await click(byId(tree(), "bot-notify-done"));
  assert.equal("notify" in bf.parseBotMd(readFileSync(join(root, "cto/bot.md"), "utf8")).fields, false, "all on again: the field goes");
});

test("pause: paused: yes in bot.md; the card and the panel say so, and Open refuses", async () => {
  const { v, tree } = await tab("notify");
  await click(byId(tree(), "bot-notify-paused"));
  const text = readFileSync(join(root, "cto/bot.md"), "utf8");
  assert.equal(bf.parseBotMd(text).fields.paused, "yes");
  const cx = fakeCx();
  for (let i = 0; i < 5; i += 1) v.screen.tick(cx);
  await finish(cx);
  const t = tree();
  assert.ok(texts(t).includes("paused"));
  assert.equal(byId(t, "bot-card-open").handlers.on_click, undefined, "Open is off");
  const bot = await bf.readBot(root, "cto");
  await assert.rejects(openDirect(bot, {}), /paused/);
  assert.deepEqual(host.hcs, [], "nothing started");
  const folders = await bf.listFolders(root);
  assert.equal(folders[0].paused, true);
  assert.equal(listBots([], [], null, folders)[0].paused, true);
  // And back.
  await click(byId(tree(), "bot-notify-paused"));
  assert.equal("paused" in bf.parseBotMd(readFileSync(join(root, "cto/bot.md"), "utf8")).fields, false);
});

test("a stale bot.md isn't overwritten by a switch", async () => {
  const { tree } = await tab("notify");
  writeFileSync(join(root, "cto/bot.md"), readFileSync(join(root, "cto/bot.md"), "utf8").replace("name: [CTO] Колямба", "name: CTO"));
  await click(byId(tree(), "bot-notify-paused"));
  assert.match(texts(byId(tree(), "bot-notify-error")).join(""), /stale/);
  assert.equal("paused" in bf.parseBotMd(readFileSync(join(root, "cto/bot.md"), "utf8")).fields, false);
});

test("the bot's own skill is never deleted: only a link is removed", async () => {
  const dir = join(root, "cto");
  mkdirSync(join(dir, ".agents/skills/spec"), { recursive: true });
  writeFileSync(join(dir, ".agents/skills/spec/SKILL.md"), "# spec\n");
  await assert.rejects(ex.unlinkSkill(dir, "spec", true), /only a linked skill/);
  assert.ok(existsSync(join(dir, ".agents/skills/spec/SKILL.md")));
});

test("MCP: an mcp.json changed by hand since it was read isn't overwritten", async () => {
  const dir = join(root, "cto");
  const { v, tree } = await tab("skills");
  writeFileSync(join(dir, ".agents/mcp.json"), '{"mcpServers": {"mine": {"command": "x"}}}\n');
  const st = v.screen.ctxs.get("skills").state;
  st.name.type("github", fakeCx());
  st.line.type("npx gh", fakeCx());
  await click(byId(tree(), "bot-mcp-add"));
  assert.match(texts(byId(tree(), "bot-mcp-error")).join(""), /stale/);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, ".agents/mcp.json"), "utf8")), { mcpServers: { mine: { command: "x" } } });
  assert.ok(byId(tree(), "bot-mcp-mine"), "and now shows the hand-made one");
});

test("a tab's first read doesn't wait for a visible window: its first tick comes with init", async () => {
  host.window.visible = false;
  const { tree } = await view({ bot: "cto", tab: "skills" });
  assert.ok(byId(tree(), "bot-skills"), "loaded without a visible window");
});
