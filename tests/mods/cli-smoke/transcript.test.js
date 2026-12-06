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
// The chat of the letter m4: its address and letters, as the window passes them to findTranscripts.
const CHAT = { address: "bot:smoke#th2", letters: [{ id: "m4", to: "bot:smoke#th2", from: "owner", thread: "th2" }] };

test("today's transcript format: the chat finds it by the letter and reads its steps; nothing to say", () => {
  const text = jsonl(LINES);
  const files = [{ path: "/p/other.jsonl", text: jsonl([LINES[0]]) }, { path: "/p/s1.jsonl", text }];
  assert.equal(transcriptOf(files, CHAT, model)?.path, "/p/s1.jsonl");
  assert.equal(transcriptOf(files, { address: "bot:smoke#th9", letters: [{ id: "m9", to: "bot:smoke#th9" }] }, model), null);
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

// A fresh bot hears its introduction first (the conversation's tag; Claude Code 2.1.335+ shows
// it pasted), looks at its mail with `qc mail ls` and answers m1 before the core types it in: the
// core (quoterm-core 591bd54, "don't type mail its recipient answered") then never types it, so
// no line has `mail="m1"`. The chat still finds the transcript by the tag, and so does the check.
test("a letter answered before it was typed in: found by the conversation's tag, as the chat finds it", () => {
  const intro = '<qc conversation="bot:smoke#th1" kind="direct" history="qc mail ls --thread th1">You lead this conversation. Its mail is typed in here; answer each message with qc mail reply.</qc>';
  const lines = [
    { ...base("user", "u1", 0), message: { role: "user", content: `\n\n<pasted_content id="20d2">\nYou are the bot Smoke.\n\n${intro}\n</pasted_content>` } },
    { ...base("assistant", "a1", 2), message: { role: "assistant", content: [{ type: "tool_use", id: "toolu_1", name: "Bash", input: { command: "qc mail ls --thread th1" } }] } },
    { ...base("user", "u2", 3), message: { role: "user", content: [{ tool_use_id: "toolu_1", type: "tool_result", content: '{"messages":[{"id":"m1","state":"delivering"}]}', is_error: false }] } },
    { ...base("assistant", "a2", 4), message: { role: "assistant", content: [{ type: "tool_use", id: "toolu_2", name: "Bash", input: { command: "qc mail reply m1 PONG-1" } }] } },
    { ...base("user", "u3", 5), message: { role: "user", content: [{ tool_use_id: "toolu_2", type: "tool_result", content: "m2", is_error: false }] } },
  ];
  const text = jsonl(lines);
  const chat = { address: "bot:smoke#th1", letters: [{ id: "m1", to: "bot:smoke#th1", from: "owner", thread: "th1" }] };
  // Another conversation's transcript in the same folder is not this chat's.
  const other = jsonl([{ ...lines[0], message: { role: "user", content: intro.replace("th1", "th2") } }]);
  const files = [{ path: "/p/th2.jsonl", text: other }, { path: "/p/s1.jsonl", text }];
  // What the chat greps for (core.js findTranscripts) finds the same file.
  const needles = model.transcriptNeedles(chat.address, chat.letters);
  assert.deepEqual(files.filter((f) => needles.some((n) => f.text.includes(n))).map((f) => f.path), ["/p/s1.jsonl"]);
  assert.equal(transcriptOf(files, chat, model)?.path, "/p/s1.jsonl");
  assert.deepEqual(transcriptProblems(text, "m1", model), []);
});
