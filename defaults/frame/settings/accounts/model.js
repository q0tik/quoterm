// QUOTERM: what Settings → Accounts shows, without drawing it. Pure: no
// herdr or gpui imports, so it is tested in Node beside the limits mod.
//
// Readings are the limits mod's own (shared "quoterm.limits.state"); the
// account a CLI is signed in to is read here, kept in memory and never
// written anywhere.

import { providersFor } from "./limits/providers/index.js";
import { effectivePrefs, inPanel, isShown } from "./limits/lib/prefs.js";
import { ago, level, pace, timeLeft } from "./limits/lib/format.js";
import { jsonLines } from "./limits/lib/report.js";
import { accountsOf, argvAs, defaultAccount } from "./limits/lib/registry.js";

// The limits mod's keys (defaults/mods/limits/actions.js).
export const KEY_STATE = "quoterm.limits.state";
export const KEY_PREFS = "quoterm.limits.prefs";
export const KEY_REFRESH = "quoterm.limits.refresh";
export const LIMITS_MOD = "limits";
// The mod reads every 5 minutes; an older reading is read again on open.
export const READ_AGAIN_AFTER_S = 5 * 60;
// The mod ignores a refresh asked within 30 s of the last one.
export const REFRESH_COOLDOWN_S = 30;
// How long a refresh asked of the mod shows as running (agy takes up to 25 s).
export const MOD_REFRESH_WAIT_MS = 40 * 1000;

const KINDS = [
  { id: "claude", name: "Claude", cli: "Claude Code" },
  { id: "codex", name: "Codex", cli: "the Codex CLI" },
  { id: "agy", name: "Antigravity", cli: "agy" },
];

const SIGN_IN = {
  claude: "Run claude in a terminal and sign in with /login, then refresh.",
  codex: "Run codex login in a terminal, then refresh.",
  agy: "Run agy in a terminal to sign in, then refresh.",
};
// An account added in Settings signs in from its own button.
const SIGN_IN_ADDED = {
  claude: "Sign in opens a tab running claude auth login for this account.",
  codex: "Sign in opens a tab running codex login for this account.",
};
/** The CLIs Quoterm adds accounts for. */
export const ACCOUNT_KINDS = ["claude", "codex"];
// What Start runs (as the New menu does) and what signs an added account in.
export const AGENT_RUN = { claude: ["claude"], codex: ["codex", "--no-daemon"] };
export const SIGN_IN_RUN = { claude: ["claude", "auth", "login"], codex: ["codex", "login"] };

/** The tab Start opens: `kind`'s agent as `account` (null: the CLI's own login). */
export const startArgv = (kind, account, home) => argvAs(account, AGENT_RUN[kind], home);

/** The tab Sign in opens for an added account: its CLI's login with its folder set. */
export const signInArgv = (account, home) => argvAs(account, SIGN_IN_RUN[account.provider], home);
const INSTALL = {
  claude: "Install Claude Code (claude), then refresh.",
  codex: "Install the Codex CLI (codex), then refresh.",
  agy: "Install Antigravity's agy, then refresh.",
};
const UPDATE = { agy: "Update it with agy update, then refresh." };

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
const capitalized = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export const kindOf = (p) => p.provider ?? (p.configDir != null ? "claude" : p.id);

// The shipped mod, or the copy Herdr makes of it when the person edited it
// (`limits-edited`, `limits-edited-2`, ...): same code, same shared keys.
const EDITED_LIMITS = /^limits-edited(-\d+)?$/;
export const isLimitsMod = (name) => name === LIMITS_MOD || (typeof name === "string" && EDITED_LIMITS.test(name));

/** The limits mod in a layout tree, or null: `{ props }` of its first copy. */
export function findLimitsMod(node) {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findLimitsMod(child);
      if (found) return found;
    }
    return null;
  }
  if (!isObject(node)) return null;
  if (isLimitsMod(node.mod)) return { props: isObject(node.props) ? node.props : {} };
  for (const value of Object.values(node)) {
    const found = findLimitsMod(value);
    if (found) return found;
  }
  return null;
}

/** The accounts to show: those added here (the registry), then the limits mod's `claudeAccounts` prop. */
export const providersIn = (limitsMod, registry = null, home = "") => providersFor(limitsMod?.props, registry, home);

/** The added accounts someone hid: listed apart, to show again. */
export const hiddenAccounts = (registry, provider) => accountsOf(registry, provider, { hidden: true }).filter((a) => a.hidden);

/** An account added in Settings (it has a registry entry), not the CLI's own login. */
export const addedAccount = (registry, id) => registry?.accounts?.find((a) => a.id === id && !a.hidden) ?? null;

/** The limits mod reads `p` itself: it is in the layout and shows `p` somewhere. */
export function modReads(limitsMod, savedPrefs, p) {
  if (!limitsMod) return false;
  const prefs = effectivePrefs(savedPrefs, limitsMod.props);
  return isShown(prefs, p.id) || inPanel(prefs, p.id);
}

/** A reading worth taking again when the section opens. */
export function wantsReading(st, now) {
  if (st?.report?.observedAt == null) return true;
  return now - st.report.observedAt >= READ_AGAIN_AFTER_S;
}

export const refreshCooling = (askedMs, nowMs) => nowMs - (askedMs ?? 0) < REFRESH_COOLDOWN_S * 1000;

export function expandHome(dir, home) {
  const full = dir === "~" ? home : dir.startsWith("~/") ? `${home}/${dir.slice(2)}` : dir;
  return full.length > 1 ? full.replace(/\/+$/, "") : full;
}

/** Where Claude keeps the account it is signed in to (no tokens there). */
export function claudeAccountFile(p, home) {
  const dir = p.configDir ? expandHome(p.configDir, home) : null;
  // The CLI's own login (~/.claude) keeps it beside the folder, in ~/.claude.json.
  return dir && dir !== `${home}/.claude` ? `${dir}/.claude.json` : `${home}/.claude.json`;
}

/** The account a Claude config names: only its name, email and organization. */
export function claudeIdentity(fileText) {
  if (fileText == null) return { signedOut: true };
  let config;
  try {
    config = JSON.parse(fileText);
  } catch {
    return null;
  }
  const a = isObject(config?.oauthAccount) ? config.oauthAccount : null;
  if (!a) return { signedOut: true };
  return { email: text(a.emailAddress), name: text(a.displayName), org: text(a.organizationName), kind: null };
}

/** What the Codex helpers take for `p`: an added account's CODEX_HOME; nothing for Codex's own. */
export function codexHomeArgs(p, home) {
  const dir = p.configDir ? expandHome(p.configDir, home) : null;
  return dir && dir !== `${home}/.codex` ? [dir] : [];
}

/**
 * What account-folder.sh check said about an added account's links (exec
 * result): `{ copies, missing, taken, folders, error }`, or null when it
 * couldn't run. Exit 2: the folder can't be an account's (`error`).
 */
export function linkFindings(result) {
  if (result?.code === 2) return { copies: [], missing: [], taken: [], folders: [], error: (result.stderr ?? "").trim().replace(/^account-folder: /, "") || "This folder can't be an account's" };
  if (result?.code !== 0) return null;
  const lines = String(result.stdout ?? "").split("\n");
  const named = (word) => lines.filter((l) => l.startsWith(`${word} `)).map((l) => l.slice(word.length + 1).trim()).filter(Boolean);
  return { copies: named("copy"), missing: named("missing"), taken: named("taken"), folders: named("folder"), error: null };
}

/**
 * The note an added account shows when what it shares with `sharedWith`
 * (~/.claude, ~/.codex) isn't linked: `{ text, relink, manual }`, or null
 * when all is linked. `relink`: Link again fixes something. `manual`: what
 * only the person can fix, and how.
 */
export function linkNote(found, sharedWith, folder) {
  if (!found) return null;
  if (found.error) return { text: found.error, relink: false, manual: [] };
  const fixable = [...found.copies.map((n) => `${n} (its own copy)`), ...found.missing.map((n) => `${n} (not linked)`)];
  const manual = [
    ...found.folders.map((n) => `${n} is this account's own folder, and Link again never replaces a folder: move ${folder}/${n} somewhere else by hand, then Link again.`),
    ...found.taken.map((n) => `${n} is this account's own copy, but ${n}.own is already there: move ${folder}/${n}.own away by hand, then Link again.`),
  ];
  if (fixable.length + manual.length === 0) return null;
  const all = [...fixable, ...found.folders.map((n) => `${n} (its own folder)`), ...found.taken.map((n) => `${n} (its own copy)`)];
  return { text: `Not shared with ${sharedWith}: ${all.join(", ")}.`, relink: fixable.length > 0, manual };
}

/** The account Codex's app-server names in `account/read`: type, email, plan. */
export function codexIdentity(result) {
  if (result?.code === 127) return { notInstalled: true };
  if (result?.code !== 0) return null;
  const reply = jsonLines(result.stdout).find((m) => m.id === 3);
  if (!reply || !isObject(reply.result)) return null;
  const a = reply.result.account;
  if (!isObject(a)) return { signedOut: true };
  if (a.type === "apiKey") return { email: null, name: null, org: null, kind: "API key" };
  return { email: text(a.email), name: null, org: text(a.workspaceName), kind: "ChatGPT", plan: text(a.planType) };
}

/** The account agents Quoterm starts use: the default chosen here, else the CLI's own login. */
export function isDefault(p, home, registry = null) {
  const kind = kindOf(p);
  if (!ACCOUNT_KINDS.includes(kind)) return true;
  const chosen = defaultAccount(registry, kind);
  if (!chosen.primary) return p.id === chosen.id;
  return p.configDir == null || expandHome(p.configDir, home) === expandHome(chosen.configDir, home);
}

const passed = (w, now) => w.resetsAt != null && w.resetsAt <= now;

const VERDICT = { "on pace": "you're on pace", ahead: "you're using it up too fast", under: "you have room to spare" };

// agy names a window nobody has used yet `notStarted` (no reset time);
// older readings carry its reset at the Unix epoch instead.
const notStarted = (w) => w.notStarted === true || (w.resetsAt != null && w.resetsAt <= 0);

export function windowRow(w, now) {
  if (notStarted(w) || passed(w, now)) {
    const fresh = notStarted(w) || w.percent === 0;
    return { id: w.id, label: w.long, percent: fresh ? "0%" : "—", fill: 0, level: "ok", tick: null, hint: null, resets: fresh ? "not started" : "reset, read again" };
  }
  const p = pace(w, now);
  return {
    id: w.id,
    label: w.long,
    percent: `${w.percent}%`,
    fill: Math.min(1, Math.max(0, w.percent / 100)),
    level: level(w.percent),
    tick: p?.elapsed ?? null,
    hint: p ? `${Math.round(p.elapsed * 100)}% of the time has passed; ${VERDICT[p.verdict]}.` : null,
    resets: w.resetsAt != null ? `resets in ${timeLeft(w.resetsAt - now)}` : "",
  };
}

function who(kind, identity, report) {
  if (!identity || identity.signedOut || identity.notInstalled) {
    return { title: kind === "agy" && report?.status === "ok" ? "Signed in" : null, detail: null };
  }
  const title = identity.email ?? identity.name ?? identity.kind ?? "Signed in";
  const detail = [identity.email ? identity.name : null, identity.org, identity.email ? identity.kind : null].filter(Boolean).join(" · ");
  return { title, detail: detail || null };
}

function planOf(report, lastGood, identity) {
  const plan = report?.plan ?? lastGood?.plan ?? identity?.plan ?? null;
  return plan ? capitalized(String(plan)) : null;
}

/**
 * One account as the section draws it. `state`: "loading", "not-installed",
 * "signed-out", "old-version", "unavailable", "error" or "ok".
 */
export function accountView(p, st, identity, now, { reading = false, home = "", registry = null } = {}) {
  const kind = kindOf(p);
  const report = st?.report ?? null;
  const lastGood = st?.lastGood ?? null;
  const added = addedAccount(registry, p.id) != null;
  const base = {
    id: p.id, kind, name: p.name, reading, isDefault: isDefault(p, home, registry), added, plan: null, rows: [], dim: false, note: null, hint: null, message: null,
    ...who(kind, identity, report),
  };
  if (st?.installed === false || identity?.notInstalled) {
    return { ...base, title: null, detail: null, state: "not-installed", message: `${KINDS.find((k) => k.id === kind).cli} isn't installed`, hint: INSTALL[kind] };
  }
  const shown = report?.status === "ok" ? report : lastGood;
  const rows = (shown?.windows ?? []).map((w) => windowRow(w, now));
  const plan = planOf(report, lastGood, identity);
  if (report?.status === "ok") {
    return { ...base, state: "ok", plan, rows, note: `Updated ${ago(report.observedAt, now)}` };
  }
  if (report?.problem === "old-version") {
    return { ...base, state: "old-version", message: report.message, hint: UPDATE[kind] ?? null };
  }
  if (identity?.signedOut || report?.problem === "signed-out") {
    return { ...base, title: null, detail: null, state: "signed-out", message: "Not signed in", hint: (added ? SIGN_IN_ADDED : SIGN_IN)[kind] };
  }
  if (!report) return { ...base, state: "loading", plan, message: reading ? "Reading limits…" : "No reading yet" };
  const last = lastGood ? `Last reading ${ago(lastGood.observedAt, now)}` : null;
  const state = report.status === "unavailable" ? "unavailable" : "error";
  return { ...base, state, plan, rows, dim: true, message: report.message ?? "Couldn't read the limits", note: last };
}

/** Every account, grouped under its CLI in a fixed order. */
export function accountGroups(providers, states, identities, now, { reading = {}, home = "", registry = null } = {}) {
  return KINDS.map((k) => ({
    id: k.id,
    name: k.name,
    accounts: providers.filter((p) => kindOf(p) === k.id).map((p) => accountView(p, states?.[p.id], identities?.[p.id], now, { reading: Boolean(reading[p.id]), home, registry })),
    hidden: hiddenAccounts(registry, k.id),
  })).filter((g) => g.accounts.length > 0);
}
