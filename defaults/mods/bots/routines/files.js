// A bot's routine files, `<bot dir>/routines/<name>.md` (§11.1): list, read,
// write (only over the text the screen showed), remove. The core reads the
// same files fresh each minute, so a save is all a change needs.
import { exec, readTextFile, writeTextFile, window as appWindow } from "herdr";
import { NAME } from "./model.js";

const sep = () => (appWindow()?.platform === "windows" ? "\\" : "/");
export const routinesDir = (dir) => `${dir}${sep()}routines`;
export const routinePath = (dir, name) => `${routinesDir(dir)}${sep()}${name}.md`;

// The names of routines/*.md, one per line.
const LIST = `cd "$1/routines" 2>/dev/null || exit 0
for f in *.md; do [ -f "$f" ] && printf '%s\\n' "\${f%.md}"; done`;

/** `[{ name, path, text }]` of the bot's routine files, by name. */
export async function listRoutineFiles(dir) {
  if (!dir) return [];
  const r = appWindow()?.platform === "windows"
    ? await exec("cmd", ["/c", "dir", "/b", `${routinesDir(dir)}\\*.md`]).catch(() => null)
    : await exec("sh", ["-c", LIST, "sh", dir]).catch(() => null);
  if (!r || r.code !== 0) return [];
  const names = r.stdout.split(/\r?\n/).map((l) => l.trim().replace(/\.md$/, "")).filter((n) => NAME.test(n));
  const out = await Promise.all(names.map(async (name) => {
    const path = routinePath(dir, name);
    const text = await readTextFile(path).catch(() => null);
    return text == null ? null : { name, path, text };
  }));
  return out.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
}

/** Writes a routine if the file still holds `expected` (null: a new file). */
export async function saveRoutine(dir, name, text, expected) {
  if (!NAME.test(name)) throw new Error("A routine's name is 1-32 of a-z, 0-9 and -, starting with a letter or digit");
  if (expected == null) {
    // Windows has no mkdir -p; cmd's mkdir makes the parents and fails only when it exists.
    if (windows()) await exec("cmd", ["/c", "mkdir", routinesDir(dir)]).catch(() => null);
    else await exec("mkdir", ["-p", routinesDir(dir)]).catch(() => null);
  }
  await writeTextFile(routinePath(dir, name), text, expected);
  return text;
}

const windows = () => appWindow()?.platform === "windows";

/** Removes a routine's file (the core stops running it within a minute). */
export async function removeRoutine(dir, name) {
  if (!NAME.test(name)) throw new Error(`not a routine: ${name}`);
  // Windows has no rm; del is cmd's.
  const r = windows() ? await exec("cmd", ["/c", "del", "/q", routinePath(dir, name)]) : await exec("rm", ["-f", "--", routinePath(dir, name)]);
  if (r.code !== 0) throw new Error((r.stderr || `rm exited ${r.code}`).trim());
}

// Who made each routine and when (§6.4): in a git folder the commit that
// added the file (its author), else the file's birth time (its change time
// where the file system keeps none). GNU stat first: BSD stat -f means
// something else there.
const ORIGINS = `cd "$1" 2>/dev/null || exit 0
shift
git rev-parse --is-inside-work-tree >/dev/null 2>&1 && git=1 || git=0
for n in "$@"; do f="routines/$n.md"; [ -f "$f" ] || continue
  line=""
  [ $git = 1 ] && line=$(git log --diff-filter=A --follow --format='%an%x09%at' -- "$f" 2>/dev/null | tail -n 1)
  if [ -n "$line" ]; then printf '%s\\t%s\\n' "$n" "$line"; continue; fi
  b=$(stat -c %W "$f" 2>/dev/null || stat -f %B "$f" 2>/dev/null)
  case "$b" in ''|0|-*) b=$(stat -c %Y "$f" 2>/dev/null || stat -f %m "$f" 2>/dev/null) ;; esac
  printf '%s\\t\\t%s\\n' "$n" "$b"
done`;

/**
 * `{ <name>: { by, at_ms } }` for these routines: `by` the git author who
 * added the file, or null when the folder isn't a git repository (then
 * `at_ms` is the file's birth). Windows: none yet (no sh to ask).
 */
export async function routineOrigins(dir, names) {
  if (!dir || !names.length || windows()) return {};
  const r = await exec("sh", ["-c", ORIGINS, "sh", dir, ...names.filter((n) => NAME.test(n))]).catch(() => null);
  if (!r || r.code !== 0) return {};
  const out = {};
  for (const line of r.stdout.split("\n")) {
    const [name, by, at] = line.split("\t");
    const s = Number(at);
    if (NAME.test(name ?? "") && s > 0) out[name] = { by: by || null, at_ms: s * 1000 };
  }
  return out;
}
