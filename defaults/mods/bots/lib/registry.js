// QUOTERM: the accounts Quoterm knows, per CLI, without secrets.
//
// `accounts.json` in the app's folder holds the accounts added in Settings →
// Accounts: an id, the CLI (`provider`), a name, the config folder the CLI
// keeps that login in, whether it is hidden, and which account agents started
// from Quoterm use (`defaults`). Settings mirrors it into shared
// "quoterm.accounts" so the limits bar and the New menu follow it at once.
// No token, email or anything read from a CLI goes in either.
//
// Each CLI's own login (Claude: ~/.claude, Codex: ~/.codex) is always the first account and
// can't be hidden or removed. Pure: no herdr imports.
//
// The registry is the app's, not a mod's: the canonical file is
// defaults/accounts/registry.js. A mod imports only its own files, so each
// that uses it (Settings → Accounts, the New menu, the bots, the limits bar)
// ships an exact copy; `cargo test` fails when one drifts. Change the
// canonical file, then copy it over them.

export const REGISTRY_FILE = "accounts.json";
export const KEY_ACCOUNTS = "quoterm.accounts";
const VERSION = 1;

export const PRIMARY = Object.freeze({
  claude: Object.freeze({ id: "claude", provider: "claude", name: "Claude", configDir: "~/.claude", hidden: false, primary: true }),
  codex: Object.freeze({ id: "codex", provider: "codex", name: "Codex", configDir: "~/.codex", hidden: false, primary: true }),
});
// Each provider's folder variable: the CLI keeps that login's files there.
const CONFIG_VAR = { claude: "CLAUDE_CONFIG_DIR", codex: "CODEX_HOME" };
// The New menu's program key that starts each provider's agent.
const AGENT_KEY = { claude: "claude", codex: "codex" };
const ACCOUNTS_FOLDER = ".local/share/quoterm/accounts";
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_NAME = 40;
const MAX_SLUG = 24;
// Codex's app-server daemon listens on <CODEX_HOME>/app-server-control/
// app-server-control.sock, and a Unix socket path holds at most 103 bytes on
// macOS (104 with its NUL; 108 on Linux): a Codex account's folder name stays
// short enough for it.
const SOCKET_TAIL = "/app-server-control/app-server-control.sock";
const MAX_SOCKET_PATH = 103;

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v) => (typeof v === "string" ? v.trim() : "");
const known = (provider) => Object.hasOwn(PRIMARY, provider);

export function expandHome(dir, home) {
  const full = dir === "~" ? home : dir.startsWith("~/") ? `${home}/${dir.slice(2)}` : dir;
  return full.length > 1 ? full.replace(/\/+$/, "") : full;
}

function entryFrom(raw, taken) {
  if (!isObject(raw)) return null;
  const provider = text(raw.provider);
  const id = text(raw.id);
  const configDir = text(raw.configDir);
  // A folder that could be read as an option, or is relative, is refused.
  if (!known(provider) || !SLUG.test(id) || taken.has(id) || !configDir.startsWith("/")) return null;
  return { id, provider, name: text(raw.name).slice(0, MAX_NAME) || id, configDir, hidden: raw.hidden === true, primary: false };
}

/** The registry from `accounts.json` text (or its shared mirror), always valid. */
export function parseRegistry(source) {
  let raw = source;
  if (typeof source === "string") {
    try {
      raw = JSON.parse(source);
    } catch {
      raw = null;
    }
  }
  const taken = new Set(Object.values(PRIMARY).map((p) => p.id));
  const accounts = [];
  for (const entry of Array.isArray(raw?.accounts) ? raw.accounts : []) {
    const account = entryFrom(entry, taken);
    if (!account) continue;
    taken.add(account.id);
    accounts.push(account);
  }
  const defaults = {};
  for (const [provider, id] of Object.entries(isObject(raw?.defaults) ? raw.defaults : {})) {
    if (accounts.some((a) => a.provider === provider && a.id === id)) defaults[provider] = id;
  }
  return { version: VERSION, accounts, defaults };
}

/** What `accounts.json` holds: the added accounts only (each CLI's own login is implied). */
export function registryData(reg) {
  return {
    version: VERSION,
    accounts: reg.accounts.map(({ id, provider, name, configDir, hidden }) => ({ id, provider, name, configDir, hidden })),
    defaults: { ...reg.defaults },
  };
}

export const registryText = (reg) => `${JSON.stringify(registryData(reg), null, 2)}\n`;

/** A provider's accounts, its own login first; hidden ones only when asked. */
export function accountsOf(reg, provider, { hidden = false } = {}) {
  const added = (reg?.accounts ?? []).filter((a) => a.provider === provider && (hidden || !a.hidden));
  return known(provider) ? [PRIMARY[provider], ...added] : added;
}

/** The account agents Quoterm starts use: the chosen one unless hidden, else the CLI's own login. */
export function defaultAccount(reg, provider) {
  const id = reg?.defaults?.[provider];
  return accountsOf(reg, provider).find((a) => a.id === id) ?? PRIMARY[provider] ?? null;
}

const trimmed = (slug, room) => slug.slice(0, Math.max(1, room)).replace(/-+$/, "");

function slugOf(name, room) {
  return trimmed(name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""), room);
}

/** Where an added account keeps its files. */
export const accountFolder = (home, provider, slug) => `${home}/${ACCOUNTS_FOLDER}/${provider}/${slug}`;

function bytes(s) {
  let n = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

/** How long an added account's folder name may be. */
export function slugRoom(home, provider) {
  if (provider !== "codex") return MAX_SLUG;
  return Math.max(1, Math.min(MAX_SLUG, MAX_SOCKET_PATH - bytes(accountFolder(home, provider, "")) - SOCKET_TAIL.length));
}

/**
 * A new account named `name`: `{ reg, account }`, the registry not changed in
 * place. Throws a message for people when the name is empty or already used.
 */
export function addAccount(reg, provider, name, home) {
  if (!known(provider)) throw new Error(`Quoterm can't add ${provider} accounts`);
  const label = text(name).slice(0, MAX_NAME);
  if (!label) throw new Error("Give the account a name");
  if (accountsOf(reg, provider, { hidden: true }).some((a) => a.name.toLowerCase() === label.toLowerCase())) {
    throw new Error(`There is already an account named ${label}`);
  }
  const room = slugRoom(home, provider);
  const base = slugOf(label, room) || trimmed("account", room);
  const ids = new Set([...Object.values(PRIMARY).map((p) => p.id), ...reg.accounts.map((a) => a.id)]);
  const folders = new Set(reg.accounts.map((a) => a.configDir));
  let slug = base;
  for (let n = 2; ids.has(`${provider}-${slug}`) || folders.has(accountFolder(home, provider, slug)); n += 1) {
    slug = `${trimmed(base, room - String(n).length - 1)}-${n}`;
  }
  const account = { id: `${provider}-${slug}`, provider, name: label, configDir: accountFolder(home, provider, slug), hidden: false, primary: false };
  return { reg: { ...reg, accounts: [...reg.accounts, account] }, account };
}

/** Hides or shows an added account; a hidden account stops being the default. */
export function setHidden(reg, id, hidden) {
  const account = reg.accounts.find((a) => a.id === id);
  if (!account) return reg;
  const accounts = reg.accounts.map((a) => (a.id === id ? { ...a, hidden: Boolean(hidden) } : a));
  const defaults = { ...reg.defaults };
  if (hidden && defaults[account.provider] === id) delete defaults[account.provider];
  return { ...reg, accounts, defaults };
}

/** Makes `id` the account agents started from Quoterm use; the CLI's own login clears it. */
export function setDefault(reg, provider, id) {
  const defaults = { ...reg.defaults };
  if (PRIMARY[provider]?.id === id) delete defaults[provider];
  else if (reg.accounts.some((a) => a.provider === provider && a.id === id && !a.hidden)) defaults[provider] = id;
  else return reg;
  return { ...reg, defaults };
}

/** `argv` run as `account`: its folder variable set through `env`, as is for the CLI's own login. */
export function argvAs(account, argv, home) {
  if (!account || account.primary) return argv;
  return ["env", `${CONFIG_VAR[account.provider]}=${expandHome(account.configDir, home)}`, ...argv];
}

/** The provider whose accounts start the New menu's agent `key`, or null. */
export const agentProvider = (key) => Object.keys(AGENT_KEY).find((p) => AGENT_KEY[p] === key) ?? null;

/** How the New menu starts `agent` (a knownAgents() entry): on its provider's default account. */
export function agentArgv(agent, reg, home) {
  const provider = agentProvider(agent?.key);
  return provider ? argvAs(defaultAccount(reg, provider), agent.run, home) : agent.run;
}
