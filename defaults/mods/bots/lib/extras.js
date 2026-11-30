// The rest of a bot's folder (plan §4.2, §11.1): its skills, its MCP servers,
// whether it's paused, and a new bot's id.
// Pure helpers first; the folder is read and written through `herdr`.
import { exec, home, readTextFile, writeTextFile } from "herdr";
import { ID, join, parseBotMd } from "./botfiles.js";

// ---------------------------------------------------------------- a new bot's id

// Cyrillic letters in Latin, as people usually write them (Kolyamba, not Koliamba), for ids only.
const LATIN = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m",
  н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch", ъ: "",
  ы: "y", ь: "", э: "e", ю: "yu", я: "ya", і: "i", ї: "i", є: "ye", ґ: "g" };

/** A new bot's id from its name, to correct if need be: Cyrillic spelled in Latin, a [ROLE] kept
 *  ("[CTO] Колямба" is cto-kolyamba), anything else a dash; "" when nothing is left. */
export function idFrom(name) {
  const latin = [...String(name ?? "").toLowerCase()].map((c) => LATIN[c] ?? c).join("");
  const id = latin.normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-+$/, "");
  return ID.test(id) ? id : "";
}

// ---------------------------------------------------------------- pause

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

/** The servers in `.agents/mcp.json` text, in file order: `[{ name, command?, args?, url?, env? }]`. Throws on bad JSON. */
export function parseMcp(text) {
  if (text == null || !text.trim()) return [];
  const v = JSON.parse(text);
  const servers = v?.mcpServers && typeof v.mcpServers === "object" ? v.mcpServers : {};
  return Object.entries(servers).map(([name, s]) => ({ name, ...s }));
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

/** `.agents/mcp.json` for these servers, in their order. */
export function mcpJson(servers) {
  const mcpServers = {};
  for (const { name, ...s } of servers) mcpServers[name] = s;
  return `${JSON.stringify({ mcpServers }, null, 2)}\n`;
}

/** The bot's MCP servers and the text they were read from. */
export async function readMcp(dir) {
  const text = await readTextFile(join(dir, ".agents", "mcp.json")).catch(() => null);
  return { text, servers: parseMcp(text) };
}

/** The owner's harness (`uh`, universal-harness): it makes each agent's MCP files from `.agents/mcp.json`. */
export const uhPath = (homeDir) => join(homeDir, "Developer", "universal-harness", "bin", "uh");

/**
 * Saves the servers to `.agents/mcp.json` (only if it still holds `expected`),
 * then has each agent's files made from it, as the owner's rule says (his
 * `~/.agents/AGENTS.md`): by `uh sync <bot folder>` when the harness is there,
 * else by `syncMcp`, which writes byte for byte what `uh sync` writes.
 * Resolves `{ text, by: "uh" | "builtin" }`.
 */
export async function saveMcp(dir, servers, expected, homeDir = home()) {
  const text = mcpJson(servers);
  const canon = join(dir, ".agents", "mcp.json");
  await exec("mkdir", ["-p", join(dir, ".agents")]);
  await writeTextFile(canon, text, expected);
  await exec("chmod", ["600", canon]);
  const uh = uhPath(homeDir);
  if ((await exec("test", ["-x", uh]).catch(() => ({ code: 1 }))).code === 0) {
    const r = await exec(uh, ["sync", dir]);
    if (r.code !== 0) throw new Error(`uh sync: ${(r.stderr || r.stdout).trim()}`);
    return { text, by: "uh" };
  }
  await syncMcp(dir);
  return { text, by: "builtin" };
}

// ---------------------------------------------------------------- `uh sync`, built in
// The same files, bytes and modes as universal-harness's `uh sync <project>`
// (bin/uh, sync_project): the Claude link, the agy JSON, the managed block in
// Codex's config.toml (the rest of that file is kept, a .bak-universal beside
// it), 0600, and the .gitignore lines when a server carries headers or env.

export const UH_BEGIN = "# >>> universal-harness mcp (generated by `uh sync`, не править руками) >>>";
export const UH_END = "# <<< universal-harness mcp <<<";

const tomlStr = (s) => JSON.stringify(String(s));
const tomlKey = (k) => (/^[A-Za-z0-9_-]+$/.test(k) ? k : tomlStr(k));
const tomlInline = (d) => `{ ${Object.entries(d).map(([k, v]) => `${tomlKey(k)} = ${tomlStr(v)}`).join(", ")} }`;
const has = (v) => (Array.isArray(v) ? v.length > 0 : v && typeof v === "object" ? Object.keys(v).length > 0 : Boolean(v));

/** The servers of mcp.json text, as `uh` loads them: in file order, a url without a type is http. */
export function canonServers(text) {
  const servers = JSON.parse(text)?.mcpServers ?? {};
  for (const s of Object.values(servers)) if (s.url && !s.type) s.type = "http";
  return servers;
}

/** Codex's block: `uh`'s codex_block. */
export function codexBlock(servers) {
  const out = [UH_BEGIN];
  for (const [name, s] of Object.entries(servers)) {
    out.push(`[mcp_servers.${tomlKey(name)}]`);
    if (s.url) {
      out.push(`url = ${tomlStr(s.url)}`);
      const hdr = { ...(s.headers ?? {}) };
      const m = /^Bearer \$\{([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(hdr.Authorization ?? "");
      if (m) {
        // "Bearer ${VAR}": the secret stays in the environment, not in the file.
        out.push(`bearer_token_env_var = ${tomlStr(m[1])}`);
        delete hdr.Authorization;
      }
      if (has(hdr)) out.push(`http_headers = ${tomlInline(hdr)}`);
    } else {
      out.push(`command = ${tomlStr(s.command ?? "")}`);
      if (has(s.args)) out.push(`args = [${s.args.map(tomlStr).join(", ")}]`);
      if (has(s.env)) out.push(`env = ${tomlInline(s.env)}`);
      if (s.cwd) out.push(`cwd = ${tomlStr(s.cwd)}`);
    }
    out.push("");
  }
  out.push(UH_END);
  return `${out.join("\n")}\n`;
}

/** `config.toml` with the block put in place of the old one, or added after what is there. */
export function withBlock(old, block) {
  const pat = new RegExp(`${UH_BEGIN.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\s\\S]*?${UH_END.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\n?`, "g");
  if (old.match(pat)) return old.replace(pat, () => block);
  return (old.trim() ? `${old.replace(/\n+$/, "")}\n\n` : "") + block;
}

/** agy's servers: `uh`'s agy_servers (`serverUrl`, SSE through mcp-remote). */
export function agyServers(servers) {
  const out = {};
  for (const [name, s] of Object.entries(servers)) {
    let e;
    if (s.url) {
      if (s.type === "sse") {
        out[name] = { command: "npx", args: ["-y", "mcp-remote", s.url] };
        continue;
      }
      e = { serverUrl: s.url };
      if (has(s.headers)) e.headers = s.headers;
    } else {
      e = { command: s.command ?? "" };
      for (const k of ["args", "env", "cwd"]) if (has(s[k])) e[k] = s[k];
    }
    out[name] = e;
  }
  return out;
}

const sh = (script, ...args) => exec("sh", ["-c", script, "sh", ...args]);

/** `uh sync <dir>` without `uh`: what it writes, how it writes it. */
export async function syncMcp(dir) {
  const canon = join(dir, ".agents", "mcp.json");
  const servers = canonServers(await readTextFile(canon));
  // Claude reads the canon itself: .mcp.json -> .agents/mcp.json (a file there is left alone).
  await sh('cd "$1" && { [ -L .mcp.json ] || [ ! -e .mcp.json ]; } && { [ "$(readlink .mcp.json 2>/dev/null)" = .agents/mcp.json ] || ln -sfn .agents/mcp.json .mcp.json; }', dir);
  // agy: .agents/mcp_config.json, 0600, written only when it changes.
  const agyPath = join(dir, ".agents", "mcp_config.json");
  const agy = `${JSON.stringify({ mcpServers: agyServers(servers) }, null, 2)}\n`;
  const linked = (await sh('[ -L "$1" ]', agyPath)).code === 0;
  const was = linked ? null : await readTextFile(agyPath).catch(() => null);
  if (was !== agy) {
    if (linked) await exec("rm", [agyPath]);
    await writeTextFile(agyPath, agy, was);
    await exec("chmod", ["600", agyPath]);
  }
  // Codex: the managed block in .codex/config.toml; the old file goes to .bak-universal.
  const toml = join(dir, ".codex", "config.toml");
  const old = await readTextFile(toml).catch(() => null);
  const next = withBlock(old ?? "", codexBlock(servers));
  if (next !== (old ?? "")) {
    await exec("mkdir", ["-p", join(dir, ".codex")]);
    if (old != null) {
      const bak = `${toml}.bak-universal`;
      await writeTextFile(bak, old, await readTextFile(bak).catch(() => null));
      await exec("chmod", ["600", bak]);
    }
    await writeTextFile(toml, next, old);
    await exec("chmod", ["600", toml]);
  }
  // Secrets in headers or env: the generated files (and an untracked canon) stay out of git.
  if (Object.values(servers).some((s) => has(s.headers) || has(s.env))) await gitignore(dir, canon);
}

async function gitignore(dir, canon) {
  const root = await exec("git", ["-C", dir, "rev-parse", "--show-toplevel"]).catch(() => ({ code: 1 }));
  if (root.code !== 0 || !root.stdout.trim()) return;
  const tracked = (await exec("git", ["-C", join(dir, ".agents"), "ls-files", "--error-unmatch", "--", "mcp.json"]).catch(() => ({ code: 1 }))).code === 0;
  const names = [...(tracked ? [] : [".mcp.json", ".agents/mcp.json"]), ".agents/mcp_config.json", ".codex/config.toml"];
  for (const [file, head] of [[".gitignore", "# universal-harness: MCP-конфиги с секретами\n"], [".dockerignore", ""]]) {
    const path = join(dir, file);
    const cur = await readTextFile(path).catch(() => null);
    if (file === ".dockerignore" && cur == null) continue;
    const lines = new Set((cur ?? "").split("\n").map((l) => l.trim()));
    const add = names.filter((n) => !lines.has(n) && (file === ".dockerignore" || !lines.has(`/${n}`)));
    if (!add.length) continue;
    const text = `${cur ?? ""}${!cur || cur.endsWith("\n") ? "" : "\n"}${head}${add.join("\n")}\n`;
    await writeTextFile(path, text, cur);
  }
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
