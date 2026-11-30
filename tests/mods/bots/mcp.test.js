// MCP files are the owner's harness's business (his ~/.agents/AGENTS.md): the
// bot's card writes .agents/mcp.json and runs `uh sync <bot folder>` when the
// harness is installed, else a built-in generator that writes byte for byte
// what `uh sync` writes. This compares the two on copies of the same folder.
import "./stubs/hooks.mjs";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir, tmpdir } from "node:os";
import { join, relative } from "node:path";
import { host, resetHost } from "./stubs/host.mjs";

const ex = await import("../../../defaults/mods/bots/lib/extras.js");
const UH = join(homedir(), "Developer", "universal-harness", "bin", "uh");
const haveUh = existsSync(UH);

let tmp;
beforeEach(() => {
  resetHost();
  tmp = mkdtempSync(join(tmpdir(), "bots-mcp-"));
  // No harness in this home: saveMcp uses the built-in generator.
  Object.assign(host, { home: join(tmp, "home"), appHome: join(tmp, "app"), env: {} });
  mkdirSync(host.home, { recursive: true });
});

// Every server shape `uh` knows: a command with args, env and cwd; an HTTP URL with a
// "Bearer ${VAR}" header and another header; an SSE URL; a name TOML must quote; non-ASCII.
const SERVERS = {
  github: { command: "npx", args: ["-y", "@modelcontextprotocol/server-github"], env: { GITHUB_TOKEN_FILE: "/t/gh" } },
  "linear.app": { url: "https://mcp.linear.app/mcp", headers: { Authorization: "Bearer ${LINEAR_TOKEN}", "X-Team": "ядро" } },
  old: { type: "sse", url: "https://example.com/sse" },
  local: { command: "node", args: [], cwd: "/srv/mcp", env: {} },
  web: { url: "https://e.example/mcp" },
};

/** A bot folder: canon, the links the app makes, and a config.toml with the owner's own lines and an old block. */
function folder(name, { git = true, toml = true } = {}) {
  const dir = join(tmp, name);
  mkdirSync(join(dir, ".agents"), { recursive: true });
  writeFileSync(join(dir, ".agents/mcp.json"), `${JSON.stringify({ mcpServers: SERVERS }, null, 2)}\n`);
  if (toml) {
    mkdirSync(join(dir, ".codex"), { recursive: true });
    writeFileSync(join(dir, ".codex/config.toml"), `model = "gpt-5.5"\n\n${ex.UH_BEGIN}\n[mcp_servers.gone]\ncommand = "x"\n\n${ex.UH_END}\n\n[profiles.fast]\nmodel = "o4"\n`);
  }
  if (git) execFileSync("git", ["init", "-q", dir]);
  writeFileSync(join(dir, ".gitignore"), "node_modules\n");
  return dir;
}

/** What a folder holds, for comparing: each file's bytes and mode, each link's target (.git left out). */
function snapshot(dir) {
  const out = {};
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      const rel = relative(dir, p);
      if (rel === ".git") continue;
      const st = lstatSync(p);
      if (st.isSymbolicLink()) out[rel] = `-> ${readlinkSync(p)}`;
      else if (st.isDirectory()) walk(p);
      else out[rel] = `${(statSync(p).mode & 0o777).toString(8)} ${readFileSync(p, "utf8")}`;
    }
  };
  walk(dir);
  return out;
}

function uhSync(dir) {
  // The harness runs on a scratch HOME: its log and config stay out of the owner's.
  execFileSync("python3", [UH, "sync", dir], { env: { ...process.env, HOME: join(tmp, "uh-home") }, stdio: "pipe" });
}

test("the built-in generator writes what `uh sync` writes, byte for byte", { skip: !haveUh && "no universal-harness here" }, async () => {
  for (const opts of [{}, { toml: false }, { git: false }]) {
    const tag = JSON.stringify(opts).replace(/\W+/g, "");
    const a = folder(`uh-${tag}`, opts);
    const b = folder(`builtin-${tag}`, opts);
    uhSync(a);
    await ex.syncMcp(b);
    assert.deepEqual(snapshot(b), snapshot(a), `differs with ${JSON.stringify(opts)}`);
    // And again: nothing changes the second time (no new backup, no second .gitignore block).
    uhSync(a);
    await ex.syncMcp(b);
    assert.deepEqual(snapshot(b), snapshot(a), `second run differs with ${JSON.stringify(opts)}`);
  }
});

test("built in, as uh: the Codex block keeps the owner's lines; headers become http_headers / bearer_token_env_var; agy gets serverUrl; 0600; .gitignore", async () => {
  const dir = folder("b");
  await ex.syncMcp(dir);
  const toml = readFileSync(join(dir, ".codex/config.toml"), "utf8");
  assert.ok(toml.startsWith('model = "gpt-5.5"\n\n# >>> universal-harness mcp'), toml);
  assert.ok(toml.endsWith('[profiles.fast]\nmodel = "o4"\n'), "the owner's own lines stay");
  assert.doesNotMatch(toml, /gone/, "the old block is replaced");
  assert.match(toml, /\[mcp_servers\."linear\.app"\]\nurl = "https:\/\/mcp\.linear\.app\/mcp"\nbearer_token_env_var = "LINEAR_TOKEN"\nhttp_headers = \{ X-Team = "ядро" \}/);
  assert.match(toml, /\[mcp_servers\.local\]\ncommand = "node"\ncwd = "\/srv\/mcp"/);
  const agy = JSON.parse(readFileSync(join(dir, ".agents/mcp_config.json"), "utf8")).mcpServers;
  assert.deepEqual(agy["linear.app"], { serverUrl: "https://mcp.linear.app/mcp", headers: SERVERS["linear.app"].headers });
  assert.deepEqual(agy.old, { command: "npx", args: ["-y", "mcp-remote", "https://example.com/sse"] });
  assert.deepEqual(agy.local, { command: "node", cwd: "/srv/mcp" });
  for (const f of [".codex/config.toml", ".agents/mcp_config.json", ".codex/config.toml.bak-universal"]) {
    assert.equal(statSync(join(dir, f)).mode & 0o777, 0o600, f);
  }
  assert.equal(readlinkSync(join(dir, ".mcp.json")), ".agents/mcp.json");
  assert.equal(readFileSync(join(dir, ".gitignore"), "utf8"),
    "node_modules\n# universal-harness: MCP-конфиги с секретами\n.mcp.json\n.agents/mcp.json\n.agents/mcp_config.json\n.codex/config.toml\n");
});

test("saveMcp writes the canon and uses uh when it's installed, else the built-in", async () => {
  const dir = join(tmp, "bot");
  mkdirSync(dir, { recursive: true });
  let r = await ex.saveMcp(dir, [{ name: "gh", command: "npx", args: ["x"] }], null, host.home);
  assert.equal(r.by, "builtin");
  assert.equal(statSync(join(dir, ".agents/mcp.json")).mode & 0o777, 0o600);
  assert.ok(readFileSync(join(dir, ".codex/config.toml"), "utf8").includes("[mcp_servers.gh]"));
  // A harness in the home: it is run on the bot's folder, and nothing else writes the agents' files.
  const fake = join(host.home, "Developer", "universal-harness", "bin");
  mkdirSync(fake, { recursive: true });
  writeFileSync(join(fake, "uh"), `#!/bin/sh\nprintf '%s\\n' "$*" > "${join(tmp, "uh-called")}"\n`, { mode: 0o755 });
  r = await ex.saveMcp(dir, [], readFileSync(join(dir, ".agents/mcp.json"), "utf8"), host.home);
  assert.equal(r.by, "uh");
  assert.equal(readFileSync(join(tmp, "uh-called"), "utf8"), `sync ${dir}\n`);
  assert.ok(readFileSync(join(dir, ".codex/config.toml"), "utf8").includes("[mcp_servers.gh]"), "the built-in didn't run as well");
});
