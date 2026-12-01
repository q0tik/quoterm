// The building's own nodes for a frame (layers.js says what a node is): the
// floors, the wall faces, the shell (walls and doors), every piece of
// furniture from the map, and the people at their spots with their signs,
// plates and helpers. Pure: decor, night and the rest change these through
// their extensions, never here.
import { T, WORLD, rect } from "./world.js";
import { Z, depth } from "./layers.js";
import * as art from "./art.js";
import * as rooms from "./rooms.js";

/** The furniture and walls, which don't change with who is in: made once per map. */
let still = null;
let stillOf = null;
function stillNodes() {
  if (still && stillOf === WORLD) return still;
  stillOf = WORLD;
  const out = [];
  const PATCH = rooms.PATCH * T;
  for (const r of WORLD.rooms) {
    const b = rect(r);
    out.push({ id: `floor-${r.id}`, kind: "floor", room: r.id, floor: r.floor, base: r.floor, ...b, z: Z.floor, patch: PATCH, clip: b });
    // The room's top wall faces: drawn only when decor gives them another style.
    const face = { x: b.x + T, y: b.y, w: b.w - 2 * T, h: T };
    out.push({ id: `wall-${r.id}`, kind: "wall", room: r.id, wall: r.wall, base: r.wall, ...face, z: Z.wall, clip: face });
  }
  // The walls and doors (rooms.js makes their pictures for the theme now).
  for (const [name, x, y, w, h] of rooms.shellPieces()) out.push({ id: name, kind: "shell", name, x, y, w, h, z: Z.shell });
  still = out;
  return out;
}

/** Furniture as nodes, in the state the frame says (screens on at busy desks). */
function things(busyDesks, theme) {
  const out = [];
  WORLD.furniture.forEach((item, i) => {
    const id = item.id ? `thing-${item.id}` : `thing-${i}`;
    const state = { screenOn: item.type === "desk" && busyDesks.has(item.id) };
    const pic = art.thing(item, state, theme);
    const wall = WORLD.mounts[item.type] === "wall";
    const z = item.type === "rug" ? Z.rug : wall ? Z.wallItem : depth((item.y + item.h) * T);
    const node = { id, kind: "thing", item, state, x: item.x * T, y: item.y * T, w: item.w * T, h: item.h * T, z, room: item.room };
    if (!pic) out.push({ ...node, hidden: true });
    else if (pic.sprite) {
      const b = art.box(pic.sprite);
      out.push({ ...node, sprite: pic.sprite, ...(b ? { x: node.x + b.ox, y: node.y + b.oy, w: b.w, h: b.h } : {}) });
    } else {
      // The art's layers are placed from the thing's own (0, 0) (ox, oy
      // included); the node's box starts at (ox, oy), so they move back by it.
      const ox = pic.ox ?? 0;
      const oy = pic.oy ?? 0;
      const layers = ox || oy ? pic.layers.map((l) => ({ ...l, x: l.x - ox, y: l.y - oy })) : pic.layers;
      out.push({ ...node, layers, ...(pic.w ? { x: node.x + ox, y: node.y + oy, w: pic.w, h: pic.h } : {}) });
    }
  });
  return out;
}

/**
 * The building's nodes for this frame. `people`: model.js people; `spots`:
 * key → spot (people.js); `walking`: key → "left" | "right" on the way;
 * `reading`: keys reading a letter; `theme`: "day" | "loft".
 */
export function buildingNodes({ people = [], spots = new Map(), desks = new Map(), walking = new Map(), reading = new Set(), theme = "day" } = {}) {
  if (!WORLD) return [];
  const busy = new Set();
  for (const p of people) {
    const s = spots.get(p.key);
    if (s?.zone === "desk" && s.desk) busy.add(s.desk);
  }
  const out = [...stillNodes(), ...things(busy, theme)];
  const deskOf = new Map(WORLD.desks.map((d) => [d.id, d]));
  // Each bot's plate over its desk, here or away: its face and name (a click opens its card).
  for (const p of people) {
    const d = p.kind === "bot" ? deskOf.get(desks.get(p.key)) : null;
    if (!d) continue;
    const x = d.x * T;
    const y = d.y * T - (d.facing === "down" ? 2 * T + 12 : 12);
    if (p.avatar) out.push({ id: `face-${p.key}`, kind: "face", key: p.key, avatar: p.avatar, x, y, w: 10, h: 10, z: Z.sign - 1 });
    out.push({ id: `name-${p.key}`, kind: "label", key: p.key, text: p.name, dim: p.zone === "away", x: x + (p.avatar ? 11 : 0), y: y + 1, w: 40, h: 8, z: Z.sign - 1 });
  }
  for (const p of people) {
    const s = spots.get(p.key);
    if (!s) continue;
    const dir = walking.get(p.key);
    const pose = dir ? "walk" : reading.has(p.key) && s.zone !== "desk" ? "read" : s.pose;
    const facing = dir ?? s.facing;
    const look = p.lookChoice ?? p.look;
    const pic = (f) => art.figure(look, pose, facing, f);
    const node = { id: `p-${p.key}`, kind: "person", key: p.key, x: s.x, y: s.y, w: s.w, h: s.h, z: depth(s.y + s.h) - (s.zone === "desk" && s.facing === "down" ? T : 0), glide: s.glide ?? null, pose, facing, doing: s.doing ?? null };
    // Typing: the picture without hands and the hands taking turns natively
    // (view.js `hands`): no redraw of the office every step. Without that
    // from the art, the first frame stands still.
    const hands = pose === "type" ? art.typeHands?.(look, facing) ?? null : null;
    const frames = pose === "type" || pose === "walk" ? 1 : art.poseFrames(pose);
    if (hands) Object.assign(node, { layers: hands.base, hands: { steps: hands.steps, color: hands.color, ms: art.POSE_MS } });
    else if (frames > 1) node.frames = { list: Array.from({ length: frames }, (_, f) => pic(f)), ms: art.POSE_MS };
    else Object.assign(node, pic(0));
    out.push(node);
    if (p.needs) out.push({ id: `sign-${p.key}`, kind: "sign", key: p.key, sprite: p.needs === "blocked" ? "bubble-blocked" : "bubble-ask", x: s.x + 2, y: s.y - 14, w: 13, h: 13, z: Z.sign, glide: s.glide ?? null });
    else if (reading.has(p.key)) out.push({ id: `letter-${p.key}`, kind: "sign", key: p.key, sprite: "envelope", x: s.x + 3, y: s.y - 9, w: 11, h: 8, z: Z.sign });
    // Helpers, small, by the desk.
    const d = deskOf.get(s.desk);
    (p.kids ?? []).slice(0, 3).forEach((k, i) => {
      const kx = (d ? d.x * T + 2 * T : s.x + 16) + i * 10;
      const ky = (d ? (d.y + 1) * T : s.y + 26) - 16;
      out.push({ id: `kid-${k.address}`, kind: "kid", key: p.key, kid: k, ...art.figure(k.look, "mini", "down", 0), x: kx, y: ky, w: 10, h: 16, z: depth(ky + 16) });
    });
  }
  return out;
}

/** Where a letter's end is (art px): over a person's head, the person's desk, or the entrance. */
export function anchorOf(spots, end) {
  if (end?.kind === "person") {
    const s = spots.get(end.key);
    if (s) return { x: s.x + 3, y: s.y - 2 };
  }
  if (end?.kind === "owner") {
    const desk = WORLD.furniture.find((f) => f.type === "ceo-desk");
    if (desk) return { x: desk.x * T + T, y: desk.y * T };
  }
  const door = WORLD.spots.find((s) => s.kind === "entrance") ?? { x: 0, y: 0 };
  return { x: door.x * T, y: door.y * T };
}

/** For tests: forget the cached still nodes. */
export const resetBuilding = () => { still = null; };
