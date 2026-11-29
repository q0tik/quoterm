import { test } from "node:test";
import assert from "node:assert/strict";
import { codexBinding, parseSessionChoices, sessionAccount, sessionReadResult } from "../../../defaults/mods/limits/lib/session-binding.js";

const id = "01a1d088-0c3f-7b53-ba61-390c96962e3e";
const own = { term: { pid: 123, id, identity: "process start" } };

test("session binding: selections belong to the terminal process, not just its address", () => {
  assert.deepEqual(codexBinding(own, "term", 123), { id, identity: "process start", manual: true });
  assert.equal(codexBinding(own, "term", 456), null);
  assert.equal(codexBinding(own, "other", 123), null);
  assert.equal(codexBinding({ term: { ...own.term, id: "../../file" } }, "term", 123), null);
});

test("session binding: uses Patchbay's confirmed choice only for this process and boot", () => {
  const patchbay = { term: { pid: 123, id, boot: "boot-1", manual: true } };
  assert.deepEqual(codexBinding({}, "term", 123, patchbay, "boot-1"), { id, identity: "", manual: false });
  assert.equal(codexBinding({}, "term", 456, patchbay, "boot-1"), null);
  assert.equal(codexBinding({}, "term", 123, patchbay, "boot-2"), null);
  assert.equal(codexBinding({}, "term", 123, patchbay), null);
});

test("session binding: a process-bound Patchbay choice survives interface reloads", () => {
  const patchbay = { term: { pid: 123, id, boot: "old-boot", manual: true, startedAt: 1794499935000 } };
  assert.deepEqual(codexBinding({}, "term", 123, patchbay, "new-boot"), { id, identity: "started:1794499935000", manual: false });
  assert.equal(codexBinding({}, "term", 456, patchbay, "new-boot"), null);
});

test("session choices: filters invalid rows and refuses another process's response", () => {
  const data = { pid: 123, identity: "process start", choices: [{ id, title: "Session" }, { id: "../secret", title: "Bad" }] };
  assert.deepEqual(parseSessionChoices(JSON.stringify(data), 123), { ...data, choices: [data.choices[0]] });
  assert.equal(parseSessionChoices(JSON.stringify(data), 456), null);
  assert.equal(parseSessionChoices("garbage", 123), null);
  assert.equal(parseSessionChoices(JSON.stringify({ ...data, identity: "" }), 123), null);
});

test("session result: a selected session retains its change control while usage is unavailable", () => {
  const result = sessionReadResult({ code: 1, stdout: "" }, "codex", { manual: true }, 123, "project");
  assert.deepEqual(result, { session: null, choices: null, manual: true });
});

test("session account: Claude's helper names the account in use, with or without numbers", () => {
  const r = sessionReadResult({ code: 0, stdout: "account=2\ntokens=5 calls=1 compactions=0\n" }, "claude", null, 123, "p");
  assert.equal(r.account, 2);
  assert.equal(r.session.data.tokens, 5);
  assert.equal(sessionAccount({ code: 1, stdout: "account=1\n" }, "claude"), 1);
  assert.equal(sessionAccount({ code: 0, stdout: "tokens=5 calls=1\n" }, "claude"), null);
  assert.equal(sessionAccount({ code: 0, stdout: "account=2\n" }, "agy"), null);
  assert.equal(sessionAccount({ code: 124, stdout: "account=2\n" }, "claude"), null);
  assert.equal(sessionAccount({ code: 0, stdout: "account=0\n" }, "claude"), null);
  assert.equal(sessionAccount({ code: 0, stdout: "xaccount=2\n" }, "claude"), null);
});

// QUOTERM: Codex's helper names the account too, also beside a list of its sessions.
test("session account: Codex's helper names the account first, before numbers or session choices", () => {
  const read = sessionReadResult({ code: 0, stdout: "account=2\ntokens=5 window=100 calls=1 compactions=0\n" }, "codex", null, 123, "p");
  assert.deepEqual([read.account, read.session.data.tokens], [2, 5]);
  const choices = JSON.stringify({ pid: 123, identity: "Mon Nov 30 10:00:00 2026", choices: [{ id: "01a22878-5d0e-79f2-b245-de5b590f832e", title: "fix" }] });
  const listed = sessionReadResult({ code: 2, stdout: `account=1\n${choices}\n` }, "codex", null, 123, "p");
  assert.deepEqual([listed.account, listed.choices?.choices.length], [1, 1]);
  assert.equal(sessionAccount({ code: 1, stdout: "account=3\n" }, "codex"), 3);
  // A session title can't pose as the account line.
  const posing = JSON.stringify({ pid: 123, identity: "x", choices: [{ id: "01a22878-5d0e-79f2-b245-de5b590f832e", title: "a\naccount=2" }] });
  assert.equal(sessionAccount({ code: 2, stdout: `${posing}\n` }, "codex"), null);
  assert.equal(sessionAccount({ code: 0, stdout: "tokens=5\naccount=2\n" }, "codex"), null);
});

test("session account: no account line keeps the result as before", () => {
  assert.equal(Object.hasOwn(sessionReadResult({ code: 0, stdout: "tokens=5 calls=1" }, "claude", null, 1, "p"), "account"), false);
});
