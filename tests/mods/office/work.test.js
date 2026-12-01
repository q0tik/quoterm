// What the office tells about work (PR A of the Pixel Office parity): roles
// and pinned desks, workers and their trainees, the letter log and legend,
// the card over someone, and the look the person picks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { people, endpoint, describe } from "../../../defaults/mods/office/lib/model.js";
import { PINS, ZONE_ROLES, cleanPins, parseDesk, pin, plan, roleOf, swap, unpin } from "../../../defaults/mods/office/lib/seating.js";
import { layout } from "../../../defaults/mods/office/lib/scene.js";
import { LEGEND, LOG_MAX, endName, logRows } from "../../../defaults/mods/office/lib/maillog.js";
import { cardOf, loadBot, needsYou } from "../../../defaults/mods/office/lib/card.js";
import { LOOK_OPTIONS, applyLooks, cleanLook, lookOf } from "../../../defaults/mods/office/lib/looks.js";
import { defaultLook, figure } from "../../../defaults/mods/office/art/looks.js";
import { SPRITES } from "../../../defaults/mods/office/art/sprites.js";

const T = (address, extra = {}) => ({ address, state: "live", status: "idle", program: { agent: true, name: "Claude Code" }, labels: {}, ...extra });
const A = (address, extra = {}) => ({ address, pane: `p-${address}`, space: "s1", space_name: "quoterm", tab_name: address, status: "idle", since: null, ...extra });
const P = (key, extra = {}) => ({ key, kind: "agent", name: key, role: null, kids: [], zone: "desk", ...extra });

test("roles: \"[QA] Vera\" is QA; the QA zone is Pixel Office's", () => {
  assert.equal(roleOf("[QA] Vera"), "QA");
  assert.equal(roleOf("  [qa]x"), "QA");
  assert.equal(roleOf("Vera"), null);
  assert.deepEqual(ZONE_ROLES, ["QA"]);
});

test("seating: a role sits in its zone; everyone keeps theirs; a pin wins and keeps its desk free while away", () => {
  const a = P("a"), b = P("b"), qa = P("qa", { role: "QA" }), cto = P("cto", { role: "CTO" });
  const first = plan([a, b, qa, cto]);
  assert.deepEqual([...first.seats], [["a", "d0"], ["b", "d1"], ["qa", "QA-0"], ["cto", "d2"]], "a role without a zone sits with everyone");
  assert.deepEqual(first.desks.map((d) => d.id), ["d0", "d1", "d2", "QA-0"], "the zone's desks after the common ones");
  // b leaves, c comes: c takes b's desk; a keeps its own.
  const c = P("c");
  const second = plan([a, c, qa], first.seats);
  assert.equal(second.seats.get("a"), "d0");
  assert.equal(second.seats.get("c"), "d1");
  // Pinned: c to d5; b pinned to d1 while away keeps d1 free.
  const pins = { c: "d5", b: "d1" };
  const third = plan([a, c], second.seats, pins);
  assert.equal(third.seats.get("c"), "d5");
  assert.ok(![...third.seats.values()].includes("d1"), "b's pinned desk waits for b");
  assert.ok(third.desks.some((d) => d.id === "d1") && third.desks.some((d) => d.id === "d5"), "empty desks stand between");
  // Old seats (numbers) still count.
  assert.equal(plan([a], new Map([["a", 3]])).seats.get("a"), "d3");
  // Someone whose role changed moves to the zone.
  assert.equal(plan([{ ...a, role: "QA" }], first.seats).seats.get("a"), "QA-0");
});

test("pins: pin where one sits, unpin, swap two (both stay), junk dropped", () => {
  const seats = new Map([["a", "d0"], ["b", "QA-1"]]);
  assert.deepEqual(pin({}, "a", seats), { a: "d0" });
  assert.deepEqual(unpin({ a: "d0", b: "d1" }, "a"), { b: "d1" });
  assert.deepEqual(swap({}, "a", "b", seats), { a: "QA-1", b: "d0" });
  assert.deepEqual(swap({}, "a", "a", seats), {});
  assert.deepEqual(cleanPins({ a: "d1", b: "nope", c: 3, d: null }), { a: "d1" });
  assert.deepEqual(parseDesk("QA-12"), { zone: "QA", n: 12 });
  assert.equal(PINS, "quoterm.office.pins");
});

test("the band: a zone's name over its first desk; a worker's plate says where it works", () => {
  const everyone = [P("a"), P("w", { kind: "worker", name: "claude", label: "quoterm", boss: "a" }), P("qa", { role: "QA", name: "[QA] Vera" })];
  const s = layout(everyone, plan(everyone), { width: 900 });
  const zone = s.nodes.find((n) => n.kind === "zone");
  assert.equal(zone.text, "QA");
  const qaDesk = s.desks.find((d) => d.zone === "QA");
  assert.equal(zone.x, qaDesk.x + 2);
  assert.equal(s.nodes.find((n) => n.id === "name-w").text, "quoterm");
  assert.equal(s.nodes.find((n) => n.id === "name-w").worker, true);
});

test("workers: an agent's agents are workers at desks with their space; theirs are trainees; they come and go with their boss", () => {
  const terminals = [
    T("t1", { status: "working" }),
    T("t2", { parent: "t1", status: "working", name: "fix-login" }),
    T("t3", { parent: "t2", status: "working", name: "sub" }),
    T("t4", { parent: "t1", status: "blocked", name: "docs" }),
    T("t9", { status: "idle" }),
  ];
  const agents = [A("t1", { status: "working" }), A("t2", { space: "s2", space_name: "auth", status: "working" }), A("t9", { space: "s3", status: "idle" })];
  const list = people({ terminals, agents, activeSpace: "s1" });
  assert.deepEqual(list.map((x) => [x.key, x.kind]), [["t1", "agent"], ["t2", "worker"], ["t4", "worker"]], "t9 is in another space; t3 is a trainee");
  const by = Object.fromEntries(list.map((x) => [x.key, x]));
  assert.equal(by.t1.team, 2);
  assert.equal(by.t2.label, "auth", "a worker's plate: its space");
  assert.equal(by.t4.label, "docs", "no space: its name");
  assert.deepEqual(by.t2.kids.map((k) => k.address), ["t3"]);
  assert.equal(by.t4.zone, "queue", "a blocked worker waits for the person itself");
  assert.deepEqual(endpoint(list, "t2"), { kind: "person", key: "t2" }, "a worker's letter flies from the worker");
  assert.deepEqual(endpoint(list, "t3"), { kind: "person", key: "t2" }, "a trainee's from its worker");
  assert.match(describe(by.t1, "quoterm", Date.now()), /2 workers/);
  assert.match(describe(by.t2, null, Date.now()), /fix-login \(auth\)/);
  // The finished go: t2's terminal ends, so does it in the office.
  const after = people({ terminals: terminals.map((t) => (t.address === "t2" ? { ...t, state: "exited" } : t)), agents, activeSpace: "s1" });
  assert.ok(!after.some((x) => x.key === "t2"));
  // Bots only: plain agents and their workers go.
  assert.deepEqual(people({ terminals, agents, activeSpace: "s1", prefs: { who: "bots" } }), []);
});

test("the letter log: who to whom and when, newest first, never the text; the legend's pictures exist", () => {
  const now = Date.UTC(2026, 11, 1, 12, 0, 0);
  const everyone = [P("bot:cto", { kind: "bot", bot: "cto", name: "[CTO] Kolyamba", address: "t1" }), P("t2", { kind: "worker", name: "claude", label: "auth", address: "t2", boss: "bot:cto" })];
  const letters = [
    { id: "m1", from: "owner", to: "bot:cto#th1", at: now - 120000, text: "secret" },
    { id: "m2", from: "t2", to: "owner", at: now - 1000 },
    { id: "m3", from: "mail", to: "owner", at: now - 5000 },
    { id: "m4", from: "bot:qa", to: "t9", at: now - 60000 },
  ];
  const rows = logRows(letters, everyone, now);
  assert.deepEqual(rows.map((r) => [r.id, r.from, r.to]), [
    ["m2", "claude (auth)", "You"],
    ["m3", "Quoterm", "You"],
    ["m4", "qa", "t9"],
    ["m1", "You", "[CTO] Kolyamba"],
  ]);
  assert.ok(rows.every((r) => !("text" in r)), "never what they say");
  assert.match(rows[0].when, /^\d\d:\d\d · 1s ago$/);
  assert.equal(logRows(Array.from({ length: 60 }, (_, i) => ({ id: `x${i}`, from: "a", to: "b", at: i })), [], now).length, LOG_MAX);
  assert.equal(endName([], "owner"), "You");
  for (const l of LEGEND) if (l.sprite) assert.ok(SPRITES[l.sprite], l.sprite);
  assert.ok(LEGEND.length >= 8);
});

test("the card: status and for how long, space, workers, trainees, what waits for the person", () => {
  const now = 1_000_000;
  const boss = P("bot:cto", { kind: "bot", bot: "cto", name: "CTO", address: "t1", status: "working", since: now - 125000, kids: [] });
  const w = P("t2", { kind: "worker", name: "claude", label: "auth", boss: "bot:cto", address: "t2", status: "blocked", kids: [{ address: "t3" }] });
  const items = [{ id: "i1", status: "needs-you", title: "Pick a name\nlong text", agent: { address: "t3" } }, { id: "i2", status: "needs-you", agent: { address: "bot:cto#th4" }, title: "Approve" }, { id: "i3", status: "done", agent: { address: "t1" } }];
  const c = cardOf(boss, { everyone: [boss, w], items, spaceName: "quoterm", now, extra: { chat: "Direct with you", last: "Done." } });
  assert.equal(c.status, "working");
  assert.equal(c.since, "2m");
  assert.equal(c.space, "quoterm");
  assert.deepEqual(c.workers, [{ key: "t2", name: "claude", label: "auth", status: "needs you" }]);
  assert.equal(c.trainees, 1);
  assert.deepEqual(c.items, [{ id: "i1", title: "Pick a name" }, { id: "i2", title: "Approve" }]);
  assert.equal(c.chat, "Direct with you");
  assert.equal(c.last, "Done.");
  assert.equal(needsYou(w, [boss, w], items).length, 1);
});

test("the card asks the core for a bot's conversation and last answer, and lives without them", async () => {
  const calls = [];
  const run = async (args) => {
    calls.push(args.join(" "));
    if (args[0] === "bots") return { code: 0, stdout: JSON.stringify({ conversations: [
      { thread: "th1", kind: "direct", state: "asleep", at_ms: 5, address: "bot:cto#th1" },
      { thread: "th2", kind: "task", item: "i7", title: "Ship the office", state: "live", at_ms: 3, address: "bot:cto#th2" },
    ] }) };
    if (args[0] === "mail") return { code: 0, stdout: JSON.stringify({ messages: [
      { id: "m1", from: "bot:cto#th2", text: "Old", created_ms: 1 },
      { id: "m2", from: "owner", text: "Yours", created_ms: 3 },
      { id: "m3", from: "bot:cto#th2", text: "\n  Shipped it.\nmore", created_ms: 2 },
    ] }) };
    return { code: 1, stdout: "", stderr: "?" };
  };
  assert.deepEqual(await loadBot("cto", run), { chat: "i7 · Ship the office", last: "Shipped it." });
  assert.deepEqual(calls, ["bots show cto --json", "mail ls --conversation bot:cto#th2 --json"], "the live one first");
  assert.deepEqual(await loadBot("cto", async () => ({ code: 1, stdout: "", stderr: "unknown command" })), { chat: null, last: null });
});

test("looks: Pixel Office's characters in their coats, a person's colours, an accessory over either; applied over the one by name", () => {
  assert.ok(LOOK_OPTIONS.characters.length >= 61, "every character of the skin packs");
  const fox = cleanLook({ character: "furries:fox", coat: "nope", accessory: "cap", skin: 99 }, defaultLook("x"));
  assert.equal(fox.character, "furries:fox");
  assert.equal(fox.coat, LOOK_OPTIONS.characters.find((c) => c.id === "furries:fox").coats[0].id, "an unknown coat: its first");
  assert.equal(fox.accessory, "cap", "an accessory goes over a character too");
  assert.equal(fox.skin, defaultLook("x").skin, "a bad index keeps the one by name");
  assert.deepEqual(cleanLook({ character: "nobody", accessory: "crown?" }).character, "");
  assert.equal(cleanLook({ accessory: "crown?" }).accessory, "none");
  assert.deepEqual(lookOf("bot:cto"), cleanLook(defaultLook("bot:cto"), defaultLook("bot:cto")));
  const list = applyLooks([P("a", { look: 2 }), P("b", { look: 5 })], { a: { character: "furries:fox" } });
  assert.equal(list[0].lookChoice.character, "furries:fox");
  assert.equal(list[0].chosen, true);
  assert.equal(list[1].lookChoice, undefined);
  // The art draws any of them, in every pose the office uses.
  for (const pose of ["stand", "type", "sofa", "wait", "read", "walk"]) assert.ok(figure(fox, pose, "down", 0).length > 0, pose);
  assert.notDeepEqual(figure(fox, "stand"), figure(cleanLook({ ...fox, accessory: "none" }), "stand"), "the accessory shows");
});
