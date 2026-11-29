import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { LEGACY_KEYS, migrateLegacyKeys } from "../../../defaults/mods/limits/lib/migrate.js";

const { KEY_PREFS, KEY_STATE } = await import("../../../defaults/mods/limits/actions.js");

function store(initial) {
  const data = { ...initial };
  const writes = [];
  return { data, writes, read: (k) => data[k] ?? null, write: (k, v) => { writes.push(k); data[k] = v; } };
}

test("the state and prefs keys moved under quoterm.limits", () => {
  assert.equal(KEY_STATE, "quoterm.limits.state");
  assert.equal(KEY_PREFS, "quoterm.limits.prefs");
  assert.deepEqual(LEGACY_KEYS, { [KEY_STATE]: "usage-limits.state", [KEY_PREFS]: "usage-limits.prefs" });
});

test("the old mod's readings and choices are copied once, and the old keys stay", () => {
  const s = store({ "usage-limits.state": { claude: 1 }, "usage-limits.prefs": { hidden: ["codex"] } });
  migrateLegacyKeys(s.read, s.write);
  assert.deepEqual(s.data[KEY_STATE], { claude: 1 });
  assert.deepEqual(s.data[KEY_PREFS], { hidden: ["codex"] });
  assert.deepEqual(s.data["usage-limits.prefs"], { hidden: ["codex"] }, "the old mod keeps working");
  s.data["usage-limits.prefs"] = { hidden: ["agy"] };
  s.writes.length = 0;
  migrateLegacyKeys(s.read, s.write);
  assert.deepEqual(s.writes, [], "once ours exist, the old ones never overwrite them");
  assert.deepEqual(s.data[KEY_PREFS], { hidden: ["codex"] });
});

test("nothing to move: nothing is written", () => {
  const s = store({});
  migrateLegacyKeys(s.read, s.write);
  assert.deepEqual(s.writes, []);
});

test("only what is missing is moved", () => {
  const s = store({ [KEY_PREFS]: { showBars: false }, "usage-limits.prefs": { showBars: true }, "usage-limits.state": { codex: 2 } });
  migrateLegacyKeys(s.read, s.write);
  assert.deepEqual(s.writes, [KEY_STATE]);
  assert.deepEqual(s.data[KEY_PREFS], { showBars: false });
});

test("the mod moves the old keys when it starts", async () => {
  const { host, resetHost, fakeCx } = await import("./stubs/host.mjs");
  const { default: Limits } = await import("../../../defaults/mods/limits/main.js");
  resetHost();
  host.shared["usage-limits.prefs"] = { hidden: ["codex"], hiddenWindows: [] };
  new Limits().init({}, fakeCx());
  assert.deepEqual(host.shared[KEY_PREFS], { hidden: ["codex"], hiddenWindows: [] });
  assert.equal(host.sets[0][0], KEY_PREFS, "before anything else reads the prefs");
});
