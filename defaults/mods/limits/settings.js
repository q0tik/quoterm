// QUOTERM: Settings → Accounts. Each CLI's account (Claude, Codex,
// Antigravity), its plan and every limit window, read only.
//
// It is the limits mod's page in Settings (mod.json "settings"): Settings
// shows this view beside its list and knows nothing of the limits.
//
// One source for the bar and this page: the mod's shared
// "quoterm.limits.state". When the bar is in the shown layout and reads a
// provider, a refresh goes through its own "quoterm.limits.refresh". When it
// isn't (it ships in no layout), this page runs the mod's helpers itself, only
// when it opens or Refresh is clicked, and writes the reading to the same
// state, so the bar starts from it later.
//
// Which account a CLI is signed in to (email, name) is read when the page opens
// and kept on this page only: never in shared state, storage or logs. No token
// or credential file is read: Claude's account is `oauthAccount` in its
// .claude.json, Codex's comes from its app-server (`account/read`).
//
// More Claude and Codex accounts: Add makes the account's own folder
// (account-folder.sh: private, linked to what it shares with ~/.claude or
// ~/.codex), writes it to the registry (accounts.json, mirrored in shared
// "quoterm.accounts"; no secrets) and opens a tab running `claude auth login`
// with CLAUDE_CONFIG_DIR, or `codex login` with CODEX_HOME, set to that
// folder; the CLI signs in and keeps its tokens itself. The Default account is
// what the New menu and Start Claude/Codex here use; claude or codex typed in
// a shell stays on ~/.claude or ~/.codex. When the page opens it checks each
// added account's links (account-folder.sh check) and offers to link again.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { appHome, closeOverlay, exec, home, layout, props, readTextFile, run, setShared, shared, theme, writeTextFile } from "herdr";
import { runSh } from "./io/sh.js";
import { crashedState, fetchedState, NEVER_FETCHED } from "./lib/fetch-state.js";
import { page } from "./lib/settings-kit.js";
import {
  KEY_PREFS, KEY_REFRESH, KEY_STATE, LIMITS_MOD, MOD_REFRESH_WAIT_MS,
  ACCOUNT_KINDS, SIGN_IN_RUN, accountGroups, claudeAccountFile, claudeIdentity, codexHomeArgs, codexIdentity, findLimitsMod, kindOf, linkFindings, linkNote, modReads, providersIn, refreshCooling, signInArgv, startArgv, wantsReading,
} from "./accounts/model.js";
import { KEY_ACCOUNTS, REGISTRY_FILE, addAccount, parseRegistry, registryData, registryText, setDefault, setHidden } from "./lib/registry.js";
import { sharedClaudeConfig } from "./accounts/claude-config.js";

const TICK_MS = 1000;
const REDRAW_EVERY_MS = 15 * 1000;
const BAR_W = 200;
const FILL_MOTION = { duration: 550, easing: "ease-out", from: 0 };
const SPINNER = "mods/workspace-chrome/spinner.svg";
const DIMMED = 0.55;

const nowS = () => Math.floor(Date.now() / 1000);
const states = () => shared(KEY_STATE) ?? {};
const helper = (name) => `${appHome()}/mods/${LIMITS_MOD}/${name}`;
const registryFile = () => `${appHome()}/${REGISTRY_FILE}`;
const ACCOUNT_FOLDER = `mods/${LIMITS_MOD}/accounts/account-folder.sh`;
const SHARING = {
  claude: "Each account keeps its own history: /resume lists only the sessions started on it. Settings, CLAUDE.md, skills, agents, commands, hooks and plugins are shared with ~/.claude (linked); MCP servers are copied when the account is added. claude typed in a shell stays on ~/.claude, and agents already running stay where they are.",
  codex: "Each account keeps its own history: codex resume lists only the sessions started on it. config.toml (settings, MCP servers, trusted projects), AGENTS.md, hooks, skills, rules, prompts and plugins are shared with ~/.codex (linked). codex typed in a shell stays on ~/.codex, and agents already running stay where they are.",
};
const SHARED_WITH = { claude: "~/.claude", codex: "~/.codex" };
const CLI_NAME = { claude: "Claude", codex: "Codex" };
const sameData = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function levelColor(lv, t) {
  if (lv === "hot") return t.ansi1 ?? t.blocked;
  if (lv === "warn") return t.ansi3 ?? t.done;
  return t.ansi2 ?? t.working;
}

class Accounts {
  constructor(nameInput) {
    this.identities = {}; // provider id -> who is signed in; this page only
    this.fetching = {}; // provider id -> this page runs its helper
    this.waiting = {}; // provider id -> { since, seen }: asked the mod to read
    this.reading = {}; // provider id -> its account is being read
    this.shown = false;
    this.ticking = false;
    this.drawnAt = 0;
    this.registry = parseRegistry(shared(KEY_ACCOUNTS) ?? null);
    this.registryRaw = undefined; // accounts.json as last read; undefined: not read yet
    this.adding = null; // { provider, busy } while the name form is open
    this.links = {}; // added account id -> linkFindings(): what isn't linked
    this.problem = null; // what went wrong with the last account change
    this.problemFor = null; // the CLI whose group shows it
    this.showHidden = {}; // CLI -> its hidden accounts are listed
    this.nameInput = nameInput; // made by the page's view (state can't be made during render)
  }

  // The registry --------------------------------------------------------

  async loadRegistry() {
    let raw = null;
    try {
      raw = await readTextFile(registryFile());
    } catch {}
    this.registryRaw = raw;
    this.registry = parseRegistry(raw);
    // accounts.json is the record; shared state mirrors it for the bar and the New menu.
    if (!sameData(registryData(this.registry), registryData(parseRegistry(shared(KEY_ACCOUNTS) ?? null)))) setShared(KEY_ACCOUNTS, registryData(this.registry));
  }

  async save(next) {
    if (this.registryRaw === undefined) await this.loadRegistry();
    const text = registryText(next);
    try {
      await writeTextFile(registryFile(), text, this.registryRaw);
    } catch {
      await this.loadRegistry();
      throw new Error("accounts.json changed meanwhile: look again and retry");
    }
    this.registryRaw = text;
    this.registry = parseRegistry(text);
    setShared(KEY_ACCOUNTS, registryData(this.registry));
  }

  change(cx, work, provider) {
    this.problem = null;
    this.problemFor = provider;
    cx.spawn(async (later) => {
      try {
        await work(later);
      } catch (e) {
        this.problem = String(e?.message ?? e);
      }
      later.notify();
    });
    cx.notify();
  }

  accountOf(p) {
    return this.registry.accounts.find((a) => a.id === p.id) ?? null;
  }

  // A tab running `argv`, over this page.
  inTab(argv) {
    closeOverlay(props()?.overlay);
    run("tab.new", { argv });
  }

  startAgent(p) {
    this.inTab(startArgv(kindOf(p), this.accountOf(p), home()));
  }

  signIn(account) {
    this.inTab(signInArgv(account, home()));
  }

  makeDefault(p, cx) {
    this.change(cx, () => this.save(setDefault(this.registry, kindOf(p), p.id)), kindOf(p));
  }

  hide(id, hidden, cx) {
    this.change(cx, () => this.save(setHidden(this.registry, id, hidden)), this.registry.accounts.find((a) => a.id === id)?.provider);
  }

  openForm(provider, cx) {
    this.adding = { provider, busy: false };
    this.problem = null;
    this.problemFor = provider;
    this.nameInput.set_value("");
    this.nameInput.focus();
    cx.notify();
  }

  // Name → its own folder → the registry → a sign-in tab.
  add(cx) {
    if (!this.adding || this.adding.busy) return;
    const name = this.nameInput.value();
    const { provider } = this.adding;
    this.adding.busy = true;
    this.change(cx, async () => {
      try {
        if (this.registryRaw === undefined) await this.loadRegistry();
        const { reg, account } = addAccount(this.registry, provider, name, home());
        const made = await this.folder("make", account);
        if (made.code !== 0) throw new Error(`Couldn't make the account's folder: ${made.stderr.trim() || `exit ${made.code}`}`);
        if (provider === "claude") await this.seedClaudeConfig(account.configDir);
        await this.save(reg);
        this.adding = null;
        this.signIn(account);
      } finally {
        if (this.adding) this.adding.busy = false;
      }
    }, provider);
  }

  folder(mode, account) {
    return exec("sh", [`${appHome()}/${ACCOUNT_FOLDER}`, mode, account.provider, account.configDir]);
  }

  // What each added account holds as its own copy, or has no link to, instead of sharing it.
  checkLinks(cx) {
    for (const a of this.registry.accounts.filter((a) => !a.hidden)) {
      cx.spawn(async (later) => {
        let found = null;
        try {
          found = linkFindings(await this.folder("check", a));
        } catch {}
        this.links[a.id] = found;
        later.notify();
      });
    }
  }

  relink(account, cx) {
    this.change(cx, async (later) => {
      const r = await this.folder("link", account);
      if (r.code !== 0) throw new Error(`Couldn't link the account's folder again: ${r.stderr.trim() || `exit ${r.code}`}`);
      this.checkLinks(later);
    }, account.provider);
  }

  // The person's choices and MCP servers from ~/.claude.json, before the CLI writes its own.
  async seedClaudeConfig(dir) {
    try {
      const text = sharedClaudeConfig(await readTextFile(`${home()}/.claude.json`));
      if (text) await writeTextFile(`${dir}/.claude.json`, text, null);
    } catch {}
  }

  limitsMod() {
    return findLimitsMod(layout());
  }

  providers() {
    return providersIn(this.limitsMod(), this.registry, home());
  }

  // The page opened (again): read who is signed in, and readings older than
  // the mod's own interval.
  async open(cx) {
    await this.loadRegistry();
    this.checkLinks(cx);
    const now = nowS();
    const st = states();
    const providers = this.providers();
    for (const p of providers) this.readAccount(p, cx);
    this.read(providers.filter((p) => wantsReading(st[p.id], now)), cx);
  }

  refresh(cx) {
    this.checkLinks(cx);
    const providers = this.providers();
    for (const p of providers) this.readAccount(p, cx);
    this.read(providers, cx);
  }

  read(providers, cx) {
    const mod = this.limitsMod();
    const prefs = shared(KEY_PREFS);
    const byMod = providers.filter((p) => modReads(mod, prefs, p));
    if (byMod.length > 0) {
      const st = states();
      if (!refreshCooling(shared(KEY_REFRESH), Date.now())) setShared(KEY_REFRESH, Date.now());
      for (const p of byMod) this.waiting[p.id] = { since: Date.now(), seen: st[p.id]?.report?.observedAt ?? null };
    }
    for (const p of providers.filter((p) => !byMod.includes(p))) this.fetch(p, cx);
    cx.notify();
  }

  fetch(p, cx) {
    if (this.fetching[p.id]) return;
    this.fetching[p.id] = true;
    cx.spawn(async (later) => {
      const prev = states()[p.id] ?? NEVER_FETCHED;
      const next = await runSh([helper(p.helper), ...(p.args ?? [])])
        .then((r) => fetchedState(prev, p, r, nowS()))
        .catch((e) => crashedState(prev, p, e, nowS()));
      this.fetching[p.id] = false;
      setShared(KEY_STATE, { ...states(), [p.id]: next });
      later.notify();
    });
  }

  readAccount(p, cx) {
    const kind = kindOf(p);
    if (kind === "agy" || this.reading[p.id]) return;
    this.reading[p.id] = true;
    cx.spawn(async (later) => {
      let identity = null;
      try {
        if (kind === "claude") identity = claudeIdentity(await readTextFile(claudeAccountFile(p, home())));
        else identity = codexIdentity(await runSh([helper("helpers/codex-account.sh"), ...codexHomeArgs(p, home())]));
      } catch {}
      this.identities[p.id] = identity;
      this.reading[p.id] = false;
      later.notify();
    });
  }

  // A refresh asked of the mod runs until its reading changes, or for a while.
  readingNow(p, st) {
    if (this.fetching[p.id]) return true;
    const w = this.waiting[p.id];
    if (!w) return false;
    const answered = (st[p.id]?.report?.observedAt ?? null) !== w.seen;
    if (answered || Date.now() - w.since >= MOD_REFRESH_WAIT_MS) delete this.waiting[p.id];
    return Boolean(this.waiting[p.id]);
  }

  tick(view, cx) {
    const busy = Object.keys(this.waiting).length > 0;
    if (busy || Date.now() - this.drawnAt >= REDRAW_EVERY_MS) cx.notify();
  }

  // Pieces ---------------------------------------------------------------

  bar(t, id, row) {
    return div().relative().w(BAR_W).h(6).rounded(3).bg(t.border).flex_none()
      .child(div().id(id).absolute().left(0).top(0).h(6).rounded(3).w(Math.round(BAR_W * row.fill)).bg(levelColor(row.level, t))
        .transition("width", FILL_MOTION))
      .when(row.tick != null, (b) => b.child(div().absolute().top(-2).left(Math.round(BAR_W * row.tick)).w(1).h(10).bg(t.foreground).opacity(0.7)));
  }

  windowRow(t, a, row) {
    return h_flex().id(`st-acc-row-${a.id}-${row.id}`).gap(12).items_center()
      .when(row.hint != null, (e) => e.tooltip(row.hint))
      .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(t.muted).child(row.label))
      .child(this.bar(t, `st-acc-fill-${a.id}-${row.id}`, row))
      .child(div().w(40).flex_none().flex().justify_end().text_size(13).text_color(row.percent === "—" ? t.dim : levelColor(row.level, t)).child(row.percent))
      .child(div().w(124).flex_none().text_size(12).text_color(t.dim).child(row.resets));
  }

  status(t, a) {
    const color = a.state === "error" ? t.blocked : a.state === "loading" ? t.dim : t.foreground;
    return v_flex().gap(3)
      .child(h_flex().gap(8).items_center()
        .when(a.state === "loading" && a.reading, (e) => e.child(svg(SPINNER).size(12).text_color(t.working).spin(900)))
        .child(div().text_size(13).text_color(color).child(a.message)))
      .when(a.hint != null, (e) => e.child(div().text_size(12.5).text_color(t.dim).child(a.hint)));
  }

  action(t, id, label, f, { primary = false } = {}) {
    return div().id(id).flex_none().px(10).py(3).rounded(6).cursor_pointer().text_size(12)
      .when(primary, (e) => e.bg(t.accent).text_color(t.accent_foreground).hover((s) => s.opacity(0.9)))
      .when(!primary, (e) => e.border_1().border_color(t.border).bg(t.background).text_color(t.foreground).hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => f(cx))
      .child(label);
  }

  // What a Claude or Codex account can do: be the default, start its agent, sign in, hide.
  accountActions(t, a, p) {
    const added = this.accountOf(p);
    return h_flex().id(`st-acc-actions-${a.id}`).gap(6).items_center().flex_wrap()
      .when(added != null && a.state === "signed-out", (e) => e.child(this.action(t, `st-acc-signin-${a.id}`, "Sign in", () => this.signIn(added), { primary: true })))
      .when(!a.isDefault, (e) => e.child(this.action(t, `st-acc-make-default-${a.id}`, "Make default", (cx) => this.makeDefault(p, cx))))
      .child(this.action(t, `st-acc-start-${a.id}`, `Start ${CLI_NAME[a.kind]}`, () => this.startAgent(p)))
      .child(div().flex_1())
      .when(added != null, (e) => e.child(this.action(t, `st-acc-hide-${a.id}`, "Hide", (cx) => this.hide(a.id, true, cx))));
  }

  // An added account that holds a shared setting as its own copy, or misses a
  // link: Link again when that fixes it, and what to do by hand when it can't.
  linkNote(t, a) {
    const added = this.registry.accounts.find((x) => x.id === a.id);
    const note = added ? linkNote(this.links[a.id], SHARED_WITH[a.kind], added.configDir) : null;
    if (!note) return null;
    return v_flex().id(`st-acc-links-${a.id}`).gap(4)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).text_size(12).text_color(t.done ?? t.dim).child(note.text))
        .when(note.relink, (e) => e.child(this.action(t, `st-acc-relink-${a.id}`, "Link again", (cx) => this.relink(added, cx)))))
      .children(note.manual.map((line, i) => div().id(`st-acc-links-manual-${a.id}-${i}`).text_size(12).text_color(t.dim).child(line)));
  }

  account(t, a, p, multi) {
    const head = h_flex().gap(8).items_center()
      .child(div().min_w(0).truncate().text_size(14).text_color(a.title ? t.foreground : t.muted).child(a.title ?? a.name))
      .when(a.plan != null, (e) => e.child(div().flex_none().px(6).py(1).rounded(4).bg(t.background).text_size(11).text_color(t.accent).child(a.plan)))
      .child(div().flex_1())
      .when(a.reading, (e) => e.child(svg(SPINNER).size(12).flex_none().text_color(t.working).spin(900)))
      .when(a.isDefault && (a.title != null || multi), (e) => e.child(div().id(`st-acc-default-${a.id}`).flex_none().px(7).py(1).rounded(9).border_1().border_color(t.accent)
        .tooltip("Agents Quoterm starts use this account").text_size(11).text_color(t.accent).child("Default")));
    const links = this.linkNote(t, a);
    return v_flex().id(`st-acc-${a.id}`).w_full().p(14).gap(10).rounded(8).border_1().border_color(t.border).bg(t.raised)
      .child(v_flex().gap(2).child(head)
        .when(a.detail != null, (e) => e.child(div().min_w(0).truncate().text_size(12.5).text_color(t.dim).child(a.detail))))
      .when(a.state !== "ok", (e) => e.child(this.status(t, a)))
      .when(a.rows.length > 0, (e) => e.child(v_flex().gap(8).opacity(a.dim ? DIMMED : 1).children(a.rows.map((r) => this.windowRow(t, a, r)))))
      .when(a.note != null, (e) => e.child(div().text_size(12).text_color(t.dim).child(a.note)))
      .when(links != null, (e) => e.child(links))
      .when(ACCOUNT_KINDS.includes(a.kind) && p != null, (e) => e.child(this.accountActions(t, a, p)));
  }

  addForm(t, provider) {
    if (this.adding?.provider !== provider) {
      return h_flex().gap(8).items_center()
        .child(this.action(t, `st-acc-add-${provider}`, `Add ${CLI_NAME[provider]} account…`, (cx) => this.openForm(provider, cx)));
    }
    const busy = this.adding.busy;
    return v_flex().id("st-acc-add-form").gap(6).p(12).rounded(8).border_1().border_color(t.border).bg(t.raised)
      .child(div().text_size(12.5).text_color(t.dim).child(`A name for the account. Quoterm makes its own folder, then a tab runs ${SIGN_IN_RUN[provider].join(" ")} for it: sign in there.`))
      .child(h_flex().gap(6).items_center()
        .child(Input.new(this.nameInput).flex_1().min_w(0).h(30).px(10).rounded(7).border_1().border_color(t.input).bg(t.background).text_size(13).text_color(t.foreground))
        .child(this.action(t, "st-acc-add-cancel", "Cancel", (cx) => { this.adding = null; this.problem = null; cx.notify(); }))
        .child(busy
          ? h_flex().gap(6).items_center().px(10).child(svg(SPINNER).size(12).text_color(t.working).spin(900)).child(div().text_size(12).text_color(t.dim).child("Adding…"))
          : this.action(t, "st-acc-add-confirm", "Add and sign in", (cx) => this.add(cx), { primary: true })));
  }

  hiddenList(t, g) {
    if (g.hidden.length === 0) return div();
    const toggle = div().id(`st-acc-hidden-${g.id}`).cursor_pointer().text_size(12).text_color(t.dim).hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { this.showHidden[g.id] = !this.showHidden[g.id]; cx.notify(); })
      .child(`${g.hidden.length} hidden ${g.hidden.length === 1 ? "account" : "accounts"} · ${this.showHidden[g.id] ? "hide list" : "show"}`);
    return v_flex().gap(6).child(toggle)
      .when(Boolean(this.showHidden[g.id]), (e) => e.children(g.hidden.map((a) => h_flex().id(`st-acc-hidden-row-${a.id}`).gap(8).items_center().px(12).py(6).rounded(7).border_1().border_color(t.border)
        .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(t.muted).child(a.name))
        .child(this.action(t, `st-acc-unhide-${a.id}`, "Show again", (cx) => this.hide(a.id, false, cx))))));
  }

  group(t, g, providers) {
    const multi = g.accounts.length > 1;
    const accounts = ACCOUNT_KINDS.includes(g.id);
    const problemHere = this.problem != null && this.problemFor === g.id;
    return v_flex().id(`st-acc-group-${g.id}`).w_full().gap(8).pt(14)
      .child(div().text_size(12).font_semibold().text_color(t.dim).child(g.name.toUpperCase()))
      .children(g.accounts.map((a) => this.account(t, a, providers.find((p) => p.id === a.id), multi)))
      .when(accounts, (e) => e
        .child(this.hiddenList(t, g))
        .child(this.addForm(t, g.id))
        .when(problemHere, (e) => e.child(div().id(`st-acc-problem-${g.id}`).text_size(12.5).text_color(t.blocked).child(this.problem)))
        .child(div().id(`st-acc-sharing-${g.id}`).text_size(12).line_height("17px").text_color(t.dim).child(SHARING[g.id])));
  }

  render(view, t, cx) {
    if (!this.ticking) {
      this.ticking = true;
      cx.spawn(async (acx) => acx.timer.every(TICK_MS, (tcx) => this.tick(view, tcx)));
    }
    if (!this.shown) {
      this.shown = true;
      // A task's body starts inside this render, where notify() and
      // setShared() are refused: open once the render is over.
      cx.spawn(async (acx) => {
        await acx.sleep(0);
        await this.open(acx);
      });
    }
    this.drawnAt = Date.now();
    const st = states();
    const providers = this.providers();
    const reading = Object.fromEntries(providers.map((p) => [p.id, this.readingNow(p, st) || Boolean(this.reading[p.id])]));
    const groups = accountGroups(providers, st, this.identities, nowS(), { reading, home: home(), registry: this.registry });
    const busy = Object.values(reading).some(Boolean);
    const refresh = div().id("st-acc-refresh").flex_none().flex().items_center().gap(6).px(12).py(5).rounded(7).border_1().border_color(t.border).bg(t.raised)
      .cursor_pointer().text_size(13).text_color(t.foreground).hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => this.refresh(cx))
      .child(busy ? svg(SPINNER).size(12).text_color(t.working).spin(900) : svg(`mods/${LIMITS_MOD}/icons/settings-refresh.svg`).size(12).text_color(t.muted))
      .child("Refresh");
    return v_flex().w_full()
      .child(h_flex().w_full().gap(16).items_start()
        .child(v_flex().flex_1().min_w(0)
          .child(div().pt(6).pb(8).text_size(12).font_semibold().text_color(t.dim).child("ACCOUNTS"))
          .child(div().text_size(12.5).line_height("18px").text_color(t.dim)
            .child("The account each CLI is signed in to, its plan and how much of each limit is used. Agents Quoterm starts (the New menu, Start Claude or Codex here) use the Default account. Read from the CLIs themselves: Quoterm never reads their tokens.")))
        .child(div().pt(4).child(refresh)))
      .children(groups.map((g) => this.group(t, g, providers)));
  }
}

export function accountsSection(view, t, cx) {
  view.accounts ??= new Accounts(view.accountName);
  return view.accounts.render(view, t, cx);
}

/** Settings → Accounts: this mod's page in Settings. */
export default class AccountsSettings extends View {
  init() {
    // Accounts → Add Claude account; state can't be made during render.
    this.accountName = InputState.new({ placeholder: "Name, e.g. Work" });
    this.accountName.on("submit", (_e, cx) => this.accounts?.add(cx));
  }

  render(cx) {
    return page(accountsSection(this, theme(), cx));
  }
}
