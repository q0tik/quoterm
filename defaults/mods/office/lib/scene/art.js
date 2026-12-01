// The one place the scene asks for pictures. Two forms come back:
//
//   { sprite: name }   a whole picture: mods/office/<path(name)>, drawn with
//                      image() at `box(name)` ([w, h, ox, oy] from the thing's
//                      own (0, 0), art px), or
//   { layers: [...] }  one-colour masks stacked bottom to top (art/looks.js
//                      and friends, tools/office-art/build.ts): each
//                      { a, x, y, w, h, sx, sy, c }: atlas sprites/<a>
//                      (its size ATLAS[a]), the piece at (sx, sy) laid at
//                      (x, y) of the picture's frame, painted c; svg() masks
//                      stay sharp at any zoom and take any colour.
//
// Until the art build makes looks.js, things.js and animals.js, the old
// pictures stand in (p<look>-<pose>, desk-on, …); what has none yet is null
// and isn't drawn.
import * as S from "../../art/sprites.js";

const { LOOKS, SPRITES } = S;
/** Atlas sizes ([W, H] art px) for layers, by atlas path in sprites/. */
export const atlas = (a) => S.ATLAS?.[a] ?? null;

/** A picture's file, from the mod's folder. "rooms/…" are the baked building (world.ts). */
export const path = (name) => (name.startsWith("rooms/") ? `mods/office/${name}.svg` : `mods/office/sprites/${name}.svg`);

/** [w, h, ox, oy] of a picture, or null when there is none. */
export function box(name) {
  const s = SPRITES[name];
  return s ? { w: s[0], h: s[1], ox: s[2], oy: s[3] } : null;
}

/** How many looks the old pictures have (model.js `look` indexes them). */
export const LOOK_COUNT = LOOKS;

const OLD_POSE = { stand: "stand", wait: "wait", type: "type0", sofa: "sofa", read: "read", mini: "mini", phone: "read", rock: "sofa", feet: "sofa", water: "stand", ball: "stand", window: "stand" };

/**
 * Someone's picture: `look` (a look index now; an art/looks.js look later),
 * `pose` (Pixel Office's CharPose or "mini"), `facing`, `frame`.
 */
export function figure(look, pose, facing = "down", frame = 0) {
  const n = typeof look === "number" ? look : 0;
  if (pose === "walk") return { sprite: `p${n}-walk-${facing === "left" ? "left" : "right"}0` };
  return { sprite: `p${n}-${OLD_POSE[pose] ?? "stand"}` };
}

/** How many frames a pose has (its pictures take turns every POSE_MS). */
export const poseFrames = (pose) => (pose === "walk" ? 1 : 1);
/** The step of a pose's frames. */
export const POSE_MS = 400;

const OLD_THING = {
  "ceo-desk": "ceo-desk", chair: "chair", sofa: "sofa", plant: "plant", "big-plant": "big-plant", "water-cooler": "cooler",
  "coffee-machine": "coffee", bookshelf: "bookshelf", printer: "printer", "coffee-table": "coffee-table",
  window: "window", whiteboard: "whiteboard", clock: "clock",
};

/** A piece of furniture as it is now: `item` the map's ({ type, w, h, facing, variant }),
 *  `state` { screenOn, lit, frame, night }, `theme` "day" | "loft". */
export function thing(item, state = {}, _theme = "day") {
  if (item.type === "desk") return { sprite: state.screenOn ? "desk-on" : "desk-off" };
  const old = OLD_THING[item.type];
  return old ? { sprite: old } : null;
}

/** An animal (art/animals.js). */
export function animal(_species, _coat, _pose, _frame, _facing) {
  return null;
}

/** Small things over people: "bubble-blocked", "bubble-ask", "envelope", later clouds and placards. */
export const mark = (name) => (SPRITES[name] ? { sprite: name } : null);
