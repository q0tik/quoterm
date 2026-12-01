// A piece of furniture painted again, for the extensions that change how a
// thing looks (decor's variant, a theme, the night's lit lamps): each sets
// what it changes on the node (`state`, `theme`, `variant`) and asks art.js
// once more, the way building.js asked first. Not an extension itself.
//
// Every frame builds the building's nodes anew, but a lamp is lit the same
// way frame after frame: the answer is kept by what was asked, so art.js is
// asked once per change, not once per frame (the render has 50 ms in all).
import { T } from "../world.js";
import * as art from "../art.js";

const kept = new Map();
const KEEP = 4000;

const stateKey = (s) => `${s.screenOn ? 1 : 0}${s.lit ? 1 : 0}${s.active ? 1 : 0}${s.occupied ? 1 : 0}${s.glowOnly ? 1 : 0}${s.night ? 1 : 0}${s.inside ? 1 : 0}|${s.papers ?? 0}|${s.seed ?? 0}|${s.frame ?? 0}|${s.phase ?? ""}|${s.beyond ?? ""}`;
const looseKey = (v) => (v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v));

/** The node with its picture for its `item`, `state`, `theme` and `variant` now. */
export function repaint(n) {
  const i = n.item;
  const key = `${i.type}|${i.x},${i.y}|${i.w}x${i.h}|${i.facing ?? ""}|${i.variant ?? ""}|${stateKey(n.state ?? {})}|${looseKey(n.theme ?? "day")}|${looseKey(n.variant)}`;
  let pic = kept.get(key);
  if (!pic) {
    pic = paint(n);
    if (kept.size >= KEEP) kept.clear();
    kept.set(key, pic);
  }
  return { ...n, ...pic };
}

function paint(n) {
  const base = { x: n.item.x * T, y: n.item.y * T, w: n.item.w * T, h: n.item.h * T };
  // `variant` null: no look of the person's, but as layers (a window cut around what covers it).
  const pic = art.thing(n.item, n.state ?? {}, n.theme ?? "day", n.variant);
  const out = { sprite: undefined, layers: undefined, hidden: false };
  if (!pic) return { ...out, ...base, hidden: true };
  if (pic.sprite) {
    const b = art.box(pic.sprite);
    return { ...out, sprite: pic.sprite, ...(b ? { x: base.x + b.ox, y: base.y + b.oy, w: b.w, h: b.h } : base) };
  }
  // The art's layers are placed from the picture's own corner (ox, oy): the node's box.
  return { ...out, layers: pic.layers, ...(pic.w ? { x: base.x + (pic.ox ?? 0), y: base.y + (pic.oy ?? 0), w: pic.w, h: pic.h } : base) };
}

/** For tests: forget what was painted. */
export const resetPaint = () => kept.clear();

