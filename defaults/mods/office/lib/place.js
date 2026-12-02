// The office's settings (Settings → Office) and the layout commands that put
// it where the person chose. Settings → Office carries a copy of this
// (frame/settings/office/place.js: a mod imports only its own files); a test
// keeps the two the same.

/** The choice, in shared state: `{ enabled, place, spaces, who }`. */
export const PREF = "quoterm.office";
/** The strip above the status bar. */
export const BOTTOM = "office";
/** The right panel's tab, beside Files and Changes. */
export const RIGHT = "office-panel";
/** The strip's height when it is folded: a bar. */
export const FOLDED = 28;
/** The strip's height when it is unfolded. */
export const OPEN = 160;

/** The choice with its defaults: on, in the Office tab on the right (`place`
 *  "right"; "bottom" the strip above the status bar), the shown space's
 *  people (`spaces` "current"; "all"), everyone (`who` "all"; "bots"). The
 *  office's own look (theme, life, decor, animals, pins) is the plugin's,
 *  kept in shared "quoterm.office.store". A choice saved before keeps what
 *  it says; keys of the office before the canvas are ignored. */
export function pref(value) {
  const v = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    enabled: v.enabled !== false,
    place: v.place === "bottom" ? "bottom" : "right",
    spaces: v.spaces === "all" ? "all" : "current",
    who: v.who === "bots" ? "bots" : "all",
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

/** Whether the strip is folded now (dragged or folded down to a bar). */
export function folded(layout) {
  const px = find(layout, BOTTOM)?.size?.px;
  return typeof px === "number" && px <= FOLDED + 4;
}

/** The layout commands that make the shown layout match the choice: the strip
 *  shown only for "bottom"; the right panel closed when it shows the office and
 *  the office belongs elsewhere. `reveal` (a choice just made) also opens the
 *  right panel on the office. Nothing for a layout without these blocks. */
export function placeCommands(layout, value, { reveal = false } = {}) {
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
  }
  const showing = Boolean(right && panel && !panel.hidden && body?.active === RIGHT);
  const wantRight = p.enabled && p.place === "right";
  if (showing && !wantRight) out.push(["layout.hide", { id: "panel" }]);
  // The right panel's tab bar shows a button per child the layout shows: the
  // office's child is shown only while it belongs there.
  if (right && wantRight && right.hidden) out.push(["layout.show", { id: RIGHT }]);
  if (right && !wantRight && !right.hidden) out.push(["layout.hide", { id: RIGHT }]);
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
