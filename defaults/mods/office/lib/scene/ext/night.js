// Day and night by the person's clock (Pixel Office's daylight and lights):
// in the morning a warm tone, by day nothing; from the evening on every room
// darkens, a room with someone in it has its light on (it fades in, once,
// natively), the hall stays dim, lamps lift the dark round them (as the
// plugin's light map: the floor, walls and things under a lamp keep their own
// colours; cut by the room's walls; a picture of each room's dark with its
// lights' holes, made once in a task), screens glow at the desks where someone works (a
// screensaver's faint glow where a bot is away), windows show the city at
// night, its windows going out and on, now and then a car or a plane.
//
// Pace: the clock is looked at once a minute (a redraw a minute while on
// screen, for the phase). The city's lights change every CITY_MS natively
// (`blink`: a block glyph's `.frames`, sampled from the plugin's windowOps,
// no redraw of the office); from the evening on, every TRAFFIC_MS a car or a
// plane goes by a window in steps of PASS_MS (a few redraws: a native glide
// would redraw the window at every frame of the screen while it moves). Hidden (frame.live false), nothing
// steps and the picture stays as it was.
// Settings → Office "Day and night" (office.night false) switches it off.
import { appHome, exec, writeTextFile } from "herdr";
import { T, WORLD, SIZE } from "../world.js";
import { Z } from "../layers.js";
import * as art from "../art.js";
import * as D from "../../daylight.js";
import { repaint } from "./paint.js";
import { themeOf } from "./themes.js";
import { decorNow, decorText, lookOf } from "./decor.js";

/** The city's lights change this often, natively (the plugin's windowOps sampled every 3 s). */
export const CITY_MS = 3000;
/** How many of those steps one loop of a light's blinking holds (1 min: each step's text
 *  goes to the app at every render of the office, so the loop is kept short). */
export const CITY_SLOTS = 10;
/** From the evening on, a step this often sends a car or a plane past a window (one render). */
export const TRAFFIC_MS = 60000;
/** A car's or a plane's step while it passes (the plugin's ambient frames, at our quickest pace). */
export const PASS_MS = 300;
/** Things whose pictures have pixels that shine by themselves at night (art's LIT, appliances). */
const LIT = new Set(["floor-lamp", "wall-lamp", "desk-lamp", "candles", "garland", "neon-sign", "night-light", "ceo-desk", "server-rack", "aquarium", "device-stand"]);
const APPLIANCES = new Set(["microwave", "coffee-machine", "fridge"]);

const clock = new D.Daylight();
/** The city's ambient frame, moved on by `step` only. */
const city = { frame: 0, at: null, last: null, pass: null };

/** The phase now (the clock looked at once a minute). */
export const phaseOf = (frame) => clock.check(frame.now, frame.hour);

/** What every node's restyle asks, worked out once per frame. */
let ctx = { frame: null };
function context(frame) {
  if (ctx.frame === frame) return ctx;
  const phase = phaseOf(frame);
  ctx = { frame, phase, look: D.PHASES[phase], off: new Set(decorNow(frame).off), using: appliancesInUse(frame), theme: themeOf(frame) };
  return ctx;
}

/** Appliances someone uses now: they stand still in front of it, facing it. */
export function appliancesInUse(frame) {
  const out = new Set();
  for (const item of WORLD?.furniture ?? []) {
    if (!APPLIANCES.has(item.type)) continue;
    const tx = item.x + Math.floor((item.w - 1) / 2);
    const ty = item.y + item.h;
    for (const s of frame.spots?.values?.() ?? []) if (s.tx === tx && s.ty === ty && s.facing === "up" && !s.glide) out.add(D.itemKey(item));
  }
  return out;
}


/** The city's moving lights (cars, planes) go by a glide of their own, not by art's sampled pixels. */
const TRAFFIC = new Set(["carHead", "carTail", "planeRed", "planeWhite"]);
/** Art bakes four night views of a window (things.js: `n<seed % 4>`): the ops must be the same one's. */
const WINDOW_SEEDS = 4;

/**
 * The things drawn again over the dark, with the state art.js paints their
 * shining pixels in (`glowOnly`): the windows onto the city. A lamp, a screen
 * or a lit appliance needs none: its own light lifts the dark where it is, so
 * its picture shows as it is (and the office has fewer things to draw).
 */
export function shining(phase) {
  const out = [];
  (WORLD?.furniture ?? []).forEach((item, i) => {
    if (item.type !== "window" || item.view !== "outside") return;
    out.push({ item, i, state: { night: true, phase, glowOnly: true, seed: D.windowSeed(item) } });
  });
  return out;
}

export const night = {
  id: "night",
  enabled: (frame) => frame.office?.night !== false,

  /** Once a minute for the clock; from the evening on, the traffic's pace, quicker while one passes. */
  stepMs(frame) {
    if (!D.PHASES[phaseOf(frame)].lamps) return D.CLOCK_MS;
    return city.pass ? PASS_MS : TRAFFIC_MS;
  },

  /** The city moves on to now: a car or a plane on its way steps on, or a new one sets off
   *  (every copy steps: the same now moves it once). */
  step(frame) {
    if (city.at === frame.now) return;
    city.at = frame.now;
    city.frame = Math.floor(frame.now / D.AMBIENT_MS);
    if (city.pass) {
      city.pass.step = Math.floor((frame.now - city.pass.at) / PASS_MS);
      if (city.pass.step >= city.pass.steps) city.pass = null;
      return;
    }
    if (city.last != null && frame.now - city.last < TRAFFIC_MS - 50) return;
    city.last = frame.now;
    const c = context(frame);
    if (c.phase === "night" || c.phase === "evening") city.pass = traffic(c, frame.now);
  },

  /** At night lamps are lit, windows show the city; the phase colours the sky in the windows.
   *  Only those are painted again: the rest look the same at any hour (the dark is laid over). */
  restyle(node, frame) {
    if (node.kind !== "thing" || !node.item) return node;
    const item = node.item;
    const win = item.type === "window";
    if (!win && !LIT.has(item.type) && !APPLIANCES.has(item.type)) return node;
    const c = context(frame);
    if (!c.look.lamps && c.phase === "day") return node;
    const state = { ...(node.state ?? {}), phase: c.phase };
    if (c.look.lamps) {
      state.night = true;
      if (win) state.seed = D.windowSeed(item);
      if (LIT.has(item.type) && !c.off.has(D.itemKey(item))) state.lit = true;
      if (APPLIANCES.has(item.type) && c.using.has(D.itemKey(item))) state.active = true;
    } else if (!win) return node;
    return repaint({ ...node, state, theme: node.theme ?? c.theme });
  },

  /** The dark, the lights and what shines, worked out once per change (the plugin's light
   *  map is too); the city once per step. A frame in between only puts them together. */
  nodes(frame) {
    if (!WORLD) return [];
    const c = context(frame);
    if (!c.look.lamps) return c.look.tint ? [{ id: "night-tint", kind: "night", x: 0, y: 0, w: SIZE.width, h: SIZE.height, fill: c.look.tint.color, opacity: c.look.tint.alpha, z: Z.night }] : [];
    const occupied = D.occupiedRooms(frame.spots);
    const screens = D.screensOf({ people: frame.people, spots: frame.spots ?? new Map(), desks: frame.desks ?? new Map() });
    const sig = [WORLD.hash, c.phase, typeof c.theme === "string" ? c.theme : JSON.stringify(c.theme), [...occupied].sort().join(","), [...c.using].sort().join(","), [...screens].map(([d, k]) => `${d}=${k}`).sort().join(","), decorText(frame)].join("|");
    if (sig !== kept.sig) Object.assign(kept, { sig, still: still(frame, c, occupied, screens) });
    const night = c.phase === "night" || c.phase === "evening";
    // The city's lights are worked out off the render (ui() starts it): until then, none.
    const lights = night && kept.lightsSig === lightsKey(c) ? kept.lights : [];
    const citySig = `${night}|${city.pass?.id}|${city.pass?.step}`;
    if (citySig !== kept.citySig) Object.assign(kept, { citySig, city: night && city.pass ? [passNode(city.pass)] : [] });
    return kept.still.concat(lights, kept.city);
  },

  /** Nothing over the scene; it starts working out the city's lights as a task (it takes a
   *  while in the app's interpreter; a render has 50 ms), and redraws when they are ready. */
  ui(frame, { cx } = {}) {
    if (!WORLD || !frame.live || !cx?.spawn) return [];
    const c = context(frame);
    if (!c.look.lamps) return [];
    prepareDark(cx);
    if (c.phase === "night" || c.phase === "evening") prepareCity(c, cx);
    return [];
  },
};

/** What stays until something changes: each room's dark (its lights' holes in it), what shines. */
function still(frame, c, occupied, screens) {
  const { phase, look, theme } = c;
  const out = [];
  const decor = decorNow(frame);
  const lights = D.collectLights({ on: true, off: c.off, using: c.using, screens, look: (item) => lookOf(item, frame) });
  // Each room's dark: off where nobody is, on where someone is, the hall dim; its lamps,
  // screens and appliances lift it where their light falls (a picture per room, made in a task).
  const levels = D.roomLevels(occupied);
  for (const r of WORLD.rooms) {
    const tone = D.roomTone(look, levels.get(r.id) ?? 0);
    const boxes = D.roomBoxes(r.id);
    const mine = lights.filter((l) => l.room === r.id);
    const svg = D.darkSvg({ boxes, color: look.dark.color, lights: mine });
    if (!svg) continue;
    const key = `${r.id}-${D.textHash(svg)}`;
    const opacity = tone.alpha;
    if (dark.ready.has(key)) {
      const b = { x: Math.min(...boxes.map((q) => q.x)), y: Math.min(...boxes.map((q) => q.y)) };
      b.w = Math.max(...boxes.map((q) => q.x + q.w)) - b.x;
      b.h = Math.max(...boxes.map((q) => q.y + q.h)) - b.y;
      out.push({ id: `night-${r.id}`, kind: "night", room: r.id, ...b, image: darkPath(key), opacity, fade: D.ROOM_FADE_MS, z: Z.night });
    } else {
      // Until its picture is written: the plain dark (no holes yet).
      dark.wanted.set(key, svg);
      boxes.forEach((b, i) => out.push({ id: `night-${r.id}-${i}`, kind: "night", room: r.id, ...b, fill: look.dark.color, opacity, z: Z.night }));
    }
  }
  // What shines by itself is drawn again over the dark: bulbs, flames, screens, the city's lights.
  for (const { item, i, state } of shining(phase)) {
    const id = item.id ? `thing-${item.id}` : `thing-${i}`;
    const covered = item.type === "window" ? windowCover(item, theme) : [];
    // A window something stands in front of: its lights only where it is clear (as layers, cut).
    const node = { id: `${id}-shine`, kind: "shine", item, room: item.room, state, theme, variant: lookOf(item, frame)?.art ?? (covered.length ? null : undefined), z: Z.glow + 1, x: 0, y: 0, w: 0, h: 0 };
    const g = repaint(node);
    if (g.hidden) continue;
    if (!covered.length || !g.layers) out.push(g);
    else for (const [a, b] of clearOf(covered, item.w * T)) {
      const x = item.x * T + a;
      out.push({ ...g, id: `${g.id}-${a}`, x, w: b - a, cut: true, layers: g.layers.map((l) => ({ ...l, x: l.x + g.x - x })) });
    }
  }
  return out;
}

/** The rooms' dark pictures: written to the app's cache once each, in a task (ui()). */
const dark = { ready: new Set(), wanted: new Map(), writing: false };
const darkDir = () => `${appHome()}/.office/cache/night`;
/** Its path for image(): relative to the app's folder, as the scene's rooms. */
const darkPath = (key) => `.office/cache/night/${key}.svg`;

/** Writes the dark pictures still wanted, then has the office drawn again with them. */
export function prepareDark(cx) {
  if (dark.writing || !dark.wanted.size) return false;
  dark.writing = true;
  const todo = [...dark.wanted];
  dark.wanted.clear();
  cx.spawn(async (next) => {
    try {
      await exec("sh", ["-c", 'mkdir -p "$1"', "sh", darkDir()]).catch(() => null);
      for (const [key, svg] of todo) {
        try {
          await writeTextFile(`${darkDir()}/${key}.svg`, svg, null);
        } catch {
          // Written before (the name is its content's hash): the same picture.
        }
        dark.ready.add(key);
      }
    } finally {
      dark.writing = false;
      kept.sig = null;
    }
    next.notify();
  });
  return true;
}

/**
 * The city's lights: what the plugin's windowOps changes behind each window (a
 * house's window out or on, a star dimmed), at every CITY_MS step of a loop of
 * CITY_SLOTS, on the very view art drew for the window's seed (art.nightWindow).
 * One node per row and colour of a window, its steps strings of blocks and
 * spaces a pixel each; view.js shows them with `.frames`. Worked out once per
 * map, theme and phase, the plugin's toggles each light at a time (as windowOps).
 */
function cityLights({ phase, theme }) {
  const out = [];
  const pal = art.palette(theme, phase);
  const colorOf = (name) => pal[art.WINDOW_COLOR[name] ?? name] ?? "#ffd36b";
  const every = Math.round(CITY_MS / D.AMBIENT_MS);
  for (const item of WORLD.furniture) {
    if (item.type !== "window" || item.view !== "outside") continue;
    const width = item.w * T;
    const seed = D.windowSeed(item) % WINDOW_SEEDS;
    const covered = windowCover(item, theme);
    const clear = (x, y) => x >= 2 && x < width - 2 && x % 16 !== 15 && x % 16 !== 0 && y >= 5 && y <= 12 && y !== 8 && !covered.some(([a, b]) => x >= a && x < b);
    const view = art.nightWindow(width, seed);
    // Each light: its colour when changed, and whether it is changed at a frame (windows.ts windowOps).
    const toggles = (k, rarity) => {
      const period = 30 + (D.cityHash(seed, k, 1) % 120);
      const ph = D.cityHash(seed, k, 2) % period;
      return (f) => D.cityHash(seed, k, Math.floor((f + ph) / period), 3) % rarity === 0;
    };
    const lights = [
      ...view.lights.map(([x, y], k) => ({ x, y, color: "cityDark", on: toggles(k, 6) })),
      ...view.unlit.map(([x, y], k) => ({ x, y, color: "cityLight", on: toggles(k + 1000, 9) })),
      ...view.stars.map(([x, y], k) => ({ x, y, color: "sky", on: (f) => D.cityHash(seed, k, Math.floor(f / (2 + (k % 3))), 4) % 6 === 0 })),
    ].filter((l) => clear(l.x, l.y));
    // A node per colour: its rows as lines of one text, a pixel a character.
    const byColor = new Map();
    for (const l of lights) {
      if (!byColor.has(l.color)) byColor.set(l.color, []);
      byColor.get(l.color).push(l);
    }
    for (const [color, list] of byColor) {
      const x0 = Math.min(...list.map((l) => l.x));
      const x1 = Math.max(...list.map((l) => l.x));
      const y0 = Math.min(...list.map((l) => l.y));
      const y1 = Math.max(...list.map((l) => l.y));
      const steps = Array.from({ length: CITY_SLOTS }, (_v, slot) => {
        const lines = Array.from({ length: y1 - y0 + 1 }, () => new Array(x1 - x0 + 1).fill(" "));
        for (const l of list) if (l.on(slot * every)) lines[l.y - y0][l.x - x0] = BLOCK;
        return lines.map((c) => c.join("").trimEnd()).join("\n");
      });
      if (steps.every((t) => !t.trim())) continue;
      out.push({ id: `city-${item.x}-${item.y}-${color}`, kind: "city", x: item.x * T + x0, y: item.y * T + y0, w: x1 - x0 + 1, h: y1 - y0 + 1, color: colorOf(color), blink: { list: steps, ms: CITY_MS }, z: Z.glow + 2 });
    }
  }
  return out;
}
const BLOCK = "\u2588";

/** What the city's lights are worked out for: the map, the phase and the theme. */
const lightsKey = (c) => `${WORLD.hash}|${c.phase}|${typeof c.theme === "string" ? c.theme : JSON.stringify(c.theme)}`;

/** Works the city's lights out for `c` in a task, once per key (several copies may ask). */
export function prepareCity(c, cx) {
  const key = lightsKey(c);
  if (kept.lightsSig === key || kept.making === key) return false;
  kept.making = key;
  cx.spawn(async (next) => {
    try {
      // Out of the render first: a task starts in it and runs until it waits.
      await next.sleep(16);
      const lights = cityLights(c);
      if (kept.making === key) Object.assign(kept, { lightsSig: key, lights });
    } finally {
      if (kept.making === key) kept.making = null;
    }
    next.notify();
  });
  return true;
}

/** A car or a plane setting off now (the first of the windows' traffic within the next
 *  TRAFFIC_MS, the plugin's cycles), across the window's clear glass, or null. */
function traffic({ phase, theme }, now) {
  const pal = art.palette(theme, phase);
  const colorOf = (name) => pal[art.WINDOW_COLOR[name] ?? name] ?? "#ffd36b";
  let first = null;
  for (const item of WORLD.furniture) {
    if (item.type !== "window" || item.view !== "outside") continue;
    const width = item.w * T;
    const seed = D.windowSeed(item) % WINDOW_SEEDS;
    for (const t of D.traffic(width, seed, city.frame, Math.ceil(TRAFFIC_MS / D.AMBIENT_MS))) if (!first || t.start < first.t.start) first = { t, item };
  }
  if (!first) return null;
  const { t, item } = first;
  // Only across the window's clear glass: what stands in front of it hides the street there too.
  const [a, b] = clearOf(windowCover(item, theme), item.w * T).sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0] ?? [0, 0];
  const w = t.kind === "car" ? 2 : 1;
  const clamp = (x) => Math.max(a + 2, Math.min(b - 2 - w, x));
  const from = clamp(t.from);
  const to = clamp(t.to);
  if (from === to) return null;
  // The plugin's pass in ambient frames, in steps of PASS_MS (a plane's 8 s kept short: 4 s).
  const steps = Math.max(2, Math.round(Math.min(t.frames * D.AMBIENT_MS, 4000) / PASS_MS));
  return { id: `${t.kind}-${item.x}-${item.y}-${t.start}`, ox: item.x * T, y: item.y * T + t.y, from, to, w, steps, step: 0, at: now, color: colorOf(t.kind === "car" ? "carHead" : "planeRed") };
}

/** Where a passing car or plane is at its step. */
function passNode(p) {
  const x = Math.round(p.from + ((p.to - p.from) * p.step) / (p.steps - 1));
  return { id: p.id, kind: "city", x: p.ox + x, y: p.y, w: p.w, h: 1, fill: p.color, z: Z.glow + 2 };
}

/**
 * What of a window something tall in front of it covers (windows.ts windowCover):
 * [from, to) across the window, art px, from the pictures of the floor things
 * that reach up over its glass. Found once per window and theme.
 */
const covers = new Map();
export function windowCover(win, theme = "day") {
  const key = `${WORLD.hash}|${win.x},${win.y}|${typeof theme === "string" ? theme : theme?.id}`;
  if (covers.has(key)) return covers.get(key);
  const box = { x: win.x * T, y: win.y * T, w: win.w * T, h: T };
  const out = [];
  for (const item of WORLD.furniture) {
    if (WORLD.mounts[item.type] !== "floor" || item.type === "rug") continue;
    const p = repaint({ id: "cover", kind: "thing", item, state: {}, theme, x: 0, y: 0, w: 0, h: 0 });
    if (p.hidden || p.x >= box.x + box.w || p.x + p.w <= box.x || p.y >= box.y + box.h - 3 || p.y + p.h <= box.y) continue;
    out.push([Math.max(0, p.x - box.x), Math.min(box.w, p.x + p.w - box.x)]);
  }
  if (covers.size > 200) covers.clear();
  covers.set(key, out);
  return out;
}

/** The parts of [0, width) no range covers. */
export function clearOf(ranges, width) {
  const out = [];
  let at = 0;
  for (const [a, b] of [...ranges].sort((p, q) => p[0] - q[0])) {
    if (a > at) out.push([at, a]);
    at = Math.max(at, b);
  }
  if (at < width) out.push([at, width]);
  return out;
}

/** The last frame's still nodes and city, and what they were made for. */
const kept = { sig: null, still: [], lightsSig: null, lights: [], making: null, citySig: null, city: [] };

/** For tests: forget the clock and the city. */
export function resetNight() {
  ctx = { frame: null };
  Object.assign(kept, { sig: null, still: [], lightsSig: null, lights: [], making: null, citySig: null, city: [] });
  Object.assign(dark, { ready: new Set(), wanted: new Map(), writing: false });
  clock.phase = null;
  clock.at = -Infinity;
  city.frame = 0;
  city.at = null;
  city.last = null;
  city.pass = null;
}
