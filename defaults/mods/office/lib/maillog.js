// The office's letter log and legend: who wrote to whom and when, never the
// text (shared "quoterm.mail.letters" from the mail bar carries none), and
// what each picture in the office means. Pure.
import { NOTICE, OWNER, ago, botOfAddress, endpoint } from "./model.js";

/** How many letters the log lists, newest first. */
export const LOG_MAX = 40;

/** A letter's end in words: "You", a person shown by name, a bot by its id, else the address. */
export function endName(everyone, address) {
  const a = String(address ?? "");
  if (a === OWNER) return "You";
  if (a === NOTICE) return "Quoterm";
  const end = endpoint(everyone, a);
  if (end.kind === "person") {
    const p = everyone.find((x) => x.key === end.key);
    if (p) return p.kind === "worker" && p.label && p.label !== p.name ? `${p.name} (${p.label})` : p.name;
  }
  return botOfAddress(a) ?? a;
}

/** The log's rows: `{ id, from, to, at, when }`, newest first, at most LOG_MAX. */
export function logRows(letters, everyone, now = Date.now()) {
  const list = (Array.isArray(letters) ? letters : []).filter((l) => l?.id);
  return list
    .slice()
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
    .slice(0, LOG_MAX)
    .map((l) => ({ id: l.id, from: endName(everyone, l.from), to: endName(everyone, l.to), at: l.at ?? null, when: clock(l.at, now) }));
}

/** 14:05 (5m ago); a letter of another day says its date. */
export function clock(at, now) {
  if (typeof at !== "number") return "";
  const d = new Date(at);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const sameDay = new Date(now).toDateString() === d.toDateString();
  const day = sameDay ? hm : `${d.getDate()}.${String(d.getMonth() + 1).padStart(2, "0")} ${hm}`;
  return `${day} · ${ago(now - at)} ago`;
}

/** The legend: each picture and what it says. `sprite` is a picture in sprites/. */
export const LEGEND = [
  { sprite: "p0-type0", text: "At the desk, typing: working" },
  { sprite: "bubble-blocked", text: "A red ! in your queue: needs you (blocked)" },
  { sprite: "bubble-ask", text: "An orange ? in your queue: a question for you in Items" },
  { sprite: "p0-sofa", text: "In the lounge: idle or done" },
  { sprite: "desk-off", text: "An empty desk, a dim plate: away, nothing of it runs" },
  { sprite: "p1-stand", text: "A worker: an agent a bot or an agent started; its plate says its space or work" },
  { sprite: "p0-mini", text: "Small, by a worker's desk: a trainee (an agent the worker started)" },
  { sprite: "envelope", text: "An envelope: a letter on its way; the reader stops to read it" },
  { text: "QA over desks: a role's zone; a \"[QA] …\" bot sits there", badge: "QA" },
  { text: "A pin on a plate: this desk is kept for them (hover someone: Pin, Swap)", badge: "📌" },
];
