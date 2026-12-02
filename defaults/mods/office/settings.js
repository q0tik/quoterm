// QUOTERM: Settings → Office, the office mod's page. Whether the pixel office shows, where (a tab
// at the top right beside Files and Changes, or a strip above the status
// bar), and whom it shows. The choice is the office mod's shared
// "quoterm.office" ({ enabled, place, spaces, who }); this page writes it and
// moves the office at once with layout commands. The office's own look (its
// theme, life, decor, animals) is changed in the office, as in Pixel Office.
// It is the office mod's page in Settings (mod.json "settings"): Settings
// shows this view beside its list and knows nothing of the office.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { layout, run, setShared, shared, theme } from "herdr";
import { PREF, placeCommands, places, pref } from "./lib/place.js";
import { kit, page } from "./lib/settings-kit.js";

const PLACES = [
  ["right", "Tab at the top right"],
  ["bottom", "Compact strip at the bottom"],
];
const SPACES = [
  ["current", "This space"],
  ["all", "All spaces"],
];
const WHO = [
  ["all", "Bots and agents"],
  ["bots", "Bots only"],
];
/** Saves the choice and applies it now: the office moves (to the right, the
 *  panel opens on it). */
export function choose(next) {
  const before = pref(shared(PREF));
  setShared(PREF, next);
  for (const [name, args] of placeCommands(layout(), next, { reveal: next.place !== before.place || next.enabled !== before.enabled })) run(name, args);
}

function picker(t, id, p, key, options) {
  return h_flex()
    .p(2)
    .gap(2)
    .rounded(8)
    .border_1()
    .border_color(t.border)
    .bg(t.background)
    .when(!p.enabled, (el) => el.opacity(0.5))
    .children(
      options.map(([value, label]) =>
        div()
          .id(`st-office-${id}-${value}`)
          .px(12)
          .py(4)
          .rounded(6)
          .text_size(13)
          .cursor_pointer()
          .when(p[key] === value, (el) => el.bg(t.raised).text_color(t.foreground).border_1().border_color(t.border))
          .when(p[key] !== value, (el) => el.text_color(t.muted).hover((s) => s.text_color(t.foreground)))
          .on_click((_e, cx) => {
            choose({ ...p, [key]: value });
            cx.notify();
          })
          .child(label),
      ),
    );
}

export function officeSection(view, t, _cx) {
  const p = pref(shared(PREF));
  const has = places(layout());
  const missing = p.enabled && !has[p.place];
  return v_flex()
    .w_full()
    .child(view.heading(t, "Office"))
    .child(
      view.row(
        t,
        "Show the office",
        "Your bots and agents as little people in Pixel Office (Orca's pixel office): at their desks while they work, at the CEO's door while they need you, on the sofas and in the kitchen when they rest. Letters fly between them as envelopes.",
        view.toggle(t, "st-office-enabled", p.enabled, (_e, cx) => {
          choose({ ...p, enabled: !p.enabled });
          cx.notify();
        }),
      ),
    )
    .child(view.row(t, "Where", "An Office tab at the top right, beside Files and Changes (⤢ opens it on the whole screen), or a strip above the status bar (fold it with ▾). The palette's Office and Cmd-Shift-O open it on the whole screen anywhere.", picker(t, "place", p, "place", PLACES)))
    .child(view.row(t, "Spaces", "Agents of the space you're in, or of every space. Bots running outside any space are always there.", picker(t, "spaces", p, "spaces", SPACES)))
    .child(view.row(t, "Who", "Everyone who reports a status, or only your bots.", picker(t, "who", p, "who", WHO)))
    .when(missing, (el) =>
      el.child(
        h_flex()
          .id("st-office-missing")
          .pt(12)
          .gap(8)
          .items_start()
          .text_size(12.5)
          .line_height("18px")
          .text_color(t.dim)
          .child(svg("mods/office/office.svg").size(14).flex_none().mt(2))
          .child(
            div().child(
              p.place === "bottom"
                ? "The layout you're in has no strip for the office: add a block with id \"office\" (mod \"office\") above its status bar. AGENTS.md, Office, has the JSON."
                : "The layout you're in has no Office tab: add a block with id \"office-panel\" (mod \"office\") to its right panel. AGENTS.md, Office, has the JSON.",
            ),
          ),
      ),
    )
    .child(div().pt(14).text_size(12.5).line_height("18px").text_color(t.dim).child("Click someone to open their terminal and their panel. The office's own buttons change its theme, life, decor and animals, and Legend (Cmd-Alt-L) explains the pictures. Its map and packs are yours to change in ~/.config/quoterm/office (Pixel Office's format). Nothing moves and nothing is asked of the core while the office isn't on screen."));
}

export default class OfficeSettings extends View {
  render(cx) {
    return page(officeSection(kit, theme(), cx));
  }
}
