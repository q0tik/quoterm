// QUOTERM: Settings → Office. Whether the pixel office shows, where (a strip
// above the status bar, or a tab at the top right beside Files and Changes),
// how big its art is, whom it shows, its theme and whether it follows the
// clock into the night. The choice is the office mod's shared
// "quoterm.office" ({ enabled, place, scale, spaces, who, view, theme,
// night }); this page writes
// it and moves the office at once with layout commands. office/place.js is an
// exact copy of the mod's lib/place.js (a mod imports only its own files); a
// test fails when they drift apart.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { layout, run, setShared, shared } from "herdr";
import { PREF, placeCommands, places, pref } from "./office/place.js";

const PLACES = [
  ["right", "Tab at the top right"],
  ["bottom", "Compact strip at the bottom"],
];
const SCALES = [
  [1, "1×"],
  [2, "2×"],
  [3, "3×"],
];
const SPACES = [
  ["current", "This space"],
  ["all", "All spaces"],
];
const VIEWS = [
  ["building", "The building"],
  ["band", "One floor"],
];
const WHO = [
  ["all", "Bots and agents"],
  ["bots", "Bots only"],
];
/** The themes the office's skin packs have (the office tells them in shared
 *  "quoterm.office.themes" once it has read them); the shipped two before that. */
const THEMES = "quoterm.office.themes";
const SHIPPED_THEMES = [
  ["day", "Дневной офис"],
  ["loft", "Тёмный лофт"],
];
export function themeOptions(list = shared(THEMES)) {
  const ok = Array.isArray(list) ? list.filter((t) => t && typeof t.id === "string" && typeof t.name === "string").map((t) => [t.id, t.name]) : [];
  return ok.length ? ok : SHIPPED_THEMES;
}

/** Saves the choice and applies it now: the office moves (to the right, the
 *  panel opens on it), and a new scale resizes the open strip. */
export function choose(next) {
  const before = pref(shared(PREF));
  setShared(PREF, next);
  for (const [name, args] of placeCommands(layout(), next, { reveal: next.place !== before.place || next.enabled !== before.enabled, resize: next.scale !== before.scale })) run(name, args);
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
        "Your bots and agents as little people in a pixel office: at their desks while they work, at your desk with a sign while they need you, in the lounge when they rest. Letters fly between them.",
        view.toggle(t, "st-office-enabled", p.enabled, (_e, cx) => {
          choose({ ...p, enabled: !p.enabled });
          cx.notify();
        }),
      ),
    )
    .child(view.row(t, "Look", "The building with its rooms (Pixel Office's map.json, yours in ~/.config/quoterm/office), its rooms side by side in the strip; or one floor of desks.", picker(t, "view", p, "view", VIEWS)))
    .child(view.row(t, "Where", "An Office tab at the top right, beside Files and Changes (⤢ opens it on the whole screen), or a compact strip above the status bar (fold it with ▾). The palette's Office and Cmd-Shift-O open it on the whole screen anywhere.", picker(t, "place", p, "place", PLACES)))
    .child(view.row(t, "Size", "How many screen pixels each pixel of the art takes.", picker(t, "scale", p, "scale", SCALES)))
    .child(view.row(t, "Spaces", "Agents of the space you're in, or of every space. Bots running outside any space are always there.", picker(t, "spaces", p, "spaces", SPACES)))
    .child(view.row(t, "Who", "Everyone who reports a status, or only your bots.", picker(t, "who", p, "who", WHO)))
    .child(view.row(t, "Theme", "How the building looks: its floors, walls and furniture. Skin packs (AGENTS.md, Office) can bring more themes.", picker(t, "theme", p, "theme", themeOptions())))
    .child(
      view.row(
        t,
        "Day and night",
        "The office follows your clock: from the evening on it darkens, rooms with someone in them have their lights on, lamps and screens glow and the city lights up behind the windows.",
        view.toggle(t, "st-office-night", p.night, (_e, cx) => {
          choose({ ...p, night: !p.night });
          cx.notify();
        }),
      ),
    )
    .child(
      view.row(
        t,
        "Life",
        "In the building: whoever rests strolls about (the coffee machine, the cooler, a window, the sofas) or rests in their own office, and chats with those nearby; whoever waits for you paces the reception with their sign. Only animation: no tokens, and nothing moves while the office is hidden.",
        view.toggle(t, "st-office-life", p.life, (_e, cx) => {
          choose({ ...p, life: !p.life });
          cx.notify();
        }),
      ),
    )
    .child(
      view.row(
        t,
        "Animals",
        "In the building: the office's animals (two cats, a dog and a parrot, or those of your office folder's animals/) wander, sit and sleep about. In decor mode a click on one switches it off or changes its coat.",
        view.toggle(t, "st-office-animals", p.animals, (_e, cx) => {
          choose({ ...p, animals: !p.animals });
          cx.notify();
        }),
      ),
    )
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
          .child(svg("frame/settings/office.svg").size(14).flex_none().mt(2))
          .child(
            div().child(
              p.place === "bottom"
                ? "The layout you're in has no strip for the office: add a block with id \"office\" (mod \"office\") above its status bar. AGENTS.md, Office, has the JSON."
                : "The layout you're in has no Office tab: add a block with id \"office-panel\" (mod \"office\") to its right panel. AGENTS.md, Office, has the JSON.",
            ),
          ),
      ),
    )
    .child(div().pt(14).text_size(12.5).line_height("18px").text_color(t.dim).child("Click someone to open their terminal, a bot's name or face for its card, your desk for Items. Decor (its button in the office's corner, or office.decor) changes how rooms, furniture, people and animals look. Nothing moves and nothing is asked of the core while the office isn't on screen."));
}
