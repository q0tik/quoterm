// The items mod's pure part: groups, counts, marks, what to announce, own writes.
// Numbers (M1, M2, M6) are the tests of quoterm-core docs/plans/agent-items.md §7.3.
import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { arrivals, clean, counts, describe, groups, mark, ownWrite, pendingMail, preview, tip, unseen } from "../../../defaults/mods/items/lib/model.js";
// core.js imports the host module: after the hooks, so dynamically.
const { answerArgs, flag, parseResult } = await import("../../../defaults/mods/items/lib/core.js");

const T7 = { address: "t7", name: "release", live: true, bot: null };
const it = (id, status, extra = {}) => ({
  id, title: `title of ${id}`, status, note: null, agent: T7, version: 1, open_questions: 0, links: 0, returned: false,
  created_ms: 1000, updated_ms: 1000 + Number(id.slice(1)), closed_ms: null,
  last_event: { id: `e${id.slice(1)}0`, kind: "created", by: "t7", at_ms: 1000, text: `title of ${id}` }, ...extra,
});

test("M1: Needs you comes first, then in progress, waiting, planned and the closed ones, the latest change first", () => {
  const list = [it("i1", "planned"), it("i2", "done"), it("i3", "needs-you"), it("i4", "in-progress"), it("i5", "needs-you"), it("i6", "waiting"), it("i7", "cancelled")];
  const g = groups(list);
  assert.deepEqual(g.map((x) => x.id), ["needs-you", "in-progress", "waiting", "planned", "closed"]);
  assert.deepEqual(g.map((x) => x.items.map((i) => i.id)), [["i5", "i3"], ["i4"], ["i6"], ["i1"], ["i7", "i2"]]);
  assert.deepEqual(counts(list), { needsYou: 2, inProgress: 1, waiting: 1, planned: 1, closed: 2 });
  assert.equal(tip(counts(list)), "Items: 2 need you · 1 in progress · 1 waiting");
  assert.equal(tip(counts([it("i1", "needs-you")])), "Items: 1 needs you");
  assert.equal(tip(counts([])), "Items");
  const other = { ...it("i8", "needs-you"), agent: { address: "t9", name: "docs", live: true } };
  assert.deepEqual(groups([...list, other], "t9")[0].items.map((i) => i.id), ["i8"], "the agent filter keeps that agent's only");
});

test("M1: marks under the owner's writes follow the mail's state; returned and not sent say why", () => {
  assert.deepEqual(mark({ id: null, state: "owed", why: "cannot save mail" }), { icon: "clock", text: "waiting", tone: "dim", why: "cannot save mail", final: false });
  assert.equal(mark({ id: "m1", state: "queued", why: "waiting for an agent that reports status" }).why, "waiting for an agent that reports status");
  assert.equal(mark({ id: "m1", state: "delivered" }).text, "✓ delivered");
  assert.equal(mark({ id: "m1", state: "read" }).text, "✓✓ read");
  assert.deepEqual([mark({ id: "m1", state: "bounced", why: "t7 was removed" }).text, mark({ id: "m1", state: "bounced", why: "t7 was removed" }).why], ["returned", "t7 was removed"]);
  assert.deepEqual([mark({ id: null, state: "none", why: "t7 has finished" }).text, mark({ id: null, state: "none", why: "t7 has finished" }).final], ["not sent", true]);
  assert.equal(mark(null), null, "an agent's write has no mail");
  assert.equal(pendingMail([{ id: "e1", mail: { state: "read" } }, { id: "e2", mail: { state: "delivered" } }]), true);
  assert.equal(pendingMail([{ id: "e1", mail: { state: "delivered" } }, { id: "e2", mail: { state: "read" } }]), false, "only the latest letter counts");
  assert.equal(pendingMail([{ id: "e1" }]), false);
});

test("M1: rows say gone and returned, and who did the last thing", () => {
  const asked = it("i1", "needs-you", { last_event: { id: "e9", kind: "ask", by: "t7", at_ms: 1, text: "Merge without the review?" } });
  assert.equal(preview(asked), "asked: Merge without the review?");
  assert.equal(preview(it("i2", "in-progress", { last_event: { id: "e9", kind: "comment", by: "owner", at_ms: 1, text: "use staging" } })), "You: use staging");
  assert.equal(unseen(asked, {}), true);
  assert.equal(unseen(asked, { i1: "e9" }), false);
  assert.equal(unseen(asked, { i1: "e10" }), false);
  assert.equal(unseen(asked, { i1: "e8" }), true, "e9 is newer than e8, by number");
  assert.equal(unseen(it("i3", "in-progress", { last_event: { id: "e9", kind: "comment", by: "owner", at_ms: 1, text: "x" } }), {}), false, "the owner's own write isn't news");
});

test("M2: the first look only remembers; a new ask afterwards is announced once", () => {
  const first = arrivals(null, [it("i1", "needs-you", { open_questions: 1, last_event: { id: "e3", kind: "ask", by: "t7", at_ms: 1, text: "Old question?" } })]);
  assert.deepEqual(first.notes, [], "what waited before is counted, not announced");
  const asked = it("i2", "needs-you", { open_questions: 1, last_event: { id: "e5", kind: "ask", by: "t7", at_ms: 1, text: "Merge without the review?" } });
  const second = arrivals(first.next, [it("i1", "needs-you", { open_questions: 1, last_event: { id: "e3", kind: "ask", by: "t7", at_ms: 1, text: "Old question?" } }), asked]);
  assert.deepEqual(second.notes, [{ title: "release needs you", body: "Merge without the review?", level: "info", item: "i2" }]);
  assert.deepEqual(arrivals(second.next, [asked]).notes, [], "the same ask isn't announced twice");
  // The agent asked and commented between two looks: the open questions still tell.
  const commented = { ...asked, open_questions: 2, last_event: { id: "e7", kind: "comment", by: "t7", at_ms: 1, text: "see the log" } };
  assert.deepEqual(arrivals(second.next, [commented]).notes.map((x) => [x.item, x.body]), [["i2", "title of i2"]]);
});

test("M2: an answer that came back is announced once as a warning; one never sent isn't", () => {
  const first = arrivals(null, [it("i1", "in-progress")]);
  const back = arrivals(first.next, [it("i1", "in-progress", { returned: true })]);
  assert.deepEqual(back.notes, [{ title: "Your answer came back: t7 is gone", body: "title of i1", level: "warning", item: "i1" }]);
  assert.deepEqual(arrivals(back.next, [it("i1", "in-progress", { returned: true })]).notes, []);
  // mail.state "none": the agent was gone before; the item says gone, nothing is announced.
  const gone = arrivals(first.next, [it("i1", "in-progress", { agent: { ...T7, live: false }, last_event: { id: "e9", kind: "comment", by: "owner", at_ms: 1, text: "x" } })]);
  assert.deepEqual(gone.notes, []);
});

test("M6: the owner's own write is an owner event of the same kind and text, newer than the version acted on", () => {
  const events = [
    { id: "e40", kind: "comment", by: "owner", data: { text: "stop, wait for legal" } },
    { id: "e46", kind: "comment", by: "t7", data: { text: "stop, wait for legal" } },
    { id: "e47", kind: "comment", by: "owner", data: { text: "use\u0007 staging" } },
    { id: "e48", kind: "status", by: "owner", data: { from: "in-progress", to: "cancelled", reason: "Not needed" } },
  ];
  assert.equal(ownWrite(events, { kind: "comment", text: "stop, wait for legal", after: "e45" }), false, "an older owner comment and the agent's same words don't count");
  assert.equal(ownWrite(events, { kind: "comment", text: "use staging", after: "e45" }), true, "compared after the core's cleaning");
  assert.equal(ownWrite(events, { kind: "cancel", text: "Not needed", after: "e45" }), true);
  assert.equal(ownWrite(events, { kind: "done", text: "Not needed", after: "e45" }), false, "done is a status to done");
  assert.equal(clean("a\u0000b\tc\nd\u001b"), "ab\tc\nd");
});

test("arguments: answers group by question, text starting with - goes as --text=, errors keep their kind", () => {
  assert.deepEqual(answerArgs("i12", [{ question: "q1", pick: 2 }]), ["answer", "i12", "--question", "q1", "--pick", "2"]);
  assert.deepEqual(answerArgs("i12", [{ question: "q1", pick: 1, text: "only after CI" }, { question: "q3", pick: null, text: "-v please" }]),
    ["answer", "i12", "--question", "q1", "--pick", "1", "--text", "only after CI", "--question", "q3", "--text=-v please"]);
  assert.deepEqual(flag("note", "--force"), ["--note=--force"]);
  const r = parseResult({ code: 12, stdout: "", stderr: '{"error":{"kind":"conflict","message":"i12 is at version 7, not 6","hint":"read it again"}}' });
  assert.deepEqual([r.ok, r.kind, r.error], [false, "conflict", "i12 is at version 7, not 6 (read it again)"]);
  assert.equal(parseResult({ code: 2, stdout: "", stderr: "error: unrecognized subcommand 'item'" }).unsupported, true);
});

test("the feed describes each kind of event", () => {
  const item = { questions: [{ id: "q1", prompt: "Merge?", options: [{ label: "Merge now" }, { label: "Wait" }] }] };
  assert.equal(describe({ kind: "status", data: { from: "needs-you", to: "in-progress", cause: "answer" } }, item).line, "needs you → in progress");
  assert.equal(describe({ kind: "status", data: { from: "in-progress", to: "cancelled", reason: "Not needed" } }, item).line, "in progress → cancelled: Not needed");
  assert.equal(describe({ kind: "answer", data: { answers: [{ question: "q1", pick: [2], text: "after Monday" }] } }, item).body, 'q1 Merge? → 2. Wait — "after Monday"');
  assert.deepEqual(describe({ kind: "ask", data: { context: "Reviewer is out.", questions: ["q1"] } }, item).questions.map((q) => q.id), ["q1"]);
});

test("the command is qc; a core from before the rename (`--version` says hc …) is named hc", async () => {
  const core = await import("../../../defaults/mods/items/lib/core.js");
  assert.equal(core.cliOf("qc 0.1.22-qt.7\n"), "qc");
  assert.equal(core.cliOf("hc 0.1.22-qt.6\n"), "hc");
  core.forgetCli();
  assert.equal(await core.learnCli(async () => ({ code: 0, stdout: "hc 0.1.22-qt.6\n" })), "hc");
  assert.equal(core.parseResult({ code: 1, stdout: "", stderr: "" }).error, "hc item failed (exit 1)");
  core.forgetCli();
  assert.equal(await core.learnCli(async () => ({ code: 0, stdout: "qc 0.1.22-qt.7\n" })), "qc");
  assert.equal(core.parseResult({ code: 1, stdout: "", stderr: "" }).error, "qc item failed (exit 1)");
  core.forgetCli();
});
