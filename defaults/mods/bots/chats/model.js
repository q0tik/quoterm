// A bot's chats, as the sidebar lists them and the chat window shows one.
// Pure functions over the core's JSON (`qc bots`, `qc mail ls`) and the
// agent's own transcript (Claude Code's JSONL); tests call them without a
// window or a core.
//
// A chat is a conversation of the bot in the core (`bot:<id>#<thread>`):
// its Home Chat is the direct one, a chat the owner starts with "+" is an
// ask from the owner (`qc mail send bot:<id> "…" --new`), titled by its
// `title` label; the bot's tasks, routines and asks from others are chats too.
// Words and layout follow Orca's bot chats (src/renderer/src/components/bots,
// native-chat; see THIRD_PARTY_NOTICES.md).

export const OWNER = "owner";
/** Notices from the core itself (a letter returned, a turn ended unanswered). */
export const NOTICE = "mail";
/** The label a chat started here carries its title in (the core keeps labels it doesn't read). */
export const TITLE_LABEL = "title";
/** The longest title kept: the first line of the first letter, shortened. */
export const TITLE_MAX = 60;

/** Orca's words (bots.chats.*, native-chat.*). */
export const WORDS = {
  home: "Home Chat",
  untitled: "New chat",
  newChat: "New chat",
  replying: "Replying",
  waiting: "Waiting for you",
  working: "Working…",
  stopping: "Stopping…",
  stop: "Stop the agent",
  attach: "Attach file",
  send: "Send",
  placeholder: "Ask anything",
  jump: "Jump to latest",
};

const num = (id) => Number(String(id ?? "").replace(/^\D+/, "")) || 0;
const firstLine = (text) => `${text ?? ""}`.split("\n").map((l) => l.trim()).find(Boolean) ?? "";

/** The title a new chat gets from its first letter: its first line, at most TITLE_MAX. */
export function titleFrom(text) {
  const line = firstLine(text).replace(/\s+/g, " ");
  if (!line) return WORDS.untitled;
  return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX - 1)}…` : line;
}

/** Titles by thread from `qc mail ls` threads (their `title` label). */
export function titlesOf(list) {
  const out = {};
  for (const t of list?.threads ?? []) {
    const title = t?.labels?.[TITLE_LABEL];
    if (t?.id && typeof title === "string" && title.trim()) out[t.id] = title.trim();
  }
  return out;
}

/** A chat's title in the list and its tab. */
export function chatTitle(c, titles = {}) {
  if (titles[c.thread]) return titles[c.thread];
  switch (c.kind) {
    case "direct": return WORDS.home;
    case "task": return c.title ? `${c.item ?? "Task"} · ${c.title}` : c.item ? `Task ${c.item}` : `Task ${c.thread}`;
    case "routine": return c.routine ? `Routine ${c.routine}` : `Routine ${c.thread}`;
    case "ask": return c.from === OWNER || !c.from ? WORDS.untitled : `Ask from ${c.from}`;
    default: return c.thread;
  }
}

/** What the chat's agent does now, as Orca's chat rows say it: `replying` (working,
 *  waking), `needs-you` (it asked and waits), or null (quiet, asleep). */
export function liveOf(c) {
  if (c.state === "waking") return "replying";
  if (c.state !== "live") return null;
  if (c.status === "working") return "replying";
  if (c.status === "blocked") return "needs-you";
  return null;
}

/**
 * A bot's chats (`qc bots`' conversations): its Home Chat first, then the
 * rest by their last activity. Each `{ key, bot, thread, address, kind, title,
 * at, unread, owed, live, state, status, terminal, home }`.
 */
export function chatsOf(bot, titles = {}) {
  const all = (bot?.conversations ?? []).filter((c) => c && c.thread);
  const chats = all.map((c) => ({
    key: `${bot.id}#${c.thread}`,
    bot: bot.id,
    thread: c.thread,
    address: c.address ?? `bot:${bot.id}#${c.thread}`,
    kind: c.kind,
    title: chatTitle(c, titles),
    at: c.at_ms ?? 0,
    unread: c.unread ?? 0,
    owed: c.owed ?? 0,
    live: liveOf(c),
    state: c.state ?? null,
    status: c.status ?? null,
    terminal: c.terminal ?? null,
    home: c.kind === "direct",
  }));
  const home = chats.filter((c) => c.home).sort((a, b) => b.at - a.at).slice(0, 1);
  const rest = chats.filter((c) => !home.includes(c)).sort((a, b) => b.at - a.at || num(b.thread) - num(a.thread));
  return [...home, ...rest];
}

/** The bot's line in the sidebar: unread letters over its chats, and whether one waits for you. */
export function summaryOf(chats) {
  return {
    unread: chats.reduce((n, c) => n + (c.unread > 0 ? c.unread : 0), 0),
    needsYou: chats.some((c) => c.live === "needs-you"),
    replying: chats.some((c) => c.live === "replying"),
  };
}

/** Compact "now / 5m / 3h / 2d" age label (Orca's formatShortTimeAgo). */
export function shortAgo(ts, now) {
  if (!ts) return "";
  const delta = now - ts;
  if (delta < 60000) return "now";
  const minutes = Math.floor(delta / 60000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

/** "Working for 12s", "… 3m 5s" (Orca's status.workingFor). */
export function workingFor(since, now) {
  if (!since || now < since) return WORDS.working;
  const s = Math.floor((now - since) / 1000);
  if (s < 1) return WORDS.working;
  const m = Math.floor(s / 60);
  const span = m ? `${m}m ${s % 60}s` : `${s}s`;
  return `Working for ${span}`;
}

// ---------------------------------------------------------------- letters

/** Read, answered or returned: nothing more is owed on it (the core's rule). */
export const settled = (m) => m.state === "read" || m.state === "answered" || m.state === "bounced";

/** A chat's letters, oldest first: its thread, and mail to or from its address. */
export function lettersOf(mail, address, thread) {
  const mine = (mail?.messages ?? []).filter((m) => m && (m.thread === thread || m.to === address || m.from === address));
  return mine.sort((a, b) => (a.created_ms ?? 0) - (b.created_ms ?? 0) || num(a.id) - num(b.id));
}

/** The letters to the owner in this chat not read yet: what opening the chat acks. The core's
 *  notices count (a turn ended unanswered, a letter returned): `qc bots` counts them as unread too. */
export function unreadIds(letters) {
  return letters.filter((m) => m.to === OWNER && !settled(m)).map((m) => m.id);
}

/** The core's "<address> ended its turn without answering <id>". */
const ENDED = /^(\S+) ended its turn without answering (\S+?)\.?\s*$/;

/** A notice's line in the feed: what the core said, in the chat's words (`name`: the bot's). */
export function noticeOf(text, name) {
  const s = `${text ?? ""}`.trim();
  const ended = ENDED.exec(s);
  if (ended) return { kind: "unanswered", text: `${name} ended its turn without answering`, about: ended[2] };
  return { kind: "notice", text: s, about: null };
}

/** The mark under the owner's letter (Orca's sent / delivered, the core's ✓ marks). */
export function markOf(m) {
  if (m.state === "bounced") return { text: "returned", tone: "blocked" };
  if (m.forgotten_ms && !settled(m)) return { text: "no answer", tone: "blocked" };
  switch (m.state) {
    case "queued":
    case "delivering": return { text: "sending…", tone: "dim" };
    case "delivered": return { text: "✓ delivered", tone: "dim" };
    case "read": return { text: "✓✓ read", tone: "accent" };
    case "answered": return { text: "✓✓ answered", tone: "accent" };
    default: return { text: m.state ?? "", tone: "dim" };
  }
}

/** Files sent with a letter: the lines `Attached: <path>` its end carries. */
export const ATTACHED = /^Attached: (.+)$/;

/** A letter's text without its attachment lines, and the files. */
export function splitAttachments(text) {
  const lines = `${text ?? ""}`.split("\n");
  const files = [];
  const kept = [];
  for (const l of lines) {
    const m = ATTACHED.exec(l.trim());
    if (m) files.push(m[1].trim());
    else kept.push(l);
  }
  return { text: kept.join("\n").trim(), files };
}

/** The letter the owner sends: the text, then one line per attached file. */
export function withAttachments(text, files = []) {
  const body = `${text ?? ""}`.trim();
  const lines = files.filter(Boolean).map((f) => `Attached: ${f}`);
  return [body, lines.join("\n")].filter(Boolean).join("\n\n");
}

const IMAGE = /\.(png|jpe?g|gif|webp|bmp)$/i;
export const isImage = (path) => IMAGE.test(String(path ?? ""));

// ---------------------------------------------------------------- the agent's steps

/** Where Claude Code keeps a folder's transcripts: the path with every other character a dash. */
export const projectDir = (cwd) => String(cwd ?? "").replace(/[^a-zA-Z0-9]/g, "-");

/** What finds this chat's transcript: the tag a fresh agent hears first, and its letters as typed in,
 *  as the JSONL holds them (quotes escaped inside its strings). */
export function transcriptNeedles(address, letters) {
  const raw = [`conversation="${address}"`];
  for (const m of letters) if (m.to === address) raw.push(`mail="${m.id}"`);
  return raw.map((n) => n.replaceAll('"', '\\"'));
}

const time = (iso) => {
  const t = Date.parse(iso ?? "");
  return Number.isFinite(t) ? t : 0;
};

/**
 * The agent's work from a Claude Code transcript (JSONL): its tool calls,
 * each with its result's error flag once it has one (`done`), and the text it
 * wrote on its screen. Sub-agents' own lines (`isSidechain`) and thinking are
 * left out; so is what was typed into it (the letters show that).
 */
export function parseTranscript(jsonl) {
  return parseInto(transcriptState(), jsonl).events;
}

/** What parsing a chat's transcripts has gathered so far; parseInto adds to it as they grow. */
export const transcriptState = () => ({ events: [], byId: new Map(), seen: new Set() });

/** Adds transcript lines (whole JSONL lines; a cut one is skipped) to `st`: the same agent's
 *  lines in several files (a resumed session repeats them) count once, by their uuid. */
export function parseInto(st, jsonl) {
  const { events, byId, seen } = st;
  for (const line of String(jsonl ?? "").split("\n")) {
    if (!line.trim()) continue;
    let d;
    try { d = JSON.parse(line); } catch { continue; }
    if (!d || d.isSidechain || (d.type !== "assistant" && d.type !== "user")) continue;
    if (d.uuid) {
      if (seen.has(d.uuid)) continue;
      seen.add(d.uuid);
    }
    const content = d.message?.content;
    if (!Array.isArray(content)) continue;
    const at = time(d.timestamp);
    for (const b of content) {
      if (d.type === "assistant" && b?.type === "tool_use" && b.id && !byId.has(b.id)) {
        const e = { kind: "tool", id: b.id, name: String(b.name ?? "tool"), input: b.input ?? null, at, done: false, error: false };
        byId.set(b.id, e);
        events.push(e);
      } else if (d.type === "assistant" && b?.type === "text" && String(b.text ?? "").trim()) {
        events.push({ kind: "text", text: String(b.text).trim(), at });
      } else if (d.type === "user" && b?.type === "tool_result" && byId.has(b.tool_use_id)) {
        const e = byId.get(b.tool_use_id);
        e.done = true;
        e.error = b.is_error === true;
      }
    }
  }
  return st;
}

/** A string's length in UTF-8 bytes: how far into a file the text read from it reaches. */
export function utf8Length(text) {
  let n = 0;
  for (const ch of String(text ?? "")) {
    const c = ch.codePointAt(0);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

/** Where a transcript is read from next: `{ from, length }` bytes, or null with nothing new.
 *  `seen` is what was read of it (`{ offset }`); a new file starts at its last `tail` bytes. */
export function readPlan(seen, size, tail) {
  const offset = seen?.offset ?? null;
  if (offset != null && size === offset) return null;
  if (offset == null || size < offset) {
    const from = Math.max(0, size - tail);
    return { from, length: size - from, fresh: true };
  }
  return { from: offset, length: size - offset, fresh: false };
}

/** The whole lines of a chunk read at `from` (`length` bytes): the text to parse and where the
 *  next read starts (a line still being written is read again next time). */
export function wholeLines(chunk, from, length) {
  const text = String(chunk ?? "");
  const cut = text.lastIndexOf("\n");
  const rest = text.slice(cut + 1);
  return { text: text.slice(0, cut + 1), offset: from + length - utf8Length(rest) };
}

/** Commands whose effect the chat shows itself: the bot's answer and its acks. */
const SHOWN = /^\s*(?:qc|hc)\s+mail\s+(?:reply|ack)\b/;

const commandOf = (input) => (input && typeof input === "object" ? input.command ?? input.cmd ?? null : null);

/** Whether a call is the bot answering by mail (the letter shows it; the step would repeat it). */
export function shownElsewhere(e) {
  if (e.kind !== "tool") return false;
  const c = commandOf(e.input);
  return typeof c === "string" && SHOWN.test(c);
}

// Orca's tool categories (shared/native-chat/tools/native-chat-tool-icon.ts), Claude's names.
const COMMAND_TOOLS = new Set(["bash", "shell", "powershell", "terminal", "execute", "run_command", "exec_command", "local_shell"]);
const EDIT_TOOLS = new Set(["edit", "multiedit", "write", "str_replace", "apply_patch", "notebookedit"]);
const BY_WORD = new Map([
  ["read", "read"], ["grep", "search"], ["glob", "search"], ["search", "search"], ["ls", "listFiles"], ["list", "listFiles"],
  ["task", "subAgentActivity"], ["agent", "subAgentActivity"], ["webfetch", "webSearch"], ["websearch", "webSearch"],
  ["web_search", "webSearch"], ["todowrite", "todoList"], ["update_plan", "todoList"],
]);

/** A call's category: read, search, listFiles, unknown (a shell command), fileChange, webSearch, mcpToolCall, subAgentActivity, todoList, other. */
export function category(name) {
  const w = String(name ?? "").trim().toLowerCase();
  if (w.startsWith("mcp__")) return "mcpToolCall";
  if (COMMAND_TOOLS.has(w)) return "unknown";
  if (EDIT_TOOLS.has(w)) return "fileChange";
  return BY_WORD.get(w) ?? "other";
}

/** Each category's glyph (Orca's lucide names; the files are in chats/icons). */
export const ICONS = {
  read: "eye", search: "search", listFiles: "folder", unknown: "square-terminal", fileChange: "pencil",
  webSearch: "globe", mcpToolCall: "plug", subAgentActivity: "bot", todoList: "list-checks", other: "wrench",
};

// Orca's sentence copy (native-chat-tool-run-sentence.ts): settled and live.
const DONE = {
  read: ["Read 1 file", "Read {n} files"], search: ["Searched 1 time", "Searched {n} times"],
  listFiles: ["Listed 1 directory", "Listed {n} directories"], unknown: ["Ran 1 command", "Ran {n} commands"],
  fileChange: ["Edited 1 file", "Edited {n} files"], webSearch: ["Searched the web 1 time", "Searched the web {n} times"],
  mcpToolCall: ["Used 1 integration", "Used {n} integrations"], subAgentActivity: ["Ran 1 agent", "Ran {n} agents"],
  todoList: ["Updated the plan", "Updated the plan {n} times"], other: ["Used 1 tool", "Used {n} tools"],
};
const LIVE = {
  read: ["Reading 1 file", "Reading {n} files"], search: ["Searching 1 time", "Searching {n} times"],
  listFiles: ["Listing 1 directory", "Listing {n} directories"], unknown: ["Running 1 command", "Running {n} commands"],
  fileChange: ["Editing 1 file", "Editing {n} files"], webSearch: ["Searching the web 1 time", "Searching the web {n} times"],
  mcpToolCall: ["Using 1 integration", "Using {n} integrations"], subAgentActivity: ["Running 1 agent", "Running {n} agents"],
  todoList: ["Updating the plan", "Updating the plan {n} times"], other: ["Using 1 tool", "Using {n} tools"],
};

/** A run's header: its categories in first-use order, "Ran 2 commands and read 1 file"
 *  ("A, b, and c" for three or more). Live: "Running …" for the run still going. */
export function runSentence(calls, live = false) {
  const counts = new Map();
  for (const c of calls) {
    const k = category(c.name);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const copy = live ? LIVE : DONE;
  const clauses = [...counts].map(([k, n], i) => {
    const s = (n === 1 ? copy[k][0] : copy[k][1]).replace("{n}", String(n));
    return i === 0 ? s : s.charAt(0).toLowerCase() + s.slice(1);
  });
  if (clauses.length <= 1) return clauses[0] ?? "";
  if (clauses.length === 2) return `${clauses[0]} and ${clauses[1]}`;
  return `${clauses.slice(0, -1).join(", ")}, and ${clauses[clauses.length - 1]}`;
}

const PRIMARY = ["query", "pattern", "directory", "command", "cmd", "url", "description", "prompt"];
const LABEL_MAX = 160;

/** A call's row label: the file it touches, else its search, command or address (Orca's describeToolInput). */
export function callLabel(input) {
  if (input == null) return "";
  if (typeof input === "string") return clip(input);
  const path = input.file_path ?? input.path ?? input.notebook_path;
  if (typeof path === "string" && path) return clip(path);
  for (const k of PRIMARY) if (typeof input[k] === "string" && input[k].trim()) return clip(input[k]);
  try { return clip(JSON.stringify(input)); } catch { return ""; }
}

function clip(s) {
  const one = String(s).replace(/\s+/g, " ").trim();
  return one.length > LABEL_MAX ? `${one.slice(0, LABEL_MAX - 1)}…` : one;
}

/** Orca's turn time: "45s", "3m 5s", "1h 2m 5s" (formatNativeChatDuration). */
export function duration(ms) {
  const total = Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 1000)) : 0;
  if (total < 60) return `${total}s`;
  const m = Math.floor(total / 60);
  if (m < 60) return `${m}m ${total % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m ${total % 60}s`;
}

/** A run's header: its calls in Orca's sentence; a run of only the agent's words (what it
 *  wrote on its screen, e.g. "answered in th80, m196") folds behind Orca's turn bar,
 *  "Worked for 2s", from the letter before it to its last word. */
export function runTitle(run, live = false) {
  if (run.calls.length) return runSentence(run.calls, live);
  if (live) return WORDS.working;
  const last = run.notes[run.notes.length - 1]?.at ?? run.at;
  return `Worked for ${duration(Math.max(1000, last - (run.since ?? run.at)))}`;
}

/**
 * The chat's feed, oldest first: letters, and between them the agent's work
 * as runs of steps (`{ type: "steps", calls, notes, since, live }`), folded:
 * the bot's answer is its letter (`qc mail reply`), never what the agent wrote
 * on its screen (`notes`, Orca folds a turn's other words behind its answer).
 * A step belongs to the gap before the first letter written after it; work
 * after the last letter is live while the agent works. Calls whose effect a
 * letter shows (the bot's `qc mail reply`) are left out; a run with nothing
 * left is too. `since`: when the letter before the run was written.
 */
export function feedOf(letters, events = [], { working = false } = {}) {
  const items = [];
  const sorted = [...letters];
  let i = 0;
  let run = null;
  const flush = () => {
    if (run && (run.calls.length || run.notes.length)) items.push(run);
    run = null;
  };
  const evs = [...events].sort((a, b) => a.at - b.at);
  let since = null;
  for (const e of evs) {
    while (i < sorted.length && (sorted[i].created_ms ?? 0) <= e.at) {
      flush();
      items.push({ type: "letter", letter: sorted[i] });
      since = sorted[i].created_ms ?? null;
      i += 1;
    }
    if (shownElsewhere(e)) continue;
    run ??= { type: "steps", calls: [], notes: [], at: e.at, since: since ?? e.at, live: false };
    if (e.kind === "tool") run.calls.push(e);
    else run.notes.push(e);
  }
  const tail = i >= sorted.length;
  if (run && tail) run.live = working;
  flush();
  for (; i < sorted.length; i += 1) items.push({ type: "letter", letter: sorted[i] });
  return items;
}

/** A run's key, steady while it grows: its first step. */
export const runKey = (run) => `${run.calls[0]?.id ?? run.notes[0]?.at ?? run.at}`;

// ---------------------------------------------------------------- open tabs

/** Where the open chats are kept (shared, persisted):
 *  `{ tabs: [{ bot, thread, draft, home, text, files }], active }`.
 *  `thread` null with a `draft` id: a new chat not sent yet (`home`: the bot's first Home Chat).
 *  `text` and `files`: what is typed and attached in its composer, not sent yet (kept while the
 *  window is closed). `active` is a tab's key. */
export const KEY_TABS = "quoterm.bots.chats";

export const tabKey = (tab) => `${tab.bot}#${tab.thread ?? tab.draft}`;

/** A tab's unsent text and files, as kept (only what there is). */
const typed = (t) => {
  const out = {};
  if (typeof t.text === "string" && t.text) out.text = t.text;
  const files = Array.isArray(t.files) ? t.files.filter((f) => typeof f === "string" && f) : [];
  if (files.length) out.files = files;
  return out;
};

/** The kept tabs, always valid. */
export function tabsOf(value) {
  const v = value && typeof value === "object" ? value : {};
  const tabs = (Array.isArray(v.tabs) ? v.tabs : [])
    .filter((t) => t && typeof t.bot === "string" && t.bot && (typeof t.thread === "string" || typeof t.draft === "string"))
    .map((t) => (t.thread ? { bot: t.bot, thread: t.thread, ...typed(t) } : { bot: t.bot, thread: null, draft: t.draft, ...(t.home ? { home: true } : {}), ...typed(t) }));
  const unique = [];
  const keys = new Set();
  for (const t of tabs) if (!keys.has(tabKey(t))) { keys.add(tabKey(t)); unique.push(t); }
  const active = typeof v.active === "string" && keys.has(v.active) ? v.active : unique.length ? tabKey(unique[unique.length - 1]) : null;
  return { tabs: unique, active };
}

/** Opens (or shows) a chat's tab. */
export function withChat(value, bot, thread) {
  const s = tabsOf(value);
  const tab = { bot, thread };
  if (!s.tabs.some((t) => tabKey(t) === tabKey(tab))) s.tabs.push(tab);
  return { tabs: s.tabs, active: tabKey(tab) };
}

/** A new chat's tab with nothing sent yet: one per bot (another "+" shows it again). `home`: the
 *  bot has no Home Chat yet, and this letter opens it (`qc mail send bot:<id>`, no --new). */
export function withDraft(value, bot, id, home = false) {
  const s = tabsOf(value);
  const had = s.tabs.find((t) => t.bot === bot && !t.thread && Boolean(t.home) === home);
  const tab = had ?? { bot, thread: null, draft: id, ...(home ? { home: true } : {}) };
  if (!had) s.tabs.push(tab);
  return { tabs: s.tabs, active: tabKey(tab) };
}

/** A tab's unsent text and files (none: nothing kept). */
export function withTyped(value, key, text, files = []) {
  const s = tabsOf(value);
  const tabs = s.tabs.map((t) => {
    if (tabKey(t) !== key) return t;
    const { text: _t, files: _f, ...rest } = t;
    return { ...rest, ...typed({ text, files }) };
  });
  return { tabs, active: s.active };
}

/** What a tab keeps typed: `{ text, files }`. */
export function typedOf(value, key) {
  const t = tabsOf(value).tabs.find((x) => tabKey(x) === key);
  return { text: t?.text ?? "", files: t?.files ?? [] };
}

/** The draft became a chat: its tab now shows that thread, in its place. The tab in front
 *  stays in front (another one may have been picked while the letter went). */
export function sentDraft(value, key, thread) {
  const s = tabsOf(value);
  const at = s.tabs.findIndex((t) => tabKey(t) === key);
  if (at < 0) return s;
  const { draft: _d, home: _h, ...kept } = s.tabs[at];
  const tab = { ...kept, thread };
  const tabs = s.tabs.filter((t, j) => j === at || tabKey(t) !== tabKey(tab));
  tabs[tabs.findIndex((t) => tabKey(t) === key)] = tab;
  return { tabs, active: s.active === key ? tabKey(tab) : s.active };
}

/** Closes a tab: its neighbour shows (the one after it, else before). */
export function withoutTab(value, key) {
  const s = tabsOf(value);
  const at = s.tabs.findIndex((t) => tabKey(t) === key);
  if (at < 0) return s;
  const tabs = s.tabs.filter((_, j) => j !== at);
  const active = s.active !== key ? s.active : tabs.length ? tabKey(tabs[Math.min(at, tabs.length - 1)]) : null;
  return { tabs, active };
}
