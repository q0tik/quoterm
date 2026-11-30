// QUOTERM: a bot's avatar, drawn by an image agent through the owner's own
// subscription (ChatGPT through Codex, or Google through Antigravity), with
// Orca's prompt. One picture per press of Generate, never on its own: each
// spends the subscription's limit. Every picture made stays in a strip under
// the avatar; any can be chosen, and Undo puts the earlier avatar back.
//
// Props: { bot, folder?, name?, description?, orca? } — the bot's id, its
// folder (else the bots plan's, lib/paths.js), what to show and start from,
// and its Orca folder to import from. Without a bot it lists the bots to pick.
// The bot card's settings put it in place with these props; `mod.open
// {name: "bot-avatar"}` opens it on its own.
import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { appHome, checking, closeOverlay, home, nextCommand, props, shared, theme, window } from "herdr";
import { MAX_DESCRIPTION_CHARS, PIXEL_ART, hasStyle, subject } from "./lib/prompt.js";
import { botFolder, configHome, isBotId, previewDir, previewKey, relativeToApp, variantsDir } from "./lib/paths.js";
import { BEFORE, added, canUndo, chosen, effect, opened, undone } from "./lib/session.js";
import { PROVIDERS, accountHome, accountsFor, failureText, pickAccount, providerOf } from "./lib/providers.js";
import { KEY_ACCOUNTS } from "./lib/registry.js";
import { orcaBotsDir, orcaStateDb } from "./lib/orca.js";
import { files, generate, orcaBotInfo, xdgConfigHome } from "./io/run.js";

const SPINNER = "mods/workspace-chrome/spinner.svg";
const STORE_PROVIDER = "bot-avatar.provider";
const STORE_ACCOUNT = "bot-avatar.account";

const remembered = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const remember = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not kept: the next window starts from the default.
  }
};
const platform = () => window()?.platform ?? "macos";

export default class BotAvatar extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.text = InputState.new({ value: String(p.description ?? "").slice(0, MAX_DESCRIPTION_CHARS), placeholder: "Who the bot is: looks, mood, details" });
    this.text.on("change", (_e, next) => { this.error = null; next.notify(); });
    this.pixelArt = true;
    this.provider = providerOf(remembered(STORE_PROVIDER)).id;
    this.accountId = remembered(STORE_ACCOUNT);
    this.bot = null;
    this.bots = null;
    this.session = opened();
    this.avatar = null;
    this.kept = false;
    this.busy = null;
    this.error = null;
    this.note = null;
    this.handle = cx.focus_handle();
    if (checking()) return;
    cx.spawn(async (next) => {
      this.config = configHome(await xdgConfigHome(), home());
      if (isBotId(p.bot) || p.folder) await this.open({ id: p.bot ?? null, folder: p.folder, name: p.name, orca: p.orca });
      else await this.loadBots();
      next.notify();
    });
    cx.spawn(async (next) => {
      for (;;) {
        const c = await nextCommand();
        await this.command(c, next);
        next.notify();
      }
    });
  }

  // ---- what the window acts on

  async loadBots() {
    const { lines } = await files(["bots", `${this.config}/herdr-core/bots`, orcaBotsDir(home())]);
    const seen = new Set();
    this.bots = lines.filter((b) => isBotId(b.id) && !seen.has(`${b.source}:${b.id}`) && seen.add(`${b.source}:${b.id}`));
  }

  /** Shows a bot: its pictures and avatar. Reads files only. */
  async open({ id, folder, name, orca }) {
    const where = botFolder({ folder, config: this.config, id });
    if (!where) return;
    this.bot = { id, folder: where, name: name || id || where.split("/").pop(), orca: orca ?? null, previews: previewDir(appHome(), previewKey(id, where)) };
    this.kept = false;
    this.error = null;
    await this.reload();
  }

  async reload() {
    const { lines } = await files(["list", this.bot.folder, this.bot.previews]);
    const pictures = lines.filter((l) => Number.isInteger(l.n));
    const last = lines.find((l) => "avatar" in l) ?? { avatar: null, matches: null };
    this.session = opened(pictures, last.matches);
    this.avatar = last.avatar || null;
  }

  accounts() {
    return accountsFor(this.provider, shared(KEY_ACCOUNTS));
  }

  account() {
    return pickAccount(this.accounts(), this.accountId);
  }

  subject() {
    return subject(this.text.value(), this.pixelArt);
  }

  /** The only way a picture is made: Generate / Another variant, pressed by the owner. */
  async generate(cx) {
    if (!this.bot || this.busy) return;
    const provider = providerOf(this.provider);
    this.busy = provider.id;
    this.error = null;
    cx?.notify();
    const result = await generate({
      provider: provider.id,
      prompt: provider.prompt(this.subject()),
      variants: variantsDir(this.bot.folder),
      previews: this.bot.previews,
      account: provider.id === "codex" ? accountHome(this.account(), home()) : null,
    });
    this.busy = null;
    if (!result?.ok) {
      this.error = { ...failureText(result, provider.id), provider: provider.id };
      return;
    }
    await this.change(added(this.session, { n: result.n, file: result.file, preview: result.preview, provider: provider.id }));
  }

  /** Moves the avatar file to match a new session state, and drops pictures past 20. */
  async change(next) {
    const before = this.session;
    const todo = effect(before, next);
    if (todo && !this.kept) {
      const kept = await files(["keep", this.bot.folder]);
      if (!kept.ok) return void (this.error = { text: "Couldn't set the current avatar aside, so nothing changed." });
      this.kept = true;
    }
    const done = !todo || (await files(todo.restore ? ["restore", this.bot.folder] : ["use", this.bot.folder, todo.use])).ok;
    if (!done) return void (this.error = { text: "Couldn't write the avatar file." });
    const gone = before.variants.filter((v) => !next.variants.some((w) => w.n === v.n)).map((v) => v.n);
    if (gone.length) await files(["drop", this.bot.folder, ...gone]);
    this.session = next;
    if (todo?.restore) await this.reload();
  }

  async importOrca() {
    const orca = this.bot?.orca;
    if (!orca) return;
    const info = await orcaBotInfo(orca, orcaStateDb(home(), platform()));
    if (!info) return void (this.error = { text: "That isn't an Orca bot folder." });
    if (info.description) {
      this.text.set_value(info.description.slice(0, MAX_DESCRIPTION_CHARS));
      this.pixelArt = hasStyle(info.description) || this.pixelArt;
    }
    // Orca's picture becomes the avatar only where the bot has none yet.
    let copied = false;
    if (!this.avatar && (await files(["import", this.bot.folder, info.picture])).ok) {
      copied = true;
      await this.reload();
    }
    this.note = info.description
      ? `Took Orca's description${copied ? " and picture" : ""}.`
      : `Orca has no description for ${info.name || "this bot"}${copied ? "; took its picture" : ""}.`;
  }

  async command(c, cx) {
    if (c === "generate" || c === "another") return this.generate(cx);
    if (c === "undo") return canUndo(this.session) && this.change(undone(this.session));
    if (c === "pixel-art") return void (this.pixelArt = !this.pixelArt);
    if (c === "import-orca") return this.importOrca();
    if (c.startsWith("provider-")) return this.setProvider(c.slice(9));
    if (c.startsWith("choose-")) return this.change(chosen(this.session, Number(c.slice(7))));
    if (c.startsWith("pick-")) {
      const b = (this.bots ?? []).find((x) => `${x.source}-${x.id}` === c.slice(5));
      return b && this.pick(b);
    }
  }

  setProvider(id) {
    if (!PROVIDERS.some((p) => p.id === id)) return;
    this.provider = id;
    this.error = null;
    remember(STORE_PROVIDER, id);
  }

  pick(b) {
    const quoterm = b.source === "quoterm";
    return this.open({ id: b.id, folder: quoterm ? b.folder : null, name: b.id, orca: quoterm ? null : b.folder });
  }

  // ---- drawing

  render(cx) {
    const t = theme();
    const p = props() ?? {};
    const root = v_flex().id("bot-avatar").track_focus(this.handle).on_key_down((e, next) => {
      if (e.key === "escape" && p.overlay) { closeOverlay(p.overlay); next.stop_propagation(); }
    }).w_full().min_h(0).p(18).gap(14).bg(t.popover).text_color(t.foreground).text_size(12.5);
    root.child(h_flex().items_center().gap(8)
      .child(div().flex_1().text_size(15).font_semibold().child(this.bot ? `Avatar · ${this.bot.name}` : "Bot avatar"))
      .when(Boolean(p.overlay), (el) => el.child(this.button("ba-close", "Close", false, () => closeOverlay(p.overlay)))));
    if (!this.bot) return root.child(this.botList(t));
    return root
      .child(this.pictures(t))
      .child(this.describe(t))
      .child(this.who(t))
      .child(this.actions(t))
      .when(Boolean(this.error), (el) => el.child(this.failure(t)))
      .when(Boolean(this.note) && !this.error, (el) => el.child(div().text_color(t.muted).child(this.note)));
  }

  button(id, text, primary, action, enabled = true) {
    const t = theme();
    return h_flex().id(id).h(30).px(12).items_center().rounded(8).border_1()
      .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium()
      .opacity(enabled ? 1 : 0.45)
      .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, next) => { action(next); next.notify(); }))
      .child(text);
  }

  chip(id, text, on, action) {
    const t = theme();
    return h_flex().id(id).h(26).px(10).gap(6).items_center().rounded(13).border_1().cursor_pointer()
      .border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background)
      .text_color(on ? t.foreground : t.muted).text_size(12)
      .on_click((_e, next) => { action(next); next.notify(); })
      .child(on ? "● " + text : text);
  }

  botList(t) {
    if (this.bots == null) return div().text_color(t.muted).child("Looking for bots…");
    if (this.bots.length === 0) return div().text_color(t.muted).child("No bots yet: a bot's folder goes in herdr-core/bots, or open this from a bot's settings.");
    return v_flex().gap(6)
      .child(div().text_color(t.dim).text_size(11.5).child("Whose avatar?"))
      .children(this.bots.map((b) => h_flex().id(`ba-pick-${b.source}-${b.id}`).h(30).px(10).gap(8).items_center().rounded(7).cursor_pointer()
        .hover((s) => s.bg(t.hover)).on_click((_e, next) => next.spawn(async (c) => { await this.pick(b); c.notify(); }))
        .child(div().flex_1().child(b.id))
        .child(div().text_color(t.dim).text_size(11.5).child(b.source === "orca" ? "from Orca" : "Quoterm"))));
  }

  face(path, size, t) {
    const rel = path ? relativeToApp(appHome(), path) : null;
    const frame = div().w(size).h(size).flex_none().rounded(size / 2).overflow_hidden().bg(t.raised).border_1().border_color(t.border);
    if (rel) return frame.child(image(rel).w(size).h(size));
    const letter = (this.bot?.name ?? "?").replace(/^\[[^\]]*\]\s*/, "").trim().charAt(0).toUpperCase() || "?";
    return frame.items_center().justify_center().flex().text_size(size / 2.6).text_color(t.muted).child(letter);
  }

  pictures(t) {
    const s = this.session;
    const current = s.current === BEFORE ? this.avatar : s.variants.find((v) => v.n === s.current)?.preview;
    const strip = s.variants.slice().reverse().map((v) => {
      const on = v.n === s.current;
      return div().id(`ba-pic-${v.n}`).p(2).rounded(26).border_2().border_color(on ? t.accent : t.popover).cursor_pointer()
        .on_click((_e, next) => next.spawn(async (c) => { await this.change(chosen(this.session, v.n)); c.notify(); }))
        .child(this.face(v.preview, 44, t));
    });
    return h_flex().gap(16).items_center()
      .child(v_flex().items_center().gap(6).child(this.face(current, 104, t)).child(div().text_size(11).text_color(t.dim).child(s.current === BEFORE ? (this.avatar ? "Current" : "No avatar yet") : `Picture ${s.current}`)))
      .child(v_flex().flex_1().gap(6).min_w(0)
        .child(div().text_size(11.5).text_color(t.dim).child(s.variants.length ? `Made for this bot (${s.variants.length}/20): pick one` : "Pictures you make show here"))
        .child(h_flex().gap(4).flex_wrap().children(strip)));
  }

  describe(t) {
    return v_flex().gap(7)
      .child(div().text_size(11.5).text_color(t.dim).child("How it looks"))
      .child(Input.new(this.text).h(34).px(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(12.8))
      .child(h_flex().gap(8).items_center()
        .child(this.chip("ba-pixel-art", PIXEL_ART, this.pixelArt, () => { this.pixelArt = !this.pixelArt; }))
        .when(Boolean(this.bot.orca), (el) => el.child(this.chip("ba-import", "Import from Orca", false, (next) => next.spawn(async (c) => { await this.importOrca(); c.notify(); }))))
        .child(div().flex_1())
        .child(div().text_size(11).text_color(t.dim).child(`${this.subject().length}/${MAX_DESCRIPTION_CHARS}`)));
  }

  who(t) {
    const accounts = this.accounts();
    const account = this.account();
    return v_flex().gap(7)
      .child(h_flex().gap(6).items_center()
        .child(div().w(64).text_size(11.5).text_color(t.dim).child("Draws"))
        .children(PROVIDERS.map((pr) => this.chip(`ba-provider-${pr.id}`, pr.name, pr.id === this.provider, () => this.setProvider(pr.id)))))
      .child(h_flex().gap(6).items_center()
        .child(div().w(64).text_size(11.5).text_color(t.dim).child("Account"))
        .children(accounts.map((a) => this.chip(`ba-account-${a.id}`, a.name, a.id === account?.id, () => { this.accountId = a.id; remember(STORE_ACCOUNT, a.id); }))));
  }

  actions(t) {
    const made = this.session.variants.length > 0;
    const busy = Boolean(this.busy);
    return h_flex().gap(8).items_center()
      .child(this.button("ba-undo", "Undo", false, (next) => next.spawn(async (c) => { await this.change(undone(this.session)); c.notify(); }), canUndo(this.session) && !busy))
      .child(div().flex_1().text_size(11).text_color(t.dim).child(busy ? "" : "One picture per press; it uses your subscription's limit."))
      .when(busy, (el) => el.child(h_flex().gap(6).items_center().text_color(t.muted)
        .child(svg(SPINNER).size(12).text_color(t.working).spin(900))
        .child(`Drawing with ${providerOf(this.busy).name}… up to 4 min`)))
      .child(this.button("ba-generate", made ? "Another variant" : "Generate", true, (next) => next.spawn(async (c) => { await this.generate(c); c.notify(); }), !busy));
  }

  failure(t) {
    const e = this.error;
    const offer = e.other && e.other !== this.provider ? providerOf(e.other) : null;
    return h_flex().gap(10).items_center().p(10).rounded(8).border_1().border_color(t.blocked).bg(t.background)
      .child(div().flex_1().text_color(t.foreground).child(e.text))
      .when(Boolean(offer), (el) => el.child(this.button("ba-other", `Use ${offer.name}`, false, () => this.setProvider(offer.id))));
  }
}
