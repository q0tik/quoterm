// A bot's folder, as the core's bots plan freezes it (quoterm-core
// docs/plans/bots.md §11.1): `<config>/quoterm-core/bots/<id>/` (`herdr-core`
// for a core from before the rename, see conversations/core.js) with bot.md
// (a template's line header plus the conversation's opening as its body),
// SOUL.md, MEMORY.md, memory/, .agents/skills/, .agents/mcp.json, routines/,
// avatar.png + avatar.txt and avatars/. The app writes AGENTS.md (the body and
// pointers to SOUL and MEMORY) and links CLAUDE.md to it.
//
// The pure half (parse, write, the command an agent runs) takes no host; the
// rest reads and writes through `herdr` (readTextFile, writeTextFile, exec),
// so the settings, the importer, "Open" and the panel share one reader.
import { appHome, exec, home, launchArgv, launchPermissions, launchSkill, readTextFile, writeTextFile, window as appWindow } from "herdr";
import { argvAs, accountsOf, parseRegistry } from "./registry.js";
import { call, configName, named } from "../conversations/core.js";

/** A bot's id: its folder's name, never changed. */
export const ID = /^[a-z0-9][a-z0-9-]{0,31}$/;

/** bot.md's header fields in the order the app writes them; others are kept after them. */
export const FIELDS = ["name", "description", "command", "cwd", "agent", "model", "effort", "account", "permissions", "paused", "ready", "submit", "stop", "paste_gap_ms"];
export const AGENTS = ["claude", "codex", "agy", "pi", "other"];
/** A bot's permissions: `inherit` follows Settings → Agents (the app keeps its command in step,
 *  see syncInherited); the others are its own. bot.md without the field means `ask`, as before. */
export const PERMISSIONS = ["inherit", "ask", "accept-edits", "auto", "full"];
/** Each bot permission as a launch mode (launchArgv; programs.json's `permissions`). */
export const LAUNCH_MODE = { ask: "ask", "accept-edits": "accept-edits", auto: "auto", full: "full-access" };
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

// ---------------------------------------------------------------- bot.md

/**
 * bot.md as `{ fields, order, body, error }`. The header is herdr-core's
 * template format: `---`, `key: value` lines (the value is the literal text
 * after the first colon, trimmed), `---`. Unknown fields are kept. `error`
 * says why the core would refuse it (no header, no name, no command), as
 * `qc bots` reports it: such a bot shows but doesn't start.
 */
export function parseBotMd(text) {
  const src = String(text ?? "").replace(/^﻿/, "").replace(/\r\n/g, "\n");
  const lines = src.split("\n");
  const fields = {};
  const order = [];
  if (lines[0]?.trim() !== "---") return { fields, order, body: src.trim(), error: "bot.md has no header (--- … ---)" };
  let end = -1;
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim() === "---") { end = i; break; }
    if (!line.trim()) continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim();
    if (!key) continue;
    if (!(key in fields)) order.push(key);
    fields[key] = line.slice(colon + 1).trim();
  }
  if (end < 0) return { fields, order, body: "", error: "bot.md's header doesn't end (no closing ---)" };
  const body = lines.slice(end + 1).join("\n").replace(/^\n+/, "").replace(/\s+$/, "");
  const error = !fields.name ? "bot.md has no name" : !fields.command ? "bot.md has no command" : null;
  return { fields, order, body, error };
}

// A value stays on its line: the format has no multi-line values or quotes.
const oneLine = (v) => String(v ?? "").replace(/[\r\n]+/g, " ").trim();

/** bot.md's text: the known fields in FIELDS order, then any others as they were; empty ones left out. */
export function writeBotMd(fields, body, order = []) {
  const keys = [...FIELDS.filter((k) => k in fields), ...order.filter((k) => !FIELDS.includes(k) && k in fields), ...Object.keys(fields).filter((k) => !FIELDS.includes(k) && !order.includes(k))];
  const head = keys.filter((k) => oneLine(fields[k]) !== "" && /^[A-Za-z0-9_-]+$/.test(k)).map((k) => `${k}: ${oneLine(fields[k])}`);
  const text = String(body ?? "").replace(/\r\n/g, "\n").replace(/\s+$/, "");
  return `---\n${head.join("\n")}\n---\n${text ? `${text}\n` : ""}`;
}

/** bot.md with some fields changed (null or "" removes one) and, when given, a new body. */
export function updateBotMd(text, changes, body) {
  const parsed = parseBotMd(text);
  const fields = { ...parsed.fields };
  for (const [k, v] of Object.entries(changes ?? {})) {
    if (v == null || oneLine(v) === "") delete fields[k];
    else fields[k] = oneLine(v);
  }
  return writeBotMd(fields, body ?? parsed.body, parsed.order);
}

/** The opening a new bot starts with: who it is and where its soul and memory are. */
export const defaultBody = (name) =>
  `You are the bot ${name}. Who you are and how you work is in SOUL.md, your memory in MEMORY.md (one line per fact, details in memory/). Keep MEMORY.md current.`;

/** AGENTS.md, which the app writes: the body of bot.md, then where the soul and memory are. */
export function agentsMd(body) {
  return [
    "<!-- Written by Quoterm from bot.md; edit bot.md (the body) or the bot's settings instead. -->",
    "",
    String(body ?? "").trim(),
    "",
    "## Your files",
    "",
    "- Who you are: [SOUL.md](SOUL.md). Read it first.",
    "- What you remember: [MEMORY.md](MEMORY.md), details in `memory/`. Add what you learn; one line per fact.",
    "- Skills: `.agents/skills/`. Tools (MCP): `.agents/mcp.json`.",
    "",
  ].join("\n");
}

// ---------------------------------------------------------------- the command

const SAFE = /^[A-Za-z0-9_@%+=:,./-]+$/;
/** One shell word, quoted only when it has to be. */
export const shQuote = (s) => (SAFE.test(String(s)) ? String(s) : `'${String(s).replace(/'/g, `'\\''`)}'`);
export const shJoin = (argv) => argv.map(shQuote).join(" ");

/**
 * The command the core runs for a bot (`command:` in bot.md), from its
 * settings: `{ agent, model, effort, permissions, account }`. The app builds
 * it; the core knows no vendors. Permission flags, the agent's own arguments
 * and environment and any command's arguments come from Settings → Agents
 * through `launch` (the host's launchArgv, as every terminal the app starts
 * gets them, with the agent's qc skill): a bot's own permissions win over the
 * settings' mode, `inherit` takes it. A Codex bot always gets `--disable image_generation`: pictures
 * only come from the owner's button. `account` is an id from Settings →
 * Accounts (`registry`, shared "quoterm.accounts"): its folder goes in through
 * `env`, as the New menu does. `other` keeps `custom` (the command the person
 * typed) as it is.
 */
export function buildCommand(s, registry = null, homeDir = "", launch = launchArgv) {
  const agent = AGENTS.includes(s?.agent) ? s.agent : "claude";
  const model = oneLine(s?.model);
  const effort = EFFORTS.includes(s?.effort) ? s.effort : "";
  const perm = PERMISSIONS.includes(s?.permissions) ? s.permissions : "ask";
  let argv;
  if (agent === "claude") {
    argv = ["claude"];
    if (model) argv.push("--model", model);
    if (effort) argv.push("--effort", effort);
  } else if (agent === "codex") {
    argv = ["codex", "--no-daemon"];
    if (model) argv.push("-m", model);
    if (effort) argv.push("-c", `model_reasoning_effort=${effort}`);
  } else if (agent === "agy") {
    argv = ["agy"];
    if (model) argv.push("--model", model);
    if (effort) argv.push("--effort", effort);
  } else if (agent === "pi") {
    argv = ["pi"];
    if (model) argv.push("--model", model);
  } else {
    return oneLine(s?.custom);
  }
  const reg = registry ? parseRegistry(registry) : null;
  const account = s?.account ? accountsOf(reg, agent, { hidden: true }).find((a) => a.id === s.account) : null;
  if (account) argv = argvAs(account, argv, homeDir);
  // Pi has no permission modes; the rest say theirs (a bot's own "ask" stays ask whatever the settings say).
  const own = agent === "pi" || perm === "inherit" ? null : LAUNCH_MODE[perm];
  argv = launch(argv, { permissions: own });
  if (agent === "codex") argv.push("--disable", "image_generation");
  return shJoin(argv);
}

/**
 * A command's words as sh splits them ('…', "…", \\), or null when it is more
 * than plain words: variables, substitutions, pipes, redirections, globs, `~`,
 * a comment or an unclosed quote. Such a command is the person's own.
 */
export function shellWords(text) {
  const s = String(text ?? "");
  const words = [];
  let w = null;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (/\s/.test(c)) {
      if (w !== null) words.push(w);
      w = null;
    } else if (c === "'") {
      const end = s.indexOf("'", i + 1);
      if (end < 0) return null;
      w = (w ?? "") + s.slice(i + 1, end);
      i = end;
    } else if (c === '"') {
      let out = "";
      let j = i + 1;
      for (; j < s.length && s[j] !== '"'; j += 1) {
        if (s[j] === "$" || s[j] === "`") return null;
        if (s[j] === "\\" && '"\\$`'.includes(s[j + 1] ?? "x")) j += 1;
        out += s[j];
      }
      if (j >= s.length) return null;
      w = (w ?? "") + out;
      i = j;
    } else if (c === "\\") {
      if (i + 1 >= s.length) return null;
      i += 1;
      w = (w ?? "") + s[i];
    } else if ("$`;|&<>(){}*?[".includes(c) || ((c === "~" || c === "#") && w === null)) {
      return null;
    } else {
      w = (w ?? "") + c;
    }
  }
  if (w !== null) words.push(w);
  return words;
}

/** The program word of a command line (after `env NAME=value ...`), or "". */
export function programOf(command) {
  const words = shellWords(command) ?? [];
  let i = words[0] === "env" ? 1 : 0;
  while (i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i])) i += 1;
  return (words[i] ?? "").split("/").pop();
}

const FOLLOWING = ["claude", "codex", "agy"];

/** Whether an inheriting bot's command can follow Settings → Agents: plain words that
 *  start its agent (Claude, Codex, Antigravity). Else it's the person's own and stays. */
export function followsSettings(fields) {
  return FOLLOWING.includes(fields?.agent) && shellWords(fields?.command) !== null && programOf(fields.command) === fields.agent;
}

/**
 * bot.md with its command in step with what the app gives its agent now, or null
 * when it stays: only a bot whose command `followsSettings`. A bot whose
 * permissions are `inherit` gets its permission flags swapped for what Settings →
 * Agents says (`permit`: the host's launchPermissions); every such bot gets its
 * agent's qc skill when it hasn't got it (`skill`: the host's launchSkill).
 * Every other word of the command (an MCP config, a system prompt file) stays.
 */
export function inheritedUpdate(text, permit = launchPermissions, skill = launchSkill) {
  const { fields, error } = parseBotMd(text);
  if (error || !followsSettings(fields)) return null;
  const words = shellWords(fields.command);
  const next = skill(fields.permissions === "inherit" ? permit(words, { permissions: null }) : words);
  if (JSON.stringify(next) === JSON.stringify(words)) return null;
  return updateBotMd(text, { command: shJoin(next) });
}

/** A bot's settings as the screen edits them, from bot.md's fields. */
export function settingsOf(fields) {
  const f = fields ?? {};
  return {
    name: f.name ?? "",
    description: f.description ?? "",
    agent: AGENTS.includes(f.agent) ? f.agent : f.command ? "other" : "claude",
    model: f.model ?? "",
    effort: EFFORTS.includes(f.effort) ? f.effort : "",
    permissions: PERMISSIONS.includes(f.permissions) ? f.permissions : "ask",
    account: f.account ?? "",
    cwd: f.cwd ?? "",
    custom: f.command ?? "",
  };
}

/** bot.md field changes for saved settings: the fields and the command built from them. */
export function fieldsFor(s, registry, homeDir) {
  const command = buildCommand(s, registry, homeDir);
  return {
    name: oneLine(s.name),
    description: oneLine(s.description),
    command,
    cwd: oneLine(s.cwd),
    agent: s.agent,
    model: s.agent === "other" ? "" : oneLine(s.model),
    effort: s.agent === "other" || s.agent === "pi" ? "" : s.effort,
    account: s.agent === "claude" || s.agent === "codex" ? s.account : "",
    permissions: s.agent === "other" || s.agent === "pi" ? "" : s.permissions,
  };
}

// ---------------------------------------------------------------- where

const isWindows = () => appWindow()?.platform === "windows";
const sep = () => (isWindows() ? "\\" : "/");
export const join = (...parts) => parts.join(sep());

let rootCache = null;
/** `<config>/quoterm-core/bots` (`herdr-core/bots` for an older core): $XDG_CONFIG_HOME
 *  (else ~/.config), %APPDATA% on Windows; as the core finds it. */
export async function botsRoot() {
  if (rootCache) return rootCache;
  const r = isWindows()
    ? await exec("cmd", ["/c", "echo %XDG_CONFIG_HOME%|%APPDATA%"]).catch(() => null)
    : await exec("sh", ["-c", 'printf %s "${XDG_CONFIG_HOME:-}"']).catch(() => null);
  const out = (r?.stdout ?? "").trim();
  let base;
  if (isWindows()) {
    const [xdg, appdata] = out.split("|");
    base = xdg && !xdg.includes("%") ? xdg : appdata;
  } else base = out || `${home()}/.config`;
  await named();
  rootCache = join(base, configName(), "bots");
  return rootCache;
}
/** For tests: forget the cached root. */
export const resetRoot = (root = null) => { rootCache = root; };

export const botDir = (root, id) => join(root, id);

// ---------------------------------------------------------------- reading

/**
 * The bots on disk: `[{ id, dir, name, description, agent, avatar, error }]`,
 * by id. A folder without bot.md is skipped; one whose bot.md doesn't parse
 * shows with `error`. `avatar` is the avatar's path and its change stamp.
 */
export async function listFolders(root) {
  const r = await exec("sh", ["-c", LIST, "sh", root]).catch(() => null);
  if (!r || r.code !== 0) return [];
  const out = [];
  for (const line of r.stdout.split("\n")) {
    const [id, stamp] = line.split("\t");
    if (!ID.test(id ?? "")) continue;
    const dir = botDir(root, id);
    const text = await readTextFile(join(dir, "bot.md")).catch(() => null);
    if (text == null) continue;
    const { fields, error } = parseBotMd(text);
    out.push({
      id, dir, error,
      name: fields.name || id,
      description: fields.description ?? "",
      agent: fields.agent ?? null,
      paused: /^(yes|true|1)$/i.test(fields.paused ?? ""),
      avatar: stamp && stamp !== "-" ? { path: join(dir, "avatar.png"), stamp } : null,
    });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}
// Each folder with a bot.md: its name, a tab, and the avatar's mtime-size or "-".
const LIST = `cd "$1" 2>/dev/null || exit 0
for d in */; do d=\${d%/}; [ -f "$d/bot.md" ] || continue
  if [ -f "$d/avatar.png" ]; then s=$(ls -ln "$d/avatar.png" | awk '{print $5}'); m=$(date -r "$d/avatar.png" +%s 2>/dev/null || stat -c %Y "$d/avatar.png"); printf '%s\\t%s-%s\\n' "$d" "$m" "$s"
  else printf '%s\\t-\\n' "$d"; fi
done`;

/**
 * The bots as the core lists them (`qc bots --json`, §11.3): its array, or
 * null when this core has no list to give (an older core: no such command or
 * method; or no core at all). Null means: find the bots the old way, by their
 * folders and terminals (`listBots` without `core`).
 */
export async function coreBots(qc) {
  const r = await call(["bots"], [], qc ?? undefined);
  return r.ok && Array.isArray(r.json?.bots) ? r.json.bots : null;
}

/** One bot's files: `{ id, dir, text, fields, order, body, error, soul, memory }` (texts null when absent). */
export async function readBot(root, id) {
  if (!ID.test(id)) throw new Error(`not a bot id: ${id}`);
  const dir = botDir(root, id);
  const [text, soul, memory] = await Promise.all(["bot.md", "SOUL.md", "MEMORY.md"].map((f) => readTextFile(join(dir, f)).catch(() => null)));
  const parsed = text == null ? { fields: {}, order: [], body: "", error: "no bot.md" } : parseBotMd(text);
  return { id, dir, text, soul, memory, ...parsed };
}

// ---------------------------------------------------------------- writing

/** Writes a file of the bot's folder if it still holds `expected` (null: a new file). */
export async function writeFile(dir, name, text, expected) {
  await writeTextFile(join(dir, name), text, expected);
  return text;
}

/**
 * Saves bot.md (only if it still holds `expected`), then the files the app
 * keeps from it: AGENTS.md from the body and the links (CLAUDE.md ->
 * AGENTS.md, .claude/skills -> ../.agents/skills, .mcp.json ->
 * .agents/mcp.json). Returns the new text.
 */
export async function saveBotMd(dir, text, expected) {
  await writeTextFile(join(dir, "bot.md"), text, expected);
  await writeAgentsMd(dir, parseBotMd(text).body);
  return text;
}

export async function writeAgentsMd(dir, body) {
  const path = join(dir, "AGENTS.md");
  const old = await readTextFile(path).catch(() => null);
  const next = agentsMd(body);
  if (old !== next) await writeTextFile(path, next, old);
  await links(dir);
}

/** The folder's links and folders (idempotent; never replaces a real file). */
export async function links(dir) {
  if (isWindows()) return;
  await exec("sh", ["-c", LINKS, "sh", dir]).catch(() => null);
}
const LINKS = `cd "$1" || exit 1
mkdir -p memory routines avatars .agents/skills .claude
[ -e .agents/mcp.json ] || printf '{"mcpServers": {}}\\n' > .agents/mcp.json
[ -e CLAUDE.md ] || [ -L CLAUDE.md ] || ln -s AGENTS.md CLAUDE.md
[ -e .claude/skills ] || [ -L .claude/skills ] || ln -s ../.agents/skills .claude/skills
[ -e .mcp.json ] || [ -L .mcp.json ] || ln -s .agents/mcp.json .mcp.json`;

/**
 * Makes a new bot's folder: bot.md from `fields` (name and command at
 * least), empty SOUL.md and MEMORY.md, AGENTS.md and the links. Refuses an id
 * that is taken or malformed.
 */
export async function createBot(root, id, fields, body) {
  if (!ID.test(id)) throw new Error("A bot's id is 1-32 of a-z, 0-9 and -, starting with a letter or digit");
  const dir = botDir(root, id);
  const taken = await readTextFile(join(dir, "bot.md")).catch(() => null);
  if (taken != null) throw new Error(`There is already a bot ${id}`);
  await exec("mkdir", ["-p", dir]);
  await writeTextFile(join(dir, "bot.md"), writeBotMd(fields, body ?? defaultBody(fields.name || id)), null);
  for (const f of ["SOUL.md", "MEMORY.md"]) {
    if ((await readTextFile(join(dir, f)).catch(() => null)) == null) await writeTextFile(join(dir, f), f === "SOUL.md" ? `# ${fields.name || id}\n` : "# Memory\n", null);
  }
  await writeAgentsMd(dir, body ?? defaultBody(fields.name || id));
  return dir;
}

/**
 * Brings every bot that follows Settings → Agents in step (inheritedUpdate:
 * permission flags, the qc skill), each only if its bot.md didn't change meanwhile. The
 * bots panel runs it with each read of the folders (on start, on a change
 * under them, at least every 15 s) when Settings → Agents changed.
 * `folders`: a listing already read (listFolders). Returns `{ changed }` (the
 * ids it rewrote) and `failed` (bots someone wrote meanwhile: the next pass).
 */
export async function syncInherited(root, permit = launchPermissions, folders = null, skill = launchSkill) {
  const changed = [];
  let failed = 0;
  for (const f of folders ?? (await listFolders(root))) {
    const text = await readTextFile(join(f.dir, "bot.md")).catch(() => null);
    if (text == null) continue;
    const next = inheritedUpdate(text, permit, skill);
    if (!next) continue;
    try {
      await saveBotMd(f.dir, next, text);
      changed.push(f.id);
    } catch {
      // Someone wrote it meanwhile: the next pass reads theirs.
      failed += 1;
    }
  }
  return { changed, failed };
}

// ---------------------------------------------------------------- the avatar on screen

/**
 * The avatar as an image() path. Images come from the app's folder only (a
 * link out of it isn't drawn), so the bot's avatar.png is copied to
 * `<app>/.bots/avatars/<id>-<stamp>.png`: a new picture gets a new name and
 * shows at once. `avatar` is a listing's `{ path, stamp }`; null without one.
 */
export async function avatarAsset(id, avatar) {
  if (!avatar || !ID.test(id)) return null;
  const rel = `.bots/avatars/${id}-${String(avatar.stamp).replace(/[^0-9a-z-]/gi, "")}.png`;
  const r = await exec("sh", ["-c", AVATAR, "sh", appHome(), rel, avatar.path, id]).catch(() => null);
  return r?.code === 0 ? rel : null;
}
/** Brings `cache` (bot id → `{ key, path }`) up to the folders' avatars: a picture new or
 *  changed since is copied (avatarAsset), the rest kept. The sidebar and the chat window both
 *  draw the bot's face from it, so they show the same picture. */
export async function refreshAvatars(cache, folders) {
  for (const f of folders ?? []) {
    const key = f.avatar ? `${f.id}:${f.avatar.stamp}` : null;
    if (key && cache.get(f.id)?.key === key) continue;
    cache.set(f.id, { key, path: key ? await avatarAsset(f.id, f.avatar) : null });
  }
  return cache;
}

const AVATAR = `cd "$1" || exit 1; mkdir -p .bots/avatars
[ -e "$2" ] && exit 0
# Only this bot's earlier pictures (<id>-<mtime>-<size>.png), not a bot whose id starts with it (cto, cto-2).
for old in .bots/avatars/"$4"-*.png; do
  b=\${old##*/}; printf '%s\\n' "$b" | grep -Eq "^$4-[0-9]+-[0-9]+\\.png$" && rm -f "$old"
done
cp "$3" "$2"`;

/** Two letters for a bot without a picture: the name's first letters, skipping a [ROLE] prefix. */
export function initials(name) {
  const words = String(name ?? "").replace(/^\[[^\]]*\]\s*/, "").split(/[\s_-]+/).filter(Boolean);
  const two = words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2);
  return two.toUpperCase();
}

/** A steady color per bot id, from the theme's ANSI colors. */
export function tint(t, id) {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return t[`ansi${1 + (h % 6)}`] ?? t.accent;
}
