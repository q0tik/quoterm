// «Life» and the animals (lib/scene/ext): who strolls where and why, what
// the switches do, and that nothing moves while the office is hidden.
import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeCx, host, resetHost, renderReady } from "./stubs/host.mjs";

const W = await import("../../../defaults/mods/office/lib/scene/world.js");
const L = await import("../../../defaults/mods/office/lib/scene/layers.js");
const { findPath } = await import("../../../defaults/mods/office/lib/scene/path.js");
const { assignDesks, placePeople } = await import("../../../defaults/mods/office/lib/scene/people.js");
const { Scene } = await import("../../../defaults/mods/office/lib/scene/index.js");
const { EXTENSIONS } = await import("../../../defaults/mods/office/lib/scene/ext/index.js");
const walk = await import("../../../defaults/mods/office/lib/scene/ext/walk.js");
const LF = await import("../../../defaults/mods/office/lib/scene/ext/life.js");
const AN = await import("../../../defaults/mods/office/lib/scene/ext/animals.js");
const SP = await import("../../../defaults/mods/office/lib/scene/ext/species.js");
const P = await import("../../../defaults/mods/office/lib/place.js");
const PACKS = new URL("../../../defaults/mods/office/packs/", import.meta.url);
const readPack = (rel) => JSON.parse(readFileSync(new URL(rel, PACKS), "utf8"));
W.useMap(readPack("map.json"));
// The built-in animals, read as the office reads them (the plugin's reader).
const { species: SPECIES, errors: SPECIES_ERRORS } = await SP.loadSpecies(async (file) => readPack(`animals/${file}`), AN.paletteKeys());
const ROSTER = SP.roster(SPECIES);
const newZoo = (seed, extra = {}) => new AN.Zoo({ random: walk.seededRandom(seed), species: SPECIES, ...extra });

const person = (key, extra = {}) => ({ key, kind: "agent", name: key, bot: null, zone: "desk", look: 0, kids: [], needs: null, ...extra });
const bot = (id, extra = {}) => person(`bot:${id}`, { kind: "bot", bot: id, name: id, ...extra });
const roomKind = (t) => W.roomAt(t.x, t.y)?.kind;
const DOOR = W.WORLD.doors.find((d) => d.owner);

/** A frame as the scene makes it: the building's spots for these people, at `now`. */
function frameOf(people, now, extra = {}) {
  const desks = assignDesks(people);
  return { now, live: true, people, spots: placePeople(people, desks), desks, office: {}, ...extra };
}

/** Plays `life` from `t0` to `t1`, a redraw every `every` ms; returns each frame's spot of `key`. */
function play(life, people, t0, t1, every, key, extra = {}) {
  const out = [];
  for (let now = t0; now <= t1; now += every) {
    const f = frameOf(people, now, extra);
    life.step(f);
    const p = people.find((x) => x.key === key);
    out.push({ now, spot: life.place(p, f.spots.get(key), f) });
  }
  return out;
}

/** Every tile a straight glide from `a` to `b` crosses. */
function crossed(a, b) {
  const out = [];
  const dx = Math.sign(b.x - a.x);
  const dy = Math.sign(b.y - a.y);
  assert.ok(dx === 0 || dy === 0, `a leg is straight: ${JSON.stringify([a, b])}`);
  for (let x = a.x, y = a.y; ; x += dx, y += dy) {
    out.push({ x, y });
    if (x === b.x && y === b.y) break;
  }
  return out;
}

test("walks: a path cut at its corners, every leg one straight line, a leg's time by its length", () => {
  const path = [{ x: 1, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 2 }];
  assert.deepEqual(walk.corners(path, { x: 0, y: 0 }), [{ x: 2, y: 0 }, { x: 2, y: 2 }, { x: 3, y: 2 }]);
  assert.deepEqual(walk.corners(path, { x: 1, y: -1 }), [{ x: 1, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 3, y: 2 }], "a turn on the first step is a corner too");
  const legs = walk.legsTo({ x: 5, y: 9 }, { x: 40, y: 20 }, 3);
  let at = { x: 5, y: 9 };
  for (const l of legs) {
    for (const t of crossed(at, l)) assert.ok(W.walkable(t.x, t.y, true), `through ${t.x},${t.y}`);
    const tiles = Math.abs(l.x - at.x) + Math.abs(l.y - at.y);
    assert.equal(l.ms, Math.max(300, Math.round((tiles / 3) * 1000)));
    at = l;
  }
  assert.deepEqual([at.x, at.y], [40, 20]);
  assert.equal(walk.legsTo({ x: 5, y: 9 }, { x: 0, y: 0 }, 3), null, "no way into a wall");
  const W0 = walk.WAVE_EVERY_MS;
  const w = new walk.Walk([{ x: 1, y: 0, ms: 500 }, { x: 1, y: 3, ms: 900 }], W0 - 5000);
  assert.equal(w.waiting, true, "waits for its wave");
  w.advance(W0 - 10);
  assert.equal(w.i, -1);
  w.advance(W0);
  assert.equal(w.i, 0);
  assert.equal(w.gliding(W0 + 100), true);
  w.advance(W0 + 200);
  assert.equal(w.i, 0, "the leg isn't done");
  w.advance(W0 + 500);
  w.advance(W0 + 500);
  assert.equal(w.i, 1, "one leg at a time, the same time moves it once");
  assert.equal(w.done(W0 + 1399), false);
  assert.equal(w.done(W0 + 1400), true);
  // A late redraw: the first leg shows late, and the next one waits for it to end.
  const late = new walk.Walk([{ x: 1, y: 0, ms: 500 }, { x: 1, y: 3, ms: 900 }], W0 - 5000);
  late.advance(W0 + 2000);
  late.advance(W0 + 2100);
  assert.equal(late.i, 0, "never past a leg still under way");
  late.advance(W0 + 2500);
  assert.equal(late.i, 1);
  assert.equal(walk.waitFor(5000, 4900), walk.STEP_MIN_MS, "between waves never sooner than 2 s");
  assert.equal(walk.waitFor(9000, 1000), 8000);
  assert.equal(walk.waitFor(1000, 900), 300, "in a wave, the next corner (FRAME_MIN_MS at least)");
  assert.equal(walk.waitFor(walk.WAVE_EVERY_MS, walk.WAVE_EVERY_MS - 100), 300, "a wave's start");
  assert.equal(walk.waitFor(Infinity, 0), null);
  // Waves: short, rare; a walk leaves only in one and every leg ends inside it.
  assert.ok(walk.WAVE_MS / walk.WAVE_EVERY_MS <= 0.1, "the office moves at most a tenth of the time");
  assert.equal(walk.departure(5000), walk.WAVE_EVERY_MS);
  assert.equal(walk.departure(walk.WAVE_EVERY_MS + 100), walk.WAVE_EVERY_MS + 100);
  const long = walk.legsTo({ x: 5, y: 9 }, { x: 40, y: 20 }, 4);
  assert.ok(long.every((l) => l.ms <= walk.WAVE_MS), "a long leg is cut to fit a wave");
  const plan = walk.timetable(long, 5000);
  for (const l of plan) {
    assert.ok(walk.inWave(l.start), `starts in a wave: ${l.start}`);
    assert.ok((l.start % walk.WAVE_EVERY_MS) + l.ms <= walk.WAVE_MS, "ends in it");
  }
  for (let i = 1; i < plan.length; i += 1) assert.ok(plan[i].start >= plan[i - 1].start + plan[i - 1].ms, "one after another");
});

test("life: rest stops only in shared rooms, waiting by the person's door, home stops in each office", () => {
  const s = LF.stopsOf();
  assert.ok(s.rest.length >= 10);
  for (const t of s.rest) {
    assert.ok(["lounge", "reception", "corridor"].includes(roomKind(t)), `${t.doing} at ${t.x},${t.y}`);
    assert.ok(W.walkable(t.x, t.y, true));
  }
  for (const what of ["at the coffee machine", "watching the fish", "looking into the fridge", "on the sofa", "in the kitchen"]) assert.ok(s.rest.some((t) => t.doing === what), what);
  assert.ok(s.wait.length >= 6);
  for (const t of s.wait) {
    assert.equal(roomKind(t), "reception");
    assert.ok(Math.abs(t.x - DOOR.x) + Math.abs(t.y - DOOR.y) <= 7 || t.doing.includes("fish"));
    assert.equal(t.pose, "wait");
  }
  const offices = W.WORLD.rooms.filter((r) => r.kind === "clevel" && W.WORLD.desks.some((d) => d.room === r.id));
  for (const r of offices) {
    const list = s.home.get(r.id);
    assert.ok(list?.length >= 3, r.id);
    for (const t of list) assert.equal(W.roomAt(t.x, t.y).id, r.id);
    for (const pose of ["phone", "rock", "feet"]) assert.ok(list.some((t) => t.pose === pose), `${r.id} ${pose}`);
  }
  assert.ok([...s.home.values()].flat().some((t) => t.pose === "ball"));
  assert.ok([...s.home.values()].flat().some((t) => t.pose === "water"));
});

test("life: whoever works stays at the desk; a real status drops the routine at once", () => {
  const life = new LF.Life({ random: walk.seededRandom(1) });
  const busy = person("w", { zone: "desk" });
  const f = frameOf([busy], 1000);
  const desk = f.spots.get("w");
  assert.equal(life.place(busy, desk, f), desk);
  assert.equal(life.routines.size, 0);
  // Resting, a while: on a routine and away from the sofa.
  const r = person("r", { zone: "lounge" });
  const frames = play(life, [r], 0, 60000, 500, "r");
  assert.ok(life.routines.has("r"));
  assert.ok(frames.some((x) => x.spot.tx !== frames[0].spot.tx || x.spot.ty !== frames[0].spot.ty), "it went somewhere");
  // Now it works: back at its desk, no routine.
  const working = { ...r, zone: "desk" };
  const g = frameOf([working], 61000);
  const back = life.place(working, g.spots.get("r"), g);
  assert.equal(back, g.spots.get("r"));
  assert.equal(back.zone, "desk");
  assert.equal(life.routines.has("r"), false);
  // A sign of trouble in the lounge is a status too: it stays put.
  const sad = person("s", { zone: "lounge", needs: "blocked" });
  assert.equal(LF.modeFor(sad, { zone: "lounge", free: true }), null);
  assert.equal(LF.modeFor(person("q", { zone: "queue" }), { zone: "queue", free: true }), "wait");
  assert.equal(LF.modeFor(person("d"), { zone: "desk", free: false }), null);
  assert.equal(LF.modeFor(person("l", { zone: "lounge" }), { zone: "lounge", free: false }), null, "only what the building marks free moves");
});

test("life: a resting person strolls by the building's ways, a leg per glide, and stays a while", () => {
  const life = new LF.Life({ random: walk.seededRandom(7) });
  const r = person("r", { zone: "lounge" });
  const frames = play(life, [r], 0, 240000, 300, "r");
  let prev = { x: frames[0].spot.tx, y: frames[0].spot.ty };
  let moves = 0;
  const stops = new Set(LF.stopsOf().rest.map(walk.tkey));
  let visited = 0;
  for (const { spot } of frames) {
    const at = { x: spot.tx, y: spot.ty };
    if (walk.tkey(at) !== walk.tkey(prev)) {
      moves += 1;
      for (const t of crossed(prev, at)) assert.ok(W.walkable(t.x, t.y, true), `never through a wall: ${t.x},${t.y}`);
      assert.ok(spot.glide >= 300, "a move is a glide");
      assert.equal(spot.glide, Math.max(300, Math.round(((Math.abs(at.x - prev.x) + Math.abs(at.y - prev.y)) / LF.SPEED) * 1000)));
    }
    if (!spot.walking && stops.has(walk.tkey(at))) visited += 1;
    // On the way the shortest walk may cross another room; where they stop is a shared one.
    if (!spot.walking) assert.ok(["lounge", "reception", "corridor"].includes(W.roomAt(at.x, at.y)?.kind), `stops in shared rooms: ${at.x},${at.y}`);
    prev = at;
  }
  assert.ok(moves >= 4, `moves: ${moves}`);
  assert.ok(visited > 10, "and stays at the stops");
  const at = frames.find((x) => !x.spot.walking && x.spot.doing && x.spot.doing !== "walking about");
  assert.ok(at, "a stop says what they do there");
});

test("life: someone waiting paces the reception by the person's door, sign up", () => {
  const life = new LF.Life({ random: walk.seededRandom(3) });
  const q = person("q", { zone: "queue", needs: "ask" });
  const frames = play(life, [q], 0, 120000, 300, "q");
  const places = new Set();
  for (const { spot } of frames) {
    assert.equal(W.roomAt(spot.tx, spot.ty).kind, "reception");
    if (!spot.walking) {
      assert.equal(spot.pose, "wait");
      places.add(`${spot.tx},${spot.ty}`);
    }
    assert.ok(Math.abs(spot.tx - DOOR.x) + Math.abs(spot.ty - DOOR.y) <= 8);
  }
  assert.ok(places.size >= 3, `paces: ${[...places]}`);
});

test("life: a bot with an office rests there too: phone, rocking, feet up, a plant, the window, a ball", () => {
  const life = new LF.Life({ random: walk.seededRandom(11) });
  const b = bot("cto", { zone: "lounge" });
  const desks = new Map([["bot:cto", "office-2.desk"]].filter(([, id]) => W.WORLD.desks.some((d) => d.id === id)));
  const id = desks.get("bot:cto") ?? W.WORLD.desks.find((d) => W.room(d.room).kind === "clevel").id;
  const room = W.WORLD.desks.find((d) => d.id === id).room;
  const deskMap = new Map([["bot:cto", id]]);
  const poses = new Set();
  for (let now = 0; now <= 900000; now += 400) {
    const f = { ...frameOf([b], now), desks: deskMap };
    const s = life.place(b, f.spots.get("bot:cto"), f);
    if (!s.walking && W.roomAt(s.tx, s.ty)?.id === room) poses.add(s.pose);
  }
  assert.ok(poses.size >= 3, `at home: ${[...poses]}`);
  assert.ok([...poses].some((p) => ["phone", "rock", "feet"].includes(p)));
});

test("life: people resting together chat in clouds after each wave, one at a time, then quiet", () => {
  const two = [{ key: "a", x: 10, y: 10 }, { key: "b", x: 11, y: 11 }];
  const E = walk.WAVE_EVERY_MS;
  const said = [];
  for (let t = 0; t < E; t += 500) said.push([t, LF.chatClouds(two, 5 * E + t)]);
  for (const [, m] of said) assert.ok(m.size <= 1, "one speaks at a time");
  for (const [t, m] of said) {
    const chatting = t >= walk.WAVE_MS && t < walk.WAVE_MS + LF.CHAT_TURNS * LF.CHAT_TURN_MS;
    assert.equal(m.size, chatting ? 1 : 0, `at ${t}`);
  }
  const speakers = new Set(said.flatMap(([, m]) => [...m.keys()]));
  assert.equal(speakers.size, 2, "they take turns");
  assert.ok(said.every(([, m]) => [...m.values()].every((i) => LF.CHAT_ICONS.includes(i))));
  assert.equal(LF.chatClouds([{ key: "a", x: 10, y: 10 }, { key: "b", x: 20, y: 10 }], 5 * E + walk.WAVE_MS).size, 0, "too far apart to talk");
  assert.equal(LF.chatClouds([{ key: "a", x: 10, y: 10 }], 5 * E + walk.WAVE_MS).size, 0);
  // A chat costs a redraw a turn and one to end it, then nothing until the next wave.
  assert.equal(LF.nextChat(5 * E + walk.WAVE_MS + 10), 5 * E + walk.WAVE_MS + LF.CHAT_TURN_MS);
  assert.equal(LF.nextChat(5 * E + walk.WAVE_MS + LF.CHAT_TURNS * LF.CHAT_TURN_MS), 6 * E + walk.WAVE_MS);
  // Through the extension: two on the sofas side by side, a cloud node over one.
  const life = new LF.Life({ random: () => 0.99 });
  const people = [person("a", { zone: "lounge" }), person("b", { zone: "lounge" })];
  let clouds = 0;
  for (let now = 0; now < 2 * walk.WAVE_EVERY_MS; now += 1000) {
    const f = frameOf(people, now);
    const spots = new Map(people.map((p) => [p.key, life.place(p, f.spots.get(p.key), f)]));
    const n = life.nodes({ ...f, spots });
    clouds += n.length;
    for (const c of n) {
      assert.equal(c.kind, "cloud");
      assert.ok(c.z > L.Z.depth && c.z < L.Z.sign);
    }
  }
  assert.ok(clouds > 0);
});

test("life: someone resting alone leaves only at a wave: every look is for a wave", () => {
  const life = new LF.Life({ random: walk.seededRandom(8) });
  const r = person("r", { zone: "lounge" });
  for (let now = 0; now < 300000; now += 250) {
    const f = frameOf([r], now);
    life.place(r, f.spots.get("r"), f);
    const ms = life.stepMs(f);
    assert.ok(walk.inWave(now + ms) || walk.inWave(now + ms - walk.WAVE_TAIL_MS), `looks at ${now + ms}, between waves`);
  }
});

test("life: between waves steps no sooner than every 2 s, and only while someone has a routine", () => {
  const life = new LF.Life({ random: walk.seededRandom(5) });
  const f0 = frameOf([person("w", { zone: "desk" })], 0);
  life.place(f0.people[0], f0.spots.get("w"), f0);
  assert.equal(life.stepMs(f0), null, "nobody free: no timer");
  const people = [person("a", { zone: "lounge" }), person("b", { zone: "lounge" }), person("q", { zone: "queue" })];
  for (let now = 0; now < 120000; now += 250) {
    const f = frameOf(people, now);
    for (const p of people) life.place(p, f.spots.get(p.key), f);
    const ms = life.stepMs(f);
    assert.ok(ms >= walk.STEP_MIN_MS || (ms >= 300 && (walk.inWave(now + ms) || walk.inWave(now + ms - walk.WAVE_TAIL_MS))), `${ms} at ${now}`);
  }
});

test("life: hidden, nothing moves; shown again, it goes on", () => {
  const life = new LF.Life({ random: walk.seededRandom(2) });
  const r = person("r", { zone: "lounge" });
  play(life, [r], 0, 30000, 300, "r");
  const before = JSON.stringify([...life.routines]);
  const f = { ...frameOf([r], 500000), live: false };
  for (let i = 0; i < 5; i += 1) life.place(r, f.spots.get("r"), f);
  assert.equal(JSON.stringify([...life.routines]), before, "a hidden frame changes nothing");
  const newcomer = person("n", { zone: "lounge" });
  const g = { ...frameOf([newcomer], 500000), live: false };
  life.place(newcomer, g.spots.get("n"), g);
  assert.equal(life.routines.has("n"), false, "nobody starts a routine unseen");
  // Through the scene: hidden, no timer, and life's state stands.
  resetHost();
  const scene = new Scene("window", { exts: [life] });
  scene.view = { width: 900, height: 600 };
  const cx = fakeCx();
  renderReady(scene, { people: [r], office: {}, theme: {}, live: false, now: 600000, cx });
  assert.equal(cx.afters.length, 0);
  assert.equal(JSON.stringify([...life.routines]), before);
  renderReady(scene, { people: [r], office: {}, theme: {}, live: true, now: 600000, cx });
  assert.ok(cx.afters.length === 1 && cx.afters[0][0] >= walk.STEP_MIN_MS, "shown: one redraw at the next step");
  assert.notEqual(JSON.stringify([...life.routines]), before, "and it goes on");
});

test("the switches: life and animals on by default, off through Settings → Office, back on without a restart", () => {
  assert.equal(P.pref({}).life, true);
  assert.equal(P.pref({}).animals, true);
  assert.equal(P.pref({ life: false }).life, false);
  assert.equal(P.pref({ animals: false }).animals, false);
  assert.deepEqual(EXTENSIONS.map((e) => e.id).filter((id) => id === "life" || id === "animals"), ["life", "animals"]);
  const life = new LF.Life({ random: walk.seededRandom(4) });
  const zoo = newZoo(4);
  const r = person("r", { zone: "lounge" });
  resetHost();
  const scene = new Scene("window", { exts: [life, zoo] });
  scene.view = { width: 900, height: 600 };
  const draw = (office, now) => {
    renderReady(scene, { people: [r], office, theme: {}, live: true, now, cx: fakeCx() });
    return scene.frameState.nodes;
  };
  let nodes;
  for (let now = 0; now < 60000; now += 2000) nodes = draw({}, now);
  assert.equal(nodes.filter((n) => n.kind === "animal").length, 4, "two cats, a dog and a parrot");
  assert.ok(life.routines.has("r"));
  nodes = draw({ animals: false, life: false }, 62000);
  assert.equal(nodes.filter((n) => n.kind === "animal").length, 0, "animals off: none drawn");
  assert.equal(life.routines.size, 0, "life off: no routines");
  const base = placePeople([r], assignDesks([r])).get("r");
  assert.deepEqual([scene.spots.get("r").tx, scene.spots.get("r").ty], [base.tx, base.ty], "life off: back on the sofa");
  nodes = draw({ animals: true, life: true }, 64000);
  assert.equal(nodes.filter((n) => n.kind === "animal").length, 4, "back on at once");
  assert.ok(life.routines.has("r"));
});

test("animals: the built-in packs are Pixel Office's own: two cats, a dog and a parrot, each with its routines", () => {
  assert.deepEqual(SPECIES_ERRORS, []);
  assert.deepEqual(ROSTER.map((a) => a.id), ["cat-ryzhik", "cat-murka", "dog-bobik", "parrot-kesha"]);
  for (const a of ROSTER) {
    assert.ok(a.coats.some((c) => c.id === a.coat));
    assert.ok(a.coats.length >= 3);
  }
  for (const sp of SPECIES) {
    for (const r of sp.routines) {
      if (["shoulder", "shelf", "cage"].includes(r.at)) assert.equal(sp.moves, "fly", `${sp.id} ${r.at}`);
      const spots = AN.spotsFor(sp, r.at, [{ key: "x", x: 40, y: 22, walking: false }]);
      assert.ok(spots.length > 0, `${sp.id} has a place for ${r.at}`);
      for (const s of spots) assert.ok(sp.rooms.includes(W.roomAt(s.x, s.y)?.kind), `${sp.id} ${r.at} in its rooms`);
    }
  }
});

test("animals: a species file is read as the plugin reads it: its mistakes named, a broken one skipped, the rest still in", async () => {
  const cat = readPack("animals/cat.json");
  const bad = { ...cat, id: "Bad Cat", speed: 99, routines: [{ at: "cage", pose: "sit", stay: [1, 2] }] };
  const files = { "index.json": ["cat.json", "bad.json", "nope.json", "../x.json"], "cat.json": cat, "bad.json": bad };
  const r = await SP.loadSpecies(async (f) => {
    if (!(f in files)) throw new Error("нет файла");
    return files[f];
  }, AN.paletteKeys());
  assert.deepEqual(r.species.map((s) => s.id), ["cat"]);
  assert.ok(r.errors.some((e) => e.startsWith("animals/bad.json: id:")), r.errors.join("\n"));
  assert.ok(r.errors.some((e) => e.startsWith("animals/bad.json: speed:")));
  assert.ok(r.errors.some((e) => e.includes("routines[0].at") && e.includes("только для летающих")));
  assert.ok(r.errors.some((e) => e === "animals/nope.json: нет файла"));
  assert.ok(r.errors.some((e) => e.startsWith('animals/index.json: "../x.json"')));
  assert.deepEqual((await SP.loadSpecies(async () => ({}))).errors, ["animals/index.json: ожидается массив имён файлов"]);
  assert.deepEqual(SP.parseSpecies({ ...cat, format: 2 }, "animals/cat.json", AN.paletteKeys()).errors, ["animals/cat.json: format: должно быть 1"]);
  const twice = await SP.loadSpecies(async (f) => (f === "index.json" ? ["cat.json", "cat2.json"] : cat), AN.paletteKeys());
  assert.equal(twice.species.length, 1);
  assert.deepEqual(twice.errors, ["animals/cat2.json: id «cat» уже есть"]);
  const one = SP.parseSpecies({ ...cat, sprites: { ...cat.sprites, legend: { ...cat.sprites.legend, q: "@nope" } } }, "animals/cat.json", AN.paletteKeys());
  assert.equal(one.species, null, "a colour the palette hasn't");
  assert.ok(SP.parseSpecies(cat, "animals/cat.json", AN.paletteKeys()).species);
  // Choices as the plugin's storage keeps them.
  assert.deepEqual(SP.petChoices({ "cat-ryzhik": { coat: "purple", off: "yes" }, "dog-bobik": { off: true, coat: "golden" }, nope: 3 }), { "cat-ryzhik": { coat: "purple" }, "dog-bobik": { off: true, coat: "golden" } });
});

test("animals: a new species in the person's folder comes in; a coat it hasn't falls back to its own", () => {
  resetHost();
  const cat = readPack("animals/cat.json");
  const fox = SP.parseSpecies({ ...cat, id: "fox", name: "Лис", instances: [{ id: "rufus", name: "Rufus", coat: "ginger" }] }, "animals/fox.json", AN.paletteKeys()).species;
  const zoo = newZoo(3, { species: [...SPECIES, fox] });
  host.shared[SP.PETS] = { "fox-rufus": { coat: "purple" } };
  const nodes = zoo.nodes({ ...frameOf([], 0) });
  assert.equal(nodes.length, 5);
  assert.equal(nodes.find((n) => n.animal === "fox-rufus").coat, "ginger");
  assert.deepEqual(zoo.roster().map((a) => a.id).at(-1), "fox-rufus");
});

/** Plays the zoo from `t0` to `t1`, a redraw every `every` ms. */
function zooPlay(zoo, people, t0, t1, every, extra = {}) {
  const out = [];
  for (let now = t0; now <= t1; now += every) {
    const f = { ...frameOf(people, now), ...extra };
    zoo.step(f);
    out.push({ now, nodes: zoo.nodes(f) });
  }
  return out;
}

test("animals: they walk the building's ways, perch, sleep and sit; the parrot flies in an arc", () => {
  const zoo = newZoo(9);
  const people = [bot("cto", { zone: "lounge" })];
  const frames = zooPlay(zoo, people, 0, 1200000, 300);
  const poses = new Map();
  let flew = 0;
  for (const { nodes } of frames) {
    for (const n of nodes) {
      assert.equal(n.kind, "animal");
      (poses.get(n.species) ?? poses.set(n.species, new Set()).get(n.species)).add(n.pose);
      if (n.pose === "fly" && n.glide) flew += 1;
    }
  }
  assert.ok(poses.get("cat").has("walk") && (poses.get("cat").has("sleep") || poses.get("cat").has("sit")), [...poses.get("cat")].join());
  assert.ok(poses.get("dog").has("walk"), [...poses.get("dog")].join());
  assert.ok(poses.get("parrot").has("fly") && poses.get("parrot").has("perch"), [...poses.get("parrot")].join());
  assert.ok(flew > 0);
});

test("animals: the dog walks as the plugin's: once it leaves it goes the whole way at its speed, corner to corner, its legs four frames a tile", () => {
  const dog = SPECIES.find((x) => x.id === "dog");
  assert.equal(dog.speed, 2.2, "the plugin's dog: 2.2 tiles a second");
  // Its legs: the path's corners at 2.2 tiles a second, not pieces cut to fit a 1.5 s wave.
  const legs = walk.legsTo({ x: 5, y: 9 }, { x: 40, y: 20 }, dog.speed, { whole: true });
  let at = { x: 5, y: 9 };
  for (const [i, l] of legs.entries()) {
    const tiles = Math.abs(l.x - at.x) + Math.abs(l.y - at.y);
    assert.equal(l.ms, Math.round((tiles / dog.speed) * 1000), `leg ${i}: its tiles at the dog's speed`);
    const prev = i > 0 ? legs[i - 1] : null;
    const before = i > 1 ? legs[i - 2] : { x: 5, y: 9 };
    if (prev) assert.ok(!((l.x === prev.x && prev.x === before.x) || (l.y === prev.y && prev.y === before.y)), `leg ${i} turns a corner (no stop half way)`);
    at = l;
  }
  assert.ok(legs.some((l) => l.ms > walk.WAVE_MS), "a long straight is one leg, longer than a wave");
  // Once it left, no waiting for the next wave: leg after leg.
  const plan = walk.timetable(legs, 5000, { whole: true });
  assert.ok(walk.inWave(plan[0].start), "it leaves in a wave");
  for (let i = 1; i < plan.length; i += 1) assert.equal(plan[i].start, plan[i - 1].start + plan[i - 1].ms, `leg ${i} right after the one before`);
  // Its legs take turns four times a tile (the plugin's floor(walked * 4) % frames).
  assert.equal(walk.strideMs(dog.speed), Math.round(1000 / (dog.speed * 4)));
  assert.equal(walk.strideMs(dog.speed), 114);
  // In the zoo: every dog walk goes on to its end, the redraws come at its corners, the legs take turns.
  const zoo = newZoo(5);
  const corners = [];
  let strides = 0;
  let walks = 0;
  const seen = new Set();
  for (let now = 0; now < 900000; now += 100) {
    const f = { ...frameOf([], now) };
    zoo.step(f);
    const nodes = zoo.nodes(f);
    const s = [...zoo.states.values()].find((x) => x.sp.id === "dog");
    if (!s?.walk || s.walk.waiting) continue;
    if (!seen.has(s.walk)) {
      seen.add(s.walk);
      walks += 1;
      assert.equal(s.walk.whole, true, "a dog's walk is whole");
      for (let i = 1; i < s.walk.legs.length; i += 1) assert.equal(s.walk.legs[i].start, s.walk.legs[i - 1].start + s.walk.legs[i - 1].ms, "no wait on the way");
    }
    const n = nodes.find((x) => x.species === "dog");
    if (n.pose === "walk") {
      assert.equal(n.frames?.stride, true, "walking, its legs take turns");
      assert.equal(n.frames.ms, 114);
      assert.ok(n.frames.list.length > 1);
      strides += 1;
    }
    const next = s.walk.nextAt();
    if (!s.walk.done(now) && !walk.inWave(now) && next - now < walk.STEP_MIN_MS) corners.push(zoo.stepMs(f) <= Math.max(300, Math.ceil(next - now)));
  }
  assert.ok(walks >= 3, `the dog walks: ${walks}`);
  assert.ok(strides > 20, `strides: ${strides}`);
  assert.ok(corners.length > 0 && corners.every(Boolean), "between waves, the next step comes at its corner, not 2 s later");
});

test("animals: every move is a straight glide over floor, never through a wall", () => {
  const zoo = newZoo(21);
  zooPlay(zoo, [], 0, 1000, 500);
  const seen = new Map();
  for (let now = 1000; now < 600000; now += 300) {
    const f = { ...frameOf([], now) };
    zoo.step(f);
    zoo.nodes(f);
    for (const s of zoo.states.values()) {
      if (s.sp.moves === "fly" || !s.walk) continue;
      const i = s.walk.i;
      const was = seen.get(s.id);
      if (was && was.walk === s.walk && was.i !== i) {
        // The first leg starts where it stood (walk.from); from a perch it hops down first.
        const a = was.i < 0 ? { ...s.walk.from, dy: s.walk.legs[0].dy } : s.walk.legs[was.i];
        const b = s.walk.legs[i];
        assert.equal(i, was.i + 1, "one leg at a time");
        if (a.dy === 0 && b.dy === 0 && (was.i >= 0 || W.walkable(a.x, a.y, true))) for (const t of crossed(a, b)) assert.ok(W.walkable(t.x, t.y, true), `${s.id} through ${t.x},${t.y}`);
      }
      seen.set(s.id, { walk: s.walk, i });
    }
  }
});

test("animals: switched off one by one, recoloured; a coat change shows at once", () => {
  resetHost();
  const zoo = newZoo(1);
  host.shared[SP.PETS] = { "dog-bobik": { off: true }, "cat-murka": { coat: "black" } };
  let nodes = zoo.nodes({ ...frameOf([], 0) });
  assert.deepEqual(nodes.map((n) => n.animal).sort(), ["cat-murka", "cat-ryzhik", "parrot-kesha"]);
  assert.equal(nodes.find((n) => n.animal === "cat-murka").coat, "black");
  host.shared[SP.PETS] = {};
  nodes = zoo.nodes({ ...frameOf([], 1000) });
  assert.equal(nodes.length, 4);
  assert.equal(nodes.find((n) => n.animal === "cat-murka").coat, "grey");
  host.shared[SP.PETS] = { "parrot-kesha": { off: true } };
  nodes = zoo.nodes({ ...frameOf([], 2000) });
  assert.equal(nodes.some((n) => n.animal === "parrot-kesha"), false);
  host.shared[SP.PETS] = SP.recoat(host.shared[SP.PETS], "cat-ryzhik", undefined, zoo.roster());
  assert.deepEqual(host.shared[SP.PETS], { "parrot-kesha": { off: true }, "cat-ryzhik": { coat: "grey" } });
  assert.equal(zoo.nodes({ ...frameOf([], 3000) }).find((n) => n.animal === "cat-ryzhik").coat, "grey");
});

test("animals: decor's click recolours and switches through species.js; outside decor a click isn't theirs, a hover names them", () => {
  resetHost();
  assert.deepEqual(SP.recoat({}, "dog-bobik", undefined, ROSTER), { "dog-bobik": { coat: "golden" } }, "the next coat");
  assert.deepEqual(SP.recoat({ "dog-bobik": { coat: "spotty" } }, "dog-bobik", undefined, ROSTER), {}, "round to its own coat: nothing kept");
  assert.deepEqual(SP.recoat({}, "cat-murka", "calico", ROSTER), { "cat-murka": { coat: "calico" } });
  assert.deepEqual(SP.recoat({}, "cat-murka", "purple", ROSTER), {}, "not one of its coats");
  assert.deepEqual(SP.toggle({}, "parrot-kesha"), { "parrot-kesha": { off: true } });
  assert.deepEqual(SP.toggle({ "parrot-kesha": { off: true, coat: "red" } }, "parrot-kesha"), { "parrot-kesha": { coat: "red" } });
  assert.deepEqual(SP.toggle({ "parrot-kesha": { off: true } }, "parrot-kesha"), {});
  const zoo = newZoo(1);
  const node = zoo.nodes({ ...frameOf([], 0) }).find((n) => n.animal === "dog-bobik");
  assert.equal(node.kind, "animal");
  assert.equal(node.species, "dog");
  assert.equal(zoo.click, undefined, "decor (first in the list) takes a click in its mode; outside it, nothing");
  assert.match(zoo.tooltip(node), /^Бобик: /);
  assert.equal(zoo.tooltip({ kind: "person" }), undefined, "people are main.js's");
});

test("animals: the parrot on a shoulder rides along with its person", () => {
  const zoo = newZoo(1);
  const b = bot("cto", { zone: "lounge" });
  resetHost();
  host.shared[SP.PETS] = { "cat-ryzhik": { off: true }, "cat-murka": { off: true }, "dog-bobik": { off: true } };
  const f0 = { ...frameOf([b], 0) };
  zoo.nodes(f0);
  const s = zoo.states.get("parrot-kesha");
  const sp = SPECIES.find((x) => x.id === "parrot");
  const where = walk.tileOf(f0.spots.get("bot:cto"));
  const spot = AN.spotsFor(sp, "shoulder", [{ key: "bot:cto", ...where, walking: false }])[0];
  zoo.go(s, spot, sp.routines.find((r) => r.at === "shoulder"), 0);
  s.until = Infinity;
  let n;
  for (let now = 0; now < 10000; now += 500) n = zoo.nodes({ ...f0, now }).find((x) => x.animal === "parrot-kesha");
  const p = f0.spots.get("bot:cto");
  assert.equal(n.pose, "perch");
  assert.ok(n.z > L.depth(p.y + p.h), "over its person");
  // The person moves (life): the parrot goes with them, the same glide.
  const moved = new Map([["bot:cto", { ...p, x: p.x + 64, tx: p.tx + 4, glide: 1333 }]]);
  const m = zoo.nodes({ ...f0, now: 11000, spots: moved }).find((x) => x.animal === "parrot-kesha");
  assert.equal(m.x - n.x, 64);
  assert.equal(m.glide, 1333);
});

test("animals: hidden, nothing moves and nobody new comes; between waves steps no sooner than every 2 s", () => {
  const zoo = newZoo(6);
  zooPlay(zoo, [], 0, 20000, 500);
  const snap = () => JSON.stringify([...zoo.states.values()].map((s) => [s.id, s.pos, s.until, s.walk?.i ?? null, s.walk?.at ?? null, s.routine?.at ?? null]));
  const before = snap();
  const hidden = { ...frameOf([], 10_000_000), live: false };
  zoo.nodes(hidden);
  assert.equal(snap(), before, "drawn still");
  assert.equal(L.nextStep(hidden, [zoo]), null, "hidden: no timer");
  const empty = newZoo(0);
  empty.nodes(hidden);
  assert.equal(empty.states.size, 0, "nobody arrives unseen");
  for (let now = 20000; now < 300000; now += 300) {
    const f = { ...frameOf([], now) };
    zoo.step(f);
    zoo.nodes(f);
    const ms = zoo.stepMs(f);
    assert.ok(ms >= walk.STEP_MIN_MS || (ms >= 300 && (walk.inWave(now + ms) || walk.inWave(now + ms - walk.WAVE_TAIL_MS))), `${ms} at ${now}`);
  }
  // A sitting animal's frame changes with the redraws there are: no frames of its own (no 300 ms timer).
  const f = { ...frameOf([], 300000) };
  for (const n of zoo.nodes(f)) if (n.pose !== "walk" && n.pose !== "fly") assert.equal(n.frames, undefined);
});

test("CPU: people's glides start and end inside a wave; an animal leaves in a wave and walks on to its end (the plugin's way); otherwise nothing moves", () => {
  resetHost();
  const life = new LF.Life({ random: walk.seededRandom(13) });
  const zoo = newZoo(13);
  const people = [person("a", { zone: "lounge" }), person("b", { zone: "lounge" }), person("c", { zone: "lounge" }), person("q", { zone: "queue", needs: "blocked" })];
  const scene = new Scene("window", { exts: [life, zoo] });
  scene.view = { width: 900, height: 600 };
  const was = new Map();
  let glides = 0;
  let walks = 0;
  let resting = 0;
  for (let now = 0; now < 600000; now += 100) {
    renderReady(scene, { people, office: {}, theme: {}, live: true, now, cx: fakeCx() });
    for (const n of scene.frameState.nodes) {
      if (n.kind !== "person" && n.kind !== "animal") continue;
      const before = was.get(n.id);
      was.set(n.id, n);
      if (n.kind === "animal") {
        // A walk starts in a wave; once under way it may go on past it.
        if (n.pose === "walk" && before?.pose !== "walk") {
          walks += 1;
          assert.ok(walk.inWave(now) || walk.inWave(now - 300), `${n.id} leaves at ${now}, between waves`);
        }
        if (n.pose !== "walk" && n.pose !== "fly" && n.frames?.stride) resting += 1;
        continue;
      }
      if (!before || (before.x === n.x && before.y === n.y)) continue;
      glides += 1;
      assert.ok(walk.inWave(now), `${n.id} moves at ${now}, between waves`);
      assert.ok((now % walk.WAVE_EVERY_MS) + (n.glide ?? 0) <= walk.WAVE_MS + 300, `${n.id}'s glide runs past its wave`);
    }
  }
  assert.ok(glides > 50, `people do move: ${glides}`);
  assert.ok(walks > 3, `the animals walk: ${walks}`);
  assert.equal(resting, 0, "an animal at rest takes no strides");
});

test("animals: read from the office folder while the app runs, the person's over the built-in ones; a change comes in at the reload, no restart", async () => {
  resetHost();
  const config = await import("../../../defaults/mods/office/lib/scene/config.js");
  const zoo = new AN.Zoo({ random: walk.seededRandom(2) });
  const frame = (now) => ({ ...frameOf([], now) });
  assert.deepEqual(zoo.nodes(frame(0)), [], "nothing until the packs are read");
  assert.equal(zoo.stepMs(frame(0)), 2000, "looks again while reading");
  await zoo.reading;
  assert.deepEqual(zoo.errors, []);
  assert.deepEqual(zoo.nodes(frame(100)).map((n) => n.animal).sort(), ["cat-murka", "cat-ryzhik", "dog-bobik", "parrot-kesha"], "the built-in packs");
  // The person's folder: only a dog now, called Rex, golden.
  const dog = readPack("animals/dog.json");
  host.files["/home/me/.config/quoterm/office/animals/index.json"] = JSON.stringify(["dog.json"]);
  host.files["/home/me/.config/quoterm/office/animals/dog.json"] = JSON.stringify({ ...dog, instances: [{ id: "rex", name: "Rex", coat: "golden" }] });
  zoo.nodes(frame(200));
  assert.equal(zoo.reading, null, "nothing new until the folder changes");
  config.reload();
  zoo.nodes(frame(300));
  await zoo.reading;
  const nodes = zoo.nodes(frame(400));
  assert.deepEqual(nodes.map((n) => [n.animal, n.coat]), [["dog-rex", "golden"]]);
  // A broken file: said, and the office keeps going without it.
  host.files["/home/me/.config/quoterm/office/animals/dog.json"] = "{ not json";
  config.reload();
  zoo.nodes(frame(500));
  await zoo.reading;
  assert.deepEqual(zoo.nodes(frame(600)), []);
  assert.ok(zoo.errors.some((e) => e.includes("dog.json")), zoo.errors.join("\n"));
  // Hidden, it reads nothing.
  config.reload();
  zoo.nodes({ ...frame(700), live: false });
  assert.equal(zoo.reading, null);
  config.resetConfig();
});

test("life: while people chat, the next turn is drawn on time", () => {
  const life = new LF.Life({ random: walk.seededRandom(4) });
  const people = [person("a", { zone: "lounge" }), person("b", { zone: "lounge" })];
  let checked = 0;
  for (let now = 0; now < 400000; now += 500) {
    const f = frameOf(people, now);
    for (const p of people) life.place(p, f.spots.get(p.key), f);
    const t = LF.chatTurn(now);
    if (!t) continue;
    const ms = life.stepMs(f);
    assert.ok(ms <= LF.CHAT_TURN_MS + 1, `${ms} at ${now}: a turn would be missed`);
    checked += 1;
  }
  assert.ok(checked > 20);
});
