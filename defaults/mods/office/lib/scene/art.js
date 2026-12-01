// The one place the scene asks for pictures. Two forms come back:
//
//   { sprite: name }   a whole picture: mods/office/<path(name)>, drawn with
//                      image() at `box(name)` ([w, h, ox, oy] from the thing's
//                      own (0, 0), art px), or
//   { layers: [...] }  one-colour masks stacked bottom to top (art/looks.js,
//                      things.js, animals.js; tools/office-art/build.ts): each
//                      { a, x, y, w, h, sx, sy, c }: atlas sprites/<a> (its
//                      size ATLAS[a]), the piece at (sx, sy) laid at (x, y) of
//                      the picture's frame, painted c; svg() masks stay sharp
//                      at any zoom and take any colour.
//
// The art is all of Pixel Office's (art/README.md): 61 characters in every coat,
// people, accessories, every pose; furniture in every variant and state, the
// packs' decor, two themes, the night; the cat, the dog, the parrot.
import * as S from "../../art/sprites.js";
import * as Looks from "../../art/looks.js";
import * as Things from "../../art/things.js";
import * as Animals from "../../art/animals.js";
import * as Pal from "../../art/palette.js";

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

/** A look: an art/looks.js look object as is; a key (string) or an old look index gives the bot's default. */
const lookOf = (look) => (look && typeof look === "object" ? look : Looks.defaultLook(typeof look === "number" ? `look-${look}` : String(look ?? "")));

/**
 * Someone's picture: `look` (art/looks.js: { character?, coat?, skin, outfit, hair, hairStyle, pants,
 * accessory }, or a bot key), `pose` (Pixel Office's CharPose or "mini"), `facing`, `frame`;
 * `opts` { theme, phase, state } (state: a trainee's laptop light colour).
 */
export function figure(look, pose, facing = "down", frame = 0, opts = {}) {
  return { layers: Looks.figure(lookOf(look), pose, facing, frame, opts) };
}

/** How many frames a pose has (its pictures take turns every POSE_MS). */
export const poseFrames = Looks.poseFrames;
/** The step of a pose's frames. */
export const POSE_MS = 400;
/** The plugin's ambient frame (lamps, fish, steam, screens, the city): state.frame counts these. */
export const AMBIENT_MS = Pal.AMBIENT_MS;

/**
 * A piece of furniture as it is now: `item` the map's ({ type, w, h, facing, variant }), `state`
 * { screenOn, papers, lit, active, occupied, glowOnly, night, seed, inside, beyond, frame, phase },
 * `theme` "day" | "loft" | a theme object, `variant` a decor choice ("builtin:<type>:<base>",
 * "<pack>:<id>", or { base?, palette?, sprite? }). A whole picture when there is one, else layers.
 */
export function thing(item, state = {}, theme = "day", variant = undefined) {
  if (variant === undefined) {
    const name = Things.thingImage(item, state, theme);
    if (name) return { sprite: name };
  }
  return Things.thing(item, state, theme, variant);
}

/** An animal: { layers, w, h }. */
export function animal(species, coat, pose, frame, facing) {
  return Animals.animal(species, coat, pose, frame, facing);
}
export const animalFrames = Animals.animalFrames;
export const animalSize = Animals.animalSize;
export const coats = Animals.coats;

const SIGN = { blocked: "blocked", ask: "waiting" };

/**
 * Small things over people, { layers, w, h }: "bubble-blocked", "bubble-ask", "placard-blocked",
 * "placard-ask", "cloud-<coffee|talk|dots|laugh|chart|fish>", "flag", "envelope" (its band in
 * `color`, the paper colour without), and art/things.js mark() names ("bubble/!", "glyph/7"…).
 */
export function mark(name, color = undefined, theme = "day") {
  const p = Pal.palette(theme);
  const sign = /^(bubble|placard)-(blocked|ask)$/.exec(name);
  if (sign) return Things.mark(`${sign[1]}/${sign[2] === "blocked" ? "!" : "?"}`, color ?? p[SIGN[sign[2]]], theme);
  if (name.startsWith("cloud-")) return Things.mark(`cloud/${name.slice(6)}`, color, theme);
  if (name === "envelope") return Things.mark("envelope", color ?? p.paper, theme);
  return Things.mark(name, color, theme);
}

// Everything else the extensions use, as art/*.js gives it.
export const { floor, wall, wallCap, door, screen, screenRects, SCREEN_FRAMES, text, textWidth, clockHands, noticeNumbers, variantsFor, variantOf, floorKinds, wallStyles, FURNITURE } = Things;
export const { light, color, palette, phaseAt, nightWindow, windowOps, WINDOW_COLOR, solid, THEMES, PHASES } = Pal;
export const { LOOK_OPTIONS, defaultLook, lookColors, POSES, typeHands, addPack, characterOf, accessoryOf, packLooks } = Looks;
export const { ANIMALS } = Animals;
