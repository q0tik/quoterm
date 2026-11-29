import claude, { claudeAccount } from "./claude.js";
import codex, { codexAccount } from "./codex.js";
import agy from "./agy.js";
import { accountTag, claudeAccounts } from "../lib/accounts.js";
import { accountsOf as registered, expandHome } from "../lib/registry.js";

export const PROVIDERS = [claude, codex, agy];

const MARKED_FROM_ACCOUNTS = 2;
// The CLIs with accounts: the session helper finds which one an agent is on.
const ACCOUNT_KINDS = ["claude", "codex"];

const asClaude = (account, i) => claudeAccount(account, i === 0 ? null : accountTag(account.name));
const asCodex = (account, i) => codexAccount(account, i === 0 ? null : accountTag(account.name, "codex"));
const fromRegistry = (registry, provider) => registered(registry, provider).map(({ id, name, configDir }) => ({ id, name, configDir }));

// QUOTERM: the Claude accounts added in Settings → Accounts (the registry,
// shared "quoterm.accounts"), then any more the `claudeAccounts` prop lists.
function listedClaudeAccounts(props, registry, home, taken) {
  const added = fromRegistry(registry, "claude");
  const fromProps = claudeAccounts(props?.claudeAccounts, taken);
  if (added.length < 2) return fromProps;
  const dir = (d) => (home ? expandHome(d, home) : d);
  const extra = fromProps.filter((a) => !added.some((b) => b.id === a.id || dir(b.configDir) === dir(a.configDir)));
  return [...added, ...extra];
}

// QUOTERM: the Codex accounts added in Settings → Accounts; one alone (Codex's
// own login) reads as before, without CODEX_HOME.
function listedCodexAccounts(registry) {
  const added = fromRegistry(registry, "codex");
  return added.length < 2 ? [] : added;
}

export function providersFor(props, registry = null, home = "") {
  const codexes = listedCodexAccounts(registry);
  const claudes = listedClaudeAccounts(props, registry, home, [...codexes.map((a) => a.id), codex.id, agy.id]);
  if (claudes.length === 0 && codexes.length === 0) return PROVIDERS;
  return [
    ...(claudes.length ? claudes.map(asClaude) : [claude]),
    ...(codexes.length ? codexes.map(asCodex) : [codex]),
    agy,
  ];
}

/** A CLI's accounts among the providers (only when it has several). */
const accountsOf = (providers, kind) => providers.filter((p) => p.configDir != null && p.provider === kind);

/** The config folders of a CLI's accounts, in the order the session helper names them by. */
export const accountDirs = (providers, kind) => accountsOf(providers, kind).map((p) => p.configDir);

export const claudeConfigDirs = (providers) => accountDirs(providers, "claude");

/** Some CLI has several accounts: the bar marks the one the focused agent is on. */
export const marksActiveAccount = (providers, kind = null) =>
  (kind ? [kind] : ACCOUNT_KINDS).some((k) => accountsOf(providers, k).length >= MARKED_FROM_ACCOUNTS);

/** The account at `place` (1-based) among `kind`'s accounts, when it has several. */
export function activeAccountId(providers, place, kind = "claude") {
  if (!marksActiveAccount(providers, kind) || !Number.isInteger(place)) return null;
  return accountsOf(providers, kind)[place - 1]?.id ?? null;
}
