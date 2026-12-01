// How someone looks in the office: a look the person chose (shared
// "quoterm.office.looks": { [person key]: { character, coat, accessory } }),
// else one picked by their name. The pictures the art has now are 16 looks
// (art/sprites.js: 8 people, 8 characters from Pixel Office's skin packs);
// a choice maps to the nearest of them.
import { LOOKS } from "../art/sprites.js";

export const LOOKS_KEY = "quoterm.office.looks";

/** The choices the picker offers: characters (with their coats) and accessories. */
export const CHARACTERS = [
  { id: "person", name: "Person", coats: [{ id: "blue", name: "Blue shirt" }, { id: "green", name: "Green shirt" }, { id: "red", name: "Red shirt" }] },
  { id: "robots:retro-robot", name: "Retro robot", coats: [{ id: "tin", name: "Tin" }] },
  { id: "robots:android", name: "Android", coats: [{ id: "white", name: "White" }] },
  { id: "furries:fox", name: "Fox", coats: [{ id: "red", name: "Red" }] },
  { id: "furries:cat", name: "Cat", coats: [{ id: "grey", name: "Grey" }] },
  { id: "furries:panda", name: "Panda", coats: [{ id: "classic", name: "Classic" }] },
  { id: "furries:rabbit", name: "Rabbit", coats: [{ id: "white", name: "White" }] },
  { id: "costumes:astronaut", name: "Astronaut", coats: [{ id: "white", name: "White" }] },
  { id: "costumes:knight", name: "Knight", coats: [{ id: "steel", name: "Steel" }] },
];
export const ACCESSORIES = [
  { id: "none", name: "None" }, { id: "glasses", name: "Glasses" }, { id: "headphones", name: "Headphones" },
  { id: "cap", name: "Cap" }, { id: "scarf", name: "Scarf" }, { id: "beanie", name: "Beanie" },
];

// The 16 pictures (tools/office-art/build.ts LOOKS): which choice each one is.
const PICTURES = [
  { character: "person", coat: "blue", accessory: "none" },
  { character: "person", coat: "green", accessory: "glasses" },
  { character: "person", coat: "red", accessory: "none" },
  { character: "person", coat: "blue", accessory: "headphones" },
  { character: "person", coat: "green", accessory: "none" },
  { character: "person", coat: "red", accessory: "cap" },
  { character: "person", coat: "blue", accessory: "scarf" },
  { character: "person", coat: "green", accessory: "beanie" },
  { character: "robots:retro-robot", coat: "tin", accessory: "none" },
  { character: "furries:fox", coat: "red", accessory: "none" },
  { character: "furries:cat", coat: "grey", accessory: "none" },
  { character: "costumes:astronaut", coat: "white", accessory: "none" },
  { character: "furries:panda", coat: "classic", accessory: "none" },
  { character: "robots:android", coat: "white", accessory: "none" },
  { character: "costumes:knight", coat: "steel", accessory: "none" },
  { character: "furries:rabbit", coat: "white", accessory: "none" },
].slice(0, LOOKS);

/** A choice made valid: a known character, one of its coats, an accessory (people only). */
export function cleanLook(v) {
  const c = CHARACTERS.find((x) => x.id === v?.character) ?? CHARACTERS[0];
  const coat = c.coats.find((x) => x.id === v?.coat)?.id ?? c.coats[0].id;
  const accessory = c.id === "person" ? ACCESSORIES.find((x) => x.id === v?.accessory)?.id ?? "none" : "none";
  return { character: c.id, coat, accessory };
}

/** The choice a picture is. */
export const lookChoice = (index) => PICTURES[index] ?? PICTURES[0];

/** The picture nearest a choice: the same character, then accessory, then coat. */
export function lookIndex(choice) {
  const c = cleanLook(choice);
  let best = 0;
  let score = -1;
  PICTURES.forEach((p, i) => {
    const s = (p.character === c.character) * 4 + (p.accessory === c.accessory) * 2 + (p.coat === c.coat);
    if (s > score) { score = s; best = i; }
  });
  return best;
}

/** Everyone with the look the person chose for them, when they chose one. */
export function applyLooks(everyone, chosen) {
  const map = chosen && typeof chosen === "object" ? chosen : {};
  return everyone.map((p) => (map[p.key] ? { ...p, look: lookIndex(map[p.key]), chosen: true } : p));
}
