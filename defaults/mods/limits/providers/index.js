import claude, { claudeAccount } from "./claude.js";
import codex from "./codex.js";
import agy from "./agy.js";
import { accountTag, claudeAccounts } from "../lib/accounts.js";
import { accountsOf as registered, expandHome } from "../lib/registry.js";

export const PROVIDERS = [claude, codex, agy];

const OTHERS = PROVIDERS.filter((p) => p !== claude);
const MARKED_FROM_ACCOUNTS = 2;

const asProvider = (account, i) => claudeAccount(account, i === 0 ? null : accountTag(account.name));

// QUOTERM: the Claude accounts added in Settings → Accounts (the registry,
// shared "quoterm.accounts"), then any more the `claudeAccounts` prop lists.
function listedAccounts(props, registry, home) {
  const taken = OTHERS.map((p) => p.id);
  const added = registered(registry, "claude").map(({ id, name, configDir }) => ({ id, name, configDir }));
  const fromProps = claudeAccounts(props?.claudeAccounts, taken);
  if (added.length < 2) return fromProps;
  const dir = (d) => (home ? expandHome(d, home) : d);
  const extra = fromProps.filter((a) => !added.some((b) => b.id === a.id || dir(b.configDir) === dir(a.configDir)));
  return [...added, ...extra];
}

export function providersFor(props, registry = null, home = "") {
  const accounts = listedAccounts(props, registry, home);
  if (accounts.length === 0) return PROVIDERS;
  return [...accounts.map(asProvider), ...OTHERS];
}

const accountsOf = (providers) => providers.filter((p) => p.configDir != null);

export const claudeConfigDirs = (providers) => accountsOf(providers).map((p) => p.configDir);

export const marksActiveAccount = (providers) => accountsOf(providers).length >= MARKED_FROM_ACCOUNTS;

export function activeAccountId(providers, place) {
  if (!marksActiveAccount(providers) || !Number.isInteger(place)) return null;
  const accounts = accountsOf(providers);
  return accounts[place - 1]?.id ?? null;
}
