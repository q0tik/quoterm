// Draws a frame's nodes (layers.js) as elements, through one of two views:
//
//   camera  the tab and the window: the whole building, panned and zoomed
//           (camera.js); only what the view shows is drawn.
//   strip   the strip above the status bar: the rooms side by side
//           (strip.js), each cell a window onto the building.
//
// Nothing here runs on its own: a glide or a fade eases once, natively, and
// a node's `frames` show the one for `now` (the scene's clock redraws).
import { div, image, svg } from "gpui-kit";
import { origin, visibleRect } from "./camera.js";
import { T, WORLD } from "./world.js";
import { frameIndex } from "./layers.js";
import * as art from "./art.js";
import * as rooms from "./rooms.js";

/** A screen position to half a px: at the camera's zooms (halves, camera.js) that is where an art
 *  px lands, a whole pixel of a Retina screen. Sizes are edge minus edge, so neighbours meet. */
export const px = (v) => Math.round(v * 2) / 2;

const hits = (n, r) => n.x < r.x + r.w && n.x + n.w > r.x && n.y < r.y + r.h && n.y + n.h > r.y;

/**
 * The elements of a frame. `mode`: { kind: "camera", camera, view } or
 * { kind: "strip", layout }; `now`; `live` (false: no glides or fades);
 * `on`: { click(node, cx), tooltip(node) → text | null } for what can be clicked.
 */
export function drawFrame(nodes, mode, { now = Date.now(), live = true, on = {} } = {}) {
  if (mode.kind === "camera") {
    const o = origin(mode.camera, mode.view);
    const r = visibleRect(mode.camera, mode.view);
    const s = mode.camera.zoom;
    return nodes.filter((n) => !n.hidden && hits(n.clip ?? n, r)).map((n) => element(n, { ox: o.x, oy: o.y, s, prefix: "o", now, live, on, vis: r })).filter(Boolean);
  }
  return mode.layout.cells.map((c) => {
    const inside = nodes.filter((n) => !n.hidden && hits(n.clip ?? n, c.src));
    const ox = -c.src.x * c.zoom;
    const oy = -c.src.y * c.zoom;
    return div().id(`o-cell-${c.id}`).absolute().left(c.x).top(c.y).w(c.w).h(c.h).overflow_hidden()
      .children(inside.map((n) => element(n, { ox, oy, s: c.zoom, prefix: `o-${c.id}`, now, live, on })).filter(Boolean));
  });
}

/** One node at screen (ox + x·s, oy + y·s); `vis`: the part of the building on screen (art px, the camera's). */
export function element(n, { ox, oy, s, prefix, now, live, on, vis = null }) {
  const at = (el, b = n) => {
    const left = px(ox + b.x * s);
    const top = px(oy + b.y * s);
    return el.absolute().left(left).top(top).w(px(ox + (b.x + b.w) * s) - left).h(px(oy + (b.y + b.h) * s) - top);
  };
  const seen = (b) => (vis ? { x: vis.x - b.x, y: vis.y - b.y, w: vis.w, h: vis.h } : null);
  const id = `${prefix}-${n.id}`;
  const click = (el) => {
    const tip = on.tooltip?.(n);
    if (tip) el = el.tooltip(tip);
    return on.click && on.clickable?.(n) ? el.cursor_pointer().on_click((_e, cx) => on.click(n, cx)) : el;
  };
  if (n.kind === "floor") return click(floor(n, id, at, s, seen(n.clip)));
  if (n.kind === "wall") {
    if (n.wall !== n.base || n.variant || (n.theme && n.theme !== "day")) return click(wallFaces(n, id, at, s, seen(n.clip)));
    // The map's own walls are in the shell: only something to click, when there is.
    return on.clickable?.(n) ? click(at(div().id(id), n.clip)) : null;
  }
  if (n.kind === "shell") {
    const shell = n.picture ?? rooms.picture("shell", n.name, n.theme ?? "day");
    return shell ? at(div().id(id)).overflow_hidden().children(picture(shell, 0, 0, n.w, n.h, s, seen(n))) : null;
  }
  let el = at(div().id(id));
  // A lamp's light, cut to its room: its glow may hang past the node's box.
  if (n.cut) el = el.overflow_hidden();
  const pic = n.frames ? n.frames.list[frameIndex(n.frames, now)] : n;
  // A picture from the app's own folder as it is (the night's dark of a room).
  if (n.image) el = el.child(image(n.image).size_full());
  else if (n.avatar) el = el.rounded(Math.max(1, 2 * s)).overflow_hidden().border(1).border_color("#6e5d4e").child(image(n.avatar).size_full());
  else if (pic?.sprite) el = el.child(image(art.path(pic.sprite)).size_full());
  else if (pic?.sprites) el = el.children(pic.sprites.map((name) => image(art.path(name)).absolute().size_full()));
  else if (pic?.layers) el = el.children(layers(pic.layers, s));
  // Typing hands: each pixel drawn in every step it shows, taking turns with
  // `.frames` (a block glyph or nothing): a redraw per step of these few, not of the office.
  if (n.hands && live) {
    el = el.children(n.hands.steps.flatMap((step, i) => step.map(([x, y, w, h]) => div().absolute().left(x * s).top(y * s).w(w * s).h(h * s).overflow_hidden()
      .font_family("JetBrains Mono").text_size(Math.max(1, (h + 3) * s)).line_height(`${Math.max(1, h * s)}px`).text_color(n.hands.color)
      .frames(n.hands.steps.map((_st, j) => (j === i ? "\u2588\u2588\u2588" : "")), n.hands.ms))));
  } else if (n.hands) el = el.children(n.hands.steps[0].map(([x, y, w, h]) => div().absolute().left(x * s).top(y * s).w(w * s).h(h * s).bg(n.hands.color)));
  // A light that blinks by itself (the city's windows): a block glyph's `.frames`,
  // natively, no redraw of the office; still, the first step.
  // A row of them: one character a pixel (a monospace advance is 0.6 em, so the size is s / 0.6).
  // Lines of them: a line an art px high, a character a pixel (a monospace advance is 0.6 em).
  if (n.blink) el = el.overflow_hidden().whitespace_nowrap().font_family("JetBrains Mono").text_size(s / 0.6).line_height(`${s}px`).text_color(n.color);
  if (n.blink && live) el = el.frames(n.blink.list, n.blink.ms);
  else if (n.blink) el = el.child(n.blink.list[0]);
  if (n.fill) el = el.bg(n.fill);
  if (n.text != null) el = el.text_size(Math.max(9, Math.round(3.6 * s))).line_height(`${Math.round(n.h * s)}px`).truncate().text_color(n.color ?? (n.dim ? "#8a7f70" : "#f3ead8")).font_semibold().child(String(n.text));
  if (n.opacity != null) el = el.opacity(n.opacity);
  if (live && n.fade) el = el.transition("opacity", { duration: n.fade });
  if (live && n.glide && n.from) {
    // Comes in once from `from` (art px) as it first appears: a car past the window.
    el = el.transition("left", { duration: n.glide, easing: "linear", from: px(ox + n.from.x * s) }).transition("top", { duration: n.glide, easing: "linear", from: px(oy + n.from.y * s) });
  } else if (live && n.glide) el = el.transition("left", { duration: n.glide, easing: "linear" }).transition("top", { duration: n.glide, easing: "linear" });
  // The card over someone: main.js opens it when the pointer rests (on.hover), by the pointer (on.move).
  if (on.hover && (n.kind === "person" || n.kind === "kid")) el = el.on_mouse_move((e) => on.move?.(n, e)).on_hover((h, cx) => on.hover(n, h, cx));
  if (typeof n.click === "function") {
    const tip = on.tooltip?.(n);
    el = (tip ? el.tooltip(tip) : el).cursor_pointer().on_click((_e, cx) => n.click(cx));
  } else el = click(el);
  return el;
}

/** Masks stacked: each a piece of an atlas, painted its colour (art.js). */
function layers(list, s) {
  return list.map((l) => {
    const [W, H] = art.atlas(l.a) ?? [l.w + l.sx, l.h + l.sy];
    // A whole mask (a lamp's glow, stretched to the layer): no piece to cut out of an atlas.
    if (!l.sx && !l.sy && W === l.w && H === l.h) return svg(`mods/office/sprites/${l.a}`).absolute().left(l.x * s).top(l.y * s).w(l.w * s).h(l.h * s).text_color(l.c);
    return div().absolute().left(l.x * s).top(l.y * s).w(l.w * s).h(l.h * s).overflow_hidden()
      .child(svg(`mods/office/sprites/${l.a}`).absolute().left(-l.sx * s).top(-l.sy * s).w(W * s).h(H * s).text_color(l.c));
  });
}


/**
 * A room's picture (`pic`, w × h art px) at (x, y) art px of its box, as image()s. Up to a zoom
 * of 1 the picture itself: image() rasterizes it at twice its size, sharp enough. Closer, it
 * would be stretched smoothly (a blur, and seams at its edges): the pieces of it on screen
 * (`vis`, art px of the box) instead, each made at the zoom (rooms.piece), and the picture
 * itself with them while one is being made or read (a new one under it), so nothing is ever missing.
 */
export function picture(pic, x, y, w, h, s, vis) {
  const whole = () => image(pic).absolute().left(px(x * s)).top(px(y * s)).w(px((x + w) * s) - px(x * s)).h(px((y + h) * s) - px(y * s));
  if (s <= 1 || !vis) return [whole()];
  const q = Math.max(T, Math.floor(rooms.MAX_SIDE / s / T) * T);
  const out = [];
  const cold = [];
  let missing = false;
  for (let py = 0; py < h; py += q) {
    for (let qx = 0; qx < w; qx += q) {
      const pw = Math.min(q, w - qx);
      const ph = Math.min(q, h - py);
      if (!hits({ x: x + qx, y: y + py, w: pw, h: ph }, vis)) continue;
      const path = rooms.piece(pic, s, qx, py, pw, ph);
      if (!path) {
        missing = true;
        continue;
      }
      const el = image(path).absolute().left(px((x + qx) * s)).top(px((y + py) * s)).w(px((x + qx + pw) * s) - px((x + qx) * s)).h(px((y + py + ph) * s) - px((y + py) * s));
      if (rooms.warm(path)) out.push(el);
      else {
        cold.push(el);
        missing = true;
      }
    }
  }
  return missing ? [...cold, whole(), ...out] : out;
}

/** A room's floor: its kind's patch, repeated on the building's grid, cut to the room (what is on screen of it). */
function floor(n, id, at, s, vis) {
  const P = n.patch;
  // The patch for this floor, theme and decor variant (rooms.js makes it while the app runs).
  const pic = n.picture ?? rooms.picture("floor", n.floor, n.theme ?? "day", n.variant);
  const c = n.clip;
  const tiles = [];
  for (let y = Math.floor(c.y / P) * P; y < c.y + c.h; y += P) {
    for (let x = Math.floor(c.x / P) * P; x < c.x + c.w; x += P) {
      if (!pic) break;
      const box = { x: x - c.x, y: y - c.y, w: P, h: P };
      if (vis && !hits(box, vis)) continue;
      tiles.push(...picture(pic, box.x, box.y, P, P, s, vis));
    }
  }
  return at(div().id(id), c).overflow_hidden().children(tiles);
}

/** A room's top wall in another style: a row of faces, cut to the room's wall. */
function wallFaces(n, id, at, s, vis) {
  const c = n.clip;
  const row = 16 * T;
  const parts = [];
  const pic = n.picture ?? rooms.picture("wall", n.wall, n.theme ?? "day", n.variant);
  if (pic) for (let x = 0; x < c.w; x += row) parts.push(...picture(pic, x, 0, row, T, s, vis));
  return at(div().id(id), c).overflow_hidden().children(parts);
}

export { WORLD };
