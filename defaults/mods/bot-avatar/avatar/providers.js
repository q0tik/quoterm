// QUOTERM: who can draw an avatar through the owner's subscription, on which
// account, and what to say when it can't. Pure.
import { accountsOf, expandHome, parseRegistry } from "./registry.js";
import { agyPrompt, codexPrompt } from "./prompt.js";

export const PROVIDERS = [
  { id: "codex", name: "ChatGPT · Codex", cli: "codex", prompt: codexPrompt },
  { id: "agy", name: "Google · Antigravity", cli: "agy", prompt: agyPrompt },
];

export const providerOf = (id) => PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0];

/** The accounts to draw with: Codex's from Settings → Accounts (its own login first); agy has one, its own. */
export function accountsFor(provider, sharedAccounts) {
  if (provider !== "codex") return [{ id: "agy", name: "agy's sign-in", configDir: null, primary: true }];
  return accountsOf(parseRegistry(sharedAccounts), "codex");
}

/** The CODEX_HOME to hand the helper: none for the CLI's own login (its environment decides). */
export function accountHome(account, home) {
  if (!account || account.primary || !account.configDir) return null;
  return expandHome(account.configDir, home);
}

/** The chosen account, or the first when it's gone. */
export function pickAccount(accounts, id) {
  return accounts.find((a) => a.id === id) ?? accounts[0] ?? null;
}

/** What a failed run says, by kind; `other` is the provider to offer instead, if any. */
export function failureText(error, provider) {
  const cli = providerOf(provider).cli;
  const kind = error?.error ?? "failed";
  const other = provider === "agy" ? "codex" : "agy";
  switch (kind) {
    case "no-image-model":
      return { text: "Your Google plan has no image model, so Antigravity can't draw here. Try ChatGPT (Codex).", other: "codex" };
    case "signed-out":
      return provider === "codex"
        ? { text: "This Codex account isn't signed in: sign it in in Settings → Accounts.", other }
        : { text: "agy isn't signed in: run agy in a terminal and sign in.", other };
    case "usage-limit":
      return { text: `This subscription's limit is used up for now (${cli}).`, other };
    case "timed-out":
      return { text: "No picture after 4 minutes, so it was stopped.", other };
    case "no-image":
      return { text: "The agent answered without a picture. Try again, or change the description.", other };
    case "not-installed":
      return { text: `${cli} isn't installed on this computer.`, other };
    default:
      return { text: `Couldn't make a picture${error?.detail ? `: ${error.detail}` : "."}`, other };
  }
}
