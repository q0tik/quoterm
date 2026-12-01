// What the hover card over someone in the office says: their status and for
// how long, their space, their current conversation and its last answer (a
// bot's: asked of the core only while the card is open, never kept), how many
// work for them, and what waits for the person from them in Items. Pure, but
// for `loadBot`, which asks the core.
import { ago, botOfAddress } from "./model.js";

/** The first line of a text, shortened. */
export function firstLine(text, max = 140) {
  const line = `${text ?? ""}`.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

const STATUS = { working: "working", blocked: "needs you", idle: "idle", done: "done", error: "error" };

/** The items waiting for the person (Needs you) from someone: theirs, their workers', a bot's conversations'. */
export function needsYou(p, everyone, items) {
  const team = everyone.filter((x) => x.boss === p.key);
  const addresses = new Set([p.address, ...team.map((x) => x.address), ...p.kids.map((k) => k.address), ...team.flatMap((x) => x.kids.map((k) => k.address))].filter(Boolean));
  return (items ?? []).filter((i) => i?.status === "needs-you" && i.agent?.address && (addresses.has(i.agent.address) || (p.bot && botOfAddress(i.agent.address) === p.bot)));
}

/**
 * The card's lines for `p` (model.js person). `extra`: what `loadBot` found
 * ({ chat, last }), or null while it loads. Returns `{ name, kind, status,
 * since, space, chat, last, workers: [{ key, name, label, status }],
 * trainees, items: [{ id, title }] }`.
 */
export function cardOf(p, { everyone = [], items = [], spaceName = null, now = Date.now(), extra = null } = {}) {
  const team = everyone.filter((x) => x.boss === p.key);
  const status = p.needs === "ask" ? "asks you (an item)" : STATUS[p.status] ?? (p.status ? String(p.status) : "not running");
  return {
    name: p.name,
    kind: p.kind,
    label: p.kind === "worker" ? p.label ?? null : null,
    status,
    since: p.since ? ago(now - p.since) : null,
    space: spaceName,
    chat: extra?.chat ?? null,
    last: extra?.last ?? null,
    workers: team.map((w) => ({ key: w.key, name: w.name, label: w.label ?? null, status: STATUS[w.status] ?? w.status ?? "" })),
    trainees: p.kids.length + team.reduce((n, w) => n + w.kids.length, 0),
    items: needsYou(p, everyone, items).map((i) => ({ id: i.id, title: firstLine(i.title ?? i.id, 80) })),
  };
}

/**
 * A bot's current conversation and its last answer, asked of the core:
 * `qc bots show <id> --json` (its conversations), then the latest one's
 * letters (`qc mail ls --conversation <address> --json`); the last letter the
 * bot wrote, first line. `run` is the app's qc(). Errors: nulls.
 */
export async function loadBot(id, run) {
  const json = async (args) => {
    try {
      const r = await run([...args, "--json"]);
      return r?.code === 0 ? JSON.parse(r.stdout || "{}") : null;
    } catch {
      return null;
    }
  };
  const shown = await json(["bots", "show", id]);
  const conversations = (shown?.conversations ?? []).filter((c) => c?.thread && !c.archived);
  const live = conversations.filter((c) => c.state === "live");
  const latest = [...(live.length ? live : conversations)].sort((a, b) => (b.at_ms ?? 0) - (a.at_ms ?? 0))[0] ?? null;
  if (!latest) return { chat: null, last: null };
  const chat = titleOf(latest);
  if (!latest.address) return { chat, last: null };
  const mail = await json(["mail", "ls", "--conversation", latest.address]);
  const mine = (mail?.messages ?? []).filter((m) => m.from === latest.address).sort((a, b) => (b.created_ms ?? 0) - (a.created_ms ?? 0));
  return { chat, last: mine[0] ? firstLine(mine[0].text) : null };
}

/** A conversation in a few words (as the bots card titles it). */
export function titleOf(c) {
  switch (c.kind) {
    case "direct": return "Direct with you";
    case "task": return c.title ? `${c.item ?? "task"} · ${c.title}` : c.item ? `Task ${c.item}` : `Task ${c.thread}`;
    case "routine": return c.routine ? `Routine ${c.routine}` : `Routine ${c.thread}`;
    case "ask": return c.from ? `Ask from ${c.from}` : `Ask ${c.thread}`;
    default: return c.title ?? c.thread;
  }
}
