// QUOTERM: the avatar window with its real helpers and fake `codex` / `agy`
// on PATH that count their calls: nothing runs an agent until Generate is
// pressed, each press makes one picture, and Undo puts the avatar back.
import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FAKE, MOD, png, pngSize, scratch } from "./_util.js";
import { byId, command, fakeCx, host, images, nodeOf, resetHost, settle, texts } from "./stubs/host.mjs";
import { codexPrompt } from "../../../defaults/mods/bot-avatar/lib/prompt.js";

const { default: BotAvatar } = await import("../../../defaults/mods/bot-avatar/main.js");

/** A scratch machine: HOME, the app's folder with the mod in it, a bot, and the fakes' log. */
function machine({ avatar = null, mode = null } = {}) {
  resetHost();
  localStorage.clear();
  const root = scratch("m");
  const home = join(root, "home");
  const app = join(root, "app");
  const log = join(root, "log");
  for (const d of [home, join(app, "mods"), log]) mkdirSync(d, { recursive: true });
  symlinkSync(MOD, join(app, "mods", "bot-avatar"));
  const picture = join(root, "made.png");
  writeFileSync(picture, png(1024, 1024));
  const bot = join(home, ".config", "herdr-core", "bots", "cto");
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

async function opened(m) {
  const view = new BotAvatar();
  const cx = fakeCx();
  view.init(host.props, cx);
  await settle(cx);
  return { view, cx, draw: () => nodeOf(view.render(cx)) };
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
  await settle(w.cx);
}

test("opening, drawing and choosing things runs no agent: only Generate does", async () => {
  const m = machine();
  const w = await opened(m);
  w.draw();
  await press(w, "ba-pixel-art");
  await press(w, "ba-provider-agy");
  await press(w, "ba-provider-codex");
  await press(w, "ba-account-codex");
  w.draw();
  assert.equal(agentCalls(m), 0, "no codex or agy run");
  assert.equal(generateRuns(), 0, "the generate helper never started");
  assert.ok(texts(w.draw()).includes("Generate"));
  await press(w, "ba-generate");
  assert.equal(agentCalls(m), 1, "one press, one run");
  assert.equal(generateRuns(), 1);
});

test("Generate saves a 512×512 avatar.png in the bot's folder, made from Orca's prompt", async () => {
  const m = machine();
  const w = await opened(m);
  await press(w, "ba-generate");
  assert.equal(readFileSync(join(m.log, "prompt"), "utf8"), codexPrompt("Технический директор. pixel art"));
  assert.deepEqual(pngSize(readFileSync(join(m.bot, "avatar.png"))), [512, 512]);
  assert.deepEqual(readFileSync(join(m.bot, "avatar.png")), readFileSync(join(m.bot, "avatars", "1.png")));
  const shown = images(w.draw());
  assert.ok(shown.length >= 2 && shown.every((p) => p.startsWith("data/bot-avatar/preview/cto/")), JSON.stringify(shown));
});

test("Another variant adds a picture to the strip; Undo brings the earlier avatar back, then the original", async () => {
  const original = png(16, 16, [1, 2, 3]);
  const m = machine({ avatar: original });
  const w = await opened(m);
  await press(w, "ba-generate");
  const first = readFileSync(join(m.bot, "avatar.png"));
  assert.ok(texts(w.draw()).includes("Another variant"));
  writeFileSync(join(m.root, "made.png"), png(1024, 1024, [200, 60, 60]));
  await press(w, "ba-generate");
  assert.equal(agentCalls(m), 2);
  assert.ok(byId(w.draw(), "ba-pic-1") && byId(w.draw(), "ba-pic-2"), "both pictures in the strip");
  assert.deepEqual(readFileSync(join(m.bot, "avatar.png")), readFileSync(join(m.bot, "avatars", "2.png")));
  assert.notDeepEqual(readFileSync(join(m.bot, "avatar.png")), first);

  await press(w, "ba-undo");
  assert.deepEqual(readFileSync(join(m.bot, "avatar.png")), first, "undo: the first picture again");
  await press(w, "ba-undo");
  assert.deepEqual(readFileSync(join(m.bot, "avatar.png")), original, "undo again: the avatar it had");
  assert.ok(byId(w.draw(), "ba-pic-2"), "the strip keeps the pictures");
  assert.equal(agentCalls(m), 2, "undo runs nothing");
});

test("a picture from the strip can be chosen, and the choice undone", async () => {
  const m = machine();
  const w = await opened(m);
  await press(w, "ba-generate");
  await press(w, "ba-generate");
  await press(w, "ba-pic-1");
  assert.deepEqual(readFileSync(join(m.bot, "avatar.png")), readFileSync(join(m.bot, "avatars", "1.png")));
  await press(w, "ba-undo");
  assert.deepEqual(readFileSync(join(m.bot, "avatar.png")), readFileSync(join(m.bot, "avatars", "2.png")));
});

test("a reopened window finds the pictures and which one is the avatar", async () => {
  const m = machine();
  const w = await opened(m);
  await press(w, "ba-generate");
  writeFileSync(join(m.root, "made.png"), png(1024, 1024, [200, 60, 60]));
  await press(w, "ba-generate");
  await press(w, "ba-pic-1");
  const again = await opened(m);
  assert.deepEqual(again.view.session.variants.map((v) => v.n), [1, 2]);
  assert.equal(again.view.session.current, 1);
});

test("agy on a plan without images: a plain error and Codex offered; nothing saved", async () => {
  const m = machine({ mode: "no-model" });
  const w = await opened(m);
  await press(w, "ba-provider-agy");
  await press(w, "ba-generate");
  const said = texts(w.draw()).join(" ");
  assert.match(said, /Google plan has no image model/);
  assert.ok(byId(w.draw(), "ba-other"), "a button for Codex");
  assert.equal(existsSync(join(m.bot, "avatar.png")), false);
  await press(w, "ba-other");
  assert.equal(w.view.provider, "codex");
});

test("a used-up limit says so and keeps the avatar", async () => {
  const original = png(16, 16, [1, 2, 3]);
  const m = machine({ avatar: original, mode: "limit" });
  const w = await opened(m);
  await press(w, "ba-generate");
  assert.match(texts(w.draw()).join(" "), /limit is used up/);
  assert.deepEqual(readFileSync(join(m.bot, "avatar.png")), original);
});

test("the Codex account chosen in Settings → Accounts is the one that draws", async () => {
  const m = machine();
  const work = join(m.root, "accounts", "codex", "work");
  mkdirSync(work, { recursive: true });
  host.shared["quoterm.accounts"] = { version: 1, accounts: [{ id: "codex-work", provider: "codex", name: "Work", configDir: work }], defaults: {} };
  const w = await opened(m);
  await press(w, "ba-account-codex-work");
  await press(w, "ba-generate");
  assert.equal(readFileSync(join(m.log, "codex_home"), "utf8"), work);
});

test("mod commands do what the buttons do: generate, undo", async () => {
  const m = machine();
  const w = await opened(m);
  await command("generate");
  await until(() => w.view.session.current === 1);
  assert.equal(agentCalls(m), 1);
  await command("undo");
  await until(() => !existsSync(join(m.bot, "avatar.png")));
  assert.equal(existsSync(join(m.bot, "avatar.png")), false);
});
