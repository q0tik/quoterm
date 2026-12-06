// The Claude Code transcript a bot chat's steps are read from
// (defaults/mods/bots/chats: core.js finds it, model.js parses it): the fields
// the chat relies on, checked on a real transcript after the nightly bot check.
// If Claude Code changes its format, the check says what is missing, and the
// nightly run fails before the chats quietly lose their steps.
//
// The chat relies on: one JSON object a line; `type` "assistant" | "user";
// `uuid`; `timestamp` (ISO); `isSidechain`; `message.content` an array of
// blocks: `tool_use` { id, name, input } in the agent's lines, `tool_result`
// { tool_use_id, is_error? } in the next user line, `text` { text }. The chat
// finds the transcript by its conversation's tag, which a fresh agent hears
// first (`conversation="bot:cto#th2"`), or by its letters' tags as typed in
// (`mail="m4"`), quotes escaped inside the JSON string (model.js
// transcriptNeedles). A letter the agent answers before the core types it in
// (found with `qc mail ls`) is never typed: the conversation's tag finds it
// then. The chat leaves the bot's `qc mail reply` out of its steps (the letter
// shows it).

/**
 * The transcript among `files` ({ path, text }) of the chat `{ address, letters }`
 * (its conversation's address and letters, as the chat passes them to
 * findTranscripts), found as the chat finds it: `{ path, text, by }` (`by`: the
 * tags it holds), or null.
 */
export function transcriptOf(files, chat, model) {
  const needles = model.transcriptNeedles(chat?.address, chat?.letters ?? []);
  for (const f of files) {
    const by = needles.filter((n) => f.text.includes(n)).map((n) => n.replaceAll('\\"', '"'));
    if (by.length) return { ...f, by };
  }
  return null;
}

/**
 * What in a transcript the bot chat can't read: a list of problems (none: the
 * format is as the chat expects). `id` is the letter the bot answered with
 * `qc mail reply`; `model` is chats/model.js.
 */
export function transcriptProblems(text, id, model) {
  const problems = [];
  const lines = [];
  let bad = 0;
  for (const l of String(text ?? "").split("\n")) {
    if (!l.trim()) continue;
    try { lines.push(JSON.parse(l)); } catch { bad += 1; }
  }
  if (!lines.length) return ["the transcript has no JSON lines"];
  if (bad > 1) problems.push(`${bad} lines aren't JSON`);
  const turns = lines.filter((d) => d?.type === "assistant" || d?.type === "user");
  if (!turns.length) problems.push(`no line has type "assistant" or "user" (types: ${[...new Set(lines.map((d) => d?.type))].join(", ")})`);
  const without = (field, ok) => turns.filter((d) => !ok(d?.[field])).length;
  if (without("uuid", (v) => typeof v === "string" && v)) problems.push("assistant/user lines without a string uuid");
  if (without("timestamp", (v) => Number.isFinite(Date.parse(v ?? "")))) problems.push("assistant/user lines without an ISO timestamp");
  if (!turns.some((d) => typeof d?.isSidechain === "boolean")) problems.push("no line says isSidechain (true or false)");
  const blocks = (type) => turns.flatMap((d) => (Array.isArray(d?.message?.content) ? d.message.content.map((b) => ({ d, b })) : [])).filter(({ b }) => b?.type === type);
  const uses = blocks("tool_use").filter(({ d }) => d.type === "assistant");
  const results = blocks("tool_result").filter(({ d }) => d.type === "user");
  if (!uses.length) problems.push("no tool_use block in message.content of an assistant line");
  else if (!uses.every(({ b }) => typeof b.id === "string" && typeof b.name === "string" && b.input && typeof b.input === "object")) {
    problems.push("a tool_use block without a string id, a string name or an input object");
  }
  if (!results.length) problems.push("no tool_result block in message.content of a user line");
  else if (!results.some(({ b }) => uses.some(({ b: u }) => u.id === b.tool_use_id))) problems.push("no tool_result's tool_use_id names a tool_use's id");
  if (results.some(({ b }) => b.is_error != null && typeof b.is_error !== "boolean")) problems.push("a tool_result's is_error isn't a boolean");
  // The agent may answer with calls only: a text block, where there is one, has a string text.
  if (blocks("text").some(({ d, b }) => d.type === "assistant" && typeof b.text !== "string")) problems.push("a text block in an assistant line without a string text");
  // What the chat makes of it: the reply is a call it parses, finished, and leaves out.
  const events = model.parseTranscript(text);
  const reply = events.find((e) => e.kind === "tool" && model.shownElsewhere(e) && String(model.callLabel(e.input)).includes(id));
  if (!reply) problems.push(`the chat finds no \`qc mail reply ${id}\` call among the steps it parses (${events.filter((e) => e.kind === "tool").map((e) => e.name).join(", ") || "none"})`);
  else if (!reply.done) problems.push(`the chat sees \`qc mail reply ${id}\` as never finished (no tool_result for it)`);
  return problems;
}
