// The nightly check of Quoterm against the claude, codex and agy installed
// here. Run through run.sh, which finds or builds the core (`--qc`).
//
//   node scripts/cli-smoke/smoke.mjs --qc <qc binary> [--only flags,limits,accounts,status,bot]
//                                    [--out DIR] [--app DIR] [--keep]
//
// The agents are the owner's own: their HOME, logins and config, model Haiku.
// What is isolated is the core (its own socket under /tmp, config and state in
// the work folder) and the folders agents work in. The core starts with no
// XDG_* of the owner's and gets scratch XDG_CONFIG_HOME / XDG_STATE_HOME; each
// agent it starts drops them again (`env -u`), so claude sees exactly the
// owner's environment. Nothing here writes to ~/.claude, ~/.codex or ~/.gemini;
// the CLIs write there what they always do (Claude's transcripts of the two
// sessions, Codex's logs).
//
// Last line: `cli-smoke: <date> claude=<v> codex=<v> agy=<v> PASS|FAIL <failed>`;
// the line before it, where the JSON report is.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as flags from "./flags.mjs";
import { transcriptOf, transcriptProblems } from "./transcript.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CHECKS = ["flags", "limits", "accounts", "status", "bot"];
const HOME = homedir();
const MODEL = "haiku";
const DEADLINE_MS = 9 * 60 * 1000;

// ------------------------------------------------------------ options

function options(argv) {
  const o = { qc: null, only: CHECKS, out: join(HOME, "Backups", "cli-smoke"), app: resolve(HERE, "..", ".."), keep: false, work: process.env.CLI_SMOKE_WORK || join(HOME, ".cache", "quoterm-cli-smoke") };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--qc") o.qc = resolve(argv[++i]);
    else if (a === "--only") o.only = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--out") o.out = resolve(argv[++i]);
    else if (a === "--app") o.app = resolve(argv[++i]);
    else if (a === "--work") o.work = resolve(argv[++i]);
    else if (a === "--keep") o.keep = true;
    else if (a === "--core-commit") o.coreCommit = argv[++i];
    else if (a === "--build-seconds") o.buildSeconds = Number(argv[++i]);
    else if (a === "--core-error") o.coreError = argv[++i];
    else throw new Error(`unknown option ${a}`);
  }
  const bad = o.only.filter((c) => !CHECKS.includes(c));
  if (bad.length) throw new Error(`unknown check ${bad.join(", ")} (checks: ${CHECKS.join(", ")})`);
  if (o.only.some((c) => c === "status" || c === "bot") && !o.qc && !o.coreError) throw new Error("status and bot need the core: --qc <qc binary>");
  return o;
}

// ------------------------------------------------------------ processes

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Runs a program to the end: { code, stdout, stderr }. Never throws. */
function run(bin, args, { env = process.env, cwd, timeout = 60_000, input } = {}) {
  return new Promise((done) => {
    let stdout = "";
    let stderr = "";
    let child;
    try {
      child = spawn(bin, args, { env, cwd, stdio: [input == null ? "ignore" : "pipe", "pipe", "pipe"] });
    } catch (e) {
      done({ code: 127, stdout, stderr: String(e) });
      return;
    }
    const timer = setTimeout(() => child.kill("SIGKILL"), timeout);
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("error", (e) => { clearTimeout(timer); done({ code: 127, stdout, stderr: String(e) }); });
    child.on("close", (code, signal) => { clearTimeout(timer); done({ code: code ?? (signal ? 128 : 1), stdout, stderr }); });
    if (input != null) child.stdin.end(input);
  });
}

const first = (text, re) => (re.exec(String(text)) ?? [])[1] ?? null;

async function versions() {
  const v = async (bin, re) => {
    const r = await run(bin, ["--version"], { timeout: 20_000, cwd: "/" });
    return r.code === 0 ? first(r.stdout + r.stderr, re) ?? (r.stdout.trim() || "?") : null;
  };
  const [claude, codex, agy] = await Promise.all([v("claude", /(\d+\.\d+\.\d+\S*)/), v("codex", /(\d+\.\d+\.\d+\S*)/), v("agy", /(\d+\.\d+\.\d+\S*)/)]);
  return { claude, codex, agy };
}

// ------------------------------------------------------------ the mods' code

async function modCode(app) {
  // The bots mod imports `herdr` (the app's host); its pure half runs on the
  // stub host its own tests use.
  await import(join(app, "tests/mods/bots/stubs/hooks.mjs"));
  const d = (p) => import(join(app, "defaults", p));
  const [botfiles, claudeLimits, codexLimits, accounts, chats] = await Promise.all([
    d("mods/bots/lib/botfiles.js"),
    d("mods/limits/providers/claude.js"),
    d("mods/limits/providers/codex.js"),
    d("mods/limits/accounts/model.js"),
    d("mods/bots/chats/model.js"),
  ]);
  return { botfiles, claudeLimits, codexLimits, accounts, chats, defaults: join(app, "defaults"), helper: (p) => join(app, "defaults", "mods", p) };
}

// The argv the bots mod builds for each agent, for every permission setting.
function builtArgvs(mods) {
  const out = [];
  const cases = {
    claude: { model: MODEL, effort: "high" },
    codex: { model: "gpt-5.5", effort: "high" },
    agy: { model: "gemini-3-flash", effort: "high" },
  };
  for (const [agent, extra] of Object.entries(cases)) {
    for (const permissions of mods.botfiles.PERMISSIONS) {
      const command = mods.botfiles.buildCommand({ agent, permissions, ...extra });
      out.push({ from: `bots: ${agent} bot, permissions ${permissions}`, argv: shellSplit(command) });
    }
  }
  // The qc skill every agent Quoterm starts gets (programs.json's `skill`, src/launch.rs).
  const programs = JSON.parse(readFileSync(join(mods.defaults, "programs.json"), "utf8")).programs;
  for (const [key, e] of Object.entries(programs)) {
    if (!e.skill || !["claude", "codex", "agy"].includes(e.run?.[0])) continue;
    const words = shellSplit(e.skill.replaceAll("{skill}", "/kit"));
    out.push({ from: `programs.json: ${key}'s qc skill`, argv: ["env", ...words.filter((w) => /^[A-Za-z_]\w*=/.test(w)), e.run[0], ...words.filter((w) => !/^[A-Za-z_]\w*=/.test(w))] });
  }
  return out;
}

// buildCommand's own quoting (shQuote) back to words: bare words and '…' only.
function shellSplit(command) {
  const words = [];
  for (const m of String(command).matchAll(/'((?:[^']|'\\'')*)'|(\S+)/g)) words.push(m[1] != null ? m[1].replace(/'\\''/g, "'") : m[2]);
  return words;
}

// ------------------------------------------------------------ checks

async function checkFlags(mods) {
  const uses = [];
  for (const b of builtArgvs(mods)) uses.push(...flags.argvUses(b.argv, b.from));
  const missingCalls = [];
  for (const call of flags.HELPER_CALLS) {
    const file = join(mods.defaults, call.file);
    const source = existsSync(file) ? readFileSync(file, "utf8") : null;
    const calls = source == null ? [] : flags.helperCalls(source, call);
    if (!calls.length) missingCalls.push(`${call.file}: no ${call.cli} call found (scripts/cli-smoke/flags.mjs HELPER_CALLS is out of date)`);
    for (const c of calls) uses.push(...flags.usesOf(call.cli, c.args, `${call.file}:${c.line}`));
  }
  const helps = {};
  await Promise.all(flags.helpsNeeded(uses).map(async ([cli, args]) => {
    const r = await run(cli, args, { timeout: 30_000, cwd: "/" });
    const text = `${r.stdout}\n${r.stderr}`;
    helps[flags.helpKey(cli, args)] = r.code === 0 || /usage/i.test(text) ? text : null;
  }));
  const problems = [...missingCalls, ...flags.check(uses, helps)];
  return {
    ok: problems.length === 0,
    problems,
    checked: [...new Set(uses.map((u) => `${u.cli} ${u.help.slice(0, -1).join(" ")}${u.help.length > 1 ? " " : ""}${u.flag ?? u.sub}${u.value ? ` ${u.value}` : ""}`.replace(/\s+/g, " ")))].sort(),
  };
}

const windowsOf = (report) => report.windows.map((w) => ({ id: w.id, percent: w.percent, resetsAt: w.resetsAt }));

async function limitsOf(mods, provider, args = []) {
  const p = provider === "claude" ? mods.claudeLimits : mods.codexLimits;
  const helper = mods.helper(provider === "claude" ? "limits/helpers/claude-usage.sh" : "limits/helpers/codex-limits.sh");
  const r = await run("sh", [helper, ...args], { timeout: 40_000, cwd: "/" });
  const now = Math.floor(Date.now() / 1000);
  const report = r.code === 127 ? { status: "error", message: `${provider} isn't installed`, windows: [] } : p.parse(r.stdout, now);
  return { code: r.code, report };
}

async function checkLimits(mods) {
  const [claude, codex] = await Promise.all([limitsOf(mods, "claude"), limitsOf(mods, "codex")]);
  const problems = [];
  const verdict = (name, { report }) => {
    if (report.status !== "ok") problems.push(`${name}: ${report.message ?? report.status}${report.fallback ? " (only the session log's numbers)" : ""}`);
    else if (!report.windows.length) problems.push(`${name}: no limits in the reply`);
    else if (report.windows.some((w) => !Number.isFinite(w.percent))) problems.push(`${name}: a limit without a number`);
    return { status: report.status, message: report.message, source: report.source, plan: report.plan, windows: windowsOf(report) };
  };
  const out = { claude: verdict("claude", claude), codex: verdict("codex", codex) };
  return { ok: problems.length === 0, ...out, problems };
}

async function checkAccounts(mods, work) {
  const problems = [];
  const out = {};
  // Claude: its own login, as `claude auth status` and Settings → Accounts see it.
  const auth = await run("claude", ["auth", "status"], { timeout: 30_000, cwd: "/" });
  let status = null;
  try { status = JSON.parse(auth.stdout); } catch { /* not JSON */ }
  const idText = existsSync(join(HOME, ".claude.json")) ? readFileSync(join(HOME, ".claude.json"), "utf8") : null;
  const identity = mods.accounts.claudeIdentity(idText);
  out.claude = { loggedIn: status?.loggedIn ?? null, authMethod: status?.authMethod ?? null, subscription: status?.subscriptionType ?? null, settingsSees: identity == null ? "unreadable" : identity.signedOut ? "signed out" : "signed in" };
  if (status?.loggedIn !== true) problems.push(`claude: \`claude auth status\` doesn't say logged in (${status ? JSON.stringify({ loggedIn: status.loggedIn }) : first(auth.stdout + auth.stderr, /(.{0,120})/)})`);
  if (!identity || identity.signedOut) problems.push("claude: Settings → Accounts reads no login from ~/.claude.json (oauthAccount)");

  // Codex: its own login, then an added account (a CODEX_HOME nobody signed in
  // to): the helpers and the bots' command must hand that folder to codex.
  const accountHelper = mods.helper("limits/helpers/codex-account.sh");
  const own = mods.accounts.codexIdentity(await run("sh", [accountHelper], { timeout: 30_000, cwd: "/" }));
  out.codex = { own: own == null ? "no reply" : own.signedOut ? "signed out" : own.notInstalled ? "not installed" : `signed in (${own.kind}${own.plan ? `, ${own.plan}` : ""})` };
  if (!own || own.signedOut || own.notInstalled) problems.push(`codex: its own login reads as ${out.codex.own}`);

  const dir = join(work, "codex-account");
  mkdirSync(dir, { recursive: true });
  const registry = { accounts: [{ id: "smoke", provider: "codex", name: "Smoke", configDir: dir }] };
  const command = mods.botfiles.buildCommand({ agent: "codex", permissions: "auto", account: "smoke" }, registry, HOME);
  const argv = shellSplit(command);
  out.codex.botCommand = command;
  if (argv[0] !== "env" || argv[1] !== `CODEX_HOME=${dir}`) problems.push(`codex: a bot on an added account doesn't get its CODEX_HOME (${command})`);
  const added = mods.accounts.codexIdentity(await run("sh", [accountHelper, ...mods.accounts.codexHomeArgs({ configDir: dir }, HOME)], { timeout: 30_000, cwd: "/" }));
  const usedFolder = readdirSync(dir).length > 0;
  out.codex.added = { reads: added == null ? "no reply" : added.signedOut ? "signed out" : "signed in", folderUsed: usedFolder };
  if (!added || !added.signedOut) problems.push(`codex: an added account's CODEX_HOME isn't what codex reads (it says ${out.codex.added.reads}, expected signed out)`);
  if (!usedFolder) problems.push("codex: codex left the added account's CODEX_HOME empty (it didn't use it)");
  const limits = await limitsOf(mods, "codex", [dir]);
  out.codex.added.limits = limits.report.problem ?? limits.report.status;
  if (limits.report.problem !== "signed-out") problems.push(`codex: limits of a signed-out account read as ${limits.report.status}: ${limits.report.message} (expected "Sign in to Codex")`);
  return { ok: problems.length === 0, ...out, problems };
}

// ------------------------------------------------------------ the core

const OWNER_ONLY = /^(XDG_|QC_|HC_|HERDR|QUOTERM_|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_AGENT_SDK|CLAUDE_PID$|CLAUDE_EFFORT$)/;
// What every agent the core starts runs first: the owner's environment back.
const AGENT_ENV = ["env", "-u", "XDG_CONFIG_HOME", "-u", "XDG_STATE_HOME"];

class Core {
  constructor(qc, work) {
    this.qc = qc;
    this.sockDir = mkdtempSync("/tmp/qcs-");
    this.socket = join(this.sockDir, "qc.sock");
    const env = {};
    // Variables a session (an agent, the app, another core) left behind go: the core and its agents start clean.
    for (const [k, v] of Object.entries(process.env)) if (!OWNER_ONLY.test(k)) env[k] = v;
    this.env = {
      ...env,
      PATH: `${dirname(qc)}:${process.env.PATH}`,
      QC_SOCKET: this.socket,
      QC_SESSION: "clismoke",
      XDG_CONFIG_HOME: join(work, "config"),
      XDG_STATE_HOME: join(work, "state"),
    };
    mkdirSync(this.env.XDG_CONFIG_HOME, { recursive: true });
    mkdirSync(this.env.XDG_STATE_HOME, { recursive: true });
    this.events = [];
  }

  async call(args, timeout = 30_000) {
    // --json before a `--` (after it, the words are the program's).
    const at = args.indexOf("--");
    const full = at < 0 ? [...args, "--json"] : [...args.slice(0, at), "--json", ...args.slice(at)];
    const r = await run(this.qc, full, { env: this.env, timeout, cwd: "/" });
    let json = null;
    try { json = JSON.parse(r.stdout); } catch { /* not JSON */ }
    return { ...r, json };
  }

  async start() {
    const r = await this.call(["server", "start"]);
    if (r.code !== 0) throw new Error(`the core didn't start: ${r.stderr.trim() || r.stdout.trim()}`);
    this.pid = r.json?.pid ?? null;
    this.version = r.json?.version ?? null;
    this.watch = spawn(this.qc, ["events", "--json"], { env: this.env, stdio: ["ignore", "pipe", "ignore"] });
    let buf = "";
    this.watch.stdout.on("data", (d) => {
      buf += d;
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        try {
          // {"method":"event","params":{"type":"status","terminal":"t1","data":{"status":{...}}}}
          const p = JSON.parse(line)?.params;
          if (p?.type === "status") this.events.push({ address: p.terminal, state: p.data?.status?.state ?? null, kind: p.data?.status?.kind ?? null });
        } catch { /* not an event */ }
      }
    });
  }

  /** The states a terminal went through, as events said, each change once. */
  states(address) {
    const out = [];
    for (const e of this.events) {
      if (e.address !== address || e.state == null) continue;
      const s = e.kind ? `${e.state}:${e.kind}` : e.state;
      if (out[out.length - 1] !== s) out.push(s);
    }
    return out;
  }

  async get(t) {
    return (await this.call(["get", t])).json;
  }

  async waitFor(t, test, ms) {
    const end = Date.now() + ms;
    let last = null;
    while (Date.now() < end) {
      last = await this.get(t);
      if (last && test(last)) return { ok: true, last };
      if (last?.state === "finished") break;
      await sleep(500);
    }
    return { ok: false, last };
  }

  async stop() {
    try {
      this.watch?.kill();
      const ls = await this.call(["ls"]);
      for (const t of ls.json?.terminals ?? []) await this.call(["kill", t.address]);
      await this.call(["server", "stop"]);
      // Only processes that hold this run's socket, and only our own qc binary.
      for (let i = 0; i < 20; i += 1) {
        const held = spawnSync("lsof", ["-t", this.socket], { encoding: "utf8" }).stdout.trim();
        if (!held) break;
        for (const pid of held.split("\n")) {
          const cmd = spawnSync("ps", ["-o", "comm=", "-p", pid], { encoding: "utf8" }).stdout.trim();
          if (cmd === this.qc && i > 5) process.kill(Number(pid), "SIGTERM");
        }
        await sleep(300);
      }
    } finally {
      rmSync(this.sockDir, { recursive: true, force: true });
    }
  }
}

const agentCommand = (argv) => [...AGENT_ENV, ...argv];

async function checkStatus(core, mods, work) {
  const dir = join(work, "agents", "status");
  mkdirSync(dir, { recursive: true });
  const nonce = `smoke-${Math.random().toString(36).slice(2, 8)}`;
  // The command a Claude bot with "ask" permissions gets, Haiku.
  const argv = shellSplit(mods.botfiles.buildCommand({ agent: "claude", model: MODEL, permissions: "ask" }));
  const problems = [];
  const started = await core.call(["run", "--bg", "--name", "smoke-status", "--cwd", dir, "--", ...agentCommand(argv)]);
  const t = started.json?.address;
  if (!t) return { ok: false, problems: [`the core didn't start claude: ${started.stderr.trim() || started.stdout.trim()}`] };
  const out = { argv, terminal: t };
  const idle = await core.waitFor(t, (g) => g.status?.app === "claude-code" && g.status?.state === "idle", 60_000);
  out.app = idle.last?.status?.app ?? null;
  if (!idle.ok) {
    problems.push(`claude never reported idle (status ${JSON.stringify(idle.last?.status ?? null)}, reported ${idle.last?.reported})`);
    out.screen = (await run(core.qc, ["read", t], { env: core.env, cwd: "/" })).stdout.split("\n").filter((l) => l.trim()).slice(-15);
    return { ok: false, ...out, states: core.states(t), problems };
  }
  // A command claude must ask about: working, then blocked on the permission, then done.
  await core.call(["send", t, `This is an automated check. Use the Bash tool to run exactly: touch ${nonce}.txt — then reply with the single word DONE.`]);
  const blocked = await core.waitFor(t, (g) => g.status?.state === "blocked" || g.status?.state === "done", 90_000);
  if (blocked.last?.status?.state !== "blocked") problems.push(`claude never reported blocked on the permission prompt (status ${JSON.stringify(blocked.last?.status ?? null)})`);
  else {
    out.blockedKind = blocked.last.status.kind ?? null;
    await core.call(["keys", t, "enter"]); // "Yes" is the prompt's first answer
  }
  const done = await core.waitFor(t, (g) => g.status?.state === "done" && g.turn >= 1, 90_000);
  if (!done.ok) problems.push(`claude never reported done (status ${JSON.stringify(done.last?.status ?? null)})`);
  out.states = core.states(t);
  out.fileMade = existsSync(join(dir, `${nonce}.txt`));
  for (const want of ["idle", "working", "blocked", "done"]) {
    if (!out.states.some((s) => s.split(":")[0] === want)) problems.push(`no "${want}" among the states the core saw (${out.states.join(" → ") || "none"})`);
  }
  if (!out.fileMade) problems.push("claude didn't run the command after the permission was given");
  if (problems.length) out.screen = (await run(core.qc, ["read", t], { env: core.env, cwd: "/" })).stdout.split("\n").filter((l) => l.trim()).slice(-15);
  await core.call(["kill", t]);
  return { ok: problems.length === 0, ...out, problems };
}

async function checkBot(core, mods) {
  const problems = [];
  const { botfiles } = mods;
  const root = join(core.env.XDG_CONFIG_HOME, "quoterm-core", "bots");
  const dir = join(root, "smoke");
  mkdirSync(dir, { recursive: true });
  // As Settings → Bots writes it: the command from the bot's settings (Claude,
  // Haiku, full permissions so it can answer without a prompt), the body, AGENTS.md and CLAUDE.md beside it.
  const fields = botfiles.fieldsFor({ name: "Smoke", description: "the nightly check's bot", agent: "claude", model: MODEL, permissions: "full" }, null, HOME);
  const built = fields.command;
  fields.command = `${AGENT_ENV.join(" ")} ${built}`;
  const body = `${botfiles.defaultBody("Smoke")}\nYou answer an automated check: do exactly what each letter says, nothing else.`;
  writeFileSync(join(dir, "bot.md"), botfiles.writeBotMd(fields, body));
  writeFileSync(join(dir, "AGENTS.md"), botfiles.agentsMd(body));
  writeFileSync(join(dir, "SOUL.md"), "A test bot. Short answers.\n");
  writeFileSync(join(dir, "MEMORY.md"), "");
  symlinkSync("AGENTS.md", join(dir, "CLAUDE.md"));
  const out = { command: built };
  const listed = await core.call(["bots"]);
  const bot = listed.json?.bots?.find((b) => b.id === "smoke");
  if (!bot) return { ok: false, ...out, problems: [`the core doesn't list the bot: ${listed.stderr.trim() || listed.stdout.trim()}`] };
  if (bot.error) return { ok: false, ...out, problems: [`the core refuses the bot: ${bot.error}`] };

  const nonce = `PONG-${Math.floor(Math.random() * 1e6)}`;
  const sent = await core.call(["mail", "send", "bot:smoke", `Automated check: answer this letter (qc mail reply) with just the word ${nonce}.`]);
  const id = sent.json?.id;
  if (!id) return { ok: false, ...out, problems: [`the letter wasn't sent: ${sent.stderr.trim() || sent.stdout.trim()}`] };
  const t0 = Date.now();
  let mine = null;
  let answer = null;
  let thread = null;
  let all = null;
  while (Date.now() - t0 < 150_000) {
    all = (await core.call(["mail", "ls", "--all"])).json;
    mine = all?.messages?.find((m) => m.id === id) ?? null;
    thread = all?.threads?.find((th) => th.id === mine?.thread) ?? null;
    answer = all?.messages?.find((m) => m.in_reply_to === id) ?? null;
    if (answer) break;
    await sleep(1000);
  }
  out.letter = mine ? { id, state: mine.state, attempts: mine.attempts } : null;
  out.woke = thread?.terminal ?? null;
  out.answer = answer ? { id: answer.id, from: answer.from, text: answer.text.slice(0, 200) } : null;
  out.seconds = Math.round((Date.now() - t0) / 1000);
  if (!out.woke) problems.push("the letter didn't wake the bot (no terminal on its conversation)");
  if (!answer) problems.push(`no answer in ${out.seconds}s (letter ${mine?.state ?? "missing"})`);
  else if (!answer.text.includes(nonce)) problems.push(`the answer doesn't say ${nonce}: ${answer.text.slice(0, 80)}`);
  else if (!String(answer.from).startsWith("bot:smoke")) problems.push(`the answer came from ${answer.from}, not the bot`);
  if (mine && answer && mine.state !== "answered") problems.push(`the letter is ${mine.state}, not answered`);
  // The bot chats read the agent's steps from this session's Claude Code transcript: its format still as they expect.
  if (answer) {
    // The chat as the window has it: the conversation `qc bots` lists for the thread, its letters.
    const listedNow = (await core.call(["bots"])).json?.bots?.find((b) => b.id === "smoke");
    const chat = mods.chats.chatsOf(listedNow).find((c) => c.thread === mine?.thread);
    const letters = chat ? mods.chats.lettersOf(all, chat.address, chat.thread) : [];
    const t = chat ? await checkTranscript(dir, { address: chat.address, letters }, id, mods.chats) : { file: null, by: null, problems: [`qc bots lists no conversation of smoke for ${mine?.thread}`] };
    out.transcript = t.file;
    out.transcriptBy = t.by;
    problems.push(...t.problems.map((p) => `transcript (the bot chats' steps): ${p}`));
  }
  if (problems.length && thread?.terminal) out.screen = (await run(core.qc, ["read", thread.terminal], { env: core.env, cwd: "/" })).stdout.split("\n").filter((l) => l.trim()).slice(-15);
  return { ok: problems.length === 0, ...out, problems };
}

/**
 * The bot's Claude Code transcript (in its folder's project, as Claude Code names it)
 * of `chat` ({ address, letters }), found as the bot chat finds it, checked for what
 * the chat reads, with the reply to letter `id`: `{ file, by, problems }` (`by`: the
 * tags it was found by). The reply's result lands a moment after the core sees the
 * answer: tried for 30 s.
 */
async function checkTranscript(dir, chat, id, model) {
  const names = new Set([dir, realpathSync(dir)].map((d) => model.projectDir(d)));
  const t0 = Date.now();
  const tags = model.transcriptNeedles(chat.address, chat.letters).map((n) => n.replaceAll('\\"', '"'));
  let last = { file: null, by: null, problems: [`no transcript under ~/.claude/projects/{${[...names].join(",")}} holds the chat's tags (${tags.join(" or ")})`] };
  while (Date.now() - t0 < 30_000) {
    const files = [];
    for (const n of names) {
      const p = join(HOME, ".claude", "projects", n);
      if (!existsSync(p)) continue;
      for (const f of readdirSync(p).filter((x) => x.endsWith(".jsonl"))) files.push({ path: join(p, f), text: readFileSync(join(p, f), "utf8") });
    }
    const found = transcriptOf(files, chat, model);
    if (found) last = { file: found.path, by: found.by, problems: transcriptProblems(found.text, id, model) };
    if (found && !last.problems.length) break;
    await sleep(2000);
  }
  return last;
}

// ------------------------------------------------------------ Haiku spent

/** Claude's transcripts of the sessions started in `work`: messages per model, tokens. */
function spent(work) {
  const projects = join(HOME, ".claude", "projects");
  const prefix = work.replace(/[^A-Za-z0-9]/g, "-");
  const ids = new Map();
  let dirs = [];
  try { dirs = readdirSync(projects).filter((d) => d.startsWith(prefix)); } catch { /* none */ }
  for (const d of dirs) {
    for (const f of readdirSync(join(projects, d)).filter((n) => n.endsWith(".jsonl"))) {
      for (const line of readFileSync(join(projects, d, f), "utf8").split("\n")) {
        let e;
        try { e = JSON.parse(line); } catch { continue; }
        if (e?.type !== "assistant" || !e.message?.id) continue;
        ids.set(e.message.id, { model: e.message.model, usage: e.message.usage ?? {} });
      }
    }
  }
  const byModel = {};
  const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  for (const { model, usage } of ids.values()) {
    byModel[model] = (byModel[model] ?? 0) + 1;
    tokens.input += usage.input_tokens ?? 0;
    tokens.output += usage.output_tokens ?? 0;
    tokens.cacheRead += usage.cache_read_input_tokens ?? 0;
    tokens.cacheWrite += usage.cache_creation_input_tokens ?? 0;
  }
  return { messages: ids.size, byModel, tokens, transcripts: dirs.map((d) => join(projects, d)) };
}

// ------------------------------------------------------------ main

const pad = (n) => String(n).padStart(2, "0");
const stamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

async function main() {
  const o = options(process.argv.slice(2));
  const startedAt = new Date();
  const runId = `run-${stamp(startedAt)}-${pad(startedAt.getHours())}${pad(startedAt.getMinutes())}${pad(startedAt.getSeconds())}-${process.pid}`;
  const work = join(o.work, runId);
  mkdirSync(work, { recursive: true });
  const report = { date: startedAt.toISOString(), host: process.platform, app: { dir: o.app, commit: spawnSync("git", ["-C", o.app, "rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim() || null }, checks: {} };
  let core = null;
  const cleanup = async () => {
    if (core) { const c = core; core = null; await c.stop().catch(() => {}); }
    if (!o.keep) rmSync(work, { recursive: true, force: true });
  };
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { cleanup().finally(() => process.exit(130)); });
  const watchdog = setTimeout(() => { console.error(`cli-smoke: over ${DEADLINE_MS / 60000} minutes, stopping`); cleanup().finally(() => process.exit(2)); }, DEADLINE_MS);

  try {
    report.versions = await versions();
    const mods = await modCode(o.app);
    const want = (c) => o.only.includes(c);
    const guard = async (name, fn) => {
      const t = Date.now();
      try { report.checks[name] = await fn(); } catch (e) { report.checks[name] = { ok: false, problems: [`crashed: ${e?.stack ?? e}`] }; }
      report.checks[name].seconds = Math.round((Date.now() - t) / 1000);
    };
    const local = [];
    if (want("flags")) local.push(guard("flags", () => checkFlags(mods)));
    if (want("limits")) local.push(guard("limits", () => checkLimits(mods)));
    if (want("accounts")) local.push(guard("accounts", () => checkAccounts(mods, work)));
    await Promise.all(local);
    if ((want("status") || want("bot")) && o.coreError) {
      report.checks.core = { ok: false, problems: [o.coreError] };
    } else if (want("status") || want("bot")) {
      core = new Core(o.qc, work);
      await core.start();
      report.core = { bin: o.qc, version: core.version, commit: o.coreCommit ?? null, buildSeconds: o.buildSeconds ?? null };
      if (want("status")) await guard("status", () => checkStatus(core, mods, work));
      if (want("bot")) await guard("bot", () => checkBot(core, mods));
    }
  } catch (e) {
    report.checks.run = { ok: false, problems: [String(e?.message ?? e)] };
  } finally {
    await cleanup();
    clearTimeout(watchdog);
  }
  report.haiku = spent(work);
  report.seconds = Math.round((Date.now() - startedAt.getTime()) / 1000);
  const failed = Object.entries(report.checks).filter(([, c]) => !c.ok);
  report.result = failed.length ? "FAIL" : "PASS";
  report.failed = failed.map(([name, c]) => ({ check: name, problems: c.problems }));

  mkdirSync(o.out, { recursive: true });
  let file = join(o.out, `${stamp(startedAt)}.json`);
  if (existsSync(file)) file = join(o.out, `${stamp(startedAt)}_${pad(startedAt.getHours())}${pad(startedAt.getMinutes())}${pad(startedAt.getSeconds())}.json`);
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);

  const v = report.versions ?? {};
  for (const [name, c] of failed) for (const p of c.problems) console.log(`  ${name}: ${p}`);
  console.log(`cli-smoke: ${Object.keys(report.checks).map((k) => `${k}=${report.checks[k].ok ? "ok" : "FAIL"}`).join(" ")} haiku=${report.haiku.messages} ${report.seconds}s report=${file}`);
  const why = failed.map(([name, c]) => `${name}(${c.problems[0] ?? "?"}${c.problems.length > 1 ? ` +${c.problems.length - 1}` : ""})`).join("; ");
  console.log(`cli-smoke: ${stamp(startedAt)} claude=${v.claude ?? "none"} codex=${v.codex ?? "none"} agy=${v.agy ?? "none"} ${report.result}${why ? ` ${why}` : ""}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(`cli-smoke: ${e?.message ?? e}`);
  process.exit(2);
});
