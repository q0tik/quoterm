// People and characters of the office as layers (art/palette.js), after Pixel Office (its art,
// MIT: art/LICENSE): a person (5 hair styles, the palette's skins, hairs, outfits and pants) or
// any of the 61 characters of its skin packs in any of their coats, in every pose, facing and
// frame the plugin draws, with any of its accessories as a layer of its own.
import { ACCESSORIES, CHARACTERS, EXACT, FRAMES, HANDS, KEYS, SHAPES, WEAR } from "./data/looks.js";
import { LABELS } from "./data/atlas.js";
import { HAIRS, HAIR_STYLES, PANTS, SHIRTS, SKINS } from "./data/palette.js";
import { layersOf, palette, resolve } from "./palette.js";

const KEY = new Map(KEYS.map((k, i) => [k, i]));
const CHAR = new Map(CHARACTERS.map((c) => [c.id, c]));

/** Frames per pose (they take turns; walking: a frame per step). */
const FRAME_COUNT = { walk: 4, read: 4, phone: 4, rock: 4, feet: 4, ball: 4, water: 4, type: 2 };
export const poseFrames = (pose) => FRAME_COUNT[pose] ?? 1;
/** Poses Pixel Office draws (CharPose), and "mini": a trainee at its laptop. */
export const POSES = ["walk", "stand", "wait", "type", "sofa", "read", "phone", "rock", "feet", "water", "ball", "window", "mini"];
/** A figure's box: 16 × 26 (a trainee 10 × 16), its feet on the bottom row. */
export const FIGURE = { w: 16, h: 26 };
export const MINI = { w: 10, h: 16 };

/** The picture key of a pose, as Pixel Office's drawCharacter reads its arguments. */
export function poseKey(pose, facing = "down", frame = 0) {
  const f4 = ((frame % 4) + 4) % 4;
  switch (pose) {
    case "walk":
      return `walk.${["down", "up", "left", "right"].includes(facing) ? facing : "down"}.${f4}`;
    case "stand":
    case "wait":
      return `${pose}.${["down", "up", "left", "right"].includes(facing) ? facing : "down"}`;
    case "type":
      return `type.${facing === "up" ? "up" : "down"}.${((frame % 2) + 2) % 2}`;
    case "sofa":
    case "mini":
      return pose;
    case "read":
    case "phone":
    case "rock":
    case "feet":
    case "ball":
      return `${pose}.${f4}`;
    case "water":
      return `water.${facing === "left" ? "left" : "right"}.${f4}`;
    case "window":
      return "stand.up";
    default:
      return "stand.down";
  }
}

function hashText(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A bot's look from its key, the same everywhere and every time (Pixel Office defaultAppearance and pantsFor). */
export function defaultLook(key) {
  const h = hashText(String(key));
  return {
    outfit: h % SHIRTS.length,
    skin: (h >>> 5) % SKINS.length,
    hair: (h >>> 9) % HAIRS.length,
    hairStyle: (h >>> 13) % 3,
    pants: (h >>> 17) % PANTS.length,
    accessory: "none",
    character: "",
    coat: "",
  };
}

/** What «Внешность» offers: characters with their coats, the palette presets, accessories. */
export const LOOK_OPTIONS = {
  characters: CHARACTERS.map((c) => ({ id: c.id, name: c.name, group: c.group, pack: c.pack, coats: c.coats.map((k) => ({ id: k.id, name: k.name })) })),
  skins: SKINS,
  hairs: HAIRS,
  outfits: SHIRTS,
  pants: PANTS,
  hairStyles: HAIR_STYLES.map((name, id) => ({ id, name })),
  accessories: [{ id: "none", name: "нет" }, ...ACCESSORIES.map((a) => ({ id: a.id, name: a.name, anchor: a.anchor }))],
};

const pick = (list, i) => list[Number.isInteger(i) && i >= 0 && i < list.length ? i : 0];

/** The colours a look gives its labels: "%skin", "%hair", "%shirt", "%shade", "%pants". */
export function lookColors(look = {}) {
  const [shirt, shade] = pick(SHIRTS, look.outfit);
  const pants = typeof look.pants === "string" ? look.pants : pick(PANTS, look.pants);
  return { skin: pick(SKINS, look.skin), hair: pick(HAIRS, look.hair), shirt, shade, pants };
}

/**
 * Someone's picture: Layer[] in the figure's box (FIGURE, or MINI for "mini").
 * `look`: { character?, coat?, skin, outfit, hair, hairStyle, pants, accessory } (indexes as
 * Pixel Office's Appearance; defaultLook(key) gives one). `opts`: { theme, phase } or { palette },
 * and `state`: the colour of a trainee's laptop light.
 */
export function figure(look = {}, pose = "stand", facing = "down", frame = 0, opts = {}) {
  const key = poseKey(pose, facing, frame);
  const k = KEY.get(key) ?? KEY.get("stand.down");
  const char = look.character ? CHAR.get(look.character) : null;
  const shape = char ? char.id : `person-${Math.min(4, Math.max(0, look.hairStyle | 0))}`;
  const coat = char ? (char.coats.find((c) => c.id === look.coat) ?? char.coats[0]).colors : null;
  const ctx = { palette: opts.palette ?? palette(opts.theme, opts.phase), look: { ...lookColors(look), state: opts.state ?? "#58b85c" }, coat };
  const wear = look.accessory && look.accessory !== "none" ? WEAR[look.accessory] : null;
  const exact = wear ? EXACT[`${shape}|${look.accessory}|${key}`] : undefined;
  if (exact !== undefined) return layersOf(FRAMES[exact], 0, ctx);
  const out = layersOf(FRAMES[SHAPES[shape][k]], 0, ctx);
  if (wear) layersOf(FRAMES[wear[k]], 0, ctx, 0, 0, out);
  return out;
}

/**
 * Typing without redrawing the picture: { base, parts, steps, color } for a look at its desk
 * facing "down" or "up". `base` is the picture with what moves between frames 0 and 1 taken out
 * (accessory included); `parts` [{ color, steps: [[x, y, w, h]…] of frame 0, of frame 1 }] the
 * moving pixels (the hands facing us, the elbows from behind); `steps` and `color` the first part.
 * null when that can't be done (an accessory over the hands): draw figure() frames instead.
 */
export function typeHands(look = {}, facing = "down", opts = {}) {
  const f = facing === "up" ? "up" : "down";
  const char = look.character ? CHAR.get(look.character) : null;
  const shape = char ? char.id : `person-${Math.min(4, Math.max(0, look.hairStyle | 0))}`;
  const h = HANDS[shape]?.[f];
  const acc = look.accessory && look.accessory !== "none" && WEAR[look.accessory] ? look.accessory : null;
  if (!h || (acc && h[1].includes(acc))) return null;
  const coat = char ? (char.coats.find((c) => c.id === look.coat) ?? char.coats[0]).colors : null;
  const ctx = { palette: opts.palette ?? palette(opts.theme, opts.phase), look: lookColors(look), coat };
  const base = layersOf(FRAMES[h[0]], 0, ctx);
  if (acc) layersOf(FRAMES[WEAR[acc][KEY.get(`type.${f}.0`)]], 0, ctx, 0, 0, base);
  const parts = h.slice(2).map(([label, s0, s1]) => ({ color: resolve(LABELS[label], ctx), steps: [s0, s1] })).filter((p) => p.color);
  return { base, parts, steps: parts[0]?.steps ?? [[], []], color: parts[0]?.color ?? null };
}
