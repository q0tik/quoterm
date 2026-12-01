// The building's own pictures, made while the app runs from the current map,
// theme and decor (no pictures of rooms are built into the app): walls and
// doors in CHUNK × CHUNK tile pieces, a PATCH × PATCH patch of a floor, a row
// of 16 wall faces. Each is painted from the art's masks (lib/scene/art.js,
// the atlases in sprites/a/), pixel by pixel as the plugin paints its canvas,
// written once as an SVG of horizontal runs to <appHome>/.office/cache/rooms/
// and drawn with image(). A key names what went into it, so a change of map,
// theme or variant makes a new picture and an old one is never wrong.
//
//   picture(part, name, theme, variant) → the picture's path for image()
//   (relative to the app's folder: .office/cache/rooms/<key>.svg), or null while
//   it is being made (onReady tells when to draw again).
//   part: "shell" (name "shell-<cx>-<cy>"), "floor" (a floor kind), "wall" (a style).
//   theme: "day" | "loft" | a pack's theme object ({ id, palette, floors }).
//
//   piece(path, scale, x, y, w, h) → a part of such a picture (art px) made for
//   a zoom: image() rasterizes a picture at twice its own size and stretches it
//   smoothly, so a picture drawn bigger than that blurs (and its edges show
//   seams). Closer up, the view draws the pieces it shows, each made at the
//   zoom (no bigger than MAX_SIDE px a side: the app keeps every picture it drew).
import { appHome, exec, readTextFile, writeTextFile } from "herdr";
import * as art from "./art.js";
import * as S from "../../art/sprites.js";
import { WORLD, T, blockingAt, tileAt } from "./world.js";

export const CHUNK = 16;
export const PATCH = 8;
/** A picture made for a zoom is no bigger than this a side (px; the app rasterizes it at twice that). */
export const MAX_SIDE = 512;
/** The app reads a new picture's file while it draws: until then nothing shows where it is. A
 *  piece just made is drawn under the picture it replaces this long first (warm()). */
export const WARM_MS = 300;

const cacheDir = () => `${appHome()}/.office/cache/rooms`;
const made = new Map();
let listed = null;
const listeners = new Set();
const masks = new Map();
/** What each picture shows (its key's parts), and its painted grid (once a session, for its pieces). */
const asked = new Map();
const grids = new Map();
const readyAt = new Map();

/** `fn()` when a picture asked for is ready. */
export function onReady(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** A steady short hash of a text. */
export function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/** The art's own version: a new build of the art (other atlases) makes new pictures. */
const ART_KEY = (() => {
  const text = JSON.stringify(S.ATLAS ?? S.SPRITES ?? {});
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
})();

const themeId = (theme) => (typeof theme === "string" ? theme : theme?.id ? `${theme.id}-${hash(JSON.stringify(theme))}` : "day");

/** The picture's key: what it shows and from what. */
export function keyOf(part, name, theme = "day", variant) {
  const v = variant ? `-${hash(String(variant))}` : "";
  const world = part === "shell" ? `-${WORLD?.hash ?? "x"}` : "";
  return `${part}-${String(name).replace(/[^a-z0-9-]/gi, "_")}-${themeId(theme)}${v}${world}-${ART_KEY}`;
}

/** The picture's path for image(), or null while it is made. */
export function picture(part, name, theme = "day", variant = undefined) {
  if (!WORLD) return null;
  const key = keyOf(part, name, theme, variant);
  if (!asked.has(key)) asked.set(key, { part, name, theme, variant });
  const have = made.get(key);
  if (typeof have === "string") return have;
  if (!have) made.set(key, make(key, part, name, theme, variant).then((path) => {
    made.set(key, path);
    for (const fn of [...listeners]) fn();
    return path;
  }, (e) => {
    console.error(`office: could not make ${key}: ${e?.message ?? e}`);
    made.delete(key);
    return null;
  }));
  return null;
}

/** The picture's key from its path (picture()'s). */
const keyOfPath = (path) => /([^/]+)\.svg$/.exec(String(path ?? ""))?.[1] ?? null;

/** The painted grid of a picture asked for this session (painted again when it came from the cache). */
function gridOf(key) {
  const a = asked.get(key);
  if (!a) return null;
  if (!grids.has(key)) grids.set(key, paint(a.part, a.name, a.theme, a.variant));
  return grids.get(key);
}

/**
 * The part (x, y, w, h art px) of the picture at `path` made for `scale` screen
 * px an art px: its path, or null while it is made (onReady tells when). Null
 * too for a picture this session didn't ask for (then the picture itself is drawn).
 */
export function piece(path, scale, x, y, w, h) {
  const base = keyOfPath(path);
  if (!base || !asked.has(base)) return null;
  const key = `${base}@${scale}x-${x}-${y}-${w}-${h}`;
  const have = made.get(key);
  if (typeof have === "string") return have;
  if (!have) made.set(key, makePiece(key, base, scale, x, y, w, h).then((p) => {
    made.set(key, p);
    readyAt.set(key, Date.now());
    for (const fn of [...listeners]) fn();
    return p;
  }, (e) => {
    console.error(`office: could not make ${key}: ${e?.message ?? e}`);
    made.delete(key);
    return null;
  }));
  return null;
}

/** Whether a piece has been drawn long enough for the app to have read it (see WARM_MS). */
export function warm(path) {
  const t = readyAt.get(keyOfPath(path));
  return t == null || Date.now() - t >= WARM_MS;
}

/** How long until the last piece made is warm (0: none waits); the scene draws again then. */
export function warmLeft() {
  const now = Date.now();
  let most = 0;
  for (const [key, t] of readyAt) {
    if (now - t >= WARM_MS) readyAt.delete(key);
    else most = Math.max(most, t + WARM_MS - now);
  }
  return most;
}

async function makePiece(key, base, scale, x, y, w, h) {
  const dir = cacheDir();
  if (!listed) listed = exec("sh", ["-c", 'mkdir -p "$1" && ls "$1"', "sh", dir]).then((r) => new Set(String(r?.stdout ?? "").split("\n").filter(Boolean))).catch(() => new Set());
  if ((await listed).has(`${key}.svg`)) return relative(key);
  const g = await gridOf(base);
  try {
    await writeTextFile(`${dir}/${key}.svg`, svg(cut(g, x, y, w, h), scale), null);
  } catch {
    // Made by another copy meanwhile: the same picture.
  }
  return relative(key);
}

/** A part of a grid (art px), clear past its edge. */
export function cut(g, x, y, w, h) {
  const out = grid(w, h);
  for (let yy = 0; yy < h; yy += 1) {
    const sy = y + yy;
    if (sy < 0 || sy >= g.h) continue;
    for (let xx = 0; xx < w; xx += 1) {
      const sx = x + xx;
      if (sx >= 0 && sx < g.w) out.px[yy * w + xx] = g.px[sy * g.w + sx];
    }
  }
  return out;
}

/** The picture as image() finds it: relative to the app's folder (as bots' avatars, .office/avatars). */
const relative = (key) => `.office/cache/rooms/${key}.svg`;

async function make(key, part, name, theme, variant) {
  const dir = cacheDir();
  const path = `${dir}/${key}.svg`;
  if (!listed) {
    listed = exec("sh", ["-c", 'mkdir -p "$1" && ls "$1"', "sh", dir]).then((r) => new Set(String(r?.stdout ?? "").split("\n").filter(Boolean))).catch(() => new Set());
  }
  if ((await listed).has(`${key}.svg`)) return relative(key);
  const painted = paint(part, name, theme, variant);
  grids.set(key, painted);
  const grid = await painted;
  try {
    await writeTextFile(path, svg(grid), null);
  } catch {
    // Made by another copy meanwhile: the same picture.
  }
  return relative(key);
}

// ---- painting from the art's masks

/** An atlas's mask (sprites/<a>): its rectangles, read once. */
async function mask(a) {
  if (masks.has(a)) return masks.get(a);
  const p = (async () => {
    const text = (await readTextFile(`${appHome()}/mods/office/sprites/${a}`)) ?? "";
    return parseMask(text);
  })();
  masks.set(a, p);
  return p;
}

/** The atlas SVG's one path (tools/office-art/atlas.ts maskSvg) as a bit grid. */
export function parseMask(text) {
  const W = Number(/width="(\d+)"/.exec(text)?.[1] ?? 0);
  const H = Number(/height="(\d+)"/.exec(text)?.[1] ?? 0);
  const bits = new Uint8Array(W * H);
  const d = /d="([^"]*)"/.exec(text)?.[1] ?? "";
  let cx = 0;
  let cy = 0;
  for (const m of d.matchAll(/m(-?\d+) (-?\d+)h(\d+)v(\d+)h-?\d+z/g)) {
    const x = cx + Number(m[1]);
    const y = cy + Number(m[2]);
    const w = Number(m[3]);
    const h = Number(m[4]);
    for (let yy = y; yy < y + h && yy < H; yy += 1) for (let xx = x; xx < x + w && xx < W; xx += 1) bits[yy * W + xx] = 1;
    cx = x;
    cy = y;
  }
  return { W, H, bits };
}

/** A grid of colours (null clear), w × h art px. */
const grid = (w, h) => ({ w, h, px: new Array(w * h).fill(null) });

/** Every atlas the art has, read once before the first picture: painting
 *  is then one plain loop, not a wait per layer. */
let allMasks = null;
const ready = new Map();
async function loadMasks() {
  allMasks ??= Promise.all(Object.keys(S.ATLAS ?? {}).map(async (a) => ready.set(a, await mask(a))));
  return allMasks;
}

/** Lays layers (art.js `{ a, x, y, w, h, sx, sy, c }`) on a grid at (ox, oy). */
function lay(g, layers, ox, oy) {
  for (const l of layers ?? []) {
    const m = ready.get(l.a);
    if (!m) continue;
    for (let y = 0; y < l.h; y += 1) {
      const gy = oy + l.y + y;
      if (gy < 0 || gy >= g.h) continue;
      for (let x = 0; x < l.w; x += 1) {
        const gx = ox + l.x + x;
        if (gx < 0 || gx >= g.w) continue;
        if (m.bits[(l.sy + y) * m.W + l.sx + x]) g.px[gy * g.w + gx] = l.c;
      }
    }
  }
}

const tileLayers = (t) => (Array.isArray(t) ? t : t?.layers ?? []);

async function paint(part, name, theme, variant) {
  await loadMasks();
  if (part === "floor") {
    const g = grid(PATCH * T, PATCH * T);
    for (let ty = 0; ty < PATCH; ty += 1) for (let tx = 0; tx < PATCH; tx += 1) lay(g, tileLayers(art.floor(name, tx, ty, theme, variant)), tx * T, ty * T);
    return g;
  }
  if (part === "wall") {
    const g = grid(16 * T, T);
    for (let t = 0; t < 16; t += 1) lay(g, tileLayers(art.wall(name, t, theme, variant)), t * T, 0);
    return g;
  }
  // The shell: walls in the map's styles (a room's walls in its own), doors over the floor below.
  const [, cxs, cys] = /^shell-(\d+)-(\d+)$/.exec(name) ?? [null, "0", "0"];
  const x0 = Number(cxs) * CHUNK;
  const y0 = Number(cys) * CHUNK;
  const w = Math.max(0, Math.min(CHUNK, WORLD.width - x0));
  const h = Math.max(0, Math.min(CHUNK, WORLD.height - y0));
  const g = grid(w * T, h * T);
  const styleOf = new Map(WORLD.rooms.map((r) => [r.id, r.wall]));
  for (let ty = y0; ty < y0 + h; ty += 1) for (let tx = x0; tx < x0 + w; tx += 1) {
    const ox = (tx - x0) * T;
    const oy = (ty - y0) * T;
    const tile = tileAt(tx, ty);
    if (tile === "wall") {
      if (tileAt(tx, ty + 1) === "floor") {
        const below = WORLD.roomAt[(ty + 1) * WORLD.width + tx];
        lay(g, tileLayers(art.wall((below && styleOf.get(below)) || "plain", tx, theme)), ox, oy);
      } else {
        lay(g, tileLayers(art.wallCap(tileAt(tx, ty - 1) === "floor", tileAt(tx + 1, ty) === "floor", tileAt(tx - 1, ty) === "floor", theme)), ox, oy);
      }
    } else if (tile === "door") {
      const door = WORLD.doors.find((d) => d.x === tx && d.y === ty);
      const fi = door?.orientation === "v" ? ty * WORLD.width + tx - 1 : (ty + 1) * WORLD.width + tx;
      lay(g, tileLayers(art.floor(WORLD.floors[fi] ?? "concrete", tx, ty, theme)), ox, oy);
      lay(g, tileLayers(art.door(door?.orientation ?? "h", !!door?.owner, theme)), ox, oy);
    }
  }
  return g;
}

/** A grid as an SVG of horizontal runs, one path per colour (as tools/office-art writes them);
 *  `scale`: its size, screen px an art px (image() rasterizes it at twice that). */
export function svg(g, scale = 1) {
  const runs = new Map();
  for (let y = 0; y < g.h; y += 1) {
    let x = 0;
    while (x < g.w) {
      const c = g.px[y * g.w + x];
      let e = x + 1;
      while (e < g.w && g.px[y * g.w + e] === c) e += 1;
      if (c) {
        let r = runs.get(c);
        if (!r) runs.set(c, (r = { d: [`M${x} ${y}.5h${e - x}`], x: e, y }));
        else {
          r.d.push(`m${x - r.x} ${y - r.y}h${e - x}`);
          r.x = e;
          r.y = y;
        }
      }
      x = e;
    }
  }
  const paths = [...runs].map(([c, r]) => `<path stroke="${c}" d="${r.d.join("")}"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${g.w * scale}" height="${g.h * scale}" viewBox="0 0 ${g.w} ${g.h}" shape-rendering="crispEdges" fill="none" stroke-width="1">${paths.join("")}</svg>\n`;
}

/** The shell's pieces for the current map: [name, x, y, w, h] in art px. */
export function shellPieces() {
  if (!WORLD) return [];
  const out = [];
  for (let cy = 0; cy * CHUNK < WORLD.height; cy += 1) for (let cx = 0; cx * CHUNK < WORLD.width; cx += 1) {
    out.push([`shell-${cx}-${cy}`, cx * CHUNK * T, cy * CHUNK * T, Math.min(CHUNK, WORLD.width - cx * CHUNK) * T, Math.min(CHUNK, WORLD.height - cy * CHUNK) * T]);
  }
  return out;
}

/** For tests: forget what was made. */
export function resetRooms() {
  made.clear();
  asked.clear();
  grids.clear();
  readyAt.clear();
  masks.clear();
  ready.clear();
  allMasks = null;
  listed = null;
}

export { blockingAt };
