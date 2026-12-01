// What the bots mod asks of the core, through its CLI. Every command line
// and the command's name live here (docs/plans/bots.md §11.3-§11.4 in
// quoterm-core): a changed flag changes this file only. Quoterm's core is
// `qc`; a core from before its rename (Quoterm core qt.6 and older, Herdr's)
// answers only to `hc` and keeps its folders under herdr-core. The app's
// `qc()` runs whichever core the app found, so calls never miss; the name is
// what people read, and picks the core's config folder.
import { qc as hostQc } from "herdr";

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
export function learnCli(run = hostQc) {
  const done = () => { known = true; return typed; };
  learning ??= run(["--version"]).then((r) => { if (r?.code === 0) typed = cliOf(r.stdout); return done(); }, done);
  return learning;
}
/** Before a call: asks the core's name the first time only, so later calls wait for nothing more. */
export const named = async () => { if (!known) await learnCli(); };
/** For tests: forget what the core said. */
export const forgetCli = () => { typed = CLI; learning = null; known = false; };

/** The core's folder under the config folder (bots/ is in it): `quoterm-core`, or
 *  `herdr-core` for an older core. The renamed core moved the old one there and left a link. */
export const configName = () => (typed === OLD_CLI ? "herdr-core" : "quoterm-core");

/** How often an open tab rereads the core: the mail bar's pace, never faster. */
export const POLL_MS = 4000;
/** The owner's daily summary ("waiting for you over a day") changes slowly. */
export const DIGEST_MS = 60000;

/** `qc <args> --json` → `{ ok, json }` or `{ ok: false, error, kind, unsupported }`. */
export async function call(args, words = [], qc = hostQc) {
  let r;
  try {
    if (!known) await named();
    r = await qc([...args, "--json", ...(words.length ? ["--", ...words] : [])]);
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e), kind: null };
  }
  return parse(r);
}

/** One run's answer. A core without bots doesn't know the command: `unsupported`. */
export function parse(r) {
  if (r.code === 0) {
    try {
      return { ok: true, json: JSON.parse(r.stdout || "{}") };
    } catch {
      return { ok: false, error: "the core said something unexpected", kind: null };
    }
  }
  const err = `${r.stderr ?? ""}`.trim();
  if (/unrecognized subcommand|unknown command|invalid subcommand|unexpected argument|unknown method|unknown_method/i.test(err)) {
    return { ok: false, unsupported: true, error: "this core has no bots yet", kind: "unsupported" };
  }
  try {
    const e = JSON.parse(err.split("\n").find((l) => l.startsWith("{")) ?? "").error;
    if (e?.kind) return { ok: false, error: e.message ? (e.hint ? `${e.message} (${e.hint})` : e.message) : e.hint ?? e.kind, kind: e.kind };
  } catch { /* plain text below */ }
  return { ok: false, error: err.split("\n")[0] || `the core failed (exit ${r.code})`, kind: null };
}

// The commands, one line each (§11.4; wake and restart take the bot and the thread).
export const botShow = (bot, qc) => call(["bots", "show", bot], [], qc);
export const wake = (bot, thread, qc) => call(["bots", "wake", bot, thread], [], qc);
export const restart = (bot, thread, qc) => call(["bots", "restart", bot, thread], [], qc);
export const conversationMail = (address, qc) => call(["mail", "ls", "--conversation", address], [], qc);
export const nudge = (id, qc) => call(["mail", "nudge", id], [], qc);
export const ackFor = (id, address, qc) => call(["mail", "ack", id, "--for", address], [], qc);
/** The owner's letter into the bot's direct conversation (`bot:cto` is that conversation, §3.2). */
export const sendDirect = (bot, thread, text, qc) => call(["mail", "send", ...(thread ? ["--in", thread] : [])], [`bot:${bot}`, text], qc);
export const digest = (qc) => call(["mail", "digest"], [], qc);
export const routinesOf = (bot, qc) => call(["routines", "--bot", bot], [], qc);
export const runRoutine = (bot, name, qc) => call(["routines", "run", `${bot}/${name}`], [], qc);

/**
 * One reader per bot for both tabs: `qc bots show <id>` carries the bot's
 * conversations and its routines (§11.3), so the Conversations and Routines
 * tabs share it, and a second tab doesn't ask again within POLL_MS.
 * `{ at, data, error, unsupported }` per bot.
 */
const feeds = new Map();

export function feedOf(bot) {
  if (!feeds.has(bot)) feeds.set(bot, { at: 0, data: null, error: null, unsupported: false, inflight: null });
  return feeds.get(bot);
}

/** Rereads the bot unless it was read within `fresh` ms; shares a read in flight. */
export async function readBot(bot, { qc, now = Date.now(), fresh = POLL_MS - 500 } = {}) {
  const f = feedOf(bot);
  if (f.inflight) return f.inflight;
  if (f.at && now - f.at < fresh) return f;
  f.inflight = (async () => {
    const r = await botShow(bot, qc);
    f.at = now;
    if (r.ok) Object.assign(f, { data: r.json, error: null, unsupported: false });
    else Object.assign(f, { error: r.error, unsupported: Boolean(r.unsupported) || r.kind === "unsupported" });
    return f;
  })();
  try {
    return await f.inflight;
  } finally {
    f.inflight = null;
  }
}

/** For tests and after an action: the next read goes to the core. */
export function forget(bot) {
  if (bot == null) feeds.clear();
  else if (feeds.has(bot)) feeds.get(bot).at = 0;
}
