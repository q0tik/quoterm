// The office's configuration: files in Pixel Office's own formats, read while
// the app runs. The person's folder (`~/.config/quoterm/office`) is laid out
// as the plugin's `office/` folder: map.json, skins/ (index.json and packs),
// animals/ (index.json and species), agents.json. What isn't there comes from
// the built-in copy of the plugin's folder (mods/office/packs, unchanged), so
// a map or a pack made for Orca works here as it is, and back.
//
// One watch for every copy and every extension: a change under the person's
// folder (or `office.reload`) bumps `version()` and calls everyone who asked
// with `onReload`. Extensions read their files with `readJson` and keep
// nothing of their own watching.
import { appHome, exec, readTextFile, watchFolder, writeTextFile } from "herdr";

/** How often to look for the person's folder while there is none. */
export const FOLDER_LOOK_MS = 5000;

/** The person's office folder. */
export const officeDir = () => `${appHome()}/office`;
/** The built-in packs: Pixel Office's `office/` folder as the plugin ships it. */
export const builtinDir = () => `${appHome()}/mods/office/packs`;

let ver = 0;
const listeners = new Set();
let watching = null;

/** Grows by one at every reload: a key for caches. */
export const version = () => ver;

/** `fn()` after every reload; returns a function that stops it. */
export function onReload(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Everyone reads their files again (a change in the folder, or `office.reload`). */
export function reload() {
  ver += 1;
  for (const fn of [...listeners]) {
    try { fn(ver); } catch (e) { console.error(`office: a reload listener failed: ${e?.message ?? e}`); }
  }
}

/** Starts the one watch on the person's folder, once for all copies (the scene does it). */
export function watch(cx) {
  if (watching) return;
  watching = true;
  cx.spawn(async (next) => {
    for (;;) {
      let changed;
      try {
        changed = await watchFolder(officeDir());
      } catch {
        // No folder yet: look again in a while. When it appears, what was put
        // in it before the watch began is read at once.
        await next.sleep(FOLDER_LOOK_MS);
        const r = await exec("test", ["-d", officeDir()]).catch(() => null);
        if (r?.code === 0) {
          reload();
          next.notify();
        }
        continue;
      }
      if (changed?.length) {
        reload();
        next.notify();
      }
    }
  });
}

async function text(path) {
  try {
    return await readTextFile(path);
  } catch {
    return null;
  }
}

function parse(raw, path, from) {
  if (raw == null) return null;
  try {
    return { value: JSON.parse(raw), from, path, error: null };
  } catch (e) {
    return { value: null, from, path, error: `${path}: ${e?.message ?? "not JSON"}` };
  }
}

/** A file of the office (`rel` as in the plugin's folder, "skins/day.json"):
 *  the person's, else the built-in one. `{ value, from: "user" | "builtin" |
 *  null, path, error }`; a broken file says why in `error` and is not replaced
 *  by the built-in one, so the person sees their mistake. */
export async function readJson(rel) {
  const user = parse(await text(`${officeDir()}/${rel}`), `${officeDir()}/${rel}`, "user");
  if (user) return user;
  const builtin = parse(await text(`${builtinDir()}/${rel}`), `${builtinDir()}/${rel}`, "builtin");
  return builtin ?? { value: null, from: null, path: null, error: null };
}

/** Only the built-in file (Pixel Office's own). */
export const readBuiltinJson = async (rel) => parse(await text(`${builtinDir()}/${rel}`), `${builtinDir()}/${rel}`, "builtin");

/** Only the person's file (null when there is none). */
export const readUserJson = async (rel) => parse(await text(`${officeDir()}/${rel}`), `${officeDir()}/${rel}`, "user");

/** Saves a file in the person's folder, in the plugin's schema (pretty, as the plugin writes). */
export async function writeUserJson(rel, value) {
  const path = `${officeDir()}/${rel}`;
  const before = await text(path);
  await writeTextFile(path, `${JSON.stringify(value, null, 2)}\n`, before);
  return path;
}

/** For tests: forget the watch and the listeners. */
export function resetConfig() {
  ver = 0;
  listeners.clear();
  watching = null;
}
