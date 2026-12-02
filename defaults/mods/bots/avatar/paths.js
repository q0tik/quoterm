// QUOTERM: where a bot's avatar lives. Pure.
//
// The bots plan's frozen folder (quoterm-core docs/plans/bots.md §11.1):
// `$XDG_CONFIG_HOME/quoterm-core/bots/<id>/`, with `avatar.png` + `avatar.txt`
// (the picture and the description it was made from) and `avatars/<n>.png`
// + `<n>.txt`. The card hands over the folder (`bot.dir`, from the settings'
// lib/botfiles.js); the root and id here are only for a caller without one.

export const BOTS_DIR = "quoterm-core/bots";
/** Where a core from before the rename keeps them (`--version` says `hc …`);
 *  the renamed core moves that folder to BOTS_DIR and leaves a link. */
export const OLD_BOTS_DIR = "herdr-core/bots";
export const AVATAR = "avatar.png";
export const VARIANTS = "avatars";
/** Pictures kept per bot, as Orca keeps a session's (generated-avatar-descriptions.ts). */
export const MAX_VARIANTS = 20;
// What a bot folder is called (§11.1).
const ID = /^[a-z0-9][a-z0-9-]{0,31}$/;

export const isBotId = (id) => typeof id === "string" && ID.test(id);

/** `$XDG_CONFIG_HOME` when set (absolute), else `~/.config`. */
export function configHome(xdgConfigHome, home) {
  const xdg = String(xdgConfigHome ?? "").trim();
  return xdg.startsWith("/") ? xdg.replace(/\/+$/, "") : `${home}/.config`;
}

/** The bots folder under `config`, for a core whose `--version` said `version` (unknown: the renamed one's). */
export const botsDir = (version = "") => (/^hc\s/.test(String(version ?? "").trim()) ? OLD_BOTS_DIR : BOTS_DIR);
export const botsRoot = (config, version = "") => `${config}/${botsDir(version)}`;

/** A bot's folder: the one given, else under the bots root; null for a bad id. */
export function botFolder({ folder, config, id, version = "" }) {
  if (typeof folder === "string" && folder.startsWith("/")) return folder.replace(/\/+$/, "");
  return isBotId(id) && config ? `${botsRoot(config, version)}/${id}` : null;
}

export const avatarFile = (folder) => `${folder}/${AVATAR}`;
export const variantsDir = (folder) => `${folder}/${VARIANTS}`;
export const variantFile = (folder, n) => `${variantsDir(folder)}/${n}.png`;

/** Where New bot keeps the avatar it draws before the bot exists; Create moves it into the bot's folder. */
export const newBotDraft = (appHome) => `${appHome}/data/bots/new-bot-avatar`;

/** Images show only from the app's folder: the mod keeps copies of a bot's pictures there. */
export const previewDir = (appHome, key) => `${appHome}/data/bots/avatar-preview/${key}`;
/** The preview folder's name for a bot folder: its id, or a safe name made of its path. */
export const previewKey = (id, folder) => (isBotId(id) ? id : `f-${String(folder).replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(-60)}`);
/** A preview's path for the image's own path: relative to the app's folder, as `image()` takes it. */
export function relativeToApp(appHome, path) {
  const root = `${String(appHome).replace(/\/+$/, "")}/`;
  return typeof path === "string" && path.startsWith(root) ? path.slice(root.length) : null;
}
