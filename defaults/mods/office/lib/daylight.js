// Day and night from the person's real clock, after Pixel Office's
// editor/daylight.ts and engine/lights.ts: the phase (morning, day, evening,
// night), how dark each room is (a room with someone in it has its light
// on, an empty one is dark, the hall dim), which lamps shine and how far,
// which screens glow, and the city behind the windows. Pure: lib/scene/ext/
// night.js turns it into nodes. Quoterm has no multiply blending, so the
// night is a tone laid over each room (darker where nobody is) and a lamp's
// light a soft glow over it, cut to its room (walls stop it).
import { T, WORLD, rect, roomAt } from "./scene/world.js";
import { light } from "./scene/art.js";

/** 06:00–09:59 morning, 10:00–16:59 day, 17:00–21:59 evening, 22:00–05:59 night. */
export function phaseAt(hour) {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (h >= 6 && h < 10) return "morning";
  if (h >= 10 && h < 17) return "day";
  if (h >= 17 && h < 22) return "evening";
  return "night";
}

/**
 * What each phase looks like: `tint` laid over the whole building (morning
 * only), `lamps` whether lights shine, and from the evening on the tone of a
 * room with its light off (`dark`) and on (`lit`): a colour and how much of
 * it covers. The plugin multiplies by #9a8cb4 / #2e3268; these are the same
 * dark laid on top.
 */
export const PHASES = {
  morning: { label: "утро", tint: { color: "#ffb36b", alpha: 0.06 }, lamps: false },
  day: { label: "день", tint: null, lamps: false },
  evening: { label: "вечер", tint: null, lamps: true, dark: { color: "#231a4a", alpha: 0.42 }, lit: { color: "#2a1a3a", alpha: 0.1 } },
  night: { label: "ночь", tint: null, lamps: true, dark: { color: "#070a24", alpha: 0.66 }, lit: { color: "#141030", alpha: 0.18 } },
};

/** How long a room takes to switch its light on or off (a native fade). */
export const ROOM_FADE_MS = 700;
/** The corridor's light: dim and even, whoever is there. */
export const CORRIDOR_LEVEL = 0.45;
/** The clock is looked at this often: a phase changes at most once a minute. */
export const CLOCK_MS = 60_000;

/** The phase now, looked at no more than once a minute (the same object until it changes). */
export class Daylight {
  constructor() {
    this.phase = null;
    this.at = -Infinity;
  }
  /** The phase at `now` (`hour` its local hour); true in `.changed` when it just changed. */
  check(now, hour) {
    this.changed = false;
    if (this.phase && now - this.at < CLOCK_MS && now >= this.at) return this.phase;
    this.at = now;
    const next = phaseAt(hour);
    this.changed = this.phase !== null && next !== this.phase;
    this.phase = next;
    return next;
  }
}

/** A room's tone at a light level 0..1 (0 off, 1 on): the colour and how much covers. */
export function roomTone(look, level) {
  if (!look.lamps) return null;
  const a = look.dark.alpha + (look.lit.alpha - look.dark.alpha) * level;
  return { color: level >= 0.5 ? look.lit.color : look.dark.color, alpha: Math.round(a * 1000) / 1000 };
}

/** Rooms someone is in now: a spot's room (people.js), or the room under it. */
export function occupiedRooms(spots) {
  const out = new Set();
  for (const s of spots?.values?.() ?? []) {
    if (s.room) out.add(s.room);
    else {
      const r = roomAt(Math.floor((s.x + (s.w ?? 16) / 2) / T), Math.floor((s.y + (s.h ?? 26) - 1) / T));
      if (r) out.add(r.id);
    }
  }
  return out;
}

/** Each room's light: on (1) with someone in it, off (0) without, the corridor dim. */
export function roomLevels(occupied) {
  return new Map((WORLD?.rooms ?? []).map((r) => [r.id, r.kind === "corridor" ? CORRIDOR_LEVEL : occupied.has(r.id) ? 1 : 0]));
}

/**
 * The tiles a room covers (its walls too: the room that drew them), as a few
 * boxes in art px: runs of a row, the same runs on rows below merged. Made
 * once per room. Rooms share walls; this gives each wall tile to one room,
 * so the night never darkens a wall twice.
 */
const boxes = new Map();
export function roomBoxes(roomId) {
  if (!WORLD) return [];
  const key = `${WORLD.hash}|${roomId}`;
  if (boxes.has(key)) return boxes.get(key);
  const out = [];
  let open = [];
  for (let y = 0; y < WORLD.height; y += 1) {
    const runs = [];
    for (let x = 0; x < WORLD.width; x += 1) {
      if (WORLD.roomAt[y * WORLD.width + x] !== roomId) continue;
      const last = runs[runs.length - 1];
      if (last && last.x + last.w === x) last.w += 1;
      else runs.push({ x, w: 1 });
    }
    const next = [];
    for (const r of runs) {
      const o = open.find((b) => b.x === r.x && b.w === r.w && b.y + b.h === y);
      if (o) {
        o.h += 1;
        next.push(o);
      } else {
        const b = { x: r.x, y, w: r.w, h: 1 };
        out.push(b);
        next.push(b);
      }
    }
    open = next;
  }
  const px = out.map((b) => ({ x: b.x * T, y: b.y * T, w: b.w * T, h: b.h * T }));
  if (boxes.size > 200) boxes.clear();
  boxes.set(key, px);
  return px;
}

// ---- lights

/** The farthest a light reaches: four tiles. */
export const ACCENT_MAX = 4 * T;
/** Lights the person may switch off in «Оформление». */
export const SWITCHABLE = new Set(["floor-lamp", "wall-lamp", "desk-lamp", "candles", "garland", "neon-sign", "night-light"]);

/** Work on a screen by role: logs for tech, charts for sales and money, a chat for an assistant, else code. */
export const SCREEN_LIGHT = { code: "#8fd0ff", logs: "#7dffa0", chart: "#a8ffb0", chat: "#ffc6e8", "saver-logo": "#9fb4ff", "saver-stars": "#c8d4ff" };
export function workScreen(role = "") {
  const r = String(role).toLowerCase();
  if (/cto|tech|dev|eng|sre|ops|server/.test(r)) return "logs";
  if (/cso|sales|cmo|market|cfo|fin/.test(r)) return "chart";
  if (/assist|secret|ассист/.test(r)) return "chat";
  return "code";
}

/** One piece of furniture's key, as «Оформление» stores it. */
export const itemKey = (item) => `${item.room}:${item.type}:${item.x},${item.y}`;

/**
 * Every light shining now (empty by day): `{ key, x, y, radius, color,
 * strength, room }` in art px. `off`: lamps switched off (item keys);
 * `using`: appliances in use (item keys); `screens`: desk id → screen kind;
 * `look(item)`: the item's chosen look `{ variant?, light? }` or null.
 */
export function collectLights({ on, off = new Set(), using = new Set(), screens = new Map(), look = () => null }) {
  if (!on || !WORLD) return [];
  const out = [];
  for (const item of WORLD.furniture) {
    // How it shines: Pixel Office's LIGHT_SPECS and VARIANT_LIGHT, 1:1 (art/palette.js).
    if (!light(item.type)) continue;
    const key = itemKey(item);
    const l = look(item);
    const variant = l?.variant ?? item.variant ?? "";
    const s = light(item.type, variant);
    if (s.when === "use" && !using.has(key)) continue;
    if (s.when === "night" && off.has(key)) continue;
    const color = /^#[0-9a-f]{6}$/i.test(l?.light?.color ?? "") ? l.light.color : s.color;
    const radius = Math.min(ACCENT_MAX, typeof l?.light?.radius === "number" ? Math.max(4, l.light.radius) : s.radius);
    const ox = item.x * T;
    const oy = item.y * T;
    if (item.type === "garland") {
      const rainbow = ["#ff7a7a", "#ffd36b", "#7dff9a", "#7ac8ff", "#d9a0ff"];
      for (let i = 0; i < item.w; i += 1) {
        out.push({ key: `${key}#${i}`, x: ox + i * T + s.dx, y: oy + s.dy, radius, color: variant === "rainbow" && !l?.light?.color ? rainbow[i % rainbow.length] : color, strength: s.strength, room: item.room });
      }
      continue;
    }
    out.push({ key, x: ox + s.dx, y: oy + s.dy, radius, color, strength: s.strength, room: item.room });
  }
  for (const desk of WORLD.desks) {
    const kind = screens.get(desk.id);
    if (!kind || kind === "off") continue;
    const saver = kind.startsWith("saver");
    out.push({ key: `screen:${desk.id}`, x: desk.x * T + T, y: desk.facing === "up" ? desk.y * T - 2 : desk.y * T - 4, radius: saver ? 12 : 26, color: SCREEN_LIGHT[kind] ?? SCREEN_LIGHT.code, strength: saver ? 0.3 : 0.6, room: desk.room });
  }
  return out;
}

/**
 * What each desk's screen shows: work while someone works there (`spots`:
 * key → spot with `desk`), a screensaver while its bot is away (`desks`: key
 * → desk id, `people`: who is away), off when nobody's.
 */
export function screensOf({ people = [], spots = new Map(), desks = new Map() }) {
  const out = new Map();
  for (const p of people) {
    const s = spots.get(p.key);
    if (s?.zone === "desk" && s.desk) out.set(s.desk, workScreen(p.role ?? p.name));
  }
  for (const p of people) {
    if (p.kind !== "bot" || p.zone !== "away") continue;
    const d = desks.get?.(p.key);
    if (!d || out.has(d)) continue;
    let h = 0;
    for (const ch of p.key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    out.set(d, h % 2 ? "saver-stars" : "saver-logo");
  }
  return out;
}

/** The room a light is cut to (art px): its room's box, so walls stop it. */
export function lightClip(light) {
  const r = WORLD?.rooms.find((x) => x.id === light.room);
  return r ? rect(r) : null;
}

// ---- the dark, lifted where light falls

/** How much of the dark a light takes away from its middle out (the plugin's (1 − r)^1.3 falloff). */
const FALLOFF = [[0, 1], [0.2, 0.75], [0.4, 0.51], [0.6, 0.3], [0.8, 0.12], [1, 0]];
/** A light's own colour over what it lights: a faint warmth on the floor, not a haze in the air. */
export const TINT = 0.1;

const num = (v) => String(Math.round(v * 100) / 100);

/**
 * A room's dark as one picture (SVG text): the room's tiles (`boxes`, art px;
 * the walls it drew too) in `color`, with each of its `lights` taking the
 * dark away round it, as the plugin's light map lifts the night off the
 * scene instead of painting light on top: under a lamp the floor, the walls
 * and the furniture keep their own colours. Cut to the room's own tiles, so
 * its walls stop the light. The dark's strength is the node's opacity (it
 * fades natively when the room's light goes on or off); lights are
 * `{ x, y, radius, strength, color }`.
 */
export function darkSvg({ boxes, color, lights = [] }) {
  if (!boxes.length) return null;
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  const w = x1 - x0;
  const h = y1 - y0;
  const grads = [];
  const holes = [];
  const tints = [];
  lights.forEach((l, i) => {
    const at = `cx="${num(l.x)}" cy="${num(l.y)}" r="${num(l.radius)}" gradientUnits="userSpaceOnUse"`;
    grads.push(`<radialGradient id="h${i}" ${at}>${FALLOFF.map(([o, a]) => `<stop offset="${o}" stop-color="#000" stop-opacity="${num(a * Math.min(1, l.strength))}"/>`).join("")}</radialGradient>`);
    grads.push(`<radialGradient id="t${i}" ${at}>${FALLOFF.map(([o, a]) => `<stop offset="${o}" stop-color="${l.color}" stop-opacity="${num(a * Math.min(1, l.strength) * TINT)}"/>`).join("")}</radialGradient>`);
    holes.push(`<circle cx="${num(l.x)}" cy="${num(l.y)}" r="${num(l.radius)}" fill="url(#h${i})"/>`);
    tints.push(`<circle cx="${num(l.x)}" cy="${num(l.y)}" r="${num(l.radius)}" fill="url(#t${i})"/>`);
  });
  const clip = boxes.map((b) => `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x0} ${y0} ${w} ${h}" preserveAspectRatio="none">`
    + `<defs><clipPath id="c">${clip}</clipPath>${grads.join("")}`
    + `<mask id="m" maskUnits="userSpaceOnUse" x="${x0}" y="${y0}" width="${w}" height="${h}"><rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="#fff"/>${holes.join("")}</mask></defs>`
    + `<g clip-path="url(#c)"><rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="${color}" mask="url(#m)"/>${tints.join("")}</g></svg>\n`;
}

/** A steady short hash of a text (a file name for a picture). */
export function textHash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

// ---- the city behind the windows

function hash(...values) {
  let h = 2166136261;
  for (const v of values) {
    h ^= v;
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** The plugin's ambient frame: 5 a second. The city is sampled from it at each of our steps. */
export const AMBIENT_MS = 200;

/** The hash the plugin's windowOps toggles the city's lights with (windows.ts `hash`). */
export const cityHash = (...values) => hash(...values);

/** A window's seed, from where it hangs (neighbours differ); art draws one of four views by it. */
export const windowSeed = (item) => hash(item.x, item.y, 977) % 100000;

/**
 * A car or a plane crossing a window during [frame, frame + span) ambient
 * frames, or null: `{ kind, from, to (x in the window), y, start (frame),
 * frames }`. Every 25–60 s a car along the street, every 1–3 min a plane.
 */
export function traffic(width, seed, frame, span) {
  const out = [];
  const carCycle = 125 + (hash(seed, 9) % 175);
  const carLen = 12;
  const planeCycle = 300 + (hash(seed, 12) % 600);
  const planeLen = 40;
  for (let f = frame; f < frame + span; f += 1) {
    if ((f + (hash(seed, 10) % carCycle)) % carCycle === 0) {
      const right = hash(seed, 11) % 2 === 0;
      out.push({ kind: "car", from: right ? 3 : width - 4, to: right ? width - 4 : 3, y: 12, start: f, frames: carLen });
    }
    if ((f + (hash(seed, 13) % planeCycle)) % planeCycle === 0) {
      out.push({ kind: "plane", from: 2, to: width - 3, y: 5 + (hash(seed, 14) % 2), start: f, frames: planeLen });
    }
  }
  return out;
}
