// QUOTERM: an added account's own folder (defaults/frame/settings/accounts/
// account-folder.sh) for Claude and Codex, and the .claude.json a Claude
// account starts with (claude-config.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sharedClaudeConfig } from "../../../defaults/frame/settings/accounts/claude-config.js";

const SCRIPT = new URL("../../../defaults/frame/settings/accounts/account-folder.sh", import.meta.url).pathname;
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
  const r = run(home, ["make", "claude", folder]);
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
  run(home, ["make", "claude", folder]);
  // Claude rewrote settings.json as a file of the account's own; a new skill folder appeared.
  spawnSync("rm", [join(folder, "settings.json")]);
  writeFileSync(join(folder, "settings.json"), "{\"own\":true}\n");
  mkdirSync(join(home, ".claude", "rules"));
  const r = run(home, ["make", "claude", folder]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^kept settings\.json$/m);
  assert.match(r.stdout, /^linked rules$/m);
  assert.equal(lstatSync(join(folder, "settings.json")).isSymbolicLink(), false);
});

test("claude folder: a relative folder or one like an option is refused; no ~/.claude → an empty private folder", () => {
  const home = mkdtempSync(join(tmpdir(), "quoterm-accounts-"));
  for (const bad of ["relative/work", "-rf", ""]) assert.equal(run(home, ["make", "claude", bad]).status, 2, bad);
  for (const bad of [["claude", folderOf(home)], ["make", "agy", folderOf(home)], ["make", "codex", folderOf(home), "relative"]]) assert.equal(run(home, bad).status, 2, bad.join(" "));
  const folder = folderOf(home);
  const r = run(home, ["make", "claude", folder]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readdirSync(folder), []);
  assert.equal(statSync(folder).mode & 0o777, 0o700);
});

// What ~/.codex holds with Codex 0.172 (names only; the files are fakes).
const CODEX_SHARED = ["config.toml", "AGENTS.md", "hooks.json", "skills", "rules", "prompts", "plugins"];
const CODEX_OWN = [
  "auth.json", "auth.json.lock", "history.jsonl", "sessions", "archived_sessions", "log", "cache", "tmp", "shell_snapshots", "thread-writer-locks",
  "state_5.sqlite", "state_5.sqlite-wal", "logs_2.sqlite", "memories_1.sqlite", "session_index.jsonl", "models_cache.json", "version.json",
  "installation_id", "app-server-control", "app-server-daemon", "packages", "generated_images", "config.toml.bak", ".personality_migration",
];

function fakeCodexHome() {
  const home = mkdtempSync(join(tmpdir(), "quoterm-accounts-"));
  const codex = join(home, ".codex");
  mkdirSync(codex);
  for (const name of [...CODEX_SHARED, ...CODEX_OWN]) {
    if (/\.|_id$/.test(name)) writeFileSync(join(codex, name), "x\n");
    else mkdirSync(join(codex, name));
  }
  return home;
}

const codexFolderOf = (home) => join(home, ".local/share/quoterm/accounts/codex/work");

test("codex folder: private (0700) CODEX_HOME linking config.toml, AGENTS.md, hooks, skills, rules, prompts, plugins; never its login or history", () => {
  const home = fakeCodexHome();
  const folder = codexFolderOf(home);
  const r = run(home, ["make", "codex", folder]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(statSync(folder).mode & 0o777, 0o700);
  assert.equal(statSync(join(home, ".local/share/quoterm/accounts/codex")).mode & 0o077, 0);
  for (const name of CODEX_SHARED) assert.equal(readlinkSync(join(folder, name)), join(home, ".codex", name), name);
  assert.deepEqual(readdirSync(folder).sort(), [...CODEX_SHARED].sort(), "auth.json, sessions, history, logs and databases stay out");
  assert.deepEqual(r.stdout.trim().split("\n").sort(), CODEX_SHARED.map((n) => `linked ${n}`).sort());
  // Writing through the link reaches ~/.codex (what Codex does when it saves config.toml).
  writeFileSync(join(folder, "config.toml"), "model = \"x\"\n");
  assert.equal(readFileSync(join(home, ".codex", "config.toml"), "utf8"), "model = \"x\"\n");
});

test("check: links in place → nothing; a setting held as its own copy or not linked yet → named, nothing changed", () => {
  for (const [provider, homeOf, folderFor, file, dir] of [["codex", fakeCodexHome, codexFolderOf, "config.toml", "skills"], ["claude", fakeHome, folderOf, "settings.json", "skills"]]) {
    const home = homeOf();
    const folder = folderFor(home);
    run(home, ["make", provider, folder]);
    assert.deepEqual([run(home, ["check", provider, folder]).stdout], [""], provider);
    rmSync(join(folder, file));
    writeFileSync(join(folder, file), "own\n");
    rmSync(join(folder, dir));
    mkdirSync(join(folder, dir));
    rmSync(join(folder, "plugins"));
    const r = run(home, ["check", provider, folder]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(r.stdout.trim().split("\n").sort(), [`copy ${file}`, `folder ${dir}`, "missing plugins"].sort(), provider);
    assert.equal(lstatSync(join(folder, "plugins"), { throwIfNoEntry: false }), undefined, "check changes nothing");
    // A missing folder is no account yet: nothing to say.
    assert.equal(run(home, ["check", provider, join(home, "nowhere")]).stdout, "");
  }
});

test("link: missing links made, a copied settings file kept as .own and linked again; folders and an existing .own left alone and named", () => {
  const home = fakeCodexHome();
  const folder = codexFolderOf(home);
  run(home, ["make", "codex", folder]);
  for (const name of ["config.toml", "AGENTS.md"]) {
    rmSync(join(folder, name));
    writeFileSync(join(folder, name), `own ${name}\n`);
  }
  writeFileSync(join(folder, "AGENTS.md.own"), "earlier\n");
  rmSync(join(folder, "skills"));
  mkdirSync(join(folder, "skills"));
  rmSync(join(folder, "rules"));
  const r = run(home, ["link", "codex", folder]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split("\n").sort(), ["folder skills", "linked rules", "relinked config.toml", "taken AGENTS.md"]);
  assert.equal(readlinkSync(join(folder, "config.toml")), join(home, ".codex", "config.toml"));
  assert.equal(readFileSync(join(folder, "config.toml.own"), "utf8"), "own config.toml\n");
  assert.equal(lstatSync(join(folder, "AGENTS.md")).isSymbolicLink(), false, "its .own is taken: not replaced");
  assert.equal(lstatSync(join(folder, "skills")).isSymbolicLink(), false, "a folder is never replaced");
  assert.deepEqual(run(home, ["check", "codex", folder]).stdout.trim().split("\n").sort(), ["folder skills", "taken AGENTS.md"]);
});

test("the shared folder itself, or a folder inside it (also through a link), is refused in every mode and left as it is", () => {
  for (const [provider, homeOf, sharedName, file] of [["codex", fakeCodexHome, ".codex", "config.toml"], ["claude", fakeHome, ".claude", "settings.json"]]) {
    const home = homeOf();
    const shared = join(home, sharedName);
    writeFileSync(join(shared, file), "mine\n");
    symlinkSync(shared, join(home, "alias"));
    for (const folder of [shared, `${shared}/`, join(shared, "accounts", "work"), join(home, "alias"), join(home, "alias", "work")]) {
      for (const mode of ["make", "check", "link"]) {
        const r = run(home, [mode, provider, folder]);
        assert.deepEqual([r.status, r.stdout], [2, ""], `${provider} ${mode} ${folder}`);
        assert.match(r.stderr, /folder of its own/);
      }
    }
    assert.equal(lstatSync(join(shared, file)).isSymbolicLink(), false, "the CLI's own settings stay a file");
    assert.equal(readFileSync(join(shared, file), "utf8"), "mine\n");
    assert.equal(lstatSync(join(shared, "accounts"), { throwIfNoEntry: false }), undefined, "nothing made inside");
    // A sibling whose name only starts the same is a folder of its own.
    assert.equal(run(home, ["make", provider, `${shared}-work`]).status, 0);
  }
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
