// Who the bots are and what the panel shows of each. Pure functions over what
// Quoterm hands a mod (terminals(), agents()) and the mail mod's summary in
// shared "quoterm.mail.peers"; tests call them without a window or a core.

/** Where the mail mod puts its summary of the owner's conversations:
 *  `{ threads: [{ id, peer, unread, at, title, labels }] }`. */
export const MAIL_PEERS = "quoterm.mail.peers";

const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };

const live = (t) => t.state === "live" || t.state === "running";
const local = (t) => !String(t.address ?? "").includes("/");
const word = (s) => (s && typeof s === "object" ? s.state ?? null : s ?? null);
const isAgent = (t) => word(t.status) != null || Boolean(t.program?.agent);
const num = (address) => Number(String(address).replace(/^\D+/, "")) || 0;

/** A terminal's status as the panel says it. One in the window's agents list
 *  keeps the window's word (done until the person looks). A bot running
 *  outside every space has nobody to look: its done is idle, an error blocked. */
export function statusOf(t, listed) {
  if (listed?.has(t.address)) return listed.get(t.address).status ?? null;
  const s = word(t.status);
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
}

/** The bot a terminal belongs to, or null. A terminal the core labels
 *  `bot=<id>` is that bot's (herdr-core's own bots, to come); until then an
 *  agent on this computer with a name (`hc run --name cto claude`, or a
 *  template's) is one. Unnamed agents stay in the Agents list. Whether a
 *  named agent is some other agent's helper, `listBots` decides. */
export function botOf(t) {
  if (!t || !local(t) || !live(t)) return null;
  const label = t.labels?.bot;
  if (typeof label === "string" && label) return { id: label, name: null };
  if (!isAgent(t)) return null;
  if (t.name) return { id: t.name, name: t.name };
  if (t.template) return { id: `${t.template}@${t.address}`, name: t.template };
  return null;
}

/** Every bot, by name. The one place the panel learns who the bots are.
 *
 *  Each: `{ id, name, address, status, program, pane, focused, space, unread,
 *  threads, kids, folder, description, avatar, error }`. `address` is the
 *  bot's own terminal (null when it has none live), `pane` its pane in a space
 *  (null for one started with `hc run --bg`), `threads` its mail
 *  conversations, unread first, `kids` its other live terminals and
 *  sub-agents, depth first, each with `depth`.
 *
 *  `folders` are the bots on disk (`listFolders` in botfiles.js: `bots/<id>/`
 *  with a bot.md): each shows even when nothing of it runs (`address` null,
 *  `status` null), and lends a running bot of the same id its name, purpose
 *  and avatar. `folder` is true for those.
 *
 *  `core` is `hc bots --json`'s `bots` (§11.3, `coreBots` in botfiles.js), or
 *  null for a core without it. Given, it is the list: those bots and no
 *  others, each with its name, purpose, pause and error as the core reads
 *  them; their terminals are the ones labelled `bot=<id>`, headed as above. Named agents are then
 *  agents, not bots. Null: the bots are the folders and the terminals, as
 *  above. */
export function listBots(terminals, agents, mail, folders = [], core = null) {
  const fromCore = Array.isArray(core);
  const all = (terminals ?? []).filter(Boolean);
  const listed = new Map((agents ?? []).map((a) => [a.address, a]));
  const byAddress = new Map(all.map((t) => [t.address, t]));
  // A named agent another live agent started is that agent's helper, shown under it.
  const helper = (t) => {
    const p = byAddress.get(t.parent);
    return Boolean(p && live(p) && isAgent(p));
  };
  const groups = new Map();
  for (const t of all) {
    const b = botOf(t);
    if (!b || (!t.labels?.bot && (fromCore || helper(t)))) continue;
    if (!groups.has(b.id)) groups.set(b.id, { id: b.id, name: b.name, members: [] });
    const g = groups.get(b.id);
    g.name ??= b.name;
    g.members.push(t);
  }
  const threads = mail?.threads ?? [];
  const disk = new Map((folders ?? []).filter((f) => f?.id).map((f) => [f.id, f]));
  const byFolder = fromCore ? new Map(core.filter((b) => b?.id).map((b) => [b.id, fromCoreBot(b, disk.get(b.id))])) : disk;
  // With the core's list, a terminal of a bot it doesn't know (one deleted) is no bot.
  if (fromCore) for (const id of [...groups.keys()]) if (!byFolder.has(id)) groups.delete(id);
  const bots = [...groups.values()].map((g) => {
    // The bot's own terminal: its direct conversation with the owner (the core
    // labels it kind=direct); without one, the one no other of its terminals
    // started, the oldest first.
    const mine = new Set(g.members.map((t) => t.address));
    const roots = g.members.filter((t) => !mine.has(t.parent)).sort((a, b) => num(a.address) - num(b.address));
    const direct = g.members.filter((t) => t.labels?.kind === "direct").sort((a, b) => num(a.address) - num(b.address));
    const head = direct[0] ?? roots[0] ?? g.members[0];
    const a = listed.get(head.address);
    const addresses = new Set(g.members.map((t) => t.address));
    // Its other terminals' roots under it, each once, with what they started.
    const others = roots.filter((r) => r.address !== head.address);
    const seen = new Set([head.address, ...others.map((r) => r.address)]);
    const kids = tree(all, head.address, listed, 1, seen)
      .concat(others.flatMap((r) => [{ ...kid(r, listed), depth: 1 }, ...tree(all, r.address, listed, 2, seen)]));
    for (const k of kids) addresses.add(k.address);
    const own = threads
      .filter((th) => th.labels?.bot === g.id || addresses.has(th.peer))
      .sort((x, y) => (y.unread > 0) - (x.unread > 0) || y.at - x.at);
    return {
      id: g.id,
      name: g.name ?? head.name ?? g.id,
      address: head.address,
      status: statusOf(head, listed),
      program: head.program ?? null,
      pane: a?.pane ?? null,
      focused: Boolean(a?.focused),
      space: a?.space_name ?? null,
      unread: own.reduce((n, th) => n + (th.unread ?? 0), 0),
      threads: own,
      kids,
      ...fromFolder(byFolder.get(g.id)),
    };
  });
  // Bots on disk with nothing running: shown all the same, to open or start.
  const running = new Set(bots.map((b) => b.id));
  for (const f of byFolder.values()) {
    if (running.has(f.id)) continue;
    const own = threads.filter((th) => th.labels?.bot === f.id).sort((x, y) => (y.unread > 0) - (x.unread > 0) || y.at - x.at);
    bots.push({ id: f.id, name: f.id, address: null, status: null, program: null, pane: null, focused: false, space: null,
      unread: own.reduce((n, th) => n + (th.unread ?? 0), 0), threads: own, kids: [], ...fromFolder(f) });
  }
  return bots.sort((x, y) => x.name.localeCompare(y.name) || x.id.localeCompare(y.id));
}

// A bot of `hc bots`, as a folder: the core's name, purpose, pause and error;
// the folder's avatar (it carries the change stamp the panel's picture keys on).
function fromCoreBot(b, folder) {
  return {
    id: b.id, dir: b.dir ?? folder?.dir ?? null,
    name: b.name || folder?.name || b.id,
    description: b.description ?? folder?.description ?? "",
    avatar: folder?.avatar ?? (b.avatar ? { path: b.avatar, stamp: null } : null),
    error: b.error ?? null,
    paused: Boolean(b.paused),
  };
}

// What a bot's folder adds: its name from bot.md, purpose, avatar, a parse error.
function fromFolder(f) {
  if (!f) return { folder: false, description: "", avatar: null, error: null, paused: false };
  return { ...(f.name ? { name: f.name } : {}), folder: true, description: f.description ?? "", avatar: f.avatar ?? null, error: f.error ?? null, paused: Boolean(f.paused) };
}

function kid(t, listed) {
  const a = listed.get(t.address);
  return { address: t.address, name: t.name || t.template || t.program?.name || t.address, status: statusOf(t, listed), program: t.program ?? null, pane: a?.pane ?? null };
}

// Live terminals `addr` started, and theirs, depth first.
function tree(all, addr, listed, depth, seen) {
  return all
    .filter((t) => t.parent === addr && live(t) && !seen.has(t.address))
    .flatMap((t) => {
      seen.add(t.address);
      return [{ ...kid(t, listed), depth }, ...tree(all, t.address, listed, depth + 1, seen)];
    });
}

/** The most urgent status among a bot and its helpers: what a folded row shows. */
export function urgent(bot) {
  return [bot.status, ...bot.kids.map((k) => (k.status === "done" ? "idle" : k.status))]
    .reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);
}

/** The thread a click on the bot's unread count opens: its first unread one. */
export function firstUnread(bot) {
  return bot.threads.find((th) => th.unread > 0)?.id ?? null;
}
