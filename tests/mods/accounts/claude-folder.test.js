// QUOTERM: a new Claude account's own folder (defaults/frame/settings/accounts/
// claude-folder.sh) and the .claude.json it starts with (claude-config.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readlinkSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sharedClaudeConfig } from "../../../defaults/frame/settings/accounts/claude-config.js";

const SCRIPT = new URL("../../../defaults/frame/settings/accounts/claude-folder.sh", import.meta.url).pathname;
const SHARED = ["settings.json", "settings.local.json", "CLAUDE.md", "keybindings.json", "statusline.sh", "skills", "agents", "commands", "hooks", "plugins", "output-styles"];
const OWN = [
  ".claude.json", ".credentials.json", ".session_ingress_token", "history.jsonl", "projects", "sessions", "session-env", "transcripts", "file-history",
  "shell-snapshots", "todos", "tasks", "plans", "paste-cache", "cache", "statsig", "telemetry", "logs", "debug", "ide", "daemon", "daemon.lock",
  "stats-cache.json", "backups", "chrome", "downloads", "agent-memory-x", "state", "teams", "jobs",
];

function fakeHome() {
  const home = mkdtempSync(join(tmpdir(), "quoterm-accounts-"));
  const claude = join(home, ".claude");
  mkdirSync(claude);
  for (const name of [...SHARED, ...OWN]) {
    if (/\.(json|jsonl|md|sh|lock)$/.test(name) || name.startsWith(".")) writeFileSync(join(claude, name), "{}\n");
    else mkdirSync(join(claude, name));
  }
  return home;
}

const folderOf = (home) => join(home, ".local/share/quoterm/accounts/claude/work");
const run = (home, args) => spawnSync("sh", [SCRIPT, ...args], { env: { PATH: process.env.PATH, HOME: home }, encoding: "utf8" });

test("claude folder: private (0700), links what it shares with ~/.claude, keeps login and history its own", () => {
  const home = fakeHome();
  const folder = folderOf(home);
  const r = run(home, [folder]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(statSync(folder).mode & 0o777, 0o700);
  assert.equal(statSync(join(home, ".local/share/quoterm")).mode & 0o077, 0, "the folders above are private too");
  for (const name of SHARED) {
    assert.ok(lstatSync(join(folder, name)).isSymbolicLink(), name);
    assert.equal(readlinkSync(join(folder, name)), join(home, ".claude", name));
  }
  assert.deepEqual(readdirSync(folder).sort(), [...SHARED].sort(), "nothing private is linked");
  assert.deepEqual(r.stdout.trim().split("\n").sort(), SHARED.map((n) => `linked ${n}`).sort());
});

test("claude folder: run again → only what is missing; the account's own files are never replaced", () => {
  const home = fakeHome();
  const folder = folderOf(home);
  run(home, [folder]);
  // Claude rewrote settings.json as a file of the account's own; a new skill folder appeared.
  spawnSync("rm", [join(folder, "settings.json")]);
  writeFileSync(join(folder, "settings.json"), "{\"own\":true}\n");
  mkdirSync(join(home, ".claude", "rules"));
  const r = run(home, [folder]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^kept settings\.json$/m);
  assert.match(r.stdout, /^linked rules$/m);
  assert.equal(lstatSync(join(folder, "settings.json")).isSymbolicLink(), false);
});

test("claude folder: a relative folder or one like an option is refused; no ~/.claude → an empty private folder", () => {
  const home = mkdtempSync(join(tmpdir(), "quoterm-accounts-"));
  for (const bad of ["relative/work", "-rf", ""]) assert.equal(run(home, [bad]).status, 2, bad);
  const folder = folderOf(home);
  const r = run(home, [folder]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readdirSync(folder), []);
  assert.equal(statSync(folder).mode & 0o777, 0o700);
});

test("claude config: the person's choices and MCP servers, never the account, its key helper or history", () => {
  const source = JSON.stringify({
    oauthAccount: { emailAddress: "pat@example.com", accountUuid: "uuid-1" },
    userID: "user-1", primaryApiKey: "sk-ant-secret", apiKeyHelper: "/bin/key", numStartups: 40, hasCompletedOnboarding: true,
    theme: "dark", mcpServers: { files: { command: "mcp-files" } },
    projects: {
      "/work/app": { mcpServers: { db: { command: "mcp-db" } }, hasTrustDialogAccepted: true, history: [{ display: "secret prompt" }], lastCost: 3 },
      "/work/none": { history: [] },
    },
  });
  const out = JSON.parse(sharedClaudeConfig(source));
  assert.deepEqual(out, {
    theme: "dark", mcpServers: { files: { command: "mcp-files" } },
    projects: { "/work/app": { mcpServers: { db: { command: "mcp-db" } }, hasTrustDialogAccepted: true } },
    hasCompletedOnboarding: true,
  });
  assert.doesNotMatch(sharedClaudeConfig(source), /pat@example|uuid-1|user-1|sk-ant|\/bin\/key|secret prompt/);
  for (const nothing of [null, "", "nope", "[]", "{}", JSON.stringify({ oauthAccount: { emailAddress: "pat@example.com" } })]) assert.equal(sharedClaudeConfig(nothing), null, nothing);
});
