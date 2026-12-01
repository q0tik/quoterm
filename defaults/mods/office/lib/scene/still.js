// The picture in parts, each drawn by a retained nested view of its own
// (`cx.new(PartView, …)`). A render has 50 ms in the app's interpreter, a
// call each: no view draws more than its share. The still part — floors,
// walls, doors and the furniture — rebuilds only when the building itself
// changes (the map, the theme, decor, a screen or a lamp, the camera), not
// when someone takes a step; the moving part (people, signs, animals, the
// night) rebuilds when the frame does, in a few views.
import { View, div } from "gpui-kit";
import { Z } from "./layers.js";

/** How many views share the still part: the walls and floors, then the furniture in three. */
export const STILL_PARTS = 4;
/** How many views share what moves below the night (people, signs at their level, animals at rest). */
export const MOVING_PARTS = 3;
/** Then one view for whoever walks now, redrawn on its own at the stride's pace (their legs
 *  take turns there, not in a redraw of the office), and one for the night and what is over it. */
export const QUICK = MOVING_PARTS;
export const HIGH = MOVING_PARTS + 1;
export const MOVING_VIEWS = MOVING_PARTS + 2;

/** The scenes by id, for their still views (a view holds the id, not the scene). */
export const scenes = new Map();

export class PartView extends View {
  init(p) { this.p = p ?? {}; }
  update(p) { this.p = p ?? {}; }
  render() {
    const scene = scenes.get(this.p.scene);
    return scene?.drawPart(this.p.layer, this.p.part) ?? div().id(`office-${this.p.layer}-${this.p.part}`).absolute().size_full();
  }
}

/** About how many elements a node draws: a mask layer is two, a picture one. */
export function weight(n) {
  const pic = n.frames ? n.frames.list[0] : n;
  const layers = pic?.layers?.length ?? (pic?.sprites?.length ?? 0);
  const hands = n.hands ? n.hands.steps.reduce((k, st) => k + st.length, 0) : 0;
  const blink = n.blink ? 1 : 0;
  return 1 + 2 * layers + hands + blink + (n.text != null ? 1 : 0);
}

/** What moves, in MOVING_PARTS views: contiguous runs of the drawing order, about even in elements. */
export function split(nodes, count = MOVING_PARTS) {
  const total = nodes.reduce((k, n) => k + weight(n), 0);
  const per = total / count;
  const out = Array.from({ length: count }, () => []);
  let i = 0;
  let acc = 0;
  for (const n of nodes) {
    if (acc >= per * (i + 1) && i < count - 1) i += 1;
    out[i].push(n);
    acc += weight(n);
  }
  return out;
}

/** A node of the still part: the building's own, not a person or an extension's. */
export const isStill = (n) => n.kind === "floor" || n.kind === "wall" || n.kind === "shell" || n.kind === "thing";

/** Still nodes in STILL_PARTS views, in drawing order: below the furniture, then the furniture in even thirds. */
export function partition(still) {
  const under = still.filter((n) => n.z < Z.depth);
  const things = still.filter((n) => n.z >= Z.depth);
  const per = Math.ceil(things.length / (STILL_PARTS - 1)) || 1;
  const parts = [under];
  for (let i = 0; i < STILL_PARTS - 1; i += 1) parts.push(things.slice(i * per, (i + 1) * per));
  return parts;
}

const hits = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/**
 * What moves is drawn over the still part; where a piece of furniture stands
 * in front of someone (a desk before whoever sits behind it), a copy of it is
 * drawn over them too, so the order is the one the plugin draws.
 */
export function withCovers(moving, still) {
  const things = still.filter((n) => n.z >= Z.depth && !n.hidden);
  const out = [];
  for (const m of moving) {
    out.push(m);
    if (m.z >= Z.night || m.z < Z.depth) continue;
    for (const t of things) if (t.z > m.z && hits(t, m)) out.push({ ...t, id: `cover-${m.id}-${t.id}`, z: t.z });
  }
  return out.sort((a, b) => a.z - b.z);
}

// A short id per picture object (the art's layers are kept between frames), for signatures.
const ids = new WeakMap();
let next = 1;
const idOf = (o) => {
  if (!o || typeof o !== "object") return String(o ?? "");
  if (!ids.has(o)) ids.set(o, next++);
  return ids.get(o);
};

/** What the still part looks like, in a word: when it is the same, its views stay as they are. */
export function stillSig(still) {
  let s = "";
  const val = (x) => (x && typeof x === "object" ? JSON.stringify(x) : String(x ?? ""));
  for (const n of still) s += `${n.id}:${n.x},${n.y},${n.w},${n.h},${n.hidden ? 1 : 0},${n.sprite ?? ""},${idOf(n.layers)},${val(n.floor)},${val(n.wall)},${val(n.theme)},${val(n.variant)},${n.picture ?? ""},${n.opacity ?? ""};`;
  return s;
}
