// The `orca` object Pixel Office's renderer talks to (its storage, and its
// worker's requests and events, plugin src/protocol.ts), served from what
// Quoterm knows: lib/adapter.js shapes the people, items and letters as the
// plugin's worker would. One per copy of the office; `update(...)` hands it
// the latest and posts what changed, as the plugin's worker posts its events.
import * as adapter from "./adapter.js";

/** Where the plugin's own storage lives: one shared object, its keys the plugin's
 *  (`pins`, `botSeats`, `workerDesks`, `appearance:<key>`, `decor`, `theme`, `life`, `animals`). */
export const STORE = "quoterm.office.store";

/**
 * - `shared`, `setShared`: the app's shared state (or stand-ins in tests).
 * - `open(who)`: shows someone's terminal (`who` a person of lib/people.js);
 *   returns whether it could.
 * - `chat(key)`: the bot's current chat for its panel, as the plugin's
 *   `office.chat` answers (lib/chat.js); none: «нет данных».
 */
export function makeOrca({ shared, setShared, open, chat = null, now = () => Date.now() }) {
  const listeners = new Map();
  const storageListeners = [];
  let everyone = [];
  let agents = [];
  let items = [];
  let desks = null;
  let desksText = "";
  let extras = null;
  let extrasText = "";
  let letters = null;
  let lettersText = null;
  let seen = null;
  let mail = { entries: [], error: null, at: now() };
  let store = {};
  let storeText = JSON.stringify(shared(STORE) ?? {});
  try {
    store = JSON.parse(storeText) ?? {};
  } catch {
    store = {};
  }

  const emit = (name, value) => {
    for (const fn of listeners.get(name) ?? []) {
      try {
        fn(value);
      } catch (error) {
        console.error(`office: ${error?.stack ?? error}`);
      }
    }
  };
  const officeNow = () => ({ desks: desks ?? [], at: now() });
  const extrasNow = () => (extras ??= adapter.extras(everyone, items, agents, now()));
  const find = (key) => everyone.find((p) => p.key === key || adapter.deskKey(p.key) === key || p.address === key) ?? null;

  const orca = {
    storage: {
      async get(key) {
        return Object.hasOwn(store, key) ? store[key] : null;
      },
      async set(key, value) {
        store = { ...store, [key]: value };
        storeText = JSON.stringify(store);
        setShared(STORE, store);
      },
      async delete(key) {
        if (!Object.hasOwn(store, key)) return;
        const { [key]: _gone, ...rest } = store;
        store = rest;
        storeText = JSON.stringify(store);
        setShared(STORE, store);
      },
      async keys() {
        return Object.keys(store);
      },
      onDidChange(fn) {
        storageListeners.push(fn);
      },
    },
    document: { get: async () => "" },
    plugin: {
      on(name, fn) {
        if (!listeners.has(name)) listeners.set(name, []);
        listeners.get(name).push(fn);
      },
      async request(name, input) {
        switch (name) {
          case "office.desks":
            return officeNow();
          case "office.extras":
            return extrasNow();
          case "office.mail":
            return mail;
          case "office.chat":
            return chat ? chat(String(input?.key ?? "")) : { ok: false, reason: "нет данных" };
          case "office.openBot":
          case "office.openWorker": {
            const key = String(input?.key ?? input?.id ?? "").replace(/^w:/, "");
            const who = find(key);
            if (!who) return { opened: false, reason: "его нет среди терминалов" };
            return open(who) ? { opened: true } : { opened: false, reason: "у него нет терминала" };
          }
          case "office.debug":
            return { bots: (desks ?? []).map((d) => ({ id: d.key, name: d.name, path: "", hostId: null, agents: d.agents.length })), skipped: 0, events: 0, lastEvent: null };
          default:
            throw Object.assign(new Error(`office: no ${name} here`), { code: "unknown" });
        }
      },
    },
  };

  return {
    orca,
    /** The latest people, agents, items and letters; posts desks, extras and mail when they changed. */
    update(next) {
      everyone = next.everyone ?? everyone;
      agents = next.agents ?? agents;
      items = next.items ?? items;
      const d = adapter.desks(everyone, agents);
      const text = JSON.stringify(d);
      if (text !== desksText) {
        desksText = text;
        desks = d;
        emit("office.desks", officeNow());
      }
      const e = adapter.extras(everyone, items, agents, now());
      const eText = JSON.stringify(e.bots);
      if (eText !== extrasText) {
        extrasText = eText;
        extras = e;
        emit("office.extras", e);
      }
      // Shared state reads back as a new object each time: a letter is news by its text.
      const lText = next.letters === undefined ? lettersText : JSON.stringify(next.letters ?? null);
      if (lText !== lettersText) {
        lettersText = lText;
        letters = next.letters;
        const r = adapter.mail(letters ?? [], everyone, seen, now());
        seen = r.seen;
        mail = r.mail;
        emit("office.mail", mail);
      }
    },
    /** Another copy wrote the store: the plugin hears it as Orca's `storage.onDidChange`. */
    storeChanged(value) {
      const text = JSON.stringify(value ?? {});
      if (text === storeText) return;
      const before = store;
      store = value && typeof value === "object" ? value : {};
      storeText = text;
      for (const key of new Set([...Object.keys(before), ...Object.keys(store)])) {
        if (JSON.stringify(before[key]) === JSON.stringify(store[key])) continue;
        for (const fn of storageListeners) fn({ key });
      }
    },
    find,
  };
}
