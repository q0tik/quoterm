// QUOTERM: Settings → Accounts. Each CLI's account (Claude, Codex,
// Antigravity), its plan and every limit window, read only.
//
// One source for the bar and this page: the limits mod's shared
// "quoterm.limits.state". When that mod is in the shown layout and reads a
// provider, a refresh goes through its own "quoterm.limits.refresh". When it
// isn't (it ships in no layout), this page runs the mod's helpers itself, only
// when it opens or Refresh is clicked, and writes the reading to the same
// state, so the bar starts from it later. The mod's code can't be imported from
// here (a mod may import only its own files), so accounts/limits/ holds exact
// copies of the files used; `cargo test` fails when they drift apart.
//
// Which account a CLI is signed in to (email, name) is read when the page opens
// and kept on this page only: never in shared state, storage or logs. No token
// or credential file is read: Claude's account is `oauthAccount` in its
// .claude.json, Codex's comes from its app-server (`account/read`).

import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, home, layout, readTextFile, setShared, shared } from "herdr";
import { runSh } from "./accounts/limits/io/sh.js";
import { crashedState, fetchedState, NEVER_FETCHED } from "./accounts/limits/lib/fetch-state.js";
import {
  KEY_PREFS, KEY_REFRESH, KEY_STATE, LIMITS_MOD, MOD_REFRESH_WAIT_MS,
  accountGroups, claudeAccountFile, claudeIdentity, codexIdentity, findLimitsMod, kindOf, modReads, providersIn, refreshCooling, wantsReading,
} from "./accounts/model.js";

const TICK_MS = 1000;
const REDRAW_EVERY_MS = 15 * 1000;
const BAR_W = 200;
const FILL_MOTION = { duration: 550, easing: "ease-out", from: 0 };
const SPINNER = "mods/workspace-chrome/spinner.svg";
const DIMMED = 0.55;

const nowS = () => Math.floor(Date.now() / 1000);
const states = () => shared(KEY_STATE) ?? {};
const helper = (name) => `${appHome()}/mods/${LIMITS_MOD}/${name}`;

function levelColor(lv, t) {
  if (lv === "hot") return t.ansi1 ?? t.blocked;
  if (lv === "warn") return t.ansi3 ?? t.done;
  return t.ansi2 ?? t.working;
}

class Accounts {
  constructor() {
    this.identities = {}; // provider id -> who is signed in; this page only
    this.fetching = {}; // provider id -> this page runs its helper
    this.waiting = {}; // provider id -> { since, seen }: asked the mod to read
    this.reading = {}; // provider id -> its account is being read
    this.shown = false;
    this.ticking = false;
    this.drawnAt = 0;
  }

  limitsMod() {
    return findLimitsMod(layout());
  }

  providers() {
    return providersIn(this.limitsMod());
  }

  // The page opened (again): read who is signed in, and readings older than
  // the mod's own interval.
  open(cx) {
    const now = nowS();
    const st = states();
    const providers = this.providers();
    for (const p of providers) this.readAccount(p, cx);
    this.read(providers.filter((p) => wantsReading(st[p.id], now)), cx);
  }

  refresh(cx) {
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
        else identity = codexIdentity(await runSh([helper("helpers/codex-account.sh")]));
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
    if (view.section !== "accounts") {
      this.shown = false;
      return;
    }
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

  account(t, a) {
    const head = h_flex().gap(8).items_center()
      .child(div().min_w(0).truncate().text_size(14).text_color(a.title ? t.foreground : t.muted).child(a.title ?? a.name))
      .when(a.plan != null, (e) => e.child(div().flex_none().px(6).py(1).rounded(4).bg(t.background).text_size(11).text_color(t.accent).child(a.plan)))
      .child(div().flex_1())
      .when(a.reading, (e) => e.child(svg(SPINNER).size(12).flex_none().text_color(t.working).spin(900)))
      .when(a.isDefault && a.title != null, (e) => e.child(div().id(`st-acc-default-${a.id}`).flex_none().px(7).py(1).rounded(9).border_1().border_color(t.accent)
        .tooltip("Agents Quoterm starts use this account").text_size(11).text_color(t.accent).child("Default")));
    return v_flex().id(`st-acc-${a.id}`).w_full().p(14).gap(10).rounded(8).border_1().border_color(t.border).bg(t.raised)
      .child(v_flex().gap(2).child(head)
        .when(a.detail != null, (e) => e.child(div().min_w(0).truncate().text_size(12.5).text_color(t.dim).child(a.detail))))
      .when(a.state !== "ok", (e) => e.child(this.status(t, a)))
      .when(a.rows.length > 0, (e) => e.child(v_flex().gap(8).opacity(a.dim ? DIMMED : 1).children(a.rows.map((r) => this.windowRow(t, a, r)))))
      .when(a.note != null, (e) => e.child(div().text_size(12).text_color(t.dim).child(a.note)));
  }

  group(t, g) {
    return v_flex().id(`st-acc-group-${g.id}`).w_full().gap(8).pt(14)
      .child(div().text_size(12).font_semibold().text_color(t.dim).child(g.name.toUpperCase()))
      .children(g.accounts.map((a) => this.account(t, a)));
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
        this.open(acx);
      });
    }
    this.drawnAt = Date.now();
    const st = states();
    const providers = this.providers();
    const reading = Object.fromEntries(providers.map((p) => [p.id, this.readingNow(p, st) || Boolean(this.reading[p.id])]));
    const groups = accountGroups(providers, st, this.identities, nowS(), { reading, home: home() });
    const busy = Object.values(reading).some(Boolean);
    const refresh = div().id("st-acc-refresh").flex_none().flex().items_center().gap(6).px(12).py(5).rounded(7).border_1().border_color(t.border).bg(t.raised)
      .cursor_pointer().text_size(13).text_color(t.foreground).hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => this.refresh(cx))
      .child(busy ? svg(SPINNER).size(12).text_color(t.working).spin(900) : svg("frame/settings/refresh.svg").size(12).text_color(t.muted))
      .child("Refresh");
    return v_flex().w_full()
      .child(h_flex().w_full().gap(16).items_start()
        .child(v_flex().flex_1().min_w(0)
          .child(div().pt(6).pb(8).text_size(12).font_semibold().text_color(t.dim).child("ACCOUNTS"))
          .child(div().text_size(12.5).line_height("18px").text_color(t.dim)
            .child("The account each CLI is signed in to, its plan and how much of each limit is used. Agents Quoterm starts use the Default account. Read from the CLIs themselves: Quoterm never reads their tokens.")))
        .child(div().pt(4).child(refresh)))
      .children(groups.map((g) => this.group(t, g)));
  }
}

export function accountsSection(view, t, cx) {
  view.accounts ??= new Accounts();
  return view.accounts.render(view, t, cx);
}
