// How the picture is put together, and where the rest of the office plugs in.
//
// Every frame the scene builds one list of nodes, each a thing to draw in art
// px (lib/scene/view.js draws them):
//
//   { id, kind, x, y, w, h, z,
//     sprite?   one picture's name (art.js), or
//     sprites?  pictures stacked bottom to top (a figure's body, hair, hat),
//     frames?   { list: [sprite | sprites, ...], ms }: they take turns, one
//               step every `ms` (at least FRAME_MIN_MS; the scene's one
//               clock redraws, nothing loops on its own),
//     fill?     a colour (a room's dark at night), opacity? 0..1,
//     fade?     ms: an opacity change eases in, once,
//     glide?    ms: a move to a new x, y eases there, once; with
//     from?     { x, y } (art px) it comes in from there as it first appears,
//     theme?    floors and walls: the baked folder (rooms/<theme>/…), "day" none,
//     text?, key? (the person it belongs to),
//     click?(cx)   an extension's own click (an animal: its coat in decor);
//                  people, plates and the owner's desk are main.js's,
//     doing?       a person's spot says what they are about ("at the coffee
//                  machine"): the person's hover shows it,
//     clip?     a box (art px) it is cut to, e.g. a room's floor,
//     image?    a picture's path from the app's folder, drawn as it is (a
//               room's dark at night, made while the app runs),
//     cut?      true: what it draws stays inside its own box (a lamp's
//               glow, cut to its room by the walls),
//     blink?    { list: [text, ...], ms }: rows of pixels in its `color`,
//               a line each, a character each ("█" shown, " " not), its steps taking
//               turns natively with `.frames` (no redraw of the office; the
//               city's lights at night) }
//
// Kinds the building makes (building.js): "floor" (a room's floor, `floor`
// the kind), "wall" (a room's wall faces, `wall` the style), "shell" (walls
// and doors), "thing" (furniture, `item` the map's piece), "person", "kid",
// "sign", "label", "face". Extensions add any kind they draw.
//
// An extension (lib/scene/ext/*.js, listed in ext/index.js) is an object:
//
//   { id,
//     enabled?(frame)        false: it is skipped this frame (a switch off),
//     restyle?(node, frame)  a node of the building, changed (decor, themes:
//                            node.floor, node.wall, node.variant, node.sprite)
//                            as a copy ({ ...node, … }: the building keeps
//                            its nodes between frames), or null to hide it,
//     place?(person, spot, frame)  where someone is: `spot` the building's
//                            answer for their status; return another (life:
//                            the free ones walk about). Real statuses win:
//                            only `spot.free` spots may be moved.
//     nodes?(frame)          more nodes (animals, night, clouds),
//     stepMs?(frame)         how often it wants `step` while on screen, or null,
//     step?(frame)           move its own state on (one clock for all),
//     clickable?(node, frame)  true/false, or undefined to leave it to main.js,
//     click?(node, frame, cx)  true when it took the click (main.js then doesn't),
//     tooltip?(node, frame)    a hover's words, or undefined,
//     ui?(frame, { view, theme, cx, place, zoom })  elements over the scene
//                            (screen px, absolute): a button, a side panel,
//     command?(name, frame, cx)  true when it took `office.<name>` }
//
// Extensions are one object for every copy (the strip, the tab, the window),
// and every copy on screen calls `step`: make it depend on frame.now (the
// same time steps once). Their own shared state they read with shared().
//
// `frame` is what everyone sees this frame: { now, hour (local, 0..24 with
// minutes), people (model.js), spots (key → spot), place ("bottom" | "right"
// | "window"), live (on screen: false means draw still, step nothing),
// office (shared "quoterm.office": pins, looks, decor, theme, switches),
// theme (the app's colours), world (art/world.js) }.

/** Layer order: z of what goes where, low first. Things that stand on the
 *  floor go by their feet (DEPTH + bottom y), so whoever is lower is in front. */
export const Z = { floor: 0, wall: 5, shell: 10, rug: 20, wallItem: 30, depth: 100, night: 2000, glow: 2100, sign: 2200, mail: 2300, ui: 2400 };
/** The quickest any animation steps: no frame-by-frame loops. */
export const FRAME_MIN_MS = 300;

/** A z for something standing with its feet at `bottom` art px. */
export const depth = (bottom) => Z.depth + bottom;

/**
 * Builds the frame's nodes: the building's, restyled by every extension in
 * turn, plus each extension's own; sorted for drawing. `exts` defaults to
 * ext/index.js's list; tests pass their own.
 */
export function compose(frame, building, exts) {
  const on = exts.filter((e) => !e.enabled || safe(() => e.enabled(frame), false, e));
  let nodes = building;
  for (const e of on) {
    if (!e.restyle) continue;
    nodes = nodes.map((n) => safe(() => e.restyle(n, frame), n, e)).filter(Boolean);
  }
  for (const e of on) if (e.nodes) nodes = nodes.concat(safe(() => e.nodes(frame), [], e) ?? []);
  return nodes.sort((a, b) => a.z - b.z || a.y + a.h - (b.y + b.h));
}

/** Where everyone is: the building's spots, then each extension's say, in order. */
export function placeAll(frame, spots, exts) {
  const on = exts.filter((e) => e.place && (!e.enabled || safe(() => e.enabled(frame), false, e)));
  if (!on.length) return spots;
  const out = new Map();
  for (const p of frame.people) {
    let s = spots.get(p.key);
    if (!s) continue;
    for (const e of on) {
      const next = safe(() => e.place(p, s, frame), s, e);
      // Real statuses win: only a free spot (resting, waiting about) moves.
      if (next && (s.free || next === s)) s = next;
    }
    out.set(p.key, s);
  }
  return out;
}

/** How long until the next step anyone wants, or null when nothing moves.
 *  `frames`: the quickest `frames.ms` of the nodes drawn, or null. */
export function nextStep(frame, exts, frames = null) {
  if (!frame.live) return null;
  let ms = frames == null ? null : Math.max(FRAME_MIN_MS, frames);
  for (const e of exts) {
    if (!e.stepMs || (e.enabled && !safe(() => e.enabled(frame), false, e))) continue;
    const want = safe(() => e.stepMs(frame), null, e);
    if (want != null) ms = Math.min(ms ?? Infinity, Math.max(FRAME_MIN_MS, want));
  }
  return ms;
}

/** Steps every extension that wants it; true when anything did. */
export function stepAll(frame, exts) {
  let any = false;
  for (const e of exts) {
    if (!e.step || (e.enabled && !safe(() => e.enabled(frame), false, e))) continue;
    safe(() => e.step(frame), null, e);
    any = true;
  }
  return any;
}

/** The first answer an enabled extension gives to `method(...args)`, or undefined. */
export function ask(frame, exts, method, ...args) {
  for (const e of exts) {
    if (typeof e[method] !== "function" || (e.enabled && !safe(() => e.enabled(frame), false, e))) continue;
    const r = safe(() => e[method](...args), undefined, e);
    if (r !== undefined) return r;
  }
  return undefined;
}

/** Every enabled extension's elements over the scene. */
export function uiAll(frame, exts, ctx) {
  const out = [];
  for (const e of exts) {
    if (typeof e.ui !== "function" || (e.enabled && !safe(() => e.enabled(frame), false, e))) continue;
    out.push(...(safe(() => e.ui(frame, ctx), [], e) ?? []));
  }
  return out;
}

/** The frame index of an animated node now. */
export const frameIndex = (frames, now) => Math.floor(now / Math.max(FRAME_MIN_MS, frames.ms)) % frames.list.length;

// An extension that throws is skipped for that call, said once, and the rest
// of the office still draws.
const told = new Set();
function safe(f, fallback, e) {
  try {
    return f();
  } catch (err) {
    if (!told.has(e.id)) {
      told.add(e.id);
      console.error(`office: the ${e.id} extension failed: ${err?.message ?? err}`);
    }
    return fallback;
  }
}
