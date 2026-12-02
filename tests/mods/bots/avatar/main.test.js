// QUOTERM: the avatar block (as the card and New bot embed it) with its real
// helpers and fake `codex` / `agy` on PATH that count their calls: nothing runs
// an agent until Generate is pressed, each press makes one picture, and Undo
// puts the avatar back.
import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FAKE, MOD, png, pngSize, scratch } from "./_util.js";
import { byId, fakeCx, host, images, nodeOf, resetHost, texts } from "./stubs/host.mjs";
import { codexPrompt } from "../../../../defaults/mods/bots/avatar/prompt.js";

const block = await import("../../../../defaults/mods/bots/avatar/view.js");
const THEME = new Proxy({}, { get: (_t, k) => `theme.${String(k)}` });

/** A scratch machine: HOME, the app's folder with the mod in it, a bot, and the fakes' log. */
function machine({ avatar = null, mode = null } = {}) {
  resetHost();
  localStorage.clear();
  const root = scratch("m");
  const home = join(root, "home");
  const app = join(root, "app");
  const log = join(root, "log");
  for (const d of [home, join(app, "mods"), log]) mkdirSync(d, { recursive: true });
  symlinkSync(join(MOD, ".."), join(app, "mods", "bots"));
  const picture = join(root, "made.png");
  writeFileSync(picture, png(1024, 1024));
  const bot = join(home, ".config", "quoterm-core", "bots", "cto");
  mkdirSync(bot, { recursive: true });
  if (avatar) writeFileSync(join(bot, "avatar.png"), avatar);
  host.home = home;
  host.appHome = app;
  host.env = { HOME: home, PATH: `${FAKE}:${process.env.PATH}`, TMPDIR: root, FAKE_LOG: log, FAKE_IMAGE: picture, QUOTERM_AVATAR_AGY_BIN: join(FAKE, "agy"), XDG_CONFIG_HOME: "", ...(mode ? { FAKE_MODE: mode } : {}) };
  host.props = { bot: "cto", name: "[CTO] Колямба", description: "Технический директор" };
  return { root, home, app, log, bot };
}

const agentCalls = (m) => (existsSync(join(m.log, "calls")) ? readFileSync(join(m.log, "calls"), "utf8").split("\n").filter(Boolean).length : 0);
const generateRuns = () => host.execs.filter((e) => e.some((a) => String(a).endsWith("/generate.sh"))).length;

/** The block on the bot's folder, as the card's Settings shows it: read once, then drawn, with "How it looks" written. */
async function opened(m, look = "Технический директор") {
  const bot = { id: "cto", dir: m.bot, fields: { name: host.props.name, description: host.props.description } };
  const ctx = { t: THEME, state: {}, reload() {} };
  const cx = fakeCx();
  block.init(bot, ctx);
  block.tick(bot, ctx, cx);
  await until(() => ctx.state.avatar.ready);
  ctx.state.avatar.text.type(look, cx);
  return { view: { ctx, bot }, cx, draw: () => nodeOf(block.render(bot, ctx)) };
}

async function until(ok, ms = 20000) {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
}

async function press(w, id) {
  const el = byId(w.draw(), id);
  assert.ok(el, `${id} is drawn`);
  el.handlers.on_click({}, w.cx);
  await idle(w.cx);
}

/** Every task the block started has finished (no command loop here, unlike stubs' settle). */
const idle = (cx) => until(() => cx.tasks.every((t) => t.done), 30000);

test("opening, drawing and choosing things runs no agent: only Generate does", async () => {
  const m = machine();
  const w = await opened(m);
  w.draw();
  await press(w, "bot-avatar-provider-agy");
  await press(w, "bot-avatar-provider-codex");
  await press(w, "bot-avatar-account-codex");
  w.draw();
  assert.equal(agentCalls(m), 0, "no codex or agy run");
  assert.equal(generateRuns(), 0, "the generate helper never started");
  assert.ok(texts(w.draw()).includes("Generate"));
  await press(w, "bot-avatar-generate");
  assert.equal(agentCalls(m), 1, "one press, one run");
  assert.equal(generateRuns(), 1);
});

test("the card: How it looks starts empty, not the bot's purpose; no pixel art chip; Generate waits for a description", async () => {
  const m = machine();
  const w = await opened(m, "");
  assert.equal(w.view.ctx.state.avatar.text.value(), "", "the purpose (Технический директор) isn't copied");
  const t = w.draw();
  assert.equal(byId(t, "bot-avatar-pixel-art"), null, "no pixel art chip");
  assert.ok(!texts(t).some((x) => /pixel art/i.test(x)));
  assert.equal(byId(t, "bot-avatar-generate").handlers.on_click, undefined, "Generate is off");
  assert.ok(texts(byId(t, "bot-avatar-hint")).includes("Describe how it looks"));
  await block.command(w.view.bot, w.view.ctx, "generate", w.cx);
  await block.command(w.view.bot, w.view.ctx, "pixel-art", w.cx);
  await idle(w.cx);
  assert.equal(generateRuns(), 0, "an empty description draws nothing");
  w.view.ctx.state.avatar.text.type("кот в очках", w.cx);
  await press(w, "bot-avatar-generate");
  assert.equal(readFileSync(join(m.log, "prompt"), "utf8"), codexPrompt("кот в очках"), "the owner's words, nothing added");
});

test("Generate saves a 512×512 avatar.png in the bot's folder, made from Orca's prompt", async () => {
  const m = machine();
  const w = await opened(m);
  await press(w, "bot-avatar-generate");
  assert.equal(readFileSync(join(m.log, "prompt"), "utf8"), codexPrompt("Технический директор"));
  assert.deepEqual(pngSize(readFileSync(join(m.bot, "avatar.png"))), [512, 512]);
  assert.deepEqual(readFileSync(join(m.bot, "avatar.png")), readFileSync(join(m.bot, "avatars", "1.png")));
  const shown = images(w.draw());
  assert.ok(shown.length === 1 && shown.every((p) => p.startsWith("data/bots/avatar-preview/cto/")), JSON.stringify(shown));
});

test("Another variant adds a picture to the strip; Undo brings the earlier avatar back, then the original", async () => {
  const original = png(16, 16, [1, 2, 3]);
  const m = machine({ avatar: original });
  const w = await opened(m);
  await press(w, "bot-avatar-generate");
  const first = readFileSync(join(m.bot, "avatar.png"));
  assert.ok(texts(w.draw()).includes("Another variant"));
  writeFileSync(join(m.root, "made.png"), png(1024, 1024, [200, 60, 60]));
  await press(w, "bot-avatar-generate");
  assert.equal(agentCalls(m), 2);
  assert.ok(byId(w.draw(), "bot-avatar-pic-1") && byId(w.draw(), "bot-avatar-pic-2"), "both pictures in the strip");
  assert.deepEqual(readFileSync(join(m.bot, "avatar.png")), readFileSync(join(m.bot, "avatars", "2.png")));
  assert.notDeepEqual(readFileSync(join(m.bot, "avatar.png")), first);

  await press(w, "bot-avatar-undo");
  assert.deepEqual(readFileSync(join(m.bot, "avatar.png")), first, "undo: the first picture again");
  await press(w, "bot-avatar-undo");
  assert.deepEqual(readFileSync(join(m.bot, "avatar.png")), original, "undo again: the avatar it had");
  assert.ok(byId(w.draw(), "bot-avatar-pic-2"), "the strip keeps the pictures");
  assert.equal(agentCalls(m), 2, "undo runs nothing");
});

test("a picture from the strip can be chosen, and the choice undone", async () => {
  const m = machine();
  const w = await opened(m);
  await press(w, "bot-avatar-generate");
  await press(w, "bot-avatar-generate");
  await press(w, "bot-avatar-pic-1");
  assert.deepEqual(readFileSync(join(m.bot, "avatar.png")), readFileSync(join(m.bot, "avatars", "1.png")));
  await press(w, "bot-avatar-undo");
  assert.deepEqual(readFileSync(join(m.bot, "avatar.png")), readFileSync(join(m.bot, "avatars", "2.png")));
});

test("a reopened window finds the pictures and which one is the avatar", async () => {
  const m = machine();
  const w = await opened(m);
  await press(w, "bot-avatar-generate");
  writeFileSync(join(m.root, "made.png"), png(1024, 1024, [200, 60, 60]));
  await press(w, "bot-avatar-generate");
  await press(w, "bot-avatar-pic-1");
  const again = await opened(m);
  assert.deepEqual(again.view.ctx.state.avatar.session.variants.map((v) => v.n), [1, 2]);
  assert.equal(again.view.ctx.state.avatar.session.current, 1);
});

test("agy on a plan without images: a plain error and Codex offered; nothing saved", async () => {
  const m = machine({ mode: "no-model" });
  const w = await opened(m);
  await press(w, "bot-avatar-provider-agy");
  await press(w, "bot-avatar-generate");
  const said = texts(w.draw()).join(" ");
  assert.match(said, /Google plan has no image model/);
  assert.ok(byId(w.draw(), "bot-avatar-other"), "a button for Codex");
  assert.equal(existsSync(join(m.bot, "avatar.png")), false);
  await press(w, "bot-avatar-other");
  assert.equal(w.view.ctx.state.avatar.provider, "codex");
});

test("a used-up limit says so and keeps the avatar", async () => {
  const original = png(16, 16, [1, 2, 3]);
  const m = machine({ avatar: original, mode: "limit" });
  const w = await opened(m);
  await press(w, "bot-avatar-generate");
  assert.match(texts(w.draw()).join(" "), /limit is used up/);
  assert.deepEqual(readFileSync(join(m.bot, "avatar.png")), original);
});

test("the Codex account chosen in Settings → Accounts is the one that draws", async () => {
  const m = machine();
  const work = join(m.root, "accounts", "codex", "work");
  mkdirSync(work, { recursive: true });
  host.shared["quoterm.accounts"] = { version: 1, accounts: [{ id: "codex-work", provider: "codex", name: "Work", configDir: work }], defaults: {} };
  const w = await opened(m);
  await press(w, "bot-avatar-account-codex-work");
  await press(w, "bot-avatar-generate");
  assert.equal(readFileSync(join(m.log, "codex_home"), "utf8"), work);
});

test("the block's commands do what the buttons do: generate, undo", async () => {
  const m = machine();
  const w = await opened(m);
  await block.command(w.view.bot, w.view.ctx, "generate", w.cx);
  await until(() => w.view.ctx.state.avatar.session.current === 1);
  assert.equal(agentCalls(m), 1);
  await block.command(w.view.bot, w.view.ctx, "undo", w.cx);
  await until(() => !existsSync(join(m.bot, "avatar.png")));
  assert.equal(existsSync(join(m.bot, "avatar.png")), false);
});

test("each picture keeps the description it was made from, as the bots plan's folder has it (§11.1)", async () => {
  const m = machine({ avatar: png(16, 16, [1, 2, 3]) });
  writeFileSync(join(m.bot, "avatar.txt"), "the old one\n");
  const w = await opened(m);
  await press(w, "bot-avatar-generate");
  assert.equal(readFileSync(join(m.bot, "avatars", "1.txt"), "utf8"), "Технический директор\n");
  assert.equal(readFileSync(join(m.bot, "avatar.txt"), "utf8"), "Технический директор\n");
  await press(w, "bot-avatar-undo");
  assert.equal(readFileSync(join(m.bot, "avatar.txt"), "utf8"), "the old one\n");
});

test("the card embeds the block: init reads files only, render draws it, a change tells the card", async () => {
  const m = machine();
  const avatar = await import("../../../../defaults/mods/bots/avatar/view.js");
  const cx = fakeCx();
  let reloads = 0;
  const bot = { id: "cto", dir: m.bot, root: join(m.bot, ".."), fields: { name: "[CTO] Колямба", description: "Технический директор" } };
  const ctx = { t: new Proxy({}, { get: (_t, k) => `theme.${String(k)}` }), state: {}, cx, reload: () => { reloads += 1; } };
  avatar.init(bot, ctx);
  await until(() => ctx.state.avatar.ready);
  ctx.state.avatar.text.type("Технический директор", cx);
  const drawn = () => nodeOf(avatar.render(bot, ctx));
  assert.ok(byId(drawn(), "bot-avatar-generate"));
  assert.equal(agentCalls(m), 0);
  byId(drawn(), "bot-avatar-generate").handlers.on_click({}, cx);
  await until(() => reloads > 0);
  assert.equal(agentCalls(m), 1);
  assert.equal(reloads, 1);
  assert.ok(existsSync(join(m.bot, "avatar.png")));
});

/** The card's ctx for the embedded block, as A1's settings tab passes it. */
async function embedded(m) {
  const avatar = await import("../../../../defaults/mods/bots/avatar/view.js");
  const cx = fakeCx();
  const bot = { id: "cto", dir: m.bot, root: join(m.bot, ".."), fields: { name: "[CTO] Колямба", description: "Технический директор" } };
  const ctx = { t: new Proxy({}, { get: (_t, k) => `theme.${String(k)}` }), state: {}, reload() {} };
  return { avatar, cx, bot, ctx };
}

test("the card's init and tick, called on every poll, never run an agent", async () => {
  const m = machine();
  const { avatar, cx, bot, ctx } = await embedded(m);
  for (let i = 0; i < 5; i += 1) avatar.init(bot, ctx);
  for (let i = 0; i < 200; i += 1) {
    avatar.tick(bot, ctx, cx);
    avatar.render(bot, ctx);
    if (i % 20 === 0) await new Promise((r) => setTimeout(r, 10));
  }
  await until(() => ctx.state.avatar.ready);
  for (let i = 0; i < 50; i += 1) avatar.tick(bot, ctx, cx);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(agentCalls(m), 0, "no codex or agy run");
  assert.equal(generateRuns(), 0, "the generate helper never started");
  const lists = host.execs.filter((e) => e.includes("list")).length;
  assert.equal(lists, 1, "the pictures are read once, not on every tick");
});

test("two presses of Generate in a row make one picture: the second does nothing", async () => {
  const m = machine();
  const { avatar, cx, bot, ctx } = await embedded(m);
  avatar.tick(bot, ctx, cx);
  await until(() => ctx.state.avatar.ready);
  ctx.state.avatar.text.type("Технический директор", cx);
  const generate = byId(nodeOf(avatar.render(bot, ctx)), "bot-avatar-generate");
  generate.handlers.on_click({}, cx);
  generate.handlers.on_click({}, cx);
  await until(() => ctx.state.avatar.session.variants.length > 0 && !ctx.state.avatar.busy);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(agentCalls(m), 1);
  assert.equal(generateRuns(), 1);
});

// The owner's complaint (02.12): the block said "Picture 1", "Made for this bot
// (1/20): pick one", offered "Description from Orca" and a line about the limit.
const JUNK = [/Picture \d/, /Made for this bot/, /Description from Orca/, /Orca bot of that name/, /subscription's limit/, /Pictures you make show here/];
const noJunk = (t, where) => {
  for (const re of JUNK) assert.ok(!texts(t).some((x) => re.test(x)), `${where}: no ${re}`);
};

test("the block is the avatar, its variants and the buttons: no captions, no Orca chip, no limit line", async () => {
  const m = machine();
  const w = await opened(m);
  noJunk(w.draw(), "empty");
  assert.equal(byId(w.draw(), "bot-avatar-import"), null, "no Orca chip");
  await press(w, "bot-avatar-generate");
  noJunk(w.draw(), "one picture");
  writeFileSync(join(m.root, "made.png"), png(1024, 1024, [200, 60, 60]));
  await press(w, "bot-avatar-generate");
  await press(w, "bot-avatar-generate");
  noJunk(w.draw(), "three pictures");
  const generate = byId(w.draw(), "bot-avatar-generate");
  assert.ok(generate.calls.some((c) => c[0] === "tooltip"), "the limit is a hover hint on the button");
  await block.command(w.view.bot, w.view.ctx, "import-orca", w.cx);
  await idle(w.cx);
  noJunk(w.draw(), "after import-orca");
  assert.equal(w.view.ctx.state.avatar.error, null, "import-orca is no command of the block");
});

test("the variants row shows from two pictures up, the chosen one marked", async () => {
  const m = machine();
  const w = await opened(m);
  assert.equal(byId(w.draw(), "bot-avatar-variants"), null, "none: no row");
  await press(w, "bot-avatar-generate");
  assert.equal(byId(w.draw(), "bot-avatar-variants"), null, "one: it is the avatar already, no row");
  await press(w, "bot-avatar-generate");
  await press(w, "bot-avatar-generate");
  const row = byId(w.draw(), "bot-avatar-variants");
  assert.ok(row, "three: the row");
  for (const n of [1, 2, 3]) assert.ok(byId(row, `bot-avatar-pic-${n}`), `picture ${n} in the row`);
  const border = (n) => byId(w.draw(), `bot-avatar-pic-${n}`).calls.find((c) => c[0] === "border_color")?.[1]?.[0];
  assert.equal(border(3), "theme.accent", "the avatar is marked");
  assert.equal(border(1), "theme.background");
});

test("Undo shows only when there is something to go back to", async () => {
  const m = machine({ avatar: png(16, 16, [1, 2, 3]) });
  const w = await opened(m);
  assert.equal(byId(w.draw(), "bot-avatar-undo"), null, "a fresh card: nothing to undo");
  await press(w, "bot-avatar-generate");
  assert.ok(byId(w.draw(), "bot-avatar-undo"), "after a picture: Undo");
  await press(w, "bot-avatar-undo");
  assert.equal(byId(w.draw(), "bot-avatar-undo"), null, "back at the start: no Undo");
});
