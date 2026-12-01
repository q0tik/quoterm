// The building the office stands in: the data tools/office-art/world.ts makes
// from Pixel Office's map.json (art/world.js), with the questions every layer
// asks of it. Pure: tests and tools read it without a window.
//
// Units: a tile is T art px; everything the scene places is in art px, (0, 0)
// the building's top-left corner. The views (lib/scene/view.js) turn art px
// into screen px.
import { WORLD } from "../../art/world.js";

export { WORLD };
export const T = WORLD.tile;
/** The building's size in art px. */
export const SIZE = { width: WORLD.width * T, height: WORLD.height * T };
/** Four steps of one tile: up, right, down, left. */
export const STEPS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

const ROOM_CH = "0123456789abcdefghijklmnopqrstuvwxyz";
const TILE = { " ": "void", "#": "wall", ".": "floor", "+": "door" };
const BLOCK = { ".": "none", s: "seat", x: "block" };
const inside = (x, y) => x >= 0 && y >= 0 && x < WORLD.width && y < WORLD.height;

/** "void" | "wall" | "floor" | "door" at a tile. */
export const tileAt = (x, y) => (inside(x, y) ? TILE[WORLD.tiles[y][x]] : "void");
/** "none" | "seat" | "block": what furniture does to walking there. */
export const blockingAt = (x, y) => (inside(x, y) ? BLOCK[WORLD.blocking[y][x]] : "block");

/** The room a tile belongs to (walls: the room that drew them), or null. */
export function roomAt(x, y) {
  if (!inside(x, y)) return null;
  const c = WORLD.roomAt[y][x];
  return c === "-" ? null : WORLD.rooms[ROOM_CH.indexOf(c)] ?? null;
}

/** The room at a point in art px. */
export const roomAtPx = (x, y) => roomAt(Math.floor(x / T), Math.floor(y / T));

export const room = (id) => WORLD.rooms.find((r) => r.id === id) ?? null;
export const roomsOf = (kind) => WORLD.rooms.filter((r) => r.kind === kind);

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
export const desksIn = (roomId) => WORLD.desks.filter((d) => d.room === roomId);
export const spotsOf = (kind) => WORLD.spots.filter((s) => s.kind === kind);
/** Every seat tile (sofas, armchairs to rest on) of a room, or of the building. */
export function seats(roomId = null) {
  const out = [];
  for (let y = 0; y < WORLD.height; y += 1) for (let x = 0; x < WORLD.width; x += 1) {
    if (WORLD.blocking[y][x] !== "s") continue;
    if (roomId && roomAt(x, y)?.id !== roomId) continue;
    out.push({ x, y });
  }
  return out;
}
