// The camera of the tab and the window (Pixel Office's engine/camera.ts):
// which point of the building is in the middle of the view and how big an art
// pixel is there. Pure math over `{ x, y, zoom }`: the view feeds it the
// wheel, the pinch, a drag and F, and redraws only then (nothing runs on its own).
//
// `view` is the block's size in screen px (`{ width, height }`), `size` the
// building's in art px (world.js SIZE). Zoom is screen px per art px, one of
// ZOOMS, so the pixels stay even.

/**
 * The zoom steps, smallest first: the wheel and the pinch go one step at a time.
 * Halves: an art px is then a whole number of a Retina screen's pixels (the
 * plugin's are whole device px), all the same size; at 0.6 or 1.25 some art px
 * came out a pixel wider than others, and the picture shimmered as it moved.
 */
export const ZOOMS = [0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8];
/** Art px of floor the camera may show past the building's edge. */
export const MARGIN = 24;

/** The nearest step to a zoom. */
export function clampZoom(zoom) {
  let best = ZOOMS[0];
  for (const z of ZOOMS) if (Math.abs(z - zoom) < Math.abs(best - zoom)) best = z;
  return best;
}

/** A zoom `steps` steps away (+ closer, − farther). */
export function stepZoom(zoom, steps) {
  const i = ZOOMS.indexOf(clampZoom(zoom));
  return ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + steps))];
}

/** Keeps the building on screen: centred on an axis it fits, else no further than the margin. */
export function clampCamera(camera, view, size) {
  const zoom = clampZoom(camera.zoom);
  const axis = (center, viewSize, worldSize) => {
    const half = viewSize / zoom / 2;
    if (half * 2 >= worldSize + MARGIN * 2) return worldSize / 2;
    return Math.max(half - MARGIN, Math.min(worldSize + MARGIN - half, center));
  };
  return { zoom, x: axis(camera.x, view.width, size.width), y: axis(camera.y, view.height, size.height) };
}

/** The biggest step that shows the whole building (and its margin), centred: the F key. */
export function fitCamera(view, size) {
  const fit = Math.min(view.width / (size.width + MARGIN * 2), view.height / (size.height + MARGIN * 2));
  const zoom = [...ZOOMS].reverse().find((z) => z <= fit) ?? ZOOMS[0];
  return clampCamera({ x: size.width / 2, y: size.height / 2, zoom }, view, size);
}

/** Moves the view by a screen distance (drag right: the building moves right). */
export const panBy = (camera, dx, dy, view, size) =>
  clampCamera({ ...camera, x: camera.x - dx / camera.zoom, y: camera.y - dy / camera.zoom }, view, size);

/** Where art px (0, 0) lands on screen, rounded to a whole px. */
export const origin = (camera, view) => ({
  x: Math.round(view.width / 2 - camera.x * camera.zoom),
  y: Math.round(view.height / 2 - camera.y * camera.zoom),
});

export function screenToWorld(camera, view, sx, sy) {
  const o = origin(camera, view);
  return { x: (sx - o.x) / camera.zoom, y: (sy - o.y) / camera.zoom };
}

/**
 * A new zoom that keeps the building's point under the screen point (sx, sy)
 * where it is. A series of steps passes the point it started from (`anchor`,
 * art px), as the plugin's: near the edges the bounds move the camera, and
 * reading the point again after each step drifted away from what was pointed at.
 */
export function zoomAt(camera, zoom, sx, sy, view, size, anchor = null) {
  const next = clampZoom(zoom);
  if (next === camera.zoom) return clampCamera(camera, view, size);
  const p = anchor ?? screenToWorld(camera, view, sx, sy);
  return clampCamera({ zoom: next, x: p.x - (sx - view.width / 2) / next, y: p.y - (sy - view.height / 2) / next }, view, size);
}

/** The part of the building (art px) the view shows. */
export function visibleRect(camera, view) {
  const o = origin(camera, view);
  return { x: -o.x / camera.zoom, y: -o.y / camera.zoom, w: view.width / camera.zoom, h: view.height / camera.zoom };
}

/** Shows a point (a room someone waits in), keeping the zoom. */
export const lookAt = (camera, x, y, view, size) => clampCamera({ ...camera, x, y }, view, size);

/**
 * Turns the stream of small wheel and pinch deltas into whole zoom steps: a
 * touchpad sends many tiny events, a mouse wheel few big ones; both should
 * feel like one step per notch. `push(dy)`: −1, 0 or +1 (negative dy = closer).
 */
export class ZoomSteps {
  constructor(threshold = 60) {
    this.threshold = threshold;
    this.sum = 0;
  }
  push(dy) {
    this.sum += dy;
    if (this.sum <= -this.threshold) { this.sum = 0; return 1; }
    if (this.sum >= this.threshold) { this.sum = 0; return -1; }
    return 0;
  }
  reset() { this.sum = 0; }
}

/**
 * The camera's input, one handler per event: each returns the new camera or
 * null when nothing changes (then nothing redraws). `view` in screen px; the
 * events' positions are window px, so divide by the app zoom first (`k`).
 *
 * - wheel: zoom at the pointer; with Shift, or a touchpad's sideways swipe, pan.
 * - pinch: zoom at the pointer.
 * - drag: pan while the left button is held (start, move, end).
 * - key: "f" fits the building; "+"/"-" zoom at the middle; arrows pan.
 */
export class CameraInput {
  constructor() {
    this.steps = new ZoomSteps();
    this.drag = null;
    this.anchor = null;
  }
  /** A zoom step at the pointer: one series keeps the point it started from while the pointer
   *  and the camera stay where the last step left them. */
  zoomTo(camera, n, at, view, size) {
    const a = this.anchor;
    const same = a && Math.abs(a.sx - at.x) + Math.abs(a.sy - at.y) <= 2 && a.camera.x === camera.x && a.camera.y === camera.y && a.camera.zoom === camera.zoom;
    const point = same ? a.point : screenToWorld(camera, view, at.x, at.y);
    const next = zoomAt(camera, stepZoom(camera.zoom, n), at.x, at.y, view, size, point);
    this.anchor = { sx: at.x, sy: at.y, point, camera: next };
    return next;
  }
  wheel(camera, e, view, size, k = 1) {
    const at = local(e, k, view);
    const dx = (e.delta?.x ?? 0) / k;
    const dy = (e.delta?.y ?? 0) / k;
    if (e.modifiers?.shift || Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (!dx && !dy) return null;
      return panBy(camera, e.modifiers?.shift && !dx ? dy : dx, e.modifiers?.shift && !dx ? 0 : dy, view, size);
    }
    const n = this.steps.push(-dy);
    return n ? this.zoomTo(camera, n, at, view, size) : null;
  }
  pinch(camera, e, view, size, k = 1) {
    const at = local(e, k, view);
    const n = this.steps.push(-(e.delta ?? 0) * 300);
    return n ? this.zoomTo(camera, n, at, view, size) : null;
  }
  down(e, k = 1) {
    this.drag = { x: e.position.x / k, y: e.position.y / k, moved: false };
  }
  move(camera, e, view, size, k = 1) {
    if (!this.drag) return null;
    if (e.pressed_button !== "left") { this.drag = null; return null; }
    const x = e.position.x / k;
    const y = e.position.y / k;
    const dx = x - this.drag.x;
    const dy = y - this.drag.y;
    // A click that wobbles a pixel is still a click.
    if (!this.drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return null;
    this.drag = { x, y, moved: true };
    return panBy(camera, dx, dy, view, size);
  }
  /** Ends a drag; true when it moved (then the click under it isn't one). */
  up() {
    const moved = Boolean(this.drag?.moved);
    this.drag = null;
    return moved;
  }
  key(camera, key, view, size) {
    if (key === "f") return fitCamera(view, size);
    if (key === "+" || key === "=") return zoomAt(camera, stepZoom(camera.zoom, 1), view.width / 2, view.height / 2, view, size);
    if (key === "-") return zoomAt(camera, stepZoom(camera.zoom, -1), view.width / 2, view.height / 2, view, size);
    const pan = { left: [64, 0], right: [-64, 0], up: [0, 64], down: [0, -64] }[key];
    return pan ? panBy(camera, pan[0], pan[1], view, size) : null;
  }
}

function local(e, k, view) {
  const p = e.local_position ?? e.position ?? { x: view.width / 2 * k, y: view.height / 2 * k };
  return { x: p.x / k, y: p.y / k };
}
