// The skin packs, read while the app runs: the built-in ones (Pixel Office's
// own, mods/office/packs/skins) and the person's (~/.config/quoterm/office/
// skins), each listed by its folder's index.json as the plugin lists them. A
// file of the person's with the same name takes the built-in one's place.
// Their characters and accessories go to the art (looks.addPack), so the look
// picker and the office draw them; decor and themes read `packs()`.
import { readBuiltinJson, readJson, readUserJson } from "./config.js";
import { addPack } from "./art.js";

let loaded = [];
let errors = [];

/** The packs read last: [{ file, id, json, from: "user" | "builtin", path }]. */
export const packs = () => loaded;
/** What could not be read, in words: [] when all went well. */
export const packErrors = () => errors;

const list = (v) => (Array.isArray(v) ? v : Array.isArray(v?.packs) ? v.packs : []).map((x) => (typeof x === "string" ? x : x?.file)).filter((f) => typeof f === "string" && /^[A-Za-z0-9._-]+\.json$/.test(f));

/** Reads every pack again and hands its characters and accessories to the art. */
export async function loadPacks() {
  const [user, builtin] = await Promise.all([readUserJson("skins/index.json"), readBuiltinJson("skins/index.json")]);
  // The built-in index is the plugin's; a person's index adds to it.
  const files = [...new Set([...list(builtin?.value), ...list(user?.value)])];
  const out = [];
  const errs = [];
  if (user?.error) errs.push(user.error);
  for (const file of files) {
    const f = await readJson(`skins/${file}`);
    if (f.error) {
      errs.push(f.error);
      continue;
    }
    if (!f.value) continue;
    const id = typeof f.value.id === "string" && f.value.id ? f.value.id : file.replace(/\.json$/, "");
    try {
      addPack(id, f.value);
    } catch (e) {
      errs.push(`skins/${file}: ${e?.message ?? e}`);
      continue;
    }
    out.push({ file, id, json: f.value, from: f.from, path: f.path });
  }
  loaded = out;
  errors = errs;
  return out;
}
