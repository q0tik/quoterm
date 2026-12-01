// «Оформление» (Decor), after Pixel Office: how each room's floor and walls,
// each piece of furniture, each person and each animal looks. It is a mode,
// switched on by its button in the corner or `office.decor`: then a click on
// a room, a thing, someone or an animal selects it, a panel at the side shows
// its looks (built-in ones and those of the skin packs, lib/skins.js), and a
// pick changes it at once, for that one thing or "Same for all" of its kind;
// a lamp can be switched off. Out of the mode, clicks are main.js's as
// before. The choices live in shared "quoterm.office.decor" (lib/skins.js
// says the shape); animals' in "quoterm.office.animals" (ext/animals.js);
// people's looks are the look picker's.
//
// Nothing here runs on its own: no step, no timer. The packs are read once,
// the first time the office is drawn on screen.
import { div, image } from "gpui-kit";
import { run, setShared, shared } from "herdr";
import * as S from "../../skins.js";
import * as P from "../../place.js";
import { T, WORLD, rect, room as roomById } from "../world.js";
import { Z } from "../layers.js";
import * as art from "../art.js";
import { element } from "../view.js";
import { repaint } from "./paint.js";
import * as config from "../config.js";
import * as rooms from "../rooms.js";
import { themeOf } from "./themes.js";
import { SWITCHABLE } from "../../daylight.js";

/** Packs are read as Pixel Office reads its `office/skins/`: index.json and the files it
 *  lists, the person's (~/.config/quoterm/office/skins) over the built-in ones (config.js). */
const SKINS = [{ name: "skins", required: true }];

/** What furniture is called in the panel. */
export const THING_NAMES = {
  desk: "Desk", chair: "Chair", armchair: "Armchair", sofa: "Sofa", loveseat: "Loveseat", rug: "Rug", "server-rack": "Server rack",
  aquarium: "Aquarium", plant: "Plant", "big-plant": "Big plant", bookshelf: "Bookshelf", "coffee-machine": "Coffee machine",
  "water-cooler": "Water cooler", trophy: "Trophy", flowers: "Flowers", boxes: "Boxes", "ceo-desk": "Your desk", "coffee-table": "Coffee table",
  "floor-lamp": "Floor lamp", "wall-lamp": "Wall lamp", "desk-lamp": "Desk lamp", candles: "Candles", garland: "Garland", "neon-sign": "Neon sign",
  "night-light": "Night light", microwave: "Microwave", fridge: "Fridge", "device-stand": "Device stand", window: "Window", whiteboard: "Whiteboard",
  "kitchen-table": "Kitchen table", counter: "Counter", sink: "Sink", stove: "Stove", printer: "Printer", "pet-bed": "Pet bed", "pet-bowl": "Pet bowl",
  "bird-cage": "Bird cage", clock: "Clock", picture: "Picture", mirror: "Mirror", chart: "Chart", "notice-board": "Notice board",
};
const ACCENT = "#5fb2ff";

/** The mode and the packs: one for every copy (the strip, the tab, the window). */
const state = { on: false, target: null, packs: null, folders: new Map(), loading: false, errors: [], note: null };
const cache = { raw: undefined, known: undefined, decor: S.emptyDecor(), frame: null };

/** Whether «Оформление» is on. */
export const decorating = () => state.on;

/**
 * The person's choices now (shared "quoterm.office.decor"), parsed once per
 * change. With a `frame`, shared state is read once for that frame (every
 * node's restyle asks; reading the host's state is not free).
 */
export function decorNow(frame = null) {
  if (frame && cache.frame === frame) return cache.decor;
  const raw = shared(S.DECOR);
  const text = raw == null ? "" : JSON.stringify(raw);
  const known = state.packs ? variants() : null;
  if (text !== cache.raw || known !== cache.known) {
    cache.raw = text;
    cache.known = known;
    cache.decor = S.parseDecor(raw, known ? new Set(known.keys()) : null);
  }
  cache.frame = frame;
  return cache.decor;
}

/** The choices as text: equal texts, equal choices (a cache key for the night's light). */
export const decorText = (frame = null) => (decorNow(frame), `${cache.raw ?? ""}|${cache.known ? 1 : 0}`);

let variantMap = null;
/** Every look by id, once the packs are read. */
function variants() {
  if (!state.packs) return null;
  variantMap ??= new Map(S.allVariants(state.packs).map((v) => [v.id, v]));
  return variantMap;
}

/** The packs read, their themes and looks: for ext/themes.js and the panel. */
export function packsNow() {
  return { packs: state.packs ?? [], themes: S.themesOf(state.packs ?? []), errors: state.errors, ready: Boolean(state.packs) };
}

/** A chosen look for art.js: an id when art has it baked (shipped packs, built-in), else its own data. */
export function artVariant(v) {
  if (!v) return undefined;
  if (v.pack === "builtin" || state.folders.get(v.pack) === "builtin") return v.id;
  return { base: v.base, palette: v.palette, sprite: v.sprite };
}

/** The variant chosen for a piece of furniture, or null. */
export function choiceOf(item, frame = null) {
  const id = decorNow(frame).items[S.itemKey(item)];
  if (!id) return null;
  return variants()?.get(id) ?? { id, pack: id.split(":")[0] };
}

/** An item's look for its light (daylight.js collectLights): the base variant and a pack's light. */
export function lookOf(item, frame = null) {
  const v = choiceOf(item, frame);
  return v ? { variant: v.base ?? item.variant ?? "", light: v.light ?? null, art: artVariant(v) } : null;
}

/** A floor or wall look: the kind or style it is drawn on, and a pack's look over it (the scene's
 *  rooms.js paints the patch with the variant's palette or sprite while the app runs). */
function surface(v) {
  if (!v) return null;
  if (v.pack === "builtin") return { kind: v.base ?? null, variant: undefined };
  return { kind: v.base ?? null, variant: artVariant(v) };
}

// ---- reading the packs

/** Forgets the packs read: the next frame on screen reads them again (after `office.reload`
 *  or a change in the person's folder: config.js tells). Their choices stay; a look whose
 *  pack is gone is dropped. */
export function reloadPacks() {
  if (state.loading) {
    state.stale = true;
    return false;
  }
  state.packs = null;
  variantMap = null;
  return true;
}
config.onReload(() => reloadPacks());

/** Reads every pack once; tells Settings → Office the themes. `read(rel)`: config.readJson's answer. */
export async function loadPacks(read = config.readJson) {
  if (state.packs || state.loading) return;
  state.loading = true;
  state.stale = false;
  try {
    const from = new Map();
    const { packs, errors } = await S.loadPacks(async (_folder, file) => {
      const r = await read(`skins/${file}`);
      if (r?.error) throw new Error(r.error);
      from.set(file, r?.from ?? null);
      if (r?.value == null && file === "index.json") throw new Error("no index.json");
      return r?.value ?? null;
    }, SKINS);
    state.folders = new Map(packs.map((p) => [p.id, from.get(`${p.file}`) ?? "builtin"]));
    state.packs = packs;
    state.errors = errors;
    variantMap = null;
    for (const e of errors) console.error(`office: ${e}`);
    const themes = S.themesOf(packs).map(({ id, name }) => ({ id, name }));
    const text = JSON.stringify(themes);
    if (text !== JSON.stringify(shared(S.THEMES))) setShared(S.THEMES, themes);
  } finally {
    state.loading = false;
    if (state.stale) reloadPacks();
  }
}

// ---- writing a choice

function save(next) {
  try {
    setShared(S.DECOR, S.serializeDecor(next));
    state.note = null;
  } catch (err) {
    state.note = `Not saved: ${err?.message ?? err}`;
  }
}

/** Picks a look for the selected room part or thing (null: back to the map's). */
export function pick(part, id) {
  const t = state.target;
  if (!t) return false;
  if (t.kind === "room" && (part === "floor" || part === "wall")) save(S.chooseRoom(decorNow(), t.room, part, id));
  else if (t.kind === "item") save(S.chooseItems(decorNow(), [S.itemKey(t.item)], id));
  else return false;
  return true;
}

/** «Так же для всех»: every piece of the selected thing's type gets its look. */
export function sameForAll() {
  const t = state.target;
  if (t?.kind !== "item") return false;
  const d = decorNow();
  const keys = WORLD.furniture.filter((f) => f.type === t.item.type).map(S.itemKey);
  save(S.chooseItems(d, keys, d.items[S.itemKey(t.item)] ?? null));
  return true;
}

/** Switches the selected lamp on or off. */
export function switchLamp() {
  const t = state.target;
  if (t?.kind !== "item" || !SWITCHABLE.has(t.item.type)) return false;
  const d = decorNow();
  const key = S.itemKey(t.item);
  save(S.switchLight(d, key, d.off.includes(key)));
  return true;
}

/**
 * The animals are the life extension's (ext/animals.js: who is there, read
 * from the packs; ext/species.js: the choices' shape, the plugin's storage
 * { "<id>": { off?, coat? } }). Asked for when the office first shows; without
 * them, the panel writes that shape itself and has no list of coats.
 */
let pets = null;
export async function loadPets(get = () => Promise.all([import("./animals.js"), import("./species.js")])) {
  try {
    const [a, s] = await get();
    pets = { zoo: a.zoo, PETS: s.PETS, petChoices: s.petChoices, recoat: s.recoat, toggle: s.toggle };
  } catch {
    pets = false;
  }
}
const PETS_KEY = () => (pets && pets.PETS) || "quoterm.office.animals";
const petChoicesNow = () => (pets && pets.petChoices ? pets.petChoices(shared(PETS_KEY())) : { ...(shared(PETS_KEY()) ?? {}) });
const roster = () => (pets && pets.zoo?.roster ? pets.zoo.roster() : []);

/** An animal's coat, or its being there. */
function animalChange(id, how, coat) {
  const now = petChoicesNow();
  let next;
  if (how === "coat") next = pets && pets.recoat ? pets.recoat(now, id, coat, roster()) : { ...now, [id]: { ...(now[id] ?? {}), coat } };
  else next = pets && pets.toggle ? pets.toggle(now, id) : { ...now, [id]: { ...(now[id] ?? {}), off: !now[id]?.off } };
  setShared(PETS_KEY(), next);
}

/** Changes Settings → Office's choice (shared "quoterm.office"), keeping the rest. */
function setOffice(change) {
  setShared(P.PREF, P.pref({ ...(shared(P.PREF) ?? {}), ...change }));
  return true;
}

/** The mode on or off; off forgets what was selected. */
export function setMode(on) {
  state.on = on;
  state.target = null;
  return true;
}

/** What a click points at, from the node clicked (null: nothing to dress). */
export function targetOf(n) {
  const box = { x: n.x, y: n.y, w: n.w, h: n.h };
  if ((n.kind === "floor" || n.kind === "wall") && n.room) {
    const r = roomById(n.room);
    return r ? { kind: "room", room: r.id, box: rect(r) } : null;
  }
  if ((n.kind === "thing" || n.kind === "shine") && n.item) return { kind: "item", item: n.item, box: { x: n.item.x * T, y: n.item.y * T, w: n.item.w * T, h: n.item.h * T } };
  if (n.kind === "person" || n.kind === "kid" || n.kind === "label" || n.kind === "face") return n.key ? { kind: "person", key: n.key, box } : null;
  if (n.kind === "animal" && n.animal) return { kind: "animal", id: n.animal, species: n.species, coat: n.coat, box };
  return null;
}

// ---- the extension

export const decor = {
  id: "decor",

  /** The person's looks on the building: rooms' floors and walls, furniture. */
  restyle(node, frame) {
    const d = decorNow(frame);
    if (node.kind === "floor" || node.kind === "wall") {
      const id = d.rooms[node.room]?.[node.kind];
      if (!id) return node;
      const v = variants()?.get(id) ?? (id.startsWith("builtin:") ? { pack: "builtin", base: id.split(":")[2] } : null);
      const sf = surface(v);
      if (!sf || (!sf.kind && !sf.variant)) return node;
      return { ...node, ...(sf.kind ? { [node.kind]: sf.kind } : {}), variant: sf.variant, picked: true };
    }
    if (node.kind === "thing" && node.item) {
      const v = choiceOf(node.item, frame);
      if (!v) return node;
      return repaint({ ...node, variant: artVariant(v), theme: node.theme ?? themeOf(frame), picked: true });
    }
    return node;
  },

  /** The selected thing's outline, while the mode is on. */
  nodes() {
    const b = state.on ? state.target?.box : null;
    if (!b) return [];
    const line = (id, x, y, w, h) => ({ id: `decor-${id}`, kind: "decor", x, y, w, h, fill: ACCENT, z: Z.ui });
    return [line("top", b.x, b.y - 1, b.w, 1), line("bottom", b.x, b.y + b.h, b.w, 1), line("left", b.x - 1, b.y - 1, 1, b.h + 2), line("right", b.x + b.w, b.y - 1, 1, b.h + 2)];
  },

  clickable(n) {
    if (!state.on) return undefined;
    return targetOf(n) != null;
  },

  click(n, _frame, cx) {
    if (!state.on) return undefined;
    const t = targetOf(n);
    if (!t) return true;
    state.target = t;
    // Someone's look is the look picker's (PR A): its window opens on `office.look-<key>`.
    if (t.kind === "person") run(`office.look-${t.key}`);
    cx?.stop_propagation?.();
    cx?.notify?.();
    return true;
  },

  tooltip(n) {
    if (!state.on) return undefined;
    const t = targetOf(n);
    if (!t) return undefined;
    if (t.kind === "room") return `${roomById(t.room)?.label ?? t.room}: floor and walls`;
    if (t.kind === "item") return `${THING_NAMES[t.item.type] ?? t.item.type}: change its look`;
    if (t.kind === "animal") return "Change its coat";
    return "Change their look";
  },

  /** `office.decor` (on/off), `decor-on`, `decor-off`, `night-on`, `night-off`, `theme-<id>`, and the panel's picks by name
   *  (`decor-room-<id>`, `decor-item-<room>:<type>:<x>,<y>`, `decor-animal-<id>`,
   *  `decor-floor-<variant|default>`, `decor-wall-…`, `decor-look-…`, `decor-all`,
   *  `decor-light`), so keys, the palette and `herdr-app do` can do what clicks do. */
  command(name, _frame, cx) {
    const done = () => (cx?.notify?.(), true);
    if (name === "decor") return setMode(!state.on), done();
    if (name === "decor-on") return setMode(true), done();
    if (name === "decor-off") return setMode(false), done();
    // Settings → Office's Day and night and Theme, for keys, the palette and `herdr-app do`.
    if (name === "night-on" || name === "night-off") return setOffice({ night: name === "night-on" }), done();
    if (name.startsWith("theme-")) return setOffice({ theme: name.slice("theme-".length) }), done();
    if (!name.startsWith("decor-")) return undefined;
    if (!state.on) setMode(true);
    const rest = name.slice("decor-".length);
    const arg = (p) => (rest.startsWith(p) ? rest.slice(p.length) : null);
    if (arg("room-") != null) {
      const r = roomById(arg("room-"));
      if (r) state.target = { kind: "room", room: r.id, box: rect(r) };
      return done();
    }
    if (arg("item-") != null) {
      const item = WORLD.furniture.find((f) => S.itemKey(f) === arg("item-"));
      if (item) state.target = targetOf({ kind: "thing", item });
      return done();
    }
    if (arg("animal-") != null) {
      state.target = { kind: "animal", id: arg("animal-"), box: null };
      return done();
    }
    for (const part of ["floor", "wall", "look"]) {
      const v = arg(`${part}-`);
      if (v != null) return pick(part === "look" ? "item" : part, v === "default" ? null : v), done();
    }
    if (rest === "all") return sameForAll(), done();
    if (rest === "light") return switchLamp(), done();
    return undefined;
  },

  /** The button in the corner, and the panel while the mode is on. Reads the packs the first time. */
  ui(frame, { theme: t = {}, cx, place, view } = {}) {
    if (!state.packs && !state.loading && frame.live && cx?.spawn) {
      cx.spawn(async (next) => {
        try {
          if (pets === null) await loadPets();
          await loadPacks();
        } catch (err) {
          state.errors = [`skins: ${err?.message ?? err}`];
        }
        next.notify();
      });
    }
    const button = div().id("office-decor-button").absolute().top(4).left(6).px(8).h(20).rounded(6).flex().items_center()
      .text_size(11.5).font_semibold().cursor_pointer().opacity(state.on ? 1 : 0.8)
      .bg(state.on ? ACCENT : t.chrome ?? "#2a2733").text_color(state.on ? "#101418" : t.muted ?? "#c9c3d6")
      .hover((s) => s.opacity(1).text_color(state.on ? "#101418" : t.foreground ?? "#ffffff"))
      .tooltip(state.on ? "Leave decor mode (office.decor)" : "Decor: click a room, a thing, someone or an animal to change how it looks")
      .on_click((_e, c) => {
        c?.stop_propagation?.();
        setMode(!state.on);
        c?.notify?.();
      })
      .child(state.on ? "Decor ✓" : "Decor");
    if (!state.on) return [button];
    return [button, panel(frame, t, place, view)];
  },
};

// ---- the panel

const chip = (t, id, label, selected, onClick, preview = null) =>
  div().id(id).flex().flex_col().items_center().gap(2).w(64).p(3).rounded(6).cursor_pointer()
    .border_1().border_color(selected ? ACCENT : "#00000000").bg(selected ? t.raised ?? "#3a3546" : "#00000000")
    .hover((s) => s.bg(t.hover ?? "#34303f"))
    .on_click((_e, c) => {
      c?.stop_propagation?.();
      onClick();
      c?.notify?.();
    })
    .when(Boolean(preview), (el) => el.child(div().w(48).h(40).flex().items_center().justify_center().overflow_hidden().child(preview)))
    .child(div().w_full().text_size(10.5).line_height("13px").text_color(selected ? t.foreground ?? "#fff" : t.muted ?? "#c9c3d6").text_center().child(label));

const heading = (t, text) => div().text_size(10.5).font_semibold().text_color(t.dim ?? "#9a93aa").pt(8).pb(4).child(text.toUpperCase());

function grid(children) {
  return div().flex().flex_wrap().gap(4).children(children);
}

/** A small picture of a floor or wall look. */
function surfacePreview(part, v, theme) {
  const sf = surface(v);
  if (!sf?.kind && !sf?.variant) return null;
  // A pack's own sprite floor has no base: rooms.js paints the sprite over any kind.
  const path = rooms.picture(part, sf.kind ?? (part === "floor" ? "wood" : "plain"), theme, sf.variant);
  if (!path) return null;
  if (part === "floor") return image(path).w(48).h(48);
  return div().w(48).h(12).overflow_hidden().child(image(path).w(48 * 16 / 3).h(12));
}

/** A small picture of a thing in a look: drawn with the scene's own element(). */
function thingPreview(item, v, theme, key) {
  const node = repaint({ id: `pv-${key}`, kind: "thing", item, state: { screenOn: true }, theme, variant: artVariant(v), x: 0, y: 0, w: 0, h: 0 });
  if (node.hidden || !node.w || !node.h) return null;
  const s = Math.max(0.5, Math.min(2, 44 / Math.max(node.w, node.h)));
  const ox = (48 - node.w * s) / 2 - node.x * s;
  const oy = (40 - node.h * s) / 2 - node.y * s;
  return div().relative().w(48).h(40).child(element({ ...node, glide: null, fade: null }, { ox, oy, s, prefix: "decor-pv", now: 0, live: false, on: {} }));
}

function panel(frame, t, place, view) {
  const theme = themeOf(frame);
  const target = state.target;
  const box = div().id("office-decor-panel").absolute().top(0).right(0).bottom(0).w(place === "bottom" ? 300 : 260)
    .bg(t.chrome ?? "#1d1a24").border_l_1().border_color(t.border ?? "#3a3546").px(10).py(8).overflow_y_scroll()
    .text_color(t.foreground ?? "#f3ead8").text_size(12);
  const close = div().id("office-decor-close").text_size(12).px(6).rounded(4).cursor_pointer().text_color(t.muted ?? "#c9c3d6")
    .hover((s) => s.bg(t.hover ?? "#34303f")).tooltip("Leave decor mode")
    .on_click((_e, c) => { c?.stop_propagation?.(); setMode(false); c?.notify?.(); }).child("✕");
  const head = (title, sub) => div().flex().items_start().gap(6)
    .child(div().flex_1().child(div().font_semibold().text_size(13).child(title)).when(Boolean(sub), (el) => el.child(div().text_size(11).text_color(t.dim ?? "#9a93aa").child(sub))))
    .child(close);
  const note = state.note ? div().pt(8).text_size(11).text_color(t.blocked ?? "#ff7a7a").child(state.note) : null;
  const all = variants();
  const packName = (id) => (id === "builtin" ? "built in" : state.packs?.find((p) => p.id === id)?.name ?? id);

  if (!target) {
    const errs = state.errors.slice(0, 5);
    return box.child(head("Decor", "Click a room, a piece of furniture, someone or an animal to change how it looks."))
      .when(!state.packs, (el) => el.child(div().pt(8).text_size(11).text_color(t.dim ?? "#9a93aa").child("Reading skin packs…")))
      .when(errs.length > 0, (el) => el.child(heading(t, `Skin packs: ${state.errors.length} problem(s)`)).children(errs.map((e) => div().text_size(10.5).text_color(t.dim ?? "#9a93aa").child(e))))
      .children(note ? [note] : []);
  }

  if (target.kind === "room") {
    const r = roomById(target.room);
    const chosen = decorNow().rooms[target.room] ?? {};
    const section = (part, label) => {
      const opts = all ? S.variantsFor([...all.values()], part) : [];
      return [heading(t, label), grid([
        chip(t, `decor-${part}-default`, "As built", !chosen[part], () => pick(part, null)),
        ...opts.map((v) => chip(t, `decor-${part}-${v.id}`, v.name, chosen[part] === v.id, () => pick(part, v.id), surfacePreview(part, v, theme))),
      ])];
    };
    return box.child(head(r?.label ?? target.room, "Room: floor and walls")).children([...section("floor", "Floor"), ...section("wall", "Walls")]).children(note ? [note] : []);
  }

  if (target.kind === "item") {
    const item = target.item;
    const d = decorNow();
    const key = S.itemKey(item);
    const current = d.items[key];
    const opts = all ? S.variantsFor([...all.values()], item.type) : [];
    const name = THING_NAMES[item.type] ?? item.type;
    const same = WORLD.furniture.filter((f) => f.type === item.type).length;
    const lamp = SWITCHABLE.has(item.type);
    const on = !d.off.includes(key);
    const sub = `${roomById(item.room)?.label ?? item.room} · ${opts.length ? `${opts.length} look${opts.length === 1 ? "" : "s"}` : "no other looks in the packs yet"}`;
    const actions = [];
    if (same > 1) {
      actions.push(div().id("decor-all").mt(8).px(8).py(4).rounded(6).border_1().border_color(t.border ?? "#3a3546").cursor_pointer().text_size(11.5)
        .hover((s) => s.bg(t.hover ?? "#34303f")).tooltip(`Give every ${name.toLowerCase()} (${same}) this look`)
        .on_click((_e, c) => { c?.stop_propagation?.(); sameForAll(); c?.notify?.(); })
        .child(`Same for all ${same}`));
    }
    if (lamp) {
      actions.push(div().id("decor-light").mt(8).px(8).py(4).rounded(6).border_1().border_color(t.border ?? "#3a3546").cursor_pointer().text_size(11.5)
        .hover((s) => s.bg(t.hover ?? "#34303f")).tooltip("At night a lamp that is off stays dark")
        .on_click((_e, c) => { c?.stop_propagation?.(); switchLamp(); c?.notify?.(); })
        .child(on ? "Light: on · switch off" : "Light: off · switch on"));
    }
    return box.child(head(name, sub))
      .child(heading(t, "Look"))
      .child(grid([
        chip(t, "decor-look-default", "As built", !current, () => pick("item", null), thingPreview(item, null, theme, "default")),
        ...opts.map((v) => chip(t, `decor-look-${v.id}`, v.name, current === v.id, () => pick("item", v.id), thingPreview(item, v, theme, v.id))),
      ]))
      .when(opts.length > 0, (el) => el.child(div().pt(2).text_size(10.5).text_color(t.dim ?? "#9a93aa").child(`From: ${[...new Set(opts.map((v) => packName(v.pack)))].join(", ")}`)))
      .children(actions)
      .children(note ? [note] : []);
  }

  if (target.kind === "animal") {
    const pet = roster().find((a) => a.id === target.id);
    const mine = petChoicesNow()?.[target.id] ?? {};
    const coat = mine.coat ?? pet?.coat ?? target.coat;
    const coats = (pet?.coats ?? []).map((c) => (typeof c === "string" ? { id: c, name: c } : c));
    const species = (pets && pets.zoo?.species?.find?.((x) => x.id === (pet?.species ?? target.species))) ?? pet?.species ?? target.species;
    const preview = (c) => {
      const pic = art.animal(species, c, "sit", 0, "right");
      if (!pic?.layers || !pic.w || !pic.h) return null;
      const s = Math.max(0.5, Math.min(3, 40 / Math.max(pic.w, pic.h)));
      return div().relative().w(48).h(40).child(element({ id: `pv-pet-${c}`, kind: "pet", x: 0, y: 0, w: pic.w, h: pic.h, layers: pic.layers }, { ox: (48 - pic.w * s) / 2, oy: (40 - pic.h * s) / 2, s, prefix: "decor-pv", now: 0, live: false, on: {} }));
    };
    return box.child(head(pet?.name ?? target.id, pet?.speciesName ?? pet?.species ?? "an animal"))
      .child(div().id("decor-pet-on").mt(6).px(8).py(4).rounded(6).border_1().border_color(t.border ?? "#3a3546").cursor_pointer().text_size(11.5)
        .hover((s) => s.bg(t.hover ?? "#34303f"))
        .on_click((_e, c) => { c?.stop_propagation?.(); animalChange(target.id, "toggle"); c?.notify?.(); })
        .child(mine.off ? "Away · bring back" : "In the office · send away"))
      .when(coats.length > 0, (el) => el.child(heading(t, "Coat")).child(grid(coats.map((c) => chip(t, `decor-coat-${c.id}`, c.name, c.id === coat, () => animalChange(target.id, "coat", c.id), preview(c.id))))));
  }

  // Someone: their look is the look picker's.
  return box.child(head("Their look", "The look picker's window opens for them: a character, a coat, an accessory."))
    .child(div().id("decor-look-open").mt(8).px(8).py(4).rounded(6).border_1().border_color(t.border ?? "#3a3546").cursor_pointer().text_size(11.5)
      .hover((s) => s.bg(t.hover ?? "#34303f"))
      .on_click((_e, c) => { c?.stop_propagation?.(); run(`office.look-${target.key}`); })
      .child("Open the look picker again"));
}

/** For tests: back to a fresh start (no packs read, the mode off). */
export function resetDecor(packs = null, folders = new Map()) {
  Object.assign(state, { on: false, target: null, packs, folders, loading: false, errors: [], note: null, stale: false });
  cache.raw = undefined;
  cache.known = undefined;
  cache.frame = null;
  variantMap = null;
}
