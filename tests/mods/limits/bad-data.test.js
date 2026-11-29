// QUOTERM: a reading the CLI sent in a shape the mod can't read is never shown
// as data (no NaN%), and a window nobody has started is not a passed one.
import { test } from "node:test";
import assert from "node:assert/strict";
import claude from "../../../defaults/mods/limits/providers/claude.js";
import codex from "../../../defaults/mods/limits/providers/codex.js";
import agy from "../../../defaults/mods/limits/providers/agy.js";
import { NOT_STARTED, barModel, cardModel } from "../../../defaults/mods/limits/lib/view.js";
import { effectivePrefs } from "../../../defaults/mods/limits/lib/prefs.js";
import { isPercent } from "../../../defaults/mods/limits/lib/report.js";
import { NOW, read } from "./_util.js";

const PROVIDERS = [claude, codex, agy];
const state = (report) => ({ report, lastGood: report.status === "ok" ? report : null, installed: true });
const shown = (states) => JSON.stringify([barModel(states, effectivePrefs(), NOW, PROVIDERS), cardModel(states, NOW, PROVIDERS)]);

test("isPercent: numbers and numeric strings, nothing else", () => {
  for (const v of [0, 6, 99.5, "42", " 7 "]) assert.equal(isPercent(v), true, JSON.stringify(v));
  for (const v of ["bad", "", null, undefined, NaN, Infinity, true, {}, []]) assert.equal(isPercent(v), false, String(v));
});

test("Claude: a window whose percent is not a number is left out; the rest stay", () => {
  const r = claude.parse(read("claude-get-usage.bad-percent.json"), NOW);
  assert.equal(r.status, "ok");
  assert.deepEqual(r.windows.map((w) => [w.id, w.percent]), [["weekly_all", 50], ["weekly_scoped:Fable", 3]]);
  assert.doesNotMatch(shown({ claude: state(r) }), /NaN/);
});

test("Claude: limits sent, none readable → an error, not a reading and not 'no limits'", () => {
  const r = claude.parse(read("claude-get-usage.all-bad.json"), NOW);
  assert.deepEqual([r.status, r.windows], ["error", []]);
  assert.match(r.message, /can't read/);
  const s = shown({ claude: state(r) });
  assert.doesNotMatch(s, /NaN/);
  assert.match(s, /can't read/, "the panel says why there is nothing");
});

test("Claude, legacy shape: a non-numeric utilization is left out", () => {
  const reply = JSON.stringify({ type: "control_response", response: { subtype: "success", response: { rate_limits: {
    five_hour: { utilization: "bad", resets_at: null }, seven_day: { utilization: 12, resets_at: null } } } } });
  assert.deepEqual(claude.parse(reply, NOW).windows.map((w) => [w.id, w.percent]), [["weekly_all", 12]]);
});

test("Codex: a non-numeric usedPercent is left out, never NaN%", () => {
  const r = codex.parse(read("codex-app-server.bad-percent.json"), NOW);
  assert.equal(r.status, "ok");
  assert.ok(r.windows.every((w) => Number.isFinite(w.percent)));
  assert.ok(!r.windows.some((w) => w.id.endsWith(":primary")), "the bad primary is gone");
  assert.doesNotMatch(shown({ codex: state(r) }), /NaN/);
});

test("Codex: nothing readable → an error", () => {
  const reply = JSON.stringify({ id: 2, result: { rateLimits: { limitId: "codex", primary: { usedPercent: "bad", windowDurationMins: 300 } } } });
  assert.equal(codex.parse(reply, NOW).status, "error");
});

test("Antigravity: a window reset at the Unix epoch has not started, it has not passed", () => {
  const r = agy.parse(read("agy-usage.not-started.json"), NOW);
  const others = r.windows.filter((w) => w.id.startsWith("3p-"));
  assert.deepEqual(others.map((w) => [w.id, w.percent, w.resetsAt, w.notStarted]), [["3p-5h", 0, null, true], ["3p-weekly", 0, null, true]]);
  assert.ok(r.windows.filter((w) => w.id.startsWith("gemini-")).every((w) => !w.notStarted && w.resetsAt > 0));
  const rows = cardModel({ agy: state(r) }, NOW, [agy]).groups[0].rows;
  for (const id of ["3p-5h", "3p-weekly"]) {
    const row = rows.find((x) => x.id === id);
    assert.deepEqual([row.percent, row.left, row.detail], ["0%", "", NOT_STARTED], id);
  }
  assert.doesNotMatch(JSON.stringify(rows), /waiting for a new reading/);
});
