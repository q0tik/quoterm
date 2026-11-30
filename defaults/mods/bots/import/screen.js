// The Import from Orca window: Orca's bots (read only), checkboxes, what each
// brings, the warning that the copy keeps its memory apart, and Import.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, theme } from "herdr";
import { openWindow } from "../lib/windows.js";
import { avatarAsset, botsRoot } from "../lib/botfiles.js";
import { APART, copyScript, importOne, listOrca } from "./orca.js";
import { button, control, iconButton, tile } from "../card/kit.js";

export const IMPORT = { kind: "window", key: "bots-import", width: 640, height: 560 };

/** Opens the Import from Orca window. */
export const openImport = (sleep = null) => openWindow({ mod: "bots", ...IMPORT, props: { import: true } }, sleep);

/** Skipped files by name, the first few and how many more. */
export function skippedList(paths, shown = 8) {
  const head = paths.slice(0, shown).join(", ");
  return paths.length > shown ? `${head} and ${paths.length - shown} more` : head;
}

/** What an Orca bot brings, in words. */
export function brings(b) {
  const parts = [];
  if (b.has.soul) parts.push("SOUL");
  if (b.has.memory) parts.push("MEMORY");
  if (b.has.memoryFiles) parts.push(`memory/ (${b.has.memoryFiles})`);
  if (b.has.skills) parts.push(`${b.has.skills} skill${b.has.skills === 1 ? "" : "s"}`);
  if (b.has.avatar) parts.push("avatar");
  return parts.join(" · ") || "nothing but its name";
}

export class ImportScreen {
  init(p, cx) {
    this.overlay = p.overlay ?? null;
    this.list = null;
    this.chosen = new Set();
    this.assets = new Map();
    this.busy = false;
    this.done = [];
    this.skippedNames = [];
    this.failed = [];
    this.refresh(cx);
  }

  refresh(cx_) {
    cx_.spawn(async (cx) => {
      this.root = await botsRoot();
      this.list = await listOrca(this.root);
      for (const b of this.list) {
        if (b.has.avatar && !this.assets.has(b.id)) this.assets.set(b.id, await avatarAsset(`orca-${b.id}`.slice(0, 32), { path: `${b.dir}/avatar.png`, stamp: "orca" }));
      }
      cx.notify();
    });
  }

  /** Copies the chosen bots, one by one; each result is said under the list. */
  async run(cx, script = copyScript()) {
    this.busy = true;
    cx.notify();
    for (const b of (this.list ?? []).filter((x) => this.chosen.has(x.id) && !x.taken)) {
      try {
        const r = await importOne(b, this.root, script);
        this.done.push(`${b.name}: ${r.copied.length} file${r.copied.length === 1 ? "" : "s"}${r.skipped.length ? `, skipped: ${r.skipped.length} file${r.skipped.length === 1 ? "" : "s"}` : ""}`);
        if (r.skipped.length) this.skippedNames.push(`${b.name}, left in Orca: ${skippedList(r.skipped)}`);
        this.chosen.delete(b.id);
      } catch (e) {
        this.failed.push(`${b.name}: ${e?.message ?? e}`);
      }
    }
    this.busy = false;
    this.list = await listOrca(this.root);
    cx.notify();
  }

  dismiss() {
    if (this.overlay) closeOverlay(this.overlay);
  }

  item(t, b) {
    const on = this.chosen.has(b.id);
    const asset = this.assets.get(b.id);
    const face = tile(t, b, asset, 34);
    return control(h_flex().id(`bots-import-${b.id}`).gap(12).px(10).py(8).rounded(8).items_center()
      .when(!b.taken, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => {
        on ? this.chosen.delete(b.id) : this.chosen.add(b.id);
        cx.notify();
      }))
      .when(b.taken, (el) => el.opacity(0.55))
      .child(div().size(16).flex_none().rounded(4).border_1().border_color(on ? t.accent : t.border).bg(on ? t.accent : "#00000000")
        .flex().items_center().justify_center().when(on, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(11).text_color(t.accent_foreground ?? t.background))))
      .child(face)
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(h_flex().gap(6).items_center()
          .child(div().truncate().text_size(13.5).font_medium().child(b.name))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(`${b.agent} · ${b.id}`)))
        .child(div().truncate().text_size(11.5).text_color(t.muted).child(b.taken ? "Already in Quoterm" : brings(b)))));
  }

  render() {
    const t = theme();
    const list = this.list;
    const n = (list ?? []).filter((b) => this.chosen.has(b.id) && !b.taken).length;
    return v_flex().id("bots-import").size_full().bg(t.popover ?? t.background).text_color(t.foreground).text_size(13)
      .child(h_flex().flex_none().px(18).pt(16).pb(8).gap(8).items_center()
        .child(div().flex_1().text_size(16).font_semibold().child("Import bots from Orca"))
        .child(iconButton(t, "bots-import-close", "mods/workspace-chrome/x.svg", "Close", () => this.dismiss())))
      .child(div().id("bots-import-apart").mx(18).mb(8).px(10).py(7).rounded(6).bg(t.accent + "1a").text_size(12).line_height("17px").child(APART))
      .child(div().px(18).pb(6).text_size(11.5).line_height("16px").text_color(t.dim)
        .child("Copied: SOUL.md, MEMORY.md, Markdown and pictures in memory/, skills, the avatar. Never: links, or files named like secrets and logins (.credentials, .env, tokens, auth.json, oauth.json, session.json, api_key, keys); chats and items; Orca's AGENTS.md. What's left is listed after the import. Orca's folder isn't changed."))
      .child(div().id("bots-import-list").flex_1().min_h(0).overflow_y_scrollbar().child(v_flex().px(10).gap(1)
        .children(list == null ? [div().px(10).py(12).text_color(t.dim).child("Looking in ~/.orca/bots…")]
          : list.length === 0 ? [div().px(10).py(12).text_color(t.dim).child("No Orca bots in ~/.orca/bots.")]
            : list.map((b) => this.item(t, b)))))
      .when(this.done.length + this.failed.length > 0, (el) => el.child(v_flex().id("bots-import-result").px(18).pt(6).gap(2).text_size(12)
        .children([...this.done.map((s) => div().text_color(t.foreground).child(`Imported ${s}`)),
          ...this.skippedNames.map((s) => div().id(`bots-import-skipped-${this.skippedNames.indexOf(s)}`).text_size(11.5).line_height("16px").text_color(t.dim).child(s)),
          ...this.failed.map((s) => div().text_color(t.blocked).child(`Not imported ${s}`))])))
      .child(h_flex().flex_none().px(18).py(12).gap(8).items_center().border_t(1).border_color(t.border)
        .child(div().flex_1().text_size(12).text_color(t.dim).child(n ? `${n} chosen` : "Choose the bots to copy"))
        .child(button(t, "bots-import-go", this.busy ? "Importing…" : n ? `Import ${n}` : "Import", (_e, cx) => cx.spawn(async (next) => this.run(next)), { primary: true, disabled: !n || this.busy })));
  }
}
