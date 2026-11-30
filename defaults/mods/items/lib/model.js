// Items as the window shows them: groups, counts, marks, what to announce,
// whether a write went through. Pure functions over `hc item ls --json` and
// `hc item show <id> --json` (herdr-core's ITEMS.md, docs/plans/agent-items.md §3).

export const OWNER = "owner";

/** The open statuses in the order the list shows them, then the closed ones. */
export const OPEN = ["needs-you", "in-progress", "waiting", "planned"];
export const CLOSED = ["done", "cancelled"];
export const isClosed = (status) => CLOSED.includes(status);

export const GROUPS = [
  { id: "needs-you", title: "Needs you" },
  { id: "in-progress", title: "In progress" },
  { id: "waiting", title: "Waiting" },
  { id: "planned", title: "Planned" },
  { id: "closed", title: "Closed · 7 days" },
];

export const STATUS_WORDS = {
  "needs-you": "needs you", "in-progress": "in progress", waiting: "waiting", planned: "planned", done: "done", cancelled: "cancelled",
};

const num = (id) => Number(String(id ?? "").replace(/^\D+/, "")) || 0;
/** Event ids grow on a core: e44 is newer than e9. */
export const newer = (a, b) => num(a) > num(b);

/** The items in their groups, the latest change first in each. `agent`: only that agent's. */
export function groups(items, agent = null) {
  const shown = (items ?? []).filter((i) => !agent || i.agent?.address === agent);
  return GROUPS.map((g) => ({
    ...g,
    items: shown.filter((i) => (g.id === "closed" ? isClosed(i.status) : i.status === g.id))
      .sort((a, b) => (b.updated_ms ?? 0) - (a.updated_ms ?? 0) || num(b.id) - num(a.id)),
  }));
}

/** How many items are in each state. */
export function counts(items) {
  const c = { needsYou: 0, inProgress: 0, waiting: 0, planned: 0, closed: 0 };
  for (const i of items ?? []) {
    if (i.status === "needs-you") c.needsYou += 1;
    else if (i.status === "in-progress") c.inProgress += 1;
    else if (i.status === "waiting") c.waiting += 1;
    else if (i.status === "planned") c.planned += 1;
    else if (isClosed(i.status)) c.closed += 1;
  }
  return c;
}

/** The bar's tooltip: "Items: 2 need you · 5 in progress". */
export function tip(c, error = null) {
  if (error) return `Items: ${error}`;
  const parts = [];
  if (c.needsYou) parts.push(`${c.needsYou} need${c.needsYou === 1 ? "s" : ""} you`);
  if (c.inProgress) parts.push(`${c.inProgress} in progress`);
  if (c.waiting) parts.push(`${c.waiting} waiting`);
  return parts.length ? `Items: ${parts.join(" · ")}` : "Items";
}

/** The agents the items belong to, for the filter: each address once, by name. */
export function agentsOf(items) {
  const seen = new Map();
  for (const i of items ?? []) if (i.agent?.address && !seen.has(i.agent.address)) seen.set(i.agent.address, i.agent);
  return [...seen.values()].sort((a, b) => `${a.name ?? a.address}`.localeCompare(`${b.name ?? b.address}`));
}

/** Who an item's agent is, in words. */
export const agentName = (agent) => agent?.name || agent?.address || "its agent";

/** Whether the owner's answer, comment, done or cancel can reach the agent:
 *  an agent whose terminal has finished (or a deleted bot) can't be written to. */
export const reachable = (item) => item?.agent?.live !== false;

/** The mark beside one of the owner's writes, from its mail (`MailRef`):
 *  waiting while it isn't typed yet, ✓ typed into the agent, ✓✓ read
 *  (`hc mail ack`), returned when the agent went away after it was sent,
 *  "not sent" when it was gone already. */
export function mark(mail) {
  if (!mail) return null;
  switch (mail.state) {
    case "owed":
    case "queued":
    case "delivering":
      return { icon: "clock", text: "waiting", tone: "dim", why: mail.why ?? null, final: false };
    case "delivered":
      return { icon: "check", text: "✓ delivered", tone: "dim", why: null, final: false };
    case "read":
    case "answered":
      return { icon: "check-check", text: "✓✓ read", tone: "accent", why: null, final: true };
    case "bounced":
      return { icon: "undo", text: "returned", tone: "blocked", why: mail.why ?? "its agent is gone", final: true };
    case "none":
      return { icon: "x", text: "not sent", tone: "dim", why: mail.why ?? null, final: true };
    default:
      return { icon: null, text: mail.state ?? "", tone: "dim", why: mail.why ?? null, final: true };
  }
}

/** True while the owner's latest letter in the feed can still change its mark. */
export function pendingMail(events) {
  const last = [...(events ?? [])].reverse().find((e) => e.mail);
  return Boolean(last && !mark(last.mail).final);
}

/** The first line of a text, shortened. */
export function firstLine(text, max = 90) {
  const line = `${text ?? ""}`.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

/** The list row's second line: who did the last thing and what. */
export function preview(item) {
  const e = item?.last_event;
  if (!e) return "";
  const text = firstLine(e.text, 80);
  if (e.by === OWNER) return `You: ${text}`;
  if (e.kind === "ask") return `asked: ${text}`;
  return text;
}

/** An item has something the owner hasn't looked at: its last event is newer
 *  than the one they saw (`seen[item]`). */
export const unseen = (item, seen) => Boolean(item?.last_event?.id) && item.last_event.by !== OWNER
  && (!seen?.[item.id] || newer(item.last_event.id, seen[item.id]));

/** What changed since the last look that the owner should hear about:
 *  a new question (a new `ask`, or more open questions than before) and a
 *  letter that came back (`returned` turning true: its agent left after it
 *  was sent). A write that never went out (`mail.state: "none"`) isn't
 *  announced: the window says so at once. `prev` null is the first look,
 *  which only remembers. Returns `{ notes, next }`. */
export function arrivals(prev, items) {
  const next = {};
  const notes = [];
  for (const i of items ?? []) {
    const ask = i.last_event?.kind === "ask" ? i.last_event.id : prev?.[i.id]?.ask ?? null;
    next[i.id] = { ask, open: i.open_questions ?? 0, returned: Boolean(i.returned) };
    if (!prev) continue;
    const was = prev[i.id];
    const asked = i.last_event?.kind === "ask" && i.last_event.id !== (was?.ask ?? null);
    const more = (i.open_questions ?? 0) > (was?.open ?? 0);
    if (!isClosed(i.status) && (asked || more) && (i.open_questions ?? 0) > 0) {
      notes.push({
        title: `${agentName(i.agent)} needs you`,
        body: firstLine(i.last_event?.kind === "ask" ? i.last_event.text : i.title, 140) || i.title,
        level: "info",
        item: i.id,
      });
    }
    if (i.returned && !(was?.returned)) {
      notes.push({
        title: `Your answer came back: ${i.agent?.address ?? "its agent"} is gone`,
        body: firstLine(i.title, 140),
        level: "warning",
        item: i.id,
      });
    }
  }
  return { notes, next };
}

/** The questions still waiting for an answer. */
export const openQuestions = (item) => (item?.questions ?? []).filter((q) => q.state === "open");

/** Characters the core drops from text (all control characters but newline and tab). */
// eslint-disable-next-line no-control-regex
export const clean = (text) => `${text ?? ""}`.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");

/** The owner's own write among `events`, after a `conflict`: an event by the
 *  owner of the same kind with the same text, newer than `after` (the last
 *  event of the version the window acted on). Found: the write went through
 *  before (a repeat after a lost answer), so nothing is sent again.
 *  `sent`: `{ kind: "comment" | "done" | "cancel", text, after }`. */
export function ownWrite(events, sent) {
  const want = clean(sent.text ?? "").trim();
  return (events ?? []).some((e) => {
    if (e.by !== OWNER || (sent.after && !newer(e.id, sent.after))) return false;
    const d = e.data ?? {};
    if (sent.kind === "comment") return e.kind === "comment" && clean(d.text).trim() === want;
    const to = sent.kind === "done" ? "done" : "cancelled";
    const said = sent.kind === "done" ? d.note : d.reason;
    return e.kind === "status" && d.to === to && clean(said ?? "").trim() === want;
  });
}

/** An answer in words: "2. Wait for Monday — "only after CI"". */
export function answerText(q, a) {
  const pick = (a?.pick ?? [])[0];
  const option = pick != null ? q?.options?.[pick - 1] : null;
  const chosen = option ? `${pick}. ${option.label}` : null;
  const text = a?.text ? `"${a.text}"` : null;
  return [chosen, text].filter(Boolean).join(" — ");
}

/** One event as the feed shows it: who, a short line, and its body. */
export function describe(event, item) {
  const d = event.data ?? {};
  const q = (id) => (item?.questions ?? []).find((x) => x.id === id) ?? null;
  switch (event.kind) {
    case "created":
      return { line: `created (${STATUS_WORDS[d.status] ?? d.status ?? "planned"})`, body: d.title ?? null };
    case "edited":
      return { line: `edited ${Object.keys(d).join(", ")}`, body: null };
    case "status": {
      const why = d.note ?? d.reason ?? null;
      return { line: `${STATUS_WORDS[d.from] ?? d.from} → ${STATUS_WORDS[d.to] ?? d.to}${why ? `: ${why}` : ""}`, body: null };
    }
    case "comment":
      return { line: "comment", body: d.text ?? "" };
    case "ask":
      return { line: "asked", body: d.context ?? null, questions: (d.questions ?? []).map(q).filter(Boolean) };
    case "answer":
      return {
        line: "answered",
        body: (d.answers ?? []).map((a) => `${a.question} ${q(a.question)?.prompt ?? ""} → ${answerText(q(a.question), a)}`).join("\n"),
      };
    case "link": {
      const added = (d.added ?? []).map((l) => l.ref);
      const removed = (d.removed ?? []).map((l) => `−${l.ref}`);
      return { line: "links", body: [...added, ...removed].join(", ") };
    }
    default:
      return { line: event.kind, body: null };
  }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n) => String(n).padStart(2, "0");

/** 14:05 today, Yesterday, else Nov 28 (Nov 28, 2025 in another year). */
export function when(ms, nowMs) {
  if (!ms) return "";
  const d = new Date(ms);
  const now = new Date(nowMs);
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86400000);
  if (days <= 0) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (days === 1) return "Yesterday";
  const date = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return d.getFullYear() === now.getFullYear() ? date : `${date}, ${d.getFullYear()}`;
}
