// QUOTERM: Settings → Bots. Whether the bots panel shows, and where: on the
// left above the projects (as in Orca) or as a tab at the top right, beside
// Files and Changes. The choice is the bots mod's shared "quoterm.bots"
// ({ enabled, place }); this page writes it and moves the panel at once with
// layout commands. Bringing bots over from Orca starts here only (the bots
// mod's bots.import opens its window). It is the bots mod's page in Settings
// (mod.json "settings"): Settings shows this view beside its list.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { layout, run, setShared, shared, theme } from "herdr";
import { PREF, placeCommands, places, pref } from "./lib/place.js";
import { kit, page } from "./lib/settings-kit.js";

const PLACES = [
  ["left", "Left, above projects"],
  ["right", "Tab at the top right"],
];

/** Saves the choice and moves the panel there now. Moving to the right opens
 *  the panel on the bots, so the person sees where they went. */
export function choose(next) {
  setShared(PREF, next);
  for (const [name, args] of placeCommands(layout(), next, true)) run(name, args);
}

function picker(view, t, p) {
  return h_flex()
    .p(2)
    .gap(2)
    .rounded(8)
    .border_1()
    .border_color(t.border)
    .bg(t.background)
    .when(!p.enabled, (el) => el.opacity(0.5))
    .children(
      PLACES.map(([value, label]) =>
        div()
          .id(`st-bots-${value}`)
          .px(12)
          .py(4)
          .rounded(6)
          .text_size(13)
          .cursor_pointer()
          .when(p.place === value, (el) => el.bg(t.raised).text_color(t.foreground).border_1().border_color(t.border))
          .when(p.place !== value, (el) => el.text_color(t.muted).hover((s) => s.text_color(t.foreground)))
          .on_click((_e, cx) => {
            choose({ ...p, place: value });
            cx.notify();
          })
          .child(label),
      ),
    );
}

export function botsSection(view, t, _cx) {
  const p = pref(shared(PREF));
  const has = places(layout());
  const missing = p.enabled && !has[p.place];
  return v_flex()
    .w_full()
    .child(view.heading(t, "Bots"))
    .child(
      view.row(
        t,
        "Show bots",
        "Your agents with a name, as Orca lists its bots: each one's status and unread mail, and under it its conversations and helpers.",
        view.toggle(t, "st-bots-enabled", p.enabled, (_e, cx) => {
          choose({ ...p, enabled: !p.enabled });
          cx.notify();
        }),
      ),
    )
    .child(view.row(t, "Where", "On the left above your projects, or as a Bots tab at the top right, beside Files and Changes.", picker(view, t, p)))
    .when(missing, (el) =>
      el.child(
        h_flex()
          .id("st-bots-missing")
          .pt(12)
          .gap(8)
          .items_start()
          .text_size(12.5)
          .line_height("18px")
          .text_color(t.dim)
          .child(svg("mods/bots/bot.svg").size(14).flex_none().mt(2))
          .child(
            div().child(
              p.place === "left"
                ? "The layout you're in has no place for bots on the left: add a block with id \"bots\" (mod \"bots\") to its sidebar. AGENTS.md, Bots, has the JSON."
                : "The layout you're in has no Bots tab: add a block with id \"bots-panel\" (mod \"bots\") to its right panel. AGENTS.md, Bots, has the JSON.",
            ),
          ),
      ),
    )
    .child(
      view.row(
        t,
        "Bring bots over from Orca",
        "Copies Orca's bots (soul, memory, skills, avatar) into new bots here; Orca's own stay as they are.",
        view.button(t, "st-bots-import", "Bring over…", () => run("bots.import")),
      ),
    )
    .child(div().pt(14).text_size(12.5).line_height("18px").text_color(t.dim).child("A bot is an agent with a name, a soul and a memory; agents without a name stay in the Agents list."));
}

export default class BotsSettings extends View {
  render(cx) {
    return page(botsSection(kit, theme(), cx));
  }
}
