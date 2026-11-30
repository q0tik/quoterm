// Canned herdr-core answers for the bots mod, in the shapes of docs/plans/bots.md §11.3
// (quoterm-core PR #9, the frozen contract). The fixtures are the plan's examples word
// for word; streams A1, A2 and P check only `code` and the error's `kind`.
//
//   import { fakeHc } from "./stubs/core.mjs";
//   host.hc = fakeHc;                       // the mod's hc() now answers as the core will
//
// `fakeHc.calls` records every call; `withBots(list)` answers `hc bots` with other bots.
export const BOTS = {
  bots: [{
    id: "cto", name: "[CTO] Колямба", description: "Технический директор",
    dir: "/Users/me/.config/herdr-core/bots/cto", avatar: "/Users/me/.config/herdr-core/bots/cto/avatar.png",
    agent: "claude", model: "sonnet", account: "claude-work", paused: false, error: null,
    live: 2, max_live: 4, owed: 1, forgotten: 1,
    conversations: [
      { thread: "th7", kind: "direct", address: "bot:cto#th7", terminal: "t15", state: "live", status: "idle", turns: 34, unread: 0, owed: 0, at_ms: 1796100000000 },
      { thread: "th13", kind: "task", address: "bot:cto#th13", item: "i13", terminal: null, state: "asleep", status: null, turns: 12, unread: 1, owed: 1, at_ms: 1796100500000 },
      { thread: "th20", kind: "routine", address: "bot:cto#th20", routine: "weekly-audit", terminal: null, state: "asleep", status: null, turns: 3, unread: 0, owed: 0, at_ms: 1796090000000 },
      { thread: "th30", kind: "ask", address: "bot:cto#th30", from: "bot:qa#th4", terminal: "t22", state: "live", status: "working", turns: 1, unread: 0, owed: 0, at_ms: 1796100600000 },
    ],
  }],
};

export const MAIL_TASK = {
  messages: [
    { id: "m42", thread: "th13", from: "owner", to: "bot:cto#th13", text: "…", state: "delivered",
      attempts: 1, created_ms: 1796100000000, typing_ms: 1796100000500, delivered_ms: 1796100001000,
      owed_ms: 1796100300000, nudged_ms: 1796100300000, forgotten_ms: 1796100900000, attention: false },
    { id: "m57", thread: "th13", from: "owner", to: "bot:cto#th13", item: "i13", text: "i13 …", state: "delivered", attempts: 1, created_ms: 1796100400000 },
  ],
  threads: [{ id: "th13", labels: { bot: "cto", kind: "task", item: "i13" }, created_ms: 1796099000000,
    bot: "cto", kind: "task", terminal: null, terminals: ["t21"], item: "i13", routine: null }],
};

export const ROUTINES = {
  routines: [{ bot: "cto", name: "weekly-audit", every: "weekly mon 10:00", once_ms: null, enabled: true,
    missed: "once", fresh: true, notify: "attention", thread: "th20", next_ms: 1796374800000,
    last: { message: "m88", at_ms: 1795770000000, state: "answered", owed: false, skipped: null }, error: null }],
};

export const DIGEST = { since_ms: 0, bots: [] };

const out = (v) => ({ code: 0, stdout: JSON.stringify(v), stderr: "" });
const refuse = (kind, hint) => ({ code: 1, stdout: "", stderr: JSON.stringify({ error: { kind, hint } }) });

let bots = BOTS;
/** Answers `hc bots` with these bots until `withBots()` puts the fixture back. */
export function withBots(list) { bots = list ? { bots: list } : BOTS; }

/** Plug in as host.hc: answers by the command's first words. */
export async function fakeHc(args) {
  fakeHc.calls.push(args);
  const a = args.join(" ");
  if (a.startsWith("bots show")) {
    const b = bots.bots.find((x) => x.id === args[2]);
    return b ? out({ ...b, routines: ROUTINES.routines.filter((r) => r.bot === b.id) }) : refuse("not_found", "hc bots");
  }
  if (a.startsWith("bots")) return out(bots);
  if (a.startsWith("routines run")) return out({ routine: args[2], message: "m91", thread: "th20" });
  if (a.startsWith("routines")) return out(ROUTINES);
  if (a.startsWith("mail digest")) return out(DIGEST);
  if (a.startsWith("mail ls")) return out(MAIL_TASK);
  if (a.startsWith("mail send bot:") && !args.includes("--in") && !args.includes("--new"))
    return refuse("no_conversation", "answer with hc mail reply <id>, or --new, or hc item add");
  return out({});
}
fakeHc.calls = [];

/** The refusal a call got, as A1/A2/P read it: `{ code, kind }`. */
export function refusalOf(r) {
  try { return { code: r.code, kind: JSON.parse(r.stderr).error.kind }; } catch { return { code: r.code, kind: null }; }
}
