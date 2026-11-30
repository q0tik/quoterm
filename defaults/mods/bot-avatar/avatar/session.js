// QUOTERM: the strip of pictures made for a bot, which one is its avatar, and
// Undo. Pure: each change returns a new state; the caller copies the file.
//
// `current` is the number of the picture that is the avatar, or BEFORE: the
// avatar the bot had when the window opened (kept aside, or none). Each change
// remembers the avatar it replaced, so Undo puts the earlier one back, as in
// Orca's avatar picker (AvatarGenerateFace.tsx).

import { MAX_VARIANTS } from "./paths.js";

export const BEFORE = "before";

/** A session from the pictures already in the bot's folder and the one its avatar matches. */
export function opened(variants = [], matches = null) {
  const list = sorted(variants);
  const current = list.some((v) => v.n === matches) ? matches : BEFORE;
  return { variants: list, current, history: [] };
}

const sorted = (variants) => [...variants].sort((a, b) => a.n - b.n);

/** The number the next picture gets: one past the highest so far. */
export const nextNumber = (state) => state.variants.reduce((max, v) => Math.max(max, v.n), 0) + 1;

/** A new picture: joins the strip and becomes the avatar. The oldest go past 20. */
export function added(state, variant) {
  const variants = sorted([...state.variants.filter((v) => v.n !== variant.n), variant]);
  return pruned({ variants, current: variant.n, history: [...state.history, state.current] });
}

/** A picture from the strip, chosen as the avatar. */
export function chosen(state, n) {
  if (n === state.current || (n !== BEFORE && !state.variants.some((v) => v.n === n))) return state;
  return { ...state, current: n, history: [...state.history, state.current] };
}

/** Back to the avatar before the last change; unchanged when there is none. */
export function undone(state) {
  if (state.history.length === 0) return state;
  const history = state.history.slice(0, -1);
  return { ...state, current: state.history[state.history.length - 1], history };
}

export const canUndo = (state) => state.history.length > 0;

/** The pictures that no longer fit: the oldest, never the avatar or the one Undo goes back to. */
export function dropped(state) {
  const over = state.variants.length - MAX_VARIANTS;
  const keep = new Set([state.current, state.history[state.history.length - 1]]);
  return over > 0 ? state.variants.filter((v) => !keep.has(v.n)).slice(0, over) : [];
}

function pruned(state) {
  const gone = new Set(dropped(state).map((v) => v.n));
  if (gone.size === 0) return state;
  return {
    variants: state.variants.filter((v) => !gone.has(v.n)),
    current: state.current,
    history: state.history.filter((h) => !gone.has(h)),
  };
}

/** What the avatar file needs after a change: a picture copied over it, or the earlier avatar back. */
export function effect(before, after) {
  if (before.current === after.current) return null;
  return after.current === BEFORE ? { restore: true } : { use: after.current };
}
