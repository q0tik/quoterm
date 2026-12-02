// The owner's mail as the window shows it: conversations, marks, who to
// answer. Pure functions over `qc mail ls --mailbox owner --json`.

export const OWNER = "owner";
/** Notices from the core itself (a message bounced). */
export const NOTICE = "mail";

const byTime = (a, b) => a.created_ms - b.created_ms || num(a.id) - num(b.id);
const num = (id) => Number(String(id).replace(/^\D+/, "")) || 0;

/** Mail waiting for the owner to look at it: delivered to them, not read yet. */
export const unread = (messages) => (messages ?? []).filter((m) => m.to === OWNER && m.state === "delivered");

/** The agent the owner talks to in these messages: the other side of the
 *  latest one, never the core's notices. Null for a thread of notices only. */
export function peerOf(messages) {
  for (const m of [...messages].sort(byTime).reverse()) {
    const other = m.from === OWNER ? m.to : m.to === OWNER ? m.from : null;
    if (other && other !== NOTICE) return other;
  }
  return null;
}

/** The last message sent to the owner by an agent (not a notice): what a reply answers. */
export function lastToOwner(messages) {
  return [...messages].sort(byTime).reverse().find((m) => m.to === OWNER && m.from !== NOTICE) ?? null;
}

/** How the owner's answer goes out. An agent's message still waiting for an
 *  answer: `mail reply <it>`, so the answer is tied to it. Otherwise (already
 *  answered, or the owner wrote first): a new message to the same agent in the
 *  same conversation, `mail send <agent> --in <thread>`. */
export function answerRoute(thread) {
  const last = lastToOwner(thread.messages);
  if (last && last.state !== "answered") return { kind: "reply", id: last.id, to: last.from };
  if (!thread.peer) return null;
  return { kind: "send", to: thread.peer, within: thread.id };
}

/** Conversations, the ones with unread mail first, then the latest first. */
export function conversations(data) {
  const labels = new Map((data?.threads ?? []).map((t) => [t.id, t.labels ?? {}]));
  const groups = new Map();
  for (const m of data?.messages ?? []) {
    if (!groups.has(m.thread)) groups.set(m.thread, []);
    groups.get(m.thread).push(m);
  }
  const list = [...groups].map(([id, messages]) => {
    messages.sort(byTime);
    const last = messages[messages.length - 1];
    const tags = labels.get(id) ?? {};
    return {
      id, messages, last,
      peer: peerOf(messages),
      unread: unread(messages).length,
      at: last.created_ms,
      labels: tags,
      card: tags.card ?? null,
    };
  });
  return list.sort((a, b) => (b.unread > 0) - (a.unread > 0) || b.at - a.at || num(b.id) - num(a.id));
}

/** Where one of the owner's messages is: the mark beside it.
 *  ✓ typed into the agent, ✓✓ the agent read or answered it. */
export function mark(m) {
  switch (m.state) {
    case "queued":
    case "delivering":
      return { icon: "clock", text: "waiting", tone: "dim", why: m.why ?? null };
    case "delivered":
      return { icon: "check", text: "✓ delivered", tone: "dim", why: null };
    case "read":
      return { icon: "check-check", text: "✓✓ read", tone: "accent", why: null };
    case "answered":
      return { icon: "check-check", text: "✓✓ answered", tone: "accent", why: null };
    case "bounced":
      return { icon: "undo", text: "returned", tone: "blocked", why: m.why ?? "its agent is gone" };
    default:
      return { icon: null, text: m.state ?? "", tone: "dim", why: null };
  }
}

/** The first line of a message, shortened. */
export function firstLine(text, max = 90) {
  const line = `${text ?? ""}`.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n) => String(n).padStart(2, "0");

/** 14:05 today, Yesterday, else Nov 28 (Nov 28, 2025 in another year). */
export function when(ms, nowMs) {
  const d = new Date(ms);
  const now = new Date(nowMs);
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86400000);
  if (days <= 0) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (days === 1) return "Yesterday";
  const date = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return d.getFullYear() === now.getFullYear() ? date : `${date}, ${d.getFullYear()}`;
}

/** Messages to the owner that are new since `seen` and still unread: what to
 *  announce. One per conversation, the latest, with how many came. */
export function arrivals(seen, messages) {
  const fresh = unread(messages).filter((m) => !seen.has(m.id));
  const byThread = new Map();
  for (const m of fresh.sort(byTime)) byThread.set(m.thread, { message: m, count: (byThread.get(m.thread)?.count ?? 0) + 1 });
  return [...byThread.values()];
}

/** Who an address is, from the live agents and terminals: a name to show and
 *  where it runs. One that is gone keeps the name it had (`known`), else its address. */
export function who(address, agents, terminals, known = {}) {
  if (address === OWNER) return { name: "You", place: null, live: true, status: null, address };
  if (address === NOTICE) return { name: "Mail", place: null, live: true, status: null, address };
  const a = (agents ?? []).find((x) => x.address === address);
  if (a) {
    // Several agents often run the same program: the tab (or pane) someone
    // named tells them apart; an unnamed tab is only its number.
    const program = a.program?.name || a.app || null;
    const tab = a.tab_name && !/^\d+$/.test(a.tab_name) ? a.tab_name : null;
    const name = a.pane_name || tab || program || address;
    const place = [name === program ? null : program, a.space_name].filter(Boolean).join(" · ");
    return { name, place, live: true, status: a.status ?? null, address, icon: a.program?.icon ?? null, tint: a.program?.tint ?? true };
  }
  const t = (terminals ?? []).find((x) => x.address === address);
  if (t) {
    const live = t.state === "live" || t.state === "running";
    const program = t.program?.name || null;
    const name = t.name || program || address;
    return { name, place: name === program ? null : program, live, status: null, address, icon: t.program?.icon ?? null, tint: t.program?.tint ?? true };
  }
  const k = known?.[address];
  return { name: k?.name ?? address, place: k?.place ?? null, live: false, status: null, address, icon: k?.icon ?? null, tint: k?.tint ?? true };
}

/** Names worth keeping for the agents mail mentions, so a conversation with an
 *  agent that has gone still says who it was. Null when nothing changed. */
export function remember(known, messages, agents) {
  const next = { ...(known ?? {}) };
  let changed = false;
  const live = new Map((agents ?? []).map((a) => [a.address, a]));
  for (const m of messages ?? []) {
    for (const address of [m.from, m.to]) {
      if (address === OWNER || address === NOTICE || !live.has(address)) continue;
      const p = who(address, [live.get(address)], []);
      const entry = { name: p.name, place: p.place, icon: p.icon ?? null, tint: p.tint ?? true };
      if (JSON.stringify(next[address]) !== JSON.stringify(entry)) {
        next[address] = entry;
        changed = true;
      }
    }
  }
  return changed ? next : null;
}

/** Who has a mailbox now: every terminal on this computer (mail stays here)
 *  whose agent reports status, as the core sees them, in or out of a space
 *  (`qc run --bg` agents too). Agents the window shows come first, in its order. */
export function recipients(terminals, agents) {
  const shown = (agents ?? []).map((a) => a.address);
  const rank = (address) => (shown.includes(address) ? shown.indexOf(address) : shown.length);
  return (terminals ?? [])
    .filter((t) => !String(t.address).includes("/") && (t.state === "live" || t.state === "running") && t.status != null)
    .map((t) => ({ address: t.address, status: typeof t.status === "object" ? t.status.state ?? null : t.status }))
    .sort((a, b) => rank(a.address) - rank(b.address));
}

/** How many conversations the summary for other mods keeps: every unread one,
 *  then the latest. */
export const PEERS_KEEP = 60;

/** The owner's conversations in short, for other mods (the bots panel reads it
 *  from shared "quoterm.mail.peers"): each one's agent, unread count, latest
 *  time, first line and labels. Never the letters themselves. */
export function peers(data) {
  // Unread first, then the latest, as conversations() sorts them.
  const list = conversations(data);
  const kept = list.slice(0, Math.max(PEERS_KEEP, list.filter((c) => c.unread > 0).length));
  return {
    threads: kept.map((c) => ({
      id: c.id,
      peer: c.peer,
      unread: c.unread,
      at: c.at,
      title: firstLine(c.messages[0]?.text, 60),
      labels: c.labels,
    })),
  };
}

/** The owner's part of `mail ls --all`: what `--mailbox owner` answers, the
 *  mail to or from the owner (the core's notices to them included). */
export function ownerPart(data) {
  const messages = (data?.messages ?? []).filter((m) => m.from === OWNER || m.to === OWNER);
  const ids = new Set(messages.map((m) => m.thread));
  return { ...data, messages, threads: (data?.threads ?? []).filter((t) => ids.has(t.id)) };
}

/** How many letters the summary for other mods keeps. */
export const LETTERS_KEEP = 50;

/** The latest letters between anyone, for other mods (the office reads it
 *  from shared "quoterm.mail.letters"): who wrote to whom and when, and
 *  whether it answers another (`reply`), oldest first, never the text; not
 *  the core's own notices. */
export function letters(data) {
  const list = (data?.messages ?? []).filter((m) => m.from !== NOTICE && m.to !== NOTICE).sort(byTime);
  return { letters: list.slice(-LETTERS_KEEP).map((m) => ({ id: m.id, from: m.from, to: m.to, at: m.created_ms, ...(m.in_reply_to ? { reply: true } : {}) })) };
}
