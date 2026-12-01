// The building in the strip above the status bar: its rooms side by side in
// one row (map.json's `strip` order), each a window onto the same scene. A
// room taller than the strip is cut into bands of the strip's height, top to
// bottom, and a band with nothing in it (no desk, seat, spot or anyone) is
// left out, so the row stays as short as the office is busy. Pure.
import { SIZE, T, WORLD, rect, room } from "./world.js";

/** Screen px between two rooms in the row. */
export const GAP = 6;

/**
 * The row. `height`: the strip's height in screen px; `zoom`: screen px per
 * art px; `order`: room ids (map.json's `strip`); `busy(rect)`: whether
 * someone is in a part of the building now (art px), for the bands of a tall
 * room. Returns `{ cells, width, height }`: each cell `{ id, room, src, x, y,
 * w, h, zoom }`, `src` the part of the building it shows (art px), `x`, `y`,
 * `w`, `h` where it goes in the strip (screen px).
 */
export function stripLayout({ height, zoom = 1, order = WORLD.strip, busy = () => false } = {}) {
  const fit = Math.max(T * 2, Math.floor(height / zoom));
  const cells = [];
  let x = 0;
  for (const id of order) {
    const r = room(id);
    if (!r) continue;
    const box = rect(r);
    const bands = [];
    if (box.h <= fit) bands.push({ x: box.x, y: box.y, w: box.w, h: box.h });
    else {
      // Bands overlap by a tile so no one is cut in half at the seam for long.
      for (let y = box.y; y < box.y + box.h - T; y += fit - T) {
        const top = Math.min(y, box.y + box.h - fit);
        bands.push({ x: box.x, y: top, w: box.w, h: fit });
        if (top !== y) break;
      }
    }
    bands.forEach((src, i) => {
      if (bands.length > 1 && i > 0 && !busy(src) && !furnished(src)) return;
      const w = Math.round(src.w * zoom);
      const h = Math.round(src.h * zoom);
      cells.push({ id: bands.length > 1 ? `${id}-${i}` : id, room: id, src, x, y: Math.max(0, Math.round((height - h) / 2)), w, h, zoom });
      x += w + GAP;
    });
  }
  // Positions in the row.
  let at = 0;
  for (const c of cells) {
    c.x = at;
    at += c.w + GAP;
  }
  return { cells, width: Math.max(0, at - GAP), height };
}

/** Whether a part of the building has a place for someone: a desk's chair, a spot or a seat. */
function furnished(src) {
  const inside = (tx, ty) => tx * T >= src.x && tx * T < src.x + src.w && ty * T >= src.y && ty * T < src.y + src.h;
  if (WORLD.desks.some((d) => inside(d.seat.x, d.seat.y))) return true;
  if (WORLD.spots.some((s) => inside(s.x, s.y))) return true;
  for (let ty = Math.floor(src.y / T); ty < Math.ceil((src.y + src.h) / T); ty += 1) {
    const row = WORLD.blocking[ty];
    if (!row) continue;
    for (let tx = Math.floor(src.x / T); tx < Math.ceil((src.x + src.w) / T); tx += 1) if (row[tx] === "s") return true;
  }
  return false;
}

/** The cell a point (art px) is shown in, or null: where an envelope or a jump lands. */
export function cellAt(layout, x, y) {
  return layout.cells.find((c) => x >= c.src.x && x < c.src.x + c.src.w && y >= c.src.y && y < c.src.y + c.src.h) ?? null;
}

export { SIZE };
