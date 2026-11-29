// herdr-caffeinate's design tokens: the only module that reads `theme()`, `settings()` and `fonts()`.
// Views take every color, font and size from `tokens()`.
//
// Quoterm fork: the look follows Herdr's own chrome instead of lazuli's. The chip is drawn like the status bar's
// built-in items (workspace-status, usage-limits: chrome fill, top border, 11.8 px muted text, 13 px icons) and the
// menu like Herdr's context menu (the popup frame Herdr draws, 12.8 px text, 31 px rows, 7 px item corners, hover
// fill). Text uses the app's UI font (inherited), not a font chain of its own.
// Colors come from the theme Herdr shows (lazuli-dark/-light in the lazuli layout, any other theme
// elsewhere); light and dark themes name the same colors, so one set of names follows both appearances.
//
// Layers: scales (fixed numbers) → semantic colors (from the theme) → this mod's status tones and the
// chip/menu component tokens, which use only the two layers above.

import { theme, settings, fonts } from "herdr";

/** Spacing steps in px. */
export const SPACE = Object.freeze({ xxs: 2, xs: 4, sm: 6, md: 8, lg: 12, xl: 16, xxl: 24 });

/** Corner radii in px. `item` is Herdr's menu item, `full` makes pills and dots. */
export const RADIUS = Object.freeze({ sm: 4, md: 6, item: 7, lg: 10, full: 999 });

/** Text sizes in px; `md` (12.8, Herdr's menus) is the base, `sm` (11.8) the status bar's. */
export const FONT_SIZE = Object.freeze({ xs: 11, sm: 11.8, md: 12.8, lg: 15, xl: 18, xxl: 22 });

/** Line height in px for each text size. */
export const LINE_HEIGHT = Object.freeze({ xs: 16, sm: 18, md: 20, lg: 22, xl: 26, xxl: 28 });

/** Font weights. The UI fonts below bring no italic: emphasis is weight or color. */
export const WEIGHT = Object.freeze({ regular: 400, medium: 500, semibold: 600, bold: 700 });

/** List and menu row heights in px; `md` (31, Herdr's context menu) is the default row. */
export const ROW = Object.freeze({ sm: 24, md: 31, lg: 32 });

/** Icon sizes in px: `bar` in the status bar (like workspace-status), `sm` in menu rows, `md` in headers. */
export const ICON = Object.freeze({ bar: 13, sm: 14, md: 16 });

/** Heights in px: `chip` (non-interactive tags and badges), then controls: `sm` the status chip and small
 *  buttons, `md` buttons, inputs, steppers and segmented controls, `lg` large buttons. */
export const CONTROL = Object.freeze({ chip: 20, sm: 24, md: 26, lg: 32 });

/** Code font for minutes and the remaining time, the first installed of these; JetBrains Mono ships with
 *  Herdr. */
export const MONO_FONT_FALLBACK = Object.freeze(["D2Coding ligature", "D2Coding", "JetBrains Mono"]);

/** `#rrggbb` with an alpha from 0 to 1 appended: `#rrggbbaa` (gpui-kit `Color`). Other inputs come back as given. */
export function withAlpha(color, alpha) {
  if (typeof color !== "string" || !/^#[0-9a-fA-F]{6}$/.test(color)) return color;
  const a = Math.round(Math.min(1, Math.max(0, alpha)) * 255);
  return `${color}${a.toString(16).padStart(2, "0")}`;
}

/** The token set for a theme's colors (`theme()`), a settings object (`settings()`) and a predicate telling
 *  whether a font family is installed. Pure: `tokens()` feeds it the live values. */
export function buildTokens(c, s, installed) {
  const firstInstalled = (chain) => chain.slice(0, -1).find((f) => installed(f)) || chain[chain.length - 1];
  const accent = c.accent;
  const text = Object.freeze({
    primary: c.foreground,
    secondary: c.muted,
    tertiary: c.dim,
    onAccent: c.accent_foreground,
  });
  const bg = Object.freeze({
    app: c.canvas,
    chrome: c.chrome,
    card: c.background,
    surface: c.surface,
    raised: c.raised,
    popover: c.popover,
    hover: c.hover,
    selected: c.selected,
  });
  const line = Object.freeze({ soft: c.border, strong: c.input });
  const state = Object.freeze({
    working: c.working,
    blocked: c.blocked,
    done: c.done,
    idle: c.idle,
    unknown: c.unknown,
    // Message tones: success = done, warning = blocked, error = ansi red, info = accent.
    success: c.done,
    warning: c.blocked,
    error: c.ansi1,
    info: accent,
  });
  // One color per fact the chip and the menu show. Accent means "keeping the Mac awake" and nothing else,
  // amber means "wanted but held back", green means "ready"; red stays for failures (state.error).
  const status = Object.freeze({
    off: text.secondary, // mode Off: the Mac sleeps as usual
    active: accent, // awake now: On, Agent while an agent works, Timer, AC trigger
    waiting: c.idle, // Agent mode with no agent working: armed, not holding
    starting: text.tertiary, // no fresh shared state yet (missing, stale or another `v`)
    engaged: accent, // closed-lid is keeping the Mac awake with the lid shut
    blocked: c.blocked, // closed-lid wanted but cut off (AC, battery, thermal, unknown, other instance)
    unavailable: c.blocked, // closed-lid needs Install, or its readback failed
    external: c.blocked, // another tool disabled sleep; herdr-caffeinate holds no claim
    installed: c.done, // sudo rule and fail-safe both present
    missing: c.blocked, // either one is missing
  });
  // `ui` is null: text inherits the app's UI font (settings `ui_font_family`, Geist by default) like Herdr's own
  // mods. The mono chain stays for the minutes field.
  const fontsSet = Object.freeze({
    ui: null,
    mono: firstInstalled(MONO_FONT_FALLBACK),
  });
  // The status chip: a status-bar item like workspace-status and usage-limits. No fill or plate of its own: the
  // block takes the bar's chrome fill and top border, the coffee is a 13 px outline in the bar's muted text, and the
  // state shows as the coffee's color plus a short value (like the limits' numbers). Hover brightens the text.
  const chip = Object.freeze({
    bg: c.chrome,
    border: c.border,
    padL: 2, // workspace-status ends with 14 px padding: 2 more makes its 16 px item gap
    padR: 12,
    gap: 6,
    icon: ICON.bar,
    textSize: FONT_SIZE.sm,
    text: c.muted,
    hoverText: c.foreground,
    value: Object.freeze({ off: c.muted, starting: c.dim, waiting: c.dim, active: accent }),
  });
  // The popover menu: Herdr draws the popup frame (popover fill, border, 8 px corners, shadow); inside, the rows of
  // its context menu (defaults/mods/menu): 5 px padding, 31 px rows, 8 px item padding, 9 px gap, 7 px corners,
  // 14 px muted icons, hover fill, separators inset 7 px.
  const menu = Object.freeze({
    width: 300,
    pad: 5,
    gap: 0,
    itemRadius: RADIUS.item,
    row: ROW.md,
    labelRow: ROW.sm,
    itemPadX: SPACE.md,
    itemGap: 9,
    ruleInset: 7,
    icon: ICON.sm,
    control: CONTROL.md,
    bg: bg.popover,
    border: line.soft,
    hoverBg: bg.hover,
    selectedBg: bg.selected,
    focusRing: c.ring || accent,
  });
  return Object.freeze({
    dark: Boolean(s.dark),
    bg,
    line,
    text,
    selection: c.selection,
    accent,
    ring: c.ring || accent,
    button: Object.freeze({ bg: c.solid, text: c.solid_foreground }),
    state,
    status,
    chip,
    menu,
    fonts: fontsSet,
    space: SPACE,
    radius: RADIUS,
    fontSize: FONT_SIZE,
    lineHeight: LINE_HEIGHT,
    weight: WEIGHT,
    row: ROW,
    icon: ICON,
    control: CONTROL,
  });
}

let families = null;
function installed(family) {
  if (!families) {
    try {
      families = new Set(fonts());
    } catch {
      families = new Set();
    }
  }
  return families.has(family);
}

let memo = null;
let memoKey = "";

/** The tokens for the shown theme and fonts. Cheap to call in every render: it rebuilds only after the
 *  theme's colors, the UI font or the appearance change. */
export function tokens() {
  const c = theme() ?? {};
  const s = settings() ?? {};
  const key = `${Object.values(c).join(",")}|${s.ui_font_family ?? ""}|${s.dark ? 1 : 0}`;
  if (memo && key === memoKey) return memo;
  memo = buildTokens(c, s, installed);
  memoKey = key;
  return memo;
}
