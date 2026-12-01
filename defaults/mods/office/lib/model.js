// Who is in the office and where: pure functions over what Quoterm hands a mod
// (terminals(), agents(), spaces()), the core's bots and items, and the mail
// mod's summary of letters. Tests call them without a window or a core.
//
// The rule from Pixel Office: where someone stands is what they are doing.
// Working: at their desk, typing. Waiting for the person (blocked, or an item
// that needs them): at the person's desk with a sign over the head. Idle or
// done: in the lounge. A bot with nothing running: away, its desk empty.
import { LOOKS } from "../art/sprites.js";
import { roleOf } from "./seating.js";

/** Where the mail mod puts the latest letters between anyone:
 *  `{ letters: [{ id, from, to, at }] }`, newest last, never their text. */
export const MAIL_LETTERS = "quoterm.mail.letters";
/** The person's own end of a letter. */
export const OWNER = "owner";
/** The core's own notices (a letter returned): no one in the office. */
export const NOTICE = "mail";
/** A letter is flown only when it is this new on first sight. */
export const FRESH_MS = 30000;
/** How many pictures of people the art has. */
export const LOOK_COUNT = LOOKS;

const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
const live = (t) => t?.state === "live" || t?.state === "running";
const word = (s) => (s && typeof s === "object" ? s.state ?? null : s ?? null);
const isAgent = (t) => word(t?.status) != null || Boolean(t?.program?.agent);
const local = (t) => !String(t?.address ?? "").includes("/");
const num = (address) => Number(String(address).replace(/^\D+/, "")) || 0;
const worse = (a, b) => ((RANK[b] ?? 0) > (RANK[a] ?? 0) ? b : a);

/** A steady number for a name: the same person always looks the same. */
export function hash(text) {
  let h = 2166136261;
  for (const ch of String(text)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return h >>> 0;
}
export const lookOf = (key) => hash(key) % LOOK_COUNT;

/** A terminal's status as the office shows it: the window's word when it
 *  lists the agent; else the core's, with an error as blocked. */
export function statusOf(t, listed) {
  const a = listed.get(t.address);
  if (a) return a.status ?? null;
  const s = word(t.status);
  return s === "error" ? "blocked" : s;
}

/** Where someone stands for a status and whether the person is needed. */
export function zoneOf(status, needs) {
  if (needs) return "queue";
  if (status === "working") return "desk";
  if (status === "idle" || status === "done") return "lounge";
  return "away";
}

/** The bot id an address names (`bot:cto`, `bot:cto#th7`), or null. */
export const botOfAddress = (address) => /^bot:([a-z0-9][a-z0-9-]*)/.exec(String(address ?? ""))?.[1] ?? null;

/**
 * Everyone the office shows, in a steady order: bots by name, then agents by
 * space and tab. Each: `{ key, kind, name, bot, address, pane, space, status,
 * since, needs, zone, look, avatar, kids }`.
 *
 * - `terminals`, `agents`: Quoterm's live lists; `activeSpace` the shown space's id.
 * - `bots`: `qc bots --json`'s list, or null for a core without it: then a
 *   named agent on this computer (`qc run --name cto claude`) is a bot, as in
 *   the bots panel. A terminal labelled `bot=<id>` is always that bot's.
 * - `items`: `qc item ls --json`'s items; one that needs the person puts its
 *   agent in the queue with a "?".
 * - `prefs`: Settings → Office (lib/place.js `pref`): `spaces` "current"
 *   keeps only those in the shown space (and those in none, like a bot run
 *   in the background); `who` "bots" leaves plain agents out.
 * - `avatars`: bot id → its picture's path in the app's folder.
 *
 * Workers (an agent a bot or an agent started, and a bot's other
 * conversations' terminals) are people of their own, `kind` "worker", right
 * after the one who started them (`boss` its key), at desks of their own,
 * with a `label`: their space, else their kind of work, else their name.
 * The agents a worker starts in turn are its trainees: its `kids`, small by
 * its desk. A bot's or agent's own `kids` are then empty and `team` says how
 * many work for it. Each person also has a `role` (lib/seating.js): "QA" for
 * a "[QA] …" name.
 */
export function people({ terminals = [], agents = [], activeSpace = null, bots = null, items = [], prefs = {}, avatars = {} } = {}) {
  const all = (terminals ?? []).filter(Boolean);
  const listed = new Map((agents ?? []).map((a) => [a.address, a]));
  const byAddress = new Map(all.map((t) => [t.address, t]));
  const fromCore = Array.isArray(bots);
  const parentAgent = (t) => {
    const p = byAddress.get(t.parent);
    return p && live(p) && (isAgent(p) || listed.has(p.address)) ? p : null;
  };

  // Each bot's own terminals.
  const members = new Map();
  const claim = (id, t) => {
    if (!members.has(id)) members.set(id, []);
    members.get(id).push(t);
  };
  for (const t of all) {
    if (!live(t)) continue;
    const label = typeof t.labels?.bot === "string" && t.labels.bot ? t.labels.bot : null;
    if (label) claim(label, t);
    else if (!fromCore && local(t) && t.name && isAgent(t) && !parentAgent(t)) claim(t.name, t);
  }
  const botList = fromCore
    ? bots.filter((b) => b?.id).map((b) => ({ id: b.id, name: b.name || b.id }))
    : [...members.keys()].map((id) => ({ id, name: id }));
  if (fromCore) for (const id of [...members.keys()]) if (!botList.some((b) => b.id === id)) members.delete(id);

  const taken = new Set();
  for (const list of members.values()) for (const t of list) taken.add(t.address);
  // The live agents each one started, and theirs, each with the root's child
  // it descends from (`via`): the workers and, under them, their trainees.
  const kidsOf = (roots) => {
    const out = [];
    const seen = new Set(roots);
    const via = new Map();
    let edge = [...roots];
    while (edge.length) {
      const next = [];
      for (const t of all) {
        if (!live(t) || seen.has(t.address) || !edge.includes(t.parent) || !(isAgent(t) || listed.has(t.address))) continue;
        seen.add(t.address);
        next.push(t.address);
        via.set(t.address, roots.includes(t.parent) ? t.address : via.get(t.parent));
        out.push(Object.assign(Object.create(null), t, { via: via.get(t.address) }));
      }
      edge = next;
    }
    return out;
  };
  const spaceName = new Map((agents ?? []).filter((a) => a.space).map((a) => [a.space, a.space_name ?? null]));

  const needing = new Set();
  for (const i of items ?? []) if (i?.status === "needs-you" && i.agent?.address) needing.add(i.agent.address);
  const asks = (addresses, botId) =>
    [...needing].some((a) => addresses.includes(a) || (botId && botOfAddress(a) === botId));

  const out = [];
  for (const b of botList.sort((x, y) => x.name.localeCompare(y.name) || x.id.localeCompare(y.id))) {
    const own = (members.get(b.id) ?? []).sort((x, y) => num(x.address) - num(y.address));
    const head = own.find((t) => t.labels?.kind === "direct") ?? own.find((t) => !own.some((o) => o.address === t.parent)) ?? own[0] ?? null;
    // The bot's other conversations are its workers too, with what they started under them.
    const others = own.filter((t) => t !== head);
    const kids = [...others.map((t) => Object.assign(Object.create(null), t, { via: t.address })), ...kidsOf(own.map((t) => t.address)).filter((t) => !taken.has(t.address)).map((t) => (others.some((o) => o.address === t.parent) ? Object.assign(t, { via: t.parent }) : t))];
    for (const k of kids) taken.add(k.address);
    const status = head ? statusOf(head, listed) : null;
    const a = head ? listed.get(head.address) : null;
    const spacesOf = (head ? [head] : []).map((t) => listed.get(t.address)?.space).filter(Boolean);
    const needs = status === "blocked" ? "blocked" : asks(head ? [head.address] : [], b.id) ? "ask" : null;
    const key = `bot:${b.id}`;
    const team = workersOf(key, kids, b.id);
    out.push({
      key, kind: "bot", name: b.name, bot: b.id, role: roleOf(b.name),
      address: head?.address ?? null, pane: a?.pane ?? null, space: a?.space ?? spacesOf[0] ?? null,
      spaces: spacesOf, status: own.length ? status ?? own.reduce((s, t) => worse(s, statusOf(t, listed)), null) : null, since: a?.since ?? null, needs, zone: zoneOf(own.length ? status ?? "idle" : null, needs),
      look: lookOf(key), avatar: avatars[b.id] ?? null, kids: [], team: team.length,
    }, ...team);
  }

  // Plain agents: the window's agents list, minus the bots' and every helper.
  const plain = (agents ?? []).filter((a) => {
    if (taken.has(a.address)) return false;
    const t = byAddress.get(a.address);
    return !(t && parentAgent(t));
  });
  for (const a of plain) {
    const t = byAddress.get(a.address) ?? { address: a.address };
    const kids = kidsOf([a.address]).filter((k) => !taken.has(k.address));
    for (const k of kids) taken.add(k.address);
    const needs = a.status === "blocked" ? "blocked" : asks([a.address], null) ? "ask" : null;
    const name = a.pane_name || t.name || a.tab_name || a.program?.name || a.address;
    const team = workersOf(a.address, kids, null);
    out.push({
      key: a.address, kind: "agent", name, bot: null, role: roleOf(name),
      address: a.address, pane: a.pane ?? null, space: a.space ?? null, spaces: a.space ? [a.space] : [],
      status: a.status ?? null, since: a.since ?? null, needs, zone: zoneOf(a.status, needs),
      look: lookOf(a.address), avatar: null, kids: [], team: team.length,
    }, ...team);
  }

  // A worker as a person: at a desk of its own, its trainees small by it.
  function workersOf(boss, kids, botId) {
    return kids.filter((k) => k.via === k.address).map((w) => {
      const a = listed.get(w.address);
      const status = statusOf(w, listed);
      const needs = status === "blocked" ? "blocked" : asks([w.address], null) ? "ask" : null;
      const name = a?.pane_name || w.name || w.template || w.program?.name || w.address;
      const label = (a?.space && spaceName.get(a.space)) || w.labels?.kind || name;
      return {
        key: w.address, kind: "worker", name, label, boss, bot: null, ofBot: botId, role: null,
        address: w.address, pane: a?.pane ?? null, space: a?.space ?? null, spaces: a?.space ? [a.space] : [],
        status, since: a?.since ?? null, needs, zone: zoneOf(status ?? "idle", needs),
        look: lookOf(w.address), avatar: null, kids: kids.filter((k) => k.via === w.address && k.address !== w.address).map((k) => kidOf(k, listed)), team: 0,
      };
    });
  }

  const p = { spaces: prefs?.spaces === "all" ? "all" : "current", who: prefs?.who === "bots" ? "bots" : "all" };
  const shown = new Set();
  return distinctLooks(out.filter((x) => {
    // Workers come and go with the one who started them.
    if (x.kind === "worker") return shown.has(x.boss);
    if (p.who === "bots" && x.kind !== "bot") return false;
    // In no space (a bot in the background, or one asleep): always here.
    if (p.spaces === "all" || !activeSpace || x.spaces.length === 0 || x.spaces.includes(activeSpace)) {
      shown.add(x.key);
      return true;
    }
    return false;
  }));
}

/** Two people shown together never look alike while there are looks to spare:
 *  a taken look moves on to the next free one, in the office's order. */
export function distinctLooks(list) {
  const used = new Set();
  return list.map((p) => {
    let look = p.look;
    for (let i = 0; i < LOOK_COUNT && used.has(look); i += 1) look = (look + 1) % LOOK_COUNT;
    used.add(look);
    return look === p.look ? p : { ...p, look };
  });
}

function kidOf(t, listed) {
  const a = listed.get(t.address);
  return { address: t.address, name: a?.pane_name || t.name || t.template || t.program?.name || t.address, status: statusOf(t, listed), pane: a?.pane ?? null, look: lookOf(t.address) };
}

/** Desks: who keeps which. Everyone keeps the desk they had; a newcomer takes
 *  the first free one. `prev`: key → desk from before. Returns a new Map. */
export function seat(prev, everyone) {
  const next = new Map();
  const used = new Set();
  for (const p of everyone) {
    const d = prev?.get(p.key);
    if (d != null && !used.has(d)) {
      next.set(p.key, d);
      used.add(d);
    }
  }
  let free = 0;
  for (const p of everyone) {
    if (next.has(p.key)) continue;
    while (used.has(free)) free += 1;
    next.set(p.key, free);
    used.add(free);
  }
  return next;
}

/** Who a letter's end is in the office: `{ kind: "owner" }` for the person,
 *  `{ kind: "person", key }` for someone shown (a helper is its top one), or
 *  `{ kind: "door" }` for anyone else (gone, outside, not shown). */
export function endpoint(everyone, address) {
  const a = String(address ?? "");
  if (a === OWNER) return { kind: "owner" };
  const bot = botOfAddress(a);
  // A worker shown is its own end; a trainee is its worker's.
  for (const p of everyone) if (p.address === a) return { kind: "person", key: p.key };
  for (const p of everyone) {
    if (bot && p.bot === bot) return { kind: "person", key: p.key };
    if (p.kids.some((k) => k.address === a)) return { kind: "person", key: p.key };
  }
  if (!bot) for (const p of everyone) if (p.name === a || p.bot === a) return { kind: "person", key: p.key };
  return { kind: "door" };
}

/**
 * New letters to fly. `seen` is the ids seen before (null on the first look:
 * everything then is old news, nothing flies). A letter flies when it is new,
 * not the core's notice, and at most FRESH_MS old. Returns `{ seen, flights }`,
 * each flight `{ id, from, to, at }` with `from`/`to` from `endpoint`.
 */
export function flights(seen, letters, everyone, now) {
  const list = Array.isArray(letters) ? letters.filter((l) => l?.id) : [];
  const next = new Set(list.map((l) => l.id));
  if (!seen) return { seen: next, flights: [] };
  const out = [];
  for (const l of list) {
    if (seen.has(l.id) || l.from === NOTICE || l.to === NOTICE) continue;
    if (typeof l.at === "number" && now - l.at > FRESH_MS) continue;
    const from = endpoint(everyone, l.from);
    const to = endpoint(everyone, l.to);
    // The same end on both sides flies nowhere: a bot writing to its helper,
    // or two strangers, both at the door.
    if (from.kind === to.kind && from.key === to.key) continue;
    out.push({ id: l.id, from, to, at: now });
  }
  return { seen: next, flights: out };
}

/** The folded strip's words: how many work, wait for the person, rest. */
export function counts(everyone) {
  const c = { working: 0, waiting: 0, resting: 0, away: 0 };
  for (const p of everyone) {
    if (p.zone === "queue") c.waiting += 1;
    else if (p.zone === "desk") c.working += 1;
    else if (p.zone === "lounge") c.resting += 1;
    else c.away += 1;
  }
  return c;
}

/** One line for a person's tooltip: name, status and for how long, space. */
export function describe(p, spaceName = null, now = Date.now()) {
  const word = p.needs === "blocked" ? "needs you" : p.needs === "ask" ? "asks you (an item)" : p.status ?? "not running";
  const since = p.since ? ` for ${ago(now - p.since)}` : "";
  const where = spaceName ? ` · ${spaceName}` : p.space ? "" : p.address ? " · background" : "";
  const team = p.team ? ` · ${p.team} worker${p.team === 1 ? "" : "s"}` : "";
  const kids = p.kids.length ? ` · ${p.kids.length} trainee${p.kids.length === 1 ? "" : "s"}` : "";
  const label = p.kind === "worker" && p.label && p.label !== p.name ? ` (${p.label})` : "";
  return `${p.name}${label}: ${word}${since}${where}${team}${kids}`;
}

export function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h ${m % 60}m` : `${Math.floor(h / 24)}d`;
}
