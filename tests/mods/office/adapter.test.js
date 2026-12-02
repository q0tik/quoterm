// Quoterm's people, items and letters in the shapes Pixel Office's worker
// hands its editor (plugin src/protocol.ts: Office, Extras, Mail).
import { test } from "node:test";
import assert from "node:assert/strict";
import { deskKey, desks, extras, mail, partyOf, splitName, typeOf, MAIL_KEEP } from "../../../defaults/mods/office/lib/adapter.js";
import { people } from "../../../defaults/mods/office/lib/people.js";

const T0 = Date.UTC(2026, 11, 2, 9, 0, 0);
const term = (address, extra = {}) => ({ address, state: "live", ...extra });
const prog = (key) => ({ key, name: key, icon: null, tint: false, tile: null, color: null, shell: false, agent: true });
const agent = (address, status, extra = {}) => ({ address, status, app: "claude-code", program: prog("claude"), space: "s1", pane: `p-${address}`, since: T0, ...extra });

/** A bot (cto) with a worker (t2) that started a trainee (t3), and a plain agent (t4). */
function office() {
  const terminals = [term("t1", { labels: { bot: "cto", kind: "direct" }, name: "cto" }), term("t2", { parent: "t1", name: "fixer" }), term("t3", { parent: "t2", name: "probe" }), term("t4", { name: "release" })];
  const list = [agent("t1", "working"), agent("t2", "blocked", { app: "codex", program: prog("codex") }), agent("t3", "working", { app: "pi", program: prog("agent") }), agent("t4", "idle", { pane_name: "[QA] Release" })];
  const bots = [{ id: "cto", name: "[CTO] Kolyamba" }, { id: "cfo", name: "Money" }];
  const items = [{ id: "i1", title: "Release 1.4", status: "needs-you", agent: { address: "t4" } }, { id: "i2", title: "Fix", status: "in-progress", agent: { address: "t2" } }, { id: "i3", title: "Plan", status: "planned", agent: { address: "bot:cto#th1" } }];
  const everyone = people({ terminals, agents: list, activeSpace: "s1", bots, items });
  return { everyone, list, items };
}

test("splitName: a role in brackets is the plugin's role", () => {
  assert.deepEqual(splitName("[CTO] Kolyamba"), { role: "CTO", name: "Kolyamba" });
  assert.deepEqual(splitName("release"), { role: "", name: "release" });
  assert.deepEqual(splitName("[QA]"), { role: "QA", name: "QA" });
});

test("desks: every bot and plain agent is a desk; a bot that isn't running is idle with no sessions", () => {
  const { everyone, list } = office();
  const d = desks(everyone, list);
  assert.deepEqual(d.map((x) => x.key), ["cto", "cfo", "t4"], "bots by name (their ids, as Orca keys a bot by its folder), then agents");
  const cto = d.find((x) => x.key === "cto");
  assert.deepEqual(cto, { id: "cto", key: "cto", hostId: null, agents: ["claude"], name: "Kolyamba", role: "CTO", state: "working", since: T0, sessions: 2, failed: false });
  const cfo = d.find((x) => x.key === "cfo");
  assert.equal(cfo.state, "idle");
  assert.equal(cfo.sessions, 0);
  assert.deepEqual(cfo.agents, []);
  const qa = d.find((x) => x.key === "t4");
  assert.equal(qa.role, "QA");
  assert.equal(qa.name, "Release");
});

test("extras: a desk's workers with their trainees, and its items by the plugin's names", () => {
  const { everyone, list, items } = office();
  const e = extras(everyone, items, list, T0);
  assert.equal(e.source, "qc");
  assert.equal(e.at, T0);
  const cto = e.bots.cto;
  assert.equal(cto.botId, "cto");
  assert.deepEqual(cto.interns.map((i) => [i.id, i.agent, i.state, i.subagents.map((s) => s.id)]), [["t2", "codex", "blocked", ["t3"]]]);
  assert.deepEqual(cto.items.counts, { in_progress: 1, planned: 1 }, "the worker's item and the bot's own conversation's");
  assert.equal(cto.items.needsYou, 0);
  const qa = e.bots.t4;
  assert.deepEqual(qa.items, { counts: { needs_you: 1 }, needsYou: 1, needsYouTitles: ["Release 1.4"] });
  assert.deepEqual(qa.interns, []);
});

test("mail: newest first, typed by what a letter says of itself, ends placed in the office; live only when new and fresh", () => {
  const { everyone } = office();
  const letters = [
    { id: "m1", from: "t4", to: "owner", at: T0 },
    { id: "m2", from: "owner", to: "bot:cto#th1", at: T0 + 1000 },
    { id: "m3", from: "t2", to: "t4", at: T0 + 2000, reply: true },
    { id: "m4", from: "t3", to: "stranger", at: T0 + 3000 },
  ];
  const first = mail(letters, everyone, null, T0 + 4000);
  assert.deepEqual(first.mail.entries.map((e) => [e.id, e.type, e.live]), [["m4", "handoff", false], ["m3", "status", false], ["m2", "handoff", false], ["m1", "question", false]], "the first read flies nothing");
  assert.deepEqual(first.mail.entries.find((e) => e.id === "m2").to, { kind: "bot", key: "cto" });
  assert.deepEqual(first.mail.entries.find((e) => e.id === "m1").to, { kind: "owner", address: "owner" });
  assert.deepEqual(first.mail.entries.find((e) => e.id === "m3").from, { kind: "intern", key: "cto", workerId: "t2" });
  assert.deepEqual(first.mail.entries.find((e) => e.id === "m4").from, { kind: "intern", key: "cto", workerId: "t2" }, "a trainee's letter leaves from its worker's desk");
  assert.deepEqual(first.mail.entries.find((e) => e.id === "m4").to, { kind: "outside", address: "stranger" });
  const next = mail([...letters, { id: "m5", from: "t4", to: "t2", at: T0 + 5000 }, { id: "m6", from: "t4", to: "t2", at: T0 - 60000 }], everyone, first.seen, T0 + 6000);
  assert.deepEqual(next.mail.entries.filter((e) => e.live).map((e) => e.id), ["m5"], "a new letter flies; an old one seen late doesn't");
  assert.ok(!JSON.stringify(next).includes("text"));
});

test("mail: at most MAIL_KEEP letters, the newest", () => {
  const many = Array.from({ length: MAIL_KEEP + 7 }, (_, i) => ({ id: `m${i}`, from: "owner", to: "t4", at: T0 + i }));
  const r = mail(many, [], null, T0);
  assert.equal(r.mail.entries.length, MAIL_KEEP);
  assert.equal(r.mail.entries[0].id, `m${MAIL_KEEP + 6}`);
});

test("deskKey: no colon in a desk key, which the plugin splits a letter's end at", () => {
  assert.equal(deskKey("bot:cto"), "cto");
  assert.equal(deskKey("t4"), "t4");
  for (const d of desks(office().everyone, office().list)) assert.ok(!d.key.includes(":"), d.key);
});

test("an agent's kind as Orca names it: the program table's key, else what it reported", () => {
  const { everyone, list } = office();
  const e = extras(everyone, [], list, T0);
  assert.deepEqual(desks(everyone, list).find((d) => d.key === "cto").agents, ["claude"], "not claude-code");
  assert.equal(e.bots.cto.interns[0].agent, "codex");
  assert.equal(extras(everyone, [], list.map((a) => (a.address === "t2" ? { ...a, program: prog("agent") } : a)), T0).bots.cto.interns[0].agent, "codex", "an unlisted agent: its own report");
});

test("partyOf and typeOf", () => {
  assert.deepEqual(partyOf([], "mail"), { kind: "system", address: "mail" });
  assert.equal(typeOf({ to: "owner" }), "question");
  assert.equal(typeOf({ to: "owner", reply: true }), "status");
  assert.equal(typeOf({ to: "t1" }), "handoff");
});
