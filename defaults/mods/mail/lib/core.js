// The core's mail, through its CLI. The command's name lives here only: the
// rename of `hc` changes this file and nothing else in the mod.
import { hc } from "herdr";

/** The command as people and agents type it. */
export const CLI = "hc";

/** `hc mail <args> --json -- <words>` → { ok, json } or { ok: false, error, unsupported }.
 *  Words people typed go after `--`, so a message starting with "-" stays a message. */
export async function mail(args, words = []) {
  let r;
  try {
    r = await hc(mailArgs(args, words));
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e) };
  }
  return parseResult(r);
}

export const mailArgs = (args, words = []) => ["mail", ...args, "--json", ...(words.length ? ["--", ...words] : [])];

/** What one `hc mail … --json` run says. A core without mail doesn't know the command. */
export function parseResult(r) {
  if (r.code === 0) {
    try {
      return { ok: true, json: JSON.parse(r.stdout) };
    } catch {
      return { ok: false, error: `${CLI} mail said something unexpected` };
    }
  }
  const err = `${r.stderr ?? ""}`.trim();
  if (/unrecognized subcommand|unknown command|invalid subcommand/i.test(err) && /mail/.test(err)) {
    return { ok: false, unsupported: true, error: `this herdr-core has no mail` };
  }
  try {
    const e = JSON.parse(err.split("\n").find((l) => l.startsWith("{")) ?? "").error;
    if (e?.message) return { ok: false, error: e.hint ? `${e.message} (${e.hint})` : e.message, kind: e.kind };
  } catch { /* plain text below */ }
  return { ok: false, error: err.split("\n")[0] || `${CLI} mail failed (exit ${r.code})` };
}

export const list = () => mail(["ls", "--mailbox", "owner"]);
export const ack = (ids) => mail(["ack", ...ids]);
export const send = (to, text, within) => mail(["send", ...(within ? ["--in", within] : [])], [to, text]);
export const reply = (id, text) => mail(["reply"], [id, text]);
