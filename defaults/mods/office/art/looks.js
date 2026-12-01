// People and characters of the office as layers (art/palette.js), after Pixel Office (its art,
// MIT: art/LICENSE): a person (5 hair styles, the palette's skins, hairs, outfits and pants) or
// any of the 61 characters of its skin packs in any of their coats, in every pose, facing and
// frame the plugin draws, with any of its accessories as a layer of its own.
import { ACCESSORIES, CHARACTERS, EXACT, FRAMES, HANDS, KEYS, PARTS, RIG, SHAPES, VIEWS, WEAR } from "./data/looks.js";
import { LABELS } from "./data/atlas.js";
import { HAIRS, HAIR_STYLES, PANTS, SHIRTS, SKINS } from "./data/palette.js";
import { layersOf, palette, resolve, solid } from "./palette.js";

const KEY = new Map(KEYS.map((k, i) => [k, i]));
const CHAR = new Map(CHARACTERS.map((c) => [c.id, c]));

/** Frames per pose (they take turns; walking: a frame per step). */
const FRAME_COUNT = { walk: 4, read: 4, phone: 4, rock: 4, feet: 4, ball: 4, water: 4, type: 2 };
export const poseFrames = (pose) => FRAME_COUNT[pose] ?? 1;
/** Poses Pixel Office draws (CharPose), and "mini": a trainee at its laptop. */
export const POSES = ["walk", "stand", "wait", "type", "sofa", "read", "phone", "rock", "feet", "water", "ball", "window", "mini"];
/** A figure's box: 16 × 26 (a trainee 10 × 16), its feet on the bottom row. */
export const FIGURE = { w: 16, h: 26 };
export const MINI = { w: 10, h: 16 };

/** The picture key of a pose, as Pixel Office's drawCharacter reads its arguments. */
export function poseKey(pose, facing = "down", frame = 0) {
  const f4 = ((frame % 4) + 4) % 4;
  switch (pose) {
    case "walk":
      return `walk.${["down", "up", "left", "right"].includes(facing) ? facing : "down"}.${f4}`;
    case "stand":
    case "wait":
      return `${pose}.${["down", "up", "left", "right"].includes(facing) ? facing : "down"}`;
    case "type":
      return `type.${facing === "up" ? "up" : "down"}.${((frame % 2) + 2) % 2}`;
    case "sofa":
    case "mini":
      return pose;
    case "read":
    case "phone":
    case "rock":
    case "feet":
    case "ball":
      return `${pose}.${f4}`;
    case "water":
      return `water.${facing === "left" ? "left" : "right"}.${f4}`;
    case "window":
      return "stand.up";
    default:
      return "stand.down";
  }
}

function hashText(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A bot's look from its key, the same everywhere and every time (Pixel Office defaultAppearance and pantsFor). */
export function defaultLook(key) {
  const h = hashText(String(key));
  return {
    outfit: h % SHIRTS.length,
    skin: (h >>> 5) % SKINS.length,
    hair: (h >>> 9) % HAIRS.length,
    hairStyle: (h >>> 13) % 3,
    pants: (h >>> 17) % PANTS.length,
    accessory: "none",
    character: "",
    coat: "",
  };
}

/** What «Внешность» offers: characters with their coats, the palette presets, accessories. */
export const LOOK_OPTIONS = {
  characters: CHARACTERS.map((c) => ({ id: c.id, name: c.name, group: c.group, pack: c.pack, coats: c.coats.map((k) => ({ id: k.id, name: k.name })) })),
  skins: SKINS,
  hairs: HAIRS,
  outfits: SHIRTS,
  pants: PANTS,
  hairStyles: HAIR_STYLES.map((name, id) => ({ id, name })),
  accessories: [{ id: "none", name: "нет" }, ...ACCESSORIES.map((a) => ({ id: a.id, name: a.name, anchor: a.anchor }))],
};

const pick = (list, i) => list[Number.isInteger(i) && i >= 0 && i < list.length ? i : 0];

/** The colours a look gives its labels: "%skin", "%hair", "%shirt", "%shade", "%pants". */
export function lookColors(look = {}) {
  const [shirt, shade] = pick(SHIRTS, look.outfit);
  const pants = typeof look.pants === "string" ? look.pants : pick(PANTS, look.pants);
  return { skin: pick(SKINS, look.skin), hair: pick(HAIRS, look.hair), shirt, shade, pants };
}

/**
 * Someone's picture: Layer[] in the figure's box (FIGURE, or MINI for "mini").
 * `look`: { character?, coat?, skin, outfit, hair, hairStyle, pants, accessory } (indexes as
 * Pixel Office's Appearance; defaultLook(key) gives one). `opts`: { theme, phase } or { palette },
 * and `state`: the colour of a trainee's laptop light.
 */
export function figure(look = {}, pose = "stand", facing = "down", frame = 0, opts = {}) {
  const key = poseKey(pose, facing, frame);
  const k = KEY.get(key) ?? KEY.get("stand.down");
  const own = packCharacter(look.character);
  const wearOwn = packAccessory(look.accessory);
  if (own || wearOwn) return rigged(look, own, wearOwn, k, opts);
  const char = look.character ? CHAR.get(look.character) : null;
  const shape = char ? char.id : `person-${Math.min(4, Math.max(0, look.hairStyle | 0))}`;
  const coat = char ? (char.coats.find((c) => c.id === look.coat) ?? char.coats[0]).colors : null;
  const ctx = { palette: opts.palette ?? palette(opts.theme, opts.phase), look: { ...lookColors(look), state: opts.state ?? "#58b85c" }, coat };
  const wear = look.accessory && look.accessory !== "none" ? WEAR[look.accessory] : null;
  const exact = wear ? EXACT[`${shape}|${look.accessory}|${key}`] : undefined;
  if (exact !== undefined) return layersOf(FRAMES[exact], 0, ctx);
  const out = layersOf(FRAMES[SHAPES[shape][k]], 0, ctx);
  if (wear) layersOf(FRAMES[wear[k]], 0, ctx, 0, 0, out);
  return out;
}

/**
 * Typing without redrawing the picture: { base, parts, steps, color } for a look at its desk
 * facing "down" or "up". `base` is the picture with what moves between frames 0 and 1 taken out
 * (accessory included); `parts` [{ color, steps: [[x, y, w, h]…] of frame 0, of frame 1 }] the
 * moving pixels (the hands facing us, the elbows from behind); `steps` and `color` the first part.
 * null when that can't be done (an accessory over the hands): draw figure() frames instead.
 */
export function typeHands(look = {}, facing = "down", opts = {}) {
  const f = facing === "up" ? "up" : "down";
  const char = look.character ? CHAR.get(look.character) : null;
  const shape = char ? char.id : `person-${Math.min(4, Math.max(0, look.hairStyle | 0))}`;
  const h = HANDS[shape]?.[f];
  const acc = look.accessory && look.accessory !== "none" && WEAR[look.accessory] ? look.accessory : null;
  if (!h || (acc && h[1].includes(acc))) return null;
  const coat = char ? (char.coats.find((c) => c.id === look.coat) ?? char.coats[0]).colors : null;
  const ctx = { palette: opts.palette ?? palette(opts.theme, opts.phase), look: lookColors(look), coat };
  const base = layersOf(FRAMES[h[0]], 0, ctx);
  if (acc) layersOf(FRAMES[WEAR[acc][KEY.get(`type.${f}.0`)]], 0, ctx, 0, 0, base);
  const parts = h.slice(2).map(([label, s0, s1]) => ({ color: resolve(LABELS[label], ctx), steps: [s0, s1] })).filter((p) => p.color);
  return { base, parts, steps: parts[0]?.steps ?? [[], []], color: parts[0]?.color ?? null };
}

// ── Characters and accessories of packs read while the mod runs (Pixel Office's format) ──

const packChars = new Map();
const packWears = new Map();

/** A part as the plugin keeps it: { x, y, rows }; a head view is 12 × 12 at (2, 0), the trainee's head 10 × 7 at (0, 0). */
const fixed = (rows, x, y) => (Array.isArray(rows) ? { x, y, rows } : rows && Array.isArray(rows.rows) ? { x: rows.x ?? x, y: rows.y ?? y, rows: rows.rows } : null);
const free = (p) => (p && Array.isArray(p.rows) ? { x: p.x | 0, y: p.y | 0, rows: p.rows } : null);

/** A character from a pack's JSON (`characters[]`, as office/skins/*.json; or the plugin's parsed CharacterSkin), as figure() takes it. */
export function characterOf(raw, pack = raw?.pack ?? "") {
  if (!raw || typeof raw !== "object") return null;
  const id = String(raw.id ?? "").includes(":") ? raw.id : `${pack}:${raw.id}`;
  const head = raw.head ?? {};
  const tail = {};
  for (const v of ["front", "back", "side"]) if (raw.tail?.[v]) tail[v] = free(raw.tail[v]);
  return {
    id, name: raw.name ?? id, group: raw.group ?? "", pack,
    coats: raw.coats ?? [], legend: raw.legend ?? {}, body: raw.body ?? {},
    head: { front: fixed(head.front, 2, 0), back: fixed(head.back, 2, 0), side: fixed(head.side, 2, 0), sleep: fixed(head.sleep, 2, 0) },
    mini: fixed(raw.mini, 0, 0), tail, chest: free(raw.chest),
  };
}

/** An accessory from a pack's JSON (`accessories[]`: front, back, side, mini views; or the plugin's parsed `parts`). */
export function accessoryOf(raw, pack = raw?.pack ?? "") {
  if (!raw || typeof raw !== "object") return null;
  const parts = {};
  for (const v of VIEWS) { const p = free(raw.parts?.[v] ?? raw[v]); if (p) parts[v] = p; }
  return { id: raw.id, name: raw.name ?? raw.id, anchor: raw.anchor ?? "head", legend: raw.legend ?? {}, parts };
}

/**
 * Puts a pack's characters and accessories (its JSON, as office/skins/*.json) where figure() finds
 * them: characters by "<pack>:<id>", accessories by id. Built-in ones the pack leaves as they are keep
 * their atlases; a pack that changes one (or a new one) is drawn from the pack's own rows.
 */
export function addPack(pack, json) {
  for (const c of json?.characters ?? []) {
    const ch = characterOf(c, pack);
    if (!ch) continue;
    packChars.set(ch.id, ch);
    const own = CHAR.get(ch.id);
    if (own && own.sig !== hashText(JSON.stringify(c))) changed.add(ch.id);
    else changed.delete(ch.id);
  }
  for (const a of json?.accessories ?? []) {
    const w = accessoryOf(a, pack);
    if (!w?.id) continue;
    packWears.set(w.id, w);
    const own = WEAR_INFO.get(w.id);
    if (own && own.sig !== hashText(JSON.stringify(a))) changed.add(`acc:${w.id}`);
    else changed.delete(`acc:${w.id}`);
  }
}
const changed = new Set();
const WEAR_INFO = new Map(ACCESSORIES.map((a) => [a.id, a]));

/** The pack characters and accessories put there so far. */
export const packLooks = () => ({ characters: [...packChars.values()], accessories: [...packWears.values()] });

function packCharacter(c) {
  if (c && typeof c === "object") return characterOf(c);
  if (typeof c !== "string" || !c) return null;
  return !CHAR.has(c) || changed.has(c) ? (packChars.get(c) ?? null) : null;
}
function packAccessory(a) {
  if (a && typeof a === "object") return accessoryOf(a);
  if (typeof a !== "string" || a === "none") return null;
  return !WEAR[a] || changed.has(`acc:${a}`) ? (packWears.get(a) ?? null) : null;
}

/** A legend value's colour: "$" the coat, "%" the owner's look, "@" the palette, "#" as is (characters.ts colorOf). */
function legendColor(value, coat, owner, pal) {
  if (!value) return null;
  if (value[0] === "$") return coat?.[value.slice(1)] ?? null;
  if (value[0] === "%") return owner[value.slice(1)] ?? null;
  if (value[0] === "@") { const v = pal[value.slice(1)]; return typeof v === "string" ? v : null; }
  return value;
}

/** A part's pixels where the rig lays them, as runs of one colour, cut to the figure's box. */
function partLayers(part, legend, color, seg, W, H, out) {
  if (!part) return;
  const [, , mirror, cx, dy] = seg;
  const row = new Map();
  part.rows.forEach((r, ry) => {
    [...r].forEach((ch, rx) => {
      const c = color(legend[ch]);
      if (!c) return;
      const X = part.x + rx, Y = part.y + ry;
      const fx = mirror ? cx - X : X + cx, fy = Y + dy;
      if (fx < 0 || fy < 0 || fx >= W || fy >= H) return;
      row.set(fy * W + fx, c);
    });
  });
  const cells = [...row.keys()].sort((a, b) => a - b);
  let i = 0;
  while (i < cells.length) {
    const start = cells[i], c = row.get(start);
    let e = i + 1;
    while (e < cells.length && cells[e] === cells[e - 1] + 1 && (cells[e] % W) !== 0 && row.get(cells[e]) === c && e - i < 32) e += 1;
    out.push(solid(start % W, Math.floor(start / W), e - i, 1, c));
    i = e;
  }
}

/** A figure the way the plugin puts it together: body masks and the pack's parts, in its paint order. */
function rigged(look, own, wearOwn, k, opts) {
  const char = own ?? (look.character ? (packChars.get(look.character) ?? null) : null);
  const wear = wearOwn ?? (look.accessory && look.accessory !== "none" ? (packWears.get(look.accessory) ?? null) : null);
  const pal = opts.palette ?? palette(opts.theme, opts.phase);
  const person = lookColors(look);
  const coatObj = char ? (char.coats.find((c) => c.id === look.coat) ?? char.coats[0]) : null;
  const coat = coatObj?.colors ?? {};
  // As lookOf: a character's body colours ("$" coat, "%" the owner, "@" palette, "#"), else the person's.
  const body = (part, fallback) => (char?.body?.[part] ? (legendColor(char.body[part], coat, person, pal) ?? fallback) : fallback);
  const lookCtx = { skin: body("hands", person.skin), hair: person.hair, shirt: body("shirt", person.shirt), shade: body("shade", person.shade), pants: body("pants", person.pants), shoe: char?.body?.shoes ? body("shoes", pal.shoe) : pal.shoe, state: opts.state ?? "#58b85c" };
  const ctx = { palette: pal, look: lookCtx, coat };
  const rig = RIG[char ? "char" : `person-${Math.min(4, Math.max(0, look.hairStyle | 0))}`][wear ? wear.anchor : "none"] ?? RIG.char.none;
  const mini = KEYS[k] === "mini";
  const W = mini ? 10 : 16, H = mini ? 16 : 26;
  const owner = char ? person : lookCtx;
  const out = [];
  for (const seg of rig[k]) {
    if (seg[0] === 0) layersOf(FRAMES[seg[1]], 0, ctx, 0, 0, out);
    else if (seg[0] === 1 && char) {
      const name = PARTS[seg[1]];
      const part = name.startsWith("tail-") ? char.tail[name.slice(5)] : name === "chest" ? char.chest : name === "mini" ? char.mini : name === "sleep" ? (char.head.sleep ?? char.head.front) : char.head[name];
      partLayers(part, char.legend, (v) => legendColor(v, coat, person, pal), seg, W, H, out);
    } else if (seg[0] === 2 && wear) {
      partLayers(wear.parts[VIEWS[seg[1]]], wear.legend, (v) => (v && v[0] === "$" ? null : legendColor(v, null, owner, pal)), seg, W, H, out);
    }
  }
  return out;
}
