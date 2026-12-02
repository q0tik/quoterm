// The bot card's tabs: one registry the card draws from, so each stream adds
// its screen in its own folder without touching the card.
//
// A tab is a plain object:
//
//   export default {
//     id: "conversations",          // unique, [a-z0-9-]; the card's `tab` prop picks it
//     title: "Conversations",       // the tab's label
//     order: 20,                    // left to right, ascending
//     when: (bot) => true,          // optional: shown for this bot only when true
//     init(bot, ctx) {},            // optional: once per bot per open card (ctx.state starts empty)
//     render(bot, ctx) { return div()… },   // each frame; must not notify or setShared
//     tick(bot, ctx, cx) {},        // optional: once right after init (even in a hidden window),
//                                   //   then about once a second while this tab shows and the window
//                                   //   is visible; read the core here (cx.spawn, cx.notify)
//     command(bot, ctx, name, cx) {},  // optional, Settings only for now: `bots.bot-<id>.<name>`
//                                   //   reaches it (the card shows the tab first)
//     close(bot, ctx) {},           // optional: when the card closes
//   };
//
// `bot` is what the card read (see card.js `load`): `{ id, dir, root, text, fields,
// order, body, error, soul, memory, settings, live, listing, asset }` (`asset`: the
// avatar as an image() path, or null). `ctx` is
// `{ t, state, cx, reload, setNote, open, close, run, qc, shared, setShared }`: `t` the theme,
// `state` this tab's own object (kept while the card shows this bot), `reload()`
// rereads the bot's files and redraws, `setNote(text, level)` shows a line
// under the header, `open(tabId)` switches tabs; `run`, `qc`, `shared`, `setShared`
// are herdr's. There is no stored `cx`: init only fills `ctx.state`; work
// that waits goes in handlers (their own `cx`) or in `tick`. Handlers get their own `cx`
// (call `cx.notify()` after changing `ctx.state`). Give elements ids starting
// `bot-<tab id>-`.
//
// Built-in tabs live in their stream's folder and are listed here once; a mod
// or a test adds one more with `registerTab(tab)` (same id: replaced).
import settings from "../settings/tab.js";
import soul from "../settings/soul.js";
import pause from "../settings/pause.js";
import conversations from "../conversations/tab.js";
import routines from "../routines/tab.js";
import skills from "../skills/tab.js";
import tasks from "../tasks/tab.js";

const registry = new Map();

/** Adds a tab to every card (one with the same id is replaced). Returns a function that removes it. */
export function registerTab(tab) {
  if (!tab || typeof tab.id !== "string" || !/^[a-z0-9-]+$/.test(tab.id)) throw new Error("a tab needs an id of a-z, 0-9 and -");
  if (typeof tab.render !== "function") throw new Error(`tab ${tab.id} needs render(bot, ctx)`);
  registry.set(tab.id, { title: tab.id, order: 100, ...tab });
  return () => { if (registry.get(tab.id)?.render === tab.render) registry.delete(tab.id); };
}

/** The tabs this bot's card shows, in order. */
export function tabsFor(bot) {
  return [...registry.values()].filter((tab) => !tab.when || tab.when(bot)).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

/** A tab by id, or null. */
export const tabById = (id) => registry.get(id) ?? null;

for (const tab of [settings, soul, conversations, tasks, routines, skills, pause]) registerTab(tab);
