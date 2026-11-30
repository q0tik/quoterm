// stubs/core.mjs answers as herdr-core's bots will (§11.3, §11.5): the shapes
// the A1, A2 and P streams build on before the core has them.
import "./stubs/hooks.mjs";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { host, resetHost } from "./stubs/host.mjs";
import { BOTS, DIGEST, MAIL_TASK, ROUTINES, fakeHc, refusalOf, withBots } from "./stubs/core.mjs";

const { hc } = await import("herdr");

beforeEach(() => {
  resetHost();
  host.hc = fakeHc;
  fakeHc.calls.length = 0;
  withBots(null);
});

const json = async (args) => JSON.parse((await hc(args)).stdout);

test("hc bots --json: the plan's bot, with its four kinds of conversation", async () => {
  const v = await json(["bots", "--json"]);
  assert.deepEqual(v, BOTS);
  const cto = v.bots[0];
  assert.equal(cto.id, "cto");
  assert.deepEqual(cto.conversations.map((c) => c.kind), ["direct", "task", "routine", "ask"]);
  assert.deepEqual(cto.conversations.map((c) => c.address), ["bot:cto#th7", "bot:cto#th13", "bot:cto#th20", "bot:cto#th30"]);
  assert.deepEqual(fakeHc.calls, [["bots", "--json"]]);
});

test("hc bots show: one bot with its routines; an unknown one is not_found", async () => {
  const v = await json(["bots", "show", "cto", "--json"]);
  assert.equal(v.id, "cto");
  assert.deepEqual(v.routines.map((r) => r.name), ["weekly-audit"]);
  assert.deepEqual(refusalOf(await hc(["bots", "show", "nobody", "--json"])), { code: 1, kind: "not_found" });
});

test("withBots answers with other bots, and puts the fixture back", async () => {
  withBots([{ ...BOTS.bots[0], id: "qa", name: "QA" }]);
  assert.deepEqual((await json(["bots", "--json"])).bots.map((b) => b.id), ["qa"]);
  withBots(null);
  assert.deepEqual((await json(["bots", "--json"])).bots.map((b) => b.id), ["cto"]);
});

test("mail, routines and the digest in the plan's shapes", async () => {
  const mail = await json(["mail", "ls", "--thread", "th13", "--json"]);
  assert.deepEqual(mail, MAIL_TASK);
  assert.equal(mail.messages[0].typing_ms, 1796100000500);
  assert.deepEqual(mail.threads[0].terminals, ["t21"]);
  assert.equal(mail.messages[1].item, "i13");
  assert.deepEqual(await json(["routines", "--json"]), ROUTINES);
  assert.deepEqual(await json(["routines", "run", "cto/weekly-audit", "--json"]), { routine: "cto/weekly-audit", message: "m91", thread: "th20" });
  assert.deepEqual(await json(["mail", "digest", "--json"]), DIGEST);
});

test("mail to a bot without a conversation is refused (no_conversation); with --in or --new it goes", async () => {
  assert.deepEqual(refusalOf(await hc(["mail", "send", "bot:cto", "hi"])), { code: 1, kind: "no_conversation" });
  assert.equal((await hc(["mail", "send", "bot:cto", "hi", "--in", "th13"])).code, 0);
  assert.equal((await hc(["mail", "send", "bot:cto", "hi", "--new"])).code, 0);
});
