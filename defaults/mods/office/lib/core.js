// What the office asks of the core, through its CLI. The command's name lives
// here only. The app's `qc()` runs whichever core it found (`qc`, or `hc` from
// before the rename). Only reads: the bots, the items, bots' pictures and a
// conversation's letters (the current chat of a bot's panel).
import { qc, exec, appHome } from "herdr";

/** The command as people and agents type it. */
export const CLI = "qc";

/** `qc <args> --json` → { ok, json } or { ok: false, error, unsupported }. */
export async function call(args, run = qc) {
  let r;
  try {
    r = await run([...args, "--json"]);
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e) };
  }
  if (r?.code === 0) {
    try {
      return { ok: true, json: JSON.parse(r.stdout || "{}") };
    } catch {
      return { ok: false, error: `${CLI} ${args[0]} said something unexpected` };
    }
  }
  const err = `${r?.stderr ?? ""}`.trim();
  // A core from before bots or items doesn't know the command.
  if (/unrecognized subcommand|unknown command|invalid subcommand|unsupported/i.test(err)) return { ok: false, unsupported: true, error: err.split("\n")[0] };
  return { ok: false, error: err.split("\n")[0] || `${CLI} ${args[0]} failed (exit ${r?.code})` };
}

/** The core's bots (`qc bots --json`), or null for a core without them. */
export async function bots(run = qc) {
  const r = await call(["bots"], run);
  return r.ok && Array.isArray(r.json?.bots) ? r.json.bots : null;
}

/** The items (`qc item ls --json`); [] for a core without items or when it can't answer. */
export async function items(run = qc) {
  const r = await call(["item", "ls"], run);
  return r.ok && Array.isArray(r.json?.items) ? r.json.items : [];
}

const ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
// For each `<id> <path>` line: the picture copied into the app's folder as
// .office/avatars/<id>-<mtime>-<size>.png (images come from the app's folder
// only), its earlier copies removed; prints `<id> <relative path>`.
const AVATARS = `cd "$1" || exit 1; mkdir -p .office/avatars; shift
while [ $# -ge 2 ]; do id=$1; src=$2; shift 2
  [ -f "$src" ] || continue
  s=$(ls -ln "$src" | awk '{print $5}'); m=$(date -r "$src" +%s 2>/dev/null || stat -c %Y "$src")
  rel=.office/avatars/$id-$m-$s.png
  if [ ! -e "$rel" ]; then
    for old in .office/avatars/"$id"-*.png; do b=\${old##*/}; printf '%s\\n' "$b" | grep -Eq "^$id-[0-9]+-[0-9]+\\.png$" && rm -f "$old"; done
    cp "$src" "$rel" || continue
  fi
  printf '%s %s\\n' "$id" "$rel"
done`;

/** Bots' pictures as image() paths: `{ [id]: path }`. `list`: `[{ id, avatar }]`,
 *  `avatar` the picture's absolute path (the core's, else the bot's folder's avatar.png). */
export async function avatars(list, run = exec, homeDir = appHome()) {
  const args = [];
  for (const b of list ?? []) if (ID.test(b?.id ?? "") && typeof b.avatar === "string" && b.avatar) args.push(b.id, b.avatar);
  if (!args.length) return {};
  const r = await run("sh", ["-c", AVATARS, "sh", homeDir, ...args]).catch(() => null);
  const out = {};
  if (r?.code !== 0) return out;
  for (const line of String(r.stdout).split("\n")) {
    const [id, rel] = line.trim().split(" ");
    if (ID.test(id ?? "") && rel) out[id] = rel;
  }
  return out;
}

/** Where an older core's bot folders are (`<config>/herdr-core/bots`): it doesn't list its bots. */
export async function botsRoot(run = exec, homeDir = "") {
  const r = await run("sh", ["-c", 'printf %s "${XDG_CONFIG_HOME:-}"']).catch(() => null);
  const base = (r?.stdout ?? "").trim() || `${homeDir}/.config`;
  return `${base}/herdr-core/bots`;
}

/** A conversation's letters (`qc mail ls --conversation <address> --json`), oldest
 *  first as the core lists them, or null when it can't answer. */
export async function letters(address, run = qc) {
  const r = await call(["mail", "ls", "--conversation", address], run);
  return r.ok && Array.isArray(r.json?.messages) ? r.json.messages : null;
}
