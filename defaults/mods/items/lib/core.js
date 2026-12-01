// The core's items, through its CLI (`qc item …`, the core's ITEMS.md). The
// command's name lives here only. Quoterm's core is `qc`; a core from before
// its rename (Quoterm core qt.6 and older, Herdr's) answers only to `hc`. The
// app's `qc()` runs whichever core the app found, so calls never miss; the
// name is what people read.
import { qc } from "herdr";

/** The command as people and agents type it. */
export const CLI = "qc";
/** Its name before the rename: what an older core answers to. */
export const OLD_CLI = "hc";

let typed = CLI;
let learning = null;
let known = false;
/** The command for the core here: `qc`, or `hc` once `learnCli` found an older core. */
export const cli = () => typed;
/** `qc --version` says `qc …`; an older core says `hc …`. */
export const cliOf = (version) => (/^hc\s/.test(`${version ?? ""}`.trim()) ? OLD_CLI : CLI);
/** Asks the core its name once (later calls share the answer). */
export function learnCli(run = qc) {
  const done = () => { known = true; return typed; };
  learning ??= run(["--version"]).then((r) => { if (r?.code === 0) typed = cliOf(r.stdout); return done(); }, done);
  return learning;
}
/** Before a call: asks the core's name the first time only, so later calls wait for nothing more. */
export const named = async () => { if (!known) await learnCli(); };
/** For tests: forget what the core said. */
export const forgetCli = () => { typed = CLI; learning = null; known = false; };

/** A text flag. A value that starts with "-" goes as `--name=<value>`, so the
 *  core never takes it for a flag of its own. */
export const flag = (name, value) => (`${value}`.startsWith("-") ? [`--${name}=${value}`] : [`--${name}`, `${value}`]);

/** `qc item <args> --json` → { ok, json } or { ok: false, error, kind, unsupported }. */
export async function item(args) {
  let r;
  try {
    if (!known) await named();
    r = await qc(["item", ...args, "--json"]);
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e) };
  }
  return parseResult(r);
}

/** What one `qc item … --json` run says. A core without items doesn't know the command. */
export function parseResult(r) {
  if (r.code === 0) {
    try {
      return { ok: true, json: JSON.parse(r.stdout) };
    } catch {
      return { ok: false, error: `${cli()} item said something unexpected` };
    }
  }
  const err = `${r.stderr ?? ""}`.trim();
  if (/unrecognized subcommand|unknown command|invalid subcommand/i.test(err) && /item/.test(err)) {
    return { ok: false, unsupported: true, error: "this core has no items" };
  }
  try {
    const e = JSON.parse(err.split("\n").find((l) => l.startsWith("{")) ?? "").error;
    if (e?.message) return { ok: false, error: e.hint ? `${e.message} (${e.hint})` : e.message, kind: e.kind, code: r.code };
    if (e?.kind) return { ok: false, error: e.hint ? `${e.kind} (${e.hint})` : e.kind, kind: e.kind, code: r.code };
  } catch { /* plain text below */ }
  return { ok: false, error: err.split("\n")[0] || `${cli()} item failed (exit ${r.code})`, code: r.code };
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
