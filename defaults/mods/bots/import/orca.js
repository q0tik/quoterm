// Import from Orca (plan §2.3): Orca's bots in ~/.orca/bots/<folder>/ (read
// only), each copied into a new Quoterm bot folder. What is copied: SOUL.md,
// MEMORY.md, memory/, skills/ (to .agents/skills/), avatar.png; the name and
// the agent from bot.json. Never: links, secrets and logins (copy.sh), Orca's
// own AGENTS.md/CLAUDE.md, chats, items. The copy keeps its memory apart from
// Orca's from then on.
import { appHome, exec, home, readTextFile, writeTextFile } from "herdr";
import { ID, AGENTS, botDir, buildCommand, defaultBody, join, writeAgentsMd, writeBotMd } from "../lib/botfiles.js";

export const ORCA_BOTS = ".orca/bots";
/** The copy script, as shipped in the app's folder. */
export const copyScript = () => `${appHome()}/mods/bots/import/copy.sh`;
/** Said on the screen before anything is copied. */
export const APART = "The copy keeps its memory apart from Orca: what the bot learns in Quoterm stays here, and the Orca bot goes on with its own.";

/** A Quoterm id for an Orca folder name: lower case, a-z 0-9 -, at most 32. */
export function idFor(folder) {
  const id = String(folder).toLowerCase().normalize("NFKD").replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-+$/, "");
  return ID.test(id) ? id : null;
}

/** Orca's agent names as a bot's `agent`. */
export function agentFor(orcaAgent) {
  const a = String(orcaAgent ?? "").toLowerCase();
  if (a === "antigravity" || a === "gemini") return "agy";
  return AGENTS.includes(a) && a !== "other" ? a : "claude";
}

/** bot.md for an imported bot: Orca's name and agent, the command built from them. */
export function importedBotMd(orca) {
  const agent = agentFor(orca.agent);
  return writeBotMd({ name: orca.name, command: buildCommand({ agent, permissions: "inherit" }), agent, permissions: "inherit" }, defaultBody(orca.name));
}

/**
 * Orca's bots: `[{ folder, dir, id, name, agent, has: { soul, memory, avatar,
 * memoryFiles, skills }, taken }]`. `taken`: a Quoterm bot with that id exists.
 * Reads only. A folder without a readable bot.json is left out.
 */
export async function listOrca(quotermRoot, orcaRoot = join(home(), ...ORCA_BOTS.split("/"))) {
  const r = await exec("sh", ["-c", LIST, "sh", orcaRoot]).catch(() => null);
  if (!r || r.code !== 0) return [];
  const out = [];
  for (const line of r.stdout.split("\n").filter(Boolean)) {
    const [folder, soul, memory, avatar, memoryFiles, skills] = line.split("\t");
    const dir = join(orcaRoot, folder);
    let json = null;
    try { json = JSON.parse(await readTextFile(join(dir, "bot.json"))); } catch { continue; }
    if (!json || typeof json !== "object") continue;
    const id = idFor(folder);
    if (!id) continue;
    out.push({
      folder, dir, id,
      name: typeof json.name === "string" && json.name.trim() ? json.name.trim() : folder,
      agent: agentFor(json.agent),
      has: { soul: soul === "1", memory: memory === "1", avatar: avatar === "1", memoryFiles: Number(memoryFiles) || 0, skills: Number(skills) || 0 },
      // The same id the import makes (My_Bot is my-bot), not the folder's own name.
      taken: (await readTextFile(join(quotermRoot, id, "bot.md")).catch(() => null)) != null,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
// For each folder with a bot.json: what it has.
const LIST = `cd "$1" 2>/dev/null || exit 0
for d in */; do d=\${d%/}; [ -f "$d/bot.json" ] || continue
  f() { [ -f "$d/$1" ] && [ ! -L "$d/$1" ] && echo 1 || echo 0; }
  # Memory files the import takes: Markdown and pictures.
  m() { if [ -d "$d/memory" ] && [ ! -L "$d/memory" ]; then (cd "$d/memory" && find . -type f | grep -Eic '\\.(md|png|jpe?g|gif|webp)$' || :); else echo 0; fi; }
  n() { [ -d "$d/$1" ] && [ ! -L "$d/$1" ] && (set -f; cd "$d/$1" && find . $2 | wc -l | tr -d ' ') || echo 0; }
  printf '%s\\t%s\\t%s\\t%s\\t%s\\t%s\\n' "$d" "$(f SOUL.md)" "$(f MEMORY.md)" "$(f avatar.png)" "$(m)" "$(n skills '-mindepth 1 -maxdepth 1 -type d')"
done`;

/**
 * Copies one Orca bot into `<quotermRoot>/<id>/`: its files (copy.sh), then
 * bot.md, AGENTS.md and the links. Resolves `{ id, dir, copied: [paths], skipped: [paths] }`
 * (`skipped`: files left in Orca, as `memory/…` or `skills/…`: in memory/ not
 * Markdown or a picture; links; names of secrets and logins);
 * rejects when the bot exists or the copy fails. `script` is copy.sh's path.
 */
export async function importOne(orca, quotermRoot, script) {
  const dir = botDir(quotermRoot, orca.id);
  const r = await exec("sh", [script, orca.dir, dir]);
  if (r.code !== 0) throw new Error((r.stderr || `copy exited ${r.code}`).trim());
  const text = importedBotMd(orca);
  await writeTextFile(join(dir, "bot.md"), text, null);
  for (const f of ["SOUL.md", "MEMORY.md"]) {
    if ((await readTextFile(join(dir, f)).catch(() => null)) == null) await writeTextFile(join(dir, f), f === "SOUL.md" ? `# ${orca.name}\n` : "# Memory\n", null);
  }
  await writeAgentsMd(dir, defaultBody(orca.name));
  const lines = r.stdout.split("\n");
  return {
    id: orca.id, dir,
    copied: lines.filter((l) => l.startsWith("copied ")).map((l) => l.slice("copied ".length)),
    skipped: lines.filter((l) => l.startsWith("skipped ")).map((l) => l.slice("skipped ".length)),
  };
}
