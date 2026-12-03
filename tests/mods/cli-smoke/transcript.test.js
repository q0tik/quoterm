// scripts/cli-smoke/transcript.mjs: the nightly check that Claude Code's
// transcript still has what the bot chats read their steps from.
import "../bots/stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";

const { transcriptOf, transcriptProblems } = await import("../../../scripts/cli-smoke/transcript.mjs");
const model = await import("../../../defaults/mods/bots/chats/model.js");

// A bot's session as Claude Code writes it (fields as in its transcripts; the rest left out).
const at = (s) => new Date(Date.UTC(2026, 11, 2, 12, 0, s)).toISOString();
const base = (type, uuid, s) => ({ parentUuid: null, isSidechain: false, type, uuid, timestamp: at(s), sessionId: "s1", version: "2.1.334" });
const LINES = [
  { type: "permission-mode", permissionMode: "bypassPermissions", sessionId: "s1" },
  { ...base("user", "u1", 0), message: { role: "user", content: '<qc mail="m4" from="owner" thread="th2" reply="qc mail reply m4">ping</qc>' } },
  { ...base("assistant", "a1", 2), message: { role: "assistant", content: [{ type: "text", text: "Answering." }] } },
  { ...base("assistant", "a2", 3), message: { role: "assistant", content: [{ type: "tool_use", id: "toolu_1", name: "Bash", input: { command: "qc mail reply m4 'PONG-1'" }, caller: { type: "direct" } }] } },
  { ...base("user", "u2", 4), message: { role: "user", content: [{ tool_use_id: "toolu_1", type: "tool_result", content: "m5", is_error: false }] } },
];
const jsonl = (lines) => `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`;

test("today's transcript format: the chat finds it by the letter and reads its steps; nothing to say", () => {
  const text = jsonl(LINES);
  const files = [{ path: "/p/other.jsonl", text: jsonl([LINES[0]]) }, { path: "/p/s1.jsonl", text }];
  assert.equal(transcriptOf(files, "m4", model)?.path, "/p/s1.jsonl");
  assert.equal(transcriptOf(files, "m9", model), null);
  assert.deepEqual(transcriptProblems(text, "m4", model), []);
});

test("a changed format fails the check, naming what the chat can't read", () => {
  const renamed = LINES.map((l) => (l.message?.content?.[0]?.type === "tool_use" ? { ...l, message: { ...l.message, content: [{ ...l.message.content[0], type: "tool_call" }] } } : l));
  const p1 = transcriptProblems(jsonl(renamed), "m4", model);
  assert.ok(p1.some((p) => p.includes("no tool_use block")), p1.join("; "));
  assert.ok(p1.some((p) => p.includes("qc mail reply m4")), p1.join("; "));
  const flat = LINES.map((l) => (l.message ? { ...l, message: undefined, content: l.message.content } : l));
  assert.ok(transcriptProblems(jsonl(flat), "m4", model).length >= 2);
  const noIds = LINES.map(({ uuid, timestamp, isSidechain, ...l }) => l);
  const p3 = transcriptProblems(jsonl(noIds), "m4", model);
  for (const want of ["uuid", "timestamp", "isSidechain"]) assert.ok(p3.some((p) => p.includes(want)), `${want}: ${p3.join("; ")}`);
  const unanswered = transcriptProblems(jsonl(LINES.slice(0, 4)), "m4", model);
  assert.ok(unanswered.some((p) => p.includes("never finished") || p.includes("tool_result")), unanswered.join("; "));
});
