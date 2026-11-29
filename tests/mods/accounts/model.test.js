// QUOTERM: Settings → Accounts, what it shows (defaults/frame/settings/accounts/model.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  accountGroups, accountView, claudeAccountFile, claudeIdentity, codexHomeArgs, codexIdentity, findLimitsMod, isDefault, kindOf, linkFindings, linkNote, modReads, providersIn, refreshCooling, signInArgv, startArgv, wantsReading, windowRow,
} from "../../../defaults/frame/settings/accounts/model.js";

const NOW = 1793779000;
const HOME = "/home/pat";
const claude = { id: "claude", name: "Claude", helper: "helpers/claude-usage.sh" };
const codex = { id: "codex", name: "Codex", helper: "helpers/codex-limits.sh" };
const agy = { id: "agy", name: "Antigravity", helper: "helpers/agy-limits.sh" };
const report = (status, extra = {}) => ({ status, message: null, plan: null, observedAt: NOW, source: "t", windows: [], ...extra });
const win = (id, percent, resetsAt, durationSec = 5 * 3600) => ({ id, short: id, long: id, percent, resetsAt, durationSec });

test("the limits mod is found anywhere in a layout, with its props", () => {
  const layout = { children: [{ content: { mod: "tabs" } }, { children: [{ content: { mod: "limits", props: { claudeAccounts: [{ configDir: "~/.claude-work" }] } } }] }] };
  assert.deepEqual(findLimitsMod(layout), { props: { claudeAccounts: [{ configDir: "~/.claude-work" }] } });
  assert.deepEqual(findLimitsMod({ content: { mod: "limits" } }), { props: {} });
  assert.equal(findLimitsMod({ children: [{ content: { mod: "usage-limits" } }] }), null);
  // The copy Herdr makes when the person edited the shipped mod reads the same keys.
  assert.deepEqual(findLimitsMod({ content: { mod: "limits-edited", props: { border: false } } }), { props: { border: false } });
  assert.deepEqual(findLimitsMod({ content: { mod: "limits-edited-2" } }), { props: {} });
  for (const mod of ["limits-copy", "my-limits", "limits-edited-x"]) assert.equal(findLimitsMod({ content: { mod } }), null, mod);
  assert.equal(findLimitsMod(null), null);
});

test("the accounts listed are the limits mod's own", () => {
  assert.deepEqual(providersIn(null).map((p) => p.id), ["claude", "codex", "agy"]);
  const mod = { props: { claudeAccounts: [{ configDir: "~/.claude" }, { configDir: "~/.claude-work", name: "Work" }] } };
  assert.deepEqual(providersIn(mod).map((p) => [p.id, p.name]), [["claude", "Claude"], ["claude-work", "Work"], ["codex", "Codex"], ["agy", "Antigravity"]]);
});

test("the mod reads a provider it shows on the bar or in the panel", () => {
  const mod = { props: {} };
  assert.equal(modReads(null, null, claude), false);
  assert.equal(modReads(mod, null, claude), true);
  assert.equal(modReads(mod, { hidden: ["claude"] }, claude), true);
  assert.equal(modReads(mod, { hidden: ["claude"], panelHidden: ["claude"] }, claude), false);
});

test("a reading older than the mod's interval, or none, is read again on open", () => {
  assert.equal(wantsReading(undefined, NOW), true);
  assert.equal(wantsReading({ report: null, lastGood: null, installed: false }, NOW), true);
  assert.equal(wantsReading({ report: report("ok"), installed: true }, NOW + 60), false);
  assert.equal(wantsReading({ report: report("error"), installed: true }, NOW + 5 * 60), true);
  assert.equal(refreshCooling(Date.now() - 10_000, Date.now()), true);
  assert.equal(refreshCooling(Date.now() - 31_000, Date.now()), false);
  assert.equal(refreshCooling(undefined, Date.now()), false);
});

test("Claude's account is its oauthAccount, and nothing else from the file", () => {
  const file = JSON.stringify({ primaryApiKey: "sk-ant-x", oauthAccount: { emailAddress: "pat@example.com", displayName: "Pat", organizationName: "Org", accountUuid: "u" } });
  assert.deepEqual(claudeIdentity(file), { email: "pat@example.com", name: "Pat", org: "Org", kind: null });
  assert.deepEqual(claudeIdentity(JSON.stringify({ numStartups: 1 })), { signedOut: true });
  assert.deepEqual(claudeIdentity(null), { signedOut: true });
  assert.equal(claudeIdentity("{ half"), null);
  assert.equal(claudeAccountFile(claude, HOME), "/home/pat/.claude.json");
  assert.equal(claudeAccountFile({ ...claude, configDir: "~/.claude-work/" }, HOME), "/home/pat/.claude-work/.claude.json");
  assert.equal(claudeAccountFile({ ...claude, configDir: "~/.claude" }, HOME), "/home/pat/.claude.json", "the CLI's own login");
  assert.equal(claudeAccountFile({ ...claude, configDir: "/home/pat/.claude/" }, HOME), "/home/pat/.claude.json");
});

test("Codex's account comes from its app-server, without ids", () => {
  const reply = (account) => ({ code: 0, stdout: `${JSON.stringify({ id: 3, result: { account, userId: "user-x" } })}\n` });
  assert.deepEqual(codexIdentity(reply({ type: "chatgpt", email: "pat@example.com", planType: "plus", workspaceName: null })), { email: "pat@example.com", name: null, org: null, kind: "ChatGPT", plan: "plus" });
  assert.deepEqual(codexIdentity(reply({ type: "apiKey" })), { email: null, name: null, org: null, kind: "API key" });
  assert.deepEqual(codexIdentity(reply(null)), { signedOut: true });
  assert.deepEqual(codexIdentity({ code: 127, stdout: "" }), { notInstalled: true });
  assert.equal(codexIdentity({ code: 1, stdout: "" }), null);
  assert.equal(codexIdentity({ code: 0, stdout: "garbage" }), null);
});

test("the default account is the CLI's own login", () => {
  assert.equal(isDefault(claude, HOME), true);
  assert.equal(isDefault({ ...claude, configDir: "~/.claude" }, HOME), true);
  assert.equal(isDefault({ ...claude, configDir: "~/.claude-work" }, HOME), false);
});

test("a window shows its use, its pace and when it resets", () => {
  const row = windowRow(win("5h", 34, NOW + 2 * 3600 + 600), NOW);
  assert.deepEqual([row.percent, row.level, row.resets], ["34%", "ok", "resets in 2h 10m"]);
  assert.ok(row.fill > 0.33 && row.fill < 0.35 && row.tick > 0 && row.hint.includes("of the time has passed"));
  assert.equal(windowRow(win("wk", 95, NOW + 60, 7 * 86400), NOW).level, "hot");
  // agy's unused window: `notStarted` and no reset (now), or a reset at the epoch (older readings).
  for (const w of [{ ...win("3p", 0, null), notStarted: true }, win("3p", 0, 0)]) {
    const row = windowRow(w, NOW);
    assert.deepEqual([row.resets, row.percent, row.fill, row.tick], ["not started", "0%", 0, null], JSON.stringify(w));
  }
  assert.equal(windowRow(win("5h", 40, NOW - 5), NOW).resets, "reset, read again");
  assert.equal(windowRow({ ...win("x", 10, null), durationSec: null }, NOW).resets, "");
});

test("each state an account can be in", () => {
  const signedIn = { email: "pat@example.com", name: "Pat", org: null, kind: null };
  const ok = accountView(claude, { report: report("ok", { plan: "max", windows: [win("5h", 3, NOW + 60)] }), installed: true }, signedIn, NOW + 30, { home: HOME });
  assert.deepEqual([ok.state, ok.title, ok.plan, ok.isDefault, ok.note, ok.rows.length], ["ok", "pat@example.com", "Max", true, "Updated just now", 1]);

  const missing = accountView(codex, { report: null, lastGood: null, installed: false }, null, NOW);
  assert.deepEqual([missing.state, missing.message, missing.title], ["not-installed", "the Codex CLI isn't installed", null]);
  assert.equal(accountView(codex, undefined, { notInstalled: true }, NOW).state, "not-installed");

  const out = accountView(claude, { report: report("error", { message: "Not logged in" }), installed: true }, { signedOut: true }, NOW);
  assert.deepEqual([out.state, out.message], ["signed-out", "Not signed in"]);
  const agyOut = accountView(agy, { report: report("unavailable", { message: "Sign in", problem: "signed-out" }), installed: true }, undefined, NOW);
  assert.equal(agyOut.state, "signed-out");
  // A reading wins over a stale "signed out" (e.g. an API key in the environment).
  assert.equal(accountView(claude, { report: report("ok"), installed: true }, { signedOut: true }, NOW).state, "ok");

  const old = accountView(agy, { report: report("unavailable", { message: "Needs agy 1.1.11 or newer", problem: "old-version" }), installed: true }, undefined, NOW);
  assert.deepEqual([old.state, old.hint], ["old-version", "Update it with agy update, then refresh."]);

  const lastGood = report("ok", { plan: "plus", observedAt: NOW - 7200, windows: [win("5h", 50, NOW + 600)] });
  const failing = accountView(codex, { report: report("error", { message: "Codex app-server didn't answer" }), lastGood, installed: true }, null, NOW);
  assert.deepEqual([failing.state, failing.message, failing.dim, failing.note, failing.plan, failing.rows.length], ["error", "Codex app-server didn't answer", true, "Last reading 2 h ago", "Plus", 1]);

  assert.deepEqual([accountView(claude, undefined, null, NOW, { reading: true }).state, accountView(claude, undefined, null, NOW, { reading: true }).message], ["loading", "Reading limits…"]);
  assert.equal(accountView(agy, { report: report("ok"), installed: true }, undefined, NOW).title, "Signed in");
});

test("accounts are grouped under their CLI, Claude first", () => {
  const providers = providersIn({ props: { claudeAccounts: [{ configDir: "~/.claude" }, { configDir: "~/.claude-work" }] } });
  const groups = accountGroups(providers, {}, {}, NOW, { home: HOME });
  assert.deepEqual(groups.map((g) => [g.id, g.accounts.map((a) => a.id)]), [["claude", ["claude", "claude-work"]], ["codex", ["codex"]], ["agy", ["agy"]]]);
  assert.deepEqual(groups[0].accounts.map((a) => a.isDefault), [true, false]);
});

// QUOTERM: Codex accounts added in Settings, each its own CODEX_HOME.
test("Codex accounts: under the Codex group, the default chosen here, each asked with its own CODEX_HOME", async () => {
  const { addAccount, parseRegistry, setDefault } = await import("../../../defaults/frame/settings/accounts/limits/lib/registry.js");
  const { reg, account } = addAccount(parseRegistry(null), "codex", "Work", HOME);
  const providers = providersIn(null, reg, HOME);
  assert.deepEqual(providers.map((p) => [p.id, kindOf(p)]), [["claude", "claude"], ["codex", "codex"], ["codex-work", "codex"], ["agy", "agy"]]);
  const [, own, work] = providers;
  assert.deepEqual(codexHomeArgs(own, HOME), [], "Codex's own login: no CODEX_HOME, as before");
  assert.deepEqual(codexHomeArgs(work, HOME), [account.configDir]);
  assert.deepEqual(codexHomeArgs(codex, HOME), []);
  assert.deepEqual([isDefault(own, HOME, reg), isDefault(work, HOME, reg)], [true, false]);
  const chosen = setDefault(reg, "codex", "codex-work");
  assert.deepEqual([isDefault(own, HOME, chosen), isDefault(work, HOME, chosen)], [false, true]);
  const groups = accountGroups(providers, {}, { "codex-work": { signedOut: true } }, NOW, { home: HOME, registry: chosen });
  const codexGroup = groups.find((g) => g.id === "codex");
  assert.deepEqual(codexGroup.accounts.map((a) => [a.id, a.kind, a.isDefault, a.added]), [["codex", "codex", false, false], ["codex-work", "codex", true, true]]);
  const signedOut = codexGroup.accounts[1];
  assert.deepEqual([signedOut.state, signedOut.message], ["signed-out", "Not signed in"]);
  assert.match(signedOut.hint, /codex login/);
  assert.equal(groups.find((g) => g.id === "claude").accounts.length, 1);
});

test("Start and Sign in: the account's folder through env, the CLI's own login as is", async () => {
  const { PRIMARY, addAccount, parseRegistry } = await import("../../../defaults/frame/settings/accounts/limits/lib/registry.js");
  const codexWork = addAccount(parseRegistry(null), "codex", "Work", HOME).account;
  const claudeWork = addAccount(parseRegistry(null), "claude", "Work", HOME).account;
  assert.deepEqual(startArgv("codex", codexWork, HOME), ["env", `CODEX_HOME=${codexWork.configDir}`, "codex", "--no-daemon"]);
  assert.deepEqual(startArgv("codex", null, HOME), ["codex", "--no-daemon"]);
  assert.deepEqual(startArgv("claude", claudeWork, HOME), ["env", `CLAUDE_CONFIG_DIR=${claudeWork.configDir}`, "claude"]);
  assert.deepEqual(signInArgv(codexWork, HOME), ["env", `CODEX_HOME=${codexWork.configDir}`, "codex", "login"]);
  assert.deepEqual(signInArgv(claudeWork, HOME), ["env", `CLAUDE_CONFIG_DIR=${claudeWork.configDir}`, "claude", "auth", "login"]);
  assert.deepEqual(signInArgv(PRIMARY.codex, HOME), ["codex", "login"]);
  assert.ok(!signInArgv(codexWork, HOME).includes("--device-auth"), "the browser sign-in, not device auth");
});

// QUOTERM: what an added account says when its shared settings aren't linked.
test("link note: Link again only when it fixes something; a folder or a taken .own says what to do by hand; a shared folder is refused", () => {
  const W = "/home/pat/.local/share/quoterm/accounts/codex/work";
  const check = (stdout, code = 0, stderr = "") => linkNote(linkFindings({ code, stdout, stderr }), "~/.codex", W);
  assert.equal(check(""), null, "all linked");
  assert.equal(linkNote(linkFindings({ code: 1, stdout: "", stderr: "" }), "~/.codex", W), null, "check couldn't run: nothing said");
  assert.deepEqual(check("copy config.toml\nmissing prompts\n"), { text: "Not shared with ~/.codex: config.toml (its own copy), prompts (not linked).", relink: true, manual: [] });
  const stuck = check("folder skills\ntaken AGENTS.md\n");
  assert.equal(stuck.relink, false, "no button that would do nothing");
  assert.equal(stuck.text, "Not shared with ~/.codex: skills (its own folder), AGENTS.md (its own copy).");
  assert.deepEqual(stuck.manual, [
    `skills is this account's own folder, and Link again never replaces a folder: move ${W}/skills somewhere else by hand, then Link again.`,
    `AGENTS.md is this account's own copy, but AGENTS.md.own is already there: move ${W}/AGENTS.md.own away by hand, then Link again.`,
  ]);
  const both = check("copy config.toml\nfolder skills\n");
  assert.deepEqual([both.relink, both.manual.length], [true, 1]);
  const refused = check("", 2, "account-folder: /home/pat/.codex is /home/pat/.codex or inside it: give the account a folder of its own\n");
  assert.deepEqual(refused, { text: "/home/pat/.codex is /home/pat/.codex or inside it: give the account a folder of its own", relink: false, manual: [] });
});
