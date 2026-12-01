// Who is in the office and where: pure functions over what Quoterm hands a mod
// (terminals(), agents(), spaces()), the core's bots and items, and the mail
// mod's summary of letters. Tests call them without a window or a core.
//
// The rule from Pixel Office: where someone stands is what they are doing.
// Working: at their desk, typing. Waiting for the person (blocked, or an item
// that needs them): at the person's desk with a sign over the head. Idle or
// done: in the lounge. A bot with nothing running: away, its desk empty.
import { LOOKS } from "../art/sprites.js";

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
 * Helpers (an agent another agent started) aren't at desks of their own: they
 * are `kids` of the one at the top, with their status.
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
  // The live agents each one started, and theirs: helpers.
  const kidsOf = (roots) => {
    const out = [];
    const seen = new Set(roots);
    let edge = [...roots];
    while (edge.length) {
      const next = [];
      for (const t of all) {
        if (!live(t) || seen.has(t.address) || !edge.includes(t.parent) || !(isAgent(t) || listed.has(t.address))) continue;
        seen.add(t.address);
        next.push(t.address);
        out.push(t);
      }
      edge = next;
    }
    return out;
  };

  const needing = new Set();
  for (const i of items ?? []) if (i?.status === "needs-you" && i.agent?.address) needing.add(i.agent.address);
  const asks = (addresses, botId) =>
    [...needing].some((a) => addresses.includes(a) || (botId && botOfAddress(a) === botId));

  const out = [];
  for (const b of botList.sort((x, y) => x.name.localeCompare(y.name) || x.id.localeCompare(y.id))) {
    const own = (members.get(b.id) ?? []).sort((x, y) => num(x.address) - num(y.address));
    const head = own.find((t) => t.labels?.kind === "direct") ?? own.find((t) => !own.some((o) => o.address === t.parent)) ?? own[0] ?? null;
    const kids = [...own.filter((t) => t !== head), ...kidsOf(own.map((t) => t.address)).filter((t) => !taken.has(t.address))];
    for (const k of kids) taken.add(k.address);
    const status = own.reduce((s, t) => worse(s, statusOf(t, listed)), null);
    const a = head ? listed.get(head.address) : null;
    const spacesOf = own.map((t) => listed.get(t.address)?.space).filter(Boolean);
    const addresses = [...own, ...kids].map((t) => t.address);
    const needs = status === "blocked" ? "blocked" : asks(addresses, b.id) ? "ask" : null;
    out.push({
      key: `bot:${b.id}`, kind: "bot", name: b.name, bot: b.id,
      address: head?.address ?? null, pane: a?.pane ?? null, space: a?.space ?? spacesOf[0] ?? null,
      spaces: spacesOf, status, since: a?.since ?? null, needs, zone: zoneOf(status, needs),
      look: lookOf(`bot:${b.id}`), avatar: avatars[b.id] ?? null, kids: kids.map((k) => kidOf(k, listed)),
    });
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
    const addresses = [a.address, ...kids.map((k) => k.address)];
    const needs = a.status === "blocked" ? "blocked" : asks(addresses, null) ? "ask" : null;
    out.push({
      key: a.address, kind: "agent", name: a.pane_name || t.name || a.tab_name || a.program?.name || a.address, bot: null,
      address: a.address, pane: a.pane ?? null, space: a.space ?? null, spaces: a.space ? [a.space] : [],
      status: a.status ?? null, since: a.since ?? null, needs, zone: zoneOf(a.status, needs),
      look: lookOf(a.address), avatar: null, kids: kids.map((k) => kidOf(k, listed)),
    });
  }

  const p = { spaces: prefs?.spaces === "all" ? "all" : "current", who: prefs?.who === "bots" ? "bots" : "all" };
  return distinctLooks(out.filter((x) => {
    if (p.who === "bots" && x.kind !== "bot") return false;
    if (p.spaces === "all" || !activeSpace) return true;
    // In no space (a bot in the background, or one asleep): always here.
    return x.spaces.length === 0 || x.spaces.includes(activeSpace);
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
  for (const p of everyone) {
    if (bot && p.bot === bot) return { kind: "person", key: p.key };
    if (p.address === a || p.kids.some((k) => k.address === a)) return { kind: "person", key: p.key };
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
  const kids = p.kids.length ? ` · ${p.kids.length} helper${p.kids.length === 1 ? "" : "s"}` : "";
  return `${p.name}: ${word}${since}${where}${kids}`;
}

export function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h ${m % 60}m` : `${Math.floor(h / 24)}d`;
}
