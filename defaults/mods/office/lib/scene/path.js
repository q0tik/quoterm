// Breadth-first walks over the building's tiles (Pixel Office's engine/path.ts):
// the shortest way in steps of one tile, four ways. Pure.
import { STEPS, WORLD, walkable } from "./world.js";

/** The tiles from `from` (excluded) to `to` (included), or null when there is no way.
 *  The goal may be a seat (a sofa); the start may be anything. */
export function findPath(from, to) {
  if (from.x === to.x && from.y === to.y) return [];
  if (!walkable(to.x, to.y, true)) return null;
  const W = WORLD.width;
  const H = WORLD.height;
  const goal = to.y * W + to.x;
  const start = from.y * W + from.x;
  const prev = new Int32Array(W * H).fill(-1);
  prev[start] = start;
  const queue = new Int32Array(W * H);
  let head = 0;
  let tail = 0;
  queue[tail++] = start;
  while (head < tail) {
    const cur = queue[head++];
    if (cur === goal) break;
    const cx = cur % W;
    const cy = (cur - cx) / W;
    for (const [dx, dy] of STEPS) {
      const nx = cx + dx;
      const ny = cy + dy;
      const next = ny * W + nx;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || prev[next] !== -1) continue;
      if (!walkable(nx, ny, next === goal)) continue;
      prev[next] = cur;
      queue[tail++] = next;
    }
  }
  if (prev[goal] === -1) return null;
  const path = [];
  for (let at = goal; at !== start; at = prev[at]) path.push({ x: at % W, y: Math.floor(at / W) });
  return path.reverse();
}

/** The walkable tile nearest to `near` that `taken` ("x,y") does not hold. */
export function nearestFree(near, taken = new Set()) {
  const W = WORLD.width;
  const seen = new Uint8Array(W * WORLD.height);
  const queue = [near];
  seen[near.y * W + near.x] = 1;
  while (queue.length) {
    const p = queue.shift();
    if (walkable(p.x, p.y) && !taken.has(`${p.x},${p.y}`)) return p;
    for (const [dx, dy] of STEPS) {
      const nx = p.x + dx;
      const ny = p.y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= WORLD.height || seen[ny * W + nx]) continue;
      seen[ny * W + nx] = 1;
      if (walkable(nx, ny)) queue.push({ x: nx, y: ny });
    }
  }
  return null;
}
