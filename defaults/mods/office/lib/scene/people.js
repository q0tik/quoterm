// Where everyone is in the building, by what they are doing (the rule from
// Pixel Office): working at their desk, waiting for the person in front of
// the person's office with a sign, resting in the lounge, away: not here.
// Pure; extensions (life) may move the free ones (layers.js `place`).
import { T, WORLD, roomsOf, seats, spotsOf } from "./world.js";
import { nearestFree } from "./path.js";
import { assignBotSeats } from "../plugin/seating.js";

/**
 * Desks: who sits where (`<room>.<desk>` ids, as the plugin's map names
 * them). Bots are seated by Pixel Office's own rule (lib/plugin/seating.js:
 * a pin first, then a desk of their role — "[QA] …" and a room's
 * `forRole: "QA"` — then the one they had, then a free office, kept); workers
 * and agents at the desks of the team rooms, keeping theirs. `prev`: key →
 * desk from before; `pins`: key → desk (shared "quoterm.office.pins"; a pin
 * to a desk this map doesn't have is the other view's and is left alone).
 */
export function assignDesks(everyone, prev = new Map(), pins = {}) {
  const ids = new Set(WORLD.desks.map((d) => d.id));
  const mine = Object.fromEntries(Object.entries(pins ?? {}).filter(([, id]) => ids.has(id)));
  const before = Object.fromEntries([...(prev ?? new Map())].filter(([, id]) => ids.has(id)));
  const bots = everyone.filter((p) => p.kind === "bot");
  const roles = Object.fromEntries(bots.filter((p) => p.role).map((p) => [p.key, p.role]));
  // A steady "random" pick: the same bot takes the same free office each time.
  const random = seeded(bots.map((p) => p.key).join("|"));
  const { seats } = assignBotSeats(bots.map((p) => p.key), WORLD.desks, mine, before, random, roles);
  const next = new Map();
  const used = new Set();
  for (const [key, desk] of seats) if (desk) { next.set(key, desk.id); used.add(desk.id); }
  const team = WORLD.desks.filter((d) => d.roomKind === "team");
  const others = everyone.filter((p) => p.kind !== "bot");
  const take = (p, id) => {
    if (!id || used.has(id) || !ids.has(id)) return false;
    next.set(p.key, id);
    used.add(id);
    return true;
  };
  for (const p of others) take(p, mine[p.key]);
  for (const p of others) if (!next.has(p.key)) take(p, before[p.key]);
  for (const p of others) {
    if (next.has(p.key)) continue;
    const free = team.find((d) => !used.has(d.id)) ?? WORLD.desks.find((d) => !used.has(d.id) && !d.role);
    if (free) take(p, free.id);
  }
  return next;
}

function seeded(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    return (h % 100000) / 100000;
  };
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
