// QUOTERM: a window for a bot's avatar, until the bot card's Profile section
// shows the same block (bots/avatar/view.js; bots plan §11.6). A mod imports
// only its own files, so ./avatar/ is an exact copy of bots/avatar/*.js
// (`cargo test` compares them) and runs bots/avatar/helpers. Without a
// `bot` prop it lists the bots: the core's bot folders and Orca's bots (a bot
// from Orca gets its folder under the bots root, where importing it puts it).
//
// Props: { bot, folder?, name?, description?, orca? } (bot.md's name and
// description win). Palette: "Bot avatar" (`mod.open {name: "bot-avatar"}`). Commands to a shown
// copy: `bot-avatar.pick-<source>-<id>`, and the block's own
// (`bot-avatar.generate`, `.undo`, `.choose-<n>`, `.provider-agy`, …).
import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, home, nextCommand, props, qc, readTextFile, theme } from "herdr";
import * as avatar from "./avatar/view.js";
import { botFolder, botsDir, botsRoot, configHome, isBotId } from "./avatar/paths.js";
import { orcaBotsDir } from "./avatar/orca.js";
import { files, xdgConfigHome } from "./avatar/run.js";

/** name and description from bot.md's header (§11.1), when the folder has one. */
function header(text) {
  const fields = {};
  const lines = String(text ?? "").split("\n");
  if (lines[0]?.trim() !== "---") return fields;
  for (const line of lines.slice(1)) {
    if (line.trim() === "---") break;
    const colon = line.indexOf(":");
    if (colon > 0) fields[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  }
  return fields;
}

export default class BotAvatarWindow extends View {
  init(_props, cx) {
    this.bots = null;
    this.bot = null;
    this.ctx = { t: theme(), state: {}, cx: null, reload: () => {} };
    this.handle = cx.focus_handle();
    if (checking()) return;
    cx.spawn(async (next) => {
      this.config = configHome(await xdgConfigHome(), home());
      // The core's name picks its folder: `qc …` (quoterm-core), or `hc …` from an older core (herdr-core).
      this.coreVersion = (await qc(["--version"]).catch(() => null))?.stdout ?? "";
      const p = props() ?? {};
      if (isBotId(p.bot) || p.folder) await this.open({ id: p.bot, dir: p.folder, orca: p.orca }, next);
      else await this.list();
      next.notify();
    });
    cx.spawn(async (next) => {
      for (;;) {
        const c = await nextCommand();
        if (c.startsWith("pick-")) {
          const b = (this.bots ?? []).find((x) => `${x.source}-${x.id}` === c.slice(5));
          if (b) await this.pick(b, next);
        } else if (this.bot) {
          await avatar.command(this.bot, this.ctx, c, next);
        }
        next.notify();
      }
    });
  }

  async list() {
    const { lines } = await files(["bots", botsRoot(this.config, this.coreVersion), orcaBotsDir(home())]);
    this.bots = lines.filter((b) => isBotId(b.id));
  }

  async open({ id, dir, orca }, cx) {
    const folder = botFolder({ folder: dir, config: this.config, id, version: this.coreVersion });
    if (!folder) return;
    const fields = header(await readTextFile(`${folder}/bot.md`).catch(() => null));
    const p = props() ?? {};
    const given = p.bot === id ? p : {};
    this.bot = { id: isBotId(id) ? id : null, dir: folder, orca: orca ?? undefined, fields: { name: fields.name || given.name || id, description: fields.description || given.description || "" } };
    this.ctx = { t: theme(), state: {}, cx: null, reload: () => {} };
    await avatar.init(this.bot, this.ctx);
    await this.ctx.state.avatar.load();
  }

  pick(b, cx) {
    const quoterm = b.source === "quoterm";
    return this.open({ id: b.id, dir: quoterm ? b.folder : null, orca: quoterm ? undefined : b.folder }, cx);
  }

  botList(t) {
    if (this.bots == null) return div().text_color(t.muted).child("Looking for bots…");
    if (this.bots.length === 0) return div().text_color(t.muted).child(`No bots yet: their folders go in ${botsDir(this.coreVersion)}.`);
    return v_flex().gap(4)
      .child(div().pb(4).text_color(t.dim).text_size(11.5).child("Whose avatar?"))
      .children(this.bots.map((b) => h_flex().id(`bot-avatar-pick-${b.source}-${b.id}`).h(30).px(10).gap(8).items_center().rounded(7).cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => cx.spawn(async (next) => { await this.pick(b, next); next.notify(); }))
        .child(div().flex_1().child(b.id))
        .child(div().text_color(t.dim).text_size(11.5).child(b.source === "orca" ? "from Orca" : "Quoterm"))));
  }

  render() {
    const t = theme();
    this.ctx.t = t;
    const p = props() ?? {};
    return v_flex().id("bot-avatar-window").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape" && p.overlay) { closeOverlay(p.overlay); cx.stop_propagation(); } })
      .w_full().min_h(0).p(18).gap(14).bg(t.popover).text_color(t.foreground).text_size(12.5)
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().text_size(15).font_semibold().child(this.bot ? `Avatar · ${this.bot.fields.name}` : "Bot avatar"))
        .when(Boolean(p.overlay), (el) => el.child(h_flex().id("bot-avatar-close").h(26).px(10).items_center().rounded(7).cursor_pointer()
          .text_color(t.muted).hover((s) => s.bg(t.hover)).on_click(() => closeOverlay(p.overlay)).child("Close"))))
      .child(this.bot ? avatar.render(this.bot, this.ctx) : this.botList(t));
  }
}
