// The core's items, through its CLI (`hc item …`, herdr-core's ITEMS.md). The
// command's name lives here only: the rename of `hc` to `qc` changes this
// file and nothing else in the mod.
import { hc } from "herdr";

/** The command as people and agents type it. */
export const CLI = "hc";

/** A text flag. A value that starts with "-" goes as `--name=<value>`, so the
 *  core never takes it for a flag of its own. */
export const flag = (name, value) => (`${value}`.startsWith("-") ? [`--${name}=${value}`] : [`--${name}`, `${value}`]);

/** `hc item <args> --json` → { ok, json } or { ok: false, error, kind, unsupported }. */
export async function item(args) {
  let r;
  try {
    r = await hc(["item", ...args, "--json"]);
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e) };
  }
  return parseResult(r);
}

/** What one `hc item … --json` run says. A core without items doesn't know the command. */
export function parseResult(r) {
  if (r.code === 0) {
    try {
      return { ok: true, json: JSON.parse(r.stdout) };
    } catch {
      return { ok: false, error: `${CLI} item said something unexpected` };
    }
  }
  const err = `${r.stderr ?? ""}`.trim();
  if (/unrecognized subcommand|unknown command|invalid subcommand/i.test(err) && /item/.test(err)) {
    return { ok: false, unsupported: true, error: "this herdr-core has no items" };
  }
  try {
    const e = JSON.parse(err.split("\n").find((l) => l.startsWith("{")) ?? "").error;
    if (e?.message) return { ok: false, error: e.hint ? `${e.message} (${e.hint})` : e.message, kind: e.kind, code: r.code };
    if (e?.kind) return { ok: false, error: e.hint ? `${e.kind} (${e.hint})` : e.kind, kind: e.kind, code: r.code };
  } catch { /* plain text below */ }
  return { ok: false, error: err.split("\n")[0] || `${CLI} item failed (exit ${r.code})`, code: r.code };
}

export const list = () => item(["ls"]);
export const show = (id, after = null) => item(["show", id, ...(after ? ["--after", after] : [])]);

/** One `answer` for several questions: `--question q1 --pick 2 --question q3 --text …`.
 *  Never with `--expected-version`: a repeat is `duplicate`, a withdrawn question
 *  `withdrawn`, and an agent's comment in between must not lose the answer. */
export function answerArgs(id, answers) {
  const args = ["answer", id];
  for (const a of answers) {
    args.push("--question", a.question);
    if (a.pick != null) args.push("--pick", String(a.pick));
    if (a.text) args.push(...flag("text", a.text));
  }
  return args;
}
export const answer = (id, answers) => item(answerArgs(id, answers));

const version = (v) => (v == null ? [] : ["--expected-version", String(v)]);
export const comment = (id, text, v) => item(["comment", id, ...flag("text", text), ...version(v)]);
export const done = (id, note, v) => item(["done", id, ...(note ? flag("note", note) : []), ...version(v)]);
export const cancel = (id, reason, v) => item(["cancel", id, ...flag("reason", reason), ...version(v)]);
