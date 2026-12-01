// The office's colours while it runs, after Pixel Office (its art, MIT: art/LICENSE).
//
// Every picture of art/looks.js, things.js and animals.js is layers: one-colour masks in atlases
// (sprites/a/*.svg) whose colour is a label (art/data/atlas.js LABELS):
//   "@key"       the palette: the base, then the theme, then the hour's sky, then a decor variant;
//   "%name"      the look (skin, hair, shirt, shade, pants) or what the caller gives (color, state, beyond);
//   "$name"      a character's or an animal's coat;
//   "#rrggbb"    fixed.
// A layer comes back as { a, x, y, w, h, sx, sy, c }: atlas sprites/<a> (its size ATLAS[a] in
// art/sprites.js), the piece at (sx, sy) of size w × h laid at (x, y), painted c. Drawn with
// svg(atlas).text_color(c) in a div that cuts it: sharp at any zoom, any colour.
import { ATLASES, LABELS, MASKS, SOLID } from "./data/atlas.js";
import { BASE, GLOW_COLORS, LIGHTS, PHASES, THEMES, VARIANT_LIGHT } from "./data/palette.js";

const GLOWS = new Set(GLOW_COLORS);

export { BASE, LIGHTS, PHASES, THEMES };

/** The plugin's ambient frame: lamps, fish, steam, screens step every this many ms. */
export const AMBIENT_MS = 200;

/** The phase of the day at an hour, as Pixel Office's daylight.ts. */
export function phaseAt(hour) {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (h >= 6 && h < 10) return "morning";
  if (h >= 10 && h < 17) return "day";
  if (h >= 17 && h < 22) return "evening";
  return "night";
}

/** A theme by id ("day", "loft") or as an object { id, palette, floors?, furniture? } (a pack's own). */
export function themeOf(theme) {
  if (theme && typeof theme === "object") return { palette: {}, floors: {}, furniture: {}, ...theme };
  return THEMES[theme] ?? THEMES.day;
}

/** The palette: the base, the theme's colours, the sky of the hour, then `extra` (a decor variant's). */
export function palette(theme = "day", phase = "day", extra = null) {
  // A theme by name at an hour is the same palette every time: made once
  // (figure() asks for it for every person on every frame). Read it, never change it.
  const key = typeof theme === "string" && !extra ? `${theme}|${phase}` : null;
  if (key && SEEN.has(key)) return SEEN.get(key);
  const out = { ...BASE, ...themeOf(theme).palette, ...(PHASES[phase]?.sky ?? {}), ...(extra ?? {}) };
  if (key) SEEN.set(key, out);
  return out;
}
const SEEN = new Map();

/** One palette colour by name, e.g. color("cityLight", "loft", "night"). */
export function color(name, theme = "day", phase = "day") {
  const v = palette(theme, phase)[name];
  return typeof v === "string" ? v : null;
}

/** The colour of a label (see the top), or null: then the pixel stays clear, as in the plugin. */
export function resolve(label, ctx) {
  const head = label[0];
  if (head === "#") return label;
  const name = label.slice(1);
  if (head === "@") {
    const dot = name.indexOf(".");
    if (dot < 0) {
      const v = ctx.palette[name];
      return typeof v === "string" ? v : null;
    }
    const list = ctx.palette[name.slice(0, dot)];
    return Array.isArray(list) ? (list[Number(name.slice(dot + 1))] ?? null) : null;
  }
  if (head === "%") return ctx.look?.[name] ?? null;
  if (head === "$") return ctx.coat?.[name] ?? null;
  return null;
}

/** Layers of a picture's data (art/data: [mask, x, y, label] per layer, from `start`), moved by (dx, dy). */
export function layersOf(flat, start, ctx, dx = 0, dy = 0, out = []) {
  if (!flat) return out;
  for (let i = start; i < flat.length; i += 4) {
    const c = resolve(LABELS[flat[i + 3]], ctx);
    if (!c) continue;
    const m = flat[i] * 5;
    out.push({ a: ATLASES[MASKS[m]], x: flat[i + 1] + dx, y: flat[i + 2] + dy, w: MASKS[m + 3], h: MASKS[m + 4], sx: MASKS[m + 1], sy: MASKS[m + 2], c });
  }
  return out;
}

/** A filled rectangle in colour c, as a layer (cut from a solid square; at most 32 × 32). */
export function solid(x, y, w, h, c) {
  const m = SOLID * 5;
  return { a: ATLASES[MASKS[m]], x, y, w: Math.min(w, 32), h: Math.min(h, 32), sx: MASKS[m + 1], sy: MASKS[m + 2], c };
}

/** A decor sprite of a pack that is not built in ({ w, h, legend, rows }) as solid runs, bottom-centred in `W`. */
export function spriteLayers(sprite, W, bottom, ctx, glowOnly = false) {
  const out = [];
  const x0 = Math.floor((W - sprite.w) / 2);
  const y0 = bottom - sprite.h;
  sprite.rows.forEach((row, y) => {
    const chars = [...row];
    let x = 0;
    while (x < chars.length) {
      const value = sprite.legend[chars[x]];
      let e = x + 1;
      while (e < chars.length && chars[e] === chars[x] && e - x < 32) e += 1;
      const glow = typeof value === "string" && value.startsWith("@") && GLOWS.has(value.slice(1));
      const c = value && (!glowOnly || glow) ? resolve(value, ctx) : null;
      if (c) out.push(solid(x0 + x, y0 + y, e - x, 1, c));
      x = e;
    }
  });
  return out;
}

/** How a light shines (engine/lights.ts LIGHT_SPECS, with its variant's colour), or null. */
export function light(type, variant = "") {
  const spec = LIGHTS[type];
  if (!spec) return null;
  return { ...spec, ...(VARIANT_LIGHT[`${type}:${variant ?? ""}`] ?? {}) };
}

// ── The city behind a window at night (Pixel Office editor/art.ts and editor/windows.ts) ──

function artHash(...values) {
  let h = 2166136261;
  for (const value of values) h = Math.imul(h ^ (value | 0), 16777619);
  h ^= h >>> 13;
  return Math.imul(h, 2246822507) >>> 0;
}

function windowHash(...values) {
  let h = 2166136261;
  for (const v of values) {
    h ^= v;
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** What a window `width` px wide shows at night from its seed: blocks [x, top, h], lit and unlit windows, stars. */
export function nightWindow(width, seed) {
  const glass = (x) => x >= 2 && x < width - 2 && x % 16 !== 15 && x % 16 !== 0;
  const blocks = [];
  const lights = [];
  const unlit = [];
  const stars = [];
  for (let x = 2; x < width - 2; x += 1) {
    const h = 1 + (artHash(Math.floor(x / 3), 11, width, seed) % 3);
    blocks.push([x, 13 - h, h]);
    if (!glass(x) || h < 2) continue;
    if (artHash(x, 5, seed) % 3 === 0) lights.push([x, 13 - h + 1]);
    else unlit.push([x, 13 - h + 1]);
  }
  for (let x = 3; x < width - 3; x += 1) if (glass(x) && artHash(x, 7, width, seed) % 5 === 0) stars.push([x, 5 + (artHash(x, 3, seed) % 3)]);
  return { blocks, lights, unlit, stars };
}

/** The living city at ambient frame `frame`: { x, y, color (a palette name), glow } pixels over the window. */
export function windowOps(width, seed, frame) {
  const view = nightWindow(width, seed);
  const ops = [];
  const toggles = (k, rarity) => {
    const period = 30 + (windowHash(seed, k, 1) % 120);
    const phase = windowHash(seed, k, 2) % period;
    const slot = Math.floor((frame + phase) / period);
    return windowHash(seed, k, slot, 3) % rarity === 0;
  };
  view.lights.forEach(([x, y], k) => {
    if (toggles(k, 6)) ops.push({ x, y, color: "cityDark", glow: false });
  });
  view.unlit.forEach(([x, y], k) => {
    if (toggles(k + 1000, 9)) ops.push({ x, y, color: "cityLight", glow: true });
  });
  view.stars.forEach(([x, y], k) => {
    const beat = 2 + (k % 3);
    if (windowHash(seed, k, Math.floor(frame / beat), 4) % 6 === 0) ops.push({ x, y, color: "sky", glow: false });
  });
  const carCycle = 125 + (windowHash(seed, 9) % 175);
  const carT = (frame + (windowHash(seed, 10) % carCycle)) % carCycle;
  const carLen = 12;
  if (carT < carLen) {
    const right = windowHash(seed, 11) % 2 === 0;
    const span = width - 6;
    const pos = Math.round((carT / (carLen - 1)) * span);
    const x = 3 + (right ? pos : span - pos);
    ops.push({ x, y: 12, color: "carHead", glow: true });
    const tail = right ? x - 1 : x + 1;
    if (tail >= 2 && tail < width - 2) ops.push({ x: tail, y: 12, color: "carTail", glow: true });
  }
  const planeCycle = 300 + (windowHash(seed, 12) % 600);
  const planeT = (frame + (windowHash(seed, 13) % planeCycle)) % planeCycle;
  const planeLen = 40;
  if (planeT < planeLen) {
    const x = 2 + Math.round((planeT / (planeLen - 1)) * (width - 5));
    const y = 5 + (windowHash(seed, 14) % 2);
    ops.push({ x, y, color: planeT % 4 < 2 ? "planeRed" : "planeWhite", glow: true });
  }
  return ops.filter((o) => o.x >= 2 && o.x < width - 2 && o.x % 16 !== 15 && o.x % 16 !== 0 && o.y >= 5 && o.y <= 12 && o.y !== 8);
}

/** The palette colour each windowOps colour takes (render.ts WINDOW_COLOR). */
export const WINDOW_COLOR = { cityDark: "cityDark", cityLight: "cityLight", sky: "sky", carHead: "cityLight", carTail: "markerRed", planeRed: "markerRed", planeWhite: "white" };
