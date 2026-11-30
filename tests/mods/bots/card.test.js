// The bot card: its frame and tab API (card/tabs.js), Settings saving to
// bot.md (§11.1) and surviving a restart, the final command, Open. Real bot
// folders in a temporary home.
import "./stubs/hooks.mjs";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { byId, draw, fakeCx, finish as settle, host, nodeOf, resetHost, texts } from "./stubs/host.mjs";

const { div } = await import("gpui-kit");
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

test("the card shows the bot's face, its tabs, and Settings with its SOUL and MEMORY", async () => {
  const { tree } = await card();
  const t = tree();
  const words = texts(t);
  for (const w of ["[CTO] Колямба", "Технический директор", "not running", "Open", "Settings", "Conversations", "Routines", "Skills and MCP"]) assert.ok(words.includes(w), `${w}: ${words.join("|")}`);
  const soul = byId(t, "bot-settings-soul");
  assert.ok(JSON.stringify(soul).includes("Я уверенный в себе технический директор."));
  assert.ok(JSON.stringify(byId(t, "bot-settings-memory")).includes("владелец любит короткие отчёты"));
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
    assert.deepEqual(tabsFor({ id: "cto" }).map((x) => x.id), ["settings", "probe", "conversations", "routines", "skills"]);
    assert.deepEqual(tabsFor({ id: "qa" }).map((x) => x.id), ["settings", "conversations", "routines", "skills"], "when() hides it for other bots");
    const { view, tree, cx } = await card("settings");
    assert.equal(seen.init, 0, "not shown yet: not started");
    await click(byId(tree(), "bot-card-tab-probe"));
    assert.ok(texts(tree()).includes("probe [CTO] Колямба 0"));
    tree();
    assert.equal(seen.init, 1, "init once, however often it draws");
    const [[ms, tick]] = cx.timers;
    assert.equal(ms, 1000);
    tick(fakeCx());
    assert.ok(texts(tree()).includes("probe [CTO] Колямба 1"), "the shown tab ticks");
    host.window.visible = false;
    tick(fakeCx());
    assert.equal(seen.ticks, 1, "not while the window is hidden");
    await click(byId(tree(), "bot-card-close"));
    assert.equal(seen.close, 1);
    assert.deepEqual(host.closed, ["o1"]);
    assert.ok(view);
  } finally {
    remove();
  }
  assert.deepEqual(tabsFor({ id: "cto" }).map((x) => x.id), ["settings", "conversations", "routines", "skills"]);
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
  state.soul.type("Новая душа.\n", cx);
  const command = texts(byId(tree(), "bot-settings-command")).join("");
  assert.equal(command, "codex --no-daemon -m gpt-5.5 -c model_reasoning_effort=high --dangerously-bypass-approvals-and-sandbox --disable image_generation");
  await click(byId(tree(), "bot-settings-save"));
  const text = readFileSync(join(root, "cto/bot.md"), "utf8");
  const b = bf.parseBotMd(text);
  assert.deepEqual(b.fields, {
    name: "[CTO] Колямба II", description: "Ведёт задачи и принимает работу", command,
    agent: "codex", model: "gpt-5.5", effort: "high", permissions: "full",
  });
  assert.equal(readFileSync(join(root, "cto/SOUL.md"), "utf8"), "Новая душа.\n");
  assert.equal(readFileSync(join(root, "cto/MEMORY.md"), "utf8"), "- 2026-11-30: владелец любит короткие отчёты\n", "an unedited file isn't written");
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
  assert.equal(texts(byId(tree(), "bot-settings-command")).join(""), "env CLAUDE_CONFIG_DIR=/x/claude/work claude");
});

test("Settings: a file changed under it while nothing is edited shows the new text; a stale save is refused", async () => {
  const { view, tree } = await card();
  writeFileSync(join(root, "cto/SOUL.md"), "Изменил бот.\n");
  const cx = fakeCx();
  for (let i = 0; i < 5; i += 1) view.screen.tick(cx);
  await settle(cx);
  view.screen.tick(cx);
  assert.ok(JSON.stringify(byId(tree(), "bot-settings-soul")).includes("Изменил бот."));
  const state = view.screen.ctxs.get("settings").state;
  state.memory.type("моя правка", fakeCx());
  writeFileSync(join(root, "cto/MEMORY.md"), "чужая правка\n");
  await click(byId(tree(), "bot-settings-save"));
  assert.match(texts(byId(tree(), "bot-settings-error")).join(""), /stale/);
  assert.equal(readFileSync(join(root, "cto/MEMORY.md"), "utf8"), "чужая правка\n", "nothing overwritten");
});

test("a bot.md the core would refuse: the card says so and Open is off", async () => {
  writeFileSync(join(root, "cto/bot.md"), "---\nname: CTO\n---\nhi\n");
  const { tree } = await card();
  const t = tree();
  assert.ok(texts(byId(t, "bot-card-note")).join("").includes("bot.md has no command"));
  assert.equal(byId(t, "bot-card-open").handlers.on_click, undefined);
});
