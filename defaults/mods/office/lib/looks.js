// How someone looks in the office: a look the person chose (shared
// "quoterm.office.looks": { [person key]: look }), else a picture picked by
// their name. A look is Pixel Office's Appearance (art/looks.js): a person
// (`character` "", with `skin`, `hair`, `hairStyle`, `outfit`, `pants` as
// indexes into LOOK_OPTIONS) or one of the skin packs' characters
// ("furries:fox") in one of its `coat`s, and an `accessory` over either.
import { LOOK_OPTIONS, defaultLook } from "../art/looks.js";

export const LOOKS_KEY = "quoterm.office.looks";
export { LOOK_OPTIONS };

const index = (v, list) => (Number.isInteger(v) && v >= 0 && v < list.length ? v : null);

/** A choice made valid over a starting look (`base`: the one by name). */
export function cleanLook(v, base = defaultLook("")) {
  const o = LOOK_OPTIONS;
  const c = o.characters.find((x) => x.id === v?.character) ?? null;
  return {
    character: c ? c.id : "",
    coat: c ? (c.coats.find((k) => k.id === v?.coat) ?? c.coats[0]).id : "",
    skin: index(v?.skin, o.skins) ?? base.skin,
    hair: index(v?.hair, o.hairs) ?? base.hair,
    hairStyle: index(v?.hairStyle, o.hairStyles) ?? base.hairStyle,
    outfit: index(v?.outfit, o.outfits) ?? base.outfit,
    pants: index(v?.pants, o.pants) ?? base.pants,
    accessory: o.accessories.some((a) => a.id === v?.accessory) ? v.accessory : "none",
  };
}

/** The look someone has before any choice, as a choice (the picker starts there). */
export const lookOf = (key) => cleanLook(defaultLook(key), defaultLook(key));

/** Everyone with the look the person chose for them (`lookChoice`), when they chose one. */
export function applyLooks(everyone, chosen) {
  const map = chosen && typeof chosen === "object" ? chosen : {};
  return everyone.map((p) => (map[p.key] ? { ...p, lookChoice: cleanLook(map[p.key], defaultLook(p.key)), chosen: true } : p));
}
