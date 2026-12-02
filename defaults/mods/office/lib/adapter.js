// Quoterm's people, items and letters in the shapes Pixel Office's worker
// hands its editor (plugin src/protocol.ts): the desks (`office.desks`), the
// extras (`office.extras`: each desk's workers, trainees and items) and the
// mail (`office.mail`). Pure, for the tests; lib/orca.js serves them.
//
// Who is who: a bot (`qc bots`) or a plain agent is a desk of the plugin (its
// "bot"); a worker it started is one of the plugin's employees ("interns"),
// with the agents the worker started as its trainees ("subagents").
import { NOTICE, OWNER, botOfAddress } from "./people.js";

/**
 * A person's key as the plugin's desk key: a bot's id (`cto`, Orca's bot folder
 * name), anyone else's terminal address. The plugin joins `bot:` and a desk key
 * into one end of a letter and splits it at `:` again, so a desk key has none.
 */
export const deskKey = (key) => (typeof key === "string" && key.startsWith("bot:") ? key.slice(4) : key);

/** Plugin desk states: Quoterm's statuses as Orca's. */
const STATE = { working: "working", blocked: "blocked", waiting: "waiting", done: "done", idle: "idle" };
const stateOf = (status) => STATE[status] ?? "idle";
/** Quoterm item statuses as the plugin's panel names them. */
const ITEM = { "needs-you": "needs_you", "in-progress": "in_progress", planned: "planned", done: "done", canceled: "canceled", cancelled: "canceled" };

/** "[QA] Name" → { role: "QA", name: "Name" }. */
export function splitName(name) {
  const m = /^\s*\[([^\]]{1,24})\]\s*(.*)$/.exec(String(name ?? ""));
  return m ? { role: m[1].trim(), name: m[2].trim() || m[1].trim() } : { role: "", name: String(name ?? "") };
}

/** Program keys that name no agent (programs.json's fallbacks). */
const NO_KIND = new Set(["agent", "program", "shell"]);

/** The agent behind an address as Orca names its kind (`claude`, `codex`…): the program
 *  table's key, else what the agent reported (OSC 7501 `app`), from agents(). */
function agentOf(agentsByAddress, address) {
  const a = agentsByAddress.get(address);
  const key = a?.program?.key;
  return key && !NO_KIND.has(key) ? key : a?.app ?? null;
}

/** Desks: every bot and plain agent the office shows (`people()`'s `bot` and `agent` kinds). */
export function desks(everyone, agents = [], now = Date.now()) {
  const byAddress = new Map((agents ?? []).map((a) => [a.address, a]));
  return everyone
    .filter((p) => p.kind === "bot" || p.kind === "agent")
    .map((p) => {
      const { role, name } = splitName(p.name);
      const agent = p.address ? agentOf(byAddress, p.address) : null;
      const team = everyone.filter((w) => w.kind === "worker" && w.boss === p.key).length;
      return {
        id: deskKey(p.key),
        key: deskKey(p.key),
        hostId: null,
        agents: agent ? [agent] : [],
        name,
        role,
        // Not running: the plugin's idle desk (its bot is away from it).
        state: p.address ? stateOf(p.status) : "idle",
        since: p.since ?? null,
        sessions: p.address ? 1 + team : 0,
        failed: false,
      };
    });
}

/** A worker's or trainee's state, as the plugin's interns have it. */
const internState = (status) => (status ? STATE[status] ?? "unknown" : "unknown");

/**
 * Extras: per desk, its workers (with their trainees) and its items.
 * `items`: `qc item ls --json`'s list.
 */
export function extras(everyone, items = [], agents = [], now = Date.now()) {
  const byAddress = new Map((agents ?? []).map((a) => [a.address, a]));
  const out = {};
  for (const p of everyone) {
    if (p.kind !== "bot" && p.kind !== "agent") continue;
    const workers = everyone.filter((w) => w.kind === "worker" && w.boss === p.key);
    const addresses = new Set([p.address, ...workers.map((w) => w.address)].filter(Boolean));
    const mine = (items ?? []).filter((i) => {
      const a = i?.agent?.address;
      return a && (addresses.has(a) || (p.bot && botOfAddress(a) === p.bot));
    });
    const counts = {};
    for (const i of mine) {
      const s = ITEM[i.status] ?? i.status;
      if (s) counts[s] = (counts[s] ?? 0) + 1;
    }
    const asking = mine.filter((i) => i.status === "needs-you");
    out[deskKey(p.key)] = {
      name: splitName(p.name).name,
      botId: p.bot ?? null,
      agent: p.address ? agentOf(byAddress, p.address) : null,
      interns: workers.map((w) => ({
        id: w.key,
        name: w.label && w.label !== w.name ? `${w.name} · ${w.label}` : w.name,
        agent: agentOf(byAddress, w.address),
        state: internState(w.status),
        live: true,
        since: w.since ?? null,
        subagents: w.kids.map((k) => ({
          id: k.address,
          label: k.name,
          type: null,
          model: null,
          tool: null,
          state: internState(k.status),
          live: true,
          startedAt: null,
          endedAt: null,
        })),
        subagentsObserved: true,
      })),
      items: { counts, needsYou: asking.length || (p.needs === "ask" ? 1 : 0), needsYouTitles: asking.map((i) => i.title).filter(Boolean) },
      // A desk's own helpers are its workers here; it has no trainees of its own.
      trainees: [],
      traineesObserved: true,
    };
  }
  return { at: now, source: "qc", error: null, bots: out };
}

/** Where a letter's end is in the office: a desk, a desk's worker, the owner, or the door. */
export function partyOf(everyone, address) {
  if (address === OWNER) return { kind: "owner", address };
  if (address === NOTICE) return { kind: "system", address };
  const bot = botOfAddress(address);
  const p = everyone.find((x) => x.address === address) ?? (bot ? everyone.find((x) => x.bot === bot) : null);
  if (p?.kind === "worker") return { kind: "intern", key: deskKey(p.boss), workerId: p.key };
  if (p) return { kind: "bot", key: deskKey(p.key) };
  // A trainee's letter: from its worker's desk.
  for (const w of everyone) if (w.kind === "worker" && w.kids.some((k) => k.address === address)) return { kind: "intern", key: deskKey(w.boss), workerId: w.key };
  return { kind: "outside", address };
}

/** The plugin's mail types, from what a Quoterm letter says of itself (it carries no type). */
export function typeOf(letter) {
  if (letter.reply) return "status";
  if (letter.to === OWNER) return "question";
  return "handoff";
}

/** How many letters the journal keeps (the plugin's). */
export const MAIL_KEEP = 50;

/**
 * The mail as the plugin's worker gives it: newest first, at most MAIL_KEEP.
 * `letters`: the mail mod's summary (`{ id, from, to, at, reply }`, oldest
 * first). `seen`: ids of earlier reads (null on the first); a letter is
 * `live` (it may fly) when it is new since then and fresh.
 */
export function mail(letters, everyone, seen, now = Date.now(), freshMs = 30000) {
  const list = Array.isArray(letters) ? letters.filter((l) => l?.id) : [];
  const entries = list
    .slice(-MAIL_KEEP)
    .reverse()
    .map((l) => ({
      id: String(l.id),
      at: typeof l.at === "number" ? l.at : null,
      live: Boolean(seen) && !seen.has(l.id) && (typeof l.at !== "number" || now - l.at < freshMs),
      type: typeOf(l),
      subject: "",
      from: partyOf(everyone, l.from),
      to: partyOf(everyone, l.to),
    }));
  return { mail: { entries, error: null, at: now }, seen: new Set(list.map((l) => l.id)) };
}
