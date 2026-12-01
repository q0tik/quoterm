// Furniture, tiles, screens and signs of the office as layers (art/palette.js), after Pixel Office
// (its art, MIT: art/LICENSE): every type of its catalog in the sizes its offices use, every
// facing, built-in variant and state it paints, the decor variants of its skin packs, the themes
// «Дневной офис» and «Тёмный лофт», and the night (lit lamps, glowing screens, the city behind
// the windows). thingImage gives a whole picture instead, for what the plugin's offices place.
import { FLAGS, FLOORS, GLYPH_W, IMAGES, IMAGE_FRAMES, NAMES, PACKS, PICS, SCREENS, TYPES, WALLS } from "./data/things.js";
import { BUILTIN } from "./data/palette.js";
import { layersOf, palette, spriteLayers, themeOf } from "./palette.js";

/** The catalog: { type, w, h, mount, facings, sizes, variants: [{ id, name }] }. */
export const FURNITURE = Object.entries(TYPES).map(([type, t]) => ({ type, w: t.w, h: t.h, mount: t.mount, facings: t.facings, sizes: t.sizes, variants: t.variants }));
export const floorKinds = () => Object.keys(FLOORS);
export const wallStyles = () => Object.keys(WALLS);

/** The looks a target ("floor", "wall" or a furniture type) can take: built-in first, then the packs'. */
export function variantsFor(target) {
  const own = BUILTIN.filter((v) => v.target === target).map((v) => ({ id: v.id, name: v.name, pack: "builtin" }));
  const packs = Object.entries(PACKS).filter(([, v]) => v.target === target).map(([id, v]) => ({ id, name: v.name, pack: v.pack }));
  return [...own, ...packs];
}

/**
 * A variant as { base, palette, sprite, pack }: from "builtin:<type>:<base>" ("plain" is none),
 * "<pack>:<id>" or a bare pack id, an object { base?, palette?, sprite? } (a pack not built in),
 * or a built-in base word ("multi", "cactus"); with none, the theme's default for the type.
 */
export function variantOf(target, variant, theme) {
  if (variant && typeof variant === "object") return { base: variant.base ?? "", palette: variant.palette ?? null, sprite: variant.sprite ?? null, pack: null };
  if (typeof variant === "string" && variant) {
    if (variant.startsWith("builtin:")) {
      const base = variant.split(":")[2] ?? "";
      return { base: base === "plain" ? "" : base, palette: null, sprite: null, pack: null };
    }
    const id = PACKS[variant] ? variant : Object.keys(PACKS).find((k) => k.endsWith(`:${variant}`) && PACKS[k].target === target);
    const p = id ? PACKS[id] : null;
    if (p && p.target === target) return { base: p.base, palette: p.palette, sprite: p.sprite, pack: id };
    return { base: variant, palette: null, sprite: null, pack: null };
  }
  const t = themeOf(theme);
  const base = target === "floor" || target === "wall" ? "" : (t.furniture?.[target] ?? "");
  return { base, palette: null, sprite: null, pack: null };
}

/** The state key a type is drawn in (tools/office-art/things.ts), or null when nothing shows (glowOnly of what does not shine). */
export function stateKey(type, state = {}) {
  const flags = FLAGS[type] ?? [];
  const g = !!state.glowOnly;
  if (flags.includes("n")) {
    if (state.inside) return g ? null : "i";
    if (state.night) return `n${(((state.seed ?? 0) % 4) + 4) % 4}${g ? "g" : ""}`;
    return g ? null : "";
  }
  if (flags.includes("a")) return state.active ? (g ? "ag" : "a") : g ? null : "";
  if (flags.includes("l")) return state.lit ? (g ? "lg" : "l") : g ? null : "";
  if (g) return null;
  if (type === "desk") return `${state.screenOn ? "s" : ""}${(state.papers ?? 0) > 0 ? "k" : ""}`;
  if (type === "chair") return state.occupied ? "o" : "";
  return "";
}

const phaseOf = (state) => state.phase ?? (state.night ? "night" : "day");

/** Layers moved so their (0, 0) is the picture's frame (ox, oy), not the thing's own. */
const framed = (layers, ox, oy) => (ox || oy ? layers.map((l) => ({ ...l, x: l.x - ox, y: l.y - oy })) : layers);

function picLayers(name, ctx, dx = 0, dy = 0, out = []) {
  const i = NAMES[name];
  if (i === undefined) return null;
  layersOf(PICS[i], 4, ctx, dx, dy, out);
  return PICS[i];
}

/** Where the picture of an item comes from: its size, facing, variant and state, as the build named them. */
function locate(item, state, theme, variant) {
  const type = item.type;
  const t = TYPES[type];
  if (!t) return null;
  const v = variantOf(type, variant ?? item.variant, theme);
  let size = `${item.w ?? t.w}x${item.h ?? t.h}`;
  if (!t.sizes.some(([w, h]) => `${w}x${h}` === size)) size = `${t.w}x${t.h}`;
  const facing = t.facings.includes(item.facing) ? item.facing : t.facings[0];
  const st = stateKey(type, state);
  let key = v.pack && v.sprite ? `pack:${v.pack}` : v.base;
  if (st !== null && t.frames[`${size}|${key}|${st}`] === undefined) key = "";
  return { type, t, v, size, facing, st, key };
}

/**
 * A piece of furniture: { w, h, ox, oy, layers }: its picture's box from the footprint's top-left
 * (art px), and the layers from that box's corner (ox, oy), as the scene draws a picture.
 * `item`: { type, w, h, facing, variant } as in the map; `state`: { screenOn, papers, lit, active,
 * occupied, glowOnly, night, seed, inside, beyond, frame, phase }; `theme`: "day", "loft" or a
 * theme object; `variant`: a decor choice (see variantOf), over item.variant.
 */
export function thing(item, state = {}, theme = "day", variant = undefined) {
  const at = locate(item, state, theme, variant);
  if (!at) return null;
  const { type, t, v, size, facing, st, key } = at;
  const [w, h] = size.split("x").map(Number);
  if (st === null) return { w: w * 16, h: h * 16, ox: 0, oy: 0, layers: [] };
  const ctx = { palette: palette(theme, phaseOf(state), v.palette), look: { beyond: state.beyond ?? null } };
  // A pack's own sprite that is not built in: its runs of colour, as the plugin's drawSprite.
  if (v.sprite && !v.pack) {
    const layers = spriteLayers(v.sprite, w * 16, h * 16, ctx, !!state.glowOnly);
    const ox = Math.floor((w * 16 - v.sprite.w) / 2), oy = h * 16 - v.sprite.h;
    return { w: v.sprite.w, h: v.sprite.h, ox, oy, layers: framed(layers, ox, oy) };
  }
  const n = t.frames[`${size}|${key}|${st}`] ?? 1;
  const f = (((state.frame ?? 0) % n) + n) % n;
  const layers = [];
  const pic = picLayers(`thing/${type}|${size}|${facing}|${key}|${st}/${f}`, ctx, 0, 0, layers);
  if (!pic) return null;
  const papers = Math.min(12, state.papers ?? 0);
  if (type === "desk" && papers > 1) picLayers(`papers/${w}|${facing}|${key}|${state.screenOn ? 1 : 0}|${papers}`, ctx, 0, 0, layers);
  return { w: pic[2], h: pic[3], ox: pic[0], oy: pic[1], layers: framed(layers, pic[0], pic[1]) };
}

/**
 * The whole picture of an item (sprites/<name>.svg, its box in art/sprites.js SPRITES), when the
 * build made one: the plugin's offices' furniture in "day" and "loft", built-in variants; else null.
 */
export function thingImage(item, state = {}, theme = "day") {
  if (typeof theme !== "string") return null;
  const at = locate(item, state, theme, undefined);
  if (!at || at.st === null || at.v.palette || at.v.sprite) return null;
  const n = at.t.frames[`${at.size}|${at.key}|${at.st}`] ?? 1;
  const keep = Math.min(n, IMAGE_FRAMES);
  const f = Math.floor(((((state.frame ?? 0) % n) + n) % n) * keep / n);
  if (at.type === "desk" && (state.papers ?? 0) > 1) return null;
  return IMAGES[`${theme}|${at.type}|${at.size}|${at.facing}|${at.key}|${at.st}|${f}`] ?? null;
}

const tile = (name, ctx) => {
  const layers = [];
  return picLayers(name, ctx, 0, 0, layers) ? { w: 16, h: 16, layers } : null;
};

/** A floor tile at (tx, ty) of a room: kind as the map says (the theme may swap it), or a decor variant. */
export function floor(kind, tx = 0, ty = 0, theme = "day", variant = undefined) {
  const v = variant ? variantOf("floor", variant, theme) : null;
  const k = v?.base || themeOf(theme).floors?.[kind] || kind;
  const ctx = { palette: palette(theme, "day", v?.palette) };
  if (v?.sprite) return { w: 16, h: 16, layers: spriteLayers(v.sprite, 16, 16, ctx) };
  const [pw, ph] = FLOORS[k] ?? FLOORS.wood;
  return tile(`floor/${FLOORS[k] ? k : "wood"}/${((tx % pw) + pw) % pw}.${((ty % ph) + ph) % ph}`, ctx);
}

/** A wall's face tile (the tile row under the cap) of a style, or a decor variant. */
export function wall(style, tx = 0, theme = "day", variant = undefined) {
  const v = variant ? variantOf("wall", variant, theme) : null;
  const s = v?.base || style;
  const n = WALLS[s] ?? WALLS.plain;
  return tile(`wall/${WALLS[s] ? s : "plain"}/${((tx % n) + n) % n}`, { palette: palette(theme, "day", v?.palette) });
}

/** The top of a wall seen from above; n, e, w: floor on that side (its edge lights up). */
export const wallCap = (n, e, w, theme = "day") => tile(`wall/cap/${n ? 1 : 0}${e ? 1 : 0}${w ? 1 : 0}`, { palette: palette(theme) });

/** A doorway: "h" in a wall running across, "v" along; `owner`: the person's own door. */
export const door = (orientation, owner = false, theme = "day") => tile(`door/${orientation === "v" ? "v" : "h"}/${owner ? 1 : 0}`, { palette: palette(theme) });

/** Where a desk's screens are, from its footprint's top-left: [{ x, y, w, h, lid? }] (lamps.ts screenRects). */
export const screenRects = (item) => SCREENS.rects[`2|${item.facing === "down" ? "down" : "up"}|${item.variant === "multi" ? "multi" : ""}`] ?? [];
/** Frames a screen cycles through. */
export const SCREEN_FRAMES = SCREENS.frames;

/** What a screen shows: kind "code" | "logs" | "chart" | "chat" | "saver-logo" | "saver-stars" | "off", in `rect` (a screenRects one), at `frame`. Everything on it shines at night. */
export function screen(kind, rect, frame = 0, theme = "day") {
  const f = ((frame % SCREEN_FRAMES) + SCREEN_FRAMES) % SCREEN_FRAMES;
  const layers = [];
  picLayers(`screen/${kind}/${rect.w}x${rect.h}${rect.lid ? "l" : ""}/${f}`, { palette: palette(theme) }, rect.x, rect.y, layers);
  return layers;
}

/**
 * Small things, as { w, h, layers }: "bubble/!" "bubble/?" (a speech bubble), "placard/!" "placard/?"
 * (the sign held up while waiting), "cloud/<coffee|talk|dots|laugh|chart|fish>", "flag", "envelope",
 * "notice/signs", "glyph/<ch>", "clock/<h>.<m>". `color` fills what the caller picks (a sign's, a band's).
 */
export function mark(name, color = "#e05a4f", theme = "day") {
  // Layers from the picture's corner (ox, oy), as thing().
  const layers = [];
  const pic = picLayers(name, { palette: palette(theme), look: { color } }, 0, 0, layers);
  return pic ? { w: pic[2], h: pic[3], ox: pic[0], oy: pic[1], layers: framed(layers, pic[0], pic[1]) } : null;
}

/** Width of a text in the 3 × 5 font (digits, "+" and the letters of «СДАЁТСЯ»). */
export const textWidth = (text) => Math.max(0, [...text].reduce((sum, ch) => sum + (GLYPH_W[ch] ?? 3) + 1, 0) - 1);

/** A text in the 3 × 5 font at (x, y), as layers. */
export function text(str, x, y, color, theme = "day") {
  const out = [];
  let cx = x;
  for (const ch of String(str)) {
    picLayers(`glyph/${ch}`, { palette: palette(theme), look: { color } }, cx, y, out);
    cx += (GLYPH_W[ch] ?? 3) + 1;
  }
  return out;
}

/** The wall clock's hands (over the clock's own picture), from the time, every five minutes; layers from the clock's (0, 0), as screen(), text() and noticeNumbers(). */
export function clockHands(hours, minutes, theme = "day") {
  const h = ((hours % 12) + 12) % 12;
  const m = Math.floor((((minutes % 60) + 60) % 60) / 5) * 5;
  const layers = [];
  picLayers(`clock/${h}.${m}`, { palette: palette(theme) }, 0, 0, layers);
  return layers;
}

function signsLayers(p) {
  const out = [];
  picLayers("notice/signs", { palette: p }, 0, 0, out);
  return out;
}

/** The notice board's cards: bots waiting for the person (red when any) and bots at work (Pixel Office drawNoticeNumbers). */
export function noticeNumbers(waiting, working, theme = "day") {
  const num = (n) => (n > 99 ? "99" : String(Math.max(0, Math.floor(n))));
  const p = palette(theme);
  const a = num(waiting);
  const b = num(working);
  return [
    ...signsLayers(p),
    ...text(a, 14 - textWidth(a), 7, waiting > 0 ? p.markerRed : p.ink, theme),
    ...text(b, 28 - textWidth(b), 7, p.ink, theme),
  ];
}
