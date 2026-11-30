// QUOTERM: what a bot made in Orca brings to its avatar: the description its
// picture was made from, and the picture itself. Read only. Pure.
//
// Orca keeps a bot in ~/.orca/bots/<folder>/ (bot.json: id, name, avatar
// "upload:<id>"; avatar.png) and the description a generated avatar was made
// from in its profile's settings, `generatedAvatarDescriptions`, keyed
// "local|<bot id>|<avatar>" (orca src/renderer/src/components/bots/
// generated-avatar-descriptions.ts). Only that key is read.

const SAFE_ID = /^[A-Za-z0-9-]{1,64}$/;
const SAFE_AVATAR = /^upload:[A-Za-z0-9]{1,64}$/;

export const orcaBotsDir = (home) => `${home}/.orca/bots`;

/** Where Orca keeps its profile state, per platform (Electron's userData). */
export function orcaStateDb(home, platform) {
  const data = platform === "macos" ? `${home}/Library/Application Support/orca` : `${home}/.config/orca`;
  return `${data}/profiles/local-default/profile-state.db`;
}

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** An Orca bot.json's id, name and avatar; null when it isn't one. */
export function orcaBot(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(raw) || typeof raw.id !== "string" || !SAFE_ID.test(raw.id)) return null;
  return {
    id: raw.id,
    name: typeof raw.name === "string" ? raw.name.trim() : "",
    avatar: typeof raw.avatar === "string" && SAFE_AVATAR.test(raw.avatar) ? raw.avatar : null,
  };
}

/** The sqlite3 query for a bot's avatar description: its avatar's first, else any of the bot's. */
export function descriptionQuery(bot) {
  if (!bot || !SAFE_ID.test(bot.id)) return null;
  const all = "json_each((select payload from profile_state_documents where domain = 'settings'), '$.generatedAvatarDescriptions')";
  const exact = bot.avatar && SAFE_AVATAR.test(bot.avatar) ? `local|${bot.id}|${bot.avatar}` : "";
  return `select value from ${all} where key like 'local|${bot.id}|%' order by key = '${exact}' desc limit 1;`;
}

/** The description from `sqlite3 -json` output; null for none. */
export function descriptionFrom(stdout) {
  try {
    const rows = JSON.parse(stdout || "[]");
    const value = Array.isArray(rows) ? rows[0]?.value : null;
    return typeof value === "string" && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}
