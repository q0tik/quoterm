// "Open": the bot's direct conversation with the owner. Delivery 0 (no bots in
// the core yet) starts it with today's core, as the plan says (§8.2):
//
//   qc run --bg --keep --no-parent --name <id> --label bot=<id> --label kind=direct
//          --label conv=direct --cwd <cwd> -- sh -c '<command> "$@"' sh <opening>
//
// The opening (bot.md's body) goes in as the agent's first prompt where the
// agent takes one on its command line, else it is typed in once the agent is
// ready. It shows as a peek (with keep-as-tab), as the panel shows a bot run
// in the background. A direct conversation already running is shown instead:
// its pane, else the same peek. When the core keeps bots itself, this
// becomes `qc bots wake`.
import { qc, run } from "herdr";
import { cli } from "../conversations/core.js";

const live = (t) => t?.state === "live" || t?.state === "running";

/** The bot's running direct conversation (labels bot=<id>, kind=direct), or null. */
export function directOf(terminals, id) {
  return (terminals ?? []).find((t) => live(t) && t.labels?.bot === id && t.labels?.kind === "direct") ?? null;
}

const expand = (dir, homeDir) => (dir === "~" ? homeDir : dir?.startsWith("~/") ? `${homeDir}/${dir.slice(2)}` : dir);

/** How each agent takes a first prompt on its command line; null: type it in once ready. */
export function promptArgs(agent, text) {
  if (!text) return [];
  // After --, so an opening that starts with "-" isn't taken for a flag.
  if (agent === "claude" || agent === "codex") return ["--", text];
  if (agent === "pi") return [text];
  if (agent === "agy") return ["-i", text];
  return null;
}

/** `qc` arguments that start the bot's direct conversation, and whether the opening is typed in after. */
export function launch(bot, homeDir = "") {
  const f = bot.fields ?? {};
  if (!f.command) throw new Error("bot.md has no command");
  const cwd = expand(f.cwd, homeDir) || bot.dir;
  const opening = String(bot.body ?? "").trim();
  const extra = promptArgs(f.agent, opening);
  const args = ["run", "--bg", "--keep", "--no-parent", "--json", "--name", bot.id,
    "--label", `bot=${bot.id}`, "--label", "kind=direct", "--label", "conv=direct", "--cwd", cwd,
    "--", "sh", "-c", extra?.length ? `${f.command} "$@"` : f.command, "sh", ...(extra ?? [])];
  return { args, typeAfter: extra == null && opening ? opening : null };
}

/** The address a `qc run --json` answer gives, whatever its exact shape. */
export function addressOf(stdout) {
  try {
    const v = JSON.parse(stdout);
    return v?.address ?? v?.terminal?.address ?? (typeof v?.terminal === "string" ? v.terminal : null) ?? v?.id ?? null;
  } catch {
    return /\bt\d+\b/.exec(stdout ?? "")?.[0] ?? null;
  }
}

/**
 * Opens the bot's direct conversation: shows the running one, else starts
 * it. Resolves `{ action: "focus" | "peek" | "started", address }`; rejects
 * with the core's words when it can't start.
 */
export async function openDirect(bot, { terminals = [], agents = [], homeDir = "", sleep = null, wait = waitReady, knows = null } = {}) {
  const running = directOf(terminals, bot.id);
  if (running) {
    const pane = (agents ?? []).find((a) => a.address === running.address)?.pane;
    if (pane) {
      run("pane.focus", { pane });
      return { action: "focus", address: running.address };
    }
    run("terminal.peek", { terminal: running.address });
    return { action: "peek", address: running.address };
  }
  if (bot.error) throw new Error(bot.error);
  if (/^(yes|true|1)$/i.test(bot.fields?.paused ?? "")) throw new Error("The bot is paused: turn it on in its card, Notifications → Paused");
  const { args, typeAfter } = launch(bot, homeDir);
  const r = await qc(args);
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || `${cli()} run exited ${r.code}`).trim());
  const address = addressOf(r.stdout) ?? bot.id;
  if (typeAfter) {
    await wait(address, sleep);
    await qc(["send", address, typeAfter]);
  }
  // The app learns of a new terminal a moment after the core starts it; a peek before that shows nothing.
  await appKnows(address, knows, sleep);
  run("terminal.peek", { terminal: address });
  return { action: "started", address };
}

/** Waits (up to `ms`, polling every 100 ms) until `knows(address)`: the app's terminals() lists it. */
export async function appKnows(address, knows, sleep, ms = 5000) {
  if (!knows || !sleep) return knows ? knows(address) : true;
  for (let waited = 0; waited < ms; waited += 100) {
    if (knows(address)) return true;
    await sleep(100);
  }
  return knows(address);
}

/** Waits (up to `ms`) until the terminal reports a status other than working. `sleep` is `cx.sleep`
 *  (mods have no setTimeout); without it, one look. */
export async function waitReady(address, sleep, ms = 30000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const r = await qc(["ls", "--json"]).catch(() => null);
    try {
      const v = JSON.parse(r?.stdout ?? "null");
      const list = Array.isArray(v) ? v : v?.terminals ?? [];
      const t = list.find((x) => x.address === address || x.name === address);
      const s = typeof t?.status === "object" ? t?.status?.state : t?.status;
      if (s && s !== "working") return;
    } catch { /* not yet */ }
    if (!sleep) return;
    await sleep(1000);
  }
}
