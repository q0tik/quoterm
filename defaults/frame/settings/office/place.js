// The office's settings (Settings → Office) and the layout commands that put
// it where the person chose. Settings → Office carries a copy of this
// (frame/settings/office/place.js: a mod imports only its own files); a test
// keeps the two the same.

/** The choice, in shared state: `{ enabled, place, scale, spaces, who }`. */
export const PREF = "quoterm.office";
/** The strip above the status bar. */
export const BOTTOM = "office";
/** The right panel's tab, beside Files and Changes. */
export const RIGHT = "office-panel";
/** Scales the art can be drawn at: each art pixel is this many px. */
export const SCALES = [1, 2, 3];
/** The strip's height when it is folded: a bar with the counts. */
export const FOLDED = 28;
/** One floor of the office, in art pixels: the wall, then the floor. */
export const BAND = 60;

/** The choice with its defaults (the owner's, 01.12): on, the whole building
 *  (`view` "building", lib/scene; "band" one floor) in the Office tab on the
 *  right (`place` "right"; "bottom" the compact strip), 2×, the shown space,
 *  everyone; `theme` a skin pack's theme id ("day": «Дневной офис», "loft":
 *  «Тёмный лофт»); `night` the evening and night by the clock (on). A choice
 *  saved before keeps what it says. */
export function pref(value) {
  const v = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    enabled: v.enabled !== false,
    place: v.place === "bottom" ? "bottom" : "right",
    scale: SCALES.includes(v.scale) ? v.scale : 2,
    spaces: v.spaces === "all" ? "all" : "current",
    who: v.who === "bots" ? "bots" : "all",
    view: v.view === "band" ? "band" : "building",
    theme: typeof v.theme === "string" && /^[a-z0-9][a-z0-9-]*$/.test(v.theme) ? v.theme : "day",
    night: v.night !== false,
    life: v.life !== false,
    animals: v.animals !== false,
  };
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

/** Which of the two places the shown layout has. */
export function places(layout) {
  return { bottom: Boolean(find(layout, BOTTOM)), right: Boolean(find(layout, RIGHT)) };
}

/** The strip's height open: one floor at the chosen scale. */
export const openHeight = (scale) => BAND * scale;

/** Whether the strip is folded now (dragged or folded down to a bar). */
export function folded(layout) {
  const px = find(layout, BOTTOM)?.size?.px;
  return typeof px === "number" && px <= FOLDED + 4;
}

/** The layout commands that make the shown layout match the choice: the strip
 *  shown only for "bottom"; the right panel closed when it shows the office and
 *  the office belongs elsewhere. `reveal` (a choice just made) also opens the
 *  right panel on the office. `resize` sizes an open strip to one floor at
 *  the chosen scale, when it isn't (a new scale, or a start after one).
 *  Nothing for a layout without these blocks. */
export function placeCommands(layout, value, { reveal = false, resize = false } = {}) {
  const p = pref(value);
  const out = [];
  const strip = find(layout, BOTTOM);
  const right = find(layout, RIGHT);
  const panel = find(layout, "panel");
  const body = find(layout, "panel-body");
  if (strip) {
    const want = p.enabled && p.place === "bottom";
    if (want && strip.hidden) out.push(["layout.show", { id: BOTTOM }]);
    if (!want && !strip.hidden) out.push(["layout.hide", { id: BOTTOM }]);
    if (want && resize && !folded(layout) && strip.size?.px !== openHeight(p.scale)) out.push(["layout.resize", { id: BOTTOM, px: openHeight(p.scale) }]);
  }
  const showing = Boolean(right && panel && !panel.hidden && body?.active === RIGHT);
  const wantRight = p.enabled && p.place === "right";
  if (showing && !wantRight) out.push(["layout.hide", { id: "panel" }]);
  if (right && panel && wantRight && reveal && !showing) {
    out.push(["layout.select", { stack: "panel-body", child: RIGHT }]);
    out.push(["layout.show", { id: "panel" }]);
  }
  return out;
}

/** Whether this copy's block is on screen now: its strip shown and open, or
 *  the right panel open on it. A window (`mod.open office`) always is. */
export function onScreen(layout, place) {
  if (place === "window") return true;
  if (place === "right") {
    const panel = find(layout, "panel");
    const body = find(layout, "panel-body");
    return Boolean(find(layout, RIGHT) && panel && !panel.hidden && body?.active === RIGHT);
  }
  const strip = find(layout, BOTTOM);
  return Boolean(strip && !strip.hidden);
}
