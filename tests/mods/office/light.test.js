// A room's light fading in or out builds the light map in a few steps, not on
// every frame: each build is some 100 ms of Quoterm's JavaScript.
import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";

const { shadeOf, FADE_STEPS } = await import("../../../defaults/mods/office/plugin/office.js");

/** The keys the light map is built for over a fade at the plugin's ~12 frames a second. */
function fade(from, to, ms = 700, frame = 83) {
  const keys = [];
  const targets = new Map([["kitchen", to], ["corridor", 0.45]]);
  for (let t = 0; t <= ms + frame; t += frame) {
    const p = Math.min(1, t / ms);
    const levels = new Map([["kitchen", from + (to - from) * p], ["corridor", 0.45]]);
    const shade = shadeOf(levels, targets);
    if (keys.at(-1)?.key !== shade.key) keys.push(shade);
  }
  return keys;
}

test("a room fading in or out builds the light map a few times, then lands exactly", () => {
  for (const [from, to] of [[0, 1], [1, 0]]) {
    const builds = fade(from, to);
    // The start, then at most FADE_STEPS more (the plugin's 64 steps: one per frame, nine).
    assert.ok(builds.length <= FADE_STEPS + 1, `${from}→${to}: ${builds.length} builds`);
    assert.ok(builds.length >= 3, `${from}→${to} still fades: ${builds.length} builds`);
    const last = builds.at(-1).levels;
    assert.equal(last.get("kitchen"), to);
    // A room at its target keeps its level, steps or not.
    for (const b of builds) assert.equal(b.levels.get("corridor"), 0.45);
  }
});
