// The office's animals as Pixel Office keeps them: one JSON file per species
// in the office folder's animals/ (listed in animals/index.json), the
// person's over the built-in ones (lib/scene/config.js). A species file made
// for Orca works here as it is, and back: this is the plugin's own reader
// (engine/animals.ts, v0.7.8: parseSpecies, loadSpecies, parseAnimalChoices),
// with its checks and its words for a mistake. A broken file loads nothing
// and says why; the others still come.
//
// The person's choices (each animal off, or in another coat) are the plugin's
// too: `{ "<species>-<animal>": { off?, coat? } }`, kept in shared
// "quoterm.office.animals".
import { readJson } from "../config.js";

export const ANIMAL_FORMAT = 1;
/** Shared state of the person's choices. */
export const PETS = "quoterm.office.animals";

/** Where a routine sends an animal. */
export const PLACES = ["anywhere", "sofa", "desk", "window", "aquarium", "bowl", "bed", "owner-door", "bot", "shoulder", "shelf", "cage"];
export const POSES = ["sit", "sleep", "lie", "perch"];
const ROOM_KINDS = ["owner", "reception", "clevel", "specialists", "team", "lounge", "corridor", "other"];

const COLOR = /^#[0-9a-f]{6}$/i;
const ID = /^[a-z0-9][a-z0-9-]*$/;
const isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

/** One species file; every mistake is a line naming the file and the field. A broken file loads nothing. */
export function parseSpecies(raw, file, paletteKeys = new Set()) {
  const errors = [];
  const at = (field, message) => errors.push(`${file}: ${field}: ${message}`);
  if (!isObj(raw)) return { species: null, errors: [`${file}: ожидается JSON-объект`] };
  if (raw.format !== ANIMAL_FORMAT) at("format", `должно быть ${ANIMAL_FORMAT}`);
  const id = typeof raw.id === "string" && ID.test(raw.id) ? raw.id : (at("id", "латиница в нижнем регистре, цифры и «-»"), "");
  const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : (at("name", "нужно название"), "");
  const moves = raw.moves === "fly" ? "fly" : raw.moves === "walk" ? "walk" : (at("moves", 'ожидается "walk" или "fly"'), "walk");
  const speed = typeof raw.speed === "number" && raw.speed > 0 && raw.speed <= 10 ? raw.speed : (at("speed", "тайлов в секунду, больше 0 и не больше 10"), 1);
  const size = Array.isArray(raw.size) ? raw.size : [];
  const [w, h] = size.length === 2 && size.every((n) => Number.isInteger(n) && n >= 4 && n <= 24) ? size : (at("size", "ожидается [ширина, высота], от 4 до 24 пикселей"), [0, 0]);
  const rooms = [];
  if (!Array.isArray(raw.rooms) || raw.rooms.length === 0) at("rooms", `ожидается непустой список из: ${ROOM_KINDS.join(", ")}`);
  else for (const r of raw.rooms) ROOM_KINDS.includes(r) ? rooms.push(r) : at("rooms", `${JSON.stringify(r)} — есть: ${ROOM_KINDS.join(", ")}`);

  // Coats: the `$name` colours of the legend, per coat.
  const coats = [];
  const slots = new Set();
  const legend = {};
  const sprites = isObj(raw.sprites) ? raw.sprites : (at("sprites", "ожидается объект { legend, walk, sit, … }"), {});
  if (!isObj(sprites.legend)) at("sprites.legend", 'ожидается объект { "a": "#rrggbb" | "@цветПалитры" | "$цветОкраса" }');
  else {
    for (const [ch, c] of Object.entries(sprites.legend)) {
      if ([...ch].length !== 1 || ch === "." || ch === " ") at(`sprites.legend.${ch}`, "ключ — один символ, кроме «.» и пробела");
      else if (typeof c === "string" && (COLOR.test(c) || (c.startsWith("@") && paletteKeys.has(c.slice(1))))) legend[ch] = c;
      else if (typeof c === "string" && /^\$[a-z][a-zA-Z0-9]*$/.test(c)) {
        legend[ch] = c;
        slots.add(c.slice(1));
      } else at(`sprites.legend.${ch}`, `${JSON.stringify(c)} — ожидается "#rrggbb", "@цветПалитры" или "$цветОкраса"`);
    }
  }
  const frames = (key, required) => {
    const list = sprites[key];
    if (list === undefined) {
      if (required) at(`sprites.${key}`, "нужен список кадров");
      return undefined;
    }
    if (!Array.isArray(list) || list.length === 0) return at(`sprites.${key}`, "ожидается непустой список кадров"), undefined;
    const out = [];
    list.forEach((frame, i) => {
      if (!Array.isArray(frame) || frame.length !== h) return at(`sprites.${key}[${i}]`, `ожидается ${h} строк`);
      for (const [j, row] of frame.entries()) {
        if (typeof row !== "string" || [...row].length !== w) return at(`sprites.${key}[${i}][${j}]`, `ожидается строка из ${w} символов`);
        for (const ch of row) if (ch !== "." && ch !== " " && !(ch in legend)) return at(`sprites.${key}[${i}][${j}]`, `символ «${ch}» не описан в legend`);
      }
      out.push(frame);
    });
    return out;
  };
  const walk = frames(moves === "fly" ? "fly" : "walk", true);
  const sit = frames("sit", true);
  const sleep = frames("sleep", false);
  const lie = frames("lie", false);
  const perch = frames("perch", false);
  if (!Array.isArray(raw.coats) || raw.coats.length === 0) at("coats", "нужен хотя бы один окрас");
  else
    raw.coats.forEach((c, i) => {
      if (!isObj(c) || typeof c.id !== "string" || !ID.test(c.id) || typeof c.name !== "string" || !isObj(c.colors)) return at(`coats[${i}]`, 'ожидается { "id", "name", "colors": { … } }');
      const colors = {};
      for (const slot of slots) {
        const v = c.colors[slot];
        if (typeof v === "string" && COLOR.test(v)) colors[slot] = v;
        else at(`coats[${i}].colors.${slot}`, 'нужен цвет "#rrggbb" для каждого $цвета легенды');
      }
      coats.push({ id: c.id, name: c.name, colors });
    });
  const instances = [];
  if (!Array.isArray(raw.instances) || raw.instances.length === 0 || raw.instances.length > 6) at("instances", "от 1 до 6 зверей этого вида");
  else
    raw.instances.forEach((it, i) => {
      if (!isObj(it) || typeof it.id !== "string" || !ID.test(it.id) || typeof it.name !== "string") return at(`instances[${i}]`, 'ожидается { "id", "name", "coat" }');
      const coat = typeof it.coat === "string" && coats.some((c) => c.id === it.coat) ? it.coat : coats[0]?.id ?? "";
      if (it.coat !== undefined && coat !== it.coat) at(`instances[${i}].coat`, `нет окраса ${JSON.stringify(it.coat)}`);
      instances.push({ id: `${id}-${it.id}`, name: it.name, coat });
    });
  const routines = [];
  if (!Array.isArray(raw.routines) || raw.routines.length === 0) at("routines", "нужна хотя бы одна рутина");
  else
    raw.routines.forEach((r, i) => {
      const f = `routines[${i}]`;
      if (!isObj(r)) return at(f, "ожидается объект");
      if (!PLACES.includes(r.at)) return at(`${f}.at`, `${JSON.stringify(r.at)} — есть: ${PLACES.join(", ")}`);
      if (!POSES.includes(r.pose)) return at(`${f}.pose`, `${JSON.stringify(r.pose)} — есть: ${POSES.join(", ")}`);
      const pose = r.pose;
      if (pose !== "sit" && !{ sleep, lie, perch }[pose]) return at(`${f}.pose`, `нет кадров sprites.${pose}`);
      const stay = Array.isArray(r.stay) && r.stay.length === 2 && r.stay.every((n) => typeof n === "number" && n > 0 && n <= 600) && r.stay[0] <= r.stay[1] ? r.stay : null;
      if (!stay) return at(`${f}.stay`, "ожидается [от, до] в секундах, до 600");
      const weight = r.weight === undefined ? 1 : typeof r.weight === "number" && r.weight > 0 ? r.weight : (at(`${f}.weight`, "число больше 0"), 0);
      if (!weight) return;
      if ((r.at === "shoulder" || r.at === "shelf" || r.at === "cage") && moves !== "fly") return at(`${f}.at`, `«${r.at}» — только для летающих (moves: "fly")`);
      routines.push({ id: typeof r.id === "string" ? r.id : `${r.at}-${i}`, at: r.at, pose, stay, weight, follow: r.follow === true });
    });
  if (errors.length || !walk || !sit) return { species: null, errors };
  return {
    species: {
      id, name,
      author: typeof raw.author === "string" ? raw.author : "",
      license: typeof raw.license === "string" ? raw.license : "",
      moves, speed, w, h, rooms, coats, instances,
      sprites: { legend, walk, sit, ...(sleep ? { sleep } : {}), ...(lie ? { lie } : {}), ...(perch ? { perch } : {}) },
      routines,
    },
    errors,
  };
}

/** animals/index.json and every species it lists; a bad file is skipped with its errors.
 *  `read(file)`: the parsed JSON of animals/<file> (throws when it can't). */
export async function loadSpecies(read, paletteKeys = new Set()) {
  let files;
  try {
    files = await read("index.json");
  } catch (error) {
    return { species: [], errors: [`animals/index.json: ${error?.message ?? error}`] };
  }
  if (!Array.isArray(files)) return { species: [], errors: ["animals/index.json: ожидается массив имён файлов"] };
  const species = [];
  const errors = [];
  for (const file of files) {
    if (typeof file !== "string" || !/^[a-z0-9-]+\.json$/.test(file)) {
      errors.push(`animals/index.json: ${JSON.stringify(file)} — ожидается имя файла вида "cat.json"`);
      continue;
    }
    try {
      const parsed = parseSpecies(await read(file), `animals/${file}`, paletteKeys);
      errors.push(...parsed.errors);
      if (parsed.species && species.some((s) => s.id === parsed.species.id)) errors.push(`animals/${file}: id «${parsed.species.id}» уже есть`);
      else if (parsed.species) species.push(parsed.species);
    } catch (error) {
      errors.push(`animals/${file}: ${error?.message ?? error}`);
    }
  }
  return { species, errors };
}

/** Reads the office's animals (config.js: the person's folder, else the built-in packs). */
export function readAnimals(paletteKeys) {
  return loadSpecies(async (file) => {
    const f = await readJson(`animals/${file}`);
    if (f.error) throw new Error(f.error);
    if (f.value == null) throw new Error("нет файла");
    return f.value;
  }, paletteKeys);
}

/** The person's choices, as the plugin reads its storage: `{ id: { off?, coat? } }`. */
export function petChoices(raw) {
  const out = {};
  if (!isObj(raw)) return out;
  for (const [id, v] of Object.entries(raw)) {
    if (!isObj(v)) continue;
    const c = {};
    if (v.off === true) c.off = true;
    if (typeof v.coat === "string") c.coat = v.coat;
    if (c.off || c.coat) out[id] = c;
  }
  return out;
}

/** Every animal of the species: `{ id, name, species, speciesName, coat, coats: [{ id, name }] }`. */
export function roster(species) {
  return (species ?? []).flatMap((sp) => sp.instances.map((it) => ({ id: it.id, name: it.name, species: sp.id, speciesName: sp.name, coat: it.coat, coats: sp.coats.map((c) => ({ id: c.id, name: c.name })) })));
}

/** Choices with one animal in `coat`, or its species' next coat when there is none (round the
 *  list). `list`: roster(species). Its own coat again keeps nothing. */
export function recoat(choices, id, coat, list) {
  const all = petChoices(choices);
  const a = list.find((x) => x.id === id);
  if (!a) return all;
  const ids = a.coats.map((c) => c.id);
  const now = ids.includes(all[id]?.coat) ? all[id].coat : a.coat;
  const next = coat ?? ids[(ids.indexOf(now) + 1) % ids.length];
  if (!ids.includes(next)) return all;
  const one = { ...all[id], coat: next };
  if (next === a.coat) delete one.coat;
  const out = { ...all, [id]: one };
  if (!one.off && !one.coat) delete out[id];
  return out;
}

/** Choices with one animal switched off, or back on. */
export function toggle(choices, id) {
  const all = petChoices(choices);
  const one = { ...all[id] };
  if (one.off) delete one.off;
  else one.off = true;
  const out = { ...all, [id]: one };
  if (!one.off && !one.coat) delete out[id];
  return out;
}
