// A small herdr-core with items, in memory, answering `hc item … --json` in the
// shapes of quoterm-core docs/plans/agent-items.md §3 (PR #7) and its bots delta
// (§11). Only what the items mod and the bot card's Tasks tab call: ls, show,
// answer, comment, done, cancel and add --bot. Agents act through `agent*`.
//
//   const core = itemsCore();  host.hc = core.hc;
//   core.add({ title: "Release 1.4", agent: AGENT_T7, status: "in-progress" });
//   core.agentAsk("i1", [{ prompt: "Merge?", options: ["Merge now", "Wait"] }]);

export const AGENT_T7 = { address: "t7", name: "release", live: true, bot: null };

const out = (v) => ({ code: 0, stdout: JSON.stringify(v), stderr: "" });
const refuse = (code, kind, message, hint = null) => ({ code, stdout: "", stderr: JSON.stringify({ error: { kind, message, hint } }) });
const OPEN = ["needs-you", "in-progress", "waiting", "planned"];
const closed = (s) => s === "done" || s === "cancelled";
const n = (id) => Number(String(id).replace(/^\D+/, ""));

/** Reads `--name value` and `--name=value` flags, in order. */
function flags(args) {
  const list = [];
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (!a.startsWith("--")) { list.push(["_", a]); continue; }
    const eq = a.indexOf("=");
    if (eq > 0) list.push([a.slice(2, eq), a.slice(eq + 1)]);
    else if (a === "--json" || a === "--remove") list.push([a.slice(2), true]);
    else { list.push([a.slice(2), args[i + 1]]); i += 1; }
  }
  return list;
}

export function itemsCore({ now = () => Date.now() } = {}) {
  const items = new Map();
  let events = 0;
  let mails = 0;
  let threads = 0;
  const core = { items, writes: [], mails: [], unsupported: false, unavailable: 0 };

  const item = (id) => items.get(id.startsWith("i") ? id : `i${id}`);
  const ev = (it, kind, by, data, extra = {}) => {
    events += 1;
    const e = { id: `e${events}`, item: it.id, kind, by, at_ms: now(), data, ...extra };
    it.events.push(e);
    it.version += 1;
    it.updated_ms = e.at_ms;
    return e;
  };
  const lastText = (it) => {
    const e = [...it.events].reverse().find((x) => !(x.kind === "status" && (x.data.cause === "ask" || x.data.cause === "answer")));
    if (!e) return null;
    const d = e.data;
    const text = e.kind === "comment" ? d.text
      : e.kind === "ask" ? it.questions.find((q) => q.id === d.questions[0])?.prompt
      : e.kind === "answer" ? `${d.answers[0].question} → ${d.answers[0].text ?? d.answers[0].pick[0]}`
      : e.kind === "status" ? `→ ${d.to}${d.note ? `: ${d.note}` : d.reason ? `: ${d.reason}` : ""}`
      : e.kind === "created" ? d.title : "";
    return { id: e.id, kind: e.kind, by: e.by, at_ms: e.at_ms, text: `${text ?? ""}`.split("\n")[0].slice(0, 140) };
  };
  const view = (it) => ({
    id: it.id, title: it.title, status: it.status, note: it.note, agent: { ...it.agent },
    version: it.version, returned: it.returned, created_ms: it.created_ms, updated_ms: it.updated_ms, closed_ms: it.closed_ms,
    last_event: lastText(it), description: it.description, done_means: it.done_means, origin: it.origin, thread: it.thread,
    questions: structuredClone(it.questions), links: structuredClone(it.links),
  });
  const summary = (it) => {
    const v = view(it);
    return {
      id: v.id, title: v.title, status: v.status, note: v.note, agent: v.agent, version: v.version,
      open_questions: it.questions.filter((q) => q.state === "open").length, links: it.links.length,
      returned: v.returned, created_ms: v.created_ms, updated_ms: v.updated_ms, closed_ms: v.closed_ms, last_event: v.last_event,
    };
  };
  const setStatus = (it, to, by, cause, extra = {}) => {
    const from = it.status;
    it.status = to;
    const withdrew = [];
    if (closed(to)) {
      for (const q of it.questions) if (q.state === "open") { q.state = "withdrawn"; q.withdrawn = { event: null, why: "closed" }; withdrew.push(q.id); }
      it.closed_ms = now();
    }
    const e = ev(it, "status", by, { from, to, cause, ...extra, ...(withdrew.length ? { withdrew } : {}) });
    for (const q of it.questions) if (q.withdrawn && q.withdrawn.event === null) q.withdrawn.event = e.id;
    if (to === "done" || to === "cancelled") it.note = extra.note ?? extra.reason ?? null;
    return e;
  };
  const mailOf = (it) => {
    if (!it.agent.live) return { id: null, state: "none", attempts: 0, why: `${it.agent.address} has finished` };
    mails += 1;
    const m = { id: `m${mails}`, state: "queued", attempts: 0, why: null };
    core.mails.push({ ...m, item: it.id });
    return m;
  };
  const owner = (it, first, mail) => { first.mail = mail; core.writes.push(first.id); return mail; };
  const conflict = (it, v) => (v != null && Number(v) !== it.version
    ? refuse(12, "conflict", `${it.id} is at version ${it.version}, not ${v}`, `read it again: hc item show ${it.id} --after ${it.events.at(-1).id}, then decide`)
    : null);

  /** A new item, as an agent's `add` or the owner's `add --bot` makes it. */
  core.add = ({ title, agent = AGENT_T7, status = "planned", description = null, done_means = null, by = null }) => {
    const id = `i${items.size + 1}`;
    const it = {
      id, title, status, note: null, agent: { ...agent }, version: 0, returned: false,
      created_ms: now(), updated_ms: now(), closed_ms: null, description, done_means,
      origin: { terminal: agent.bot ? null : agent.address, in: null }, thread: agent.bot ? agent.address.split("#")[1] : null,
      questions: [], links: [], events: [],
    };
    items.set(id, it);
    ev(it, "created", by ?? agent.address, { title, status, ...(description ? { description } : {}) });
    return it;
  };
  core.agentAsk = (id, questions, { context = null, replace = false } = {}) => {
    const it = item(id);
    const qs = [];
    const withdrew = [];
    if (replace) for (const q of it.questions) if (q.state === "open") { q.state = "withdrawn"; q.withdrawn = { event: null, why: "replaced" }; withdrew.push(q.id); }
    for (const q of questions) {
      const qid = `q${it.questions.length + 1}`;
      it.questions.push({
        id: qid, event: null, prompt: q.prompt,
        options: (q.options ?? []).map((o) => (typeof o === "string" ? { label: o, detail: null } : o)),
        recommended: q.recommended ?? null, state: "open", answer: null, withdrawn: null,
      });
      qs.push(qid);
    }
    const e = ev(it, "ask", it.agent.address, { ...(context ? { context } : {}), questions: qs, ...(withdrew.length ? { withdrew } : {}) });
    for (const q of it.questions) { if (qs.includes(q.id)) q.event = e.id; if (q.withdrawn?.event === null) q.withdrawn.event = e.id; }
    if (it.status !== "needs-you") setStatus(it, "needs-you", it.agent.address, "ask");
    return e;
  };
  core.agentComment = (id, text) => ev(item(id), "comment", item(id).agent.address, { text });
  core.agentGone = (id) => { item(id).agent.live = false; };
  core.mailState = (id, state, why = null) => { for (const it of items.values()) for (const e of it.events) if (e.mail?.id === id) Object.assign(e.mail, { state, why }); };

  function answer(it, fl) {
    const answers = [];
    for (const [k, v] of fl) {
      if (k === "question") answers.push({ question: v, pick: [], text: null });
      else if (k === "pick") answers.at(-1).pick = [Number(v)];
      else if (k === "text") answers.at(-1).text = v;
    }
    if (closed(it.status)) return refuse(1, "closed", `${it.id} is ${it.status}`, `it was ${it.status === "done" ? "done" : "cancelled"}`);
    const qs = answers.map((a) => it.questions.find((q) => q.id === a.question));
    if (qs.some((q) => !q)) return refuse(3, "not_found", "no such question");
    if (qs.some((q) => q.state === "withdrawn")) return refuse(1, "withdrawn", `${qs.find((q) => q.state === "withdrawn").id} was withdrawn`);
    const answered = qs.filter((q) => q.state === "answered");
    if (answered.length === qs.length) {
      const first = it.events.find((e) => e.id === answered[0].answer.event);
      return out({ item: view(it), events: [], mail: first.mail, duplicate: true });
    }
    if (answered.length) return refuse(1, "answered", `${answered[0].id} is already answered`, `send only the open ones`);
    for (const [i, a] of answers.entries()) {
      const q = qs[i];
      if (a.pick.length && (a.pick[0] < 1 || a.pick[0] > q.options.length)) return refuse(6, "invalid_params", "pick out of range");
    }
    if (!it.agent.live) return refuse(11, "finished", `${it.agent.address} has finished: the answer would reach nobody`, "cancel it or mark it done");
    const e = ev(it, "answer", "owner", { answers });
    for (const [i, a] of answers.entries()) { qs[i].state = "answered"; qs[i].answer = { event: e.id, pick: a.pick, text: a.text }; }
    const evs = [e];
    if (it.status === "needs-you" && !it.questions.some((q) => q.state === "open")) evs.push(setStatus(it, "in-progress", "owner", "answer"));
    const mail = owner(it, e, mailOf(it));
    return out({ item: view(it), events: evs, mail, duplicate: false });
  }

  core.hc = async (args) => {
    if (core.unsupported) return { code: 2, stdout: "", stderr: "error: unrecognized subcommand 'item'" };
    if (core.unavailable > 0) { core.unavailable -= 1; return refuse(5, "unavailable", "the core is restarting", "try again"); }
    if (args[0] !== "item") return refuse(2, "usage", "unexpected");
    const verb = args[1];
    const fl = flags(args.slice(2));
    const get = (k) => fl.find(([x]) => x === k)?.[1];
    const pos = fl.filter(([k]) => k === "_").map(([, v]) => v);
    if (verb === "ls") {
      const agent = get("agent");
      const list = [...items.values()]
        .filter((it) => !agent || (agent.includes("#") ? it.agent.address === agent : agent.startsWith("bot:") ? it.agent.address.startsWith(`${agent}#`) : it.agent.address === agent))
        .map(summary)
        .sort((a, b) => [...OPEN, "done", "cancelled"].indexOf(a.status) - [...OPEN, "done", "cancelled"].indexOf(b.status) || b.updated_ms - a.updated_ms);
      return out({ items: list });
    }
    if (verb === "add") {
      const bot = get("bot");
      if (!bot) return refuse(1, "not_an_agent", "the owner adds items only for a bot", "hc item add --bot <id>");
      if (bot !== "cto") return refuse(3, "not_found", `no bot ${bot}`, "hc bots");
      threads += 1;
      const conversation = `bot:${bot}#th${100 + threads}`;
      const status = get("status") ?? "planned";
      const it = core.add({ title: get("title"), description: get("description") ?? null, status, agent: { address: conversation, name: "[CTO] Колямба", live: true, bot }, by: "owner" });
      return out({ item: view(it), events: it.events, conversation, terminal: status === "in-progress" ? "t22" : null });
    }
    const it = pos[0] && item(pos[0]);
    if (!it) return refuse(3, "not_found", `no item ${pos[0]}`);
    if (verb === "show") {
      const after = get("after");
      return out({ item: view(it), events: it.events.filter((e) => !after || n(e.id) > n(after)) });
    }
    if (verb === "answer") return answer(it, fl);
    const c = conflict(it, get("expected-version"));
    if (c) return c;
    if (verb === "comment") {
      const e = ev(it, "comment", "owner", { text: get("text") });
      return out({ item: view(it), events: [e], mail: owner(it, e, mailOf(it)) });
    }
    if (verb === "done" || verb === "cancel") {
      if (closed(it.status)) return refuse(1, "closed", `${it.id} is ${it.status}`);
      const extra = verb === "done" ? (get("note") ? { note: get("note") } : {}) : { reason: get("reason") };
      const e = setStatus(it, verb === "done" ? "done" : "cancelled", "owner", verb, extra);
      return out({ item: view(it), events: [e], mail: owner(it, e, mailOf(it)) });
    }
    return refuse(2, "usage", `unknown ${verb}`);
  };
  return core;
}
