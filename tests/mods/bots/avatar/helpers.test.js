// QUOTERM: the helpers that run an image agent and keep a bot's avatar files,
// against fake `codex` and `agy` that count their calls.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FAKE, MOD, avatar, calls, generate, png, pngSize, scratch, world } from "./_util.js";
import { agyPrompt, codexPrompt } from "../../../../defaults/mods/bots/avatar/prompt.js";

const PROMPT = codexPrompt("Технический директор. pixel art");

test("codex: one run, Orca's flags, the prompt on stdin; a 512×512 PNG lands as avatars/1.png", () => {
  const w = world(png(1024, 1024));
  const r = generate(w, "codex", PROMPT);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.result.ok, true, r.stdout);
  assert.equal(calls(w), 1);
  assert.match(readFileSync(join(w.log, "args"), "utf8"), /^exec --json --skip-git-repo-check --ephemeral -s read-only -c model_reasoning_effort="low" -C \/.+\/run -\n$/);
  assert.equal(readFileSync(join(w.log, "prompt"), "utf8"), PROMPT, "the prompt goes in unchanged");
  assert.equal(r.result.n, 1);
  assert.equal(r.result.file, join(w.variants, "1.png"));
  assert.deepEqual(pngSize(readFileSync(r.result.file)), [512, 512]);
  assert.ok(r.result.preview.startsWith(`${w.previews}/1-`), r.result.preview);
  assert.deepEqual(readFileSync(r.result.preview), readFileSync(r.result.file));
});

test("codex: a wide picture is cropped square from the centre", () => {
  const w = world(png(1536, 1024));
  const r = generate(w, "codex", PROMPT);
  assert.equal(r.result.ok, true, r.stdout);
  assert.deepEqual(pngSize(readFileSync(r.result.file)), [512, 512]);
});

test("codex: the chosen account's CODEX_HOME, and Codex's copy of the image is removed after", () => {
  const w = world();
  const account = join(w.root, "accounts", "codex", "work");
  mkdirSync(account, { recursive: true });
  const r = generate(w, "codex", PROMPT, { account });
  assert.equal(r.result.ok, true, r.stdout);
  assert.equal(readFileSync(join(w.log, "codex_home"), "utf8"), account);
  assert.equal(existsSync(join(account, "generated_images", "0199-abc")), false);
});

test("codex: without an account the CLI's own login is left as it is", () => {
  const w = world();
  const r = generate(w, "codex", PROMPT, { env: { CODEX_HOME: join(w.home, "own") } });
  assert.equal(r.result.ok, true, r.stdout);
  assert.equal(readFileSync(join(w.log, "codex_home"), "utf8"), join(w.home, "own"));
  const plain = world();
  generate(plain, "codex", PROMPT);
  assert.equal(readFileSync(join(plain.log, "codex_home"), "utf8"), "<unset>");
});

test("each run is the next number; earlier pictures stay", () => {
  const w = world();
  assert.equal(generate(w, "codex", PROMPT).result.n, 1);
  assert.equal(generate(w, "codex", PROMPT).result.n, 2);
  assert.equal(generate(w, "codex", PROMPT).result.n, 3);
  assert.deepEqual(readdirSync(w.variants).sort(), ["1.png", "2.png", "3.png"]);
  assert.equal(calls(w), 3);
});

test("provider failures come back by kind, and nothing is saved", () => {
  for (const [mode, kind] of [["limit", "usage-limit"], ["signed-out", "signed-out"], ["no-image", "no-image"]]) {
    const w = world();
    const r = generate(w, "codex", PROMPT, { mode });
    assert.equal(r.result.ok, false, mode);
    assert.equal(r.result.error, kind, `${mode}: ${r.stdout}`);
    assert.equal(existsSync(w.variants), false, mode);
  }
});

test("a run past its deadline is stopped", () => {
  const w = world();
  const r = generate(w, "codex", PROMPT, { mode: "hang", env: { QUOTERM_AVATAR_DEADLINE_S: "1" } });
  assert.equal(r.result.error, "timed-out", r.stdout);
});

test("not installed says so, without running anything", () => {
  const w = world();
  const r = generate(w, "codex", PROMPT, { env: { QUOTERM_AVATAR_CODEX_BIN: "no-such-codex-here" } });
  assert.equal(r.result.error, "not-installed");
  assert.equal(calls(w), 0);
});

test("agy: one print-mode run with the prompt; the picture it says it saved becomes avatars/1.png", () => {
  const w = world(png(1024, 1024));
  const r = generate(w, "agy", agyPrompt("a cat"), { env: { QUOTERM_AVATAR_AGY_BIN: join(FAKE, "agy") } });
  assert.equal(r.result.ok, true, r.stdout + r.stderr);
  assert.equal(calls(w), 1);
  const args = readFileSync(join(w.log, "args"), "utf8");
  assert.ok(args.startsWith(`-p ${agyPrompt("a cat")} --output-format stream-json --print-timeout 240s --log-file `), args);
  assert.deepEqual(pngSize(readFileSync(r.result.file)), [512, 512]);
});

test("agy: the picture its image subagent saved in the conversation's folder (as agy 1.5 does)", () => {
  const w = world(png(1024, 1024));
  const r = generate(w, "agy", agyPrompt("a cat"), { env: { QUOTERM_AVATAR_AGY_BIN: join(FAKE, "agy") } });
  assert.equal(r.result.ok, true, r.stdout);
  assert.deepEqual(pngSize(readFileSync(r.result.file)), [512, 512]);
});

test("agy: a tool result that says where it saved the picture also works", () => {
  const w = world(png(1024, 1024));
  const r = generate(w, "agy", agyPrompt("a cat"), { mode: "saved-at", env: { QUOTERM_AVATAR_AGY_BIN: join(FAKE, "agy") } });
  assert.equal(r.result.ok, true, r.stdout);
});

test("agy: an older picture in the conversation's folder isn't this run's", () => {
  const w = world();
  const dir = join(w.home, ".gemini", "antigravity-cli", "brain", "old-1");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "old.png"), png(64, 64));
  const fake = join(w.root, "agy-old");
  writeFileSync(fake, `#!/bin/sh\necho call >>"$FAKE_LOG/calls"\necho '{"step_update":{"conversation_id":"old-1"}}'\n`, { mode: 0o755 });
  spawnSync("touch", ["-t", "202001010000", join(dir, "old.png")]);
  const r = generate(w, "agy", "x", { env: { QUOTERM_AVATAR_AGY_BIN: fake } });
  assert.equal(r.result.ok, false);
  assert.equal(r.result.error, "no-image");
});

test("agy without an image model on the plan: its own error kind, so the window can offer Codex", () => {
  const w = world();
  const r = generate(w, "agy", agyPrompt("a cat"), { mode: "no-model", env: { QUOTERM_AVATAR_AGY_BIN: join(FAKE, "agy") } });
  assert.equal(r.result.ok, false);
  assert.equal(r.result.error, "no-image-model", r.stdout);
});

test("agy: a picture outside its own folders isn't taken", () => {
  const w = world();
  const fake = join(w.root, "agy-elsewhere");
  writeFileSync(fake, `#!/bin/sh\necho call >>"$FAKE_LOG/calls"\nprintf '{"output":"Generated image is saved at %s."}\\n' "$FAKE_IMAGE"\n`, { mode: 0o755 });
  const r = generate(w, "agy", "x", { env: { QUOTERM_AVATAR_AGY_BIN: fake } });
  assert.equal(r.result.ok, false);
  assert.equal(r.result.error, "no-image");
});

test("the Python fallback crops and scales a PNG to 512×512", () => {
  const dir = scratch("py");
  const src = join(dir, "in.png");
  writeFileSync(src, png(300, 200));
  const out = join(dir, "out.png");
  const r = spawnSync("python3", [join(MOD, "helpers", "square-png.py"), src, out, "64"], { encoding: "utf8" });
  if (r.error?.code === "ENOENT") return;
  assert.equal(r.status, 0, r.stderr);
  const bytes = readFileSync(out);
  assert.deepEqual(pngSize(bytes), [64, 64]);
});

function botWith(avatarBytes) {
  const w = world();
  mkdirSync(w.variants, { recursive: true });
  if (avatarBytes) writeFileSync(join(w.bot, "avatar.png"), avatarBytes);
  return w;
}

test("use, then restore: the avatar set aside comes back", () => {
  const before = png(8, 8, [1, 2, 3]);
  const w = botWith(before);
  writeFileSync(join(w.variants, "1.png"), png(8, 8, [9, 9, 9]));
  assert.equal(avatar(["keep", w.bot]).status, 0);
  assert.equal(avatar(["use", w.bot, "1"]).status, 0);
  assert.deepEqual(readFileSync(join(w.bot, "avatar.png")), readFileSync(join(w.variants, "1.png")));
  assert.equal(avatar(["restore", w.bot]).status, 0);
  assert.deepEqual(readFileSync(join(w.bot, "avatar.png")), before);
});

test("restore with no avatar before removes the one made since", () => {
  const w = botWith(null);
  writeFileSync(join(w.variants, "1.png"), png(8, 8));
  avatar(["keep", w.bot]);
  avatar(["use", w.bot, "1"]);
  assert.ok(existsSync(join(w.bot, "avatar.png")));
  avatar(["restore", w.bot]);
  assert.equal(existsSync(join(w.bot, "avatar.png")), false);
});

test("list: the pictures in order with previews, and which one the avatar is", () => {
  const w = botWith(null);
  writeFileSync(join(w.variants, "2.png"), png(8, 8, [2, 2, 2]));
  writeFileSync(join(w.variants, "10.png"), png(8, 8, [10, 10, 10]));
  writeFileSync(join(w.bot, "avatar.png"), png(8, 8, [2, 2, 2]));
  const { lines } = avatar(["list", w.bot, w.previews]);
  assert.deepEqual(lines.map((l) => l.n ?? "avatar"), [2, 10, "avatar"]);
  assert.equal(lines[2].matches, 2);
  for (const l of lines) assert.ok(existsSync(l.preview ?? l.avatar), JSON.stringify(l));
});

test("use refuses anything but a picture number", () => {
  const w = botWith(null);
  assert.notEqual(avatar(["use", w.bot, "../../x"]).status, 0);
  assert.notEqual(avatar(["use", "relative", "1"]).status, 0);
});

test("import takes a PNG as the avatar, nothing else", () => {
  const w = botWith(null);
  const src = join(w.root, "orca.png");
  writeFileSync(src, png(16, 16));
  assert.equal(avatar(["import", w.bot, src]).status, 0);
  assert.deepEqual(readFileSync(join(w.bot, "avatar.png")), readFileSync(src));
  writeFileSync(src, "not a png");
  assert.notEqual(avatar(["import", w.bot, src]).status, 0);
});

test("unset empties New bot's draft (and its previews), and refuses any other folder", () => {
  const w = world();
  const draft = join(w.root, "app", "data", "bots", "new-bot-avatar");
  const previews = join(w.root, "app", "data", "bots", "avatar-preview", "f-draft");
  mkdirSync(join(draft, "avatars"), { recursive: true });
  mkdirSync(previews, { recursive: true });
  writeFileSync(join(draft, "avatar.png"), png(8, 8));
  writeFileSync(join(draft, "avatar.txt"), "x\n");
  writeFileSync(join(draft, "avatars", "1.png"), png(8, 8));
  writeFileSync(join(draft, "avatars", ".before-none"), "");
  writeFileSync(join(previews, "1-1.png"), png(8, 8));
  assert.equal(avatar(["unset", draft, previews]).status, 0);
  assert.equal(existsSync(draft), false, "a closed form's pictures were for another bot");
  assert.equal(existsSync(previews), false);
  mkdirSync(join(w.bot, "avatars"), { recursive: true });
  writeFileSync(join(w.bot, "avatar.png"), png(8, 8));
  writeFileSync(join(w.bot, "avatars", "1.png"), png(8, 8));
  assert.notEqual(avatar(["unset", w.bot]).status, 0);
  assert.ok(existsSync(join(w.bot, "avatar.png")) && existsSync(join(w.bot, "avatars", "1.png")), "a bot's own pictures are never touched");
});

test("adopt moves the draft's avatar and pictures into the new bot's folder and removes the draft", () => {
  const w = world();
  const draft = join(w.root, "app", "data", "bots", "new-bot-avatar");
  const previews = join(w.root, "app", "data", "bots", "avatar-preview", "f-draft");
  mkdirSync(join(draft, "avatars"), { recursive: true });
  mkdirSync(previews, { recursive: true });
  const one = png(8, 8, [1, 1, 1]);
  const two = png(8, 8, [2, 2, 2]);
  writeFileSync(join(draft, "avatars", "1.png"), one);
  writeFileSync(join(draft, "avatars", "1.txt"), "first\n");
  writeFileSync(join(draft, "avatars", "2.png"), two);
  writeFileSync(join(draft, "avatars", ".before-none"), "");
  writeFileSync(join(draft, "avatar.png"), two);
  mkdirSync(join(w.bot, "avatars"), { recursive: true });
  assert.equal(avatar(["adopt", draft, w.bot, previews]).status, 0);
  assert.deepEqual(readFileSync(join(w.bot, "avatar.png")), two);
  assert.deepEqual(readFileSync(join(w.bot, "avatars", "1.png")), one);
  assert.equal(readFileSync(join(w.bot, "avatars", "1.txt"), "utf8"), "first\n");
  assert.deepEqual(readdirSync(join(w.bot, "avatars")).sort(), ["1.png", "1.txt", "2.png"], "no Undo marker comes along");
  assert.equal(existsSync(draft), false);
  assert.equal(existsSync(previews), false);
  assert.notEqual(avatar(["adopt", w.bot, draft]).status, 0, "only from the draft folder");
});
