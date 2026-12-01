// The building (lib/scene): the map as data, walks, the camera, the strip's
// row of rooms, who sits where, how extensions plug in, and what a frame
// draws and costs (nothing scheduled while hidden; one redraw per step).
import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { calls, fakeCx, host, nodeOf, resetHost, settle, renderReady } from "./stubs/host.mjs";

const W = await import("../../../defaults/mods/office/lib/scene/world.js");
const { readFileSync } = await import("node:fs");
const BUILTIN_MAP = JSON.parse(readFileSync(new URL("../../../defaults/mods/office/packs/map.json", import.meta.url), "utf8"));
// The plugin's own map, as the office reads it when the person has none.
W.useMap(BUILTIN_MAP);
const { findPath, nearestFree } = await import("../../../defaults/mods/office/lib/scene/path.js");
const C = await import("../../../defaults/mods/office/lib/scene/camera.js");
const { stripLayout, cellAt } = await import("../../../defaults/mods/office/lib/scene/strip.js");
const { assignDesks, placePeople } = await import("../../../defaults/mods/office/lib/scene/people.js");
const L = await import("../../../defaults/mods/office/lib/scene/layers.js");
const { buildingNodes } = await import("../../../defaults/mods/office/lib/scene/building.js");
const { Scene } = await import("../../../defaults/mods/office/lib/scene/index.js");

const person = (key, extra = {}) => ({ key, kind: "agent", name: key, bot: null, zone: "desk", look: 0, kids: [], needs: null, ...extra });
const bot = (id, extra = {}) => person(`bot:${id}`, { kind: "bot", bot: id, name: id, ...extra });

test("the map: Pixel Office's building, its rooms, desks and spots", () => {
  assert.equal(W.WORLD.width, 56);
  assert.equal(W.WORLD.height, 38);
  assert.deepEqual(W.SIZE, { width: 56 * 16, height: 38 * 16 });
  const kinds = new Set(W.WORLD.rooms.map((r) => r.kind));
  for (const k of ["owner", "reception", "clevel", "team", "lounge", "corridor"]) assert.ok(kinds.has(k), k);
  assert.equal(W.WORLD.desks.length, 33);
  assert.equal(W.tileAt(0, 0), "wall");
  assert.equal(W.tileAt(6, 8), "door");
  assert.equal(W.tileAt(-1, 0), "void");
  assert.deepEqual(W.WORLD.strip.slice(0, 3), ["ceo", "reception", "mini"], "the person's office and the reception first, without a strip in map.json");
  assert.equal(W.roomAt(5, 4).id, "ceo");
  assert.equal(W.roomAt(40, 25).id, "lounge");
  assert.equal(W.roomAtPx(5 * 16 + 3, 4 * 16 + 3).id, "ceo");
  assert.ok(W.seats("lounge").length > 0, "the lounge has sofas");
});

test("walks: a desk's chair is reachable from the owner's door; walls and furniture are not", () => {
  const door = W.WORLD.doors.find((d) => d.owner);
  for (const d of W.WORLD.desks) assert.ok(findPath({ x: door.x, y: door.y + 1 }, d.seat), d.id);
  assert.equal(findPath({ x: 5, y: 9 }, { x: 0, y: 0 }), null, "not into a wall");
  const p = findPath({ x: 5, y: 9 }, { x: 5, y: 15 });
  for (let i = 1; i < p.length; i += 1) assert.equal(Math.abs(p[i].x - p[i - 1].x) + Math.abs(p[i].y - p[i - 1].y), 1, "one tile a step");
  const free = nearestFree({ x: 5, y: 9 }, new Set(["5,9"]));
  assert.ok(free && `${free.x},${free.y}` !== "5,9" && W.walkable(free.x, free.y));
});

test("camera: fits the building, zooms at the pointer, pans within the margin", () => {
  const view = { width: 900, height: 600 };
  const fit = C.fitCamera(view, W.SIZE);
  assert.equal(fit.zoom, 0.5);
  assert.deepEqual([fit.x, fit.y], [W.SIZE.width / 2, W.SIZE.height / 2]);
  const z = C.zoomAt(fit, 2, 300, 200, view, W.SIZE);
  const before = C.screenToWorld(fit, view, 300, 200);
  const after = C.screenToWorld(z, view, 300, 200);
  assert.equal(z.zoom, 2);
  assert.ok(Math.abs(before.x - after.x) < 1 && Math.abs(before.y - after.y) < 1, "the point under the pointer stays");
  const far = C.panBy(z, -100000, -100000, view, W.SIZE);
  const r = C.visibleRect(far, view);
  assert.ok(r.x + r.w <= W.SIZE.width + C.MARGIN + 1, "no further than the margin");
  assert.equal(C.clampZoom(100), 8);
  assert.equal(C.stepZoom(1, -1), 0.5);
});

test("camera input: wheel notches zoom, Shift pans, a drag pans and isn't a click, F fits", () => {
  const view = { width: 900, height: 600 };
  const input = new C.CameraInput();
  const cam = { x: 400, y: 300, zoom: 2 };
  // GPUI's delta: positive is the wheel turned up (away), which brings the building closer.
  assert.equal(input.wheel(cam, { delta: { x: 0, y: 20 }, local_position: { x: 450, y: 300 } }, view, W.SIZE), null, "a small touchpad move is not a step yet");
  assert.equal(input.wheel(cam, { delta: { x: 0, y: 50 }, local_position: { x: 450, y: 300 } }, view, W.SIZE).zoom, 2.5);
  assert.equal(input.wheel(cam, { delta: { x: 0, y: -70 }, local_position: { x: 450, y: 300 } }, view, W.SIZE).zoom, 1.5);
  const panned = input.wheel(cam, { delta: { x: 0, y: 40 }, modifiers: { shift: true }, local_position: { x: 0, y: 0 } }, view, W.SIZE);
  assert.equal(panned.zoom, 2);
  assert.ok(panned.x < cam.x);
  input.down({ position: { x: 100, y: 100 } });
  assert.equal(input.move(cam, { position: { x: 101, y: 101 }, pressed_button: "left" }, view, W.SIZE), null, "a wobble is still a click");
  const dragged = input.move(cam, { position: { x: 160, y: 100 }, pressed_button: "left" }, view, W.SIZE);
  assert.equal(dragged.x, cam.x - 30);
  assert.equal(input.up(), true);
  assert.deepEqual(input.key(cam, "f", view, W.SIZE), C.fitCamera(view, W.SIZE));
  assert.equal(input.key(cam, "q", view, W.SIZE), null);
});

const V = await import("../../../defaults/mods/office/lib/scene/view.js");
const callOf = (node, name) => node.calls.find(([k]) => k === name)?.[1]?.[0];
const edges = (el) => {
  const n = nodeOf(el);
  const left = callOf(n, "left");
  const top = callOf(n, "top");
  return { left, top, right: left + callOf(n, "w"), bottom: top + callOf(n, "h"), path: n.args[0] };
};

test("zoom: every step is a half, so an art px is a whole number of a Retina screen's pixels; F and an old camera land on one", () => {
  for (const z of C.ZOOMS) assert.ok(Number.isInteger(z * 2) || z === 0.25, `${z}: halves (0.25, the farthest, four art px a device px pair)`);
  assert.ok(C.ZOOMS.includes(1) && C.ZOOMS.includes(2) && C.ZOOMS.at(-1) === 8);
  for (const view of [{ width: 900, height: 600 }, { width: 1250, height: 780 }, { width: 2400, height: 1500 }, { width: 380, height: 700 }]) {
    assert.ok(C.ZOOMS.includes(C.fitCamera(view, W.SIZE).zoom), `fit ${view.width}×${view.height}`);
  }
  // A camera saved by an earlier version (0.75, 1.25, 0.6) comes back on a step.
  for (const old of [0.33, 0.4, 0.6, 0.75, 1.25]) assert.ok(C.ZOOMS.includes(C.clampCamera({ x: 100, y: 100, zoom: old }, { width: 900, height: 600 }, W.SIZE).zoom), `${old}`);
});

test("zoom at the app's zoom (k, often 1.2): steps, F, the origin and edges are halves of the window's px", () => {
  for (const k of [1, 1.2, 1.5]) {
    const view = { width: 1250 / k, height: 780 / k };
    let cam = C.fitCamera(view, W.SIZE, k);
    const input = new C.CameraInput();
    for (let i = 0; i < 6; i += 1) {
      assert.ok(C.ZOOMS.some((z) => Math.abs(z - cam.zoom * k) < 1e-9), `k ${k}: ${cam.zoom} × ${k} is a step`);
      const o = C.origin(cam, view);
      assert.ok(Math.abs(o.x * k - Math.round(o.x * k)) < 1e-9, `k ${k}: the origin on a whole window px`);
      const opts = { ox: o.x, oy: o.y, s: cam.zoom, prefix: "t", now: 0, live: false, on: {}, k };
      const a = edges(V.element({ id: "a", kind: "thing", x: 17, y: 3, w: 16, h: 5, fill: "#000" }, opts));
      const b = edges(V.element({ id: "b", kind: "thing", x: 33, y: 8, w: 16, h: 1, fill: "#000" }, opts));
      assert.ok(Math.abs(a.right - b.left) < 1e-9, "neighbours meet");
      for (const v of [a.left, a.right, b.right]) assert.ok(Math.abs(v * k * 2 - Math.round(v * k * 2)) < 1e-6, `k ${k}: on half a window px: ${v}`);
      cam = input.key(cam, "+", view, W.SIZE);
    }
    // A camera saved at another app zoom comes back on a step of this one.
    const back = C.clampCamera({ x: 100, y: 100, zoom: 2, k }, view, W.SIZE);
    assert.ok(C.ZOOMS.some((z) => Math.abs(z - back.zoom * k) < 1e-9));
  }
});

test("zoom at the pointer: a series of steps keeps what was pointed at, by the building's edge too", () => {
  const view = { width: 900, height: 600 };
  const input = new C.CameraInput();
  let cam = C.fitCamera(view, W.SIZE);
  // By the building's right edge: the first steps are held by the bounds (the camera can't go further).
  const o = C.origin(cam, view);
  const at = { x: o.x + (W.SIZE.width - 40) * cam.zoom, y: 300 };
  const pointed = C.screenToWorld(cam, view, at.x, at.y);
  for (let i = 0; i < 6; i += 1) cam = input.wheel(cam, { delta: { x: 0, y: 60 }, local_position: at }, view, W.SIZE) ?? cam;
  assert.ok(cam.zoom >= 4, `closer: ${cam.zoom}`);
  const now = C.screenToWorld(cam, view, at.x, at.y);
  assert.ok(Math.abs(now.x - pointed.x) < 1 && Math.abs(now.y - pointed.y) < 1, `the point pointed at is under the pointer again: ${JSON.stringify([pointed, now])}`);
  // The pointer moved: a new series reads the point under it.
  const other = { x: 450, y: 300 };
  const under = C.screenToWorld(cam, view, other.x, other.y);
  const next = input.wheel(cam, { delta: { x: 0, y: 60 }, local_position: other }, view, W.SIZE);
  const after = C.screenToWorld(next, view, other.x, other.y);
  assert.ok(Math.abs(after.x - under.x) < 1 && Math.abs(after.y - under.y) < 1, "a new series: from the new point");
});

test("edges: neighbours meet at every zoom, on half a px, never a pixel apart or over each other", () => {
  for (const s of [...C.ZOOMS, 1.37]) {
    for (const ox of [0, 7, -13]) {
      const opts = { ox, oy: ox, s, prefix: "t", now: 0, live: false, on: {} };
      const a = edges(V.element({ id: "a", kind: "thing", x: 1, y: 3, w: 1, h: 5, fill: "#000" }, opts));
      const b = edges(V.element({ id: "b", kind: "thing", x: 2, y: 8, w: 3, h: 1, fill: "#000" }, opts));
      assert.equal(a.right, b.left, `zoom ${s}: side by side`);
      assert.equal(a.bottom, b.top, `zoom ${s}: one under the other`);
      for (const v of [a.left, a.top, a.right, b.right]) assert.ok(Number.isInteger(v * 2), `on half a px: ${v}`);
      if (Number.isInteger(s * 2)) assert.equal(a.left, ox + 1 * s, "exactly where its art px lands");
    }
  }
});

test("zoom: a room's picture is drawn whole as pixel art (sharp at any zoom), off screen not at all", async () => {
  resetHost();
  const rooms = await import("../../../defaults/mods/office/lib/scene/rooms.js");
  rooms.resetRooms();
  let pic = rooms.picture("floor", "wood", "day");
  for (let i = 0; i < 50 && !pic; i += 1) {
    await new Promise((r) => setTimeout(r, 10));
    pic = rooms.picture("floor", "wood", "day");
  }
  assert.ok(pic, "the patch is made");
  const P = rooms.PATCH * W.T;
  for (const s of [0.5, 1, 2, 3, 8]) {
    const els = V.picture(pic, P, 0, P, P, s, { x: 0, y: 0, w: 1000, h: 1000 }, "f1");
    assert.equal(els.length, 1, `zoom ${s}: one picture, never pieces`);
    const n = nodeOf(els[0]);
    assert.equal(n.args[0], pic);
    assert.ok(n.calls.some(([k]) => k === "pixelated"), `zoom ${s}: drawn as pixel art`);
    assert.equal(callOf(n, "id"), "f1", "its own id: while a new one loads it keeps the last");
    const e = edges(els[0]);
    assert.equal(e.left, P * s);
    assert.equal(e.right - e.left, P * s, "at the zoom, edge to edge");
  }
  assert.deepEqual(V.picture(pic, 0, 0, P, P, 4, { x: 500, y: 500, w: 10, h: 10 }, "f2"), [], "off screen: not drawn");
  // A sprite picture is pixel art too.
  const sprite = nodeOf(V.element({ id: "s", kind: "thing", x: 0, y: 0, w: 16, h: 16, sprite: "x" }, { ox: 0, oy: 0, s: 4, prefix: "t", now: 0, live: false, on: {} }));
  const images = [];
  const walk = (x) => { if (!x || typeof x !== "object") return; if (x.kind === "image") images.push(x); for (const a of x.args ?? []) walk(a); for (const [, a] of x.calls ?? []) for (const v of a.flat()) walk(v); };
  walk(sprite);
  assert.ok(images.length === 1 && images[0].calls.some(([k]) => k === "pixelated"));
});

test("the strip: rooms side by side in map.json's order, tall ones cut into bands, empty bands left out", () => {
  const s = stripLayout({ height: 120, zoom: 1 });
  assert.equal(s.cells[0].room, "ceo");
  const order = [...new Set(s.cells.map((c) => c.room))];
  assert.deepEqual(order, W.WORLD.strip.filter((id) => order.includes(id)));
  for (const c of s.cells) {
    assert.ok(c.h <= 120, `${c.id} fits the strip`);
    assert.equal(c.w, c.src.w);
  }
  for (let i = 1; i < s.cells.length; i += 1) assert.ok(s.cells[i].x >= s.cells[i - 1].x + s.cells[i - 1].w, "no overlap");
  assert.ok(s.cells.filter((c) => c.room === "teams").length > 1, "the open space is in bands");
  // A band with nothing in it goes; someone standing there brings it back.
  const tall = W.room("teams");
  const all = stripLayout({ height: 120, zoom: 1, busy: () => true }).cells.filter((c) => c.room === "teams").length;
  const bands = Math.ceil((tall.h * 16 - 16) / (120 - 16));
  assert.ok(all <= bands + 1);
  const hit = cellAt(s, 6 * 16, 4 * 16);
  assert.equal(hit.room, "ceo");
  const zoomed = stripLayout({ height: 120, zoom: 1.5 });
  assert.ok(zoomed.cells.length >= s.cells.length, "closer: more bands");
});

test("desks: bots in offices, agents in the open space, everyone keeps theirs, a pin wins", () => {
  const everyone = [bot("cto"), bot("qa"), person("t1"), person("t2")];
  const d = assignDesks(everyone);
  const room = (key) => W.WORLD.desks.find((x) => x.id === d.get(key)).room;
  assert.ok(["clevel", "specialists"].includes(W.room(room("bot:cto")).kind));
  assert.equal(W.room(room("t1")).kind, "team");
  assert.equal(new Set(d.values()).size, 4, "one desk each");
  const again = assignDesks([person("t0"), ...everyone], d);
  for (const [k, v] of d) assert.equal(again.get(k), v, `${k} keeps its desk`);
  const pinned = assignDesks(everyone, d, { "bot:cto": "office-3.desk" });
  assert.equal(pinned.get("bot:cto"), "office-3.desk", "a pin wins");
  // Pixel Office's rule: a "[QA] …" bot takes the desk of the room kept for its role (map.json forRole).
  const qaDesk = W.WORLD.desks.find((x) => x.role === "QA");
  assert.ok(qaDesk, "the built-in map keeps a room for QA");
  assert.equal(assignDesks([bot("vera", { role: "QA" }), bot("cto")]).get("bot:vera"), qaDesk.id);
  assert.notEqual(assignDesks([bot("cto")]).get("bot:cto"), qaDesk.id, "no one else takes it");
  assert.equal(assignDesks(everyone, d, { "bot:cto": "d3" }).get("bot:cto"), d.get("bot:cto"), "a pin of the other view is left alone");
});

test("spots: at the desk typing, in the queue at the owner's door, resting on the lounge's sofas, away nowhere", () => {
  const everyone = [bot("cto", { zone: "desk" }), person("t1", { zone: "queue", needs: "blocked" }), person("t2", { zone: "queue", needs: "ask" }), person("t3", { zone: "lounge" }), person("t4", { zone: "away" })];
  const desks = assignDesks(everyone);
  const s = placePeople(everyone, desks);
  assert.equal(s.get("bot:cto").pose, "type");
  assert.equal(s.get("bot:cto").free, false);
  const waits = W.spotsOf("owner-wait");
  assert.deepEqual([s.get("t1").tx, s.get("t1").ty], [waits[0].x, waits[0].y]);
  assert.deepEqual([s.get("t2").tx, s.get("t2").ty], [waits[1].x, waits[1].y]);
  assert.equal(s.get("t3").room, "lounge");
  assert.equal(s.get("t3").pose, "sofa");
  assert.equal(s.has("t4"), false);
});

test("extensions: restyle, add, move only the free, step at most every 300 ms, and a broken one is skipped", () => {
  const frame = { now: 1000, live: true, people: [person("a", { zone: "desk" }), person("b", { zone: "lounge" })] };
  const spots = new Map([["a", { x: 0, y: 0, free: false }], ["b", { x: 10, y: 10, free: true }]]);
  const errors = console.error;
  console.error = () => {};
  try {
    const exts = [
      { id: "decor", restyle: (n) => (n.kind === "floor" ? { ...n, floor: "marble" } : n) },
      { id: "life", place: (_p, s) => ({ ...s, x: s.x + 5 }), stepMs: () => 100, step: () => {} },
      { id: "night", enabled: () => false, nodes: () => [{ id: "dark", z: L.Z.night, x: 0, y: 0, w: 1, h: 1 }] },
      { id: "animals", nodes: () => [{ id: "cat", z: L.depth(50), x: 0, y: 30, w: 1, h: 20 }], stepMs: () => 2000 },
      { id: "broken", nodes: () => { throw new Error("boom"); }, restyle: () => { throw new Error("boom"); } },
    ];
    const nodes = L.compose(frame, [{ id: "f", kind: "floor", floor: "wood", z: 0, x: 0, y: 0, w: 1, h: 1 }], exts);
    assert.equal(nodes.find((n) => n.id === "f").floor, "marble");
    assert.ok(nodes.some((n) => n.id === "cat"));
    assert.ok(!nodes.some((n) => n.id === "dark"), "a switched-off extension draws nothing");
    const placed = L.placeAll(frame, spots, exts);
    assert.equal(placed.get("a").x, 0, "a real status wins");
    assert.equal(placed.get("b").x, 15);
    assert.equal(L.nextStep(frame, exts), L.FRAME_MIN_MS, "never quicker than 300 ms");
    assert.equal(L.nextStep({ ...frame, live: false }, exts), null, "hidden: nothing steps");
    assert.equal(L.nextStep(frame, []), null, "nothing wants a step: no timer");
    assert.equal(L.nextStep(frame, [], 1200), 1200, "a slow pose sets a slow pace");
    assert.equal(L.nextStep(frame, [], 100), L.FRAME_MIN_MS);
  } finally {
    console.error = errors;
  }
});

test("the building's nodes: floors, shell, furniture; a busy desk's screen is on; helpers by the desk", () => {
  const everyone = [bot("cto", { zone: "desk", kids: [{ address: "k1", name: "k1", look: 1 }], avatar: "/a.png" }), person("t1", { zone: "queue", needs: "blocked" })];
  const desks = assignDesks(everyone);
  const spots = placePeople(everyone, desks);
  const nodes = buildingNodes({ people: everyone, spots, desks });
  assert.equal(nodes.filter((n) => n.kind === "floor").length, W.WORLD.rooms.length);
  assert.equal(nodes.filter((n) => n.kind === "shell").length, Math.ceil(W.WORLD.width / 16) * Math.ceil(W.WORLD.height / 16));
  const mine = nodes.find((n) => n.kind === "thing" && n.item.id === desks.get("bot:cto"));
  assert.equal(mine.state.screenOn, true);
  const other = nodes.find((n) => n.kind === "thing" && n.item.type === "desk" && n.item.id !== desks.get("bot:cto") && n.item.w === mine.item.w && n.item.facing === mine.item.facing);
  assert.equal(other.state.screenOn, false);
  assert.ok(mine.sprite || mine.layers, "the art draws a desk");
  assert.notEqual(JSON.stringify(mine.sprite ?? mine.layers), JSON.stringify(other.sprite ?? other.layers), "a screen on looks other than off");
  assert.ok(nodes.some((n) => n.id === "sign-t1" && n.sprite === "bubble-blocked"));
  assert.ok(nodes.some((n) => n.kind === "kid" && n.kid.address === "k1"));
  assert.ok(nodes.some((n) => n.kind === "face" && n.key === "bot:cto"));
  assert.ok(nodes.some((n) => n.kind === "label" && n.text === "cto"));
});

const frameArgs = (o = {}) => ({ people: [bot("cto", { zone: "desk" }), person("t1", { zone: "queue", needs: "ask" })], office: {}, theme: { background: "#000" }, live: true, now: 5000, scale: 2, ...o });
const sized = (scene, w, h) => { scene.view = { width: w, height: h }; return scene; };

test("the window's camera: draws only what it shows; the wheel zooms, a drag pans; nothing scheduled while still or hidden", () => {
  resetHost();
  const scene = sized(new Scene("window", { exts: [] }), 900, 600);
  const cx = fakeCx();
  const tree = nodeOf(renderReady(scene, { ...frameArgs(), cx }));
  const fitAll = calls(tree, "id").length;
  assert.equal(scene.camera.zoom, 0.5);
  assert.equal(cx.afters.length, 0, "nothing animated, no extension: no timer");
  scene.move(C.zoomAt(scene.camera, 4, 100, 100, scene.view, W.SIZE), cx);
  const close = nodeOf(renderReady(scene, { ...frameArgs(), cx }));
  assert.ok(calls(close, "id").length < fitAll, "closer: fewer things drawn");
  assert.ok(tree.handlers.on_scroll_wheel && tree.handlers.on_pinch && tree.handlers.on_mouse_move, "the camera listens");
  const stepping = sized(new Scene("window", { exts: [{ id: "life", stepMs: () => 400, step: () => {} }] }), 900, 600);
  renderReady(stepping, { ...frameArgs(), cx });
  assert.deepEqual(cx.afters.map(([ms]) => ms), [400], "one redraw at the next step");
  const hidden = fakeCx();
  renderReady(stepping, { ...frameArgs({ live: false }), cx: hidden });
  assert.equal(hidden.afters.length, 0, "hidden: no timer");
});

test("Settings → Office keeps the building view: pref() knows `view`", async () => {
  const { pref } = await import("../../../defaults/mods/office/lib/place.js");
  assert.equal(pref({}).view, "building");
  assert.equal(pref({ view: "band" }).view, "band");
  assert.equal(pref({ view: "nope" }).view, "building");
});

test("an extension's node takes its own click", () => {
  resetHost();
  const clicked = [];
  const ext = { id: "pets", nodes: () => [{ id: "cat", kind: "animal", x: 100, y: 100, w: 16, h: 16, z: L.depth(116), fill: "#000", click: () => clicked.push("cat") }] };
  const scene = sized(new Scene("window", { exts: [ext] }), 900, 600);
  const tree = nodeOf(renderReady(scene, { ...frameArgs(), cx: fakeCx() }));
  const cat = calls(tree, "id").find((c) => c.args[0] === "o-cat").node;
  cat.handlers.on_click({}, fakeCx());
  assert.deepEqual(clicked, ["cat"]);
});

test("decor-style extensions: take clicks on floors first, add a hover, draw over the scene, take a command", () => {
  resetHost();
  const got = [];
  const decor = {
    id: "decor",
    clickable: (n) => (n.kind === "floor" ? true : undefined),
    click: (n) => (n.kind === "floor" ? (got.push(n.room), true) : undefined),
    tooltip: (n) => (n.kind === "floor" ? `floor of ${n.room}` : undefined),
    ui: () => [{ ui: "button" }],
    command: (name) => (name === "decor" ? (got.push("cmd"), true) : undefined),
  };
  const mine = [];
  const scene = sized(new Scene("window", { exts: [decor] }), 900, 600);
  const tree = nodeOf(renderReady(scene, { ...frameArgs(), cx: fakeCx(), on: { clickable: (n) => n.kind === "person", click: (n) => mine.push(n.key), tooltip: () => null }, extra: [] }));
  const floor = calls(tree, "id").find((c) => c.args[0] === "o-floor-lounge").node;
  floor.handlers.on_click({}, fakeCx());
  assert.deepEqual(got, ["lounge"]);
  assert.ok(calls(floor, "tooltip").some((c) => c.args[0] === "floor of lounge"));
  const someone = calls(tree, "id").find((c) => c.args[0] === "o-p-t1").node;
  someone.handlers.on_click({}, fakeCx());
  assert.deepEqual(mine, ["t1"], "what decor leaves is main.js's");
  assert.ok(calls(tree, "children").some((c) => c.args[0].some?.((x) => x?.ui === "button")), "its button is over the scene");
  assert.equal(scene.command("decor", fakeCx()), true);
  assert.equal(scene.command("other", fakeCx()), false);
});

test("the strip: one cell per room in a row, people inside their room's cell", () => {
  resetHost();
  const scene = sized(new Scene("bottom", { exts: [] }), 1200, 120);
  const tree = nodeOf(renderReady(scene, { ...frameArgs(), cx: fakeCx() }));
  const cells = calls(tree, "id").filter((c) => String(c.args[0]).startsWith("o-cell-"));
  assert.equal(new Set(cells.map((c) => c.args[0])).size, scene.layout.cells.length, "every room's cell, in the still part's views and over them");
  const reception = cells.filter((c) => c.args[0] === "o-cell-reception");
  assert.ok(reception.some((r) => calls(r.node, "id").some((c) => c.args[0] === "o-reception-p-t1")), "the one waiting is in the reception's cell, in front of the owner's door");
  const desk = W.WORLD.desks.find((d) => d.id === scene.desks.get("bot:cto"));
  const own = cells.filter((c) => String(c.args[0]).startsWith(`o-cell-${desk.room}`));
  assert.ok(own.some((c) => calls(c.node, "id").some((x) => String(x.args[0]).endsWith("-p-bot:cto"))), "the bot at work is in its office's cell");
});

test("the rooms' pictures are made while the app runs, from the art's masks, once per map, theme and variant", async () => {
  resetHost();
  const rooms = await import("../../../defaults/mods/office/lib/scene/rooms.js");
  const art = await import("../../../defaults/mods/office/lib/scene/art.js");
  rooms.resetRooms();
  let ready = 0;
  const stop = rooms.onReady(() => { ready += 1; });
  assert.equal(rooms.picture("floor", "wood", "day"), null, "not made yet: nothing drawn, no wait");
  await new Promise((r) => setTimeout(r, 50));
  const path = rooms.picture("floor", "wood", "day");
  assert.match(path, /^\.office\/cache\/rooms\/floor-wood-day-.*\.svg$/, "relative to the app's folder: image() finds it there");
  assert.ok(ready >= 1, "the copies are told to draw again");
  const svg = host.files[`/home/me/.config/quoterm/${path}`];
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="128" height="128"/);
  // The patch's top-left pixel is the colour the art's floor tile puts there.
  const tile = art.floor("wood", 0, 0, "day");
  const top = [...(tile.layers ?? tile)].reverse().find((l) => l.x === 0 && l.y === 0);
  assert.ok(svg.includes(`stroke="${top.c}" d="M0 0.5`), "painted as the art paints it");
  assert.equal(rooms.picture("floor", "wood", "day"), path, "made once");
  assert.notEqual(rooms.keyOf("floor", "wood", "loft"), rooms.keyOf("floor", "wood", "day"), "another theme, another picture");
  assert.notEqual(rooms.keyOf("shell", "shell-0-0", "day"), (W.useMap({ ...BUILTIN_MAP, name: "Other" }), rooms.keyOf("shell", "shell-0-0", "day")), "another map, other walls");
  W.useMap(BUILTIN_MAP);
  // A cached one from before is used as it is.
  rooms.resetRooms();
  host.exec = async () => ({ code: 0, stdout: `${rooms.keyOf("wall", "navy", "day")}.svg\n`, stderr: "" });
  rooms.picture("wall", "navy", "day");
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(rooms.picture("wall", "navy", "day"));
  assert.ok(!host.writes.some((p) => p.includes("wall-navy")), "not painted again");
  stop();
});

test("the map is read from the person's folder, else the plugin's own; a change there reloads it", async () => {
  resetHost();
  const config = await import("../../../defaults/mods/office/lib/scene/config.js");
  const garage = readFileSync(new URL("../../../tools/office-art/src/maps/garage.json", import.meta.url), "utf8");
  host.files["/home/me/.config/quoterm/office/map.json"] = garage;
  const r = await W.load();
  assert.deepEqual(r.errors, []);
  assert.equal(W.WORLD.name, JSON.parse(garage).name);
  delete host.files["/home/me/.config/quoterm/office/map.json"];
  await W.load();
  assert.equal(W.WORLD.source, "/home/me/.config/quoterm/mods/office/packs/map.json");
  // One watch for all; a change bumps the version and tells everyone.
  config.resetConfig();
  const seen = [];
  config.onReload((v) => seen.push(v));
  const cx = fakeCx();
  config.watch(cx);
  config.watch(cx);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(host.watches.length, 1, "one watch");
  assert.equal(host.watches[0].path, "/home/me/.config/quoterm/office");
  host.watches[0].fire(["/home/me/.config/quoterm/office/map.json"]);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(seen, [1]);
  assert.equal(config.version(), 1);
  W.useMap(BUILTIN_MAP);
});

test("skin packs are read while the app runs: the plugin's built-in ones and the person's; their characters reach the art", async () => {
  resetHost();
  const { loadPacks, packs } = await import("../../../defaults/mods/office/lib/scene/packs.js");
  const art = await import("../../../defaults/mods/office/lib/scene/art.js");
  const robots = JSON.parse(readFileSync(new URL("../../../defaults/mods/office/packs/skins/robots.json", import.meta.url), "utf8"));
  // The person's own pack, in the plugin's format: one character of the robots', renamed.
  const mine = { ...robots, id: "mine", name: "Mine", characters: [{ ...robots.characters[0], id: "tin-man", name: "Tin man" }] };
  delete mine.accessories;
  host.files["/home/me/.config/quoterm/office/skins/index.json"] = JSON.stringify(["mine.json"]);
  host.files["/home/me/.config/quoterm/office/skins/mine.json"] = JSON.stringify(mine);
  const list = await loadPacks();
  assert.ok(list.some((p) => p.id === "robots" && p.from === "builtin"), "the built-in packs");
  assert.ok(list.some((p) => p.id === "mine" && p.from === "user"), "and the person's");
  assert.equal(packs(), list);
  assert.ok(art.packLooks().characters.some((c) => c.id === "mine:tin-man"), "its character is the art's now");
  assert.ok(art.figure({ character: "mine:tin-man" }, "stand", "down", 0).layers.length > 0, "and is drawn");
});

test("a folder made after the start is read as it appears: what was put in it before the watch began counts", async () => {
  resetHost();
  const config = await import("../../../defaults/mods/office/lib/scene/config.js");
  config.resetConfig();
  const seen = [];
  config.onReload((v) => seen.push(v));
  // No folder: the watch rejects; the folder appears later (test -d answers 0).
  let made = false;
  host.watchReject = true;
  host.exec = async (cmd, args) => (cmd === "test" ? { code: made ? 0 : 1, stdout: "", stderr: "" } : { code: 0, stdout: "", stderr: "" });
  const cx = fakeCx();
  cx.sleep = async () => { await new Promise((r) => setTimeout(r, 1)); };
  config.watch(cx);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(seen, [], "nothing yet");
  made = true;
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(seen.length >= 1, "read once the folder is there");
  host.watchReject = false;
});

test("a copy off screen reads and watches nothing (the app's check of the shipped mods renders every copy once)", async () => {
  resetHost();
  W.resetWorld();
  const scene = sized(new Scene("right", { exts: [] }), 600, 400);
  const cx = fakeCx();
  renderReady(scene, { ...frameArgs({ live: false }), cx });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(host.reads, [], "no file read");
  assert.ok(!scene.hooked, "no folder watched, nothing waited for");
  renderReady(scene, { ...frameArgs({ live: true }), cx });
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(host.reads.some((p) => p.endsWith("/map.json")), "on screen: the map is read");
  W.useMap(BUILTIN_MAP);
});

test("the map read before a copy starts waiting still redraws it (no lost wake)", async () => {
  resetHost();
  W.resetWorld();
  const { ensureWorld } = await import("../../../defaults/mods/office/lib/scene/index.js");
  const scene = sized(new Scene("window", { exts: [] }), 600, 400);
  const cx = fakeCx();
  // The copy draws "Opening…", reads the map; the read ends before its waiting task runs.
  renderReady(scene, { ...frameArgs(), cx });
  await ensureWorld();
  await settle(cx);
  assert.ok(cx.notified >= 1 || cx.afters.some(([ms]) => ms === 500), "it is told to draw the building, or looks again soon");
  W.useMap(BUILTIN_MAP);
});

// ---- the frame's budget: a render has 50 ms in the app's interpreter, one call each.

const busyPeople = () => {
  const out = [];
  for (let i = 0; i < 6; i += 1) out.push(bot(`b${i}`, { zone: i % 2 ? "lounge" : "desk", status: i % 2 ? "idle" : "working" }));
  for (let i = 0; i < 14; i += 1) out.push(person(`t${i}`, { zone: ["desk", "lounge", "queue"][i % 3], needs: i % 3 === 2 ? "blocked" : null, kids: i % 4 ? [] : [{ address: `k${i}`, name: "k", look: 1 }] }));
  return out;
};
/** Elements a call builds: the tree, not counting the part views it mounts (their own calls). */
const elements = (node, skipParts = true) => {
  let c = 0;
  const walk = (x) => {
    if (!x || typeof x !== "object") return;
    if (skipParts && typeof x.id === "string" && /^office-(still|moving)-\d+$/.test(x.id)) return;
    if (x.kind) c += 1;
    for (const a of x.args ?? []) walk(a);
    for (const [, args] of x.calls ?? []) for (const a of args.flat()) walk(a);
  };
  walk(node);
  return c;
};

test("budget: the copy's render only draws; the frame is worked out in a task", async () => {
  resetHost();
  const { EXTENSIONS } = await import("../../../defaults/mods/office/lib/scene/ext/index.js");
  const work = { nodes: 0, restyle: 0, place: 0, step: 0 };
  const spied = EXTENSIONS.map((e) => ({
    ...e,
    ...(e.nodes ? { nodes: (...a) => (work.nodes++, e.nodes.apply(e, a)) } : {}),
    ...(e.restyle ? { restyle: (...a) => (work.restyle++, e.restyle.apply(e, a)) } : {}),
    ...(e.place ? { place: (...a) => (work.place++, e.place.apply(e, a)) } : {}),
    ...(e.step ? { step: (...a) => (work.step++, e.step.apply(e, a)) } : {}),
  }));
  const scene = sized(new Scene("window", { exts: spied }), 1250, 780);
  const cx = fakeCx();
  const args = { people: busyPeople(), office: { life: true, animals: true, night: true }, theme: {}, live: true, now: new Date(2026, 11, 1, 23, 0, 0).getTime(), cx };
  renderReady(scene, args);
  const after = { ...work };
  for (let i = 0; i < 3; i += 1) scene.render(args);
  assert.deepEqual(work, after, "renders ask the extensions for nothing");
  assert.ok(after.nodes > 0 && after.restyle > 0, "the task did");
});

test("budget: no call draws more than its share, at night on the whole screen with twenty people", async () => {
  resetHost();
  const { EXTENSIONS } = await import("../../../defaults/mods/office/lib/scene/ext/index.js");
  for (const [hour, view] of [[13, { width: 1250, height: 780 }], [23, { width: 1250, height: 780 }], [23, { width: 380, height: 700 }]]) {
    const scene = sized(new Scene("window", { exts: EXTENSIONS }), view.width, view.height);
    const cx = fakeCx();
    const tree = nodeOf(renderReady(scene, { people: busyPeople(), office: { life: true, animals: true, night: true }, theme: {}, live: true, now: new Date(2026, 11, 1, hour, 0, 0).getTime(), cx }));
    assert.ok(elements(tree) <= 60, `the copy's own render: ${elements(tree)} elements`);
    const parts = [...scene.stillViews, ...scene.movingViews].map((v) => elements(nodeOf(v.view.render(cx)), false));
    for (const n of parts) assert.ok(n <= 180, `a part view: ${n} elements (${parts.join(", ")})`);
    assert.ok(parts.reduce((a, b) => a + b, 0) > 400, "and together they draw the whole office");
  }
});

test("budget: someone taking a step rebuilds what moves, not the building", () => {
  resetHost();
  const scene = sized(new Scene("window", { exts: [] }), 900, 600);
  const cx = fakeCx();
  const people = [bot("cto", { zone: "desk" }), person("t1", { zone: "lounge" })];
  renderReady(scene, { people, office: {}, theme: {}, live: true, now: 5000, cx });
  cx.notifiedViews = 0;
  const moved = [bot("cto", { zone: "desk" }), person("t1", { zone: "queue", needs: "ask" })];
  renderReady(scene, { people: moved, office: {}, theme: {}, live: true, now: 6000, cx });
  assert.equal(cx.notifiedViews, scene.movingViews.length, "only the moving part's views");
  // A screen that goes off is the building's: the still part rebuilds too.
  cx.notifiedViews = 0;
  renderReady(scene, { people: [bot("cto", { zone: "lounge", status: "idle" }), moved[1]], office: {}, theme: {}, live: true, now: 7000, cx });
  assert.equal(cx.notifiedViews, scene.movingViews.length + scene.stillViews.length);
});

test("budget: a walker's legs take turns in the quick view alone, a stride timer until they arrive", () => {
  resetHost();
  const scene = sized(new Scene("window", { exts: [] }), 900, 600);
  const cx = fakeCx();
  const t0 = Date.now();
  renderReady(scene, { people: [bot("cto", { zone: "desk" }), person("t1", { zone: "lounge" })], office: {}, theme: {}, live: true, now: t0, cx });
  cx.afters.length = 0;
  renderReady(scene, { people: [bot("cto", { zone: "desk" }), person("t1", { zone: "queue", needs: "ask" })], office: {}, theme: {}, live: true, now: t0 + 100, cx });
  const walker = scene.prepared.nodes.find((n) => n.id === "p-t1");
  assert.equal(walker.pose, "walk");
  assert.equal(walker.frames?.stride, true, "on the way, a person's legs take turns too");
  assert.ok(walker.frames.list.length > 1 && walker.frames.until > t0);
  assert.ok(scene.prepared.moving.at(-2).includes(walker), "drawn by the quick view");
  const strides = cx.afters.filter(([ms]) => ms === walker.frames.ms);
  assert.equal(strides.length, 1, "one stride timer");
  cx.notifiedViews = 0;
  cx.notified = 0;
  cx.afters.length = 0;
  strides[0][1](cx);
  assert.equal(cx.notifiedViews, 1, "a stride redraws the quick view, nothing else");
  assert.equal(cx.notified, 0, "and works out no frame");
  assert.deepEqual(cx.afters.map(([ms]) => ms), [walker.frames.ms], "the next stride");
  // Arrived: the chain stops.
  scene.strideUntil = 0;
  cx.notifiedViews = 0;
  const last = cx.afters.splice(0);
  last[0][1](cx);
  assert.equal(cx.notifiedViews, 0);
  assert.equal(cx.afters.length, 0, "no timer while nobody walks");
});

test("budget: a desk still stands in front of whoever sits behind it", () => {
  resetHost();
  const scene = sized(new Scene("window", { exts: [] }), 900, 600);
  const cx = fakeCx();
  renderReady(scene, { people: [bot("cto", { zone: "desk" })], office: {}, theme: {}, live: true, now: 5000, cx });
  const deskId = scene.desks.get("bot:cto");
  const desk = W.WORLD.desks.find((d) => d.id === deskId);
  const moving = scene.prepared.moving.flat();
  const me = moving.findIndex((n) => n.id === "p-bot:cto");
  const cover = moving.findIndex((n) => n.id.startsWith("cover-p-bot:cto-") && n.item?.id === deskId);
  if (desk.facing === "down") {
    assert.ok(cover > me, "the desk's copy is drawn after the one behind it");
  } else {
    assert.equal(cover, -1, "facing up, they sit in front of it: no copy");
  }
});

test("budget: a room's picture made after the frame redraws the part views that show it", async () => {
  resetHost();
  const rooms = await import("../../../defaults/mods/office/lib/scene/rooms.js");
  rooms.resetRooms();
  const scene = sized(new Scene("window", { exts: [] }), 900, 600);
  const cx = fakeCx();
  renderReady(scene, { ...frameArgs(), cx });
  cx.notifiedViews = 0;
  // The still view drew before the pictures were made: they come now, in their task.
  scene.stillViews[0].view.render(cx);
  await new Promise((r) => setTimeout(r, 60));
  await settle(cx);
  assert.ok(cx.notifiedViews >= scene.stillViews.length, "the still views are told to draw them");
});

test("budget: a redraw an extension asks for (its picture ready) gets a new frame; the scene's own don't loop", () => {
  resetHost();
  const scene = sized(new Scene("window", { exts: [] }), 900, 600);
  const cx = fakeCx();
  renderReady(scene, { ...frameArgs(), cx });
  scene.prepare(cx);
  cx.afters.length = 0;
  scene.render({ ...frameArgs(), cx });
  assert.deepEqual(cx.afters.map(([ms]) => ms), [], "the render after its own frame asks for nothing");
  scene.render({ ...frameArgs(), cx });
  assert.deepEqual(cx.afters.map(([ms]) => ms), [0], "one from outside: a new frame, in a task");
  scene.move(C.panBy(scene.camera, 10, 0, scene.view, W.SIZE), cx);
  cx.afters.length = 0;
  scene.pending = false;
  scene.render({ ...frameArgs(), cx });
  assert.deepEqual(cx.afters.map(([ms]) => ms), [], "a camera move redraws without working the frame out again");
});
