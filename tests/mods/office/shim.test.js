// The little of a browser Pixel Office's renderer gets (lib/shim.js), and the
// Orca plugin API it talks to (lib/orca.js).
import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { Canvas, host, resetHost } from "./stubs/host.mjs";

const { makeShim, HIDDEN_POLL_MS, STALL_MS } = await import("../../../defaults/mods/office/lib/shim.js");
const { makeOrca, STORE } = await import("../../../defaults/mods/office/lib/orca.js");

/** A shim on a fake clock: `turns(n)` runs its loop n times, the clock moving as it sleeps. */
function rig({ shown = true } = {}) {
  resetHost();
  const clock = { now: 1000, shown };
  const screen = Canvas.screen();
  screen.width = 1600;
  screen.height = 1000;
  const changed = [];
  const clicked = [];
  const files = { "map.json": '{"name":"Test"}' };
  const shim = makeShim({ screen, dpr: () => 2, shown: () => clock.shown, orca: {}, readFile: async (n) => files[n] ?? null, changed: () => changed.push(1), clicked: (k) => clicked.push(k), now: () => clock.now });
  const slept = [];
  // The loop stops by a throw from its sleep, so it can run again for the next turns.
  const PAUSE = new Error("pause");
  const cx = {
    sleep: async (ms) => {
      slept.push(ms);
      clock.now += ms;
      if (slept.length >= clock.limit) throw PAUSE;
    },
  };
  const turns = async (n) => {
    clock.limit = slept.length + n;
    await shim.run(cx).catch((e) => {
      if (e !== PAUSE) throw e;
    });
  };
  return { shim, clock, screen, changed, clicked, slept, turns, files };
}

test("the canvas: CSS size from device pixels, cursor changes told to the mod", () => {
  const { shim, changed } = rig();
  const c = shim.env.canvas;
  assert.equal(c.clientWidth, 800);
  assert.equal(c.clientHeight, 500);
  assert.deepEqual(c.getBoundingClientRect(), { left: 0, top: 0, x: 0, y: 0, width: 800, height: 500 });
  c.style.cursor = "pointer";
  assert.equal(shim.cursor, "pointer");
  assert.equal(changed.length, 1);
  c.style.cursor = "pointer";
  assert.equal(changed.length, 1, "the same cursor again is no change");
  assert.equal(shim.env.window.devicePixelRatio, 2);
  assert.ok(shim.env.document.createElement("canvas") instanceof Canvas);
  assert.throws(() => shim.env.document.createElement("div"), /no <div>/);
});

test("fetch reads the office's files by name; anything else is a 404", async () => {
  const { shim } = rig();
  const ok = await shim.env.fetch("office/map.json");
  assert.equal(ok.ok, true);
  assert.deepEqual(await ok.json(), { name: "Test" });
  const nested = await shim.env.fetch("./office/skins/index.json");
  assert.equal(nested.ok, false);
  assert.equal((await shim.env.fetch("https://example.com/x")).status, 404);
});

test("timers and animation frames run on one loop; a frame waits ~16 ms for the window", async () => {
  const { shim, turns, slept } = rig();
  const seen = [];
  shim.env.setTimeout(() => seen.push("timeout"), 50);
  const id = shim.env.setInterval(() => seen.push("tick"), 100);
  shim.env.requestAnimationFrame(() => seen.push("frame"));
  await turns(4);
  assert.deepEqual(seen.slice(0, 2), ["frame", "timeout"]);
  assert.equal(slept[0], 50, "after the frame: asleep until the timeout");
  // An animation: a frame asking for the next one; between them, one window turn.
  let frames = 0;
  const step = () => { frames += 1; if (frames < 3) shim.env.requestAnimationFrame(step); };
  shim.env.requestAnimationFrame(step);
  const before = slept.length;
  await turns(3);
  assert.equal(frames, 3);
  assert.deepEqual(slept.slice(before, before + 2), [16, 16]);
  await turns(3);
  assert.ok(seen.filter((s) => s === "tick").length >= 1);
  shim.env.clearInterval(id);
  // Something left to wait for, or the loop sleeps until poked (no clock here to move).
  shim.env.setTimeout(() => {}, 5000);
  const ticks = seen.length;
  await turns(1);
  assert.equal(seen.length, ticks, "a cleared interval stops");
});

test("hidden: frames wait, intervals slow to once a second, visibilitychange both ways", async () => {
  const { shim, clock, turns } = rig();
  const seen = [];
  shim.env.document.addEventListener("visibilitychange", () => seen.push(shim.env.document.visibilityState));
  let ticks = 0;
  shim.env.setInterval(() => (ticks += 1), 100);
  clock.shown = false;
  shim.env.requestAnimationFrame(() => seen.push("frame"));
  const t0 = clock.now;
  await turns(5);
  assert.deepEqual(seen, ["hidden"]);
  assert.ok(ticks <= Math.ceil((clock.now - t0) / HIDDEN_POLL_MS) + 1, `hidden ticks ${ticks} over ${clock.now - t0} ms`);
  clock.shown = true;
  await turns(2);
  assert.deepEqual(seen, ["hidden", "visible", "frame"], "shown again: the frame that waited runs");
});

test("a loop cut short (a turn past QuickJS's time budget ends its task) shows as stalled and runs again", async () => {
  const { shim, clock, turns } = rig();
  let ticks = 0;
  shim.env.setInterval(() => (ticks += 1), 100);
  assert.equal(shim.stalled(), false, "never run: nothing to restart");
  await turns(2);
  assert.equal(shim.stalled(), false, "asleep until its next turn");
  clock.now += STALL_MS + 1;
  assert.equal(shim.stalled(), true, "no turn long past its wake-up");
  const before = ticks;
  await turns(2);
  assert.equal(shim.stalled(), false);
  assert.ok(ticks > before, "the new loop runs the timers");
  shim.stop();
  clock.now += STALL_MS * 2;
  assert.equal(shim.stalled(), false, "stopped is not stalled");
});

test("a screen that turned not visible (a hidden block) is hidden to the plugin", async () => {
  const { shim, turns } = rig();
  host.screenVisible = false;
  await turns(1);
  assert.equal(shim.env.document.visibilityState, "hidden");
  host.screenVisible = true;
  shim.checkVisible();
  assert.equal(shim.env.document.visibilityState, "visible");
});

test("input reaches the canvas's listeners, keys the window's; resize calls the observers", () => {
  const { shim } = rig();
  const got = [];
  shim.env.canvas.addEventListener("pointerdown", (e) => got.push(["down", e.clientX]));
  shim.env.window.addEventListener("keydown", (e) => got.push(["key", e.key]));
  new shim.env.ResizeObserver(() => got.push(["resize"])).observe(shim.env.canvas);
  shim.input("pointerdown", { clientX: 12 });
  shim.key({ key: "f" });
  shim.resized();
  assert.deepEqual(got, [["down", 12], ["key", "f"], ["resize"]]);
});

test("previews: one canvas in memory per key and size, shown on a screen canvas; stop releases them", () => {
  const { shim } = rig();
  const a = shim.env.preview("look:bot:cto", 96, 52);
  assert.equal(shim.env.preview("look:bot:cto", 96, 52), a);
  const b = shim.env.preview("look:bot:cto", 48, 48);
  assert.notEqual(b, a);
  assert.equal(a.released, true, "the old size is let go");
  const p = shim.previews.get("look:bot:cto");
  assert.equal(p.screen.shown, true);
  shim.stop();
  assert.equal(b.released, true);
  assert.equal(p.screen.released, true);
  assert.equal(shim.previews.size, 0);
});

test("orca: requests answer from the latest update; events post only what changed", async () => {
  resetHost();
  const opened = [];
  const d = makeOrca({ shared: (k) => host.shared[k] ?? null, setShared: (k, v) => { host.shared[k] = v; }, open: (who) => { opened.push(who.key); return Boolean(who.address); }, now: () => 5 });
  const events = [];
  for (const name of ["office.desks", "office.extras", "office.mail"]) d.orca.plugin.on(name, (v) => events.push(name));
  const everyone = [{ key: "bot:cto", kind: "bot", name: "CTO", bot: "cto", address: "t1", status: "working", since: 1, kids: [] }, { key: "bot:cfo", kind: "bot", name: "CFO", bot: "cfo", address: null, status: null, kids: [] }];
  d.update({ everyone, agents: [], items: [], letters: [{ id: "m1", from: "t1", to: "owner", at: 1 }] });
  assert.deepEqual(events, ["office.desks", "office.extras", "office.mail"]);
  d.update({ everyone, agents: [], items: [], letters: undefined });
  assert.equal(events.length, 3, "nothing new: no events");
  d.update({ everyone, agents: [], items: [], letters: [{ id: "m1", from: "t1", to: "owner", at: 1 }] });
  assert.equal(events.length, 3, "the same letters read again (a new object from shared state): no event");
  const office = await d.orca.plugin.request("office.desks");
  assert.deepEqual(office.desks.map((x) => x.key), ["cto", "cfo"]);
  assert.equal((await d.orca.plugin.request("office.mail")).entries[0].from.key, "cto");
  assert.deepEqual(await d.orca.plugin.request("office.openBot", { key: "cto" }), { opened: true });
  assert.deepEqual(await d.orca.plugin.request("office.openBot", { key: "cfo" }), { opened: false, reason: "у него нет терминала" });
  assert.equal((await d.orca.plugin.request("office.openWorker", { id: "w:nobody" })).opened, false);
  assert.deepEqual(opened, ["bot:cto", "bot:cfo"]);
  assert.equal((await d.orca.plugin.request("office.chat", { key: "bot:cto" })).ok, false);
  await assert.rejects(d.orca.plugin.request("office.open"), /no office.open/);
});

test("orca storage: kept in one shared object; another copy's write is heard per key", async () => {
  resetHost();
  host.shared[STORE] = { theme: "loft" };
  const d = makeOrca({ shared: (k) => host.shared[k] ?? null, setShared: (k, v) => { host.shared[k] = v; } });
  assert.equal(await d.orca.storage.get("theme"), "loft");
  assert.equal(await d.orca.storage.get("pins"), null);
  await d.orca.storage.set("pins", { bots: { "bot:cto": "d3" } });
  assert.deepEqual(host.shared[STORE], { theme: "loft", pins: { bots: { "bot:cto": "d3" } } });
  const heard = [];
  d.orca.storage.onDidChange((c) => heard.push(c.key));
  d.storeChanged(host.shared[STORE]);
  assert.deepEqual(heard, [], "its own write isn't news");
  d.storeChanged({ theme: "day", pins: { bots: { "bot:cto": "d3" } } });
  assert.deepEqual(heard, ["theme"]);
  assert.equal(await d.orca.storage.get("theme"), "day");
  assert.deepEqual((await d.orca.storage.keys()).sort(), ["pins", "theme"]);
  await d.orca.storage.delete("pins");
  assert.deepEqual(host.shared[STORE], { theme: "day" });
});
