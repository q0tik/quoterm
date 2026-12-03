// The bot card: its frame and tab API (card/tabs.js), Settings saving to
// bot.md (§11.1) and surviving a restart, the final command, Open. Real bot
// folders in a temporary home.
import "./stubs/hooks.mjs";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { byId, draw, fakeCx, finish as settle, host, nodeOf, resetHost, texts } from "./stubs/host.mjs";

const { div } = await import("gpui-kit");
const { png } = await import("./avatar/_util.js");
const bf = await import("../../../defaults/mods/bots/lib/botfiles.js");
const { registerTab, tabsFor } = await import("../../../defaults/mods/bots/card/tabs.js");
const { CARD, openCard } = await import("../../../defaults/mods/bots/card/card.js");
const { default: Bots } = await import("../../../defaults/mods/bots/main.js");

let home, root;
beforeEach(async () => {
  resetHost();
  home = mkdtempSync(join(tmpdir(), "bots-card-"));
  Object.assign(host, { home, appHome: join(home, ".config/quoterm"), env: { XDG_CONFIG_HOME: "" } });
  mkdirSync(host.appHome, { recursive: true });
  bf.resetRoot();
  root = await bf.botsRoot();
  await bf.createBot(root, "cto", { name: "[CTO] Колямба", description: "Технический директор", command: "claude", agent: "claude" });
  writeFileSync(join(root, "cto/SOUL.md"), "Я уверенный в себе технический директор.\n");
  writeFileSync(join(root, "cto/MEMORY.md"), "- 2026-11-30: владелец любит короткие отчёты\n");
});

async function card(tab = "settings", bot = "cto") {
  host.props = { bot, tab, overlay: "o1" };
  const view = new Bots();
  const cx = fakeCx();
  view.init(host.props, cx);
  await settle(cx);
  return { view, cx, tree: () => nodeOf(draw(view, cx)) };
}
const click = async (node, cx = fakeCx()) => { node.handlers.on_click({}, cx); await settle(cx); return cx; };

test("openCard opens the bots mod as a window on the bot and tab", () => {
  openCard("cto", "conversations");
  assert.deepEqual(host.overlays, [{ mod: "bots", ...CARD, props: { bot: "cto", tab: "conversations" } }]);
});

test("the card shows the bot's face, its tabs, Settings, and its SOUL and MEMORY on their tab", async () => {
  const { tree } = await card();
  const t = tree();
  const words = texts(t);
  for (const w of ["[CTO] Колямба", "Технический директор", "not running", "Open", "Settings", "Soul and memory", "Conversations", "Routines", "Skills and MCP"]) assert.ok(words.includes(w), `${w}: ${words.join("|")}`);
  await click(byId(t, "bot-card-tab-soul"));
  const s = tree();
  assert.ok(JSON.stringify(byId(s, "bot-soul-soul")).includes("Я уверенный в себе технический директор."));
  assert.ok(JSON.stringify(byId(s, "bot-soul-memory")).includes("владелец любит короткие отчёты"));
  const opened = await card("soul");
  assert.ok(byId(opened.tree(), "bot-soul-soul"), "the tab prop opens it");
});

test("a tab registers by the documented API: shown in order, init once when first shown, close with the card", async () => {
  const seen = { init: 0, close: 0, ticks: 0 };
  const remove = registerTab({
    id: "probe", title: "Probe", order: 15,
    when: (bot) => bot.id === "cto",
    init(bot, ctx) { seen.init += 1; ctx.state.n = 0; assert.equal(bot.id, "cto"); },
    render(bot, ctx) { return div().id("bot-probe-body").child(`probe ${bot.fields.name} ${ctx.state.n}`); },
    tick(_bot, ctx) { seen.ticks += 1; ctx.state.n += 1; },
    close() { seen.close += 1; },
  });
  try {
    assert.deepEqual(tabsFor({ id: "cto" }).map((x) => x.id), ["settings", "soul", "probe", "conversations", "tasks", "routines", "skills", "pause"]);
    assert.deepEqual(tabsFor({ id: "qa" }).map((x) => x.id), ["settings", "soul", "conversations", "tasks", "routines", "skills", "pause"], "when() hides it for other bots");
    const { view, tree, cx } = await card("settings");
    assert.equal(seen.init, 0, "not shown yet: not started");
    await click(byId(tree(), "bot-card-tab-probe"));
    assert.ok(texts(tree()).includes("probe [CTO] Колямба 1"), "init, then its first tick at once");
    tree();
    assert.equal(seen.init, 1, "init once, however often it draws");
    const [[ms, tick]] = cx.timers;
    assert.equal(ms, 1000);
    tick(fakeCx());
    assert.ok(texts(tree()).includes("probe [CTO] Колямба 2"), "the shown tab ticks");
    host.window.visible = false;
    tick(fakeCx());
    assert.equal(seen.ticks, 2, "not while the window is hidden");
    await click(byId(tree(), "bot-card-close"));
    assert.equal(seen.close, 1);
    assert.deepEqual(host.closed, ["o1"]);
    assert.ok(view);
  } finally {
    remove();
  }
  assert.deepEqual(tabsFor({ id: "cto" }).map((x) => x.id), ["settings", "soul", "conversations", "tasks", "routines", "skills", "pause"]);
  assert.throws(() => registerTab({ id: "Bad id", render() {} }), /id of a-z/);
  assert.throws(() => registerTab({ id: "x" }), /render/);
});

test("Settings saves bot.md as §11.1 says, and it survives a restart (a new card reads the file)", async () => {
  const { view, tree } = await card();
  tree();
  const state = view.screen.ctxs.get("settings").state;
  const cx = fakeCx();
  state.inputs.name.type("[CTO] Колямба II", cx);
  state.inputs.description.type("Ведёт задачи и принимает работу", cx);
  await click(byId(tree(), "bot-settings-agent-codex"));
  state.inputs.model.type("gpt-5.5", cx);
  await click(byId(tree(), "bot-settings-permissions-full"));
  await click(byId(tree(), "bot-settings-effort-high"));
  const command = texts(byId(tree(), "bot-settings-command")).join("");
  assert.equal(command, "codex --dangerously-bypass-approvals-and-sandbox --no-daemon -m gpt-5.5 -c model_reasoning_effort=high --disable image_generation");
  await click(byId(tree(), "bot-settings-save"));
  const text = readFileSync(join(root, "cto/bot.md"), "utf8");
  const b = bf.parseBotMd(text);
  assert.deepEqual(b.fields, {
    name: "[CTO] Колямба II", description: "Ведёт задачи и принимает работу", command,
    agent: "codex", model: "gpt-5.5", effort: "high", permissions: "full",
  });
  assert.match(readFileSync(join(root, "cto/AGENTS.md"), "utf8"), /SOUL\.md/, "AGENTS.md written from the body");
  // A restart: a new card reads the files again.
  const again = await card();
  const t = again.tree();
  assert.ok(texts(t).includes("[CTO] Колямба II"));
  assert.equal(texts(byId(t, "bot-settings-command")).join(""), command);
  assert.ok(texts(t).includes("Saved"), "nothing to save after a fresh read");
});

test("Settings: a Codex bot's final command shows --disable image_generation and says why", async () => {
  const { tree } = await card();
  await click(byId(tree(), "bot-settings-agent-codex"));
  const t = tree();
  assert.match(texts(byId(t, "bot-settings-command")).join(""), /--disable image_generation/);
  assert.ok(texts(t).some((w) => w.includes("can't draw pictures themselves")));
});

test("Settings: an account from Settings → Accounts is offered and goes into the command", async () => {
  host.shared["quoterm.accounts"] = { version: 1, accounts: [{ id: "claude-work", provider: "claude", name: "Work", configDir: "/x/claude/work", hidden: false }], defaults: {} };
  const { tree } = await card();
  await click(byId(tree(), "bot-settings-account-claude-work"));
  assert.equal(texts(byId(tree(), "bot-settings-command")).join(""), "env CLAUDE_CONFIG_DIR=/x/claude/work claude --permission-mode manual");
});

test("Soul and memory: editing saves SOUL.md, leaves MEMORY.md alone, and survives a restart", async () => {
  const { view, tree } = await card("soul");
  tree();
  const state = view.screen.ctxs.get("soul").state;
  state.soul.type("Новая душа.\n", fakeCx());
  assert.ok(texts(tree()).includes("Save"));
  await click(byId(tree(), "bot-soul-save"));
  assert.equal(readFileSync(join(root, "cto/SOUL.md"), "utf8"), "Новая душа.\n");
  assert.equal(readFileSync(join(root, "cto/MEMORY.md"), "utf8"), "- 2026-11-30: владелец любит короткие отчёты\n", "an unedited file isn't written");
  const again = await card("soul");
  assert.ok(JSON.stringify(byId(again.tree(), "bot-soul-soul")).includes("Новая душа."));
});

test("Soul and memory: a file changed under it while nothing is edited shows the new text; a stale save is refused", async () => {
  const { view, tree } = await card("soul");
  writeFileSync(join(root, "cto/SOUL.md"), "Изменил бот.\n");
  const cx = fakeCx();
  for (let i = 0; i < 5; i += 1) view.screen.tick(cx);
  await settle(cx);
  view.screen.tick(cx);
  assert.ok(JSON.stringify(byId(tree(), "bot-soul-soul")).includes("Изменил бот."));
  const state = view.screen.ctxs.get("soul").state;
  state.memory.type("моя правка", fakeCx());
  writeFileSync(join(root, "cto/MEMORY.md"), "чужая правка\n");
  await click(byId(tree(), "bot-soul-save"));
  assert.match(texts(byId(tree(), "bot-soul-error")).join(""), /stale/);
  assert.equal(readFileSync(join(root, "cto/MEMORY.md"), "utf8"), "чужая правка\n", "nothing overwritten");
});

test("Settings: bot.md changed under it while nothing is edited shows the new values", async () => {
  const { view, tree } = await card();
  const text = readFileSync(join(root, "cto/bot.md"), "utf8");
  writeFileSync(join(root, "cto/bot.md"), bf.updateBotMd(text, { description: "Новое назначение" }));
  const cx = fakeCx();
  for (let i = 0; i < 5; i += 1) view.screen.tick(cx);
  await settle(cx);
  view.screen.tick(cx);
  assert.equal(view.screen.ctxs.get("settings").state.inputs.description.value(), "Новое назначение");
});

test("a bot.md the core would refuse: the card says so and Open is off", async () => {
  writeFileSync(join(root, "cto/bot.md"), "---\nname: CTO\n---\nhi\n");
  const { tree } = await card();
  const t = tree();
  assert.ok(texts(byId(t, "bot-card-note")).join("").includes("bot.md has no command"));
  assert.equal(byId(t, "bot-card-open").handlers.on_click, undefined);
});

test("opening a card again closes the open one first (a replaced window would lose its reads)", async () => {
  host.overlays.length = 0;
  const slept = [];
  await openCard("cto");
  await openCard("cto", "soul", async (ms) => { slept.push(ms); });
  assert.deepEqual(slept, [150], "the closed one goes before the new one opens");
  assert.deepEqual(host.closed, ["o1"], "the first card closed");
  assert.equal(host.overlays.length, 2);
  assert.equal(host.shared["quoterm.bots.windows"]["bot-card"].id, "o2");
});

test("the avatar block shows the bot's avatar.png as soon as the card opens, window visible or not", async () => {
  // The avatar block's helpers live in the app's mods folder, as shipped.
  mkdirSync(join(host.appHome, "mods"), { recursive: true });
  symlinkSync(new URL("../../../defaults/mods/bots", import.meta.url).pathname, join(host.appHome, "mods", "bots"));
  writeFileSync(join(root, "cto/avatar.png"), png(512, 512));
  host.window.visible = false;
  const { tree } = await card("settings");
  const images = (n, out = []) => {
    if (!n || typeof n !== "object") return out;
    if (n.kind === "image") out.push(n.args[0]);
    for (const a of n.args ?? []) images(a, out);
    for (const [, args] of n.calls ?? []) for (const a of args.flat()) images(a, out);
    return out;
  };
  const shown = images(byId(tree(), "bot-avatar"));
  assert.ok(shown.some((p) => /avatar-preview\/cto\/avatar-/.test(p)), JSON.stringify(shown));
});

test("Open from the card and from bots.open-<id> waits for the app to list the terminal (knows)", async () => {
  host.hc = async (args) => (args[0] === "run" ? { code: 0, stdout: JSON.stringify({ address: "t5" }), stderr: "" } : { code: 0, stdout: "{}", stderr: "" });
  const peekWhenListed = () => {
    const at = host.runs.findIndex(([n]) => n === "terminal.peek");
    return at;
  };
  // From the card: the peek comes only once terminals() lists t5.
  const { tree } = await card();
  const cx = fakeCx();
  let sleeps = 0;
  cx.sleep = async () => { sleeps += 1; assert.equal(peekWhenListed(), -1, "no peek before the app lists it"); if (sleeps === 2) host.terminals = [{ address: "t5", state: "live", labels: { bot: "cto", kind: "direct" } }]; };
  byId(tree(), "bot-card-open").handlers.on_click({}, cx);
  await settle(cx);
  assert.equal(sleeps, 2);
  assert.ok(peekWhenListed() >= 0);
  // From the panel's command: the same wait.
  host.runs.length = 0;
  host.terminals = [];
  host.props = { place: "left" };
  host.layout = { id: "root", children: [{ id: "sidebar", size: { px: 268 }, children: [{ id: "sidebar-lists", children: [{ id: "bots" }, { id: "spaces" }] }] }] };
  const panel = new Bots();
  panel.init(host.props, fakeCx());
  const pcx = fakeCx();
  let psleeps = 0;
  pcx.sleep = async () => { psleeps += 1; assert.equal(peekWhenListed(), -1); if (psleeps === 3) host.terminals = [{ address: "t5", state: "live", labels: { bot: "cto", kind: "direct" } }]; };
  await panel.command("open-cto", pcx);
  assert.equal(psleeps, 3);
  assert.ok(peekWhenListed() >= 0);
});

test("the card knows no mod: no Office look, nothing opens another mod's window", async () => {
  const { tree } = await card();
  assert.equal(byId(tree(), "bot-card-look"), null);
  assert.ok(!texts(tree()).some((x) => /office/i.test(x)), "no office words on the card");
});

test("the bots mod's code doesn't name the office (a mod over bots, not part of them)", () => {
  const root = new URL("../../../defaults/mods/bots/", import.meta.url).pathname;
  const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
  const hits = files(root).filter((f) => /\.(js|json|sh)$/.test(f))
    .flatMap((f) => readFileSync(f, "utf8").split("\n").map((line, i) => [f.slice(root.length), i + 1, line]))
    .filter(([, , line]) => /\boffice\b|look-|office-look/i.test(line));
  assert.deepEqual(hits, []);
});

test("Settings: Permissions offers Settings → Agents and Full access (YOLO); Accept edits only for Claude", async () => {
  const { tree } = await card();
  const ids = () => ["inherit", "ask", "accept-edits", "auto", "full"].filter((p) => byId(tree(), `bot-settings-permissions-${p}`));
  assert.deepEqual(ids(), ["inherit", "ask", "accept-edits", "auto", "full"]);
  assert.ok(texts(tree()).includes("Full access (YOLO)"));
  await click(byId(tree(), "bot-settings-permissions-inherit"));
  assert.equal(texts(byId(tree(), "bot-settings-command")).join(""), "claude --dangerously-skip-permissions", "Settings' default: full access");
  host.settings = { agents: { claude: { permissions: "auto" } } };
  assert.equal(texts(byId(tree(), "bot-settings-command")).join(""), "claude --permission-mode auto", "and it follows Settings");
  await click(byId(tree(), "bot-settings-agent-codex"));
  assert.deepEqual(ids(), ["inherit", "ask", "auto", "full"]);
});

test("Settings: Accept edits on Claude, then Codex: saved as Ask, as shown, with Codex's ask flags (review #46 round 1)", async () => {
  const { tree } = await card();
  await click(byId(tree(), "bot-settings-permissions-accept-edits"));
  await click(byId(tree(), "bot-settings-agent-codex"));
  const command = texts(byId(tree(), "bot-settings-command")).join("");
  assert.equal(command, "codex -a on-request -s read-only --no-daemon --disable image_generation");
  await click(byId(tree(), "bot-settings-save"));
  const b = bf.parseBotMd(readFileSync(join(root, "cto/bot.md"), "utf8"));
  assert.equal(b.fields.permissions, "ask");
  assert.equal(b.fields.command, command);
});

test("Settings: a bot on Settings with a hand-written command says Settings → Agents doesn't reach it", async () => {
  const file = join(root, "cto/bot.md");
  writeFileSync(file, readFileSync(file, "utf8").replace("command: claude", "command: claude --x $(cat flags)").replace("agent: claude", "agent: claude\npermissions: inherit"));
  assert.ok(byId((await card()).tree(), "bot-settings-own-command"));
  writeFileSync(file, readFileSync(file, "utf8").replace("command: claude --x $(cat flags)", "command: claude --dangerously-skip-permissions --x"));
  assert.equal(byId((await card()).tree(), "bot-settings-own-command"), null, "plain words: it follows");
});
