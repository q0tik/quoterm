// What the chats ask of the core and of the machine: every command line here.
// The core: `qc bots` (the bots and their conversations), `qc mail ls`
// (letters; threads carry the chat's title label), `qc mail send … --new`
// (a new chat), `qc mail ack` (read), `qc interrupt` (stop). The machine: the
// agent's Claude Code transcript, found with grep and read with tail.
import { appHome, exec, home, shared } from "herdr";
import { call } from "../conversations/core.js";
import { OWNER, TITLE_LABEL, isImage, projectDir, titleFrom, titlesOf, transcriptNeedles } from "./model.js";

/** How often the sidebar and an open chat reread the core (the mail bar's pace). */
export const POLL_MS = 3000;
/** The tail of a transcript read on each look; older steps fall off a very long chat. */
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

/**
 * The bots with their conversations and the titles of the chats the owner
 * started: `{ bots, titles, error }` (bots null for a core without them).
 */
export async function readChats(qc) {
  const [b, o] = await Promise.all([listBots(qc), ownerChats(qc)]);
  return {
    bots: b.ok && Array.isArray(b.json?.bots) ? b.json.bots : null,
    titles: o.ok ? titlesOf(o.json) : null,
    error: b.ok ? null : b.error,
  };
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

/** Folders the bot's agents run in: bot.md's cwd, else the bot's folder. */
export function botCwds(bot, files) {
  const out = [];
  const cwd = files?.fields?.cwd;
  if (cwd) out.push(expand(cwd, home()));
  if (bot?.dir) out.push(bot.dir);
  return [...new Set(out.filter(Boolean))];
}

/** The transcripts of a chat, oldest first: the files that name its address or its letters. */
export async function findTranscripts(bot, files, address, letters) {
  const dirs = await claudeDirs(bot);
  const folders = [];
  for (const d of dirs) for (const cwd of botCwds(bot, files)) folders.push(`${d}/projects/${projectDir(cwd)}`);
  const needles = transcriptNeedles(address, letters).flatMap((n) => ["-e", n]);
  // grep -l over each folder's transcripts, newest last; a missing folder says nothing.
  const script = 'for d in "$@"; do [ -d "$d" ] && ls -tr "$d"/*.jsonl 2>/dev/null; done';
  const r = await exec("sh", ["-c", script, "sh", ...folders]).catch(() => null);
  const all = (r?.stdout ?? "").split("\n").filter(Boolean);
  if (!all.length) return [];
  const g = await exec("grep", ["-l", "-F", ...needles, "--", ...all]).catch(() => null);
  const hit = new Set((g?.stdout ?? "").split("\n").filter(Boolean));
  return all.filter((f) => hit.has(f));
}

/** A transcript's tail (the newest TRANSCRIPT_TAIL bytes; the cut first line is dropped by the parser). */
export async function readTranscript(path) {
  const r = await exec("tail", ["-c", String(TRANSCRIPT_TAIL), path]).catch(() => null);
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

/** Copies a picture into the app's folder once; resolves with `{ path, w, h }` (its path there and
 *  its size in pixels, which `image()` needs), or null. */
export async function mediaOf(file) {
  if (!isImage(file)) return null;
  const rel = mediaPath(file);
  const script = 'cd "$1" || exit 1; [ -e "$2" ] || { mkdir -p .bots/chat-media && cp "$3" "$2"; } || exit 1; file -b "$2"';
  const r = await exec("sh", ["-c", script, "sh", appHome(), rel, file]).catch(() => null);
  if (r?.code !== 0) return null;
  const m = /(\d+)\s*x\s*(\d+)/.exec(r.stdout ?? "");
  return { path: rel, w: m ? Number(m[1]) : 320, h: m ? Number(m[2]) : 200 };
}

/** A picture's size in the chat: at most w × h, its proportions kept. */
export function fit(media, w = 320, h = 240) {
  const k = Math.min(1, w / Math.max(1, media.w), h / Math.max(1, media.h));
  return { w: Math.max(1, Math.round(media.w * k)), h: Math.max(1, Math.round(media.h * k)) };
}
