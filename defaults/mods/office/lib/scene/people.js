// Where everyone is in the building, by what they are doing (the rule from
// Pixel Office): working at their desk, waiting for the person in front of
// the person's office with a sign, resting in the lounge, away: not here.
// Pure; extensions (life) may move the free ones (layers.js `place`).
import { T, WORLD, roomsOf, seats, spotsOf } from "./world.js";
import { nearestFree } from "./path.js";

/** Rooms a bot's desk is found in first, then any. Plain agents sit in the open space. */
const BOT_ROOMS = ["clevel", "specialists"];
const AGENT_ROOMS = ["team", "specialists"];

/**
 * Desks: who keeps which (`<room>.<desk>` ids, world.js desks). Everyone keeps
 * the one they had (`prev`: key → id) or their pin (`pins`: key → id); a
 * newcomer takes the first free one of their kind's rooms. Returns a Map.
 * PR A's seating (roles, pins, swaps) answers through `pins`.
 */
export function assignDesks(everyone, prev = new Map(), pins = {}) {
  const ids = new Set(WORLD.desks.map((d) => d.id));
  const next = new Map();
  const used = new Set();
  const take = (p, id) => {
    if (id && ids.has(id) && !used.has(id)) {
      next.set(p.key, id);
      used.add(id);
      return true;
    }
    return false;
  };
  for (const p of everyone) take(p, pins?.[p.key]);
  for (const p of everyone) if (!next.has(p.key)) take(p, prev?.get?.(p.key));
  for (const p of everyone) {
    if (next.has(p.key)) continue;
    const kinds = p.kind === "bot" ? BOT_ROOMS : AGENT_ROOMS;
    let free = null;
    for (const k of kinds) {
      const rooms = new Set(roomsOf(k).map((r) => r.id));
      free ??= WORLD.desks.find((d) => rooms.has(d.room) && !used.has(d.id));
    }
    free ??= WORLD.desks.find((d) => !used.has(d.id));
    if (free) take(p, free.id);
  }
  return next;
}

/** A figure's box on a tile: 16 × 26, feet on the tile's bottom. */
const onTile = (tx, ty) => ({ tx, ty, x: tx * T, y: (ty + 1) * T - 26, w: 16, h: 26 });

/**
 * Everyone's spot: key → { tx, ty, x, y, w, h, pose, facing, zone, room,
 * desk?, free }. `desks`: assignDesks's map. `free` says an extension may
 * move them (resting, and waiting about at the reception).
 */
export function placePeople(everyone, desks) {
  const out = new Map();
  const taken = new Set();
  const byId = new Map(WORLD.desks.map((d) => [d.id, d]));
  const mark = (tx, ty) => taken.add(`${tx},${ty}`);
  const roomOfTile = (tx, ty) => WORLD.rooms.find((r) => tx >= r.x && tx < r.x + r.w && ty >= r.y && ty < r.y + r.h)?.id ?? null;
  // Seats first: those at desks keep theirs.
  for (const p of everyone) {
    const d = byId.get(desks.get(p.key));
    if (d) mark(d.seat.x, d.seat.y);
  }
  const queue = spotsOf("owner-wait");
  const lounge = roomsOf("lounge").map((r) => r.id);
  const sofas = lounge.flatMap((id) => seats(id));
  const standing = [...spotsOf("sofa"), ...spotsOf("kitchen"), ...spotsOf("standby")];
  let q = 0;
  for (const p of everyone) {
    const d = byId.get(desks.get(p.key));
    if (p.zone === "queue") {
      const s = queue[q++] ?? nearestFree(queue[0] ?? { x: 5, y: 9 }, taken);
      if (!s) continue;
      mark(s.x, s.y);
      out.set(p.key, { ...onTile(s.x, s.y), pose: "wait", facing: "up", zone: "queue", room: roomOfTile(s.x, s.y), free: true });
    } else if (p.zone === "desk" && d) {
      out.set(p.key, { ...onTile(d.seat.x, d.seat.y), pose: "type", facing: d.facing === "up" ? "up" : "down", zone: "desk", room: d.room, desk: d.id, free: false });
    } else if (p.zone === "lounge") {
      const seat = sofas.find((s) => !taken.has(`${s.x},${s.y}`));
      if (seat) {
        mark(seat.x, seat.y);
        out.set(p.key, { ...onTile(seat.x, seat.y), pose: "sofa", facing: "down", zone: "lounge", room: roomOfTile(seat.x, seat.y), free: true });
        continue;
      }
      const s = standing.find((t) => !taken.has(`${t.x},${t.y}`)) ?? nearestFree(sofas[0] ?? { x: 40, y: 20 }, taken);
      if (!s) continue;
      mark(s.x, s.y);
      out.set(p.key, { ...onTile(s.x, s.y), pose: "stand", facing: s.facing ?? "down", zone: "lounge", room: roomOfTile(s.x, s.y), free: true });
    }
  }
  return out;
}
