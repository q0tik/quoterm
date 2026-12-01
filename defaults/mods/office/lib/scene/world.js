// The building the office stands in: the map.json read while the app runs
// (lib/scene/config.js: the person's, else Pixel Office's own), parsed by the
// plugin's own code (lib/plugin/world.js, tools/office-art/port.ts), with the
// questions every layer asks of it. `WORLD` is null until the first map is
// read and is replaced as a whole when the map changes (ES modules see the
// new one); `load()` reads it.
//
// Units: a tile is T art px; everything the scene places is in art px, (0, 0)
// the building's top-left corner.
import { parseMap } from "../plugin/world.js";
import { FURNITURE, TILE } from "../plugin/catalog.js";
import { readJson } from "./config.js";

export const T = TILE;
/** The map now (Pixel Office's World, plus `strip`, `hash`, `mounts`, `source`), or null. */
export let WORLD = null;
/** The building's size in art px. */
export let SIZE = { width: 0, height: 0 };
/** The last map's mistakes, as the plugin words them (shown in the office), or []. */
export let ERRORS = [];
/** Four steps of one tile: up, right, down, left. */
export const STEPS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

/** The strip's order when the map doesn't say (map.json `strip`, an optional field Orca ignores). */
const STRIP_KINDS = ["owner", "reception", "clevel", "specialists", "team", "lounge", "other", "corridor"];

/**
 * Takes a parsed map: `raw` the map.json's object. Returns `{ world, errors }`;
 * a map with mistakes leaves the building as it was (or empty) and says them.
 */
export function useMap(raw, source = null) {
  const r = parseMap(raw);
  if (!r.world) {
    ERRORS = r.errors;
    return { world: WORLD, errors: r.errors };
  }
  const w = r.world;
  const ids = new Set(w.rooms.map((x) => x.id));
  const strip = Array.isArray(raw?.strip) ? raw.strip.filter((id) => ids.has(id)) : [];
  const rest = [...w.rooms].sort((a, b) => STRIP_KINDS.indexOf(a.kind) - STRIP_KINDS.indexOf(b.kind) || a.y - b.y || a.x - b.x).map((x) => x.id);
  WORLD = {
    ...w,
    strip: [...strip, ...rest.filter((id) => !strip.includes(id))],
    hash: hashText(JSON.stringify(raw)),
    mounts: Object.fromEntries(Object.entries(FURNITURE).map(([k, v]) => [k, v.mount])),
    source,
  };
  SIZE = { width: w.width * T, height: w.height * T };
  ERRORS = [];
  return { world: WORLD, errors: [] };
}

/** Reads map.json (the person's, else the built-in one) and takes it. */
export async function load() {
  const f = await readJson("map.json");
  if (f.error) {
    ERRORS = [f.error];
    return { world: WORLD, errors: ERRORS };
  }
  if (!f.value) {
    ERRORS = ["map.json: none found"];
    return { world: WORLD, errors: ERRORS };
  }
  return useMap(f.value, f.path);
}

function hashText(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

const inside = (x, y) => WORLD && x >= 0 && y >= 0 && x < WORLD.width && y < WORLD.height;

/** "void" | "wall" | "floor" | "door" at a tile. */
export const tileAt = (x, y) => (inside(x, y) ? WORLD.tiles[y * WORLD.width + x] : "void");
/** "none" | "seat" | "block": what furniture does to walking there. */
export const blockingAt = (x, y) => (inside(x, y) ? WORLD.blocking[y * WORLD.width + x] : "block");

/** The room a tile belongs to (walls: the room that drew them), or null. */
export function roomAt(x, y) {
  if (!inside(x, y)) return null;
  const id = WORLD.roomAt[y * WORLD.width + x];
  return id ? room(id) : null;
}

/** The room at a point in art px. */
export const roomAtPx = (x, y) => roomAt(Math.floor(x / T), Math.floor(y / T));

export const room = (id) => WORLD?.rooms.find((r) => r.id === id) ?? null;
export const roomsOf = (kind) => WORLD?.rooms.filter((r) => r.kind === kind) ?? [];

/** A room's box in art px, walls included. */
export const rect = (r) => ({ x: r.x * T, y: r.y * T, w: r.w * T, h: r.h * T });

/** Whether a walk may step on a tile: floor and doors, not furniture; seats only as the goal. */
export function walkable(x, y, goal = false) {
  const t = tileAt(x, y);
  if (t !== "floor" && t !== "door") return false;
  const b = blockingAt(x, y);
  return b === "none" || (b === "seat" && goal);
}

/** Where someone standing on a tile is drawn: the box of a 16 × 26 figure, feet on the tile. */
export const standBox = (tx, ty) => ({ x: tx * T, y: (ty + 1) * T - 26, w: 16, h: 26 });

/** Desks and spots by what they are for. */
export const desksIn = (roomId) => WORLD?.desks.filter((d) => d.room === roomId) ?? [];
export const spotsOf = (kind) => WORLD?.spots.filter((s) => s.kind === kind) ?? [];
/** Every seat tile (sofas to rest on) of a room, or of the building. */
export function seats(roomId = null) {
  const out = [];
  if (!WORLD) return out;
  for (let y = 0; y < WORLD.height; y += 1) for (let x = 0; x < WORLD.width; x += 1) {
    if (WORLD.blocking[y * WORLD.width + x] !== "seat") continue;
    if (roomId && WORLD.roomAt[y * WORLD.width + x] !== roomId) continue;
    out.push({ x, y });
  }
  return out;
}

/** For tests: no map read yet. */
export function resetWorld() {
  WORLD = null;
  SIZE = { width: 0, height: 0 };
  ERRORS = [];
}
