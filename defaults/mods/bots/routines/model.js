// A bot's routines as the card shows and edits them. Pure functions over the
// files `routines/<name>.md` (docs/plans/bots.md §6.1, §11.1 in quoterm-core)
// and `hc routines --json` (§11.3); tests call them without a window or a core.

/** A routine's name: the file's name without .md, the same rule as a bot's id. */
export const NAME = /^[a-z0-9][a-z0-9-]{0,31}$/;
/** The header fields the screen edits, in the order it writes them (§11.1). */
export const FIELDS = ["every", "once", "missed", "fresh", "notify", "enabled"];
export const DEFAULTS = { missed: "once", fresh: "yes", notify: "attention", enabled: "yes" };

const DAYS = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };

/** Examples the schedule field offers, as the core reads them. */
export const SCHEDULES = ["hourly", "daily 08:30", "weekdays 09:00", "weekly mon 10:00", "0 9 * * mon-fri"];

/**
 * A routine file: `{ fields, order, body, error }`. The header is the
 * templates' line format (`---`, `key: value` lines, `---`), read as the core
 * reads it: keys keep their case (`Check:` is not `check:`), every non-empty
 * header line is a field. Unknown fields (`on`, `check`, later ones) are kept
 * in `order` so a save doesn't drop them.
 */
export function parseRoutine(text) {
  const src = String(text ?? "").replace(/\r\n/g, "\n");
  const lines = src.split("\n");
  const fields = {};
  const order = [];
  if (lines[0] !== "---") return { fields, order, body: src.trim(), error: "no header (--- … ---)" };
  let end = -1;
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.startsWith("---")) { end = i; break; }
    if (!line.trim()) continue;
    const at = line.indexOf(":");
    if (at < 0) return { fields, order, body: "", error: `not a field: ${line.trim()}` };
    const key = line.slice(0, at).trim();
    fields[key] = line.slice(at + 1).trim();
    if (!order.includes(key)) order.push(key);
  }
  if (end < 0) return { fields, order, body: "", error: "the header has no closing ---" };
  const body = lines.slice(end + 1).join("\n").trim();
  return { fields, order, body, error: check(fields, body) };
}

/**
 * What is surely wrong with a routine, or null. Only what no core would take:
 * when it runs is missing or doubled, a closed choice has another word, the
 * text is empty. Schedules, dates and events are the core's to judge (its
 * error shows in the list, see `merge`): it reads more than a copy here would.
 */
export function check(fields, body = null) {
  const has = (k) => fields[k] != null && fields[k] !== "";
  if (!has("every") && !has("once") && !has("on")) return "needs every:, once: or on: (when it runs)";
  if (has("every") && has("once")) return "has both every: and once:; keep one";
  for (const [k, ok] of [["missed", ["once", "skip"]], ["fresh", ["yes", "no"]], ["notify", ["attention", "always", "never"]], ["enabled", ["yes", "no"]]]) {
    if (has(k) && !ok.includes(fields[k])) return `${k}: is ${ok.join(" or ")}`;
  }
  if (body != null && !String(body).trim()) return "the text is empty: it is the letter each run sends";
  return null;
}

/** The schedule in words: "Every Monday at 10:00", "Once, 2026-12-12 10:00", "When a letter is forgotten". */
export function human(fields) {
  if (fields.once) {
    const d = new Date(fields.once);
    return Number.isNaN(d.getTime()) ? `Once, ${fields.once}` : `Once, ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  const every = String(fields.every ?? "").trim();
  if (!every) return fields.on ? (fields.on === "forgotten" ? "When a letter to the bot is forgotten" : `On ${fields.on}`) : "No schedule";
  const w = every.split(/\s+/);
  const day = DAYS[String(w[1] ?? "").toLowerCase()];
  if (every === "hourly") return "Every hour";
  if (w[0] === "daily" && w.length === 2) return `Every day at ${w[1]}`;
  if (w[0] === "weekdays" && w.length === 2) return `Weekdays at ${w[1]}`;
  if (w[0] === "weekly" && w.length === 3 && day) return `Every ${day} at ${w[2]}`;
  if (w.length === 5) return `Cron ${every}`;
  return every;
}
const pad = (n) => String(n).padStart(2, "0");

/**
 * The file's text with these fields changed (null or "" removes one) and,
 * when given, a new body. Fields stay in their order; new ones follow
 * FIELDS; unknown ones are kept as they were.
 */
export function writeRoutine(text, changes, body) {
  const old = text == null ? { fields: {}, order: [], body: "" } : parseRoutine(text);
  const fields = { ...old.fields };
  for (const [k, v] of Object.entries(changes ?? {})) {
    if (v == null || v === "") delete fields[k];
    else fields[k] = String(v).replace(/\n/g, " ").trim();
  }
  const order = [...old.order.filter((k) => k in fields), ...FIELDS.filter((k) => k in fields && !old.order.includes(k)), ...Object.keys(fields).filter((k) => !old.order.includes(k) && !FIELDS.includes(k))];
  const head = order.map((k) => `${k}: ${fields[k]}`).join("\n");
  const text2 = String(body ?? old.body ?? "").replace(/\s+$/, "");
  return `---\n${head}\n---\n${text2}\n`;
}

/** A new routine's file: daily at 09:00, on, defaults written out. */
export const newRoutine = (body = "") => writeRoutine(null, { every: "daily 09:00", ...DEFAULTS }, body || "Describe what to do on each run. Answer this letter with the result.");

/**
 * The mark of the last run (`last` from `hc routines`), or "Never ran". A run
 * that could not start (`last.failed`, its reason) is a failure, not a skip
 * and not a letter: `message` is then the core's unread notice, whose state
 * says nothing of the run.
 */
export function lastMark(last) {
  if (!last) return { text: "Never ran", tone: "dim" };
  if (last.failed) return { text: "Failed to start", tone: "blocked", why: String(last.failed) };
  if (last.skipped) return { text: `Skipped: ${SKIPPED[last.skipped] ?? last.skipped}`, tone: "dim" };
  if (last.owed) return { text: "No answer", tone: "blocked" };
  switch (last.state) {
    case "answered": return { text: "✓✓ answered", tone: "done" };
    case "read": return { text: "✓✓ read", tone: "done" };
    case "delivered": return { text: "✓ delivered, no answer yet", tone: "working" };
    case "queued":
    case "delivering": return { text: "Waiting to run", tone: "working" };
    case "bounced": return { text: "Didn't run", tone: "blocked" };
    default: return { text: last.state ?? "", tone: "dim" };
  }
}
const SKIPPED = { missed: "missed while off", check: "its check said no", paused: "the bot was paused" };

/**
 * The routines the screen lists: every file (by name), with what the core
 * says of it (`next_ms`, `last`, `thread`, its error) when it lists one, and
 * who made it and when (`origins`, see files.js). A file the core doesn't
 * list yet is `seen: false`. The core's error wins over the local check: it
 * is the one that decides whether the routine runs.
 */
export function merge(files, coreList, origins = {}) {
  const byName = new Map((coreList ?? []).map((r) => [r.name, r]));
  return (files ?? []).map((f) => {
    const parsed = parseRoutine(f.text);
    const r = byName.get(f.name) ?? null;
    const enabled = (parsed.fields.enabled ?? "yes") !== "no";
    return {
      name: f.name, path: f.path, text: f.text, ...parsed,
      enabled,
      schedule: human(parsed.fields),
      seen: Boolean(r),
      next_ms: enabled ? r?.next_ms ?? null : null,
      last: r?.last ?? null,
      thread: r?.thread ?? null,
      error: (r ? r.error : null) ?? parsed.error ?? null,
      origin: origins[f.name] ?? null,
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

/** Who made a routine and when, in words: "added by Колямба, Dec 1" (git) or "file made Dec 1". */
export function originText(origin, now) {
  if (!origin?.at_ms) return null;
  const at = when(origin.at_ms, now);
  return origin.by ? `added by ${origin.by}, ${at}` : `file made ${at}`;
}

/** Notices the core writes into a routine's conversation (c3 routines.rs SKIPPED, FAILED). */
const SKIP = /^routine skipped \(([^)]*)\)/;
const FAIL = /^routine failed:?\s*/;

/**
 * A routine's history (§6.3): its whole conversation, the latest first. A
 * run is the owner's letter to the conversation (the start), with the bot's
 * answers after it up to the next run. The core's notices are entries of
 * their own, wherever they fall: a skip (`routine skipped (missed): …`, also
 * before the first run or after an answered one), a failure, any other.
 */
export function runs(messages, address) {
  const list = [...(messages ?? [])].sort((a, b) => (a.created_ms ?? 0) - (b.created_ms ?? 0) || String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
  const out = [];
  let run = null;
  for (const m of list) {
    if (m.from === "owner" && m.to === address) {
      const settled = ["read", "answered", "bounced"].includes(m.state);
      run = { kind: "run", id: m.id, at: m.created_ms ?? 0, state: m.state, owed: Boolean(m.owed_ms) && !settled, forgotten: Boolean(m.forgotten_ms) && !settled, answers: [] };
      out.push(run);
    } else if (m.from === address && run) run.answers.push(m);
    else if (m.from === "mail") {
      const text = m.text ?? "";
      const skipped = SKIP.exec(text);
      const failed = !skipped && FAIL.test(text);
      const why = skipped ? skipped[1] : failed ? text.replace(FAIL, "").split("\n")[0].trim() || null : null;
      out.push({ kind: skipped ? "skipped" : failed ? "failed" : "notice", id: m.id, at: m.created_ms ?? 0, why, text });
    }
  }
  return out.reverse();
}

/** An entry's mark in the history list. */
export function runMark(entry) {
  if (entry.kind === "skipped") return { text: `Skipped: ${SKIPPED[entry.why] ?? entry.why ?? "?"}`, tone: "dim" };
  if (entry.kind === "failed") return { text: "Failed to start", tone: "blocked", why: entry.why };
  if (entry.kind === "notice") return { text: "Note", tone: "dim" };
  if (entry.forgotten) return { text: "No answer", tone: "blocked" };
  if (entry.answers.length || entry.state === "answered") return { text: "✓✓ answered", tone: "done" };
  if (entry.owed) return { text: "Owed", tone: "working" };
  return lastMark({ state: entry.state });
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function when(ms, nowMs) {
  const d = new Date(ms);
  const date = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return new Date(nowMs).getFullYear() === d.getFullYear() ? date : `${date}, ${d.getFullYear()}`;
}
