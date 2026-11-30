import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HERE, writeTool } from "./_util.js";
import { FAKE, HANG_S, alive, claudeHome, hungSleep, run, session } from "./_helpers.js";

test("claude helper: bogus bin → exit 127", () => {
  const r = run("claude-usage.sh", { HERDR_USAGE_CLAUDE_BIN: "/nonexistent/claude" });
  assert.equal(r.status, 127);
  assert.equal(r.stdout, "");
});

test("claude helper: skips banner and system events, prints the control_response line", () => {
  const r = run("claude-usage.sh", { HERDR_USAGE_CLAUDE_BIN: FAKE });
  assert.equal(r.status, 0);
  const msg = JSON.parse(r.stdout.trim());
  assert.equal(msg.type, "control_response");
  assert.equal(msg.response.request_id, "quoterm-limits");
  assert.ok(r.ms < 5000, `took ${r.ms} ms`);
  assert.equal(alive("fake-cli/claude"), false, "fake CLI left running");
});

function assertGaveUpInTime(r, leftover, leftoverMessage) {
  assert.deepEqual([r.status, r.stdout], [1, ""]);
  assert.ok(r.ms < 20000, `took ${r.ms} ms`);
  assert.equal(alive(leftover), false, leftoverMessage);
}

test("claude helper: CLI that never answers → exit 1 within 20 s and no leftover process", { timeout: 30000 }, () => {
  const r = run("claude-usage.sh", { HERDR_USAGE_CLAUDE_BIN: FAKE, HANG: "1" });
  assertGaveUpInTime(r, hungSleep(), "hung CLI left running");
});

function slowSleepPath() {
  const dir = mkdtempSync(join(tmpdir(), "ul-slow-sleep-"));
  const stub = join(dir, "sleep");
  writeTool(stub, "#!/bin/sh\nexec /bin/sleep \"$(awk -v s=\"$1\" 'BEGIN { print s * 4 }')\"\n");
  return `${dir}:${process.env.PATH}`;
}

test("claude helper: with a slow sleep, as on Git Bash, the 15 s deadline still holds", { timeout: 60000 }, () => {
  const r = run("claude-usage.sh", { HERDR_USAGE_CLAUDE_BIN: FAKE, HANG: "1", PATH: slowSleepPath() });
  assertGaveUpInTime(r, hungSleep(Number(HANG_S) * 4), "hung CLI left running");
});

test("codex helper: bogus bin and no sessions dir → exit 127", () => {
  const r = run("codex-limits.sh", { HERDR_USAGE_CODEX_BIN: "/nonexistent/codex", CODEX_HOME: mkdtempSync(join(tmpdir(), "codex-home-")) });
  assert.equal(r.status, 127);
  assert.equal(r.stdout, "");
});

const FAKE_CODEX = join(HERE, "fake-cli", "codex");

test("codex helper: app-server answers through the pipe → prints the id 2 line, exits by itself", () => {
  const r = run("codex-limits.sh", { HERDR_USAGE_CODEX_BIN: FAKE_CODEX, CODEX_HOME: mkdtempSync(join(tmpdir(), "codex-home-")) });
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout.trim()).id, 2);
  assert.ok(r.ms < 5000, `took ${r.ms} ms`);
  assert.equal(alive("fake-cli/codex"), false, "fake app-server left running");
});

test("codex helper: app-server that never answers → exit 1 within 20 s and no leftover process", { timeout: 30000 }, () => {
  const r = run("codex-limits.sh", { HERDR_USAGE_CODEX_BIN: FAKE_CODEX, HANG: "1", CODEX_HOME: mkdtempSync(join(tmpdir(), "codex-home-")) });
  assertGaveUpInTime(r, hungSleep(), "hung app-server left running");
});

// QUOTERM: an added Codex account's limits come from its own CODEX_HOME.
test("codex helper: an account's folder → CODEX_HOME, ~/ expanded; ~/.codex → Codex's own default", () => {
  const homeOf = (args, env = {}) => JSON.parse(run("codex-limits.sh", { HERDR_USAGE_CODEX_BIN: FAKE_CODEX, HOME: "/home/demo", ...env }, args).stdout.trim()).result.home;
  assert.equal(homeOf(["/home/demo/.local/share/quoterm/accounts/codex/work"]), "/home/demo/.local/share/quoterm/accounts/codex/work");
  assert.equal(homeOf(["~/other-codex/"]), "/home/demo/other-codex");
  assert.equal(homeOf(["~/.codex"], { CODEX_HOME: "/elsewhere" }), "<unset>");
  assert.equal(homeOf([], { CODEX_HOME: "/elsewhere" }), "/elsewhere", "no folder → as Herdr runs it");
  assert.deepEqual([run("codex-limits.sh", { HERDR_USAGE_CODEX_BIN: FAKE_CODEX }, ["--help"]).status], [1]);
});

test("codex helper: the app-server failing, an account's own session logs are the fallback", { timeout: 30000 }, () => {
  const home = mkdtempSync(join(tmpdir(), "codex-account-"));
  mkdirSync(join(home, "sessions"));
  writeFileSync(join(home, "sessions", "rollout.jsonl"), `${JSON.stringify({ timestamp: "2026-11-29T10:00:00Z", payload: { rate_limits: { primary: { used_percent: 42 } } } })}\n`);
  const r = run("codex-limits.sh", { HERDR_USAGE_CODEX_BIN: "/usr/bin/false", CODEX_HOME: mkdtempSync(join(tmpdir(), "codex-home-")) }, [home]);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /"used_percent":42/);
});

// QUOTERM: Settings → Accounts asks which account Codex is signed in to.
test("codex account helper: prints the account/read reply and exits by itself", () => {
  const r = run("codex-account.sh", { HERDR_USAGE_CODEX_BIN: FAKE_CODEX });
  assert.equal(r.status, 0);
  const reply = JSON.parse(r.stdout.trim());
  assert.deepEqual([reply.id, reply.result.account.email], [3, "pat@example.com"]);
  assert.ok(r.ms < 5000, `took ${r.ms} ms`);
  assert.equal(alive("fake-cli/codex"), false, "fake app-server left running");
});

test("codex account helper: signed out, another CODEX_HOME, missing CLI, hung app-server", { timeout: 30000 }, () => {
  const out = run("codex-account.sh", { HERDR_USAGE_CODEX_BIN: FAKE_CODEX, SIGNED_OUT: "1" }, ["/tmp/other-codex"]);
  const reply = JSON.parse(out.stdout.trim());
  assert.deepEqual([out.status, reply.result.account, reply.result.home], [0, null, "/tmp/other-codex"]);
  assert.equal(run("codex-account.sh", { HERDR_USAGE_CODEX_BIN: "/nonexistent/codex" }).status, 127);
  assert.equal(run("codex-account.sh", { HERDR_USAGE_CODEX_BIN: FAKE_CODEX }, ["--flag"]).status, 1);
  const hung = run("codex-account.sh", { HERDR_USAGE_CODEX_BIN: FAKE_CODEX, HANG: "1" });
  assertGaveUpInTime(hung, hungSleep(), "hung app-server left running");
});

test("codex helper: codex missing but session logs exist → exit 127 (not a stale 'ok')", () => {
  const home = mkdtempSync(join(tmpdir(), "codex-home-"));
  mkdirSync(join(home, "sessions", "2026", "11", "04"), { recursive: true });
  const snap = JSON.parse(readFileSync(join(HERE, "fixtures", "codex-session-snapshot.json"), "utf8")).snapshot;
  writeFileSync(join(home, "sessions", "2026", "11", "04", "rollout.jsonl"), `${JSON.stringify(snap)  }\n`);
  const r = run("codex-limits.sh", { HERDR_USAGE_CODEX_BIN: "/nonexistent/codex", CODEX_HOME: home });
  assert.equal(r.status, 127);
  assert.equal(r.stdout, "");
});

test("session helper, claude: numbers from the main thread, not from quoted text or subagents", () => {
  const r = session(["claude", "123"], { CLAUDE_CONFIG_DIR: claudeHome("claude-session.jsonl") });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "tokens=182010 calls=3 compactions=2 lastTrigger=auto lastPre=259912 lastPost=10364\n", "prompts only: the trap line, a string and a text block");
});

test("session helper, claude: right after a compaction the context is what's left", () => {
  const r = session(["claude", "123"], { CLAUDE_CONFIG_DIR: claudeHome("claude-session-compacted.jsonl") });
  assert.match(r.stdout, /^tokens=10364 /);
});

test("session helper, claude: a turn with server tools counts its last request, not their sum", () => {
  const r = session(["claude", "123"], { CLAUDE_CONFIG_DIR: claudeHome("claude-session-iterations.jsonl") });
  assert.match(r.stdout, /^tokens=321002 /);
});

test("session helper, claude: prints no conversation text", () => {
  const r = session(["claude", "123"], { CLAUDE_CONFIG_DIR: claudeHome("claude-session.jsonl") });
  assert.doesNotMatch(r.stdout, /secret/);
});

test("session helper, claude: unknown process → exit 1, no output", () => {
  const r = session(["claude", "999"], { CLAUDE_CONFIG_DIR: claudeHome("claude-session.jsonl") });
  assert.deepEqual([r.status, r.stdout], [1, ""]);
});

test("session helper: a pid that isn't a number is refused", () => {
  const r = session(["claude", "../../etc/passwd"], { CLAUDE_CONFIG_DIR: claudeHome("claude-session.jsonl") });
  assert.deepEqual([r.status, r.stdout], [1, ""]);
});

function fakeTools(rollout) {
  const dir = mkdtempSync(join(tmpdir(), "ul-bin-"));
  const tool = (name, body) => {
    writeTool(join(dir, name), `#!/bin/sh\n${body}\n`);
  };
  tool("pgrep", 'echo 456');
  const files = [rollout].flat().filter(Boolean).map((f) => `n${f}\\n`).join("");
  tool("lsof", files ? `[ "$4" = 456 ] && printf 'p456\\nn/other/file\\n${files}'` : "exit 1");
  return dir;
}

test("session helper, codex: the file its app-server holds open, last usage and window", () => {
  const home = mkdtempSync(join(tmpdir(), "ul-codex-"));
  const day = join(home, "sessions", "2026", "11", "04");
  mkdirSync(day, { recursive: true });
  const rollout = join(day, "rollout-2026-11-04T12-55-35-abc.jsonl");
  copyFileSync(join(HERE, "fixtures", "codex-rollout.jsonl"), rollout);
  const r = session(["codex", "123"], { PATH: `${fakeTools(rollout)}:${process.env.PATH}` });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "tokens=115225 window=475000 calls=2 compactions=0\n");
});

// QUOTERM: the Codex account (CODEX_HOME) an agent runs on: the folder its files are open in.
test("session helper, codex: account folders given → the one the agent's files are open in, by place; its session read there", () => {
  const home = mkdtempSync(join(tmpdir(), "ul-codex-"));
  const day = join(home, "sessions", "2026", "11", "04");
  mkdirSync(day, { recursive: true });
  const rollout = join(day, "rollout-2026-11-04T12-55-35-abc.jsonl");
  copyFileSync(join(HERE, "fixtures", "codex-rollout.jsonl"), rollout);
  const other = mkdtempSync(join(tmpdir(), "ul-codex-"));
  const r = session(["codex", "123", "", "", other, home], { PATH: `${fakeTools(rollout)}:${process.env.PATH}` });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "account=2\ntokens=115225 window=475000 calls=2 compactions=0\n");
  // None of the folders: no account line, the numbers as before.
  const none = session(["codex", "123", "", "", other], { PATH: `${fakeTools(rollout)}:${process.env.PATH}` });
  assert.equal(none.stdout, "tokens=115225 window=475000 calls=2 compactions=0\n");
});

test("session helper, codex: a real process holding its CODEX_HOME's database open is named, with ~/ folders", { timeout: 20000 }, () => {
  const home = mkdtempSync(join(tmpdir(), "ul-home-"));
  const account = join(home, ".local", "share", "quoterm", "accounts", "codex", "work");
  mkdirSync(account, { recursive: true });
  mkdirSync(join(home, ".codex"));
  writeFileSync(join(account, "logs_2.sqlite"), "");
  const agent = spawn("sh", ["-c", `exec 3<"${join(account, "logs_2.sqlite")}"; exec sleep 15`], { stdio: "ignore" });
  try {
    let r;
    for (let i = 0; i < 20; i += 1) {
      r = session(["codex", String(agent.pid), "", "", "~/.codex", "~/.local/share/quoterm/accounts/codex/work"], { HOME: home });
      if (r.stdout.startsWith("account=")) break;
      spawnSync("sleep", ["0.1"]);
    }
    assert.match(r.stdout, /^account=2\n/);
  } finally {
    agent.kill();
  }
});

test("session helper, codex: Codex's own ~/.codex is asked last, so a shared plugin open under it doesn't hide an added account", () => {
  const home = mkdtempSync(join(tmpdir(), "ul-home-"));
  const own = join(home, ".codex");
  const work = join(home, ".local", "share", "quoterm", "accounts", "codex", "work");
  mkdirSync(join(own, "plugins", "cache"), { recursive: true });
  mkdirSync(work, { recursive: true });
  const plugin = join(own, "plugins", "cache", "tool.js");
  const workDb = join(work, "logs_2.sqlite");
  const ownDb = join(own, "logs_2.sqlite");
  for (const f of [plugin, workDb, ownDb]) writeFileSync(f, "");
  const ask = (files, dirs) => session(["codex", "123", "", "", ...dirs], { HOME: home, PATH: `${fakeTools(files)}:${process.env.PATH}` }).stdout.split("\n")[0];
  // Codex's own login listed first (as the bar lists it), the agent on Work, holding a shared plugin open.
  assert.equal(ask([plugin, workDb], ["~/.codex", work]), "account=2");
  assert.equal(ask([plugin, workDb], [own, work]), "account=2", "spelled out, the same");
  // On Codex's own login: still named, by its own place.
  assert.equal(ask([plugin, ownDb], ["~/.codex", work]), "account=1");
  assert.equal(ask([ownDb], [work, "~/.codex"]), "account=2");
});

test("session helper, codex: no open session file → exit 1, never a guess", () => {
  const r = session(["codex", "123"], { PATH: `${fakeTools(null)}:${process.env.PATH}` });
  assert.deepEqual([r.status, r.stdout], [1, ""]);
});

test("session helper, codex: two open files without an exact binding are ambiguous", () => {
  const day = join(mkdtempSync(join(tmpdir(), "ul-codex-")), "sessions", "2026", "11", "04");
  mkdirSync(day, { recursive: true });
  const old = join(day, "rollout-a.jsonl");
  const live = join(day, "rollout-b.jsonl");
  writeFileSync(old, '{"payload":{"type":"token_count","info":{"last_token_usage":{"total_tokens":7},"model_context_window":100}}}\n');
  copyFileSync(join(HERE, "fixtures", "codex-rollout.jsonl"), live);
  utimesSync(old, 1000, 1000);
  const r = session(["codex", "123"], { PATH: `${fakeTools([old, live])}:${process.env.PATH}` });
  assert.deepEqual([r.status, r.stdout], [1, ""]);
});

test("session helper: OpenCode and Pi are not read (their providers are not part of this mod)", () => {
  for (const app of ["opencode", "pi"]) {
    const r = session([app, "123"]);
    assert.deepEqual([r.status, r.stdout], [1, ""], app);
  }
});
