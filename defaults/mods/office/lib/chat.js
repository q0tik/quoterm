// A bot's current chat for the plugin's bot panel («Текущий чат»): in Orca its
// chats; in Quoterm the bot's conversations as the core lists them (`qc bots
// --json`: kind, thread, address, at_ms…) and the last letter the bot wrote
// in the latest one (`qc mail ls --conversation`). Pure: tests call it.

/** As the plugin clips them (src/extras.ts). */
export const LAST_SAID_MAX = 280;
export const TITLE_MAX = 120;

const clip = (text, max) => {
  const flat = String(text).replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
};

/** The bot's open conversations (not archived), the latest first. */
export function openChats(bot) {
  return (bot?.conversations ?? []).filter((c) => c && c.thread && !c.archived).sort((a, b) => (b.at_ms ?? 0) - (a.at_ms ?? 0));
}

/** What a conversation is about, in the panel's words. */
export function chatTitle(c) {
  switch (c?.kind) {
    case "direct": return "прямой разговор с вами";
    case "task": return c.title ? `задача ${c.item ?? ""} · ${c.title}`.replace("  ", " ") : `задача ${c.item ?? c.thread}`;
    case "routine": return `рутина ${c.routine ?? c.thread}`;
    case "ask": return c.from ? `вопрос от ${c.from}` : `вопрос ${c.thread}`;
    default: return String(c?.thread ?? "без названия");
  }
}

/**
 * The plugin's `ChatAnswer` for `bot` (an entry of `qc bots --json`, or null),
 * `letters` the latest conversation's letters (null: the core didn't say).
 */
export function currentChat(bot, letters) {
  if (!bot) return { ok: false, reason: "ядро не знает этого бота" };
  const open = openChats(bot);
  if (!open.length) return { ok: false, reason: "нет открытых чатов" };
  const c = open[0];
  const address = c.address ?? `bot:${bot.id}#${c.thread}`;
  const said = (letters ?? [])
    .filter((m) => m && m.from === address && typeof m.text === "string" && m.text.trim())
    .sort((a, b) => (a.created_ms ?? 0) - (b.created_ms ?? 0))
    .at(-1)?.text;
  return { ok: true, title: clip(chatTitle(c), TITLE_MAX), lastSaid: said ? clip(said, LAST_SAID_MAX) : "", at: c.at_ms ?? null, chats: open.length };
}
