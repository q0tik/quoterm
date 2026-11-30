// "Open" (lib/open.js) without bots in the core: hc run with the labels of
// §11.2 the first time, the same terminal shown after; and listBots joining
// the bots' folders with live terminals.
import "./stubs/hooks.mjs";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { host, resetHost } from "./stubs/host.mjs";

const { addressOf, directOf, launch, openDirect, promptArgs } = await import("../../../defaults/mods/bots/lib/open.js");
const { listBots } = await import("../../../defaults/mods/bots/lib/model.js");

const BOT = {
  id: "cto", dir: "/h/.config/herdr-core/bots/cto", error: null,
  fields: { name: "[CTO] Колямба", command: "claude --model haiku", agent: "claude" },
  body: "Ты — бот [CTO] Колямба. Кто ты — в SOUL.md.",
};
const CLAUDE = { name: "Claude Code", icon: "icons/claude.svg", tint: false, agent: true };

beforeEach(() => {
  resetHost();
  host.hc = async (args) => (args[0] === "run" ? { code: 0, stdout: JSON.stringify({ address: "t9", name: "cto" }), stderr: "" } : { code: 0, stdout: "{}", stderr: "" });
});

test("the first Open starts the direct conversation: hc run --bg --keep with bot, kind=direct, conv=direct, the opening as its first prompt", async () => {
  const r = await openDirect(BOT, { terminals: [], agents: [], homeDir: "/h" });
  assert.deepEqual(r, { action: "started", address: "t9" });
  assert.deepEqual(host.hcs, [[
    "run", "--bg", "--keep", "--no-parent", "--json", "--name", "cto",
    "--label", "bot=cto", "--label", "kind=direct", "--label", "conv=direct", "--cwd", "/h/.config/herdr-core/bots/cto",
    "--", "sh", "-c", 'claude --model haiku "$@"', "sh", "--", "Ты — бот [CTO] Колямба. Кто ты — в SOUL.md.",
  ]]);
  assert.deepEqual(host.runs, [["terminal.peek", { terminal: "t9" }]], "and it shows, with keep-as-tab");
});

test("Open again, while it runs: the same terminal is shown, nothing new starts", async () => {
  const running = { address: "t9", name: "cto", state: "live", status: "idle", program: CLAUDE, labels: { bot: "cto", kind: "direct", conv: "direct" } };
  const other = { address: "t3", name: "w", state: "live", status: "idle", program: CLAUDE, labels: { bot: "cto", kind: "task" } };
  // In a pane: focus it.
  let r = await openDirect(BOT, { terminals: [other, running], agents: [{ address: "t9", pane: "p4" }] });
  assert.deepEqual(r, { action: "focus", address: "t9" });
  // Started in the background with no pane: peek at it.
  r = await openDirect(BOT, { terminals: [running], agents: [] });
  assert.deepEqual(r, { action: "peek", address: "t9" });
  assert.deepEqual(host.hcs, [], "no second hc run");
  assert.deepEqual(host.runs, [["pane.focus", { pane: "p4" }], ["terminal.peek", { terminal: "t9" }]]);
  // A direct conversation that ended doesn't count.
  assert.equal(directOf([{ ...running, state: "exited" }], "cto"), null);
});

test("the working folder: bot.md's cwd (with ~), else the bot's folder", () => {
  assert.equal(launch({ ...BOT, fields: { ...BOT.fields, cwd: "~/src/q" } }, "/h").args.at(launch(BOT).args.indexOf("--cwd") + 1), "/h/src/q");
});

test("each agent takes the opening its own way; one that can't gets it typed in once ready", async () => {
  assert.deepEqual(promptArgs("codex", "hi"), ["--", "hi"], "after --: an opening starting with - isn't a flag");
  assert.deepEqual(promptArgs("claude", "-x"), ["--", "-x"]);
  assert.deepEqual(promptArgs("agy", "hi"), ["-i", "hi"]);
  assert.equal(promptArgs("other", "hi"), null);
  const bot = { ...BOT, fields: { name: "X", command: "my-agent", agent: "other" } };
  const { args, typeAfter } = launch(bot);
  assert.deepEqual(args.slice(args.indexOf("--")), ["--", "sh", "-c", "my-agent", "sh"]);
  assert.equal(typeAfter, BOT.body);
  const waited = [];
  await openDirect(bot, { wait: async (a) => { waited.push(a); } });
  assert.deepEqual(waited, ["t9"]);
  assert.deepEqual(host.hcs.at(-1), ["send", "t9", BOT.body]);
});

test("a bot the core would refuse, or a failing hc run, says why", async () => {
  await assert.rejects(openDirect({ ...BOT, error: "bot.md has no command" }), /no command/);
  host.hc = async () => ({ code: 1, stdout: "", stderr: "name cto is taken\n" });
  await assert.rejects(openDirect(BOT), /name cto is taken/);
  assert.equal(addressOf('{"terminal":{"address":"t4"}}'), "t4");
  assert.equal(addressOf("started t12"), "t12");
});

test("listBots: bots on disk show without a terminal; a running one takes its folder's name and avatar", () => {
  const folders = [
    { id: "cto", name: "[CTO] Колямба", description: "Технический директор", agent: "claude", avatar: { path: "/x/cto/avatar.png", stamp: "1-2" }, error: null },
    { id: "qa", name: "[QA] Август", description: "", agent: "codex", avatar: null, error: null },
    { id: "broken", name: "broken", description: "", agent: null, avatar: null, error: "bot.md has no command" },
  ];
  const terms = [
    { address: "t9", name: "cto", state: "live", status: "working", program: CLAUDE, labels: { bot: "cto", kind: "direct", conv: "direct" } },
    { address: "t2", name: "", state: "live", status: "idle", program: CLAUDE, labels: {} },
  ];
  const mail = { threads: [{ id: "th5", peer: "owner", unread: 1, at: 3, title: "hi", labels: { bot: "qa" } }] };
  const bots = listBots(terms, [{ address: "t9", pane: "p1", status: "working" }], mail, folders);
  assert.deepEqual(bots.map((b) => [b.id, b.name, b.address, b.status, b.folder]), [
    ["cto", "[CTO] Колямба", "t9", "working", true],
    ["qa", "[QA] Август", null, null, true],
    ["broken", "broken", null, null, true],
  ]);
  const [cto, qa, broken] = bots;
  assert.equal(cto.pane, "p1");
  assert.equal(cto.description, "Технический директор");
  assert.deepEqual(cto.avatar, { path: "/x/cto/avatar.png", stamp: "1-2" });
  assert.equal(qa.unread, 1, "its mail by the thread's bot label");
  assert.equal(broken.error, "bot.md has no command");
  // Without folders: as before, only running bots, no folder fields set.
  const plain = listBots(terms, [], null);
  assert.deepEqual(plain.map((b) => [b.id, b.folder]), [["cto", false]]);
});

test("the first Open shows the terminal only once the app knows it (no empty peek)", async () => {
  let looks = 0;
  const knows = (a) => { looks += 1; assert.equal(a, "t9"); return looks >= 3; };
  const slept = [];
  const r = await openDirect(BOT, { knows, sleep: async (ms) => { slept.push(ms); assert.deepEqual(host.runs, [], "no peek while the app doesn't know it"); } });
  assert.equal(r.action, "started");
  assert.deepEqual(slept, [100, 100]);
  assert.deepEqual(host.runs, [["terminal.peek", { terminal: "t9" }]]);
  // The wait is bounded: a terminal the app never learns of still gets its peek after 5 s.
  host.runs.length = 0;
  let waited = 0;
  await openDirect(BOT, { knows: () => false, sleep: async (ms) => { waited += ms; } });
  assert.equal(waited, 5000);
  assert.deepEqual(host.runs, [["terminal.peek", { terminal: "t9" }]]);
});
