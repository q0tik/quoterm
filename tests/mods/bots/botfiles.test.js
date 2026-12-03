// lib/botfiles.js: a bot's folder as the bots plan freezes it (§11.1), and the
// command the app builds for the core. Real files in a temporary folder.
import "./stubs/hooks.mjs";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, readlinkSync, writeFileSync, existsSync, lstatSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { host, resetHost } from "./stubs/host.mjs";

const bf = await import("../../../defaults/mods/bots/lib/botfiles.js");
const convCore = await import("../../../defaults/mods/bots/conversations/core.js");

let home;
beforeEach(() => {
  resetHost();
  home = mkdtempSync(join(tmpdir(), "bots-files-"));
  Object.assign(host, { home, appHome: join(home, ".config/quoterm"), env: { XDG_CONFIG_HOME: "" } });
  mkdirSync(host.appHome, { recursive: true });
  bf.resetRoot();
});

const BOT = `---
name: [CTO] Колямба
description: Технический директор: ведёт задачи Quoterm.
command: env CLAUDE_CONFIG_DIR=/Users/me/.local/share/quoterm/accounts/claude/work claude --model sonnet --permission-mode auto
agent: claude
model: sonnet
permissions: auto
account: claude-work
x-later: kept
---
Ты — бот [CTO] Колямба. Кто ты и как работаешь — в SOUL.md, память — в MEMORY.md.
`;

test("bot.md parses as the template header (values after the first colon) and its body", () => {
  const b = bf.parseBotMd(BOT);
  assert.equal(b.error, null);
  assert.equal(b.fields.name, "[CTO] Колямба");
  assert.equal(b.fields.description, "Технический директор: ведёт задачи Quoterm.", "only the first colon splits");
  assert.equal(b.fields["x-later"], "kept");
  assert.equal(b.body, "Ты — бот [CTO] Колямба. Кто ты и как работаешь — в SOUL.md, память — в MEMORY.md.");
});

test("a bot.md the core would refuse says why", () => {
  assert.match(bf.parseBotMd("no header").error, /no header/);
  assert.match(bf.parseBotMd("---\nname: x\n").error, /doesn't end/);
  assert.match(bf.parseBotMd("---\ncommand: claude\n---\n").error, /no name/);
  assert.match(bf.parseBotMd("---\nname: x\n---\n").error, /no command/);
});

test("updating bot.md changes only what it's told, keeps unknown fields and the body, one line per value", () => {
  const next = bf.updateBotMd(BOT, { model: "opus", description: "two\nlines", account: "" });
  const b = bf.parseBotMd(next);
  assert.equal(b.fields.model, "opus");
  assert.equal(b.fields.description, "two lines");
  assert.equal("account" in b.fields, false, "an empty value removes the field");
  assert.equal(b.fields["x-later"], "kept");
  assert.equal(b.body, bf.parseBotMd(BOT).body);
  assert.ok(next.startsWith("---\nname: [CTO] Колямба\ndescription: two lines\ncommand: "), next);
  assert.equal(bf.updateBotMd(next, {}), next, "writing it again changes nothing");
});

test("the command: Claude with model, effort and permissions", () => {
  // Ask is said too (manual): without it the owner's own default (auto, say) would run the bot.
  assert.equal(bf.buildCommand({ agent: "claude" }), "claude --permission-mode manual");
  assert.equal(bf.buildCommand({ agent: "claude", permissions: "ask" }), "claude --permission-mode manual");
  assert.equal(bf.buildCommand({ agent: "claude", model: "haiku", effort: "high", permissions: "auto" }), "claude --permission-mode auto --model haiku --effort high");
  assert.equal(bf.buildCommand({ agent: "claude", permissions: "full" }), "claude --dangerously-skip-permissions");
});

test("the command: a Codex bot always gets --disable image_generation", () => {
  for (const permissions of ["ask", "auto", "full"]) {
    const c = bf.buildCommand({ agent: "codex", model: "gpt-5.5", permissions });
    assert.match(c, /--disable image_generation$/, c);
  }
  assert.equal(bf.buildCommand({ agent: "codex", effort: "low", permissions: "full" }),
    "codex --dangerously-bypass-approvals-and-sandbox --no-daemon -c model_reasoning_effort=low --disable image_generation");
});

test("the command: a Codex bot that asks runs read-only and asks on request (codex 0.172 has no -a untrusted)", () => {
  assert.equal(bf.buildCommand({ agent: "codex", permissions: "ask" }), "codex -a on-request -s read-only --no-daemon --disable image_generation");
  assert.equal(bf.buildCommand({ agent: "codex", permissions: "auto" }), "codex -a on-request -s workspace-write --no-daemon --disable image_generation");
});

test("the command: an account from Settings → Accounts goes in through env, as the New menu does", () => {
  const registry = { version: 1, accounts: [
    { id: "claude-work", provider: "claude", name: "Work", configDir: "/h/.local/share/quoterm/accounts/claude/work", hidden: false },
    { id: "codex-two", provider: "codex", name: "Two", configDir: "/h/.local/share/quoterm/accounts/codex/two", hidden: false }], defaults: {} };
  assert.equal(bf.buildCommand({ agent: "claude", account: "claude-work", model: "sonnet" }, registry, "/h"),
    "env CLAUDE_CONFIG_DIR=/h/.local/share/quoterm/accounts/claude/work claude --permission-mode manual --model sonnet");
  assert.equal(bf.buildCommand({ agent: "codex", account: "codex-two" }, registry, "/h"),
    "env CODEX_HOME=/h/.local/share/quoterm/accounts/codex/two codex -a on-request -s read-only --no-daemon --disable image_generation");
  assert.equal(bf.buildCommand({ agent: "claude", account: "claude" }, registry, "/h"), "claude --permission-mode manual", "the CLI's own login: no env");
  assert.equal(bf.buildCommand({ agent: "claude", account: "gone" }, registry, "/h"), "claude --permission-mode manual", "an account that went away: no env");
});

test("the command: Antigravity, Pi, and Other as typed; odd words are quoted for sh", () => {
  assert.equal(bf.buildCommand({ agent: "agy", model: "gemini 3", permissions: "auto" }), "agy --mode auto --model 'gemini 3'");
  assert.equal(bf.buildCommand({ agent: "pi", model: "x" }), "pi --model x");
  assert.equal(bf.buildCommand({ agent: "other", custom: "my-agent --x 'a b'" }), "my-agent --x 'a b'");
  assert.equal(bf.shQuote("it's"), `'it'\\''s'`);
});

test("settings round-trip: bot.md fields → the screen's settings → fields with the built command", () => {
  const s = bf.settingsOf(bf.parseBotMd(BOT).fields);
  assert.deepEqual({ agent: s.agent, model: s.model, permissions: s.permissions, account: s.account }, { agent: "claude", model: "sonnet", permissions: "auto", account: "claude-work" });
  const f = bf.fieldsFor({ ...s, agent: "codex", account: "" }, null, "/h");
  assert.equal(f.command, "codex -a on-request -s workspace-write --no-daemon -m sonnet --disable image_generation");
  assert.equal(f.account, "");
  assert.equal(bf.settingsOf({ command: "x" }).agent, "other", "a hand-written bot without agent is Other");
});

test("the bots' folder is the core's: $XDG_CONFIG_HOME/quoterm-core/bots, else ~/.config", async () => {
  assert.equal(await bf.botsRoot(), join(home, ".config/quoterm-core/bots"));
  bf.resetRoot();
  host.env.XDG_CONFIG_HOME = join(home, "xdg");
  assert.equal(await bf.botsRoot(), join(home, "xdg/quoterm-core/bots"));
});

test("a core from before the rename (`hc …`) keeps its bots in herdr-core/bots", async () => {
  bf.resetRoot();
  convCore.forgetCli();
  host.coreVersion = "hc 0.1.22-qt.6";
  assert.equal(await bf.botsRoot(), join(home, ".config/herdr-core/bots"));
  assert.equal(convCore.cli(), "hc");
  bf.resetRoot();
  convCore.forgetCli();
  host.coreVersion = "qc 0.1.22-qt.7";
  assert.equal(await bf.botsRoot(), join(home, ".config/quoterm-core/bots"));
  bf.resetRoot();
});

test("a new bot's folder: bot.md, SOUL, MEMORY, AGENTS.md from the body, and the links of §11.1", async () => {
  const root = await bf.botsRoot();
  const dir = await bf.createBot(root, "cto", { name: "[CTO] Колямба", command: "claude", agent: "claude" });
  assert.equal(dir, join(root, "cto"));
  const b = await bf.readBot(root, "cto");
  assert.equal(b.error, null);
  assert.equal(b.fields.name, "[CTO] Колямба");
  assert.ok(b.soul.startsWith("# [CTO]"));
  assert.match(readFileSync(join(dir, "AGENTS.md"), "utf8"), /You are the bot \[CTO\] Колямба[\s\S]*SOUL\.md[\s\S]*MEMORY\.md/);
  assert.equal(readlinkSync(join(dir, "CLAUDE.md")), "AGENTS.md");
  assert.equal(readlinkSync(join(dir, ".claude/skills")), "../.agents/skills");
  assert.equal(readlinkSync(join(dir, ".mcp.json")), ".agents/mcp.json");
  assert.deepEqual(JSON.parse(readFileSync(join(dir, ".agents/mcp.json"), "utf8")), { mcpServers: {} });
  for (const d of ["memory", "routines", "avatars", ".agents/skills"]) assert.ok(lstatSync(join(dir, d)).isDirectory(), d);
  await assert.rejects(bf.createBot(root, "cto", { name: "x", command: "y" }), /already a bot cto/);
  await assert.rejects(bf.createBot(root, "Bad Id", { name: "x", command: "y" }), /id is 1-32/);
});

test("saving bot.md refuses a stale copy and rewrites AGENTS.md from the new body", async () => {
  const root = await bf.botsRoot();
  const dir = await bf.createBot(root, "qa", { name: "QA", command: "claude" });
  const old = readFileSync(join(dir, "bot.md"), "utf8");
  const next = bf.updateBotMd(old, { model: "haiku" }, "New opening.");
  await bf.saveBotMd(dir, next, old);
  assert.equal(readFileSync(join(dir, "bot.md"), "utf8"), next);
  assert.match(readFileSync(join(dir, "AGENTS.md"), "utf8"), /New opening\./);
  await assert.rejects(bf.saveBotMd(dir, old, old), /stale/, "someone changed it meanwhile");
  writeFileSync(join(dir, "CLAUDE.md.keep"), "x");
  await bf.links(dir);
  assert.equal(readlinkSync(join(dir, "CLAUDE.md")), "AGENTS.md", "links are made once, never replaced");
});

test("the bots on disk: a folder with bot.md each, errors shown, avatars with a change stamp", async () => {
  const root = await bf.botsRoot();
  await bf.createBot(root, "cto", { name: "CTO", command: "claude", description: "Ведёт задачи" });
  mkdirSync(join(root, "broken"), { recursive: true });
  writeFileSync(join(root, "broken/bot.md"), "---\nname: Broken\n---\n");
  mkdirSync(join(root, "empty"), { recursive: true });
  mkdirSync(join(root, "Not-An-Id"), { recursive: true });
  writeFileSync(join(root, "Not-An-Id/bot.md"), BOT);
  writeFileSync(join(root, "cto/avatar.png"), "png");
  const list = await bf.listFolders(root);
  assert.deepEqual(list.map((b) => [b.id, b.name, b.error]), [["broken", "Broken", "bot.md has no command"], ["cto", "CTO", null]]);
  assert.equal(list[1].description, "Ведёт задачи");
  assert.equal(list[1].avatar.path, join(root, "cto/avatar.png"));
  assert.match(list[1].avatar.stamp, /^\d+-3$/);
  assert.equal(list[0].avatar, null);
  assert.deepEqual(await bf.listFolders(join(home, "nowhere")), [], "no bots folder yet: no bots");
});

test("the avatar shows as a copy in the app's folder (a link out isn't drawn), renamed when the picture changes", async () => {
  const root = await bf.botsRoot();
  await bf.createBot(root, "cto", { name: "CTO", command: "claude" });
  writeFileSync(join(root, "cto/avatar.png"), "png");
  const rel = await bf.avatarAsset("cto", { path: join(root, "cto/avatar.png"), stamp: "100-3" });
  assert.equal(rel, ".bots/avatars/cto-100-3.png");
  assert.equal(readFileSync(join(host.appHome, rel), "utf8"), "png");
  assert.ok(lstatSync(join(host.appHome, rel)).isFile(), "a copy, not a link");
  const next = await bf.avatarAsset("cto", { path: join(root, "cto/avatar.png"), stamp: "200-3" });
  assert.equal(next, ".bots/avatars/cto-200-3.png");
  assert.equal(existsSync(join(host.appHome, rel)), false, "the old link goes");
  assert.equal(await bf.avatarAsset("cto", null), null);
});

test("initials skip a [ROLE] prefix", () => {
  assert.equal(bf.initials("[CTO] Колямба"), "КО");
  assert.equal(bf.initials("Red Fox"), "RF");
  assert.equal(bf.initials(""), "?");
});

test("readBot refuses an id that would leave the bots' folder", async () => {
  const root = await bf.botsRoot();
  mkdirSync(join(home, ".config/quoterm-core"), { recursive: true });
  writeFileSync(join(home, ".config/quoterm-core/bot.md"), "---\nname: outside\ncommand: x\n---\n");
  for (const id of ["..", "../bots", "a/b", "../../.ssh", "UP"]) await assert.rejects(bf.readBot(root, id), /not a bot id/, id);
});

test("a new avatar clears only this bot's earlier pictures, not those of a bot whose id starts the same", async () => {
  const root = await bf.botsRoot();
  for (const id of ["cto", "cto-2"]) {
    await bf.createBot(root, id, { name: id, command: "claude" });
    writeFileSync(join(root, id, "avatar.png"), id);
  }
  await bf.avatarAsset("cto-2", { path: join(root, "cto-2/avatar.png"), stamp: "5-5" });
  await bf.avatarAsset("cto", { path: join(root, "cto/avatar.png"), stamp: "1-3" });
  await bf.avatarAsset("cto", { path: join(root, "cto/avatar.png"), stamp: "2-3" });
  assert.ok(existsSync(join(host.appHome, ".bots/avatars/cto-2-5-5.png")), "cto-2's picture stays");
  assert.ok(!existsSync(join(host.appHome, ".bots/avatars/cto-1-3.png")), "cto's old one goes");
  assert.ok(existsSync(join(host.appHome, ".bots/avatars/cto-2-3.png")));
});

test("coreBots: hc bots --json's list; null from a core without it (an old CLI or an unknown method)", async () => {
  const answers = {
    ok: { code: 0, stdout: JSON.stringify({ bots: [{ id: "cto" }] }), stderr: "" },
    cli: { code: 2, stdout: "", stderr: "error: unrecognized subcommand 'bots'\n" },
    rpc: { code: 1, stdout: "", stderr: JSON.stringify({ error: { kind: "unknown_method", message: "unknown method \"bots.list\"" } }) },
    down: { code: 1, stdout: "", stderr: "error: no core running\n" },
  };
  const calls = [];
  for (const [name, r] of Object.entries(answers)) {
    const got = await bf.coreBots(async (args) => { calls.push(args.join(" ")); return r; });
    assert.deepEqual(got, name === "ok" ? [{ id: "cto" }] : null, name);
  }
  assert.deepEqual([...new Set(calls)], ["bots --json"]);
});

// ---------------------------------------------------------------- Settings → Agents (launchArgv)

test("permissions: a bot set to Settings takes Settings → Agents' mode (full access by default); its own mode wins", () => {
  assert.equal(bf.buildCommand({ agent: "claude", permissions: "inherit" }), "claude --dangerously-skip-permissions", "nothing set: full access");
  host.settings = { agents: { permissions: "ask" } };
  assert.equal(bf.buildCommand({ agent: "claude", permissions: "inherit" }), "claude --permission-mode manual");
  host.settings = { agents: { permissions: "ask", codex: { permissions: "auto" } } };
  assert.equal(bf.buildCommand({ agent: "codex", permissions: "inherit" }), "codex -a on-request -s workspace-write --no-daemon --disable image_generation", "the agent's own mode over all agents'");
  host.settings = { agents: { permissions: "full-access" } };
  assert.equal(bf.buildCommand({ agent: "claude", permissions: "ask" }), "claude --permission-mode manual", "the bot's own ask is never widened");
  assert.equal(bf.buildCommand({ agent: "claude", permissions: "accept-edits" }), "claude --permission-mode acceptEdits");
  assert.equal(bf.buildCommand({ agent: "agy", permissions: "full" }), "agy --dangerously-skip-permissions");
  assert.deepEqual(host.launches.map(([, mode]) => mode), [null, null, null, "ask", "accept-edits", "full-access"]);
  assert.equal(bf.buildCommand({ agent: "pi", permissions: "full" }), "pi", "Pi has no modes");
  assert.equal(host.launches.at(-1)[1], null);
});

const inheriting = (command, more = "") => `---\nname: Bot\ncommand: ${command}\nagent: claude\npermissions: inherit\n${more}---\nHello.\n`;

test("an inheriting bot's command follows the settings; own modes, other programs and Other bots stay", () => {
  host.settings = { agents: { permissions: "ask" } };
  const next = bf.inheritedUpdate(inheriting("claude --dangerously-skip-permissions --model haiku", "model: haiku\n"));
  assert.equal(bf.parseBotMd(next).fields.command, "claude --permission-mode manual --model haiku");
  assert.equal(bf.parseBotMd(next).body, "Hello.");
  assert.equal(bf.inheritedUpdate(next), null, "already in step: nothing to write");
  assert.equal(bf.inheritedUpdate(inheriting("my-wrapper claude")), null, "a hand-made command is left alone");
  assert.equal(bf.inheritedUpdate(inheriting("claude").replace("permissions: inherit", "permissions: full")), null, "its own mode");
  assert.equal(bf.inheritedUpdate(inheriting("claude").replace("agent: claude", "agent: other")), null, "Other");
  const withAccount = bf.inheritedUpdate(inheriting("env CLAUDE_CONFIG_DIR=/h/w claude --dangerously-skip-permissions", "account: claude-w\n"));
  assert.equal(bf.parseBotMd(withAccount).fields.command, "env CLAUDE_CONFIG_DIR=/h/w claude --permission-mode manual");
  assert.equal(bf.programOf("env A=1 B=2 /usr/bin/claude -x"), "claude");
});

test("every bot that follows Settings gets its agent's qc skill once, its own mode kept", () => {
  // launchSkill as the app's: Claude gets the kit's plugin folder through env, once.
  host.skill = (argv) => (argv.some((w) => w.startsWith("CLAUDE_CODE_PLUGIN_DIRS=")) || bf.programOf(argv.join(" ")) !== "claude"
    ? argv
    : ["env", "CLAUDE_CODE_PLUGIN_DIRS=/q/qc-skill/claude", ...(argv[0] === "env" ? argv.slice(1) : argv)]);
  host.settings = {};
  const own = inheriting("claude --permission-mode manual --model haiku").replace("permissions: inherit", "permissions: ask");
  const next = bf.inheritedUpdate(own);
  assert.equal(bf.parseBotMd(next).fields.command, "env CLAUDE_CODE_PLUGIN_DIRS=/q/qc-skill/claude claude --permission-mode manual --model haiku", "its own mode stays");
  assert.equal(bf.inheritedUpdate(next), null, "has it: nothing to write");
  const inherit = bf.inheritedUpdate(inheriting("env CLAUDE_CONFIG_DIR=/h/w claude --permission-mode manual"));
  assert.equal(bf.parseBotMd(inherit).fields.command, "env CLAUDE_CODE_PLUGIN_DIRS=/q/qc-skill/claude CLAUDE_CONFIG_DIR=/h/w claude --dangerously-skip-permissions");
  assert.equal(bf.inheritedUpdate(inheriting("claude $(cat flags)")), null, "the person's own command stays");
  assert.equal(bf.inheritedUpdate(inheriting("pi").replace("agent: claude", "agent: pi")), null, "Pi follows nothing");
  host.skill = null;
});

test("following Settings swaps only the permission flags: the rest of a bot's command stays (review #46 round 1)", () => {
  host.settings = { agents: { permissions: "ask" } };
  const own = "claude --dangerously-skip-permissions --mcp-config /x --append-system-prompt-file soul.md";
  assert.equal(bf.parseBotMd(bf.inheritedUpdate(inheriting(own))).fields.command, "claude --permission-mode manual --mcp-config /x --append-system-prompt-file soul.md");
  const codex = `---\nname: C\ncommand: codex -a on-request -s read-only --no-daemon -m o3 --disable image_generation\nagent: codex\npermissions: inherit\n---\n`;
  host.settings = {};
  assert.equal(bf.parseBotMd(bf.inheritedUpdate(codex)).fields.command, "codex --dangerously-bypass-approvals-and-sandbox --no-daemon -m o3 --disable image_generation");
  // Quoted words keep their meaning; more than words is the person's own and stays.
  const quoted = bf.inheritedUpdate(inheriting(`env 'K=a b' claude --permission-mode manual --append-system-prompt 'be brief'`));
  assert.equal(bf.parseBotMd(quoted).fields.command, "env 'K=a b' claude --dangerously-skip-permissions --append-system-prompt 'be brief'");
  assert.equal(bf.programOf("env 'K=a b' claude -x"), "claude");
  for (const cmd of ["claude $(cat flags)", "claude --x | tee log", "claude ~/x", "claude 'unclosed", 'claude "$HOME"']) {
    assert.equal(bf.shellWords(cmd), null, cmd);
    assert.equal(bf.inheritedUpdate(inheriting(cmd)), null, cmd);
    assert.equal(bf.followsSettings({ agent: "claude", command: cmd }), false, cmd);
  }
  assert.deepEqual(bf.shellWords(`a "b \\"c\\"" 'd e' f\\ g`), ["a", 'b "c"', "d e", "f g"]);
});

test("syncInherited rewrites only the inheriting bots' bot.md, and AGENTS.md stays in step", async () => {
  const root = join(home, "bots");
  const make = (id, text) => { mkdirSync(join(root, id), { recursive: true }); writeFileSync(join(root, id, "bot.md"), text); };
  make("follow", inheriting("claude --dangerously-skip-permissions"));
  make("own", inheriting("claude --permission-mode manual").replace("permissions: inherit", "permissions: ask"));
  make("custom", inheriting("my-wrapper --x"));
  host.settings = {};
  assert.deepEqual(await bf.syncInherited(root), { changed: [], failed: 0 }, "in step with full access");
  host.settings = { agents: { claude: { permissions: "auto" } } };
  assert.deepEqual(await bf.syncInherited(root), { changed: ["follow"], failed: 0 });
  const read = (id) => bf.parseBotMd(readFileSync(join(root, id, "bot.md"), "utf8")).fields.command;
  assert.equal(read("follow"), "claude --permission-mode auto");
  assert.equal(read("own"), "claude --permission-mode manual");
  assert.equal(read("custom"), "my-wrapper --x");
  assert.match(readFileSync(join(root, "follow", "AGENTS.md"), "utf8"), /Hello\./);
});

test("the bots panel follows Settings → Agents, and tries again after a write that lost to someone else's", async () => {
  const { default: Bots } = await import("../../../defaults/mods/bots/main.js");
  const root = join(home, "bots");
  mkdirSync(join(root, "follow"), { recursive: true });
  const file = join(root, "follow", "bot.md");
  writeFileSync(file, inheriting("claude --dangerously-skip-permissions"));
  const panel = new Bots();
  panel.folders = [{ id: "follow", dir: join(root, "follow") }];
  host.settings = {};
  await panel.followLaunch(root);
  assert.equal(panel.followLaunch(root), null, "nothing changed: no work");
  host.settings = { agents: { permissions: "ask" } };
  // Someone writes bot.md just before the panel does: its write loses.
  host.beforeWrite = (path) => { if (path === file) { host.beforeWrite = null; writeFileSync(file, readFileSync(file, "utf8").replace("Hello.", "Hi.")); } };
  await panel.followLaunch(root);
  assert.match(readFileSync(file, "utf8"), /--dangerously-skip-permissions/, "the lost write changed nothing");
  const again = panel.followLaunch(root);
  assert.ok(again, "the next look tries again");
  await again;
  assert.equal(bf.parseBotMd(readFileSync(file, "utf8")).fields.command, "claude --permission-mode manual");
  assert.equal(bf.parseBotMd(readFileSync(file, "utf8")).body, "Hi.");
});
