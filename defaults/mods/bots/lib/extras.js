// The rest of a bot's folder (plan §4.2, §11.1): its skills, its MCP servers,
// what it notifies the owner about, whether it's paused, and a new bot's id.
// Pure helpers first; the folder is read and written through `herdr`.
import { exec, readTextFile, writeTextFile } from "herdr";
import { ID, join, parseBotMd } from "./botfiles.js";

// ---------------------------------------------------------------- a new bot's id

/** An id from a name: latin letters and digits kept, the rest a dash; "" when nothing latin is left. */
export function idFrom(name) {
  const id = String(name ?? "").toLowerCase().normalize("NFKD").replace(/\[[^\]]*\]/g, " ")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-+$/, "");
  return ID.test(id) ? id : "";
}

// ---------------------------------------------------------------- notifications and pause

/** What a bot can tell the owner about (§4.2), in bot.md's `notify:` as a list; absent = all. */
export const NOTIFY = [
  ["blocked", "Needs permission", "It stopped to ask you something."],
  ["done", "Task done", "It finished a task."],
  ["failed", "Couldn't finish", "It gave up or its agent exited with an error."],
  ["owed", "Ended a turn without answering", "Mail to it went unanswered (herdr-core's bots)."],
  ["digest", "Daily: waiting for you", "Once a day, what has waited on you for more than a day."],
];
const KINDS = NOTIFY.map(([k]) => k);

/** The kinds turned on, from bot.md's fields. */
export function notifyOf(fields) {
  const v = fields?.notify;
  if (v == null || v === "") return new Set(KINDS);
  if (v === "none") return new Set();
  return new Set(String(v).split(/[\s,]+/).filter((k) => KINDS.includes(k)));
}

/** bot.md's `notify:` for a set of kinds: "" (the default, all) when all are on, "none" when none. */
export function notifyField(on) {
  const list = KINDS.filter((k) => on.has(k));
  return list.length === KINDS.length ? "" : list.length ? list.join(" ") : "none";
}

/** Whether bot.md says the bot is paused (`paused: yes`). */
export const pausedOf = (fields) => /^(yes|true|1)$/i.test(String(fields?.paused ?? ""));

// ---------------------------------------------------------------- MCP servers

/** Shell words of a command line (quotes and backslashes as sh reads them, no expansion). */
export function words(line) {
  const out = [];
  let cur = null;
  let q = null;
  const s = String(line ?? "");
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (q === "'") { if (c === "'") q = null; else cur += c; continue; }
    if (q === '"') {
      if (c === '"') q = null;
      else if (c === "\\" && i + 1 < s.length && '"\\$`'.includes(s[i + 1])) cur += s[++i];
      else cur += c;
      continue;
    }
    if (/\s/.test(c)) { if (cur != null) { out.push(cur); cur = null; } continue; }
    cur ??= "";
    if (c === "'" || c === '"') q = c;
    else if (c === "\\" && i + 1 < s.length) cur += s[++i];
    else cur += c;
  }
  if (q) throw new Error("A quote isn't closed");
  if (cur != null) out.push(cur);
  return out;
}

/** The servers in `.agents/mcp.json` text, sorted: `[{ name, command?, args?, url?, env? }]`. Throws on bad JSON. */
export function parseMcp(text) {
  if (text == null || !text.trim()) return [];
  const v = JSON.parse(text);
  const servers = v?.mcpServers && typeof v.mcpServers === "object" ? v.mcpServers : {};
  return Object.entries(servers).map(([name, s]) => ({ name, ...s })).sort((a, b) => a.name.localeCompare(b.name));
}

/** A server from a command line or a URL. `name`: letters, digits, - and _. */
export function serverFrom(name, line) {
  const n = String(name ?? "").trim();
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(n)) throw new Error("A server's name is letters, digits, - and _");
  const l = String(line ?? "").trim();
  if (!l) throw new Error("Give the server's command or URL");
  if (/^https?:\/\//.test(l)) return { name: n, type: "http", url: l };
  const [command, ...args] = words(l);
  return { name: n, command, args };
}

/** `.agents/mcp.json` for these servers. */
export function mcpJson(servers) {
  const mcpServers = {};
  for (const { name, ...s } of servers) mcpServers[name] = s;
  return `${JSON.stringify({ mcpServers }, null, 2)}\n`;
}

const tomlString = (s) => JSON.stringify(String(s));
const tomlKey = (k) => (/^[A-Za-z0-9_-]+$/.test(k) ? k : tomlString(k));

/** `.codex/config.toml` the app writes from mcp.json (Codex reads a project's own config). */
export function codexToml(servers) {
  const lines = ["# Written by Quoterm from .agents/mcp.json; edit the bot's MCP servers in its card instead.", ""];
  for (const s of servers) {
    lines.push(`[mcp_servers.${tomlKey(s.name)}]`);
    if (s.url) lines.push(`url = ${tomlString(s.url)}`);
    if (s.command) lines.push(`command = ${tomlString(s.command)}`);
    if (s.args?.length) lines.push(`args = [${s.args.map(tomlString).join(", ")}]`);
    const env = s.env && typeof s.env === "object" ? Object.entries(s.env) : [];
    if (env.length) lines.push(`env = { ${env.map(([k, v]) => `${tomlKey(k)} = ${tomlString(v)}`).join(", ")} }`);
    lines.push("");
  }
  return lines.join("\n");
}

/** The bot's MCP servers and the text they were read from. */
export async function readMcp(dir) {
  const text = await readTextFile(join(dir, ".agents", "mcp.json")).catch(() => null);
  return { text, servers: parseMcp(text) };
}

async function put(path, text) {
  const old = await readTextFile(path).catch(() => null);
  if (old !== text) await writeTextFile(path, text, old);
}

/**
 * Saves the servers: `.agents/mcp.json` (only if it still holds `expected`),
 * then the files each agent reads, as `uh sync` does: `.mcp.json` is a link to
 * it (Claude), `.codex/config.toml` (Codex) and `.agents/mcp_config.json`
 * (Antigravity) are written from it. Returns the new mcp.json text.
 */
export async function saveMcp(dir, servers, expected) {
  const text = mcpJson(servers);
  await exec("mkdir", ["-p", join(dir, ".agents"), join(dir, ".codex")]);
  await writeTextFile(join(dir, ".agents", "mcp.json"), text, expected);
  await put(join(dir, ".codex", "config.toml"), codexToml(servers));
  await put(join(dir, ".agents", "mcp_config.json"), text);
  return text;
}

// ---------------------------------------------------------------- skills

/**
 * The bot's skills: `[{ name, on, link, description }]`. On ones are in
 * `.agents/skills/<name>/`, off ones in `.agents/skills-off/<name>/` (no agent
 * looks there). `link`: where a linked skill lives (the owner's shared ones),
 * null for the bot's own copy.
 */
export async function listSkills(dir) {
  const r = await exec("sh", ["-c", SKILLS, "sh", dir]).catch(() => null);
  if (!r || r.code !== 0) return [];
  const out = [];
  for (const line of r.stdout.split("\n").filter(Boolean)) {
    const [state, name, link] = line.split("\t");
    const md = await readTextFile(join(dir, ".agents", state === "on" ? "skills" : "skills-off", name, "SKILL.md")).catch(() => null);
    out.push({ name, on: state === "on", link: link || null, description: descriptionOf(md) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
const SKILLS = `cd "$1/.agents" 2>/dev/null || exit 0
for state in on off; do
  d=skills; [ $state = off ] && d=skills-off
  [ -d "$d" ] || continue
  for s in "$d"/*; do [ -e "$s/SKILL.md" ] || continue
    l=""; [ -L "$s" ] && l=$(readlink "$s")
    printf '%s\\t%s\\t%s\\n' "$state" "\${s#"$d"/}" "$l"
  done
done`;

/** A SKILL.md's `description:` (its header), or its first line of text. */
export function descriptionOf(md) {
  if (!md) return "";
  const p = parseBotMd(md);
  if (p.fields.description) return p.fields.description;
  return (p.body.split("\n").find((l) => l.trim() && !l.startsWith("#")) ?? "").trim().slice(0, 160);
}

/** Turns a skill on or off: moves it between `.agents/skills/` and `.agents/skills-off/`. */
export async function setSkill(dir, name, on) {
  if (!/^[^/\\]+$/.test(name) || name.startsWith(".")) throw new Error(`not a skill name: ${name}`);
  const r = await exec("sh", ["-c", MOVE, "sh", dir, name, on ? "on" : "off"]);
  if (r.code !== 0) throw new Error((r.stderr || "couldn't move the skill").trim());
}
const MOVE = `cd "$1/.agents" || exit 1
from=skills-off; to=skills; [ "$3" = off ] && { from=skills; to=skills-off; }
[ -e "$from/$2" ] || [ -L "$from/$2" ] || { echo "no skill $2" >&2; exit 1; }
[ -e "$to/$2" ] || [ -L "$to/$2" ] && { echo "there is already a skill $2 in $to" >&2; exit 1; }
mkdir -p "$to" && mv "$from/$2" "$to/$2"`;

/**
 * Adds a skill from a folder (one with a SKILL.md) by a link, so the owner's
 * shared skills stay one copy (§4.2). Its name is the folder's name.
 */
export async function addSkill(dir, folder) {
  const f = String(folder ?? "").replace(/[/\\]+$/, "");
  const name = f.split(/[/\\]/).pop();
  if (!f.startsWith("/") || !name || name.startsWith(".")) throw new Error("Pick a skill's folder");
  if ((await readTextFile(join(f, "SKILL.md")).catch(() => null)) == null) throw new Error(`${name} has no SKILL.md: not a skill`);
  const r = await exec("sh", ["-c", ADD, "sh", dir, f, name]);
  if (r.code !== 0) throw new Error((r.stderr || "couldn't add the skill").trim());
  return name;
}
const ADD = `cd "$1" || exit 1; mkdir -p .agents/skills
for d in skills skills-off; do [ -e ".agents/$d/$3" ] || [ -L ".agents/$d/$3" ] && { echo "there is already a skill $3" >&2; exit 1; }; done
ln -s "$2" ".agents/skills/$3"`;

/** Removes a linked skill (the link only; the owner's folder stays). The bot's own skills are turned off, never deleted. */
export async function unlinkSkill(dir, name, on) {
  const path = join(dir, ".agents", on ? "skills" : "skills-off", name);
  const r = await exec("sh", ["-c", '[ -L "$1" ] && rm "$1" || { echo "only a linked skill is removed" >&2; exit 1; }', "sh", path]);
  if (r.code !== 0) throw new Error((r.stderr || "couldn't remove it").trim());
}

/** The owner's shared skills (`~/.agents/skills/<name>/SKILL.md`) not in the bot yet. */
export async function sharedSkills(homeDir, have) {
  const root = join(homeDir, ".agents", "skills");
  const r = await exec("sh", ["-c", 'cd "$1" 2>/dev/null || exit 0; for s in *; do [ -e "$s/SKILL.md" ] && printf "%s\\n" "$s"; done', "sh", root]).catch(() => null);
  const names = (r?.stdout ?? "").split("\n").filter(Boolean);
  return names.filter((n) => !have.has(n)).map((n) => ({ name: n, path: join(root, n) }));
}
