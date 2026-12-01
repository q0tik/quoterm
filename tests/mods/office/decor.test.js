// Day and night, «Оформление» (decor), skin packs and themes: the logic as
// data (phases, rooms' light, lamps, the city), the extensions' nodes and
// switches, the panel's clicks and what they save, and that nothing steps
// while the office isn't on screen.
import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { byId, calls, fakeCx, host, nodeOf, resetHost, settle, texts, renderReady } from "./stubs/host.mjs";

const W = await import("../../../defaults/mods/office/lib/scene/world.js");
const L = await import("../../../defaults/mods/office/lib/scene/layers.js");
const D = await import("../../../defaults/mods/office/lib/daylight.js");
const S = await import("../../../defaults/mods/office/lib/skins.js");
const { buildingNodes } = await import("../../../defaults/mods/office/lib/scene/building.js");
const { Scene } = await import("../../../defaults/mods/office/lib/scene/index.js");
const { EXTENSIONS } = await import("../../../defaults/mods/office/lib/scene/ext/index.js");
/** This file's extensions (life and animals have their own tests and paces). */
const MINE = EXTENSIONS.filter((e) => ["decor", "themes", "night"].includes(e.id));
const N = await import("../../../defaults/mods/office/lib/scene/ext/night.js");
const Dc = await import("../../../defaults/mods/office/lib/scene/ext/decor.js");
const Th = await import("../../../defaults/mods/office/lib/scene/ext/themes.js");
const { pref } = await import("../../../defaults/mods/office/lib/place.js");
const art = await import("../../../defaults/mods/office/lib/scene/art.js");
const config = await import("../../../defaults/mods/office/lib/scene/config.js");

const SKINS = new URL("../../../defaults/mods/office/packs/skins/", import.meta.url);
W.useMap(JSON.parse(readFileSync(new URL("../../../defaults/mods/office/packs/map.json", import.meta.url), "utf8")));
const readPack = (file) => JSON.parse(readFileSync(new URL(file, SKINS), "utf8"));
const at = (h, m = 0) => new Date(2026, 11, 1, h, m).getTime();
const person = (key, extra = {}) => ({ key, kind: "agent", name: key, bot: null, zone: "desk", look: 0, kids: [], needs: null, ...extra });
const bot = (id, extra = {}) => person(`bot:${id}`, { kind: "bot", bot: id, name: id, ...extra });
const sized = (scene, w, h) => { scene.view = { width: w, height: h }; return scene; };
const args = (o = {}) => ({ people: [bot("cto", { zone: "desk" })], office: {}, theme: { background: "#000" }, live: true, now: at(23), scale: 2, ...o });
const fresh = async ({ packs = true } = {}) => {
  resetHost();
  N.resetNight();
  Dc.resetDecor();
  if (packs) {
    await Dc.loadPacks();
  }
};
/** A scene's frame and nodes with only our extensions. */
function frameAt(now, { office = {}, people = [bot("cto")], live = true } = {}) {
  const scene = sized(new Scene("window", { exts: MINE }), 900, 600);
  const f = scene.frame({ people, office, live, now });
  scene.placeEveryone(f);
  f.desks = scene.desks;
  return { scene, frame: f, nodes: scene.nodes(f) };
}

// ---- the clock

test("phases: morning 6–10, day 10–17, evening 17–22, night 22–6", () => {
  const want = [[0, "night"], [5.99, "night"], [6, "morning"], [9.99, "morning"], [10, "day"], [16.99, "day"], [17, "evening"], [21.99, "evening"], [22, "night"], [23.5, "night"], [24, "night"], [-1, "night"]];
  for (const [h, p] of want) assert.equal(D.phaseAt(h), p, `${h}`);
  assert.equal(D.PHASES.day.lamps, false);
  assert.equal(D.PHASES.morning.lamps, false);
  assert.equal(D.PHASES.evening.lamps, true);
  assert.equal(D.PHASES.night.lamps, true);
  assert.ok(D.PHASES.night.dark.alpha > D.PHASES.evening.dark.alpha, "the night is darker than the evening");
});

test("the clock is looked at once a minute: a phase changes only then", () => {
  const c = new D.Daylight();
  assert.equal(c.check(0, 16.99), "day");
  assert.equal(c.check(30_000, 17), "day", "within the minute: the same phase");
  assert.equal(c.changed, false);
  assert.equal(c.check(60_000, 17), "evening");
  assert.equal(c.changed, true);
  assert.equal(c.check(61_000, 23), "evening");
});

// ---- rooms' light

test("rooms: lit with someone in, dark without, the hall dim; each wall darkened once", () => {
  const levels = D.roomLevels(new Set(["ceo"]));
  assert.equal(levels.get("ceo"), 1);
  assert.equal(levels.get("lounge"), 0);
  assert.equal(levels.get("hall"), D.CORRIDOR_LEVEL);
  const look = D.PHASES.night;
  assert.ok(D.roomTone(look, 1).alpha < D.roomTone(look, 0).alpha, "a lit room is less dark");
  assert.equal(D.roomTone(D.PHASES.day, 0), null, "by day no tone");
  // Every tile a room drew is covered by its boxes, once.
  const seen = new Map();
  for (const r of W.WORLD.rooms) {
    for (const b of D.roomBoxes(r.id)) {
      for (let y = b.y; y < b.y + b.h; y += W.T) for (let x = b.x; x < b.x + b.w; x += W.T) {
        const k = `${x},${y}`;
        assert.ok(!seen.has(k), `${k} twice (${seen.get(k)} and ${r.id})`);
        seen.set(k, r.id);
      }
    }
  }
  const drawn = W.WORLD.roomAt.filter(Boolean).length;
  assert.equal(seen.size, drawn);
  assert.ok(D.roomBoxes("ceo").length <= 3, "a rectangle of a room is a few boxes, not a box per tile");
});

test("occupied rooms: from where people are", () => {
  const spots = new Map([["a", { x: 5 * 16, y: 4 * 16, w: 16, h: 26, room: "ceo" }], ["b", { x: 40 * 16, y: 25 * 16 - 10, w: 16, h: 26 }]]);
  assert.deepEqual([...D.occupiedRooms(spots)].sort(), ["ceo", "lounge"]);
});

// ---- lights

test("lights: none by day; lamps, a used appliance and screens at night; a lamp switched off stays dark", () => {
  assert.deepEqual(D.collectLights({ on: false }), []);
  const all = D.collectLights({ on: true });
  const lamp = W.WORLD.furniture.find((f) => f.type === "floor-lamp");
  assert.ok(all.some((l) => l.key === D.itemKey(lamp)));
  assert.ok(!all.some((l) => l.key.includes(":microwave:")), "an appliance shines only while in use");
  assert.ok(all.every((l) => l.radius <= D.ACCENT_MAX));
  const off = D.collectLights({ on: true, off: new Set([D.itemKey(lamp)]) });
  assert.ok(!off.some((l) => l.key === D.itemKey(lamp)));
  const micro = W.WORLD.furniture.find((f) => f.type === "microwave");
  assert.ok(D.collectLights({ on: true, using: new Set([D.itemKey(micro)]) }).some((l) => l.key === D.itemKey(micro)));
  const desk = W.WORLD.desks[0];
  const lit = D.collectLights({ on: true, screens: new Map([[desk.id, "logs"]]) }).find((l) => l.key === `screen:${desk.id}`);
  assert.equal(lit.color, D.SCREEN_LIGHT.logs);
  // A pack's lamp says its own colour; a garland a light per tile.
  const recolour = D.collectLights({ on: true, look: (i) => (i === lamp ? { light: { color: "#b8ffd8", radius: 200 } } : null) }).find((l) => l.key === D.itemKey(lamp));
  assert.equal(recolour.color, "#b8ffd8");
  assert.equal(recolour.radius, D.ACCENT_MAX, "never further than four tiles");
  const garland = W.WORLD.furniture.find((f) => f.type === "garland");
  assert.equal(all.filter((l) => l.key.startsWith(`${D.itemKey(garland)}#`)).length, garland.w);
});

test("screens: work by role while someone works there, a screensaver while the bot is away", () => {
  const desks = new Map([["bot:cto", "office-1.desk-1"], ["bot:cso", "office-2.desk-1"]]);
  const spots = new Map([["bot:cto", { zone: "desk", desk: "office-1.desk-1" }]]);
  desks.set("bot:cfo", "office-3.desk-1");
  const out = D.screensOf({ people: [bot("cto", { role: "CTO" }), bot("cso", { zone: "away" }), bot("cfo", { zone: "lounge" })], spots, desks });
  assert.equal(out.get("office-1.desk-1"), "logs");
  assert.match(out.get("office-2.desk-1"), /^saver-/);
  assert.equal(out.has("office-3.desk-1"), false, "a bot resting in the lounge leaves its screen off");
  assert.equal(D.workScreen("Sales lead"), "chart");
  assert.equal(D.workScreen("assistant"), "chat");
  assert.equal(D.workScreen("writer"), "code");
});

test("the city: cars and planes come by now and then, cars more often", () => {
  const cars = D.traffic(48, 3, 0, 3000).filter((t) => t.kind === "car");
  const planes = D.traffic(48, 3, 0, 3000).filter((t) => t.kind === "plane");
  assert.ok(cars.length >= 3 && cars.length <= 30, `cars: ${cars.length}`);
  assert.ok(planes.length >= 1 && planes.length < cars.length);
  for (const t of [...cars, ...planes]) assert.ok(t.from >= 2 && t.to < 46 && t.frames > 0);
});

// ---- the night extension

/** The night's nodes once its pictures of the rooms' dark are written (as ui() has them made). */
async function nightAt(now, opts = {}) {
  const first = frameAt(now, opts);
  const cx = fakeCx();
  N.night.ui(first.frame, { cx });
  await settle(cx);
  return frameAt(now, opts);
}
/** A room's dark as written: its node and the SVG text. */
const darkOf = (nodes, room) => {
  const n = nodes.find((x) => x.id === `night-${room}`);
  return n ? { n, svg: host.files[`/home/me/.config/quoterm/${n.image}`] } : null;
};

test("night: by day nothing, in the morning a warm tone, at night dark rooms with their lights lifting the dark, the city", async () => {
  await fresh();
  const day = frameAt(at(12)).nodes;
  assert.ok(!day.some((n) => n.kind === "night"));
  const morning = frameAt(at(8)).nodes;
  assert.ok(morning.some((n) => n.id === "night-tint"));
  assert.ok(!morning.some((n) => n.image));
  N.resetNight();
  // Before the pictures are written: the plain dark, room by room; they are written once, in one task.
  const plain = frameAt(at(23)).nodes;
  const wcx = fakeCx();
  assert.equal(N.prepareDark(wcx), true);
  frameAt(at(19)); // the evening's dark wants pictures of its own meanwhile
  assert.equal(N.prepareDark(wcx), false, "one task at a time");
  await settle(wcx);
  N.resetNight();
  assert.ok(plain.some((n) => n.id === "night-lounge-0" && n.fill && !n.image));
  const { frame, nodes } = await nightAt(at(23));
  const cto = frame.spots.get("bot:cto");
  assert.ok(cto, "the bot is at its desk");
  const lounge = darkOf(nodes, "lounge");
  const office = darkOf(nodes, cto.room);
  assert.ok(lounge && office, "a picture of each room's dark");
  assert.ok(office.n.opacity < lounge.n.opacity, "the bot's room has its light on");
  assert.equal(lounge.n.fade, D.ROOM_FADE_MS, "a room's light fades, natively");
  assert.ok(nodes.filter((n) => n.kind === "night").every((n) => n.z === L.Z.night));
  assert.ok(!nodes.some((n) => n.kind === "glow"), "no light painted in the air");
  // The lounge's lamps take its dark away round them; the lights of other rooms aren't in it.
  const lamp = W.WORLD.furniture.find((f) => f.type === "floor-lamp" && f.room === "lounge");
  const l = D.collectLights({ on: true }).find((x) => x.key === D.itemKey(lamp));
  assert.match(lounge.svg, new RegExp(`<radialGradient id="h\\d+" cx="${l.x}" cy="${l.y}" r="${l.radius}"`));
  assert.match(lounge.svg, /<mask id="m"/);
  const ceoLamp = D.collectLights({ on: true }).find((x) => x.room === "ceo");
  assert.ok(!lounge.svg.includes(`cx="${ceoLamp.x}" cy="${ceoLamp.y}"`), "another room's lamp doesn't light this one");
  // Cut to the room's own tiles: its walls stop the light.
  for (const b of D.roomBoxes("lounge")) assert.ok(lounge.svg.includes(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}"/>`));
  // The working bot's screen lifts the dark at its desk.
  const desk = W.WORLD.desks.find((d) => d.id === cto.desk);
  assert.ok(office.svg.includes(`cx="${desk.x * 16 + 16}"`), "the screen's light at the desk");
  // Windows at night: the night picture asked of art, their shine over the dark.
  const win = W.WORLD.furniture.find((f) => f.type === "window" && f.view === "outside");
  const winNode = nodes.find((n) => n.kind === "thing" && n.item === win);
  assert.equal(winNode.state.night, true);
  assert.equal(winNode.state.phase, "night");
  assert.equal(winNode.state.seed, D.windowSeed(win));
});

test("night: a room's dark is one SVG: its tiles, a hole per light with the plugin's falloff, a faint warmth of the light's colour", () => {
  const boxes = [{ x: 0, y: 0, w: 64, h: 32 }, { x: 0, y: 32, w: 32, h: 16 }];
  const svg = D.darkSvg({ boxes, color: "#070a24", lights: [{ x: 20, y: 10, radius: 30, strength: 0.9, color: "#ffc879" }] });
  assert.match(svg, /^<svg [^>]*width="64" height="48" viewBox="0 0 64 48"/);
  assert.match(svg, /<clipPath id="c"><rect x="0" y="0" width="64" height="32"\/><rect x="0" y="32" width="32" height="16"\/><\/clipPath>/);
  assert.match(svg, /<g clip-path="url\(#c\)"><rect [^>]*fill="#070a24" mask="url\(#m\)"/, "the dark and its lights cut to the room's tiles");
  assert.match(svg, /<stop offset="0" stop-color="#000" stop-opacity="0.9"\/>/, "the middle of the light takes the dark away by its strength");
  assert.match(svg, /<stop offset="1" stop-color="#000" stop-opacity="0"\/>/, "and none at its edge");
  assert.match(svg, new RegExp(`stop-color="#ffc879" stop-opacity="${Math.round(0.9 * D.TINT * 100) / 100}"`), "a faint warmth, not a haze");
  assert.equal(D.darkSvg({ boxes: [], color: "#000" }), null);
  assert.equal(D.textHash(svg), D.textHash(svg));
  assert.notEqual(D.textHash(svg), D.textHash(svg.replace("0.9", "0.8")));
});

test("night: Settings → Office's switch off draws no night; the hidden office steps nothing and asks for no redraw", async () => {
  await fresh();
  const off = frameAt(at(23), { office: { night: false } }).nodes;
  assert.ok(!off.some((n) => n.kind === "night" || n.kind === "shine"));
  // On screen at night: one redraw at the city's pace; the step moves the city.
  const scene = sized(new Scene("window", { exts: MINE }), 900, 600);
  const cx = fakeCx();
  renderReady(scene, { ...args({ now: at(23) }), cx });
  assert.equal(cx.afters.length, 1);
  assert.ok([N.TRAFFIC_MS, N.PASS_MS].includes(cx.afters[0][0]), "at night a step only for the traffic: the city's lights blink natively");
  assert.ok(N.TRAFFIC_MS >= 2000, "the CPU rule: a step no more than every 2–4 s");
  // The city's lights are drawn with .frames (native, no redraw); the camera shows the CEO's windows.
  const close = sized(new Scene("window", { exts: MINE }), 900, 600);
  close.camera = { zoom: 4, x: 100, y: 40 };
  const ccx = fakeCx();
  renderReady(close, { ...args({ now: at(23) }), cx: ccx });
  assert.equal(ccx.pending.length >= 1, true, "the city's lights are worked out in a task, not in the render");
  await settle(ccx);
  assert.ok(ccx.notified >= 1, "and the office is drawn again when they are ready");
  const tree = nodeOf(renderReady(close, { ...args({ now: at(23) }), cx: fakeCx() }));
  const blinking = calls(tree, "frames").filter((c) => c.args[1] === N.CITY_MS);
  assert.ok(blinking.length > 3, "the windows' lights blink natively");
  assert.ok(blinking.every((c) => c.args[0].length === N.CITY_SLOTS));
  // By day only the clock, once a minute.
  N.resetNight();
  const dayScene = sized(new Scene("window", { exts: MINE }), 900, 600);
  const dcx = fakeCx();
  renderReady(dayScene, { ...args({ now: at(12) }), cx: dcx });
  assert.equal(dcx.afters[0][0], D.CLOCK_MS);
  // Hidden: no step, no timer, the city stays where it was.
  N.resetNight();
  const hidden = sized(new Scene("window", { exts: MINE }), 900, 600);
  const hcx = fakeCx();
  let stepped = 0;
  const step = N.night.step;
  N.night.step = (f) => { stepped += 1; return step(f); };
  try {
    renderReady(hidden, { ...args({ now: at(23), live: false }), cx: hcx });
    renderReady(hidden, { ...args({ now: at(23) + 10_000, live: false }), cx: hcx });
    assert.equal(stepped, 0, "nothing steps while hidden");
    assert.equal(hcx.afters.length, 0, "no redraw is asked for while hidden");
    renderReady(hidden, { ...args({ now: at(23) + 20_000, live: true }), cx: hcx });
    assert.equal(stepped, 1, "on screen again: it steps");
  } finally {
    N.night.step = step;
  }
});

test("night: the city's lights blink natively, sampled from the plugin's windowOps; a car or a plane passes in a few steps", async () => {
  await fresh();
  const t = at(23);
  // Find a step when a car or a plane passes some window.
  let when = null;
  for (let k = 0; k < 100 && when == null; k += 1) {
    const now = t + k * N.TRAFFIC_MS;
    const f = Math.floor(now / D.AMBIENT_MS);
    if (W.WORLD.furniture.some((w) => w.type === "window" && w.view === "outside" && D.traffic(w.w * 16, D.windowSeed(w) % 4, f, N.TRAFFIC_MS / D.AMBIENT_MS).length)) when = now;
  }
  assert.ok(when, "something passes within 50 minutes");
  const { frame } = frameAt(when);
  N.night.step(frame);
  N.night.step(frame);
  assert.ok(!N.night.nodes(frame).some((n) => n.blink), "no lights before they are worked out");
  const hcx = fakeCx();
  N.night.ui({ ...frame, live: false }, { cx: hcx });
  assert.equal(hcx.pending.length, 0, "hidden: nothing is worked out or written");
  const ccx = fakeCx();
  assert.deepEqual(N.night.ui(frame, { cx: ccx }), []);
  const asked = ccx.pending.length;
  N.night.ui(frame, { cx: ccx });
  assert.equal(ccx.pending.length, asked, "once, however many copies ask");
  await settle(ccx);
  const nodes = N.night.nodes(frame);
  const movers = nodes.filter((n) => n.kind === "city" && /^(car|plane)-/.test(n.id));
  assert.equal(movers.length, 1, "one at a time");
  assert.ok(!movers[0].glide, "no glide: it would redraw the window at every frame of the screen");
  assert.equal(N.night.stepMs(frame), N.PASS_MS, "it steps on while it passes");
  // It moves on step by step, then is gone, and the city waits for the next.
  const xs = [movers[0].x];
  let k = 1;
  for (; k < 40; k += 1) {
    const f = { ...frame, now: when + k * N.PASS_MS };
    N.night.step(f);
    const m = N.night.nodes(f).find((n) => n.id === movers[0].id);
    if (!m) break;
    xs.push(m.x);
  }
  assert.ok(xs.length >= 2 && xs.length <= Math.ceil(4000 / N.PASS_MS) + 1, `steps: ${xs.length}`);
  assert.ok(new Set(xs).size > 1 && (xs.every((x, i) => i === 0 || x >= xs[i - 1]) || xs.every((x, i) => i === 0 || x <= xs[i - 1])), "one way across");
  assert.equal(N.night.stepMs({ ...frame, now: when + k * N.PASS_MS }), N.TRAFFIC_MS, "then a step a minute");
  // Each light of the city: what art.windowOps shows at every CITY_MS of a loop, as .frames' steps.
  const win = W.WORLD.furniture.find((w) => w.type === "window" && w.view === "outside");
  const lights = nodes.filter((n) => n.kind === "city" && n.blink && n.id.startsWith(`city-${win.x}-${win.y}-`));
  assert.ok(lights.length >= 1 && lights.length <= 3, "a node per colour, not per pixel");
  for (const n of lights) {
    assert.equal(n.blink.ms, N.CITY_MS);
    assert.equal(n.blink.list.length, N.CITY_SLOTS);
    assert.match(n.color, /^#[0-9a-f]{6}$/i);
  }
  const clear = (o) => !N.windowCover(win).some(([a, b]) => o.x >= a && o.x < b);
  for (const slot of [0, 7, N.CITY_SLOTS - 1]) {
    const want = art.windowOps(win.w * 16, D.windowSeed(win) % 4, slot * (N.CITY_MS / D.AMBIENT_MS)).filter((o) => !/^(car|plane)/.test(o.color) && clear(o));
    const got = lights.flatMap((n) => n.blink.list[slot].split("\n").flatMap((line, dy) => [...line].flatMap((ch, i) => (ch === "\u2588" ? [[n.x + i - win.x * 16, n.y + dy - win.y * 16]] : []))));
    assert.deepEqual(got.sort(), want.map((o) => [o.x, o.y]).sort(), `step ${slot}`);
  }
  // The lights are worked out once: the next step gives the very same nodes.
  N.night.step({ ...frame, now: when + N.TRAFFIC_MS });
  const again = N.night.nodes({ ...frame, now: when + N.TRAFFIC_MS });
  assert.equal(again.find((n) => n.id === lights[0].id), lights[0]);
});

test("night: what stands in front of a window covers its city (the plugin's windowCover)", async () => {
  await fresh();
  const ceoWin = W.WORLD.furniture.find((f) => f.type === "window" && f.x === 2 && f.y === 0);
  assert.deepEqual(N.windowCover(ceoWin), [[0, 16]], "the CEO's bookshelf stands in front of its first pane");
  assert.deepEqual(N.windowCover(W.WORLD.furniture.find((f) => f.type === "window" && f.x === 9 && f.y === 0)), []);
  assert.deepEqual(N.clearOf([[0, 16], [30, 40]], 48), [[16, 30], [40, 48]]);
  assert.deepEqual(N.clearOf([], 32), [[0, 32]]);
  N.resetNight();
  const { frame } = frameAt(at(23));
  const ccx = fakeCx();
  N.night.ui(frame, { cx: ccx });
  await settle(ccx);
  assert.ok(N.night.nodes(frame).some((x) => x.kind === "city" && x.id.startsWith("city-2-0-")), "the CEO's first window has its lights");
  // A car or a plane past it, whenever one comes, stays on its clear glass.
  for (let k = 0; k < 2000; k += 1) {
    const f = { ...frame, now: at(23) + k * N.PASS_MS };
    N.night.step(f);
    for (const n of N.night.nodes(f).filter((x) => /^(car|plane)-2-0-/.test(x.id))) assert.ok(n.x - 32 >= 16, `a car or a plane over the shelf (${n.x})`);
  }
  for (let k = 0; k < 4; k += 1) {
    N.night.step({ ...frame, now: at(23) + k * N.TRAFFIC_MS });
    const nodes = N.night.nodes({ ...frame, now: at(23) + k * N.TRAFFIC_MS });
    for (const n of nodes.filter((x) => x.kind === "city" && x.id.startsWith("city-2-0-"))) {
      const first = Math.min(...n.blink.list.flatMap((t) => t.split("\n")).map((t) => t.search(/\S/)).filter((i) => i >= 0));
      assert.ok(n.x + first - 32 >= 16, `no city light over the bookshelf (${n.x + first})`);
    }
    const shine = nodes.filter((x) => x.kind === "shine" && x.item === ceoWin);
    assert.ok(shine.length >= 1 && shine.every((x) => x.cut && x.x >= 48), "the window's own lights only right of the shelf");
  }
});

// ---- skin packs

test("skin packs: Pixel Office's own, shipped as they are, load without a mistake; themes day and loft", async () => {
  const index = readPack("index.json");
  assert.equal(index.length, 11, "every pack the plugin ships");
  const { packs, errors } = await S.loadPacks((_folder, file) => readPack(file), [{ name: "skins" }]);
  assert.deepEqual(errors, []);
  assert.deepEqual(packs.map((p) => `${p.id}.json`), index);
  assert.ok(packs.find((p) => p.id === "robots").characters.length > 0, "characters are kept for the look picker");
  const themes = S.themesOf(packs);
  assert.deepEqual(themes.map((t) => [t.id, t.name]), [["day", "Дневной офис"], ["loft", "Тёмный лофт"]]);
  assert.equal(S.pickTheme(themes, "nope").id, "day");
  assert.deepEqual(S.themesOf(packs.filter((p) => p.id !== "day")).map((t) => t.id), ["day", "loft"], "day is always there, first");
  assert.equal(themes[1].floors["carpet-red"], "wood");
  const all = S.allVariants(packs);
  assert.ok(S.variantsFor(all, "floor").some((v) => v.id === "office-plus:carpet-purple"));
  assert.ok(S.variantsFor(all, "floor-lamp").some((v) => v.id === "lights:mint-lamp" && v.light.color === "#b8ffd8"));
  assert.equal(S.variantsFor(all, "desk")[0].id, "builtin:desk:plain", "the built-in looks first");
});

test("skin packs: a mistake is a line naming the file and the field; the rest of the pack loads", () => {
  const { pack, errors } = S.parsePack({
    format: 1, id: "neon", name: "Неон",
    variants: [
      { id: "ok", name: "Розовый диван", target: "sofa", palette: { sofa: "#ff4fd8" } },
      { id: "bad colour", name: "x", target: "sofa", palette: { sofa: "pink" } },
      { id: "no-target", name: "x", target: "spaceship", palette: { sofa: "#ffffff" } },
      { id: "floor-no-base", name: "x", target: "floor", palette: { wood: "#ffffff" } },
      { id: "lamp-light", name: "x", target: "sofa", light: { color: "#ffffff" } },
      { id: "sprite", name: "Пиксели", target: "plant", sprite: { w: 2, h: 2, legend: { a: "@leaf" }, rows: ["a.", ".a"] } },
      { id: "sprite-bad", name: "x", target: "plant", sprite: { w: 2, h: 2, legend: { a: "@leaf" }, rows: ["ab", ".a"] } },
      { id: "ok", name: "дубль", target: "sofa", palette: { sofa: "#000000" } },
      { id: "empty", name: "Пусто", target: "sofa" },
    ],
  }, "skins/neon.json");
  assert.deepEqual(pack.variants.map((v) => v.id), ["neon:ok", "neon:sprite"]);
  for (const field of ["variants[1].id", "variants[1].palette.sofa", "variants[2].target", "variants[3].base", "variants[4].light", "variants[6].sprite.rows[0]", "variants[7].id", "variants[8]"]) {
    assert.ok(errors.some((e) => e.startsWith(`skins/neon.json: ${field}:`)), field);
  }
  assert.equal(S.parsePack({ format: 1, id: "builtin", name: "x" }, "f").pack, null, "builtin is reserved");
  assert.equal(S.parsePack([], "f").pack, null);
  const bad = S.parsePack({ format: 1, id: "t", name: "T", theme: { palette: { wood: "brown" }, floors: { wood: "lava" }, furniture: { rug: "green" } } }, "f");
  assert.equal(bad.pack.theme, null);
  assert.equal(bad.errors.length, 3);
});

test("decor choices: a room's part, one thing or all, a lamp off; a gone pack's choice is dropped", () => {
  let d = S.emptyDecor();
  d = S.chooseRoom(d, "ceo", "floor", "builtin:floor:marble");
  d = S.chooseRoom(d, "ceo", "wall", "office-plus:mint");
  d = S.chooseItems(d, ["a", "b"], "office-plus:green-sofa");
  d = S.switchLight(d, "lamp", false);
  assert.deepEqual(S.serializeDecor(d), { v: 1, rooms: { ceo: { floor: "builtin:floor:marble", wall: "office-plus:mint" } }, items: { a: "office-plus:green-sofa", b: "office-plus:green-sofa" }, off: ["lamp"] });
  assert.deepEqual(S.switchLight(d, "lamp", true).off, []);
  assert.deepEqual(S.chooseRoom(S.chooseRoom(d, "ceo", "floor", null), "ceo", "wall", null).rooms, {});
  const known = new Set(["builtin:floor:marble"]);
  assert.deepEqual(S.parseDecor(S.serializeDecor(d), known), { rooms: { ceo: { floor: "builtin:floor:marble" } }, items: {}, off: ["lamp"] });
  assert.deepEqual(S.parseDecor("junk"), S.emptyDecor());
});

// ---- the decor extension

const floorNode = (nodes, room) => nodes.find((n) => n.kind === "floor" && n.room === room);

test("decor: off, clicks are main.js's; on (button or office.decor), a click selects, a pick saves and shows", async () => {
  await fresh();
  const cx = fakeCx();
  const { frame, nodes } = frameAt(at(12));
  const lounge = floorNode(nodes, "lounge");
  assert.equal(Dc.decor.clickable(lounge, frame), undefined, "out of the mode: nothing taken");
  assert.equal(Dc.decor.click(lounge, frame, cx), undefined);
  // The button switches it on.
  const [button] = Dc.decor.ui(frame, { theme: {}, cx, place: "window" });
  nodeOf(button).handlers.on_click({}, cx);
  assert.equal(Dc.decorating(), true);
  assert.equal(Dc.decor.clickable(lounge, frame), true);
  assert.equal(Dc.decor.clickable({ kind: "night", id: "night-x" }, frame), false, "the night's tone isn't a thing to dress");
  assert.equal(Dc.decor.click(lounge, frame, cx), true);
  assert.match(Dc.decor.tooltip(lounge, frame), /floor and walls/);
  const panel = nodeOf(Dc.decor.ui(frame, { theme: {}, cx, place: "window" })[1]);
  assert.ok(byId(panel, "decor-floor-builtin:floor:marble"), "the floors one may pick");
  assert.ok(byId(panel, "decor-floor-office-plus:carpet-purple"), "and the packs'");
  // Colours GPUI takes: #rgb, #rrggbb, #rrggbbaa (or the theme's, here "theme.<name>"); "transparent" is not one.
  for (const k of ["bg", "border_color", "text_color"]) for (const c of calls(panel, k)) assert.match(String(c.args[0]), /^(#[0-9a-f]{3}|#[0-9a-f]{6}|#[0-9a-f]{8}|theme\..+)$/i, `${k}(${c.args[0]})`);
  byId(panel, "decor-floor-builtin:floor:marble").handlers.on_click({}, cx);
  assert.deepEqual(host.shared[S.DECOR].rooms, { lounge: { floor: "builtin:floor:marble" } });
  const after = frameAt(at(12)).nodes;
  assert.equal(floorNode(after, "lounge").floor, "marble");
  assert.equal(floorNode(after, "ceo").floor, W.room("ceo").floor, "other rooms as built");
  // A pack's floor: its base kind, and the pack's look for the scene's picture of it.
  Dc.pick("floor", "office-plus:carpet-purple");
  const purple = floorNode(frameAt(at(12)).nodes, "lounge");
  assert.equal(purple.floor, "carpet-blue");
  assert.equal(purple.variant, "office-plus:carpet-purple", "rooms.js paints the patch in the pack's look");
  // Off again: clicks go back to main.js.
  assert.equal(Dc.decor.command("decor", frame, cx), true);
  assert.equal(Dc.decorating(), false);
  assert.equal(Dc.decor.clickable(lounge, frame), undefined);
});

test("decor: a thing's look, «Same for all», a lamp switched off goes dark at night", async () => {
  await fresh();
  const cx = fakeCx();
  const { frame, nodes } = frameAt(at(12));
  Dc.setMode(true);
  const sofas = W.WORLD.furniture.filter((f) => f.type === "sofa");
  const sofa = nodes.find((n) => n.kind === "thing" && n.item === sofas[0]);
  Dc.decor.click(sofa, frame, cx);
  Dc.pick("item", "office-plus:green-sofa");
  assert.equal(host.shared[S.DECOR].items[S.itemKey(sofas[0])], "office-plus:green-sofa");
  const again = frameAt(at(12)).nodes.filter((n) => n.kind === "thing" && n.item.type === "sofa");
  assert.equal(again.find((n) => n.item === sofas[0]).variant, "office-plus:green-sofa", "art is asked for the look");
  assert.equal(again.find((n) => n.item === sofas[1]).variant, undefined);
  Dc.sameForAll();
  assert.ok(sofas.every((s) => host.shared[S.DECOR].items[S.itemKey(s)] === "office-plus:green-sofa"));
  // A lamp: the panel offers its light; off, no glow at night.
  const lamp = W.WORLD.furniture.find((f) => f.type === "floor-lamp");
  assert.equal(Dc.decor.command(`decor-item-${S.itemKey(lamp)}`, frame, cx), true);
  const panel = nodeOf(Dc.decor.ui(frame, { theme: {}, cx, place: "window" })[1]);
  assert.ok(texts(panel).some((t) => t.startsWith("Light: on")));
  assert.ok(texts(panel).some((t) => t.startsWith("Same for all")));
  byId(panel, "decor-light").handlers.on_click({}, cx);
  assert.deepEqual(host.shared[S.DECOR].off, [S.itemKey(lamp)]);
  N.resetNight();
  const night = (await nightAt(at(23))).nodes;
  const lit = D.collectLights({ on: true }).find((x) => x.key === D.itemKey(lamp));
  assert.ok(!darkOf(night, lamp.room).svg.includes(`cx="${lit.x}" cy="${lit.y}"`), "switched off: its room stays dark there");
  assert.notEqual(night.find((n) => n.kind === "thing" && n.item === lamp).state.lit, true, "its picture unlit");
  const shines = N.shining("night");
  assert.deepEqual([...new Set(shines.map((x) => x.item.type))], ["window"], "only the windows' city is drawn over the dark: a lamp's own light shows it");
  assert.ok(shines.every((x) => x.state.glowOnly && x.state.seed === D.windowSeed(x.item)));
  const other = W.WORLD.furniture.find((f) => f.type === "floor-lamp" && f !== lamp);
  const otherLit = D.collectLights({ on: true }).find((x) => x.key === D.itemKey(other));
  assert.ok(darkOf(night, other.room).svg.includes(`cx="${otherLit.x}" cy="${otherLit.y}"`), "the other floor lamps light their rooms");
  // A pack lamp's own light colour.
  Dc.decor.command(`decor-look-lights:mint-lamp`, frame, cx);
  Dc.switchLamp();
  N.resetNight();
  const mint = darkOf((await nightAt(at(23))).nodes, lamp.room);
  assert.ok(mint.svg.includes('stop-color="#b8ffd8"'), "its light the pack's colour");
});

test("decor: someone opens the look picker; an animal's coat and its being there are saved in the animals' key", async () => {
  await fresh();
  const cx = fakeCx();
  const { frame } = frameAt(at(12));
  Dc.setMode(true);
  assert.equal(Dc.decor.click({ kind: "person", key: "bot:cto", x: 0, y: 0, w: 16, h: 26 }, frame, cx), true);
  assert.deepEqual(host.runs.at(-1), ["office.look-bot:cto", undefined]);
  Dc.decor.click({ kind: "animal", animal: "cat-ryzhik", species: "cat", coat: "ginger", x: 0, y: 0, w: 16, h: 16 }, frame, cx);
  const panel = nodeOf(Dc.decor.ui(frame, { theme: {}, cx, place: "window" })[1]);
  byId(panel, "decor-pet-on").handlers.on_click({}, cx);
  assert.equal(host.shared["quoterm.office.animals"]["cat-ryzhik"].off, true);
  assert.equal(Dc.decor.clickable({ kind: "sign" }, frame), false);
  // With the life extension's animals: their roster, coats with pictures, its recoat and toggle.
  const calls = [];
  await Dc.loadPets(async () => [
    { zoo: { roster: () => [{ id: "cat-ryzhik", name: "Рыжик", species: "cat", speciesName: "Кот", coat: "ginger", coats: art.coats("cat") }], species: [] } },
    { PETS: "quoterm.office.animals", petChoices: (raw) => ({ ...(raw ?? {}) }), recoat: (c, id, coat, list) => (calls.push(["recoat", id, coat, list.length]), { ...c, [id]: { ...(c[id] ?? {}), coat } }), toggle: (c, id) => (calls.push(["toggle", id]), { ...c, [id]: { off: !c[id]?.off } }) },
  ]);
  const withPets = nodeOf(Dc.decor.ui(frame, { theme: {}, cx, place: "window" })[1]);
  assert.ok(texts(withPets).includes("Рыжик") && texts(withPets).includes("Кот"));
  assert.ok(byId(withPets, "decor-coat-grey"), "every coat of its species");
  assert.ok(calls.length === 0);
  byId(withPets, "decor-coat-grey").handlers.on_click({}, cx);
  assert.deepEqual(calls, [["recoat", "cat-ryzhik", "grey", 1]]);
  assert.equal(host.shared["quoterm.office.animals"]["cat-ryzhik"].coat, "grey");
  assert.ok(calls.length === 1 && byId(withPets, "decor-pet-on"));
  await Dc.loadPets(async () => { throw new Error("no life extension"); });
});

test("decor: no step and no timer of its own; the panel only while the mode is on", async () => {
  await fresh();
  assert.equal(Dc.decor.step, undefined);
  assert.equal(Dc.decor.stepMs, undefined);
  const { frame } = frameAt(at(12));
  assert.equal(Dc.decor.ui(frame, { theme: {}, cx: fakeCx() }).length, 1, "just the button");
  Dc.setMode(true);
  const [, panel] = Dc.decor.ui(frame, { theme: {}, cx: fakeCx() });
  assert.ok(texts(nodeOf(panel)).some((t) => t.startsWith("Click a room")));
  assert.equal(Dc.decor.nodes(frame).length, 0, "nothing selected, no outline");
  Dc.decor.command("decor-room-ceo", frame, fakeCx());
  assert.equal(Dc.decor.nodes(frame).length, 4, "the selection's outline");
});

test("decor: the packs are read once, the first time the office is on screen, as the plugin reads its skins/; again after a reload", async () => {
  await fresh({ packs: false });
  const mine = "/home/me/.config/quoterm/office/skins";
  // The person's skins/ is the plugin's: their index.json lists what loads; a file they don't have is the built-in one.
  host.files[`${mine}/index.json`] = JSON.stringify(["day.json", "loft.json", "mine.json"]);
  host.files[`${mine}/mine.json`] = JSON.stringify({ format: 1, id: "mine", name: "Моя тема", theme: { palette: { wood: "#112233" }, floors: { wood: "marble" } }, variants: [{ id: "pink", name: "Розовый", target: "sofa", palette: { sofa: "#ff88cc" } }] });
  const cx = fakeCx();
  const { frame } = frameAt(at(12), { live: false });
  Dc.decor.ui(frame, { theme: {}, cx });
  assert.equal(cx.pending.length, 0, "hidden: nothing is read");
  frame.live = true;
  Dc.decor.ui(frame, { theme: {}, cx });
  Dc.decor.ui(frame, { theme: {}, cx });
  await settle(cx);
  assert.equal(host.reads.filter((p) => p.endsWith("/skins/index.json")).length, 1, "the index once");
  assert.deepEqual(host.shared[S.THEMES], [{ id: "day", name: "Дневной офис" }, { id: "loft", name: "Тёмный лофт" }, { id: "mine", name: "Моя тема" }]);
  // The person's own pack isn't in the art's: art gets its palette, not an id; a built-in one, its id.
  const packs = Dc.packsNow().packs;
  assert.deepEqual(Dc.artVariant(packs.find((p) => p.id === "mine").variants[0]), { base: undefined, palette: { sofa: "#ff88cc" }, sprite: undefined });
  assert.equal(Dc.artVariant({ id: "loft:x", pack: "loft" }), "loft:x");
  // A reload (office.reload, or a change in the folder: config.js) reads them again.
  host.files[`${mine}/index.json`] = JSON.stringify(["day.json"]);
  config.reload();
  assert.equal(Dc.packsNow().ready, false);
  Dc.decor.ui(frame, { theme: {}, cx });
  await settle(cx);
  assert.deepEqual(host.shared[S.THEMES].map((t) => t.id), ["day"], "loft and mine are gone with the index");
});

// ---- themes

test("themes: day leaves the building as it is; loft remaps floors, rugs cream and cactuses, furniture in its palette", async () => {
  await fresh();
  assert.equal(Th.themes.enabled({ office: {} }), false, "day: the extension is off");
  const { nodes } = frameAt(at(12), { office: { theme: "loft" } });
  const ceo = floorNode(nodes, "ceo");
  assert.equal(W.room("ceo").floor, "carpet-red");
  assert.equal(ceo.floor, "wood", "loft draws the red carpet as wood");
  assert.equal(ceo.theme, "loft", "rooms.js paints the floor in loft's palette");
  assert.ok(nodes.filter((n) => n.kind === "shell").every((n) => n.theme === "loft"), "and the walls and doors");
  assert.ok(nodes.filter((n) => n.kind === "thing").every((n) => n.theme === "loft"), "art paints the furniture in loft's palette");
  const rug = nodes.find((n) => n.kind === "thing" && n.item.type === "rug" && n.item.variant !== "cream");
  assert.equal(rug, undefined, "every rug cream");
  assert.ok(nodes.filter((n) => n.kind === "thing" && n.item.type === "plant").every((n) => n.item.variant === "cactus"));
  // What the person dressed keeps its look.
  Dc.setMode(true);
  Dc.decor.command("decor-room-ceo", {}, fakeCx());
  Dc.pick("floor", "builtin:floor:carpet-red");
  assert.equal(floorNode(frameAt(at(12), { office: { theme: "loft" } }).nodes, "ceo").floor, "carpet-red", "a picked red carpet isn't paved with wood");
  // A pack's own theme: art gets its palette.
  assert.equal(Th.artTheme({ id: "loft" }), "loft");
  assert.deepEqual(Th.artTheme({ id: "mine", palette: { wood: "#000000" } }), { id: "mine", palette: { wood: "#000000" } });
});

test("office.night-on|off and office.theme-<id> change Settings → Office's choice, keeping the rest", async () => {
  await fresh();
  host.shared["quoterm.office"] = { place: "bottom", scale: 3 };
  assert.equal(Dc.decor.command("night-off", {}, fakeCx()), true);
  assert.equal(host.shared["quoterm.office"].night, false);
  assert.equal(host.shared["quoterm.office"].place, "bottom");
  assert.equal(host.shared["quoterm.office"].scale, 3);
  Dc.decor.command("theme-loft", {}, fakeCx());
  assert.equal(host.shared["quoterm.office"].theme, "loft");
  Dc.decor.command("night-on", {}, fakeCx());
  assert.equal(host.shared["quoterm.office"].night, true);
  assert.equal(Dc.decorating(), false, "these don't switch decor on");
});

test("Settings → Office: the theme and the night are kept by pref()", () => {
  assert.equal(pref({}).theme, "day");
  assert.equal(pref({ theme: "loft" }).theme, "loft");
  assert.equal(pref({ theme: "Bad Id!" }).theme, "day");
  assert.equal(pref({}).night, true);
  assert.equal(pref({ night: false }).night, false);
});

test("the extensions: decor and themes restyle first, night draws over", () => {
  assert.deepEqual(EXTENSIONS.map((e) => e.id).filter((id) => ["decor", "themes", "night"].includes(id)), ["decor", "themes", "night"]);
  assert.ok(L.Z.night > L.depth(W.SIZE.height), "the night covers whoever stands lowest");
  assert.ok(L.Z.glow > L.Z.night && L.Z.sign > L.Z.glow, "lights over the dark, signs over the lights");
});

test("the building's own nodes stay pure: decor and night change them only through their extensions", () => {
  const plain = buildingNodes({});
  assert.ok(plain.every((n) => n.kind !== "night" && n.kind !== "shine"));
  assert.ok(!plain.some((n) => n.picked));
});
