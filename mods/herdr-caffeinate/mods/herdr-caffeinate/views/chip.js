// The coffee chip (A13, D6): a layout block `{ "mod": "herdr-caffeinate" }` in the status bar that shows whether the
// Mac is kept awake and opens the menu at the pointer when clicked (again: closes it).
//
// Quoterm fork: it is drawn as one of the status bar's own items, like workspace-status and usage-limits. The block
// takes the bar's chrome fill and top border (no plate of its own), the coffee is a 13 px outline in the bar's muted
// text, and the state shows the way the limits show their numbers: the coffee's color plus a short value after it
// (ui/tokens.js `chip.value`). Off is the bare muted coffee; Agent waiting adds a dim "Agent"; awake (On, Agent with
// an agent working, Timer, AC trigger) turns the coffee and its value accent ("On", "Agent", "41m"). A 6 px dot after
// the value marks closed-lid: accent while engaged, amber while blocked, unavailable or set by another app. Hover
// brightens the text like a link. Its tooltip and accessibility label say all of it.
//
// A chip copy starts the engine and opens the hidden host when none is open (C11), checking again every 5 s.

import { div } from "gpui-kit";
import { h_flex, Button } from "gpui-base";
import { GLYPH } from "../ui/icons.js";
import { tokens } from "../ui/tokens.js";
import { engine, ensureHost } from "../sys/index.js";
import { chipLabel, chipTip, look } from "./describe.js";
import { openMenu } from "./menu.js";
import { Icon, attach, followLanguage, stopDrag, toneColor, touch } from "./parts.js";

/** The chip shows its value only from this block width (px) on; narrower, the coffee alone. */
const LABEL_MIN_W = 60;
/** How often a chip checks for the host and for a new minute on a timer. */
const CHECK_MS = 5000;

/** The value's color for a phase (ui/tokens.js `chip.value`). */
function valueColor(phase, k) {
  return k.chip.value[phase] ?? k.chip.text;
}

export default class ChipView {
  init(_p, cx) {
    this.copy = attach("chip", cx);
    followLanguage(cx);
    ensureHost();
    this.width = null;
    this.shown = null;
    cx.timer.every(CHECK_MS, (cx) => {
      ensureHost();
      if (this.label() !== this.shown) cx.notify();
    });
  }

  close() {
    engine.detach(this.copy);
  }

  /** The words the chip shows now (null: the glyph alone). */
  label(L = look(engine.snapshot())) {
    return this.width === null || this.width >= LABEL_MIN_W ? chipLabel(L, Date.now()) : null;
  }

  render(cx) {
    touch(this.copy, cx);
    const k = tokens();
    const L = look(engine.snapshot());
    const tip = chipTip(L, Date.now());
    const label = this.label(L);
    this.shown = label;
    const lid = L.lid?.status ?? "off";
    const mark = lid === "off" ? null : toneColor(lid === "engaged" ? "engaged" : "blocked", k);
    const color = valueColor(L.phase, k);
    // The coffee and the value share one color; while off the coffee follows the text so hover brightens it.
    const tinted = L.phase !== "off";
    const chip = Button.new("hc-chip")
      .h_flex()
      .tab_index(0)
      .flex_none()
      .h_full()
      .gap(k.chip.gap)
      .items_center()
      .text_color(tinted ? color : k.chip.text)
      .whitespace_nowrap()
      .accessibility_label(tip)
      .tooltip(tip)
      .child(Icon(GLYPH.chip, { size: k.chip.icon }))
      .when(Boolean(label), (e) => e.child(div().child(label)))
      .when(Boolean(mark), (e) => e.child(div().flex_none().size(6).rounded(k.radius.full).bg(mark)))
      .cursor_pointer()
      .on_mouse_down("left", stopDrag)
      .when(!tinted, (e) => e.hover((s) => s.text_color(k.chip.hoverText)).focus((s) => s.text_color(k.chip.hoverText)))
      .when(tinted, (e) => e.hover((s) => s.opacity(0.85)).focus((s) => s.opacity(0.85)))
      .on_click(() => openMenu({ toggle: true }));
    return h_flex()
      .id("hc-chip-root")
      .size_full()
      .pl(k.chip.padL)
      .pr(k.chip.padR)
      .items_center()
      .overflow_hidden()
      .bg(k.chip.bg)
      .border_t(1)
      .border_color(k.chip.border)
      .text_size(k.chip.textSize)
      .on_size_change((size, cx) => {
        if (size.width === this.width) return;
        this.width = size.width;
        cx.notify();
      })
      .child(chip);
  }
}
