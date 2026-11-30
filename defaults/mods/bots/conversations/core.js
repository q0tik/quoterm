// What the Conversations and Routines tabs ask of herdr-core, through its CLI.
// Every command line lives here (docs/plans/bots.md §11.3-§11.4 in
// quoterm-core): the rename of `hc`, or a changed flag, changes this file only.
import { hc as hostHc } from "herdr";

/** How often an open tab rereads the core: the mail bar's pace, never faster. */
export const POLL_MS = 4000;
/** The owner's daily summary ("waiting for you over a day") changes slowly. */
export const DIGEST_MS = 60000;

/** `hc <args> --json` → `{ ok, json }` or `{ ok: false, error, kind, unsupported }`. */
export async function call(args, words = [], hc = hostHc) {
  let r;
  try {
    r = await hc([...args, "--json", ...(words.length ? ["--", ...words] : [])]);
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
    return { ok: false, unsupported: true, error: "this herdr-core has no bots yet", kind: "unsupported" };
  }
  try {
    const e = JSON.parse(err.split("\n").find((l) => l.startsWith("{")) ?? "").error;
    if (e?.kind) return { ok: false, error: e.message ? (e.hint ? `${e.message} (${e.hint})` : e.message) : e.hint ?? e.kind, kind: e.kind };
  } catch { /* plain text below */ }
  return { ok: false, error: err.split("\n")[0] || `the core failed (exit ${r.code})`, kind: null };
}

// The commands, one line each (§11.4; wake and restart take the bot and the thread).
export const botShow = (bot, hc) => call(["bots", "show", bot], [], hc);
export const wake = (bot, thread, hc) => call(["bots", "wake", bot, thread], [], hc);
export const restart = (bot, thread, hc) => call(["bots", "restart", bot, thread], [], hc);
export const conversationMail = (address, hc) => call(["mail", "ls", "--conversation", address], [], hc);
export const nudge = (id, hc) => call(["mail", "nudge", id], [], hc);
export const ackFor = (id, address, hc) => call(["mail", "ack", id, "--for", address], [], hc);
/** The owner's letter into the bot's direct conversation (`bot:cto` is that conversation, §3.2). */
export const sendDirect = (bot, thread, text, hc) => call(["mail", "send", ...(thread ? ["--in", thread] : [])], [`bot:${bot}`, text], hc);
export const digest = (hc) => call(["mail", "digest"], [], hc);
export const routinesOf = (bot, hc) => call(["routines", "--bot", bot], [], hc);
export const runRoutine = (bot, name, hc) => call(["routines", "run", `${bot}/${name}`], [], hc);

/**
 * One reader per bot for both tabs: `hc bots show <id>` carries the bot's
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
export async function readBot(bot, { hc, now = Date.now(), fresh = POLL_MS - 500 } = {}) {
  const f = feedOf(bot);
  if (f.inflight) return f.inflight;
  if (f.at && now - f.at < fresh) return f;
  f.inflight = (async () => {
    const r = await botShow(bot, hc);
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
