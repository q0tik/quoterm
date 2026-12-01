// Where every picture of the office goes, in art pixels: pure, so tests and
// tools/office-art/preview.ts lay it out exactly as the mod does.
//
// One floor ("band") is BAND art px tall: the wall (16 px), then the floor.
// From left to right: the lounge (sofa, cooler, coffee), a desk per person,
// and the person's own office (the big desk, the door) on the right, where
// those who wait for the person stand in a queue. A narrow block wraps the
// desks onto more floors; the strip at the bottom scrolls sideways instead.
import { SPRITES } from "../art/sprites.js";
import { BAND } from "./place.js";

export const WALL = 16;
export const DESK_W = 40;
export const LOUNGE_W = 116;
const QUEUE_STEP = 15;
const BOSS_BASE = 76;
/** Box top of a standing figure (16 × 26, feet on the floor's middle). */
const STAND_Y = 32;
/** Box top of a figure sitting at a desk, behind it. */
const SIT_Y = 12;
const DESK_Y = 36;

export const bossWidth = (queue) => BOSS_BASE + QUEUE_STEP * Math.max(2, queue);

const spriteBox = (name, x, y) => {
  const s = SPRITES[name];
  return s ? { x: x + s[2], y: y + s[3], w: s[0], h: s[1] } : { x, y, w: 0, h: 0 };
};

/**
 * Lays the office out. `everyone`: model.js `people`, in order; `seating`:
 * lib/seating.js `plan` ({ seats: key → desk id, desks: [{ id, zone }] }), the
 * desks in the order they stand, a role's zone after the common ones with
 * its name over its first desk.
 * `width`: the block's width in art px; `wrap`: put desks on more floors when
 * they don't fit (the right panel, a window) rather than scroll (the strip).
 * Returns `{ w, h, bands, desks, spots, owner, door, nodes }`: every node is
 * `{ id, x, y, w, h, z, sprite? , text?, avatar?, kind, key? }` in art px, the
 * spots say where each person is (`{ x, y, pose, zone }`), and `owner` / `door`
 * where letters to the person and to the outside land.
 */
export function layout(everyone, seating, { width = 600, wrap = false } = {}) {
  const seats = seating?.seats ?? new Map();
  const plan = seating?.desks ?? [];
  const deskCount = plan.length;
  const queue = everyone.filter((p) => p.zone === "queue");
  const bossW = bossWidth(queue.length);
  // The floors: the lounge first, desks after it, the person's office last.
  const bands = [];
  let band = { x: 0, desks: [] };
  bands.push(band);
  let x = LOUNGE_W;
  const desks = [];
  for (let d = 0; d < deskCount; d += 1) {
    if (wrap && x + DESK_W > width && x > 0) {
      band = { x: 0, desks: [] };
      bands.push(band);
      x = 0;
    }
    desks.push({ index: d, id: plan[d].id, zone: plan[d].zone, band: bands.length - 1, x });
    band.desks.push(d);
    x += DESK_W;
  }
  if (wrap && x + bossW > width && x > 0) {
    bands.push({ x: 0, desks: [] });
    x = 0;
  }
  const lastBand = bands.length - 1;
  const rowWidth = (i) => (i === 0 ? LOUNGE_W : 0) + bands[i].desks.length * DESK_W + (i === lastBand ? bossW : 0);
  const W = Math.max(width, ...bands.map((_b, i) => rowWidth(i)));
  const H = bands.length * BAND;
  const top = (i) => i * BAND;
  const bossX = W - bossW;
  const bossTop = top(lastBand);

  const nodes = [];
  const add = (n) => nodes.push(n);
  const thing = (id, sprite, x0, y0, z, extra = {}) => add({ id, sprite, ...spriteBox(sprite, x0, y0), z, kind: "thing", ...extra });

  // Walls and floors, repeated across every floor.
  for (let i = 0; i < bands.length; i += 1) {
    for (let fx = 0; fx < W; fx += 256) {
      thing(`wall-${i}-${fx}`, "wall", fx, top(i), 0);
      thing(`floor-${i}-${fx}`, "floor", fx, top(i) + WALL, 0);
    }
  }
  // The lounge.
  thing("lounge-window", "window", 38, 0, 1);
  thing("lounge-plant", "big-plant", 2, 22, 2);
  thing("lounge-sofa", "sofa", 18, 24, 2);
  thing("lounge-cooler", "cooler", 56, 24, 2);
  thing("lounge-coffee", "coffee", 72, 24, 2);
  thing("lounge-shelf", "plant", 94, 24, 2);
  const sofa = [{ x: 18, y: 11 }, { x: 34, y: 11 }];
  const standing = [{ x: 52, y: STAND_Y + 2 }, { x: 68, y: STAND_Y + 2 }, { x: 86, y: STAND_Y }, { x: 100, y: STAND_Y + 2 }, { x: 4, y: STAND_Y + 2 }];
  // The person's office.
  thing("boss-door", "door", bossX + 4, bossTop, 1);
  thing("boss-window", "window", bossX + bossW - 48, bossTop, 1);
  thing("boss-desk", "ceo-desk", bossX + bossW - 54, bossTop + 22, 2);
  thing("boss-plant", "plant", bossX + bossW - 16, bossTop + 30, 2);
  add({ id: "boss-label", text: "You", x: bossX + bossW - 50, y: bossTop + 3, w: 22, h: 8, z: 6, kind: "label" });
  const owner = { x: bossX + bossW - 30, y: bossTop + 26 };
  const door = { x: bossX + 10, y: bossTop + 6 };

  // Where each person is now.
  const spots = new Map();
  let sofaUsed = 0;
  let standUsed = 0;
  queue.forEach((p, i) => {
    spots.set(p.key, { x: owner.x - 40 - i * QUEUE_STEP, y: bossTop + STAND_Y, pose: "wait", zone: "queue" });
  });
  for (const p of everyone) {
    if (spots.has(p.key) || p.zone === "away") continue;
    const d = desks.find((x) => x.id === seats.get(p.key));
    const atDesk = d ? { x: d.x + 12, y: top(d.band) + SIT_Y } : { x: 0, y: SIT_Y };
    if (p.zone === "desk") spots.set(p.key, { ...atDesk, pose: "type", zone: "desk" });
    else if (sofaUsed < sofa.length) spots.set(p.key, { ...sofa[sofaUsed++], pose: "sofa", zone: "lounge" });
    else if (standUsed < standing.length) spots.set(p.key, { ...standing[standUsed++], pose: "stand", zone: "lounge" });
    // The lounge is full: resting at the desk.
    else spots.set(p.key, { ...atDesk, pose: "rest", zone: "lounge" });
  }
  // Desks: each person's, empty or not.
  const byDesk = new Map();
  for (const p of everyone) byDesk.set(seats.get(p.key), p);
  for (const d of desks) {
    const p = byDesk.get(d.id);
    // A role's zone: its name over its first desk.
    if (d.zone && (d.index === 0 || desks[d.index - 1].zone !== d.zone)) {
      add({ id: `zone-${d.zone}`, text: d.zone, x: d.x + 2, y: top(d.band) + 13, w: 20, h: 6, z: 6, kind: "zone", zone: d.zone });
    }
    const dx = d.x;
    const dy = top(d.band);
    const on = p?.zone === "desk";
    thing(`desk-${d.id}`, on ? "desk-on" : "desk-off", dx + 4, dy + DESK_Y, 5, { key: p?.key });
    const seated = p && ["type", "rest"].includes(spots.get(p.key)?.pose);
    if (p && !seated) thing(`chair-${d.id}`, "chair", dx + 11, dy + 22, 2);
    if (!p) continue;
    // The plate on the wall: the bot's face and the name.
    if (p.avatar) add({ id: `face-${p.key}`, avatar: p.avatar, x: dx + 3, y: dy + 2, w: 10, h: 10, z: 6, kind: "face", key: p.key });
    // A worker's plate says where it works (its space, or its kind of work).
    add({ id: `name-${p.key}`, text: p.kind === "worker" ? p.label ?? p.name : p.name, x: dx + (p.avatar ? 14 : 3), y: dy + 3, w: p.avatar ? 25 : 36, h: 8, z: 6, kind: "label", key: p.key, dim: p.zone === "away", worker: p.kind === "worker" });
    // Helpers, small, by the desk.
    p.kids.slice(0, 2).forEach((k, i) => {
      add({ id: `kid-${k.address}`, sprite: `p${k.look}-mini`, x: dx + 28 - i * 9, y: dy + 42, w: 10, h: 16, z: 7, kind: "kid", key: p.key, kid: k });
    });
    if (p.kids.length > 2) add({ id: `kids-more-${p.key}`, text: `+${p.kids.length - 2}`, x: dx + 2, y: dy + 50, w: 10, h: 6, z: 7, kind: "label", key: p.key });
  }

  return { w: W, h: H, bands: bands.length, bossX, desks, spots, owner, door, nodes: nodes.sort((a, b) => a.z - b.z) };
}

/** Where a letter's end is: over a person's head, the person's desk, or the door. */
export function anchor(scene, end) {
  if (end?.kind === "owner") return scene.owner;
  if (end?.kind === "person") {
    const s = scene.spots.get(end.key);
    if (s) return { x: s.x + 3, y: s.y - 2 };
    const desk = scene.nodes.find((n) => n.kind === "thing" && n.key === end.key && n.id.startsWith("desk-"));
    if (desk) return { x: desk.x + 10, y: desk.y - 6 };
  }
  return scene.door;
}

const POSE = { type: "type0", rest: "type0", sofa: "sofa", stand: "stand", wait: "wait", read: "read" };

/**
 * The people over the furniture: a figure per spot (`pose` → its picture), the
 * sign over the head of whoever waits for the person ("!" blocked, "?" an item),
 * and what moves on its own (`anim`: "type" the hands at a desk; a sign
 * appears once and then stays still). `walking`: key → "left" | "right" for those on their way;
 * `reading`: keys reading a letter now.
 */
export function figures(scene, everyone, { walking = new Map(), reading = new Set() } = {}) {
  const out = [];
  for (const p of everyone) {
    const s = scene.spots.get(p.key);
    if (!s) continue;
    const dir = walking.get(p.key);
    const pose = reading.has(p.key) && s.zone !== "desk" ? "read" : s.pose;
    const sprite = `p${p.look}-${POSE[pose] ?? "stand"}`;
    // A sitting figure is behind its desk; others stand in front of what's there.
    const z = s.pose === "type" || s.pose === "rest" ? 4 : 8 + s.y / 100;
    // `walk`: the picture on the way there, when they are walking.
    out.push({ id: `p-${p.key}`, sprite, x: s.x, y: s.y, w: 16, h: 26, z, kind: "person", key: p.key,
      anim: pose === "type" ? "type" : null, walk: dir ? `p${p.look}-walk-${dir}0` : null });
    if (p.needs) out.push({ id: `sign-${p.key}`, sprite: p.needs === "blocked" ? "bubble-blocked" : "bubble-ask", x: s.x + 2, y: s.y - 14, w: 13, h: 13, z: 20, kind: "sign", key: p.key });
    // Reading at the desk: the letter beside the head, clear of the plate on the wall.
    else if (reading.has(p.key) && s.zone === "desk") out.push({ id: `letter-${p.key}`, sprite: "envelope", x: s.x + 14, y: s.y + 3, w: 11, h: 8, z: 20, kind: "sign", key: p.key });
  }
  return out;
}
