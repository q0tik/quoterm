// The office animals as layers (art/palette.js), after Pixel Office (its art, MIT: art/LICENSE):
// the cat, the dog and the parrot of its office/animals, in every coat, pose and frame, facing
// left or right. ANIMALS keeps the rest of their files as they are: speed, rooms, routines, names.
import { ANIMALS } from "./data/animals.js";
import { layersOf, palette, resolve, solid } from "./palette.js";
import { NAMES, PICS } from "./data/things.js";

export { ANIMALS };

/** A species: a built-in id, or a species object as Pixel Office parses office/animals/*.json (w, h, moves, coats, sprites). */
const speciesOf = (s) => (s && typeof s === "object" ? s : ANIMALS[s] ?? null);

/** Frames of each pose of a species object (its sprites), as the built-in table has them. */
function posesOf(sp) {
  if (sp.poses) return sp.poses;
  const out = {};
  for (const p of ["sit", "sleep", "lie", "perch"]) if (sp.sprites?.[p]) out[p] = sp.sprites[p].length;
  if (sp.sprites?.walk) out[sp.moves === "fly" ? "fly" : "walk"] = sp.sprites.walk.length;
  return out;
}

/** The pose an animal really has: walkers walk, fliers fly with the same pictures; else it sits (framesOf). */
function poseOf(sp, pose) {
  const poses = posesOf(sp);
  if (pose === "walk" || pose === "fly") return poses[sp.moves] ? sp.moves : "sit";
  return poses[pose] ? pose : "sit";
}

/** Frames of a pose. */
export const animalFrames = (species, pose) => {
  const sp = speciesOf(species);
  return sp ? posesOf(sp)[poseOf(sp, pose)] : 0;
};

/** The animal's box in art px (its feet on the bottom row). */
export const animalSize = (species) => {
  const sp = speciesOf(species);
  return sp ? { w: sp.w, h: sp.h } : null;
};

/** Its coats: [{ id, name }]. */
export const coats = (species) => (speciesOf(species)?.coats ?? []).map((c) => ({ id: c.id, name: c.name }));

/** An animal: { w, h, layers }, or null. A species object is drawn from its rows (render.ts drawAnimal); a built-in one from the atlases. */
export function animal(species, coat, pose = "sit", frame = 0, facing = "right", opts = {}) {
  const sp = speciesOf(species);
  if (!sp) return null;
  const p = poseOf(sp, pose);
  const n = posesOf(sp)[p];
  const f = ((frame % n) + n) % n;
  const c = sp.coats.find((k) => k.id === coat) ?? sp.coats[0];
  const ctx = { palette: opts.palette ?? palette(opts.theme, opts.phase), coat: c?.colors ?? {} };
  if (typeof species === "string") {
    const i = NAMES[`animal/${species}/${p}/${f}/${facing === "left" ? "left" : "right"}`];
    return { w: sp.w, h: sp.h, layers: layersOf(PICS[i], 4, ctx) };
  }
  const frames = p === "walk" || p === "fly" ? sp.sprites.walk : (sp.sprites[p] ?? sp.sprites.sit);
  const layers = [];
  frames[f % frames.length].forEach((row, y) => {
    const chars = [...row];
    let x = 0;
    while (x < chars.length) {
      const v = sp.sprites.legend[chars[x]];
      let e = x + 1;
      while (e < chars.length && chars[e] === chars[x] && e - x < 32) e += 1;
      const col = v ? resolve(v, ctx) : null;
      if (col) layers.push(solid(facing === "left" ? sp.w - e : x, y, e - x, 1, col));
      x = e;
    }
  });
  return { w: sp.w, h: sp.h, layers };
}
