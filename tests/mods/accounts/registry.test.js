// QUOTERM: the accounts registry (the app's: defaults/accounts/registry.js):
// what accounts.json holds, and how agents start on an account.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import {
  PRIMARY, accountsOf, addAccount, agentArgv, agentProvider, argvAs, defaultAccount, parseRegistry, registryData, registryText, setDefault, setHidden, slugRoom,
} from "../../../defaults/accounts/registry.js";
import { providersFor } from "../../../defaults/mods/limits/providers/index.js";

const HOME = "/home/pat";
const EMPTY = parseRegistry(null);
const CLAUDE = { key: "claude", name: "Claude Code", run: ["claude"] };
const ids = (list) => list.map((a) => a.id);

test("registry: nothing written yet → only the CLI's own login, the default", () => {
  for (const source of [null, undefined, "", "not json", "[]", "{}", { accounts: "nope" }]) {
    const reg = parseRegistry(source);
    assert.deepEqual(reg, { version: 1, accounts: [], defaults: {} }, JSON.stringify(source));
    assert.deepEqual(ids(accountsOf(reg, "claude")), ["claude"]);
    assert.equal(defaultAccount(reg, "claude"), PRIMARY.claude);
  }
});

test("registry: add → own folder under ~/.local/share/quoterm, unique ids and folders, names checked", () => {
  const { reg, account } = addAccount(EMPTY, "claude", "  Work  ", HOME);
  assert.deepEqual(account, { id: "claude-work", provider: "claude", name: "Work", configDir: `${HOME}/.local/share/quoterm/accounts/claude/work`, hidden: false, primary: false });
  assert.deepEqual(ids(accountsOf(reg, "claude")), ["claude", "claude-work"]);
  assert.equal(EMPTY.accounts.length, 0, "the registry given is not changed");
  // Another name that slugs the same gets the next folder.
  const second = addAccount(reg, "claude", "work!", HOME).account;
  assert.deepEqual([second.id, second.configDir.split("/").pop()], ["claude-work-2", "work-2"]);
  // Names without Latin letters still get a folder.
  assert.equal(addAccount(EMPTY, "claude", "Рабочий", HOME).account.id, "claude-account");
  assert.throws(() => addAccount(reg, "claude", "  ", HOME), /name/);
  assert.throws(() => addAccount(reg, "claude", "WORK", HOME), /already/);
  assert.throws(() => addAccount(reg, "claude", "claude", HOME), /already/, "the CLI's own login is named Claude");
  assert.throws(() => addAccount(reg, "nope", "x", HOME), /can't add/);
});

test("registry: default → only a visible added account; the CLI's own login clears it", () => {
  const { reg } = addAccount(EMPTY, "claude", "Work", HOME);
  const chosen = setDefault(reg, "claude", "claude-work");
  assert.equal(defaultAccount(chosen, "claude").id, "claude-work");
  assert.deepEqual(chosen.defaults, { claude: "claude-work" });
  assert.deepEqual(setDefault(chosen, "claude", "claude").defaults, {});
  assert.equal(setDefault(reg, "claude", "missing"), reg);
  assert.equal(setDefault(setHidden(reg, "claude-work", true), "claude", "claude-work").defaults.claude, undefined);
});

test("registry: hide → out of the lists and no longer the default; shown again on request", () => {
  const { reg } = addAccount(EMPTY, "claude", "Work", HOME);
  const hidden = setHidden(setDefault(reg, "claude", "claude-work"), "claude-work", true);
  assert.deepEqual(ids(accountsOf(hidden, "claude")), ["claude"]);
  assert.deepEqual(ids(accountsOf(hidden, "claude", { hidden: true })), ["claude", "claude-work"]);
  assert.equal(defaultAccount(hidden, "claude"), PRIMARY.claude);
  assert.deepEqual(ids(accountsOf(setHidden(hidden, "claude-work", false), "claude")), ["claude", "claude-work"]);
  // A hidden default written by hand falls back too.
  assert.equal(defaultAccount(parseRegistry({ accounts: [{ ...hidden.accounts[0] }], defaults: { claude: "claude-work" } }), "claude"), PRIMARY.claude);
});

test("registry: the CLI's own login can't be hidden, replaced or written over", () => {
  const forged = parseRegistry({
    accounts: [
      { id: "claude", provider: "claude", name: "Mine", configDir: "/elsewhere", hidden: true },
      { id: "claude-x", provider: "claude", name: "X", configDir: "relative/dir" },
      { id: "claude-y", provider: "claude", name: "Y", configDir: "-rf" },
      { id: "Bad Id", provider: "claude", name: "Z", configDir: "/z" },
      { id: "codex", provider: "codex", name: "Mine", configDir: "/elsewhere" },
      { id: "agy-a", provider: "agy", name: "Later", configDir: "/c" },
    ],
    defaults: { claude: "claude" },
  });
  assert.deepEqual(forged.accounts, []);
  assert.deepEqual(forged.defaults, {});
  assert.equal(accountsOf(forged, "claude")[0], PRIMARY.claude);
  assert.equal(setHidden(forged, "claude", true), forged);
  assert.equal(accountsOf(setHidden(forged, "claude", true), "claude")[0].hidden, false);
  assert.equal(Object.isFrozen(PRIMARY.claude), true);
});

test("registry: accounts.json keeps the added accounts only, round trip, no secrets", () => {
  const { reg } = addAccount(EMPTY, "claude", "Work", HOME);
  const text = registryText(setDefault(reg, "claude", "claude-work"));
  assert.deepEqual(JSON.parse(text), {
    version: 1,
    accounts: [{ id: "claude-work", provider: "claude", name: "Work", configDir: `${HOME}/.local/share/quoterm/accounts/claude/work`, hidden: false }],
    defaults: { claude: "claude-work" },
  });
  assert.deepEqual(registryData(parseRegistry(text)), JSON.parse(text));
  // Anything else written by hand is dropped, not carried along.
  const extra = parseRegistry({ accounts: [{ ...JSON.parse(text).accounts[0], email: "pat@example.com", token: "sk-ant-x" }], defaults: {} });
  assert.doesNotMatch(registryText(extra), /pat@example|sk-ant|token|email/);
});

test("argv: an added account through env CLAUDE_CONFIG_DIR, the CLI's own login as is", () => {
  const { reg, account } = addAccount(EMPTY, "claude", "Work", HOME);
  const chosen = setDefault(reg, "claude", account.id);
  assert.deepEqual(agentArgv(CLAUDE, chosen, HOME), ["env", `CLAUDE_CONFIG_DIR=${account.configDir}`, "claude"]);
  assert.deepEqual(agentArgv(CLAUDE, reg, HOME), ["claude"]);
  assert.deepEqual(agentArgv(CLAUDE, null, HOME), ["claude"]);
  assert.deepEqual(agentArgv({ key: "codex", run: ["codex", "--no-daemon"] }, chosen, HOME), ["codex", "--no-daemon"]);
  assert.deepEqual(argvAs(account, ["claude", "auth", "login"], HOME), ["env", `CLAUDE_CONFIG_DIR=${account.configDir}`, "claude", "auth", "login"]);
  assert.deepEqual(argvAs(PRIMARY.claude, ["claude"], HOME), ["claude"]);
});

test("limits bar: the registry's Claude accounts, the CLI's own login first, then the prop's others", () => {
  const { reg } = addAccount(EMPTY, "claude", "Work", HOME);
  const ps = providersFor({}, reg, HOME);
  assert.deepEqual(ps.map((p) => [p.id, p.name, p.configDir, p.tag ?? null]), [
    ["claude", "Claude", "~/.claude", null],
    ["claude-work", "Work", `${HOME}/.local/share/quoterm/accounts/claude/work`, "work"],
    ["codex", "Codex", undefined, null],
    ["agy", "Antigravity", undefined, null],
  ]);
  // The prop's own list adds what the registry lacks; the same folder isn't listed twice.
  const both = providersFor({ claudeAccounts: [{ configDir: "~/.claude" }, { configDir: "~/.claude-old", name: "Old" }, { configDir: `${HOME}/.local/share/quoterm/accounts/claude/work/` }] }, reg, HOME);
  assert.deepEqual(both.map((p) => p.id), ["claude", "claude-work", "claude-old", "codex", "agy"]);
  // Only the CLI's own login (all hidden): the prop decides, as before.
  const hidden = setHidden(reg, "claude-work", true);
  assert.deepEqual(providersFor({}, hidden, HOME).map((p) => p.id), ["claude", "codex", "agy"]);
  assert.deepEqual(providersFor({ claudeAccounts: [{ configDir: "~/.claude" }, { configDir: "~/.claude-old" }] }, hidden, HOME).map((p) => p.id), ["claude", "claude-old", "codex", "agy"]);
});

// QUOTERM: Codex accounts, each its own CODEX_HOME.
const CODEX = { key: "codex", name: "Codex", run: ["codex", "--no-daemon"] };

test("registry, codex: Codex's own login first and the default; an added account gets its own CODEX_HOME folder", () => {
  assert.deepEqual(ids(accountsOf(EMPTY, "codex")), ["codex"]);
  assert.equal(defaultAccount(EMPTY, "codex"), PRIMARY.codex);
  assert.equal(Object.isFrozen(PRIMARY.codex), true);
  const { reg, account } = addAccount(EMPTY, "codex", "Work", HOME);
  assert.deepEqual(account, { id: "codex-work", provider: "codex", name: "Work", configDir: `${HOME}/.local/share/quoterm/accounts/codex/work`, hidden: false, primary: false });
  assert.deepEqual(ids(accountsOf(reg, "codex")), ["codex", "codex-work"]);
  assert.deepEqual(ids(accountsOf(reg, "claude")), ["claude"], "the CLIs' accounts don't mix");
  assert.throws(() => addAccount(reg, "codex", "codex", HOME), /already/, "Codex's own login is named Codex");
  // A Claude account and a Codex account may share a name.
  assert.equal(addAccount(addAccount(EMPTY, "claude", "Work", HOME).reg, "codex", "Work", HOME).account.id, "codex-work");
  const chosen = setDefault(reg, "codex", "codex-work");
  assert.deepEqual(chosen.defaults, { codex: "codex-work" });
  assert.equal(defaultAccount(chosen, "claude"), PRIMARY.claude);
  assert.deepEqual(setHidden(chosen, "codex-work", true).defaults, {});
});

test("registry, codex: the folder stays short enough for Codex's daemon socket (103 bytes)", () => {
  const socket = (dir) => Buffer.byteLength(`${dir}/app-server-control/app-server-control.sock`);
  assert.equal(slugRoom(HOME, "claude"), 24);
  assert.equal(slugRoom(HOME, "codex"), 103 - Buffer.byteLength(`${HOME}/.local/share/quoterm/accounts/codex/`) - 43);
  for (const home of [HOME, "/Users/pat-smith", "/home/ünïcødé"]) {
    let reg = EMPTY;
    for (const name of ["A very long account name for work", "A very long account name for work too", "Рабочий"]) {
      const added = addAccount(reg, "codex", name, home);
      assert.ok(socket(added.account.configDir) <= 103, `${added.account.configDir}: ${socket(added.account.configDir)}`);
      assert.match(added.account.id, /^codex-[a-z0-9]+(-[a-z0-9]+)*$/);
      reg = added.reg;
    }
    assert.equal(new Set(reg.accounts.map((a) => a.configDir)).size, 3, "each its own folder");
    assert.equal(parseRegistry(registryText(reg)).accounts.length, 3, "valid ids, read back");
  }
  // A home too long for any name: the shortest folder, still its own.
  const long = "/Users/someone-with-a-very-long-name";
  assert.equal(slugRoom(long, "codex"), 1);
  const first = addAccount(EMPTY, "codex", "Work", long);
  assert.equal(first.account.configDir.split("/").pop(), "w");
  assert.equal(addAccount(first.reg, "codex", "Wide", long).account.configDir.split("/").pop(), "w-2");
});

test("argv, codex: an added default through env CODEX_HOME, Codex's own login as is", () => {
  const { reg, account } = addAccount(EMPTY, "codex", "Work", HOME);
  const chosen = setDefault(reg, "codex", account.id);
  assert.deepEqual(agentArgv(CODEX, chosen, HOME), ["env", `CODEX_HOME=${account.configDir}`, "codex", "--no-daemon"]);
  assert.deepEqual(agentArgv(CODEX, reg, HOME), ["codex", "--no-daemon"]);
  assert.deepEqual(agentArgv(CODEX, setHidden(chosen, account.id, true), HOME), ["codex", "--no-daemon"]);
  assert.deepEqual(agentArgv(CLAUDE, chosen, HOME), ["claude"], "Claude stays on its own default");
  assert.deepEqual(argvAs(account, ["codex", "login"], HOME), ["env", `CODEX_HOME=${account.configDir}`, "codex", "login"]);
  assert.deepEqual(argvAs(PRIMARY.codex, ["codex"], HOME), ["codex"]);
  assert.equal(agentProvider("codex"), "codex");
  assert.equal(agentProvider("pi"), null);
});

test("registry, codex: accounts.json holds no token or email", () => {
  const { reg } = addAccount(EMPTY, "codex", "Work", HOME);
  const text = registryText(setDefault(reg, "codex", "codex-work"));
  assert.deepEqual(JSON.parse(text).accounts, [{ id: "codex-work", provider: "codex", name: "Work", configDir: `${HOME}/.local/share/quoterm/accounts/codex/work`, hidden: false }]);
  const extra = parseRegistry({ accounts: [{ ...JSON.parse(text).accounts[0], email: "pat@example.com", tokens: { access_token: "eyJx" }, OPENAI_API_KEY: "sk-x" }], defaults: { codex: "codex-work" } });
  assert.doesNotMatch(registryText(extra), /pat@example|eyJx|sk-x|token|email|KEY/);
});

test("limits bar, codex: two Codex accounts or more → each its own group, Codex's own first without a tag", () => {
  assert.deepEqual(providersFor({}, parseRegistry(null), HOME).map((p) => p.id), ["claude", "codex", "agy"]);
  const { reg } = addAccount(EMPTY, "codex", "Codex Work", HOME);
  const ps = providersFor({}, reg, HOME);
  assert.deepEqual(ps.map((p) => [p.id, p.provider, p.configDir ?? null, p.tag ?? null, p.args ?? null]), [
    ["claude", "claude", null, null, null],
    ["codex", "codex", "~/.codex", null, ["~/.codex"]],
    ["codex-codex-work", "codex", `${HOME}/.local/share/quoterm/accounts/codex/codex-work`, "work", [`${HOME}/.local/share/quoterm/accounts/codex/codex-work`]],
    ["agy", "agy", null, null, null],
  ]);
  assert.equal(ps[2].helper, "helpers/codex-limits.sh");
  assert.deepEqual(providersFor({}, setHidden(reg, "codex-codex-work", true), HOME).map((p) => p.id), ["claude", "codex", "agy"]);
});

// A mod imports only its own files: each one reading the registry ships an
// exact copy of the app's file (cargo test checks the shipped set too). The
// copies are these paths, not every file named registry.js; a file elsewhere
// that is the registry (it names accounts.json) must join the list.
const COPIES = [
  "mods/new-menu/registry.js",
  "mods/bots/lib/registry.js",
  "mods/bots/avatar/registry.js",
  "mods/limits/lib/registry.js",
  "frame/settings/accounts/limits/lib/registry.js",
];
// What is wrong with the copies, in a tree read by `read(path)` (null when missing).
function registryCopies(paths, read, canon) {
  const wrong = COPIES.filter((p) => read(p) !== canon);
  const stray = paths.filter((p) => p.endsWith(".js") && !COPIES.includes(p) && read(p).includes('REGISTRY_FILE = "accounts.json"'));
  return { wrong, stray };
}
test("every mod that reads the registry carries the app's file, unchanged", () => {
  const root = new URL("../../../defaults/", import.meta.url);
  const canon = readFileSync(new URL("accounts/registry.js", root), "utf8");
  const read = (p) => { try { return readFileSync(new URL(p, root), "utf8"); } catch { return null; } };
  const all = readdirSync(new URL("mods/", root), { recursive: true }).map((p) => `mods/${p}`)
    .concat(readdirSync(new URL("frame/", root), { recursive: true }).map((p) => `frame/${p}`));
  assert.deepEqual(registryCopies(all, read, canon), { wrong: [], stray: [] }, "copy defaults/accounts/registry.js over these, or add a new copy to COPIES");
});
test("a registry.js that isn't the accounts registry is none of its business; a copy elsewhere is", () => {
  const canon = 'export const REGISTRY_FILE = "accounts.json";\n';
  const files = Object.fromEntries(COPIES.map((p) => [p, canon]));
  files["mods/notes/registry.js"] = "export const notes = [];\n";
  assert.deepEqual(registryCopies(Object.keys(files), (p) => files[p] ?? null, canon), { wrong: [], stray: [] });
  files["mods/notes/accounts.js"] = canon;
  assert.deepEqual(registryCopies(Object.keys(files), (p) => files[p] ?? null, canon), { wrong: [], stray: ["mods/notes/accounts.js"] });
  delete files[COPIES[0]];
  assert.deepEqual(registryCopies(Object.keys(files), (p) => files[p] ?? null, canon).wrong, [COPIES[0]]);
});
