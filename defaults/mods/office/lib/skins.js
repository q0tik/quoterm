// Skin packs and the person's choices («Оформление»), after Pixel Office's
// editor/skins.ts and editor/theme.ts. A pack is one JSON file (skins/*.json,
// listed in skins/index.json; the person's own in <app home>/office/skins/):
// a manifest, an optional theme (palette, floors drawn as others, rug and
// plant variants: «Дневной офис», «Тёмный лофт») and variants one may pick for
// a room's floor or walls or for one piece of furniture. A bad pack or a bad
// variant is a line naming the file and the field; the office never breaks
// on it. Pure, but `loadPacks`, which reads through the function it is given.
//
// The choices live in shared "quoterm.office.decor":
//   { v: 1, rooms: { <room>: { floor?, wall? } }, items: { <item key>: variant }, off: [item key] }
// a variant `<pack>:<id>` or `builtin:<target>:<base>`; `off` the lamps
// switched off. Choices whose pack is gone are dropped.

export const SKIN_FORMAT = 1;
export const DECOR = "quoterm.office.decor";
/** The themes the packs have, for Settings → Office: [{ id, name }]. */
export const THEMES = "quoterm.office.themes";

export const FLOORS = ["wood", "parquet", "carpet-red", "carpet-blue", "carpet-green", "tile", "concrete", "marble", "raised"];
export const WALLS = ["plain", "navy", "stripes", "rose", "sage", "bare"];
export const RUG_VARIANTS = ["red", "blue", "cream"];
export const PLANT_VARIANTS = ["leafy", "cactus"];

export const FLOOR_NAMES = {
  wood: "Дерево", parquet: "Паркет", "carpet-red": "Красный ковролин", "carpet-blue": "Синий ковролин", "carpet-green": "Зелёный ковролин",
  tile: "Плитка", concrete: "Бетон", marble: "Мрамор", raised: "Фальшпол",
};
export const WALL_NAMES = { plain: "Светлая штукатурка", navy: "Тёмно-синие", stripes: "Обои в полоску", rose: "Розовые", sage: "Шалфей", bare: "Голая штукатурка" };

/** Built-in pictures a piece of furniture switches between (its `variant` in the map). */
export const BUILTIN_ITEMS = {
  rug: [["red", "Красный"], ["blue", "Синий"], ["cream", "Кремовый"]],
  plant: [["", "Куст"], ["cactus", "Кактус"]],
  "big-plant": [["", "Куст"], ["cactus", "Кактус"]],
  desk: [["", "Обычный"], ["multi", "Три монитора"], ["phone", "С телефоном"], ["tidy", "Аккуратный, с ежедневником"], ["boxed", "С коробкой"]],
  whiteboard: [["", "Заметки"], ["arch", "Схема архитектуры"]],
  "floor-lamp": [["", "Торшер с абажуром"], ["arc", "Дуговой торшер"], ["paper", "Бумажный фонарь"]],
  "wall-lamp": [["", "Бра с абажуром"], ["globe", "Бра-шар"], ["bulb", "Лампочка на проводе"]],
  "desk-lamp": [["", "Банкирская лампа"], ["arm", "Лампа на ножке"]],
  candles: [["", "Три свечи"], ["jar", "Свеча в банке"]],
  garland: [["", "Тёплая гирлянда"], ["rainbow", "Разноцветная гирлянда"]],
  "neon-sign": [["", "Неон: чашка кофе"], ["heart", "Неон: сердце"], ["247", "Неон: 24/7"]],
  "night-light": [["", "Ночник-луна"], ["star", "Ночник-звезда"]],
};

/** Furniture types a variant may target (Pixel Office's catalog). */
export const FURNITURE_TYPES = [
  "desk", "ceo-desk", "chair", "armchair", "sofa", "loveseat", "coffee-table", "kitchen-table", "counter", "sink", "stove",
  "coffee-machine", "fridge", "water-cooler", "printer", "plant", "big-plant", "bookshelf", "rug", "server-rack", "trophy",
  "flowers", "boxes", "ladder", "paint", "aquarium", "pet-bed", "pet-bowl", "bird-cage", "floor-lamp", "wall-lamp",
  "desk-lamp", "candles", "garland", "neon-sign", "night-light", "microwave", "device-stand",
];
/** Lamps: their look may say how they shine; the person may switch them off. */
export const LIGHT_TARGETS = new Set(["floor-lamp", "wall-lamp", "desk-lamp", "candles", "garland", "neon-sign", "night-light"]);
/** Things on a wall take no sprite (only a palette). */
const WALL_MOUNTED = new Set(["wall-lamp", "garland", "neon-sign"]);
/** Footprints in tiles, for a sprite's limits (catalog.ts). */
const FOOTPRINT = { desk: [2, 1], "ceo-desk": [4, 2], sofa: [3, 1], loveseat: [2, 1], "coffee-table": [2, 1], "kitchen-table": [2, 2], counter: [3, 1], bookshelf: [2, 1], rug: [4, 3], "server-rack": [1, 1], aquarium: [2, 1] };

const COLOR = /^#[0-9a-f]{6}$/i;
const ID = /^[a-z0-9][a-z0-9-]*$/;
const isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
/** A palette entry's name: Pixel Office's are camelCase words (docs/skin-packs.md lists them). */
const PALETTE_KEY = /^[a-z][a-zA-Z0-9]*$/;

/** The built-in looks: every floor, every wall style, the furniture's own variants. */
export function builtinVariants() {
  const out = [];
  for (const f of FLOORS) out.push({ id: `builtin:floor:${f}`, name: FLOOR_NAMES[f], target: "floor", pack: "builtin", base: f });
  for (const w of WALLS) out.push({ id: `builtin:wall:${w}`, name: WALL_NAMES[w], target: "wall", pack: "builtin", base: w });
  for (const [type, list] of Object.entries(BUILTIN_ITEMS)) {
    for (const [base, name] of list) out.push({ id: `builtin:${type}:${base || "plain"}`, name, target: type, pack: "builtin", base });
  }
  return out;
}

function spriteLimits(target) {
  if (target === "floor") return { w: 16, h: 16 };
  if (target === "wall" || WALL_MOUNTED.has(target)) return null;
  if (target === "chair") return { w: 16, h: 16 };
  const [w, h] = FOOTPRINT[target] ?? [1, 1];
  return { w: w * 16, h: h * 16 + 20 };
}

function parsePalette(raw, at, field, keys) {
  if (raw === undefined) return undefined;
  if (!isObj(raw)) {
    at(field, 'ожидается объект { "<цвет палитры>": "#rrggbb" }');
    return undefined;
  }
  const out = {};
  for (const [key, value] of Object.entries(raw)) {
    const known = keys ? keys.has(key) : PALETTE_KEY.test(key);
    if (!known || key === "books") at(`${field}.${key}`, "нет такого цвета в палитре (см. docs/skin-packs.md)");
    else if (typeof value !== "string" || !COLOR.test(value)) at(`${field}.${key}`, `${JSON.stringify(value)} — ожидается "#rrggbb"`);
    else out[key] = value;
  }
  return out;
}

function parseSprite(raw, target, at, field) {
  const limits = spriteLimits(target);
  if (!limits) return at(field, `спрайт для «${target}» не поддерживается: только палитра`), undefined;
  if (!isObj(raw)) return at(field, 'ожидается объект { "w", "h", "legend", "rows" }'), undefined;
  const { w, h } = raw;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > limits.w || h > limits.h) {
    return at(field, `размер ${JSON.stringify(w)}×${JSON.stringify(h)}: целые, не больше ${limits.w}×${limits.h}`), undefined;
  }
  if (!isObj(raw.legend)) return at(`${field}.legend`, 'ожидается объект { "a": "#rrggbb" | "@цветПалитры" }'), undefined;
  const legend = {};
  for (const [ch, color] of Object.entries(raw.legend)) {
    if ([...ch].length !== 1 || ch === "." || ch === " ") at(`${field}.legend.${ch}`, "ключ — один символ, кроме «.» и пробела (они прозрачные)");
    else if (typeof color === "string" && (COLOR.test(color) || (color.startsWith("@") && PALETTE_KEY.test(color.slice(1)) && color !== "@books"))) legend[ch] = color;
    else at(`${field}.legend.${ch}`, `${JSON.stringify(color)} — ожидается "#rrggbb" или "@цветПалитры"`);
  }
  const rows = raw.rows;
  if (!Array.isArray(rows) || rows.length !== h) return at(`${field}.rows`, `ожидается ${h} строк`), undefined;
  let ok = true;
  rows.forEach((row, i) => {
    if (!ok) return;
    if (typeof row !== "string" || [...row].length !== w) {
      at(`${field}.rows[${i}]`, `ожидается строка из ${w} символов`);
      ok = false;
      return;
    }
    for (const ch of row) {
      if (ch !== "." && ch !== " " && !(ch in legend)) {
        at(`${field}.rows[${i}]`, `символ «${ch}» не описан в legend`);
        ok = false;
        return;
      }
    }
  });
  return ok ? { w, h, legend, rows } : undefined;
}

/** A pack's `theme`: palette, floors drawn as others, rug and plant. */
function parseTheme(raw, id, name, at, keys) {
  if (!isObj(raw)) return at("theme", "ожидается объект { palette, floors, furniture }"), null;
  const before = at.count();
  const palette = {};
  if (raw.palette !== undefined && !isObj(raw.palette)) at("theme.palette", 'ожидается объект { "<цвет>": "#rrggbb" }');
  for (const [key, value] of Object.entries(isObj(raw.palette) ? raw.palette : {})) {
    const known = keys ? keys.has(key) : PALETTE_KEY.test(key);
    if (!known) at(`theme.palette.${key}`, "нет такого цвета в палитре");
    else if (key === "books") {
      if (Array.isArray(value) && value.length > 0 && value.every((c) => typeof c === "string" && COLOR.test(c))) palette.books = value;
      else at("theme.palette.books", 'ожидается непустой массив "#rrggbb"');
    } else if (typeof value === "string" && COLOR.test(value)) palette[key] = value;
    else at(`theme.palette.${key}`, `${JSON.stringify(value)} — ожидается "#rrggbb"`);
  }
  const floors = {};
  for (const [from, to] of Object.entries(isObj(raw.floors) ? raw.floors : {})) {
    if (!FLOORS.includes(from) || !FLOORS.includes(String(to))) at(`theme.floors.${from}`, `пол «${String(to)}»: есть только ${FLOORS.join(", ")}`);
    else floors[from] = to;
  }
  const furniture = {};
  const f = isObj(raw.furniture) ? raw.furniture : {};
  if (f.rug !== undefined) {
    if (RUG_VARIANTS.includes(f.rug)) furniture.rug = f.rug;
    else at("theme.furniture.rug", `ожидается одно из: ${RUG_VARIANTS.join(", ")}`);
  }
  if (f.plant !== undefined) {
    if (PLANT_VARIANTS.includes(f.plant)) furniture.plant = f.plant;
    else at("theme.furniture.plant", `ожидается одно из: ${PLANT_VARIANTS.join(", ")}`);
  }
  return at.count() > before ? null : { id, name, palette, floors, furniture };
}

/**
 * One pack file. `keys`: the palette's entries (a Set) when known, else any
 * camelCase name passes. Returns `{ pack | null, errors }`; a bad variant is
 * skipped, the rest of the pack loads. Characters and accessories are the
 * look picker's: kept as they are, not checked here.
 */
export function parsePack(raw, file, { keys = null } = {}) {
  const errors = [];
  const at = (field, message) => errors.push(`${file}: ${field}: ${message}`);
  at.count = () => errors.length;
  if (!isObj(raw)) return { pack: null, errors: [`${file}: ожидается JSON-объект`] };
  if (raw.format !== SKIN_FORMAT) at("format", `должно быть ${SKIN_FORMAT}`);
  const id = typeof raw.id === "string" && ID.test(raw.id) && raw.id !== "builtin" ? raw.id : (at("id", "латиница в нижнем регистре, цифры и «-» (не «builtin»)"), "");
  const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : (at("name", "нужно название"), "");
  if (errors.length) return { pack: null, errors };
  const theme = raw.theme === undefined ? null : parseTheme(raw.theme, id, name, at, keys);
  const variants = [];
  const list = raw.variants === undefined ? [] : Array.isArray(raw.variants) ? raw.variants : (at("variants", "ожидается массив"), []);
  const seen = new Set();
  list.forEach((entry, i) => {
    const field = `variants[${i}]`;
    const before = errors.length;
    if (!isObj(entry)) return at(field, "ожидается объект");
    const vid = typeof entry.id === "string" && ID.test(entry.id) ? entry.id : (at(`${field}.id`, "латиница в нижнем регистре, цифры и «-»"), "");
    if (vid && seen.has(vid)) at(`${field}.id`, `«${vid}» уже есть в этом пакете`);
    const vname = typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : (at(`${field}.name`, "нужно название"), "");
    const target = entry.target;
    if (target !== "floor" && target !== "wall" && !FURNITURE_TYPES.includes(target)) {
      return at(`${field}.target`, `${JSON.stringify(target)} — ожидается "floor", "wall" или тип мебели (desk, sofa, server-rack…)`);
    }
    let base;
    if (entry.base !== undefined) {
      const known = target === "floor" ? FLOORS : target === "wall" ? WALLS : (BUILTIN_ITEMS[target] ?? [["", ""]]).map(([b]) => b);
      if (typeof entry.base !== "string" || !known.includes(entry.base)) at(`${field}.base`, `${JSON.stringify(entry.base)} — есть: ${known.map((k) => k || '""').join(", ")}`);
      else base = entry.base;
    } else if ((target === "floor" || target === "wall") && entry.sprite === undefined) {
      at(`${field}.base`, `для «${target}» нужен base (${target === "floor" ? "вид пола" : "стиль стены"}) или sprite`);
    }
    const palette = parsePalette(entry.palette, at, `${field}.palette`, keys);
    const sprite = entry.sprite === undefined ? undefined : parseSprite(entry.sprite, target, at, `${field}.sprite`);
    let light;
    if (entry.light !== undefined) {
      if (!LIGHT_TARGETS.has(target)) at(`${field}.light`, `свет бывает только у светильников: ${[...LIGHT_TARGETS].join(", ")}`);
      else if (!isObj(entry.light)) at(`${field}.light`, 'ожидается объект { "color": "#rrggbb", "radius": 8–96 }');
      else {
        light = {};
        const { color, radius } = entry.light;
        if (color !== undefined) {
          if (typeof color === "string" && COLOR.test(color)) light.color = color;
          else at(`${field}.light.color`, `${JSON.stringify(color)} — ожидается "#rrggbb"`);
        }
        if (radius !== undefined) {
          if (Number.isInteger(radius) && radius >= 8 && radius <= 96) light.radius = radius;
          else at(`${field}.light.radius`, `${JSON.stringify(radius)} — целое от 8 до 96 (пиксели)`);
        }
      }
    }
    if (!palette && !sprite && base === undefined && !light) at(field, "нужно хотя бы одно: base, palette, sprite или light");
    if (errors.length > before) return;
    seen.add(vid);
    variants.push({ id: `${id}:${vid}`, name: vname, target, pack: id, ...(base !== undefined ? { base } : {}), ...(palette ? { palette } : {}), ...(sprite ? { sprite } : {}), ...(light ? { light } : {}) });
  });
  const extra = {};
  if (Array.isArray(raw.characters)) extra.characters = raw.characters;
  if (Array.isArray(raw.accessories)) extra.accessories = raw.accessories;
  return { pack: { id, name, author: typeof raw.author === "string" ? raw.author : "", license: typeof raw.license === "string" ? raw.license : "", theme, variants, ...extra }, errors };
}

/**
 * Every pack an index lists, from each folder in turn (the shipped one, then
 * the person's). `read(folder, file)` → the parsed JSON, or throws; a folder
 * without an index is skipped quietly. The first pack of an id wins.
 */
export async function loadPacks(read, folders, opts = {}) {
  const packs = [];
  const errors = [];
  for (const folder of folders) {
    let files;
    try {
      files = await read(folder, "index.json");
    } catch (err) {
      if (folder.required) errors.push(`${folder.name}/index.json: ${err?.message ?? err}`);
      continue;
    }
    if (files == null) continue;
    if (!Array.isArray(files)) {
      errors.push(`${folder.name}/index.json: ожидается массив имён файлов`);
      continue;
    }
    for (const file of files) {
      if (typeof file !== "string" || !/^[a-z0-9-]+\.json$/.test(file)) {
        errors.push(`${folder.name}/index.json: ${JSON.stringify(file)} — ожидается имя файла вида "loft.json"`);
        continue;
      }
      try {
        const { pack, errors: e } = parsePack(await read(folder, file), `${folder.name}/${file}`, opts);
        errors.push(...e);
        if (pack && packs.some((p) => p.id === pack.id)) errors.push(`${folder.name}/${file}: id «${pack.id}» уже есть`);
        else if (pack) packs.push({ ...pack, from: folder.name, file });
      } catch (err) {
        errors.push(`${folder.name}/${file}: ${err?.message ?? err}`);
      }
    }
  }
  return { packs, errors };
}

/** Every look one may pick: the built-in ones first, then each pack's, in pack order. */
export const allVariants = (packs) => [...builtinVariants(), ...packs.flatMap((p) => p.variants)];
export const variantsFor = (all, target) => all.filter((v) => v.target === target);

/** The themes packs bring, the built-in day first. */
export const DAY = { id: "day", name: "Дневной офис", palette: {}, floors: {}, furniture: {} };
export function themesOf(packs) {
  const out = packs.filter((p) => p.theme).map((p) => p.theme);
  return out.some((t) => t.id === "day") ? out : [DAY, ...out];
}
/** The chosen theme, or the first when it is unknown. */
export const pickTheme = (themes, id) => themes.find((t) => t.id === id) ?? themes[0] ?? DAY;

// ---- the choices

export const emptyDecor = () => ({ rooms: {}, items: {}, off: [] });

/** One piece of furniture's stable name: its room, type and tile (as the plugin's storage). */
export const itemKey = (item) => `${item.room}:${item.type}:${item.x},${item.y}`;

/** A stored choice, field by field; unknown variants are dropped (a pack may have gone). `known`: a Set of ids, or null for any. */
export function parseDecor(raw, known = null) {
  const out = emptyDecor();
  if (!isObj(raw)) return out;
  const ok = (v) => typeof v === "string" && v.length > 0 && (!known || known.has(v));
  if (isObj(raw.rooms)) {
    for (const [room, v] of Object.entries(raw.rooms)) {
      if (!isObj(v)) continue;
      const r = {};
      if (ok(v.floor)) r.floor = v.floor;
      if (ok(v.wall)) r.wall = v.wall;
      if (r.floor || r.wall) out.rooms[room] = r;
    }
  }
  if (isObj(raw.items)) for (const [k, v] of Object.entries(raw.items)) if (ok(v)) out.items[k] = v;
  if (Array.isArray(raw.off)) out.off = [...new Set(raw.off.filter((k) => typeof k === "string" && k.length > 0 && k.length < 200))].sort();
  return out;
}

export const serializeDecor = (d) => ({ v: 1, rooms: JSON.parse(JSON.stringify(d.rooms)), items: { ...d.items }, off: [...d.off] });
const copy = (d) => ({ rooms: JSON.parse(JSON.stringify(d.rooms)), items: { ...d.items }, off: [...d.off] });

/** Sets (or with null clears) a room's floor or walls. */
export function chooseRoom(d, room, part, variant) {
  const next = copy(d);
  const r = { ...(next.rooms[room] ?? {}) };
  if (variant) r[part] = variant;
  else delete r[part];
  if (r.floor || r.wall) next.rooms[room] = r;
  else delete next.rooms[room];
  return next;
}

/** Sets (or clears) the look of the given pieces of furniture: one, or «так же для всех». */
export function chooseItems(d, keys, variant) {
  const next = copy(d);
  for (const k of keys) {
    if (variant) next.items[k] = variant;
    else delete next.items[k];
  }
  return next;
}

/** Switches a lamp on or off by its item key. */
export function switchLight(d, key, on) {
  const next = copy(d);
  const off = new Set(next.off);
  if (on) off.delete(key);
  else off.add(key);
  next.off = [...off].sort();
  return next;
}
