// QUOTERM: a bot's avatar, drawn by an image agent through the owner's own
// subscription (ChatGPT through Codex, or Google through Antigravity), with
// Orca's prompt. One picture per press of Generate, never on its own: each
// spends the subscription's limit. Every picture made stays in a strip beside
// the avatar; any can be chosen, and Undo puts the earlier avatar back.
//
// The bot card's Profile section draws it (bots plan §11.6), and so does New
// bot, before the bot exists: there `bot.dir` is the draft folder
// (paths.js newBotDraft), the block follows the Purpose field until its own
// text is edited (`follow`), and Create moves what was drawn into the new
// bot's folder (`adopt`).
//   init(bot, ctx)      once per bot: reads its pictures when ctx has a cx
//   tick(bot, ctx, cx)  the card's poll: reads them the first time (files only, no agent)
//   render(bot, ctx)    each frame; describes, never notifies
//   close(bot, ctx)     when the card closes or shows another bot
// `bot` is the card's: `{ id, dir, fields: { name, description } }` is what is
// read. `ctx`: `{ t, state, cx?, reload? }`: `state` is this block's own
// object, `cx` starts the first read, `reload()` tells the card the avatar
// file changed. Handlers use their own `cx`.
//
// Mod commands go to `command(bot, ctx, name, cx)`: generate, undo,
// pixel-art, import-orca, provider-codex|agy, account-<id>, choose-<n>
// (`bots.new.avatar-<name>` for New bot, `bots.bot-<id>.avatar-<name>` for a card).
import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { appHome, home, shared, window } from "herdr";
import { MAX_DESCRIPTION_CHARS, PIXEL_ART, hasStyle, subject } from "./prompt.js";
import { botFolder, isBotId, newBotDraft, previewDir, previewKey, relativeToApp, variantsDir } from "./paths.js";
import { BEFORE, added, canUndo, chosen, effect, opened, undone } from "./session.js";
import { PROVIDERS, accountHome, accountsFor, failureText, pickAccount, providerOf } from "./providers.js";
import { KEY_ACCOUNTS } from "./registry.js";
import { orcaBotsDir, orcaStateDb } from "./orca.js";
import { files, generate, orcaBotInfo } from "./run.js";

const SPINNER = "mods/workspace-chrome/spinner.svg";
const STORE_PROVIDER = "bots.avatar.provider";
const STORE_ACCOUNT = "bots.avatar.account";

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
    // Not kept: the next card starts from the default.
  }
};

/** Everything the block keeps for one bot, in ctx.state. */
export class AvatarPanel {
  constructor(bot) {
    const fields = bot?.fields ?? {};
    const id = isBotId(bot?.id) ? bot.id : null;
    const folder = botFolder({ folder: bot?.dir, id, config: null });
    this.bot = {
      id,
      folder,
      name: fields.name || id || String(folder ?? "").split("/").pop(),
      orca: bot?.orca ?? (id ? `${orcaBotsDir(home())}/${id}` : null),
      previews: folder ? previewDir(appHome(), previewKey(id, folder)) : null,
    };
    this.followed = String(fields.description ?? "").slice(0, MAX_DESCRIPTION_CHARS);
    this.text = InputState.new({ value: this.followed, placeholder: "Who the bot is: looks, mood, details" });
    this.text.on("change", (_e, next) => { this.error = null; next.notify(); });
    this.pixelArt = true;
    this.provider = providerOf(remembered(STORE_PROVIDER)).id;
    this.accountId = remembered(STORE_ACCOUNT);
    this.session = opened();
    this.avatar = null;
    this.kept = false;
    this.busy = null;
    this.error = null;
    this.note = null;
    this.ready = false;
    this.drawn = false;
    this.loading = false;
  }

  /** The pictures in the bot's folder and which one is the avatar. Files only. */
  async load() {
    if (!this.bot.folder) return;
    const { lines } = await files(["list", this.bot.folder, this.bot.previews]);
    const pictures = lines.filter((l) => Number.isInteger(l.n));
    const last = lines.find((l) => "avatar" in l) ?? { avatar: null, matches: null };
    this.session = opened(pictures, last.matches);
    this.avatar = last.avatar || null;
    this.ready = true;
  }

  /** The bot's purpose changed (New bot): the description follows it until it is edited here. */
  follow(description) {
    const next = String(description ?? "").slice(0, MAX_DESCRIPTION_CHARS);
    if (this.text.value() !== this.followed || next === this.followed) return;
    this.followed = next;
    this.text.set_value(next);
  }

  /** Something was drawn or chosen here: a picture in the strip or an avatar. */
  made() {
    return this.session.variants.length > 0 || this.session.current !== BEFORE || Boolean(this.avatar);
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

  setProvider(id) {
    if (!PROVIDERS.some((p) => p.id === id)) return;
    this.provider = id;
    this.error = null;
    remember(STORE_PROVIDER, id);
  }

  setAccount(id) {
    this.accountId = id;
    remember(STORE_ACCOUNT, id);
  }

  /** The only way a picture is made: Generate / Another variant, pressed by the owner. */
  async generate(ctx, cx) {
    if (!this.bot.folder || this.busy || ctx?.locked) return;
    const provider = providerOf(this.provider);
    const description = this.subject();
    this.busy = provider.id;
    this.error = null;
    this.note = null;
    cx?.notify();
    const result = await generate({
      provider: provider.id,
      prompt: provider.prompt(description),
      variants: variantsDir(this.bot.folder),
      previews: this.bot.previews,
      account: provider.id === "codex" ? accountHome(this.account(), home()) : null,
      description,
    });
    this.busy = null;
    if (!result?.ok) {
      this.error = { ...failureText(result, provider.id), provider: provider.id };
      return;
    }
    await this.change(ctx, added(this.session, { n: result.n, file: result.file, preview: result.preview, provider: provider.id }));
  }

  /** Moves the avatar file to match a new session state, and drops pictures past 20. */
  async change(ctx, next) {
    const before = this.session;
    const todo = effect(before, next);
    if (todo && !this.kept) {
      if (!(await files(["keep", this.bot.folder])).ok) {
        this.error = { text: "Couldn't set the current avatar aside, so nothing changed." };
        return;
      }
      this.kept = true;
    }
    if (todo && !(await files(todo.restore ? ["restore", this.bot.folder] : ["use", this.bot.folder, todo.use])).ok) {
      this.error = { text: "Couldn't write the avatar file." };
      return;
    }
    const gone = before.variants.filter((v) => !next.variants.some((w) => w.n === v.n)).map((v) => v.n);
    if (gone.length) await files(["drop", this.bot.folder, ...gone]);
    this.session = next;
    if (todo) ctx?.reload?.();
  }

  async undo(ctx) {
    if (canUndo(this.session) && !this.busy && !ctx?.locked) await this.change(ctx, undone(this.session));
  }

  async choose(ctx, n) {
    if (!this.busy && !ctx?.locked) await this.change(ctx, chosen(this.session, n));
  }

  /** Orca's description for this bot (to make it again), and its picture where there is no avatar yet. */
  async importOrca(ctx) {
    if (!this.bot.orca || !this.bot.folder) return;
    const info = await orcaBotInfo(this.bot.orca, orcaStateDb(home(), window()?.platform ?? "macos"));
    if (!info) {
      this.error = { text: "There's no Orca bot of that name here." };
      return;
    }
    if (info.description) {
      this.text.set_value(info.description.slice(0, MAX_DESCRIPTION_CHARS));
      this.pixelArt = this.pixelArt || hasStyle(info.description);
    }
    let copied = false;
    if (!this.avatar && this.session.variants.length === 0 && (await files(["import", this.bot.folder, info.picture, info.description ?? ""])).ok) {
      copied = true;
      await this.load();
      ctx?.reload?.();
    }
    this.error = null;
    this.note = info.description
      ? `Took Orca's description${copied ? " and picture" : ""}.`
      : `Orca has no description for ${info.name || "this bot"}${copied ? "; took its picture" : ""}.`;
  }

  async command(ctx, c, cx) {
    if (c === "generate" || c === "another") return this.generate(ctx, cx);
    if (c === "undo") return this.undo(ctx);
    if (c === "pixel-art") return void (this.pixelArt = !this.pixelArt);
    if (c === "import-orca") return this.importOrca(ctx);
    if (c.startsWith("provider-")) return this.setProvider(c.slice(9));
    if (c.startsWith("account-")) return this.setAccount(c.slice(8));
    if (c.startsWith("choose-")) return this.choose(ctx, Number(c.slice(7)));
    return undefined;
  }
}

const panelOf = (bot, ctx) => {
  if (!ctx.state.avatar || ctx.state.avatar.bot.folder !== botFolder({ folder: bot?.dir, id: bot?.id, config: null })) {
    ctx.state.avatar = new AvatarPanel(bot);
  }
  return ctx.state.avatar;
};

// Marked as loading inside the task: a spawn that never runs is tried again on the next tick.
function loadOnce(panel, cx) {
  if (panel.ready || panel.loading || !cx) return;
  cx.spawn(async (next) => {
    if (panel.ready || panel.loading) return;
    panel.loading = true;
    try {
      await panel.load();
    } finally {
      panel.loading = false;
    }
    next.notify();
  });
}

/** New bot's block: on the draft folder. */
export function draftBot(fields = {}) {
  return { id: null, dir: newBotDraft(appHome()), fields };
}

/** New bot opens on an empty draft: a closed form's pictures were for another bot. Files only. */
export async function openDraft(panel) {
  await files(["unset", panel.bot.folder, panel.bot.previews]);
  await panel.load();
}

/** Create: the draft's avatar and pictures go to the new bot's folder. `{ ok }`; nothing to do when nothing was drawn. */
export async function adopt(panel, folder) {
  if (!panel?.made()) return { ok: true, moved: false };
  const r = await files(["adopt", panel.bot.folder, folder, panel.bot.previews]);
  return { ok: r.ok, moved: r.ok };
}

export function init(bot, ctx) {
  const panel = panelOf(bot, ctx);
  loadOnce(panel, ctx.cx);
  return panel;
}

export function tick(bot, ctx, cx) {
  const panel = panelOf(bot, ctx);
  loadOnce(panel, cx);
  // The read's own notify may come from a task the card has finished with; the
  // card's next tick draws what it read.
  if (panel.ready && !panel.drawn) {
    panel.drawn = true;
    cx?.notify?.();
  }
}

export function close(_bot, _ctx) {}

/** A mod command for this block (the temporary window passes its commands on). */
export const command = (bot, ctx, name, cx) => panelOf(bot, ctx).command(ctx, name, cx);

// ---- drawing

function button(t, id, text, primary, action, enabled = true) {
  return h_flex().id(id).h(30).px(12).items_center().rounded(8).border_1()
    .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
    .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium()
    .opacity(enabled ? 1 : 0.45)
    .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(action))
    .child(text);
}

function chip(t, id, text, on, action) {
  return h_flex().id(id).h(26).px(10).items_center().rounded(13).border_1().cursor_pointer()
    .border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background)
    .text_color(on ? t.foreground : t.muted).text_size(12)
    .on_click(action)
    .child(on ? `✓ ${text}` : text);
}

/** A handler that runs `work` in its own task and redraws when it is done. */
const later = (work) => (_e, cx) => cx.spawn(async (next) => {
  await work(next);
  next.notify();
});
const now = (work) => (_e, cx) => {
  work(cx);
  cx.notify();
};

function face(panel, t, path, size) {
  const rel = path ? relativeToApp(appHome(), path) : null;
  const frame = div().w(size).h(size).flex_none().rounded(size / 2).overflow_hidden().bg(t.raised).border_1().border_color(t.border);
  if (rel) return frame.child(image(rel).w(size).h(size).rounded(size / 2));
  const letter = String(panel.bot.name ?? "?").replace(/^\[[^\]]*\]\s*/, "").trim().charAt(0).toUpperCase() || "?";
  return frame.flex().items_center().justify_center().text_size(Math.round(size / 2.6)).text_color(t.muted).child(letter);
}

function pictures(panel, ctx, t) {
  const s = panel.session;
  const shown = s.current === BEFORE ? panel.avatar : s.variants.find((v) => v.n === s.current)?.preview;
  const label = s.current === BEFORE ? (panel.avatar ? "Current" : "No avatar yet") : `Picture ${s.current}`;
  const strip = s.variants.slice().reverse().map((v) => div().id(`bot-avatar-pic-${v.n}`).p(2).rounded(26).border_2()
    .border_color(v.n === s.current ? t.accent : t.background).cursor_pointer()
    .on_click(later(() => panel.choose(ctx, v.n)))
    .child(face(panel, t, v.preview, 44)));
  return h_flex().gap(16).items_center()
    .child(v_flex().items_center().gap(6).child(face(panel, t, shown, 104)).child(div().text_size(11).text_color(t.dim).child(label)))
    .child(v_flex().flex_1().gap(6).min_w(0)
      .child(div().text_size(11.5).text_color(t.dim).child(s.variants.length ? `Made for this bot (${s.variants.length}/20): pick one` : "Pictures you make show here"))
      .child(h_flex().gap(4).flex_wrap().children(strip)));
}

function describe(panel, ctx, t) {
  return v_flex().gap(7)
    .child(div().text_size(11.5).text_color(t.dim).child("How it looks"))
    .child(Input.new(panel.text).h(34).px(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(12.8))
    .child(h_flex().gap(8).items_center()
      .child(chip(t, "bot-avatar-pixel-art", PIXEL_ART, panel.pixelArt, now(() => { panel.pixelArt = !panel.pixelArt; })))
      .when(Boolean(panel.bot.orca), (el) => el.child(chip(t, "bot-avatar-import", "Description from Orca", false, later(() => panel.importOrca(ctx)))))
      .child(div().flex_1())
      .child(div().text_size(11).text_color(t.dim).child(`${panel.subject().length}/${MAX_DESCRIPTION_CHARS}`)));
}

function who(panel, t) {
  const account = panel.account();
  const row = (label) => h_flex().gap(6).items_center().flex_wrap().child(div().w(64).text_size(11.5).text_color(t.dim).child(label));
  return v_flex().gap(7)
    .child(row("Draws").children(PROVIDERS.map((p) => chip(t, `bot-avatar-provider-${p.id}`, p.name, p.id === panel.provider, now(() => panel.setProvider(p.id))))))
    .child(row("Account").children(panel.accounts().map((a) => chip(t, `bot-avatar-account-${a.id}`, a.name, a.id === account?.id, now(() => panel.setAccount(a.id))))));
}

function actions(panel, ctx, t) {
  const busy = Boolean(panel.busy) || Boolean(ctx.locked);
  return h_flex().gap(8).items_center()
    .child(button(t, "bot-avatar-undo", "Undo", false, later(() => panel.undo(ctx)), canUndo(panel.session) && !busy))
    .child(panel.busy
      ? h_flex().flex_1().gap(6).items_center().text_size(11.5).text_color(t.muted)
        .child(svg(SPINNER).size(12).text_color(t.working).spin(900))
        .child(`Drawing with ${providerOf(panel.busy).name}… up to 4 min`)
      : div().flex_1().text_size(11).text_color(t.dim).child("One picture per press; it uses your subscription's limit."))
    .child(button(t, "bot-avatar-generate", panel.session.variants.length ? "Another variant" : "Generate", true, later((cx) => panel.generate(ctx, cx)), !busy && Boolean(panel.bot.folder)));
}

function failure(panel, t) {
  const e = panel.error;
  const offer = e.other && e.other !== panel.provider ? providerOf(e.other) : null;
  return h_flex().gap(10).items_center().p(10).rounded(8).border_1().border_color(t.blocked).bg(t.background)
    .child(div().flex_1().text_color(t.foreground).child(e.text))
    .when(Boolean(offer), (el) => el.child(button(t, "bot-avatar-other", `Use ${offer?.name}`, false, now(() => panel.setProvider(offer.id)))));
}

export function render(bot, ctx) {
  const panel = panelOf(bot, ctx);
  const t = ctx.t;
  if (bot?.fields?.name) panel.bot.name = bot.fields.name;
  return v_flex().id("bot-avatar").gap(14).text_size(12.5).text_color(t.foreground)
    .child(pictures(panel, ctx, t))
    .child(describe(panel, ctx, t))
    .child(who(panel, t))
    .child(actions(panel, ctx, t))
    .when(Boolean(panel.error), (el) => el.child(failure(panel, t)))
    .when(Boolean(panel.note) && !panel.error, (el) => el.child(div().text_size(11.5).text_color(t.muted).child(panel.note)));
}
