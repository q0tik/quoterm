// The core's mail, through its CLI. The command's name lives here only.
// Quoterm's core is `qc`; a core from before its rename (Quoterm core qt.6
// and older, Herdr's) answers only to `hc`. The app's `qc()` runs whichever
// core the app found, so calls never miss; the name is what people read.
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

/** `qc mail <args> --json -- <words>` → { ok, json } or { ok: false, error, unsupported }.
 *  Words people typed go after `--`, so a message starting with "-" stays a message. */
export async function mail(args, words = []) {
  let r;
  try {
    if (!known) await named();
    r = await qc(mailArgs(args, words));
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e) };
  }
  return parseResult(r);
}

export const mailArgs = (args, words = []) => ["mail", ...args, "--json", ...(words.length ? ["--", ...words] : [])];

/** What one `qc mail … --json` run says. A core without mail doesn't know the command. */
export function parseResult(r) {
  if (r.code === 0) {
    try {
      return { ok: true, json: JSON.parse(r.stdout) };
    } catch {
      return { ok: false, error: `${cli()} mail said something unexpected` };
    }
  }
  const err = `${r.stderr ?? ""}`.trim();
  if (/unrecognized subcommand|unknown command|invalid subcommand/i.test(err) && /mail/.test(err)) {
    return { ok: false, unsupported: true, error: "this core has no mail" };
  }
  try {
    const e = JSON.parse(err.split("\n").find((l) => l.startsWith("{")) ?? "").error;
    if (e?.message) return { ok: false, error: e.hint ? `${e.message} (${e.hint})` : e.message, kind: e.kind };
  } catch { /* plain text below */ }
  return { ok: false, error: err.split("\n")[0] || `${cli()} mail failed (exit ${r.code})` };
}

export const list = () => mail(["ls", "--mailbox", "owner"]);
/** Every mailbox (`--all`): the bar reads the owner's mail and the office's summary of letters from one look. */
export const listAll = () => mail(["ls", "--all"]);
/** A core from before `--all` refuses the flag: the bar then reads the owner's mailbox alone. */
export const noAll = (r) => !r.ok && (r.kind === "usage" || /--all|unexpected argument/i.test(r.error ?? ""));
export const ack = (ids) => mail(["ack", ...ids]);
export const send = (to, text, within) => mail(["send", ...(within ? ["--in", within] : [])], [to, text]);
export const reply = (id, text) => mail(["reply"], [id, text]);
