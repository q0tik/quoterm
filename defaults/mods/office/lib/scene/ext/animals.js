// The office's animals (Pixel Office's engine/animals.ts): two cats, a dog
// and a parrot (species.js), each in the coat the person chose. Walkers go
// the building's shortest way, corner to corner (walk.js); the parrot flies
// straight, up in an arc and down, and perches on a shelf, its cage, a
// window sill or someone's shoulder. The dog keeps to whoever it went to;
// the cats sleep on sofas, beds, desks and sills. Pure decoration: nobody
// waits for them and they block no one.
//
// Settings → Office switches them all ("quoterm.office".animals) and each one
// (shared "quoterm.office.animals": `{ id: { off?, coat? } }`, lib/place.js
// recoat/toggle); in decor mode a click on one is decor's (ext/decor.js): its
// panel switches it and picks its coat. Outside it, a hover names it.
//
// Nothing runs on its own: the scene asks `stepMs` when to look again
// (between waves never sooner than 2 s); a walk is a glide per leg and leaves
// only in a wave (walk.js), with the people's; a sitting pose's frame changes
// with the redraws there are, not with a timer of its own. While the office is
// hidden (`frame.live` false) the state stands still.
import { shared } from "herdr";
import { T, WORLD, room, roomAt, tileAt, walkable } from "../world.js";
import { depth } from "../layers.js";
import { version } from "../config.js";
import * as art from "../art.js";
import { PETS, petChoices, readAnimals, roster } from "./species.js";
import { WAVE_MS, Walk, departure, legsTo, strideMs, tileOf, tkey, waitFor } from "./walk.js";

/** A sitting or sleeping animal's next frame (tail, breath), shown at the next redraw after this long. */
export const IDLE_MS = 1200;

/** What an animal is doing there, for its hover. */
const DOING = {
  anywhere: "strolling", sofa: "on the sofa", desk: "on a desk", window: "on the window sill", aquarium: "watching the fish",
  bowl: "at the bowl", bed: "on its bed", "owner-door": "at your door", bot: "next to someone", shoulder: "on someone's shoulder",
  shelf: "on the bookshelf", cage: "in its cage",
};

// The map is read while the app runs (world.js): what depends on it is worked out per map.
let seatsFor = null;
let seatTiles = new Set();
const seatsOfMap = () => {
  if (seatsFor !== WORLD) {
    seatsFor = WORLD;
    seatTiles = new Set((WORLD?.desks ?? []).map((d) => tkey(d.seat)));
  }
  return seatTiles;
};
const kindAt = (x, y) => roomAt(x, y)?.kind ?? null;

/**
 * The places a routine may send an animal: [{ x, y (the floor tile it goes
 * to), perch? (the tile it hops up onto), dy (art px up, < 0), facing,
 * follow? (a person's key) }]. `people`: [{ key, x, y, walking }] in tiles.
 */
export function spotsFor(sp, at, people = []) {
  if (!WORLD) return [];
  const seatTiles = seatsOfMap();
  const kinds = new Set(sp.rooms);
  const inRooms = (x, y) => kinds.has(kindAt(x, y));
  const free = (x, y) => walkable(x, y) && tileAt(x, y) === "floor" && !seatTiles.has(`${x},${y}`) && inRooms(x, y);
  const near = (x, y) => {
    for (const [dx, dy] of [[0, 1], [-1, 0], [1, 0], [0, -1]]) if (free(x + dx, y + dy)) return { x: x + dx, y: y + dy };
    return null;
  };
  const items = (types) => WORLD.furniture.filter((f) => types.includes(f.type) && kinds.has(room(f.room)?.kind));
  const out = [];
  switch (at) {
    case "anywhere":
      for (let y = 0; y < WORLD.height; y += 2) for (let x = 0; x < WORLD.width; x += 2) if (free(x, y)) out.push({ x, y, dy: 0, facing: (x + y) % 4 ? "left" : "right" });
      break;
    case "sofa":
      for (const s of WORLD.spots) if (s.kind === "sofa" && inRooms(s.x, s.y)) out.push({ x: s.x, y: s.y, dy: -5, facing: "right" });
      break;
    case "desk":
      for (const d of WORLD.desks) {
        if (!kinds.has(d.roomKind)) continue;
        const a = near(d.x + 1, d.y);
        if (a) out.push({ ...a, perch: { x: d.x + 1, y: d.y }, dy: -9, facing: "left" });
      }
      break;
    case "window":
      for (const f of items(["window"])) {
        const a = { x: f.x + Math.floor(f.w / 2), y: f.y + 1 };
        if (free(a.x, a.y)) out.push({ ...a, perch: { x: a.x, y: f.y }, dy: 2, facing: "right" });
      }
      break;
    case "aquarium":
      for (const f of items(["aquarium"])) {
        const a = { x: f.x, y: f.y + f.h };
        if (free(a.x, a.y)) out.push({ ...a, dy: 0, facing: "right" });
      }
      break;
    case "bowl":
      for (const f of items(["pet-bowl"])) {
        const a = near(f.x, f.y);
        if (a) out.push({ ...a, dy: 0, facing: a.x < f.x ? "right" : "left" });
      }
      break;
    case "bed":
      for (const f of items(["pet-bed"])) out.push({ x: f.x, y: f.y, dy: -2, facing: "right" });
      break;
    case "owner-door": {
      const door = WORLD.doors.find((d) => d.owner);
      if (door) for (const [dx, dy] of [[-2, 1], [2, 1], [-1, 2], [1, 2]]) if (free(door.x + dx, door.y + dy)) out.push({ x: door.x + dx, y: door.y + dy, dy: 0, facing: dx < 0 ? "right" : "left" });
      break;
    }
    case "bot":
      for (const b of people) {
        if (b.walking) continue;
        const a = near(b.x, b.y);
        if (a) out.push({ ...a, dy: 0, facing: a.x < b.x ? "right" : "left", follow: b.key });
      }
      break;
    case "shoulder":
      for (const b of people) if (!b.walking && inRooms(b.x, b.y)) out.push({ x: b.x, y: b.y, perch: { x: b.x, y: b.y }, dy: -15, facing: "right", follow: b.key });
      break;
    case "shelf":
      for (const f of items(["bookshelf"])) out.push({ x: f.x, y: f.y, perch: { x: f.x + (f.w > 1 ? 1 : 0), y: f.y }, dy: -18, facing: "left" });
      break;
    case "cage":
      for (const f of items(["bird-cage"])) out.push({ x: f.x, y: f.y, perch: { x: f.x, y: f.y }, dy: -9, facing: "right" });
      break;
    default:
      break;
  }
  return out;
}

/** An animal's box (art px): centred on its tile, standing on its bottom, lifted by `dy`. */
export function animalBox(p, size) {
  return { x: Math.round(p.x * T + 8 - size.w / 2), y: Math.round((p.y + 1) * T - 1 - size.h + p.dy), w: size.w, h: size.h };
}

const sizeOf = (sp) => art.animalSize?.(sp) ?? { w: sp.w, h: sp.h };
// The frames of a pose, as the plugin's framesOf: walkers walk, fliers fly with the same list, a missing pose sits.
const framesOf = (sp, pose) => Math.max(1, art.animalFrames?.(sp, pose) ?? (pose === "walk" || pose === "fly" ? sp.sprites.walk : sp.sprites[pose] ?? sp.sprites.sit).length);
/** The palette's colour names a species' legend may use (`@name`), as the plugin's BASE_PALETTE. */
export const paletteKeys = () => new Set(Object.keys(art.palette?.("day") ?? {}));

/** The people as the animals see them: tiles, and whether they are on their way. */
function peopleOf(frame) {
  const out = [];
  for (const p of frame.people ?? []) {
    const s = frame.spots?.get?.(p.key);
    if (s) out.push({ key: p.key, ...tileOf(s), walking: Boolean(s.walking), spot: s });
  }
  return out;
}

/** The zoo: every animal's state, on the scene's one clock (any copy may move it to `now`). */
export class Zoo {
  /** `species`: given (tests), else read from the office's animals/ (config.js), again at every reload. */
  constructor({ random = Math.random, species = null } = {}) {
    this.id = "animals";
    this.random = random;
    this.states = new Map();
    this.species = species;
    this.fixed = Boolean(species);
    this.errors = [];
    this.read = null;
    this.reading = null;
  }

  /** Reads the species when the office's files are new to it (the first time, after a reload). */
  ensure(frame) {
    if (this.fixed || this.reading || !frame.live || this.read === version()) return;
    const v = version();
    this.reading = readAnimals(paletteKeys()).then(
      (r) => {
        this.species = r.species;
        this.errors = r.errors;
        for (const e of r.errors) console.error(`office: ${e}`);
        this.read = v;
        this.reading = null;
      },
      (e) => {
        this.errors = [String(e?.message ?? e)];
        this.read = v;
        this.reading = null;
      },
    );
  }

  /** Every animal the species have: `{ id, name, species, speciesName, coat, coats }` (decor's panel lists them). */
  roster() {
    return roster(this.species);
  }

  enabled(frame) {
    return frame.office?.animals !== false;
  }

  /** The person's choices: shared "quoterm.office.animals" (the plugin's own shape). */
  choices() {
    return petChoices(shared(PETS));
  }

  stay(r) {
    return (r.stay[0] + (r.stay[1] - r.stay[0]) * this.random()) * 1000;
  }

  /** Which animals are in, in which coat; a newcomer starts at a spot of its first routine. */
  sync(frame) {
    this.ensure(frame);
    if (!this.species || !WORLD) return;
    const choices = this.choices();
    const want = new Set();
    for (const a of this.roster()) {
      const c = choices[a.id] ?? {};
      if (c.off) continue;
      want.add(a.id);
      const sp = this.species.find((x) => x.id === a.species);
      const coat = sp.coats.some((k) => k.id === c.coat) ? c.coat : a.coat;
      const s = this.states.get(a.id);
      if (s) {
        Object.assign(s, { coat, sp, name: a.name });
        continue;
      }
      if (!frame.live) continue;
      const r = sp.routines[0];
      const first = this.pick(sp, r, peopleOf(frame), a.id);
      const all = spotsFor(sp, "anywhere");
      const start = first ?? (all.length ? all[Math.floor(this.random() * all.length)] : null);
      if (!start) continue;
      const at = start.perch ?? start;
      this.states.set(a.id, {
        id: a.id, name: a.name, sp, coat, pos: { x: at.x, y: at.y, dy: start.dy }, ground: { x: start.x, y: start.y },
        walk: null, dest: null, routine: first ? r : null, was: null, spot: start, until: departure(frame.now + (first ? this.stay(r) : 3000)), check: frame.now, facing: start.facing,
      });
    }
    for (const id of [...this.states.keys()]) if (!want.has(id)) this.states.delete(id);
  }

  /** A free spot for a routine: not where another animal is or goes. */
  pick(sp, r, people, self) {
    const taken = new Set();
    for (const s of this.states.values()) if (s.id !== self && s.spot) taken.add(tkey(s.spot.perch ?? s.spot));
    const list = spotsFor(sp, r.at, people).filter((s) => !taken.has(tkey(s.perch ?? s)));
    return list.length ? list[Math.floor(this.random() * list.length)] : null;
  }

  nextRoutine(sp) {
    const total = sp.routines.reduce((a, r) => a + r.weight, 0);
    let roll = this.random() * total;
    for (const r of sp.routines) {
      roll -= r.weight;
      if (roll <= 0) return r;
    }
    return sp.routines[sp.routines.length - 1];
  }

  /** Off to a spot at the next wave: walkers by the shortest way (down from a perch first, up onto one last), fliers in an arc. */
  go(s, spot, r, now) {
    const prev = s.spot;
    s.was = s.routine;
    s.routine = r;
    s.spot = spot;
    s.check = departure(now + 4000);
    const goal = spot.perch ?? spot;
    let legs;
    let from;
    if (s.sp.moves === "fly") {
      from = s.pos;
      const length = Math.max(0.5, Math.hypot(goal.x - from.x, goal.y - from.y));
      // Up and down within one wave: a long flight is a quicker one.
      const ms = Math.min(WAVE_MS / 2, Math.max(300, Math.round(((length / s.sp.speed) * 1000) / 2)));
      const lift = Math.min(24, 6 + length * 2);
      legs = [
        { x: (from.x + goal.x) / 2, y: (from.y + goal.y) / 2, dy: (from.dy + spot.dy) / 2 - lift, ms },
        { x: goal.x, y: goal.y, dy: spot.dy, ms },
      ];
    } else {
      legs = [];
      from = { x: Math.round(s.pos.x), y: Math.round(s.pos.y) };
      const ground = prev?.perch ? { x: prev.x, y: prev.y } : from;
      if (prev?.perch) legs.push({ ...ground, dy: 0, ms: 300 });
      // As the plugin's: once it leaves, it walks the whole way at its speed (not a piece a wave).
      const path = legsTo(ground, { x: spot.x, y: spot.y }, s.sp.speed, { whole: true });
      if (path) legs.push(...path.map((l) => ({ ...l, dy: 0 })));
      else legs.push({ x: spot.x, y: spot.y, dy: 0, ms: 300 });
      if (spot.perch) legs.push({ x: spot.perch.x, y: spot.perch.y, dy: spot.dy, ms: 300 });
      else if (spot.dy) legs.push({ x: spot.x, y: spot.y, dy: spot.dy, ms: 300 });
    }
    if (!legs.length) {
      // Already there.
      s.walk = null;
      s.pos = { x: goal.x, y: goal.y, dy: spot.dy };
      s.until = departure(now + this.stay(r));
      return;
    }
    const last = legs[legs.length - 1];
    s.walk = new Walk(legs, now, from, { whole: s.sp.moves !== "fly" });
    s.dest = { x: last.x, y: last.y, dy: last.dy };
    s.until = departure(s.walk.arrives + this.stay(r));
  }

  /** Everyone on to `frame.now`: the next leg of a walk, a follower after its person, a new routine when a stay ends. */
  advance(frame) {
    const now = frame.now;
    const people = peopleOf(frame);
    const byKey = new Map(people.map((p) => [p.key, p]));
    for (const s of this.states.values()) {
      if (s.walk) {
        s.walk.advance(now);
        if (!s.walk.done(now)) continue;
        s.walk = null;
        s.pos = s.dest;
        s.was = null;
        s.facing = s.spot?.facing ?? s.facing;
      }
      if (s.spot?.follow) {
        const b = byKey.get(s.spot.follow);
        if (!b) s.until = now;
        else if (s.routine?.at === "shoulder") {
          // Rides along: drawn on the person wherever they are (nodes()).
          s.pos = { x: b.x, y: b.y, dy: s.spot.dy };
        } else if (s.routine?.follow && now >= s.check) {
          s.check = departure(now + 4000);
          if (!b.walking && Math.abs(b.x - s.pos.x) + Math.abs(b.y - s.pos.y) > 2.5) {
            const again = spotsFor(s.sp, "bot", [b])[0];
            if (again) {
              const until = s.until;
              this.go(s, again, s.routine, now);
              s.until = Math.max(until, s.walk?.arrives ?? now);
              continue;
            }
          }
        }
      }
      if (now >= s.until) {
        const r = this.nextRoutine(s.sp);
        const spot = this.pick(s.sp, r, people, s.id);
        if (spot) this.go(s, spot, r, now);
        else s.until = departure(now + 5000);
      }
    }
  }

  /** The animals' nodes: where each is (or the leg it glides on), its pose and coat. */
  nodes(frame) {
    this.sync(frame);
    if (frame.live) this.advance(frame);
    const out = [];
    for (const s of this.states.values()) {
      const leg = s.walk && !s.walk.waiting ? s.walk.leg : null;
      const moving = Boolean(s.walk?.gliding(frame.now));
      const paused = Boolean(leg) && !moving && !s.walk.done(frame.now);
      let p = leg ? { x: leg.x, y: leg.y, dy: leg.dy } : s.pos;
      let glide = leg ? leg.ms : null;
      let over = null;
      // Waiting for its wave, it is still at the last place, as it was there.
      const routine = s.walk?.waiting ? s.was ?? s.routine : s.routine;
      if (!moving && routine?.at === "shoulder" && s.spot?.follow) {
        const b = frame.spots?.get?.(s.spot.follow);
        if (b) {
          const t = tileOf(b);
          p = { x: t.x, y: t.y, dy: s.spot.dy };
          glide = b.glide ?? null;
          over = depth(b.y + b.h) + 0.5;
        }
      }
      const facing = moving ? facingOf(s.walk) ?? s.facing : s.facing;
      if (moving) s.facing = facing;
      const pose = moving ? (s.sp.moves === "fly" ? "fly" : "walk") : paused ? "sit" : routine?.pose ?? "sit";
      const size = sizeOf(s.sp);
      const box = animalBox(p, size);
      const n = framesOf(s.sp, pose);
      const pic = (f) => art.animal?.(s.sp, s.coat, pose, f, facing) ?? null;
      const node = {
        id: `animal-${s.id}`, kind: "animal", animal: s.id, species: s.sp.id, name: s.name, coat: s.coat, pose, facing, ...box,
        // On the floor just behind whoever stands on the same row; on a perch or a shoulder, over it.
        z: over ?? depth(box.y + box.h - p.dy) + (p.dy < 0 ? 0.3 : -0.3),
        glide, doing: `${s.name}: ${moving ? (s.sp.moves === "fly" ? "flying" : "walking") : DOING[routine?.at ?? "anywhere"]}`,
      };
      if (moving && n > 1) {
        // Its legs take turns as the plugin's do (four frames a tile), drawn by the scene's
        // quick view while it walks (`stride`), not by a redraw of the office.
        const list = Array.from({ length: n }, (_, f) => pic(f));
        if (list.every(Boolean)) node.frames = { list, ms: strideMs(s.sp.speed), stride: true, until: s.walk.at };
        else node.hidden = true;
      } else {
        const one = pic(moving ? 0 : Math.floor(frame.now / IDLE_MS) % n);
        if (one) Object.assign(node, one, { w: box.w, h: box.h });
        else node.hidden = true;
      }
      out.push(node);
    }
    return out;
  }

  /** When to look again: the next leg, the end of a stay, a follower's look; null with no animals. */
  stepMs(frame) {
    if (this.reading) return 2000;
    if (!this.states.size) return null;
    let at = Infinity;
    let underway = false;
    for (const s of this.states.values()) {
      if (s.walk) {
        at = Math.min(at, s.walk.nextAt());
        if (s.walk.whole && !s.walk.waiting) underway = true;
      } else at = Math.min(at, s.until, s.routine?.follow ? s.check : Infinity);
    }
    return waitFor(at, frame.now, underway);
  }

  /** On to `frame.now` (any copy may call it: the same time moves nothing twice). */
  step(frame) {
    this.sync(frame);
    this.advance(frame);
  }

  /** An animal's hover: its name and what it does. */
  tooltip(node) {
    return node.kind === "animal" ? node.doing : undefined;
  }
}

function facingOf(walk) {
  const f = walk.facing();
  return f === "left" || f === "right" ? f : null;
}

/** The office's one zoo. */
export const zoo = new Zoo();
