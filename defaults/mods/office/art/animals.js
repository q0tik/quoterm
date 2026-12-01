// The office animals as layers (art/palette.js), after Pixel Office (its art, MIT: art/LICENSE):
// the cat, the dog and the parrot of its office/animals, in every coat, pose and frame, facing
// left or right. ANIMALS keeps the rest of their files as they are: speed, rooms, routines, names.
import { ANIMALS } from "./data/animals.js";
import { layersOf, palette } from "./palette.js";
import { NAMES, PICS } from "./data/things.js";

export { ANIMALS };

/** The pose an animal really has: walkers walk, fliers fly with the same pictures; else it sits (framesOf). */
function poseOf(sp, pose) {
  if (pose === "walk" || pose === "fly") return sp.poses[sp.moves] ? sp.moves : "sit";
  return sp.poses[pose] ? pose : "sit";
}

/** Frames of a pose. */
export const animalFrames = (species, pose) => {
  const sp = ANIMALS[species];
  return sp ? sp.poses[poseOf(sp, pose)] : 0;
};

/** The animal's box in art px (its feet on the bottom row). */
export const animalSize = (species) => (ANIMALS[species] ? { w: ANIMALS[species].w, h: ANIMALS[species].h } : null);

/** Its coats: [{ id, name }]. */
export const coats = (species) => (ANIMALS[species]?.coats ?? []).map((c) => ({ id: c.id, name: c.name }));

/** An animal: { w, h, layers }, or null for a species there is none of. */
export function animal(species, coat, pose = "sit", frame = 0, facing = "right", opts = {}) {
  const sp = ANIMALS[species];
  if (!sp) return null;
  const p = poseOf(sp, pose);
  const n = sp.poses[p];
  const f = ((frame % n) + n) % n;
  const i = NAMES[`animal/${species}/${p}/${f}/${facing === "left" ? "left" : "right"}`];
  const c = sp.coats.find((k) => k.id === coat) ?? sp.coats[0];
  const layers = layersOf(PICS[i], 4, { palette: opts.palette ?? palette(opts.theme, opts.phase), coat: c.colors });
  return { w: sp.w, h: sp.h, layers };
}
