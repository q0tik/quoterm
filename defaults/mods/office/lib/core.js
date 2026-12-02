// What the office asks of the core, through its CLI. The command's name lives
// here only. The app's `qc()` runs whichever core it found (`qc`, or `hc` from
// before the rename). Only reads: the bots and the items.
import { qc } from "herdr";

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
