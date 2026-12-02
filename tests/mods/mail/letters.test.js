// The mail bar reads every mailbox (`hc mail ls --all`) for the office's summary
// of letters, and still counts, badges, announces and summarizes only the
// owner's mail, exactly as with `--mailbox owner`.
process.env.TZ = "UTC";
import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeCx, host, resetHost, settle } from "./stubs/host.mjs";

const T0 = Date.UTC(2026, 11, 1, 9, 0, 0);
Date.now = () => T0 + 3600e3;
const { default: Mail } = await import("../../../defaults/mods/mail/main.js");
const { letters, ownerPart, LETTERS_KEEP } = await import("../../../defaults/mods/mail/lib/model.js");

const msg = (id, thread, from, to, state, extra = {}) => ({ id, thread, from, to, text: `secret text of ${id}`, state, attempts: 0, created_ms: T0 + Number(id.slice(1)) * 1000, ...extra });
const reply = (data) => ({ code: 0, stdout: JSON.stringify(data), stderr: "" });
const AGENTS = [{ address: "t5", tab_name: "release", space_name: "demo", status: "idle", program: { name: "Claude Code", icon: null, tint: true } }];

// The owner's mail, and letters between agents the owner's mailbox never shows.
const OWNERS = [msg("m1", "th1", "t5", "owner", "delivered"), msg("m2", "th2", "owner", "t4", "read")];
const BETWEEN = [msg("m3", "th3", "t4", "t5", "delivered"), msg("m4", "th3", "t5", "t4", "delivered", { in_reply_to: "m3" }), msg("m5", "th4", "bot:cto#th4", "t5", "delivered")];
const NOTICE = [msg("m6", "th1", "mail", "owner", "delivered")];

/** A core that answers `--all` with everything and `--mailbox owner` with the owner's only;
 *  `old`: a core from before --all, which refuses the flag. */
function core(messages, { old = false } = {}) {
  host.hc = async (args) => {
    if (args[1] !== "ls") return { code: 1, stdout: "", stderr: "unexpected" };
    if (args.includes("--all")) {
      if (old) return { code: 2, stdout: "", stderr: '{"error":{"kind":"usage","message":"unexpected argument \'--all\' found"}}' };
      return reply({ messages, threads: [...new Set(messages.map((m) => m.thread))].map((id) => ({ id, labels: {} })) });
    }
    const own = messages.filter((m) => m.from === "owner" || m.to === "owner");
    return reply({ messages: own, threads: [...new Set(own.map((m) => m.thread))].map((id) => ({ id, labels: {} })) });
  };
}

async function bar() {
  host.props = null;
  host.agents = AGENTS;
  host.terminals = AGENTS.map((a) => ({ ...a, state: "live" }));
  const cx = fakeCx();
  const view = new Mail();
  view.init(null, cx);
  await settle(cx);
  return { view, cx };
}

/** What the bar did with the owner's mail: its badge, notes and peers. */
async function ownerSide(messagesAfter) {
  const s = await bar();
  core(messagesAfter.all, messagesAfter.opts);
  s.view.poll(s.cx);
  await settle(s.cx);
  return { badges: host.badges, notes: host.notes.map((n) => n.title), peers: host.shared["quoterm.mail.peers"] };
}

test("the bar reads --all; badge, notifications and peers are the owner's mail only, as with --mailbox owner", async () => {
  // With --all.
  resetHost();
  core([...OWNERS, ...BETWEEN]);
  const withAll = await ownerSide({ all: [...OWNERS, ...BETWEEN, ...NOTICE, msg("m7", "th5", "t4", "t5", "delivered"), msg("m8", "th1", "t5", "owner", "delivered")] });
  assert.ok(host.hcs.every((a) => a.includes("--all")), "the bar asks every mailbox at once");
  // The same owner mail with an old core (--mailbox owner).
  resetHost();
  core([...OWNERS, ...BETWEEN], { old: true });
  const ownerOnly = await ownerSide({ all: [...OWNERS, ...BETWEEN, ...NOTICE, msg("m7", "th5", "t4", "t5", "delivered"), msg("m8", "th1", "t5", "owner", "delivered")], opts: { old: true } });
  assert.deepEqual(withAll, ownerOnly, "--all changes nothing the owner sees");
  assert.deepEqual(withAll.badges, ["1", "3"], "unread to the owner only: m1, then m1 m6 m8; agents' letters to each other don't count");
  assert.deepEqual(withAll.notes, ["Mail from release"], "one for the owner's conversation th1 (m6, m8), none for letters between agents");
  assert.deepEqual(withAll.peers.threads.map((t) => t.id).sort(), ["th1", "th2"], "peers: the owner's conversations only");
});

test("the bar shares the latest letters between anyone: who, to whom, when, whether it answers; never the text", async () => {
  resetHost();
  core([...OWNERS, ...BETWEEN, ...NOTICE]);
  await bar();
  const shared = host.shared["quoterm.mail.letters"];
  assert.deepEqual(shared, { letters: [
    { id: "m1", from: "t5", to: "owner", at: T0 + 1000 },
    { id: "m2", from: "owner", to: "t4", at: T0 + 2000 },
    { id: "m3", from: "t4", to: "t5", at: T0 + 3000 },
    { id: "m4", from: "t5", to: "t4", at: T0 + 4000, reply: true },
    { id: "m5", from: "bot:cto#th4", to: "t5", at: T0 + 5000 },
  ] }, "the core's notices aren't letters");
  assert.ok(!JSON.stringify(shared).includes("secret"));
  // Written again only when it changes.
  const sets = host.sets.filter(([k]) => k === "quoterm.mail.letters").length;
  const s = await bar();
  s.view.poll(s.cx);
  await settle(s.cx);
  assert.equal(host.sets.filter(([k]) => k === "quoterm.mail.letters").length, sets + 1, "a new bar copy writes once, then not again for the same letters");
});

test("a core from before --all: the bar falls back to the owner's mailbox, and shares no letters", async () => {
  resetHost();
  core([...OWNERS, ...BETWEEN], { old: true });
  const s = await bar();
  s.view.poll(s.cx);
  await settle(s.cx);
  const asked = host.hcs.map((a) => a.join(" "));
  assert.equal(asked.filter((a) => a.includes("--all")).length, 1, "--all is tried once");
  assert.ok(asked.slice(1).every((a) => a.includes("--mailbox owner")));
  assert.deepEqual(host.badges, ["1"]);
  assert.equal(host.shared["quoterm.mail.letters"], undefined);
});

test("the Mail window still reads the owner's mailbox alone", async () => {
  resetHost();
  core([...OWNERS, ...BETWEEN]);
  host.props = { overlay: "o1" };
  host.agents = AGENTS;
  host.terminals = [];
  const cx = fakeCx();
  const view = new Mail();
  view.init({ overlay: "o1" }, cx);
  await settle(cx);
  assert.ok(host.hcs.length > 0 && host.hcs.every((a) => a.includes("--mailbox") && !a.includes("--all")));
});

test("ownerPart and letters: the owner's mail as --mailbox owner gives it; at most LETTERS_KEEP letters, newest kept", () => {
  const all = { messages: [...BETWEEN, ...OWNERS, ...NOTICE], threads: [{ id: "th1" }, { id: "th2" }, { id: "th3" }, { id: "th4" }] };
  const own = ownerPart(all);
  assert.deepEqual(own.messages.map((m) => m.id), ["m1", "m2", "m6"]);
  assert.deepEqual(own.threads.map((t) => t.id), ["th1", "th2"]);
  const many = Array.from({ length: LETTERS_KEEP + 7 }, (_, i) => msg(`m${i + 1}`, "th9", "t1", "t2", "read"));
  const l = letters({ messages: many.reverse() }).letters;
  assert.equal(LETTERS_KEEP, 50);
  assert.equal(l.length, 50);
  assert.equal(l[0].id, "m8");
  assert.equal(l.at(-1).id, `m${LETTERS_KEEP + 7}`);
});
