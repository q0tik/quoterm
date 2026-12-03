// What the chats ask of the core and of the machine: every command line here.
// The core: `qc bots` (the bots and their conversations), `qc mail ls`
// (letters; threads carry the chat's title label), `qc mail send … --new`
// (a new chat), `qc mail ack` (read), `qc interrupt` (stop). The machine: the
// agent's Claude Code transcript, found with grep and read with tail.
import { appHome, exec, home, shared, window as appWindow } from "herdr";
import { call } from "../conversations/core.js";
import { OWNER, TITLE_LABEL, isImage, projectDir, titleFrom, titlesOf, transcriptNeedles } from "./model.js";

/** How often the sidebar and an open chat reread the core (the mail bar's pace). */
export const POLL_MS = 3000;
/** The tail of a transcript read when a chat first shows it; then only what is written to it. */
export const TRANSCRIPT_TAIL = 4 * 1024 * 1024;

export const listBots = (qc) => call(["bots"], [], qc);
export const showBot = (bot, qc) => call(["bots", "show", bot], [], qc);
/** Chats the owner started carry `from=owner`; their threads hold the titles. */
export const ownerChats = (qc) => call(["mail", "ls", "--label", `from=${OWNER}`], [], qc);
export const chatMail = (address, qc) => call(["mail", "ls", "--conversation", address], [], qc);
export const ack = (ids, qc) => call(["mail", "ack", ...ids], [], qc);
export const interrupt = (terminal, qc) => call(["interrupt", terminal], [], qc);
export const wake = (bot, thread, qc) => call(["bots", "wake", bot, thread], [], qc);

/** The owner's letter into a chat (`bot:cto#th12`); into the Home Chat before it exists, `bot:cto`. */
export const send = (to, text, qc) => call(["mail", "send"], [to, text], qc);

/** A new chat with the bot: the first letter opens it, titled by its first line. */
export const newChat = (bot, text, qc) =>
  call(["mail", "send", "--new", "--label", `${TITLE_LABEL}=${titleFrom(text)}`], [`bot:${bot}`, text], qc);

/** The thread a sent letter went into. */
export const threadOf = (json) => json?.thread ?? json?.message?.thread ?? null;

// ---------------------------------------------------------------- one read for all

// The sidebar and the chat window share one read of the core: a read younger than
// POLL_MS (or one under way) answers both. Titles never change, so the owner's
// chats (`qc mail ls --label from=owner`: every letter of them) are read again
// only when a chat the owner started has no title known yet.
const read = { at: 0, value: null, flight: null, titles: {}, asked: new Set() };

/** Forgets the shared read (tests; a core restarted elsewhere). */
export function forgetChats() {
  Object.assign(read, { at: 0, value: null, flight: null, titles: {}, asked: new Set() });
}

/** Threads the owner started with no title known that weren't looked up yet. */
function untitled(bots) {
  const out = [];
  for (const b of bots ?? []) {
    for (const c of b?.conversations ?? []) {
      if (c?.kind === "ask" && (c.from === OWNER || !c.from) && c.thread && !read.titles[c.thread] && !read.asked.has(c.thread)) out.push(c.thread);
    }
  }
  return out;
}

async function readNow(qc) {
  const b = await listBots(qc);
  const bots = b.ok && Array.isArray(b.json?.bots) ? b.json.bots : null;
  const missing = untitled(bots);
  let titlesError = null;
  if (missing.length) {
    const o = await ownerChats(qc);
    if (o.ok) {
      Object.assign(read.titles, titlesOf(o.json));
      for (const th of missing) read.asked.add(th);
    } else titlesError = o.error;
  }
  return { bots, titles: { ...read.titles }, error: b.ok ? titlesError : b.unsupported ? null : b.error };
}

/**
 * The bots with their conversations and the titles of the chats the owner
 * started: `{ bots, titles, error }` (bots null for a core without them; error:
 * what the core said when it failed). `fresh` reads now (after a letter is sent).
 * While the app's window is hidden nobody sees it, and the last read answers.
 */
export async function readChats(qc, { fresh = false } = {}) {
  if (read.flight) return read.flight;
  const hidden = appWindow()?.visible === false;
  if (read.value && (hidden || (!fresh && Date.now() - read.at < POLL_MS - 50))) return read.value;
  read.flight = readNow(qc)
    .catch((e) => ({ bots: null, titles: { ...read.titles }, error: String(e?.message ?? e) }))
    .then((v) => {
      read.value = v;
      read.at = Date.now();
      return v;
    })
    .finally(() => { read.flight = null; });
  return read.flight;
}

// ---------------------------------------------------------------- the transcript

let realHome = null;
/** The user's own home, even when the app runs with another HOME (its tests do; agents keep the real one). */
async function userHome() {
  if (realHome != null) return realHome;
  const r = await exec("sh", ["-c", 'eval echo "~$(id -un)"']).catch(() => null);
  realHome = r?.code === 0 && r.stdout.trim().startsWith("/") ? r.stdout.trim() : "";
  return realHome;
}

/** Folders Claude Code may keep the bot's transcripts in: the bot's account's, then ~/.claude. */
export async function claudeDirs(bot) {
  const out = [];
  const accounts = shared("quoterm.accounts");
  const list = Array.isArray(accounts?.accounts) ? accounts.accounts : [];
  const acc = list.find((a) => a?.provider === "claude" && a.id === bot?.account && typeof a.configDir === "string");
  if (acc && acc.configDir.startsWith("/")) out.push(acc.configDir);
  out.push(`${home()}/.claude`);
  const real = await userHome();
  if (real) out.push(`${real}/.claude`);
  return [...new Set(out)];
}

const expand = (dir, h) => (dir === "~" ? h : dir?.startsWith("~/") ? `${h}/${dir.slice(2)}` : dir);

/** Folders the chat's agent may run in: its terminal's (where the core started it), bot.md's
 *  cwd (a relative one from the bot's folder), the bot's folder. */
export function botCwds(bot, files, terminalCwd = null) {
  const out = [];
  if (terminalCwd) out.push(terminalCwd);
  const cwd = files?.fields?.cwd;
  if (cwd) {
    const e = expand(cwd, home());
    out.push(e.startsWith("/") || !bot?.dir ? e : `${bot.dir}/${e}`);
  }
  if (bot?.dir) out.push(bot.dir);
  return [...new Set(out.filter(Boolean))];
}

/** Each folder as given and as the system resolves it (/tmp is /private/tmp on a Mac, a link
 *  is its target, `a/../b` is b): Claude Code names its project folder after the real one. */
export async function resolved(dirs) {
  if (!dirs.length) return [];
  const script = 'for d in "$@"; do (cd "$d" 2>/dev/null && pwd -P); done';
  const r = await exec("sh", ["-c", script, "sh", ...dirs]).catch(() => null);
  const real = `${r?.stdout ?? ""}`.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("/"));
  return [...new Set([...dirs.filter((d) => d.startsWith("/")), ...real])];
}

// Size, change time (s) and path of each file, one a line, on a Mac and elsewhere.
const STAT = 'if [ "$(uname)" = Darwin ]; then stat -f "%z %m %N" "$@"; else stat -c "%s %Y %n" "$@"; fi 2>/dev/null';

/** `{ path, size, mtime }` (mtime in ms) of each of the files there is. */
export async function statFiles(paths) {
  if (!paths.length) return [];
  const r = await exec("sh", ["-c", STAT, "sh", ...paths]).catch(() => null);
  const out = [];
  for (const line of `${r?.stdout ?? ""}`.split("\n")) {
    const m = /^(\d+) (\d+) (.+)$/.exec(line);
    if (m) out.push({ path: m[3], size: Number(m[1]), mtime: Number(m[2]) * 1000 });
  }
  return out;
}

/**
 * The transcripts of a chat, oldest first (`{ path, size, mtime }`): of the
 * transcripts in the agent's project folders, those written to since the chat's
 * first letter (a minute's slack) that name its address or its letters. Older
 * transcripts aren't read at all, however many the folder keeps.
 */
export async function findTranscripts(bot, files, address, letters, { terminalCwd = null } = {}) {
  const dirs = await claudeDirs(bot);
  const cwds = await resolved(botCwds(bot, files, terminalCwd));
  const folders = new Set();
  for (const d of dirs) for (const cwd of cwds) folders.add(`${d}/projects/${projectDir(cwd)}`);
  const first = Math.min(Date.now(), ...letters.map((m) => m.created_ms ?? Infinity));
  const list = 'for d in "$@"; do [ -d "$d" ] && for f in "$d"/*.jsonl; do [ -f "$f" ] && printf "%s\\n" "$f"; done; done';
  const r = await exec("sh", ["-c", list, "sh", ...folders]).catch(() => null);
  const all = `${r?.stdout ?? ""}`.split("\n").filter(Boolean);
  const recent = (await statFiles(all)).filter((f) => f.mtime >= first - 60_000).sort((a, b) => a.mtime - b.mtime);
  if (!recent.length) return [];
  const needles = transcriptNeedles(address, letters).flatMap((n) => ["-e", n]);
  const g = await exec("grep", ["-l", "-F", ...needles, "--", ...recent.map((f) => f.path)]).catch(() => null);
  const hit = new Set(`${g?.stdout ?? ""}`.split("\n").filter(Boolean));
  return recent.filter((f) => hit.has(f.path));
}

/** `length` bytes of a file from byte `from`: what was written to it since the last read. */
export async function readChunk(path, from, length) {
  if (length <= 0) return "";
  const r = await exec("sh", ["-c", 'tail -c +"$2" "$1" | head -c "$3"', "sh", path, String(from + 1), String(length)]).catch(() => null);
  return r?.code === 0 ? r.stdout : "";
}

// ---------------------------------------------------------------- pictures

/** Where an attached picture is copied to show in the chat: the app draws pictures from its own folder. */
export const mediaPath = (file) => {
  let h = 0;
  for (const ch of String(file)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const ext = (/\.([a-z0-9]+)$/i.exec(file)?.[1] ?? "png").toLowerCase();
  return `.bots/chat-media/${h.toString(16)}.${ext}`;
};

/**
 * A picture's size in pixels from what `sips -g pixelWidth -g pixelHeight` (a
 * Mac) or `file -b` says, or null. `file` names a JPEG's density first
 * ("density 72x72, …, 640x480"): its size is the last W×H it says.
 */
export function sizeOf(said) {
  const s = String(said ?? "");
  const w = /pixelWidth:\s*(\d+)/.exec(s);
  const h = /pixelHeight:\s*(\d+)/.exec(s);
  if (w && h) return { w: Number(w[1]), h: Number(h[1]) };
  const all = [...s.matchAll(/(\d+)\s*x\s*(\d+)/g)].filter((m) => !/density\s*$/.test(s.slice(0, m.index)));
  const last = all.at(-1);
  return last ? { w: Number(last[1]), h: Number(last[2]) } : null;
}

/** Copies a picture into the app's folder once; resolves with `{ path, w, h }` (its path there and
 *  its size in pixels, which `image()` needs), or null. */
export async function mediaOf(file) {
  if (!isImage(file)) return null;
  const rel = mediaPath(file);
  const script = 'cd "$1" || exit 1; [ -e "$2" ] || { mkdir -p .bots/chat-media && cp "$3" "$2"; } || exit 1; '
    + 'if command -v sips >/dev/null 2>&1; then sips -g pixelWidth -g pixelHeight "$2"; else file -b "$2"; fi';
  const r = await exec("sh", ["-c", script, "sh", appHome(), rel, file]).catch(() => null);
  if (r?.code !== 0) return null;
  const size = sizeOf(r.stdout);
  return { path: rel, w: size?.w ?? 320, h: size?.h ?? 200 };
}

/** A picture's size in the chat: at most w × h, its proportions kept. */
export function fit(media, w = 320, h = 240) {
  const k = Math.min(1, w / Math.max(1, media.w), h / Math.max(1, media.h));
  return { w: Math.max(1, Math.round(media.w * k)), h: Math.max(1, Math.round(media.h * k)) };
}
