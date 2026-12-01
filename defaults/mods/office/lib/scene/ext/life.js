// «Life» (Pixel Office's engine/life.ts): routines that always follow the
// real status, and cost no tokens. Someone resting (idle, done: the lounge)
// strolls between the coffee machine, the cooler, the fridge, the aquarium,
// a window, the bookshelf and the sofas, or rests in their own office (in the
// chair with the phone, rocking, feet up, watering a plant, at the window,
// kicking a ball). Someone waiting for the person paces the reception by the
// person's door with their sign up. Whoever rests next to another chats: one
// at a time «says» an icon in a cloud. Working people stay at their desks:
// only spots the building marks `free` move (layers.js), and a new status
// sends them straight to the place it gives.
//
// Nothing here runs on its own: the scene asks `stepMs` when to look again
// (between waves never sooner than 2 s); walks are glides, corner to corner,
// and leave only in a wave (walk.js), everyone together; a short chat follows
// each wave, a redraw a turn. While the office is hidden (`frame.live` false) the state stands still.
import { WORLD, room, roomAt, standBox, tileAt, walkable } from "../world.js";
import { Z } from "../layers.js";
import * as art from "../art.js";
import { WAVE_EVERY_MS, WAVE_MS, Walk, departure, distance, legsTo, tileOf, tkey, waitFor } from "./walk.js";

/** Tiles a second, walking about. */
export const SPEED = 4;
/** Mostly a stop this many waves' walk away (a long way is a few strolls). */
export const NEAR_WAVES = 3;
/** Seconds someone stays at a stop (min, max), by routine. */
export const DWELL = { rest: [8, 24], wait: [3, 9] };
/** A chat follows each wave, once they are where they went: CHAT_TURNS turns, who speaks
 *  changes every CHAT_TURN_MS (a redraw each), then quiet until the next wave. */
export const CHAT_TURN_MS = 4000;
export const CHAT_TURNS = 3;
export const CHAT_ICONS = ["coffee", "talk", "dots", "laugh", "chart", "fish"];
/** Someone unseen this long (another copy's filter, gone) loses their routine. */
const FORGET_MS = 60000;

/** What someone resting may go and look at, in the shared rooms only. */
const REST_THINGS = {
  "coffee-machine": "at the coffee machine",
  "water-cooler": "at the water cooler",
  aquarium: "watching the fish",
  bookshelf: "at the bookshelf",
  fridge: "looking into the fridge",
  microwave: "warming up lunch",
  window: "looking out of the window",
};
/** Nobody strolls into someone's office or the team room. */
const SHARED = new Set(["lounge", "reception", "corridor"]);


/** The stops of the building: rest stops in shared rooms, wait stops in the
 *  reception by the person's door, home stops in each office with a desk. */
export function stopsOf() {
  if (!WORLD) return { rest: [], wait: [], home: new Map() };
  const seatTiles = new Set(WORLD.desks.map((d) => tkey(d.seat)));
  const free = (x, y) => walkable(x, y) && tileAt(x, y) === "floor" && !seatTiles.has(`${x},${y}`);
  const seen = new Set();
  const add = (list, stop) => {
    if (seen.has(tkey(stop))) return;
    seen.add(tkey(stop));
    list.push(stop);
  };
  const rest = [];
  for (const item of WORLD.furniture) {
    const doing = REST_THINGS[item.type];
    if (!doing || !SHARED.has(room(item.room)?.kind)) continue;
    const x = item.x + Math.floor((item.w - 1) / 2);
    const y = item.type === "window" ? item.y + 1 : item.y + item.h;
    if (free(x, y)) add(rest, { x, y, facing: "up", pose: "stand", doing });
  }
  for (const s of WORLD.spots) {
    if (s.kind === "kitchen") add(rest, { x: s.x, y: s.y, facing: s.facing, pose: "stand", doing: "in the kitchen" });
    if (s.kind === "sofa") add(rest, { x: s.x, y: s.y, facing: "down", pose: "sofa", doing: "on the sofa" });
  }
  const wait = [];
  const door = WORLD.doors.find((d) => d.owner);
  const reception = WORLD.rooms.find((r) => r.kind === "reception");
  seen.clear();
  if (door && reception) {
    for (const s of WORLD.spots.filter((t) => t.kind === "owner-wait")) add(wait, { x: s.x, y: s.y, facing: "up", pose: "wait", doing: "waiting at your door" });
    for (let y = reception.y + 1; y < reception.y + reception.h - 1; y += 1) {
      for (let x = reception.x + 1; x < reception.x + reception.w - 1; x += 1) {
        const far = Math.abs(x - door.x) + Math.abs(y - door.y);
        if (far > 7 || !free(x, y)) continue;
        add(wait, { x, y, facing: far > 3 ? "left" : "up", pose: "wait", doing: "pacing the reception with a sign" });
      }
    }
    for (const item of WORLD.furniture) {
      if (item.type !== "aquarium" || item.room !== reception.id) continue;
      const s = { x: item.x, y: item.y + item.h };
      if (free(s.x, s.y) && !seen.has(tkey(s))) wait.push({ ...s, facing: "up", pose: "wait", doing: "waiting, watching the fish" });
    }
  }
  return { rest, wait, home: homeStops(free) };
}

/** Resting in one's own office (a `clevel` room with its desk). */
function homeStops(free) {
  const out = new Map();
  for (const office of WORLD.rooms.filter((r) => r.kind === "clevel")) {
    const desk = WORLD.desks.find((d) => d.room === office.id);
    if (!desk) continue;
    const list = [
      { ...desk.seat, facing: "down", pose: "phone", doing: "in their office, on the phone" },
      { ...desk.seat, facing: "down", pose: "rock", doing: "in their office, rocking the chair" },
      { ...desk.seat, facing: "down", pose: "feet", doing: "in their office, feet on the desk" },
    ];
    const inRoom = (x, y) => roomAt(x, y)?.id === office.id && free(x, y);
    for (const f of WORLD.furniture.filter((i) => i.room === office.id)) {
      if (f.type === "plant" || f.type === "big-plant" || f.type === "flowers") {
        if (inRoom(f.x - 1, f.y)) list.push({ x: f.x - 1, y: f.y, facing: "right", pose: "water", doing: "in their office, watering a plant" });
        else if (inRoom(f.x + 1, f.y)) list.push({ x: f.x + 1, y: f.y, facing: "left", pose: "water", doing: "in their office, watering a plant" });
      }
      if (f.type === "window") {
        const x = f.x + Math.floor((f.w - 1) / 2);
        if (inRoom(x, f.y + 1)) list.push({ x, y: f.y + 1, facing: "up", pose: "window", doing: "in their office, at the window" });
      }
    }
    const cx = office.x + Math.floor(office.w / 2);
    const cy = office.y + Math.floor(office.h / 2) + 2;
    for (const [x, y] of [[cx, cy], [cx - 1, cy], [cx + 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
      if (inRoom(x, y) && inRoom(x - 1, y) && inRoom(x + 1, y)) {
        list.push({ x, y, facing: "down", pose: "ball", doing: "in their office, kicking a ball" });
        break;
      }
    }
    out.set(office.id, list);
  }
  return out;
}

/** Which routine a spot allows: waiting about, resting, or none (working, a sign of trouble). */
export function modeFor(person, spot) {
  if (!spot?.free) return null;
  if (spot.zone === "queue") return "wait";
  if (spot.zone === "lounge" && !person.needs) return "rest";
  return null;
}

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
function mix(a, b) {
  let h = Math.imul(2166136261 ^ a, 16777619);
  h = Math.imul(h ^ b, 16777619);
  h ^= h >>> 13;
  return Math.imul(h, 2246822507) >>> 0;
}

/** The chat turn at `now` ({ wave, turn }), or null between chats. */
export function chatTurn(now) {
  const wave = now - (((now % WAVE_EVERY_MS) + WAVE_EVERY_MS) % WAVE_EVERY_MS);
  const at = now - wave - WAVE_MS;
  if (at < 0 || at >= CHAT_TURNS * CHAT_TURN_MS) return null;
  return { wave: wave / WAVE_EVERY_MS, turn: Math.floor(at / CHAT_TURN_MS) };
}

/** When the chat next changes after `now` (a turn, or its end), or Infinity. */
export function nextChat(now) {
  const wave = now - (((now % WAVE_EVERY_MS) + WAVE_EVERY_MS) % WAVE_EVERY_MS);
  for (let k = 0; k <= CHAT_TURNS; k += 1) {
    const t = wave + WAVE_MS + k * CHAT_TURN_MS;
    if (t > now) return t;
  }
  return wave + WAVE_EVERY_MS + WAVE_MS;
}

/**
 * Chat clouds: people resting (not walking) within two tiles of each other
 * form a group; in each, one at a time «says» an icon, taking turns, in the
 * chat after a wave. `who`: [{ key, x, y }] in tiles. Returns key → icon.
 */
export function chatClouds(who, now) {
  const t = chatTurn(now);
  if (!t) return new Map();
  const idle = [...who].sort((a, b) => (a.key < b.key ? -1 : 1));
  const group = new Map();
  const groups = [];
  for (const b of idle) {
    if (group.has(b.key)) continue;
    const members = [b];
    group.set(b.key, groups.length);
    for (let i = 0; i < members.length; i += 1) {
      for (const o of idle) {
        if (group.has(o.key)) continue;
        if (Math.abs(o.x - members[i].x) + Math.abs(o.y - members[i].y) <= 2) {
          group.set(o.key, groups.length);
          members.push(o);
        }
      }
    }
    groups.push(members);
  }
  const out = new Map();
  for (const members of groups) {
    if (members.length < 2) continue;
    const id = hash(members.map((m) => m.key).join("|"));
    const speaker = members[(t.turn + t.wave + id) % members.length];
    out.set(speaker.key, CHAT_ICONS[mix(id, t.wave * 8 + t.turn) % CHAT_ICONS.length]);
  }
  return out;
}

/** Where someone stands at a tile, as a spot the building draws. */
function spotAt(base, tile, pose, facing, extra = {}) {
  return { ...base, ...standBox(tile.x, tile.y), tx: tile.x, ty: tile.y, pose, facing, room: roomAt(tile.x, tile.y)?.id ?? base.room, ...extra };
}

/** The life extension: one per office, its state shared by every copy (time-keyed, so any copy may step it). */
export class Life {
  constructor({ random = Math.random } = {}) {
    this.id = "life";
    this.random = random;
    this.map = null;
    this.stopsNow = null;
    this.routines = new Map();
    this.bases = new Map();
  }

  /** The building's stops, worked out again when the map changes. */
  get stops() {
    if (this.map !== WORLD) {
      this.map = WORLD;
      this.stopsNow = stopsOf();
    }
    return this.stopsNow;
  }

  enabled(frame) {
    const on = frame.office?.life !== false;
    if (!on && this.routines.size) this.routines.clear();
    return on;
  }

  dwell(mode) {
    const [a, b] = DWELL[mode];
    return (a + (b - a) * this.random()) * 1000;
  }

  /** The person's own office, if the scene says which desk is theirs and it is in one. */
  homeOf(key, frame) {
    const id = frame.desks?.get?.(key) ?? null;
    const desk = id ? WORLD?.desks.find((d) => d.id === id) : null;
    return desk && room(desk.room)?.kind === "clevel" ? desk.room : null;
  }

  /** The tiles others stand on or go to (their base, else their stop). */
  taken(except) {
    const out = new Map();
    for (const [k, s] of this.bases) if (k !== except) out.set(tkey(tileOf(s)), k);
    for (const [k, r] of this.routines) if (k !== except && r.stop) out.set(tkey(r.stop), k);
    return out;
  }

  /** Where a free person is now; moves their routine on when the clock says (never while hidden). */
  place(person, spot, frame) {
    const mode = modeFor(person, spot);
    if (!mode) {
      this.routines.delete(person.key);
      this.bases.delete(person.key);
      return spot;
    }
    this.bases.set(person.key, spot);
    const id = `${mode}|${tkey(tileOf(spot))}|${spot.pose}`;
    let r = this.routines.get(person.key);
    if (!r || r.base !== id) {
      if (!frame.live) return spot;
      // A new real place: there first, a look around, then the routine.
      const home = this.homeOf(person.key, frame);
      const own = mode === "rest" && (this.stops.home.get(home)?.length ?? 0) > 0;
      r = { mode, base: id, stop: null, from: null, walk: null, next: departure(frame.now + this.dwell(mode) / 2), home: own && this.random() < 0.5, seen: frame.now };
      this.routines.set(person.key, r);
      return { ...spot, routine: mode };
    }
    if (frame.live) {
      r.seen = frame.now;
      this.advance(person.key, r, spot, frame);
    }
    return this.spotOf(r, spot);
  }

  /** One routine, on to `frame.now`: the walk's next leg, or, at a wave once the stay is over, a new stop. */
  advance(key, r, base, frame) {
    const now = frame.now;
    if (r.walk) {
      r.walk.advance(now);
      if (!r.walk.done(now)) return;
      r.walk = null;
    }
    if (now < r.next) return;
    const homeList = this.stops.home.get(this.homeOf(key, frame)) ?? [];
    if (r.mode === "rest" && homeList.length && this.random() < 0.2) r.home = !r.home;
    if (!homeList.length) r.home = false;
    const taken = this.taken(key);
    const baseTile = tileOf(base);
    const before = r.stop;
    const from = before ? { x: before.x, y: before.y } : baseTile;
    const source = r.home ? homeList : this.stops[r.mode];
    const list = source.filter((s) => (r.home || !taken.has(tkey(s))) && tkey(s) !== tkey(baseTile) && (!before || tkey(s) !== tkey(before) || s.pose !== before.pose));
    // Now and then back to the real place; else a new stop, half the time next to another resting
    // one, and mostly one at most NEAR_WAVES waves' walk away.
    const back = before !== null && !r.home && this.random() < (r.mode === "wait" ? 0.4 : 0.25);
    const others = r.mode === "rest" && !r.home ? [...this.routines].filter(([k, o]) => k !== key && o.mode === "rest").map(([k, o]) => o.stop ?? tileOf(this.bases.get(k) ?? { x: -99, y: -99, w: 0, h: 0 })) : [];
    const near = list.filter((s) => others.some((o) => Math.abs(o.x - s.x) + Math.abs(o.y - s.y) <= 2));
    let pool = near.length && this.random() < 0.5 ? near : list;
    const close = pool.filter((s) => distance(from, s) <= (NEAR_WAVES * SPEED * WAVE_MS) / 1000);
    if (close.length && this.random() < 0.7) pool = close;
    const stop = back || pool.length === 0 ? null : pool[Math.floor(this.random() * pool.length)];
    const to = stop ?? baseTile;
    const legs = tkey(from) === tkey(to) ? [] : legsTo(from, to, SPEED);
    if (legs === null) {
      // No way there: stay, look again at a later wave.
      r.next = departure(now + this.dwell(r.mode));
      return;
    }
    r.from = before;
    r.stop = stop;
    r.walk = legs.length ? new Walk(legs, now, from) : null;
    r.next = departure((r.walk?.arrives ?? now) + this.dwell(r.mode));
  }

  /** The spot a routine shows: waiting for its wave, under way, at a stop, or at the real place. */
  spotOf(r, base) {
    const extra = { routine: r.mode };
    const at = (stop, more = {}) => (stop ? spotAt(base, stop, stop.pose, stop.facing, { ...extra, doing: stop.doing, ...more }) : Object.keys(more).length ? spotAt(base, tileOf(base), base.pose, base.facing, { ...extra, ...more }) : { ...base, ...extra });
    if (!r.walk) return at(r.stop);
    if (r.walk.waiting) return at(r.from);
    const leg = r.walk.leg;
    const last = r.walk.i === r.walk.legs.length - 1;
    if (!last) return spotAt(base, leg, "stand", r.walk.facing() ?? "down", { ...extra, glide: leg.ms, walking: true, doing: "walking about" });
    return at(r.stop, { glide: leg.ms, walking: true });
  }

  /** Chat clouds over people resting together (not walking). */
  nodes(frame) {
    const resting = [];
    for (const p of frame.people) {
      const r = this.routines.get(p.key);
      const s = frame.spots?.get?.(p.key);
      if (!r || r.mode !== "rest" || !s || r.walk?.moving(frame.now)) continue;
      resting.push({ key: p.key, ...tileOf(s), spot: s });
    }
    if (resting.length < 2) return [];
    const out = [];
    for (const [key, icon] of chatClouds(resting, frame.now)) {
      const s = resting.find((b) => b.key === key).spot;
      const pic = art.mark(`cloud-${icon}`);
      out.push({ id: `cloud-${key}`, kind: "cloud", key, icon, x: s.x + 13, y: s.y - 12, w: 15, h: 13, z: Z.sign - 2, ...(pic ?? { hidden: true }) });
    }
    return out;
  }

  /** When to look again: the next leg, stay or chat turn; null when nobody has a routine. */
  stepMs(frame) {
    if (!this.routines.size) return null;
    let at = Infinity;
    let resting = 0;
    for (const r of this.routines.values()) {
      at = Math.min(at, r.walk ? r.walk.nextAt() : r.next);
      if (r.mode === "rest") resting += 1;
    }
    if (resting >= 2) at = Math.min(at, nextChat(frame.now));
    return waitFor(at, frame.now);
  }

  /** Forgets whoever has not been seen for a while. The rest moves on in `place`, on the same clock. */
  step(frame) {
    for (const [k, r] of this.routines) {
      if (frame.now - r.seen > FORGET_MS) {
        this.routines.delete(k);
        this.bases.delete(k);
      }
    }
  }
}

/** The office's one life. */
export const life = new Life();
