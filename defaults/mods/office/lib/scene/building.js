// The building's own nodes for a frame (layers.js says what a node is): the
// floors, the wall faces, the shell (walls and doors), every piece of
// furniture from the map, and the people at their spots with their signs,
// plates and helpers. Pure: decor, night and the rest change these through
// their extensions, never here.
import { T, WORLD, rect } from "./world.js";
import { Z, depth } from "./layers.js";
import * as art from "./art.js";
import * as rooms from "./rooms.js";

/** A walker's legs take turns this often (a figure walks a tile in about this times four). */
export const WALK_STRIDE_MS = 110;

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

/** Furniture as nodes, in the state the frame says (screens on at busy desks):
 *  made again only when the map, the theme or the busy desks change. */
let thingsCache = { key: null, nodes: [] };
function things(busyDesks, theme) {
  const key = `${WORLD?.hash}|${typeof theme === "string" ? theme : JSON.stringify(theme)}|${[...busyDesks].sort().join(",")}`;
  if (thingsCache.key === key) return thingsCache.nodes;
  const out = [];
  thingsCache = { key, nodes: out };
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
      // The art's layers are placed from the picture's frame, whose corner is (ox, oy) from the thing's own (0, 0).
      out.push({ ...node, layers: pic.layers, ...(pic.w ? { x: node.x + (pic.ox ?? 0), y: node.y + (pic.oy ?? 0), w: pic.w, h: pic.h } : {}) });
    }
  });
  return out;
}

/**
 * The building's nodes for this frame. `people`: model.js people; `spots`:
 * key → spot (people.js); `walking`: key → "left" | "right" on the way;
 * `reading`: keys reading a letter; `theme`: "day" | "loft".
 */
export function buildingNodes({ people = [], spots = new Map(), desks = new Map(), walking = new Map(), walkingUntil = new Map(), reading = new Set(), theme = "day", leaving = [] } = {}) {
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
    const d = p.kind === "bot" || p.kind === "worker" ? deskOf.get(desks.get(p.key)) : null;
    if (!d) continue;
    const x = d.x * T;
    const y = d.y * T - (d.facing === "down" ? 2 * T + 12 : 12);
    if (p.avatar) out.push({ id: `face-${p.key}`, kind: "face", key: p.key, avatar: p.avatar, x, y, w: 10, h: 10, z: Z.sign - 1 });
    // A worker's plate says where it works (its space, or its kind of work).
    out.push({ id: `name-${p.key}`, kind: "label", key: p.key, text: p.kind === "worker" ? p.label ?? p.name : p.name, worker: p.kind === "worker", dim: p.zone === "away", x: x + (p.avatar ? 11 : 0), y: y + 1, w: p.kind === "worker" ? 2 * T - 2 : 40, h: 8, z: Z.sign - 1 });
  }
  for (const p of people) {
    const s = spots.get(p.key);
    if (!s) continue;
    const dir = walking.get(p.key);
    const pose = dir ? "walk" : reading.has(p.key) && s.zone !== "desk" ? "read" : s.pose;
    const facing = dir ?? s.facing;
    // The look the person chose (PR A's picker), else the one Pixel Office gives the key.
    const look = p.lookChoice ?? art.defaultLook(p.key);
    const pic = (f) => art.figure(look, pose, facing, f);
    const node = { id: `p-${p.key}`, kind: "person", key: p.key, x: s.x, y: s.y, w: s.w, h: s.h, z: depth(s.y + s.h) - (s.zone === "desk" && s.facing === "down" ? T : 0), glide: s.glide ?? null, pose, facing, doing: s.doing ?? null };
    // Typing: the picture without hands and the hands taking turns natively
    // (view.js `hands`): no redraw of the office every step. Without that
    // from the art, the first frame stands still.
    const hands = pose === "type" ? art.typeHands?.(look, facing) ?? null : null;
    const frames = pose === "type" ? 1 : art.poseFrames(pose);
    if (hands) Object.assign(node, { layers: hands.base, hands: { steps: hands.steps, color: hands.color, ms: art.POSE_MS } });
    // On the way: the legs take turns (the scene's quick view), as the plugin's walkers' do.
    else if (frames > 1 && pose === "walk") node.frames = { list: Array.from({ length: frames }, (_, f) => pic(f)), ms: WALK_STRIDE_MS, stride: true, until: walkingUntil.get(p.key) ?? 0 };
    else if (frames > 1) node.frames = { list: Array.from({ length: frames }, (_, f) => pic(f)), ms: art.POSE_MS };
    else Object.assign(node, pic(0));
    out.push(node);
    if (p.needs) out.push({ id: `sign-${p.key}`, kind: "sign", key: p.key, sprite: p.needs === "blocked" ? "bubble-blocked" : "bubble-ask", x: s.x + 2, y: s.y - 14, w: 13, h: 13, z: Z.sign, glide: s.glide ?? null });
    // Reading: the letter beside the head (at a desk, clear of the plate over it).
    else if (reading.has(p.key)) out.push({ id: `letter-${p.key}`, kind: "sign", key: p.key, ...(art.mark?.("envelope") ?? { sprite: "envelope" }), x: s.x + (s.zone === "desk" ? 14 : 3), y: s.y + (s.zone === "desk" ? 3 : -9), w: 11, h: 8, z: Z.sign });
    // Helpers, small, by the desk.
    const d = deskOf.get(s.desk);
    (p.kids ?? []).slice(0, 3).forEach((k, i) => {
      const kx = (d ? d.x * T + 2 * T : s.x + 16) + i * 10;
      const ky = (d ? (d.y + 1) * T : s.y + 26) - 16;
      out.push({ id: `kid-${k.address}`, kind: "kid", key: p.key, kid: k, ...art.figure(art.defaultLook(k.address), "mini", "down", 0), x: kx, y: ky, w: 10, h: 16, z: depth(ky + 16) });
    });
  }
  // Workers that finished walk out of the entrance, once, and are gone.
  const door = WORLD.spots.find((x) => x.kind === "entrance") ?? WORLD.doors.find((x) => !x.owner) ?? null;
  for (const l of leaving) {
    if (!door) break;
    const to = { x: door.x * T, y: (door.y + 1) * T - 26 };
    out.push({ id: `leave-${l.key}-${l.seq}`, kind: "leaving", key: l.key, ...art.figure(l.look, "walk", to.x < l.from.x ? "left" : "right", 1), x: to.x, y: to.y, w: 16, h: 26, z: depth(to.y + 26), glide: l.ms, from: { x: l.from.x, y: l.from.y }, opacity: 1 });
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
