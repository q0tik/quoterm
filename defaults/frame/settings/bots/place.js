// Where the bots go: the person's choice (Settings → Bots) and the layout
// commands that put the panel there. Settings → Bots carries a copy of this
// (frame/settings/bots.js: a mod imports only its own files); a test keeps the two the same.

/** The choice, in shared state: `{ enabled, place: "left" | "right" }`. */
export const PREF = "quoterm.bots";
/** The left block, in the sidebar above the projects. */
export const LEFT = "bots";
/** The right panel's tab, beside Files and Changes. */
export const RIGHT = "bots-panel";

/** The choice with its defaults: shown, on the left above the projects. */
export function pref(value) {
  const v = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return { enabled: v.enabled !== false, place: v.place === "right" ? "right" : "left" };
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
  return { left: Boolean(find(layout, LEFT)), right: Boolean(find(layout, RIGHT)) };
}

/** The layout commands that make the shown layout match the choice: the left
 *  block shown only for "left"; the right panel closed when it shows the bots
 *  and they belong elsewhere. `reveal` (a choice just made) also opens the
 *  right panel on the bots. Nothing for a layout without these blocks. */
export function placeCommands(layout, value, reveal = false) {
  const p = pref(value);
  const out = [];
  const left = find(layout, LEFT);
  const right = find(layout, RIGHT);
  const panel = find(layout, "panel");
  const body = find(layout, "panel-body");
  if (left) {
    const want = p.enabled && p.place === "left";
    if (want && left.hidden) out.push(["layout.show", { id: LEFT }]);
    if (!want && !left.hidden) out.push(["layout.hide", { id: LEFT }]);
  }
  const showing = Boolean(right && panel && !panel.hidden && body?.active === RIGHT);
  const wantRight = p.enabled && p.place === "right";
  if (showing && !wantRight) out.push(["layout.hide", { id: "panel" }]);
  // The right panel's tab bar shows a button per child the layout shows: the
  // bots' child is shown only while they belong there.
  if (right && wantRight && right.hidden) out.push(["layout.show", { id: RIGHT }]);
  if (right && !wantRight && !right.hidden) out.push(["layout.hide", { id: RIGHT }]);
  if (right && panel && wantRight && reveal && !showing) {
    out.push(["layout.select", { stack: "panel-body", child: RIGHT }]);
    out.push(["layout.show", { id: "panel" }]);
  }
  return out;
}
