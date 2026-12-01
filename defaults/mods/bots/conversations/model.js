// A bot's conversations as the card shows them. Pure functions over the
// core's JSON (docs/plans/bots.md §11.3 in quoterm-core): `qc bots show`,
// `qc mail ls --conversation`, `qc mail digest`. Tests call them without a
// window or a core.

export const OWNER = "owner";
/** Notices from the core itself (bounce, "ended its turn without answering"). */
export const NOTICE = "mail";
/** After this many turns the card offers a fresh direct conversation (§3.8). */
export const LONG_DIRECT = 60;
/** A letter is forgotten 10 minutes after the turn that owed it (§3.6). */
export const FORGET_MS = 10 * 60 * 1000;

const num = (id) => Number(String(id ?? "").replace(/^\D+/, "")) || 0;
const byTime = (a, b) => (a.created_ms ?? 0) - (b.created_ms ?? 0) || num(a.id) - num(b.id);
const recent = (a, b) => (b.owed > 0) - (a.owed > 0) || (b.unread > 0) - (a.unread > 0) || (b.at_ms ?? 0) - (a.at_ms ?? 0) || num(b.thread) - num(a.thread);

/** Kinds of conversation, in the order the tab lists them (§3.1). */
export const KINDS = [
  { kind: "direct", title: "Direct", empty: "No direct conversation yet: your first letter below opens it, or Open above starts its terminal." },
  { kind: "task", title: "Tasks", empty: "No tasks. A task is its own conversation: qc item add from the bot, or New task." },
  { kind: "routine", title: "Routines", empty: "No routine has run yet." },
  { kind: "ask", title: "Asks", empty: "No asks from other bots." },
];

/**
 * The bot's conversations grouped by kind, each group owed first, then
 * unread, then the latest. `direct` is the live one (an archived direct, after
 * a restart, is listed with `archived`). Unknown kinds go under `other`.
 */
export function sections(bot) {
  const all = (bot?.conversations ?? []).filter((c) => c && c.thread);
  const out = { direct: [], task: [], routine: [], ask: [], other: [] };
  for (const c of all) (out[c.kind] ?? out.other).push(c);
  for (const k of Object.keys(out)) out[k].sort(recent);
  return out;
}

/** The bot's direct conversation (one per bot), or null before the first. */
export const directOf = (bot) => sections(bot).direct.find((c) => !c.archived) ?? null;

/** The conversation's title in a row: what it is about, in a few words. */
export function titleOf(c) {
  switch (c.kind) {
    case "direct": return "Direct with you";
    case "task": return c.title ? `${c.item ?? "task"} · ${c.title}` : c.item ? `Task ${c.item}` : `Task ${c.thread}`;
    case "routine": return c.routine ? `Routine ${c.routine}` : `Routine ${c.thread}`;
    case "ask": return c.from ? `Ask from ${c.from}` : `Ask ${c.thread}`;
    default: return c.thread;
  }
}

/** Where the conversation's agent is, in words, and a tone for the dot:
 *  `live` with its status, `asleep`, `waking`, `busy` (waits for a place among
 *  the bot's 4 live ones), `paused`. */
export function stateOf(c) {
  switch (c.state) {
    case "live": {
      const s = c.status ?? "idle";
      if (s === "working") return { text: "working", tone: "working" };
      if (s === "blocked") return { text: "needs you", tone: "blocked" };
      if (s === "error") return { text: "error", tone: "blocked" };
      if (s === "done") return { text: "done", tone: "done" };
      return { text: "idle", tone: "idle" };
    }
    case "asleep": return { text: "asleep", tone: "dim" };
    case "waking": return { text: "waking", tone: "working" };
    case "busy": return { text: "waits for a free place", tone: "dim" };
    case "paused": return { text: "paused", tone: "dim" };
    default: return { text: c.state ?? "", tone: "dim" };
  }
}

/** The badges of a row: owed (letters without an answer), unread (letters to
 *  the owner not read yet), forgotten (when the letters are loaded). */
export function badges(c, letters = null) {
  const out = [];
  const forgotten = letters ? letters.filter((l) => l.forgotten).length : 0;
  if (forgotten) out.push({ key: "forgotten", text: `no answer · ${forgotten}`, tone: "blocked" });
  if ((c.owed ?? 0) > forgotten) out.push({ key: "owed", text: `owed · ${c.owed}`, tone: "warning" });
  if (c.unread > 0) out.push({ key: "unread", text: `${c.unread} unread`, tone: "accent" });
  return out;
}

/** Read, answered or returned: nothing more is owed on it (the core's rule). */
export const settled = (m) => m.state === "read" || m.state === "answered" || m.state === "bounced";

/** The mark beside a letter: where it is and whether it was answered (§3.6, §3.7).
 *  ✓ typed into the agent, ✓✓ read or answered; owed / no answer win over both. */
export function mark(m) {
  const done = settled(m);
  if (m.forgotten_ms && !done) return { text: "no answer", tone: "blocked" };
  if (m.owed_ms && !done) return { text: m.nudged_ms ? "owed · reminded" : m.state === "delivered" ? "owed" : "owed · typed again when it wakes", tone: "warning" };
  switch (m.state) {
    case "queued":
    case "delivering":
      return { text: m.why ? `waiting · ${WHY[m.why] ?? m.why}` : "waiting", tone: "dim" };
    case "delivered": return { text: "✓ delivered", tone: "dim" };
    case "read": return { text: "✓✓ read", tone: "accent" };
    case "answered": return { text: "✓✓ answered", tone: "accent" };
    case "bounced": return { text: "returned", tone: "blocked" };
    default: return { text: m.state ?? "", tone: "dim" };
  }
}

/** Why a letter waits, in words (`why`, §11.3). */
export const WHY = {
  waking: "waking the conversation",
  bot_busy: "the bot has 4 conversations running",
  paused: "the bot is paused",
  busy: "the agent is busy",
  typing: "someone is typing",
};

/**
 * A conversation's letters, oldest first, as the history shows them: who
 * wrote (`You`, the bot, the core, another address), the text, the mark,
 * whether it is an item's letter, and whether it is forgotten (the owner's
 * buttons go on those). Only letters of this conversation (§2.2: thread, to
 * or from the address); letters of items are kept (`item`).
 */
export function letters(mail, conversation) {
  const address = conversation.address;
  const mine = (mail?.messages ?? []).filter((m) => m.thread === conversation.thread || m.to === address || m.from === address);
  return mine.sort(byTime).map((m) => ({
    id: m.id,
    from: m.from,
    to: m.to,
    who: speaker(m.from, address),
    text: m.text ?? "",
    at: m.created_ms ?? 0,
    item: m.item ?? null,
    mark: mark(m),
    // Owed letters are the ones the bot was to answer: letters to the conversation.
    toBot: m.to === address,
    // As the core counts them (api/bots.rs): owed until read, answered or returned,
    // also while it waits (queued) to be typed again after the agent slept.
    owed: Boolean(m.owed_ms) && !settled(m),
    forgotten: Boolean(m.forgotten_ms) && !settled(m),
    attention: Boolean(m.attention),
  }));
}

function speaker(from, address) {
  if (from === OWNER) return "You";
  if (from === NOTICE) return "Mail";
  if (from === address) return "Bot";
  return from ?? "?";
}

/** The letters to the bot that wait for an answer, the forgotten first: what
 *  the "No answer" part of the tab lists, with the owner's buttons. */
export const unanswered = (list) => list.filter((l) => l.toBot && (l.forgotten || l.owed)).sort((a, b) => b.forgotten - a.forgotten || a.at - b.at);

/** What a forgotten letter's buttons run (§3.6 step 5): remind once more, no
 *  answer needed (ack for the conversation's mailbox), and on a task, routine
 *  or ask, restart its agent. Never on direct: there a restart archives the
 *  thread, and the letter would stay forgotten where no one sees it; a fresh
 *  direct conversation is Start fresh, asked for on its own. `cli`: the
 *  core's command as people type it (core.js `cli()`: `qc`, `hc` for an older core). */
export function forgottenActions(letter, conversation, cli = "qc") {
  const out = [
    { key: "nudge", label: "Remind again", tip: `Types the letter to the bot once more (${cli} mail nudge ${letter.id})` },
    { key: "ack", label: "No answer needed", tip: `Marks it done without an answer (${cli} mail ack ${letter.id} --for ${conversation.address})` },
  ];
  if (conversation.kind !== "direct") {
    out.push({ key: "restart", label: "Restart its agent", tip: "Ends this conversation's agent and starts a fresh one without its context; the conversation and its letters stay, and the new agent reads them from mail" });
  }
  return out;
}

/** Whether to offer a fresh direct conversation: after LONG_DIRECT turns (§3.8). */
export const longDirect = (c) => Boolean(c && c.kind === "direct" && (c.turns ?? 0) >= LONG_DIRECT);

/**
 * The owner's summary for this bot ("waiting for you over a day", §3.6,
 * `qc mail digest`): counts, or null when nothing waits.
 */
export function waiting(digest, bot) {
  const d = (digest?.bots ?? []).find((b) => b.bot === bot);
  if (!d) return null;
  const n = { unread: (d.to_owner_unread ?? []).length, forgotten: (d.forgotten ?? []).length, needsYou: (d.needs_you ?? []).length };
  if (!n.unread && !n.forgotten && !n.needsYou) return null;
  const parts = [];
  if (n.unread) parts.push(`${n.unread} unread from the bot`);
  if (n.forgotten) parts.push(`${n.forgotten} without its answer`);
  if (n.needsYou) parts.push(`${n.needsYou} ${n.needsYou === 1 ? "question" : "questions"} on tasks`);
  return { ...n, text: `Waiting over a day: ${parts.join(", ")}.` };
}

/** The bot's totals in its header line: live conversations, owed, forgotten. */
export function totals(bot) {
  const s = sections(bot);
  return {
    live: bot?.live ?? 0,
    max: bot?.max_live ?? 4,
    owed: bot?.owed ?? 0,
    forgotten: bot?.forgotten ?? 0,
    count: s.direct.length + s.task.length + s.routine.length + s.ask.length + s.other.length,
  };
}

/** The first line of a letter, shortened. */
export function firstLine(text, max = 110) {
  const line = `${text ?? ""}`.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n) => String(n).padStart(2, "0");

/** 14:05 today, Yesterday 14:05, else Nov 28 (and the year when another). */
export function when(ms, nowMs) {
  if (!ms) return "";
  const d = new Date(ms);
  const now = new Date(nowMs);
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86400000);
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (days === 0) return time;
  if (days === 1) return `Yesterday ${time}`;
  if (days === -1) return `Tomorrow ${time}`;
  const date = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return d.getFullYear() === now.getFullYear() ? `${date} ${time}` : `${date}, ${d.getFullYear()}`;
}
