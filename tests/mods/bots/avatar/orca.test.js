// QUOTERM: what a bot made in Orca brings: the description its avatar was made
// from (only `generatedAvatarDescriptions`, read only) and its picture; and the
// messages a failed run shows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { scratch } from "./_util.js";
import { descriptionFrom, descriptionQuery, orcaBot, orcaBotsDir, orcaStateDb } from "../../../../defaults/mods/bots/avatar/orca.js";
import { accountHome, accountsFor, failureText, pickAccount } from "../../../../defaults/mods/bots/avatar/providers.js";

const BOT = '{"id":"09194cc0-2e2e-4d37-a3f5-48961e663416","name":"[CTO] Колямба","avatar":"upload:4dc820eb6aeb3c2b","agent":"claude"}';

test("Orca's places: its bots and its profile state, per platform", () => {
  assert.equal(orcaBotsDir("/home/pat"), "/home/pat/.orca/bots");
  assert.equal(orcaStateDb("/Users/pat", "macos"), "/Users/pat/Library/Application Support/orca/profiles/local-default/profile-state.db");
  assert.equal(orcaStateDb("/home/pat", "linux"), "/home/pat/.config/orca/profiles/local-default/profile-state.db");
});

test("bot.json: id, name and avatar; anything odd is refused", () => {
  assert.deepEqual(orcaBot(BOT), { id: "09194cc0-2e2e-4d37-a3f5-48961e663416", name: "[CTO] Колямба", avatar: "upload:4dc820eb6aeb3c2b" });
  assert.equal(orcaBot("not json"), null);
  assert.equal(orcaBot('{"id":"x\'; drop table t; --"}'), null);
  assert.equal(orcaBot('{"id":"a","avatar":"upload:x\'y"}').avatar, null);
});

function profile(entries) {
  const dir = scratch("orca");
  const db = join(dir, "profile-state.db");
  const payload = JSON.stringify({ theme: "dark", generatedAvatarDescriptions: entries }).replaceAll("'", "''");
  const r = spawnSync("sqlite3", [db, `create table profile_state_documents (domain text primary key, payload text); insert into profile_state_documents values ('settings', '${payload}'), ('bots', '{}');`], { encoding: "utf8" });
  return r.error?.code === "ENOENT" ? null : db;
}

const ask = (db, bot) => descriptionFrom(spawnSync("sqlite3", ["-readonly", "-json", db, descriptionQuery(bot)], { encoding: "utf8" }).stdout);

test("the description of the bot's own avatar, read only from generatedAvatarDescriptions", (t) => {
  const bot = orcaBot(BOT);
  const db = profile({
    [`local|${bot.id}|upload:0000older`]: "an older picture",
    [`local|${bot.id}|${bot.avatar}`]: "Технический директор. Очень уверенный в себе, скуфоватый. pixel art",
    "local|someone-else|upload:1": "not this bot",
  });
  if (!db) return t.skip("no sqlite3 here");
  assert.equal(ask(db, bot), "Технический директор. Очень уверенный в себе, скуфоватый. pixel art");
  assert.equal(ask(db, { ...bot, avatar: "upload:gone" }), "an older picture", "another picture of the same bot");
  assert.equal(ask(db, { ...bot, id: "nobody" }), null);
});

test("no description: null, not an error", () => {
  assert.equal(descriptionFrom(""), null);
  assert.equal(descriptionFrom("[]"), null);
  assert.equal(descriptionFrom('[{"value":"  "}]'), null);
  assert.equal(descriptionQuery({ id: "../x" }), null);
});

test("Codex draws on the accounts from Settings → Accounts; agy on its own sign-in", () => {
  const shared = { version: 1, accounts: [{ id: "codex-work", provider: "codex", name: "Work", configDir: "/a/work" }, { id: "claude-x", provider: "claude", name: "X", configDir: "/a/x" }], defaults: {} };
  const codex = accountsFor("codex", shared);
  assert.deepEqual(codex.map((a) => a.id), ["codex", "codex-work"]);
  assert.equal(accountHome(codex[0], "/home/pat"), null, "the CLI's own login: its environment decides");
  assert.equal(accountHome(codex[1], "/home/pat"), "/a/work");
  assert.equal(pickAccount(codex, "gone").id, "codex");
  assert.deepEqual(accountsFor("agy", shared).map((a) => a.id), ["agy"]);
});

test("each failure has its own words; the plan without images offers Codex", () => {
  assert.deepEqual(failureText({ error: "no-image-model" }, "agy"), { text: "Your Google plan has no image model, so Antigravity can't draw here. Try ChatGPT (Codex).", other: "codex" });
  assert.match(failureText({ error: "signed-out" }, "codex").text, /Settings → Accounts/);
  assert.match(failureText({ error: "usage-limit" }, "codex").text, /limit is used up/);
  assert.match(failureText({ error: "failed", detail: "boom" }, "codex").text, /boom/);
  assert.equal(failureText({ error: "timed-out" }, "codex").other, "agy");
});
