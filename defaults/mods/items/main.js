// Agents' items for the person (the core's `qc item`, ITEMS.md): work an
// agent shows the owner, with its questions. Two copies: one in the status bar
// counts what needs the person and announces each new question; one in a
// window lists the items by status and opens one: its feed, its questions
// with their options, a comment, Done and Cancel. Both look with `qc item ls`.
import { View } from "gpui-kit";
import { InputState, ScrollHandle, TextareaState } from "gpui-base";
import { checking, closeOverlay, exec, nextCommand, notify, props, run, setShared, shared, theme, window as appWindow } from "herdr";
import * as core from "./lib/core.js";
import { arrivals, counts, isClosed, newer, openQuestions, ownWrite, pendingMail, reachable, tip } from "./lib/model.js";
import { MOD } from "./ui/kit.js";
import { itemsBar } from "./ui/bar.js";
import { itemsWindow } from "./ui/window.js";

export const BAR_POLL_MS = 4000;
export const WINDOW_POLL_MS = 1500;
/** The open Items window: `{ id, run }` (as the Mail window keeps it). */
export const KEY_WINDOW = "quoterm.items.window";
/** An item for a window about to open: `{ item, taken }`; it takes it once. */
export const KEY_SHOW = "quoterm.items.show";
/** The last event the person saw of each item: `{ i12: "e44" }`. */
export const KEY_SEEN = "quoterm.items.seen";
// Module code runs once per app start and per reload, for every copy at once.
const RUN = `${Date.now()}-${Math.random()}`;

/** The Items window open now, if one is. */
export function openWindow() {
  const w = shared(KEY_WINDOW);
  return w && w.run === RUN ? w.id : null;
}

/** The bar's part of `items.open[-<id>]`: with no window, open one with
 *  `mod.open` (as the key and the palette do, so the key closes it again) on
 *  that item. An open window gets the same command and switches itself. */
export function showItems(id) {
  if (openWindow()) return;
  if (id) setShared(KEY_SHOW, { item: id, taken: false });
  run("mod.open", { name: MOD });
}

export const AS_TERMINAL = "Quoterm was started inside a terminal of the core (QC_TERMINAL_ID, or HC_TERMINAL_ID from an older core, is set), so the core takes it for that terminal's agent. Start Quoterm from the Dock or your launcher to answer as yourself.";
/** Said when a Done or Cancel met a newer version than the one shown. */
export const CHANGED = "Item changed while you were looking: read it again, then decide.";

/** Kinds that say the core couldn't answer now: it will again. */
const PASSING = new Set(["unavailable", "busy", "unreachable", "io"]);

/** A refusal in words: the core's own message, or why this app can't write. */
export function refusal(r) {
  if (r.kind === "not_an_agent" || r.kind === "not_yours" || r.kind === "owner_only") return AS_TERMINAL;
  return r.error;
}

export default class Items extends View {
  /** The core's command as people type it here (`qc`, or `hc` for an older core). */
  get cli() { return core.cli(); }

  init(_props, cx) {
    const p = props() ?? {};
    this.inWindow = Boolean(p.overlay);
    Object.assign(this, { data: null, error: null, unsupported: false, loading: true, polling: false, failures: 0 });
    if (this.inWindow) this.initWindow(p, cx);
    else this.initBar(cx);
    if (checking()) return;
    this.poll(cx);
    cx.timer.every(this.inWindow ? WINDOW_POLL_MS : BAR_POLL_MS, (next) => this.tick(next));
  }

  initBar(cx) {
    this.prev = null;
    cx.spawn(async () => {
      for (;;) {
        const c = await nextCommand();
        if (c === "open") showItems(null);
        else if (c.startsWith("open-")) showItems(c.slice("open-".length));
      }
    });
  }

  initWindow(p, cx) {
    this.sendKey = appWindow()?.platform === "macos" ? "⌘↩" : "Ctrl+Enter";
    const show = shared(KEY_SHOW);
    const id = p.item ?? (show && !show.taken ? show.item : null);
    if (show && !show.taken) setShared(KEY_SHOW, { ...show, taken: true });
    this.selected = id;
    this.card = null;
    this.cardError = null;
    this.showing = false;
    this.agent = null;
    this.picking = false;
    this.closedOpen = false;
    // Each item keeps its own comment draft.
    this.drafts = new Map();
    this.draft = TextareaState.new({ placeholder: "Write a comment…", rows: 2 });
    this.draft.set_auto_grow?.(2, 6);
    this.draftFocused = false;
    this.draft.on("change", (_e, next) => { this.note = null; next.notify(); });
    this.draft.on("focus", (_e, next) => { this.draftFocused = true; next.notify(); });
    this.draft.on("blur", (_e, next) => { this.draftFocused = false; next.notify(); });
    this.draft.on("submit", (e, next) => { if (e?.secondary) this.comment(next); });
    // The open item's chosen options and own answers: { q1: 2 }, { q1: InputState }.
    this.picks = new Map();
    this.own = new Map();
    // A write whose answer never came (the core restarting, a lost answer):
    // { i12: { kind, text, version, after } }. The next read of the card finds
    // it there or not; a repeat goes from the same version, so the core says
    // `conflict` rather than writing it twice.
    this.pending = new Map();
    // Done… / Cancel…: { kind } with its note or reason field.
    this.dialog = null;
    this.reason = InputState.new({ placeholder: "" });
    this.reason.on("change", (_e, next) => { next.notify(); });
    this.busy = null;
    this.note = null;
    this.scrolled = null;
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    if (!checking()) setShared(KEY_WINDOW, { id: p.overlay, run: RUN });
    cx.spawn(async (next) => {
      for (;;) this.command(await nextCommand(), next);
    });
    this.handle.focus();
  }

  // ---- looking

  /** The timer. The bar looks always: its count and notifications are for when
   *  the person isn't looking. The window looks only while it is shown (minimized,
   *  hidden or covered it waits, `window()` being null during a check); shown
   *  again, its next tick looks at once. */
  tick(cx) {
    if (this.inWindow && appWindow()?.visible === false) return;
    this.poll(cx);
  }

  poll(cx) {
    if (this.polling) return;
    this.polling = true;
    cx.spawn(async (next) => {
      const r = await core.list();
      this.polling = false;
      this.take(r, next);
      next.notify();
    });
  }

  take(r, cx) {
    this.loading = false;
    if (!r.ok) {
      this.unsupported = Boolean(r.unsupported);
      // A core restarting is said only when it lasts: the second miss in a row.
      const passing = !r.kind || PASSING.has(r.kind);
      this.failures = passing ? this.failures + 1 : 0;
      if (!passing || this.unsupported || this.failures >= 2) this.error = r.error;
      return;
    }
    this.failures = 0;
    Object.assign(this, { data: r.json, error: null, unsupported: false });
    if (this.inWindow) {
      this.markSeen();
      this.refreshCard(cx);
    } else this.announce();
  }

  items() {
    return this.data?.items ?? [];
  }

  summary(id = this.selected) {
    return this.items().find((i) => i.id === id) ?? null;
  }

  /** The bar: a notification for each new question and each answer that came back. */
  announce() {
    const { notes, next } = arrivals(this.prev, this.items());
    this.prev = next;
    for (const n of notes) {
      notify({ title: n.title, body: n.body, level: n.level, action: { name: `${MOD}.open-${n.item}` } });
    }
  }

  /** The window: the open card is read again when the item changed (a newer
   *  version, `returned` turned) or while the person's last letter can still
   *  change its mark. Otherwise the list is enough. */
  refreshCard(cx) {
    if (!this.selected || this.showing) return;
    const s = this.summary();
    const c = this.card;
    const stale = !c || c.item.id !== this.selected
      || (s && (s.version !== c.item.version || Boolean(s.returned) !== Boolean(c.item.returned)))
      || pendingMail(c.events);
    if (stale) this.loadCard(cx);
  }

  loadCard(cx) {
    const id = this.selected;
    if (!id) return;
    this.showing = true;
    cx.spawn(async (next) => {
      const r = await core.show(id);
      this.showing = false;
      if (this.selected !== id) return;
      if (r.ok) {
        this.card = r.json;
        this.cardError = null;
        this.settled(id);
        this.ensureFields();
        this.markSeen();
      } else if (!r.kind || !PASSING.has(r.kind)) this.cardError = r.error;
      next.notify();
    });
  }

  /** What the person has open in front of them is seen; a hidden window leaves it bold. */
  markSeen() {
    const w = appWindow();
    const s = this.summary();
    if (!s?.last_event?.id || !w?.visible || !w?.active) return;
    const seen = shared(KEY_SEEN) ?? {};
    if (seen[s.id] && !newer(s.last_event.id, seen[s.id])) return;
    setShared(KEY_SEEN, { ...seen, [s.id]: s.last_event.id });
  }

  // ---- moving around

  open(id, cx) {
    if (this.selected) this.drafts.set(this.selected, this.draft.value());
    if (this.selected !== id) {
      this.picks = new Map();
      this.own = new Map();
      this.dialog = null;
      this.note = null;
      this.card = null;
      this.cardError = null;
    }
    this.selected = id;
    this.draft.set_value(this.drafts.get(id) ?? "");
    this.picking = false;
    this.markSeen();
    this.loadCard(cx);
    cx.notify();
  }

  filter(address, cx) {
    this.agent = address;
    this.picking = false;
    cx.notify();
  }

  command(c, cx) {
    if (c.startsWith("open-")) this.open(c.slice("open-".length), cx);
  }

  dismiss() {
    closeOverlay(props()?.overlay);
  }

  close() {
    if (this.inWindow && openWindow() === props()?.overlay) setShared(KEY_WINDOW, null);
  }

  key(e, cx) {
    if (e.key !== "escape") return;
    if (this.dialog) this.dialog = null;
    else if (this.picking) this.picking = false;
    else this.dismiss();
    cx.stop_propagation();
    cx.notify();
  }

  openLink(link) {
    if (link.kind !== "url") return;
    const platform = appWindow()?.platform;
    const [cmd, args] = platform === "macos" ? ["open", [link.ref]]
      : platform === "windows" ? ["rundll32", ["url.dll,FileProtocolHandler", link.ref]]
      : ["xdg-open", [link.ref]];
    exec(cmd, args).catch(() => {});
  }

  // ---- answering

  /** The open card's item, as last read. */
  item() {
    return this.card?.item?.id === this.selected ? this.card.item : null;
  }

  canWrite() {
    const item = this.item();
    return Boolean(item) && reachable(item) && !this.busy;
  }

  /** A click on an option. With one open question (and no own answer open)
   *  it answers at once; with several it's remembered until Send answers. */
  choose(q, n, cx) {
    if (!this.canWrite()) return;
    const open = openQuestions(this.item());
    if (open.length === 1 && !this.own.has(q.id)) {
      this.answer([{ question: q.id, pick: n }], cx);
      return;
    }
    if (this.picks.get(q.id) === n) this.picks.delete(q.id);
    else this.picks.set(q.id, n);
    cx.notify();
  }

  /** "Own answer…": a text field under the question. */
  toggleOwn(q, cx) {
    if (this.own.has(q.id)) this.own.delete(q.id);
    else {
      const field = this.textField();
      this.own.set(q.id, field);
      field.focus();
    }
    cx.notify();
  }

  /** A question without options is answered in words: its field is there at once. */
  ensureFields() {
    for (const q of openQuestions(this.item())) {
      if (!(q.options ?? []).length && !this.own.has(q.id)) this.own.set(q.id, this.textField());
    }
  }

  textField() {
    const field = InputState.new({ placeholder: "Your answer…" });
    field.on("change", (_e, next) => { this.note = null; next.notify(); });
    field.on("submit", (_e, next) => { if (openQuestions(this.item()).length === 1) this.sendAnswers(next); });
    return field;
  }

  /** The card read again: a write whose answer was lost is there, so it is done. */
  settled(id) {
    const p = this.pending.get(id);
    if (!p || !ownWrite(this.card?.events, p)) return;
    this.pending.delete(id);
    this.wrote(id, p.kind);
  }

  /** A write went through: its draft or dialog goes. */
  wrote(id, kind) {
    if (kind === "comment") {
      this.drafts.delete(id);
      if (this.selected === id) this.draft.set_value("");
    } else if (this.selected === id) {
      this.dialog = null;
      this.reason.set_value("");
    }
    if (this.selected === id) this.note = null;
  }

  /** The version and last event a write goes from: a pending one's, else the card's. */
  basisFor(id, kind, text) {
    const p = this.pending.get(id);
    return p && p.kind === kind && p.text === text ? p : { kind, text, ...this.basis() };
  }

  /** After a write: done, lost (kept to find later) or refused. */
  after(id, sent, r) {
    if (r.ok) {
      this.pending.delete(id);
      this.wrote(id, sent.kind);
      return;
    }
    if (!r.kind || PASSING.has(r.kind)) this.pending.set(id, sent);
    else this.pending.delete(id);
    if (this.selected === id) this.note = refusal(r);
  }

  /** What Send answers would send: each open question with a pick or own text. */
  answers() {
    const out = [];
    for (const q of openQuestions(this.item())) {
      const pick = this.picks.get(q.id) ?? null;
      const text = this.own.get(q.id)?.value().trim() || null;
      if (pick != null || text) out.push({ question: q.id, pick, text });
    }
    return out;
  }

  sendAnswers(cx) {
    const answers = this.answers();
    if (answers.length) this.answer(answers, cx);
  }

  answer(answers, cx) {
    const item = this.item();
    if (!item || this.busy) return;
    this.busy = "answer";
    this.note = null;
    cx.notify();
    cx.spawn(async (next) => {
      const r = await core.answer(item.id, answers);
      this.busy = null;
      if (r.ok) {
        for (const a of answers) { this.picks.delete(a.question); this.own.delete(a.question); }
        if (r.json?.item && this.selected === item.id) this.card = { item: r.json.item, events: this.card?.events ?? [] };
        this.loadCard(next);
      } else {
        this.note = refusal(r);
        if (r.kind === "withdrawn" || r.kind === "closed" || r.kind === "answered") this.loadCard(next);
      }
      this.poll(next);
      next.notify();
    });
  }

  /** A comment, Done or Cancel, sent with the version shown (`--expected-version`).
   *  On `conflict` the card is read after the last event shown: the person's own
   *  write there means it went through before; a comment without it goes again on
   *  the new version; Done and Cancel without it stop and say the item changed. */
  async write(kind, id, text, version, after) {
    let v = version;
    let since = after;
    for (let tries = 0; tries < 3; tries += 1) {
      const r = kind === "comment" ? await core.comment(id, text, v)
        : kind === "done" ? await core.done(id, text, v)
        : await core.cancel(id, text, v);
      if (r.ok || r.kind !== "conflict") return r;
      const s = await core.show(id, since);
      if (!s.ok) return r;
      if (ownWrite(s.json.events, { kind, text, after: since })) return { ok: true, json: s.json, already: true };
      if (kind !== "comment") return { ok: false, kind: "conflict", error: CHANGED, changed: true };
      v = s.json.item.version;
      since = s.json.events?.at(-1)?.id ?? since;
    }
    return { ok: false, kind: "conflict", error: CHANGED };
  }

  /** The version and last event the window acts on: what the card shows. */
  basis() {
    const item = this.item();
    return { version: item?.version ?? null, after: this.card?.events?.at(-1)?.id ?? item?.last_event?.id ?? null };
  }

  comment(cx) {
    const item = this.item();
    const text = this.draft.value().trim();
    if (!item || !text || this.busy) return;
    const sent = this.basisFor(item.id, "comment", text);
    this.busy = "comment";
    this.note = null;
    cx.notify();
    cx.spawn(async (next) => {
      const r = await this.write("comment", item.id, text, sent.version, sent.after);
      this.busy = null;
      this.after(item.id, sent, r);
      if (r.ok) this.loadCard(next);
      this.poll(next);
      next.notify();
    });
  }

  openDialog(kind, cx) {
    if (!this.item()) return;
    this.dialog = { kind };
    this.reason.set_value("");
    this.note = null;
    this.reason.focus();
    cx.notify();
  }

  finish(cx) {
    const item = this.item();
    const kind = this.dialog?.kind;
    const text = this.reason.value().trim();
    if (!item || !kind || this.busy || (kind === "cancel" && !text)) return;
    const sent = this.basisFor(item.id, kind, text);
    this.busy = kind;
    this.note = null;
    cx.notify();
    cx.spawn(async (next) => {
      const r = await this.write(kind, item.id, text, sent.version, sent.after);
      this.busy = null;
      // Refused, the reason stays in its field and the card is read again to decide on.
      this.after(item.id, sent, r);
      this.loadCard(next);
      this.poll(next);
      next.notify();
    });
  }

  // ---- drawing

  render(_cx) {
    const t = theme();
    const c = counts(this.items());
    if (!this.inWindow) {
      const waiting = this.items().filter((i) => i.status === "needs-you");
      const one = waiting.length === 1 ? waiting[0].id : null;
      return itemsBar(t, {
        needsYou: c.needsYou, tip: tip(c, this.error), unsupported: this.unsupported, error: this.error,
        onOpen: () => run(`${MOD}.open${one ? `-${one}` : ""}`),
      });
    }
    this.follow();
    return itemsWindow(t, this, { counts: c, now: Date.now(), seen: shared(KEY_SEEN) ?? {} });
  }

  /** Keeps the open card scrolled to its newest event. */
  follow() {
    const events = this.card?.events ?? [];
    const key = this.card ? `${this.card.item.id}:${events.length}` : null;
    if (!key || key === this.scrolled) return;
    this.scrolled = key;
    // The feed's first child is the item's details, then one per event.
    this.scroll.scroll_to_item(events.length);
  }

  closedItem() {
    return isClosed(this.item()?.status);
  }
}
