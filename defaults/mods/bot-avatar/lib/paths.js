// QUOTERM: where a bot's avatar lives. Pure.
//
// The bots plan (quoterm-core docs/plans/bots.md §2.1, §5.3) puts a bot in
// `$XDG_CONFIG_HOME/herdr-core/bots/<id>/`: its avatar is `avatar.png`, the
// pictures made for it `avatars/<n>.png`. That folder isn't settled yet, so
// this file is the only place that names it; a caller can also hand over the
// folder itself (the mod's `folder` prop).

export const BOTS_DIR = "herdr-core/bots";
export const AVATAR = "avatar.png";
export const VARIANTS = "avatars";
/** Pictures kept per bot, as Orca keeps a session's (generated-avatar-descriptions.ts). */
export const MAX_VARIANTS = 20;
// What a bot folder is called: the plan's id, `[a-z0-9-]`.
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const isBotId = (id) => typeof id === "string" && id.length <= 64 && ID.test(id);

/** `$XDG_CONFIG_HOME` when set (absolute), else `~/.config`. */
export function configHome(xdgConfigHome, home) {
  const xdg = String(xdgConfigHome ?? "").trim();
  return xdg.startsWith("/") ? xdg.replace(/\/+$/, "") : `${home}/.config`;
}

export const botsRoot = (config) => `${config}/${BOTS_DIR}`;

/** A bot's folder: the one given, else under the bots root; null for a bad id. */
export function botFolder({ folder, config, id }) {
  if (typeof folder === "string" && folder.startsWith("/")) return folder.replace(/\/+$/, "");
  return isBotId(id) && config ? `${botsRoot(config)}/${id}` : null;
}

export const avatarFile = (folder) => `${folder}/${AVATAR}`;
export const variantsDir = (folder) => `${folder}/${VARIANTS}`;
export const variantFile = (folder, n) => `${variantsDir(folder)}/${n}.png`;

/** Images show only from the app's folder: the mod keeps copies of a bot's pictures there. */
export const previewDir = (appHome, key) => `${appHome}/data/bot-avatar/preview/${key}`;
/** The preview folder's name for a bot folder: its id, or a safe name made of its path. */
export const previewKey = (id, folder) => (isBotId(id) ? id : `f-${String(folder).replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(-60)}`);
/** A preview's path for the image's own path: relative to the app's folder, as `image()` takes it. */
export function relativeToApp(appHome, path) {
  const root = `${String(appHome).replace(/\/+$/, "")}/`;
  return typeof path === "string" && path.startsWith(root) ? path.slice(root.length) : null;
}
