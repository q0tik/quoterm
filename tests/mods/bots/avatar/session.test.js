// QUOTERM: where a bot's avatar is saved, and the strip of its pictures with Undo.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_VARIANTS, avatarFile, botFolder, botsRoot, configHome, isBotId, previewDir, previewKey, relativeToApp, variantFile, variantsDir,
} from "../../../../defaults/mods/bots/avatar/paths.js";
import { BEFORE, added, canUndo, chosen, dropped, effect, nextNumber, opened, undone } from "../../../../defaults/mods/bots/avatar/session.js";

test("a bot's avatar goes in its folder under the core's config (bots plan §11.1)", () => {
  const config = configHome("", "/home/pat");
  assert.equal(config, "/home/pat/.config");
  assert.equal(configHome("/xdg/", "/home/pat"), "/xdg");
  assert.equal(configHome("relative", "/home/pat"), "/home/pat/.config");
  assert.equal(botsRoot(config), "/home/pat/.config/quoterm-core/bots");
  const folder = botFolder({ config, id: "cto" });
  assert.equal(folder, "/home/pat/.config/quoterm-core/bots/cto");
  assert.equal(avatarFile(folder), "/home/pat/.config/quoterm-core/bots/cto/avatar.png");
  assert.equal(variantsDir(folder), "/home/pat/.config/quoterm-core/bots/cto/avatars");
  assert.equal(variantFile(folder, 3), "/home/pat/.config/quoterm-core/bots/cto/avatars/3.png");
});

test("a core from before the rename (`hc …`) keeps its bots in herdr-core; the renamed one (`qc …`) in quoterm-core", () => {
  assert.equal(botsRoot("/c", "hc 0.1.22-qt.6\n"), "/c/herdr-core/bots");
  assert.equal(botsRoot("/c", "qc 0.1.22-qt.7"), "/c/quoterm-core/bots");
  assert.equal(botsRoot("/c", ""), "/c/quoterm-core/bots", "unknown: the renamed core's");
  assert.equal(botFolder({ config: "/c", id: "cto", version: "hc 0.1.22" }), "/c/herdr-core/bots/cto");
});

test("a folder handed over wins: the bot folder can move without touching the rest", () => {
  assert.equal(botFolder({ folder: "/x/bots/cto/", config: "/c", id: "cto" }), "/x/bots/cto");
  assert.equal(botFolder({ folder: "relative/cto", config: "/c", id: "cto" }), "/c/quoterm-core/bots/cto");
});

test("only a plan id names a folder: nothing outside the bots root", () => {
  for (const bad of ["../x", "a/b", "CTO", "", null, "-a", "a".repeat(33)]) {
    assert.equal(isBotId(bad), false, String(bad));
    assert.equal(botFolder({ config: "/c", id: bad }), null);
  }
  assert.equal(isBotId("bot-2"), true);
  assert.equal(isBotId("a".repeat(32)), true, "§11.1: up to 32");
});

test("previews live in the app's folder, where images can be shown from", () => {
  assert.equal(previewDir("/app", "cto"), "/app/data/bots/avatar-preview/cto");
  assert.equal(previewKey("cto", "/x"), "cto");
  assert.equal(previewKey(null, "/x/bots/My Bot"), "f-x-bots-My-Bot");
  assert.equal(relativeToApp("/app/", "/app/data/bots/avatar-preview/cto/1-5.png"), "data/bots/avatar-preview/cto/1-5.png");
  assert.equal(relativeToApp("/app", "/elsewhere/1.png"), null);
});

const pic = (n) => ({ n, file: `/b/avatars/${n}.png`, preview: `/app/p/${n}.png` });

test("opening: the strip is the pictures on disk, the avatar the one it matches", () => {
  assert.deepEqual(opened([pic(2), pic(1)], 2), { variants: [pic(1), pic(2)], current: 2, history: [] });
  assert.equal(opened([pic(1)], null).current, BEFORE);
  assert.equal(opened([pic(1)], 7).current, BEFORE);
  assert.equal(canUndo(opened([pic(1)], 1)), false);
});

test("another variant joins the strip and becomes the avatar", () => {
  let s = opened([], null);
  assert.equal(nextNumber(s), 1);
  s = added(s, pic(1));
  s = added(s, pic(nextNumber(s)));
  assert.deepEqual(s.variants.map((v) => v.n), [1, 2]);
  assert.equal(s.current, 2);
  assert.equal(nextNumber(s), 3);
});

test("undo puts back the avatar before, one change at a time, down to the one it opened with", () => {
  let s = added(added(opened([], null), pic(1)), pic(2));
  s = undone(s);
  assert.equal(s.current, 1);
  assert.deepEqual(s.variants.map((v) => v.n), [1, 2], "the strip keeps every picture");
  s = undone(s);
  assert.equal(s.current, BEFORE);
  assert.equal(canUndo(s), false);
  assert.equal(undone(s), s);
});

test("choosing from the strip is undone too", () => {
  let s = added(added(opened([], null), pic(1)), pic(2));
  s = chosen(s, 1);
  assert.equal(s.current, 1);
  assert.equal(undone(s).current, 2);
  assert.equal(chosen(s, 1), s, "the avatar already");
  assert.equal(chosen(s, 9), s, "not in the strip");
});

test("the strip keeps 20: the oldest goes, never the avatar", () => {
  let s = opened([], null);
  for (let n = 1; n <= MAX_VARIANTS; n += 1) s = added(s, pic(n));
  s = chosen(s, 1);
  assert.equal(dropped(s).length, 0);
  s = added(s, pic(21));
  assert.equal(s.variants.length, MAX_VARIANTS);
  assert.deepEqual(s.variants.slice(0, 2).map((v) => v.n), [1, 3], "2 went; 1 was the avatar before");
  assert.ok(!s.history.includes(2), "undo never lands on a picture that is gone");
});

test("what the avatar file needs after each change", () => {
  const a = added(opened([], null), pic(1));
  assert.deepEqual(effect(opened([], null), a), { use: 1 });
  assert.deepEqual(effect(a, undone(a)), { restore: true });
  assert.equal(effect(a, a), null);
});
