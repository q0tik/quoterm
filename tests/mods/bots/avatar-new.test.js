// The avatar in New bot and in the card (owner 2026-12-02: "no avatar setting
// when adding a bot"). The real helpers, a fake `codex` on PATH that counts its
// calls: the form and the card draw the block, opening them runs no generator,
// a picture drawn in the form lands in the new bot's folder on Create, and a bot
// made without one gets it later from its card.
import "./stubs/hooks.mjs";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { byId, command, draw, fakeCx, finish, host, nodeOf, resetHost, texts } from "./stubs/host.mjs";
import { FAKE, png, pngSize } from "./avatar/_util.js";

const bf = await import("../../../defaults/mods/bots/lib/botfiles.js");
const { default: Bots } = await import("../../../defaults/mods/bots/main.js");
const MOD = join(import.meta.dirname, "..", "..", "..", "defaults", "mods", "bots");

let home, root, log, draft;
beforeEach(async () => {
  resetHost();
  home = mkdtempSync(join(tmpdir(), "bots-avatar-new-"));
  log = join(home, "log");
  const app = join(home, ".config/quoterm");
  mkdirSync(join(app, "mods"), { recursive: true });
  mkdirSync(log);
  // The helpers run from the app's folder, as installed.
  symlinkSync(MOD, join(app, "mods", "bots"));
  writeFileSync(join(home, "made.png"), png(1024, 1024));
  Object.assign(host, {
    home, appHome: app,
    env: { XDG_CONFIG_HOME: "", PATH: `${FAKE}:${process.env.PATH}`, TMPDIR: home, FAKE_LOG: log, FAKE_IMAGE: join(home, "made.png") },
  });
  draft = join(app, "data/bots/new-bot-avatar");
  bf.resetRoot();
  root = await bf.botsRoot();
});

/** Runs of the image agent and of its helper: both must stay 0 until Generate. */
const agentCalls = () => (existsSync(join(log, "calls")) ? readFileSync(join(log, "calls"), "utf8").split("\n").filter(Boolean).length : 0);
const generateRuns = () => host.execs.filter(([, args]) => args.some((a) => String(a).endsWith("/generate.sh"))).length;

async function view(props) {
  host.props = { overlay: "o1", ...props };
  const v = new Bots();
  const cx = fakeCx();
  v.init(host.props, cx);
  await finish(cx);
  return { v, cx, tree: () => nodeOf(draw(v, cx)) };
}
const click = async (node) => { assert.ok(node, "drawn"); const cx = fakeCx(); node.handlers.on_click({}, cx); await finish(cx); };
/** The card's Settings, started and read as the card's tick does. */
async function card(id) {
  const c = await view({ bot: id, tab: "settings" });
  c.cx.timers[0][1](c.cx);
  await finish(c.cx);
  return c;
}

test("New bot shows the avatar block; opening it, typing and choosing run no generator", async () => {
  const { v, tree } = await view({ new: true });
  const t = tree();
  assert.ok(byId(t, "bots-new-avatar"), "the Avatar section");
  for (const id of ["bot-avatar-generate", "bot-avatar-pixel-art", "bot-avatar-provider-codex", "bot-avatar-provider-agy", "bot-avatar-undo"]) assert.ok(byId(t, id), id);
  assert.ok(texts(t).includes("Generate"));
  const st = v.screen.state;
  st.inputs.name.type("[QA] Август", fakeCx());
  st.inputs.description.type("Принимает работу", fakeCx());
  assert.equal(st.avatar.state.avatar.text.value(), "Принимает работу", "the description follows the purpose");
  st.avatar.state.avatar.text.type("рыжий кот в очках", fakeCx());
  st.inputs.description.type("Принимает работу и пишет отчёты", fakeCx());
  assert.equal(st.avatar.state.avatar.text.value(), "рыжий кот в очках", "until it is edited");
  await click(byId(tree(), "bot-avatar-pixel-art"));
  await click(byId(tree(), "bot-avatar-provider-agy"));
  await click(byId(tree(), "bot-avatar-provider-codex"));
  tree();
  assert.equal(agentCalls(), 0, "no codex run");
  assert.equal(generateRuns(), 0, "the generate helper never started");
});

test("Generate in New bot, then Create: a 512×512 avatar.png in the new bot's folder, its pictures too, the draft gone", async () => {
  const { v, tree } = await view({ new: true });
  const st = v.screen.state;
  st.inputs.name.type("[QA] Август", fakeCx());
  st.inputs.description.type("Принимает работу", fakeCx());
  await click(byId(tree(), "bot-avatar-generate"));
  assert.equal(agentCalls(), 1, "one press, one picture");
  assert.ok(existsSync(join(draft, "avatar.png")), "drawn into the draft before the bot exists");
  assert.equal(existsSync(join(root, "qa-avgust")), false, "no bot yet");
  await click(byId(tree(), "bots-new-create"));
  assert.equal(st.error, null);
  const dir = join(root, "qa-avgust");
  assert.deepEqual(pngSize(readFileSync(join(dir, "avatar.png"))), [512, 512]);
  assert.deepEqual(readFileSync(join(dir, "avatar.png")), readFileSync(join(dir, "avatars/1.png")));
  assert.equal(readFileSync(join(dir, "avatar.txt"), "utf8"), "Принимает работу. pixel art\n");
  assert.equal(existsSync(draft), false, "the draft moved, nothing left for the next bot");
  assert.deepEqual(host.overlays.at(-1).props, { bot: "qa-avgust", tab: "settings" }, "the card opens");
  assert.equal(agentCalls(), 1, "Create draws nothing");
  // The list shows it: the panel's listing carries the avatar.
  const listed = (await bf.listFolders(root)).find((b) => b.id === "qa-avgust");
  assert.equal(listed.avatar.path, join(dir, "avatar.png"));
});

test("a bot made without an avatar gets one later from its card; opening the card runs no generator", async () => {
  const { v, tree } = await view({ new: true });
  v.screen.state.inputs.name.type("Seller", fakeCx());
  await click(byId(tree(), "bots-new-create"));
  const dir = join(root, "seller");
  assert.ok(existsSync(join(dir, "bot.md")));
  assert.equal(existsSync(join(dir, "avatar.png")), false, "no avatar, and none needed");
  const c = await card("seller");
  const t = c.tree();
  assert.ok(byId(byId(t, "bot-settings"), "bot-avatar-generate"), "the card's Settings has the block");
  assert.equal(agentCalls(), 0, "opening the card runs nothing");
  assert.equal(generateRuns(), 0);
  await click(byId(c.tree(), "bot-avatar-generate"));
  assert.equal(agentCalls(), 1);
  assert.deepEqual(pngSize(readFileSync(join(dir, "avatar.png"))), [512, 512]);
  assert.ok(c.v.screen.stale, "the card rereads the bot (its header shows the avatar)");
});

test("commands: bots.new.avatar-generate and bots.new.create; bots.bot-<id>.avatar-<name> reaches only that bot's card", async () => {
  const form = await view({ new: true });
  form.v.screen.state.inputs.name.type("Ops", fakeCx());
  await command("new.avatar-generate");
  await finish(form.cx);
  assert.equal(agentCalls(), 1);
  await command("new.create");
  await finish(form.cx);
  assert.ok(existsSync(join(root, "ops/avatar.png")), "made with the avatar");
  resetCommands();
  const c = await card("ops");
  await command("bot-other.avatar-generate");
  await finish(c.cx);
  assert.equal(agentCalls(), 1, "another bot's command: nothing");
  await command("bot-ops.avatar-generate");
  await finish(c.cx);
  assert.equal(agentCalls(), 2);
  assert.deepEqual(readFileSync(join(root, "ops/avatar.png")), readFileSync(join(root, "ops/avatars/2.png")));
  await command("bot-ops.avatar-undo");
  await finish(c.cx);
  assert.deepEqual(readFileSync(join(root, "ops/avatar.png")), readFileSync(join(root, "ops/avatars/1.png")), "Undo: the one made in the form");
  await command("bot-ops.avatar-choose-2");
  await finish(c.cx);
  assert.deepEqual(readFileSync(join(root, "ops/avatar.png")), readFileSync(join(root, "ops/avatars/2.png")));
  assert.equal(agentCalls(), 2, "undo and choose draw nothing");
});

/** The closed form's loop still waits in the stub; drop it so only the card answers. */
const resetCommands = () => { host.waiters.length = 0; };

test("what a closed New bot drew never reaches the next bot: the form opens on an empty strip", async () => {
  const first = await view({ new: true });
  first.v.screen.state.inputs.name.type("Alpha", fakeCx());
  await click(byId(first.tree(), "bot-avatar-generate"));
  await click(byId(first.tree(), "bot-avatar-generate"));
  assert.ok(existsSync(join(draft, "avatars/2.png")));
  // Closed without Create; another bot is made without touching the avatar.
  const again = await view({ new: true });
  assert.equal(existsSync(draft), false, "the draft is gone");
  assert.equal(byId(again.tree(), "bot-avatar-pic-1"), null, "no picture in the strip");
  assert.ok(texts(again.tree()).includes("No avatar yet"));
  again.v.screen.state.inputs.name.type("Beta", fakeCx());
  await click(byId(again.tree(), "bots-new-create"));
  assert.equal(existsSync(join(root, "beta/avatar.png")), false, "created without an avatar");
  assert.deepEqual(readdirSync(join(root, "beta/avatars")), [], "and without Alpha's pictures");
  const c = await card("beta");
  assert.ok(!texts(byId(c.tree(), "bot-avatar")).some((x) => /Made for this bot/.test(x)), "its card's strip is empty");
  assert.equal(agentCalls(), 2);
});

test("while Create runs, Generate is off and its command does nothing: no generation", async () => {
  const { v, cx: form, tree } = await view({ new: true });
  const st = v.screen.state;
  st.inputs.name.type("Gamma", fakeCx());
  const cx = fakeCx();
  byId(tree(), "bots-new-create").handlers.on_click({}, cx);
  for (let i = 0; i < 5 && !st.busy; i += 1) await Promise.resolve();
  assert.ok(st.busy, "Create has started");
  const during = tree();
  assert.equal(byId(during, "bot-avatar-generate").handlers.on_click, undefined, "Generate can't be pressed");
  assert.equal(byId(during, "bots-new-create").handlers.on_click, undefined);
  await command("new.avatar-generate");
  await finish(cx);
  await finish(form);
  assert.ok(existsSync(join(root, "gamma/bot.md")), "the bot is made");
  assert.equal(agentCalls(), 0, "no generation during Create");
  assert.equal(generateRuns(), 0);
  assert.equal(existsSync(join(root, "gamma/avatar.png")), false);
});
