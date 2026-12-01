// Walks for life and the animals, on the scene's one clock, in waves.
//
// A walk is the building's shortest way (path.js), cut into legs at its
// corners: each leg is one straight glide (a node's `glide`, eased natively),
// so nobody cuts through a wall. A glide makes the window paint every screen
// frame while it runs, and that is what costs: so walks don't start any
// time. Everyone who is due to go leaves together, in a short wave (WAVE_MS)
// once every WAVE_EVERY_MS; between waves the office stands still and is drawn
// only when something else changes. A leg that would run past its wave waits
// for the next one (a long leg is cut into pieces that fit), so a long walk is
// a few short strolls.
//
// Pure: no timers, nothing drawn. Every function takes `now`, so any copy of
// the office (the strip, the tab, the window) may move the same walk on.
import { findPath } from "../path.js";
import { FRAME_MIN_MS } from "../layers.js";
import { T } from "../world.js";

/** Between waves, never sooner than this between two looks (the CPU rule: one every 2–4 s). */
export const STEP_MIN_MS = 2000;
/** How often a wave of walks starts, and how long one lasts at most. */
export const WAVE_EVERY_MS = 45000;
export const WAVE_MS = 1500;

const into = (t) => ((t % WAVE_EVERY_MS) + WAVE_EVERY_MS) % WAVE_EVERY_MS;
/** Whether `t` is inside a wave. */
export const inWave = (t) => into(t) < WAVE_MS;
/** The start of the wave `t` is in, or of the next one. */
export const waveOf = (t) => (inWave(t) ? t - into(t) : t - into(t) + WAVE_EVERY_MS);
/** The first moment from `t` a walk may leave: `t` inside a wave, else the next wave's start. */
export const departure = (t) => (inWave(t) ? t : waveOf(t));

/** The corners of a tile path from `from` (excluded): where it turns, and its end. */
export function corners(path, from) {
  const out = [];
  for (let i = 0; i < path.length; i += 1) {
    const a = i ? path[i - 1] : from;
    const b = path[i];
    const c = path[i + 1];
    if (!c) out.push(b);
    else if (b.x - a.x !== c.x - b.x || b.y - a.y !== c.y - b.y) out.push(b);
  }
  return out;
}

/** How many tiles the shortest way from `from` to `to` takes, or Infinity. */
export function distance(from, to) {
  const p = findPath(from, to);
  return p ? p.length : Infinity;
}

/** A leg's glide: its tiles at `speed`, never under FRAME_MIN_MS nor over a wave. */
export const legMs = (tiles, speed) => Math.min(WAVE_MS, Math.max(FRAME_MIN_MS, Math.round((tiles / speed) * 1000)));

/** A leg's glide at `speed` exactly, as the plugin walks (no wave to fit in): its tiles in that time. */
export const paceMs = (tiles, speed) => Math.max(1, Math.round((tiles / speed) * 1000));

/** How often a walker's legs take turns: the plugin shows four frames a tile. Never quicker than this. */
export const STRIDE_MIN_MS = 80;
export const strideMs = (speed) => Math.max(STRIDE_MIN_MS, Math.round(1000 / (speed * 4)));

/**
 * The legs from `from` to `to` (tiles) at `speed` tiles a second: [{ x, y,
 * ms }] corner to corner, or null when there is no way. A leg longer than a
 * wave is cut into pieces that fit one.
 */
export function legsTo(from, to, speed, { whole = false } = {}) {
  const path = findPath(from, to);
  if (!path) return null;
  const out = [];
  // `whole`: a walk goes on to its end once it left (the animals, as the plugin's): legs are its corners, at its speed.
  const most = whole ? Infinity : Math.max(1, Math.floor((speed * WAVE_MS) / 1000));
  let at = from;
  for (const c of corners(path, from)) {
    const dx = Math.sign(c.x - at.x);
    const dy = Math.sign(c.y - at.y);
    let left = Math.abs(c.x - at.x) + Math.abs(c.y - at.y);
    while (left > 0) {
      const n = Math.min(most, left);
      at = { x: at.x + dx * n, y: at.y + dy * n };
      out.push({ x: at.x, y: at.y, ms: whole ? paceMs(n, speed) : legMs(n, speed) });
      left -= n;
    }
  }
  return out;
}

/**
 * When each leg starts: one after another from `start`, inside waves; a leg
 * that would run past its wave starts at the next wave. The legs, with `start`.
 */
export function timetable(legs, start, { whole = false } = {}) {
  let t = departure(start);
  return legs.map((l, i) => {
    // A whole walk leaves in a wave and goes on, leg after leg, to its end.
    if (!(whole && i > 0) && (!inWave(t) || into(t) + l.ms > WAVE_MS)) t = waveOf(t - into(t) + WAVE_EVERY_MS);
    const out = { ...l, start: t };
    t += l.ms;
    return out;
  });
}

/**
 * A walk under way: its legs (with `start`), the one shown (`i`, -1 while it
 * waits to leave), and when that one arrives (`at`). `advance(now)` shows the
 * next leg once the shown one is done and the next one's time has come; one
 * leg at a time, so a late redraw never skips a corner. `from`: where it left.
 */
export class Walk {
  constructor(legs, now, from = null, { whole = false } = {}) {
    this.whole = whole;
    this.legs = timetable(legs, now, { whole });
    this.from = from;
    this.i = -1;
    this.at = now;
    this.advance(now);
  }

  advance(now) {
    const next = this.legs[this.i + 1];
    if (next && now >= this.at && now >= next.start) {
      this.i += 1;
      this.at = now + next.ms;
    }
    return this;
  }

  /** Waiting for its wave: nothing shown yet. */
  get waiting() {
    return this.i < 0;
  }

  /** The leg shown now: the tile it goes to and how long the glide takes. */
  get leg() {
    return this.i >= 0 ? this.legs[this.i] : null;
  }

  /** Arrived: the last leg is shown and done. */
  done(now) {
    return this.i >= this.legs.length - 1 && now >= this.at;
  }

  /** Under way: a leg shown and the last one not yet over. */
  moving(now) {
    return this.i >= 0 && !this.done(now);
  }

  /** A glide is running now (between waves, a walk half done stands still). */
  gliding(now) {
    return this.i >= 0 && now < this.at;
  }

  /** Which way the shown leg goes. */
  facing() {
    const l = this.leg;
    const prev = this.i > 0 ? this.legs[this.i - 1] : this.from;
    if (!l || !prev) return null;
    if (l.x !== prev.x) return l.x > prev.x ? "right" : "left";
    return l.y > prev.y ? "down" : "up";
  }

  /** When something changes next: the next leg's start, or the arrival. */
  nextAt() {
    const next = this.legs[this.i + 1];
    return next ? Math.max(this.at, next.start) : this.at;
  }

  /** When it arrives, as planned. */
  get arrives() {
    const l = this.legs[this.legs.length - 1];
    return l.start + l.ms;
  }
}

/** A wave's walks may end a little after it (a redraw came late): this long still counts as the wave. */
export const WAVE_TAIL_MS = 1000;

/** How long until `at` from `now`: between waves at least STEP_MIN_MS; for a wave (its start, a
 *  corner, an arrival, up to WAVE_TAIL_MS after it), at least FRAME_MIN_MS. Null when never. */
export function waitFor(at, now, underway = false) {
  if (!Number.isFinite(at)) return null;
  // A walk under way turns its corners on time, wave or not.
  const wave = underway || inWave(at) || inWave(at - WAVE_TAIL_MS);
  return Math.max(wave ? FRAME_MIN_MS : STEP_MIN_MS, Math.ceil(at - now));
}

/** A small seeded random (mulberry32, as Pixel Office's), so a test can replay a day. */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The tile a figure's spot stands on (its feet). */
export const tileOf = (s) => ({ x: s.tx ?? Math.floor((s.x + s.w / 2) / T), y: s.ty ?? Math.floor((s.y + s.h - 1) / T) });

export const tkey = (p) => `${p.x},${p.y}`;
