// Who sits where, as Pixel Office seats its bots: everyone keeps their desk;
// a newcomer takes the first free one; a role's people sit in its zone (a
// bot named "[QA] …" with the QA desks); and the person may pin anyone to a
// desk, swap two, or unpin. Pure: tests and both pictures (the band and the
// building) ask it.
//
// Desks are ids: "d<n>" the common ones, "<ROLE>-<n>" a role's zone. Pins
// live in shared "quoterm.office.pins" ({ [person key]: desk id }); a pinned
// desk waits for its person while they are away.

/** Pins: person key → desk id. */
export const PINS = "quoterm.office.pins";
/** The roles with a zone of their own (Pixel Office's map keeps a QA lab). */
export const ZONE_ROLES = ["QA"];

/** The role in a name: "[QA] Tester" → "QA"; none → null. */
export function roleOf(name) {
  const m = /^\s*\[([^\]]{1,24})\]/.exec(String(name ?? ""));
  return m ? m[1].trim().toUpperCase() : null;
}

/** The zone a person sits in: their role's when it has one, else the common desks (""). */
export const zoneOf = (p) => (p?.role && ZONE_ROLES.includes(p.role) ? p.role : "");

const deskId = (zone, n) => (zone ? `${zone}-${n}` : `d${n}`);
/** A desk's zone and number, or null for something that isn't one. */
export function parseDesk(id) {
  if (typeof id === "number" && Number.isInteger(id) && id >= 0) return { zone: "", n: id };
  const m = /^(?:d|([A-Z0-9 _-]{1,24})-)(\d{1,4})$/.exec(String(id ?? ""));
  return m ? { zone: m[1] ?? "", n: Number(m[2]) } : null;
}

/** Clean pins: only desk ids that are desks. */
export function cleanPins(value) {
  const out = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [k, v] of Object.entries(value)) if (typeof v === "string" && parseDesk(v)) out[k] = v;
  return out;
}

/**
 * Everyone's desk. `prev`: key → desk from before (an old number counts as
 * "d<n>"); `pins`: key → desk. A pin wins (and keeps its desk free while its
 * person is away); then everyone keeps theirs when it is in their zone; a
 * newcomer, or someone whose role changed, takes their zone's first free desk.
 * Returns `{ seats: Map key → id, desks: [{ id, zone, n }] }`, the desks in
 * the order they stand: the common ones, then each zone's.
 */
export function plan(everyone, prev = new Map(), pins = {}) {
  const seats = new Map();
  const used = new Set();
  const want = cleanPins(pins);
  const reserved = new Map(Object.entries(want).map(([k, id]) => [id, k]));
  const fits = (p, id) => {
    const d = parseDesk(id);
    return d && d.zone === zoneOf(p);
  };
  const free = (p, id) => !used.has(id) && (!reserved.has(id) || reserved.get(id) === p.key);
  for (const p of everyone) {
    const id = want[p.key];
    if (id && !used.has(id)) {
      seats.set(p.key, id);
      used.add(id);
    }
  }
  for (const p of everyone) {
    if (seats.has(p.key)) continue;
    const had = prev?.get?.(p.key);
    const id = had == null ? null : typeof had === "number" ? deskId("", had) : String(had);
    if (id && fits(p, id) && free(p, id)) {
      seats.set(p.key, id);
      used.add(id);
    }
  }
  for (const p of everyone) {
    if (seats.has(p.key)) continue;
    const zone = zoneOf(p);
    let n = 0;
    while (!free(p, deskId(zone, n))) n += 1;
    seats.set(p.key, deskId(zone, n));
    used.add(deskId(zone, n));
  }
  // The desks: every one taken or kept, and the free ones between them.
  const top = new Map();
  for (const id of [...used, ...reserved.keys()]) {
    const d = parseDesk(id);
    top.set(d.zone, Math.max(top.get(d.zone) ?? -1, d.n));
  }
  if (!top.has("")) top.set("", -1);
  const desks = [];
  const zones = ["", ...[...top.keys()].filter((z) => z).sort()];
  for (const z of zones) for (let n = 0; n <= top.get(z); n += 1) desks.push({ id: deskId(z, n), zone: z, n });
  return { seats, desks };
}

/** Pins someone to the desk they sit at now. */
export const pin = (pins, key, seats) => (seats.has(key) ? { ...cleanPins(pins), [key]: seats.get(key) } : cleanPins(pins));
/** Lets someone go back to any free desk. */
export function unpin(pins, key) {
  const out = cleanPins(pins);
  delete out[key];
  return out;
}
/** Two people trade desks, and both stay there (pinned). */
export function swap(pins, a, b, seats) {
  const da = seats.get(a);
  const db = seats.get(b);
  if (!da || !db || a === b) return cleanPins(pins);
  return { ...cleanPins(pins), [a]: db, [b]: da };
}
