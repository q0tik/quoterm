# Quoterm app

<!-- Written by the Quoterm app on every start. Edits here are overwritten. -->

If `AGENTS.local.md` is in this folder, read it too: the person's own notes
on their setup (what they changed and how they like it). Quoterm never writes
or replaces it; put lasting notes about this machine's setup there.

This folder is **the Quoterm app's whole interface, as files**. The Quoterm app
is a desktop app for terminals and coding agents, and it redraws itself from
these files while it runs: change a layout, a key or a panel here and the
window follows within a second. Shipped layouts and mods are Quoterm's:
change settings for look, or clone before editing structure/code (see Layouts).
When someone asks for something ("a sidebar
of my PRs", "give ctrl+1 back to the shell", "make it warmer", "move the
agents list to the right"), you do it by editing these files or writing a
mod. Nothing in the default interface is special: the spaces sidebar, the
agents list, the tab bar, menus, dialogs and notifications are built
from the same parts you have.

## Two programs

- **`herdr-app`**, the window: spaces, tabs, layouts, panels.
- **Quoterm's core (`qc`)**, which runs every terminal and agent. They keep
  running when the window closes or updates. You can use `qc` yourself:
  start a terminal, read its screen, send it text, wait for an agent
  (`qc --help`). The Quoterm app is one client of it.

`herdr-app` controls this app; `qc` controls the core. A core from before
the rename (Quoterm core `0.1.22-qt.6` and older, Herdr's herdr-core) answers
only to `hc`, and its variables are `HC_*` (`HC_TERMINAL_ID`); the renamed core
still answers to `hc` (with a warning) and sets both `QC_*` and `HC_*` for a while.

## What you can and can't do

You can: rearrange and restyle the whole window (layouts), rebind any key,
write panels (mods) that list, filter and act on spaces, tabs, agents
and terminals, open dialogs, popups and floating blocks, show a live
terminal inside a block, run any app command, run programs (`exec`) and
fetch URLs, keep state per mod or shared between mods, animate natively.

You can't: use HTML, CSS, a web view, Node APIs or `setTimeout`; draw
outside your block except through overlays; change how a terminal itself
draws text; read or change other mods' code at run time.

## What mods are written in

Mods use **gpui-kit** (its gpui-shell): JavaScript that describes **GPUI**
elements, a native GPU UI (`div()`, flex, children,
`.on_click`). There's no DOM: the script describes, Rust draws. Background:
https://gpui-kit.com. The Quoterm app carries its own copy with additions
(`frames`, `loop`), so **the type files here are the truth**:
`gpui-kit.d.ts` for elements and `herdr.d.ts` for the app's data and
commands. They're rewritten on every start to match this version.

## Changing things safely

- Edits apply at once. If a file is invalid, the app keeps the last good
  version and writes why to `<name>.error` (`layout.error`, `keys.error`,
  `settings.error`, `programs.error`). Check after every edit.
- `herdr-app check <mod folder>` loads a mod once and checks its initial
  description and eager native elements, including virtual lists and motion.
  It does not lay out the mod or run deferred rows, nested renders, or later
  async states. Never call a mod done without a passing check; also try it
  in the app.
- **Escape hatch:** `ctrl-alt-shift-escape` always works: it sets the shown
  layout and `keys.json` aside (`*.reset-<time>`) and goes back to the
  default `main` layout. Nothing can rebind it.

## Seeing the window

`herdr-app shot [file.png]` saves the current window frame as a PNG
and prints its absolute path (default: `herdr-shot.png` in your current
folder). Use it when debugging mod UIs: inspect spacing, colors, terminal
images, overlays, popups and floats. It captures the app, not the desktop,
at the window’s physical pixel size, even when covered or minimized. No
screen-recording permission is needed. Quoterm must be running; before its
first frame or during GPU recovery it reports an error instead of a PNG.
`QUOTERM_HOME` (or `HERDR_APP_HOME`) selects which running window to ask, as with `status`.

## The files

This folder is the app's home: `$QUOTERM_HOME` if set, else
`$HERDR_APP_HOME`, else `$XDG_CONFIG_HOME/quoterm`, else `~/.config/quoterm`
(also on macOS and Windows, under the user's home). It is Quoterm's own: a
Herdr installed beside it keeps `~/.config/herdr-app`. On the first start
without a home, Quoterm copies the person's files from `~/.config/herdr-app`
(layouts, mods, themes, keys, settings, mod data and state) and never writes
to that folder; files the app writes on every start (`frame/`, this guide,
the `.d.ts` files) and the control socket are not copied. If the copy fails,
the window says why and the home holds `.herdr-copy-pending`: the next start
copies again and replaces this home with the copy. A home picked with either
variable starts as it is.

| File | What it decides | Applied |
|---|---|---|
| `layouts/<name>.json` | the window and its whole look: blocks, theme, fonts, backgrounds, pane frames; one file per layout (`main`, `terminals`, `win98`, any you add) | live |
| `keys.json` | what every key does | live |
| `settings.json` | the person: zoom, sounds, fonts for every layout, worktree directory | live |
| `mods/<name>/` | panels: small JavaScript programs | live (hot reload) |
| `AGENTS.local.md` | the person's notes on their setup, for agents | never written by Quoterm |
| `programs.json` | how programs show (name, icon, tile), on top of the built-in table | live |
| `icons/` | the shipped program icons; `icons/ui/` the interface's (x, plus, check, spinner, ...) | written by Quoterm (put your own elsewhere) |
| `frame/` | the app's own screens (welcome, ...) | rewritten by Quoterm on every start: don't edit, it won't stick |
| `view.json` | this screen's selected space/tab/pane, zoom, settled tabs, recent spaces and seen attention | written by Quoterm |
| `shared.json`, `data/`, `seen.json`, `installed.json`, `window.json`, `windows.json` | mod state, bookkeeping, where the window was (size, maximized), mods' windows (spots, kept ones) | written by Quoterm |

Shared state is saved atomically in the background, with the latest change winning.
If `shared.json` is invalid, Quoterm logs a warning and keeps it as
`shared.json.corrupt-<time>` before starting empty.
`herdr-app check` uses empty shared state in memory and leaves this file untouched.

## The model: spaces, tabs, terminals

Every layout shows the same world; a layout may show less, never a
different one. Each machine keeps its spaces, tabs and splits in its core's
`herdr-app` document. Connected screens share that layout and live terminals,
not their focus, zoom or attention. Use commands to change structure; there
is no `spaces.json`. On simultaneous edits the newest accepted document wins
(no merging); structural commands fail while that machine's layout is unavailable.
Mod pane props are stored as given, never machine-qualified. Space order is local
machine first, then machines by name; `space.move` stays inside its machine's block.
In the expanded Spaces sidebar, drag a space to reorder it within its machine;
the highlighted line shows where it will land.

- A **space** is a place to work, on one machine: this one, or another
  from `qc machine ls` (`spaces()[i].machine`). Quoterm leaves out machines
  added with `--temp` (an agent's short-lived sandbox): no spaces, not in
  `machines()`, and mods listing machines skip `temporary`. Names work as in Quoterm:
  a space nobody named is called after where its first terminal is now
  (its repo, else its folder, `~` at home) and follows it; once named
  (`space.rename`), the name stays; renaming to "" goes back.
  `spaces()[i].named` says which. Where a space is now is its terminals'
  live folders (`panes()[i].cwd`), not the folder it was made in: new
  tabs start where its focused pane is, and the default mods take a
  space's repo from its first terminal.
  If starting in an inherited folder fails, new spaces, tabs and splits retry in
  that machine's home. Explicit invalid folders still fail.
- A **tab** is a piece of work in a space: its terminals and how they're
  split right and down. One nobody named is called by its place (1, 2,
  ...), as in Quoterm; `tab.rename` names it ("fix login"). A space
  has one or more; closing the last one closes the space (it stays in
  `recent`).
  The + menu opens agents in unnamed tabs. The tab bar follows the
  agent and shows the shell again after exit. Double-click a tab to set its name.
- A tab can be **settled** (`tab.settle`): put away on this screen, still running;
  `settled` on each tab. The shipped layouts don't use it (they list every
  tab); a mod that does can hide or fold settled tabs. Showing one, or an
  agent in it needing the user, brings it back.
- A **pane** is a terminal on screen, or a **mod** beside them (a markdown
  viewer, a board, a git panel): `pane.split {direction, mod, props}`. A
  mod pane splits, zooms, closes and gets a header like any pane, keeps
  the keyboard when clicked, and is saved with its tab; its `props` tell
  it what to show (a file, a folder). Closing a terminal pane ends its
  terminal, and a program exiting closes its pane, even if Quoterm was closed.
  Terminal panes are kept by their machine's core (`keep: true`). A lost
  terminal (core crash, reboot, logout) gets a shell in its last folder,
  with the same address; its original command is never run again. Splits
  and mod panes stay. An exited or killed terminal is closed, not restarted.
  Focus, zoom, recent spaces, settled tabs and seen attention stay on this screen.
- Every terminal is a core terminal. Quoterm labels the ones it starts with
  `herdr.space=<id>` and `herdr.tab=<id>`. **A terminal with those
  labels shows up there**, even one you start yourself:
  `qc run --keep --label herdr.space=<id> --label herdr.tab=<id> -- claude`.
  Labels use ids local to that machine; remote ids shown by the app have a
  `<machine>/` prefix (strip it when writing labels on that machine). Adoption
  also enables core keep; `terminal.park` removes the pane and disables keep.
  When a core change is needed, `terminal.keep` / `terminal.park` acknowledge
  with `pending: true`, then apply after the machine replies; failures show a toast.
  Normal quit waits for pending terminal changes and layout writes; remote waits are bounded.
  An id Quoterm doesn't know becomes a new space or tab (unnamed: Quoterm's names).
  Terminals without the labels (another app's) stay out of Quoterm's
  screens, and so do other machines' terminals, unless Quoterm started them
  for a space on that machine.
- **Agents** are terminals whose program reports a status (OSC 7501):
  `working`, `blocked`, `idle`, or `done` = finished while the user wasn't
  looking (it becomes `idle` once they look). A space's and a tab's
  status is the most urgent of its agents: blocked > done > working > idle.
- **Sub-agents** are terminals an agent started with `qc run`: the core
  records the starter as `parent` (see `terminals()`). Parent addresses use
  the app's machine names, or a bare ID for this computer, when they can be
  mapped; otherwise they stay as the core reported them. They belong to their
  parent's tab without a pane; the `agents` mod shows them,
  `terminal.peek` opens one, `terminal.keep` gives one a pane.
  When the shown space is on another machine, the peek's Keep button uses the
  nearest ancestor's space on the terminal's machine, or the first space there
  if no ancestor has a pane there. Keep is hidden if that machine has no space.
  Ctrl-click (Cmd-click on macOS) a live terminal address in terminal text to
  peek at it. Bare addresses refer to the machine of the terminal showing them;
  use `machine/address` for another machine. Names and non-live addresses aren't links.
- **Agent navigation order** belongs to the mods. A mod displaying agents calls
  `setAgentOrder(list.map(a => a.address))` on render so `agent.next`,
  `agent.prev` and `agent.select {index}` (1 = first) use that order. Quoterm
  keeps the last published order until the next call or app restart,
  skips agents that are gone, and appends unlisted agents in model order.

## Layouts: `layouts/<name>.json`

Each file is one whole window. `layout.switch` (`ctrl-shift-l`) cycles
through them, `layout.switch {name}` picks one; `shared("layout")` is the
shown one's name. Quoterm ships `main` ("Quoterm": the bots, spaces by machine and the
agents list on the left, `bots`, `workspace-chrome`; tabs as pills with a + menu
that starts a terminal or any installed agent, `new-menu`; panes as cards
with a header; Files and Changes panels on the right, `files` and
`changes`, opened from the tab bar and remembered per space (a button per
child of the panel's stack the layout shows: the welcome picks Files and
Changes, shared `"workspace.panels"`; Bots and Office show theirs while
Settings puts them there); a status bar,
`workspace-status`), and as examples `terminals` ("Terminals": tabs in
the title bar, panes as cards, a space picker) and `win98`
("Quoterm 98": a whole desktop in one mod, `win98`). Add a layout by
writing a new file. The Files panel supports Windows folder paths with spaces,
parentheses and apostrophes, and preserves Unicode file and folder names
(including Chinese). Directory links expand as folders; their contents load
only when expanded.

**Quoterm's own layouts and mods are read-only.** They are replaced whole
on every start. Use settings.json for look (fonts, sizes, theme, colors,
sounds), where the layout leaves them unset. Quoterm (main) has no look of
its own, so your settings decide it; Quoterm 98 and Terminals bring their own
look. The theme picker overrides any layout. To change a shipped layout's
look beyond that, or its structure/code, clone it and edit the clone:

```sh
herdr-app do layout.clone '{"name":"main","as":"my-layout"}'
herdr-app do mod.clone '{"name":"files","as":"my-files"}'
```

The default clone name is `<name>-copy`; an existing name is refused.
`layout.clone` switches to the clone. In the palette: Duplicate layout
or Duplicate mod. Clones are yours and never updated. They record
`cloned_from: {name, version}` and copy the layout and its clicks as-is,
including its look. A cloned layout keeps its mod references:
clone a mod too and point your layout's `content.mod` to it to change code.
Mod clones rewrite their own `mods/<name>/` asset paths and self-opening
overlay names to the new name.

If you edit a shipped file anyway, the next start moves it to
`<name>-edited` (a mod folder or layout JSON; a number is added if taken),
copies its layout clicks, restores Quoterm's version and shows a toast.
No-longer-shipped things go if
untouched, otherwise they stay.

Clicks (sizes, shown/hidden, stack child, floating spots, theme picks,
background, text size, pane header height and border/focus look) live
in `layouts/.state/` and survive restarts. Don't edit those files.
A deliberate layout-file edit beats a click on that field.
`layout.reset {name}` resets a shipped layout and its clicks, keeping its
previous file aside as `<name>.json.old-<time>`.

A layout is a tree of nodes. Four types:

- `block`: shows content. `"content"` is `{ "mod": "<folder>", "props": {...} }`,
  `{ "terminal": "t7" }`, `{ "tab": "active" }` (the shown tab's
  terminals as it arranges them), or `{ "agent": "focused" }`. An agent block
  shows one terminal at full size. It shows the agent chosen by `agent.focus`,
  `agent.select`, `agent.next` or `agent.prev`. Otherwise it shows the focused
  pane's agent or the first agent in navigation order.
- `row` / `column`: children side by side / stacked.
- `stack`: shows one child (`"active": "<child id>"`), with an optional
  `"header"` (a mod that draws tabs, or `"tabs"` for a plain built-in strip).

Properties any node can have:
- `id` (unique; commands use it), `size`: `{ "px": 240 }` or `{ "weight": 2 }`
  (shares of what fixed siblings leave), `min` / `max` (px), `hidden`.
- Paint: `background` (a color; `{ "gradient": ["#2a6cbd", "#0b2a57"], "angle": 165 }`;
  or `{ "image": "backgrounds/sky.jpg", "fit": "cover" | "contain" }`, a path in
  the home folder), `border` (`{ "width": 1, "color": "border" }`), `radius`,
  `shadow` (`"sm" | "md" | "lg"`), `focus` (`{ "border": {...} }` when the
  focused pane is inside).
- `padding`: space inside the node's edge, px: `16` or `[vertical, horizontal]`.
- row/column: `gap` (px between children), `divider` (`{ "width": 1, "color": "border" }`),
  `resizable` (default true: drag the boundary). This applies to that row/column only.
  On a resizable boundary, the divider's optional `hover` color shows while the pointer
  is over it and `active` while dragging (default: `hover`), e.g.
  `{ "width": 1, "color": "#00000000", "hover": "accent" }` shows a line only then.
- `movable` (default true): panes can be dragged by the app's top-center grip within a split tab.
  Unlike `resizable`, it inherits: the nearest explicit ancestor wins, through the
  tab tree and then the layout's tab block and its ancestors. Root `"movable": false`
  opts the layout out. Composition terminal blocks aren't tab panes and never drag.
  Center drop swaps panes; an edge drop places beside it. Escape or dropping outside
  another pane cancels. Zoomed tabs and one-pane tabs don't drag. The grip appears
  on top-edge hover, regardless of the header's position or presence. Only the grip
  starts dragging; header mods don't need drag handlers. `panes()` exposes `movable`.
- `floating`: blocks over this node (below).
- `window_drag: true`: dragging the node moves the window, a double-click
  maximizes it. A mod's own control inside opts out by stopping the press:
  `.on_mouse_down("left", (_e, cx) => cx.stop_propagation())`.
- Root only: `"titlebar": "none"` hides the system title bar so the layout
  draws its own (a bar mod in a `window_drag` block). macOS keeps its window
  buttons over the layout at `"traffic_lights": [x, y]` (px); leave them
  room. Where the system draws no buttons (`window().buttons`, Linux and
  Windows), the bar draws them with `window.minimize`, `window.maximize`, `window.close`.
  Windows' shipped tab bar and system strip use vector window icons, with a
  restore icon when maximized, rather than font glyphs.
- Root only: `"window_blur": true` blurs what's behind the window where the
  system can (macOS, Windows, some Wayland compositors). Colors with alpha
  then show the desktop through frosted glass: make `background` and
  `canvas` transparent and give the sidebar a translucent `chrome`
  (`"#0b102466"`). Nodes with solid colors stay solid.
- Root only: `"preview": "layouts/<name>.svg"` (or png): the picture the
  settings screen shows for this layout. Draw one when you make a layout;
  without it the person sees a plain frame. New layouts and `themes/*.json`
  show up in settings by themselves.
- Root only: `"splash": false` for a layout that draws its own start: the
  Quoterm mark doesn't animate over it (`startup_animation`).
- Root only: `"terminal_menu": "my-menu"` chooses the mod for terminal
  right-clicks (including Shift+right-click). Omit it for the shipped `menu`;
  an unknown mod logs a warning and falls back to `menu`. Clone a shipped
  layout before changing this field. Other menus are unchanged.
- Root only: `"link_handlers": ["my-browser", "my-viewer"]` chooses which mods
  handle Ctrl-clicks (Cmd-clicks on macOS) in terminals, in order. Clone a
  shipped layout before adding link handlers.
- Root only: `"toast": "my-toast"` chooses the mod that shows notifications
  (Quoterm's own and every `notify()`), in place of the shipped `toast`; an
  unknown mod logs a warning and falls back to `toast`. It gets the same
  `props()`: `{title, body, level, icon, action, timeout, overlay}` (`timeout`
  is optional). A mod that hands them to the system instead
  (`exec("notify-send", ...)`) closes itself at once
  with `closeOverlay(props().overlay)`.
- Colors are theme names (`border`, `accent`, `surface`, ...) or `#rrggbb[aa]`.

A personal terminal menu replaces the whole menu; it doesn't merge items.
Create `mods/my-menu/main.js` and `mod.json` (e.g.
`{"place":"none","overlay":{"width":280,"height":100}}`), then set the layout root's
`"terminal_menu": "my-menu"`. It opens as a pointer popup, default 220×260 px;
its `mod.json` overlay width/height override those defaults. It gets
`props()` = `{tab: "pane", target: {pane, terminal}, overlay}`. Always use
`target.terminal` or `target.pane` in actions, not the focused terminal:
right-clicking a different terminal must act on the one clicked. A terminal
shown outside a tab (a layout terminal block, a window) has no pane:
`target.pane` is its block's id, not in `panes()`, so leave out pane items
there, as the shipped menu does. For example:

```js
import { View, div } from "gpui-kit";
import { props, run, closeOverlay } from "herdr";
export default class MyMenu extends View {
  render() {
    return div().id("split-target").child("Split this pane").on_click(() => {
      const {target, overlay} = props();
      closeOverlay(overlay);
      run("pane.split", {pane: target.pane, direction: "right"});
    });
  }
}
```

### The look: on the layout, cascading

A layout's own look wins; settings.json fills what it leaves unset.
The theme picker overrides both. These go
on any node, and the nearest node up the tree wins, so the root sets the
layout's look and a block can differ:

```json
{ "id": "root", "type": "row", "theme": "graphite", "colors": { "accent": "#a7b4c6" },
  "font": "Geist Mono", "font_size": 15, "ui_font": "Geist",
  "terminal_padding": [10, 6], "terminal_opacity": 1, ... }
```

- `theme`: `graphite`, `ink`, `moss` (dark), `paper` (light), or the name
  of a file in `themes/`; or one for each appearance:
  `"theme": { "light": "paper", "dark": "graphite" }` follows the system's
  light or dark mode (or the person's `appearance`). `app.theme {name}`
  sets the half of the name's lightness. A layout without a theme shows
  settings.json's theme, else graphite or paper. `colors` overrides any theme color by name (see
  `theme()` below), for terminals and panels alike: overrides apply in
  both appearances, so name theme colors (`chrome`, `canvas`) rather than
  writing hex when a layout should work light and dark.
- `themes/<name>.json`: `{ "background", "foreground", "selection",
  "cursor"?, "ansi": [16 colors], "colors"?: {...} }`, all `#rrggbb`; panel
  colors are derived from these, `colors` overrides them. Quoterm ships
  `atom-one-dark`. The original unedited Atom One Dark and Win98 theme files
  are upgraded to readable terminal colors; edited theme files are kept.
  A theme named like a layout (`themes/win98.json`) is
  that layout's own: Settings offers it only there.
- `terminal_line_height`: row height multiplier (default 1, clamped to 0.8..2).
  Text stays centred; joining characters, cursors and images follow the rows.
- `terminal_cell_width`: column width multiplier (default 1, clamped to 0.8..2),
  like Ghostty's `adjust-cell-width` as a percentage (`-5%` is 0.95). Glyphs
  are placed in their cells as Ghostty places them.
- `terminal_padding`: space around the terminal grid, in pixels at zoom 1.
  In tab panes with a square frame, full-screen programs on the alternate
  screen fill the padding with the terminal's default background unless one
  single color covers at least 80% of the visible cells. That color stays
  while it covers at least 70% of the visible cells or 80% of the perimeter.
  A different color reaches the padding where it runs for four or more
  consecutive cells along the edge or straight inward from it. A short colored
  accent inside that band or at its end leaves the band continuous.
  A terminal also displayed in an agent block keeps its existing padding colors.
- `terminal_scroll_speed`: wheel and trackpad multiplier (default 1, clamped
  to 0.1..5), including mouse reports to programs. Small moves accumulate.
- `font` / `font_size`: the terminals', the Files preview's and the Changes
  diff's (px at zoom 1); `ui_font`: the mods' (their text sizes are their own,
  in px, and follow zoom). Optional: without them a layout uses settings.json's,
  else Quoterm's (JetBrains Mono 14, Geist).
  Quoterm (main) leaves these unset; Terminals sets text size 15, and Quoterm 98
  brings its own fonts.
  JetBrains Mono, Geist Mono and Geist ship with Quoterm; any installed font
  works (a terminal font the machine lacks falls back to JetBrains Mono).
  A layout brings its own fonts: `.ttf`/`.otf` files in a mod's `fonts/`
  folder (or the home's `fonts/`) load at start and on the next look change,
  so a layout and its mod folder travel together (Quoterm 98's do: its pixel
  fonts are in `mods/win98/fonts/`).
- `font_weight` (100..900): the terminals' text weight. Default 500
  (Medium); 400 is Regular, 300 Light, using the family's nearest face.
- `font_weight_bold` (100..900): bold terminal weight (default 700), using the nearest face.
- `pane_scrollbars` in settings.json (default `true`): show terminal scrollback
  with a slim thumb and track. Drag the thumb or click the track to jump there.
  With little or no terminal padding, the hit lane overlays the last 8px;
  terminal columns do not change. Hidden in alternate-screen programs.
- `terminal_opacity` (0..1): below 1, the background behind a terminal
  (a pane frame's, the layout's gradient) shows through its text.
- Switching layouts switches the look. The theme menu changes the shown
  layout's root `theme`.
- Today only the root's look applies; a block's own look is coming.

### Pane frames

The tab block says how each pane of the shown tab is wrapped:

```json
{ "tab": "active",
  "pane": { "gap": 6, "radius": 6, "background": "surface",
            "border": { "width": 1, "color": "border" }, "focus": { "width": 1, "color": "accent" },
            "header": { "content": { "mod": "pane" }, "height": 30, "position": "top", "reveal": "always" },
            "lone": false } }
```

- The look applies to every pane; `focus` replaces the border while the
  pane has the keyboard; `gap` is the space between panes.
- `veil`: 0 to 1 (`"veil": 0.4`). Panes other than the tab's selected one
  fade by that much: the terminal's background colour (the theme's
  `background`, ignoring its alpha) is drawn over them at that opacity, so
  their text fades and the look follows the theme. With `terminal_opacity`
  below 1 it also covers what shows through the terminal. A dialog or input
  taking the keyboard doesn't veil the selected pane, and a zoomed tab isn't
  veiled. Clicks go through it.
- `header`: a mod drawn on each pane, one copy per pane, with
  `props().pane` and `props().terminal`. It reads its live facts from
  `panes()` (title, folder, branch, agent status, focused, zoomed, scroll)
  and its buttons run pane commands with that pane (`pane.split`, `pane.zoom`,
  `pane.close`). `scroll` is `{ total, offset, len, from_bottom }` for a
  terminal pane's history viewport (`from_bottom` is 0 at the end; `scroll`
  is null on the alternate screen). Reads get current numbers. Mods refresh
  only on transitions between the end, history, and the alternate screen;
  scrolling and output within one of those states do not refresh them just
  because the numbers changed. Set `"program_background": true` on a header to
  paint the program's resolved solid background under the mod in a square
  tab pane on the alternate screen. The mod can choose contrasting text with
  `panes().find(p => p.pane === props().pane)?.program_background`, a live
  `#rrggbb` color including the pane's veil. It is null when the header did
  not opt in or the pane uses its usual fill. The header uses a program-set
  default color only when default-background cells are the color that covers
  the screen under the `terminal_padding` rule and the terminal is opaque.
  On a mixed screen where no color wins, `program_background` is null.
  Keep an opted-in header mod's content inside its header row.
  The mod's own background still draws over the app's fill. `position`: `top` or
  `bottom`; `reveal: "hover"` shows it only while the pointer is on the pane,
  drawn over the terminal so the terminal never resizes. The shipped `pane`
  mod keeps its divider on the terminal-facing edge and reads the frame
  position from `layout()`.
- `lone: true` frames a tab's only pane too (default: only when split).
  Set `"focus_lone": false` in the pane frame to keep the regular border
  when the tab has one pane or a pane is zoomed. The header and the rest
  of the frame still show. By default the focus line shows whenever a
  framed pane has the keyboard.
- Each layout has its own, so one can stay bare while another makes
  every pane a card.

### Floating blocks

```json
"floating": [ { "id": "board", "content": { "mod": "board" }, "edge": "left", "align": "center", "peek": 52 } ]
```

A floating block sits over its node, `edge` (`top`, `right`, `bottom`,
`left`) and `align` along it (`start`, `center`, `end`), 12 px in. It sizes
to its content (render nothing to hide it). People drag it anywhere; on
release it springs to the nearest edge and third, and Quoterm saves the new
spot. Clicks and hovers on it never reach what's underneath.

`peek` (side edges only) makes it a drawer: only that many px next to the
edge show until it's hovered, then the rest slides out; it slides back a
moment after the pointer leaves. The mod draws one full layout and never
changes it on hover (that's what keeps it smooth): put what should peek
(status, icons) on the edge side of each row.

Quoterm draws the frame around a floating mod (theme background, border,
rounded corners, shadow; accent border while dragged), like a dialog's,
with 5 px above and below. The mod draws only its content, no panel: on a
side, rows can run edge to edge. It reads `placement()`:
`{ edge, align, vertical, hovered, dragging }`. Lay out vertically when
`vertical` (left/right edges), horizontally otherwise; on the right edge,
mirror rows so their edge side is on the right.

The default window:

```json
{ "id": "root", "type": "row", "divider": { "width": 1, "color": "border" },
  "children": [
    { "id": "sidebar", "type": "column", "size": { "px": 240 }, "min": 40, "max": 480,
      "divider": { "width": 1, "color": "border" },
      "children": [
        { "id": "spaces", "type": "block", "content": { "mod": "spaces" } },
        { "id": "agents", "type": "block", "content": { "mod": "agents" } } ] },
    { "id": "work", "type": "column",
      "children": [
        { "id": "tabs", "type": "block", "size": { "px": 30 }, "content": { "mod": "tabs" } },
        { "id": "main", "type": "block", "content": { "tab": "active",
          "pane": { "gap": 6, "radius": 6, "border": { "width": 1, "color": "border" },
                    "focus": { "width": 1, "color": "accent" } } } } ] } ] }
```

Sidebar on the right: swap the two children of `root`. No sidebar: set
`"hidden": true` on `sidebar` (the user can toggle it: `ctrl-shift-b`).
Narrower than 160px, the sidebar mods draw a compact rail; folding resizes
`sidebar` to 44 (76 on macOS, room for the traffic lights). On macOS,
the tabs also leave room for the window buttons when the sidebar is narrower.

### Layouts and mods other people made

People share layouts at herdr.dev/layouts and mods at herdr.dev/mods. Each
is a folder laid out like this home: a layout has `layouts/<name>.json` and
the `mods/<name>/` it needs; a mod is a piece for the person's own window,
so it has only `mods/<name>/` and maybe a `keys.json` with the keys it
expects. Both have a `RECIPE.md` (the brief to build it from scratch) and a
`preview.png`. The files are one build of the recipe. Asked to add one
(`herdr.dev/layouts/<owner>/<name>`, `herdr.dev/mods/<owner>/<name>`, or a
folder on GitHub):

1. Read the recipe and every file before writing anything. Before adding,
   tell the person if a mod reaches the network, runs programs (`exec`,
   `qc`) or reads files outside its own folder.
2. Copy the layout file to `layouts/` and each mod folder to `mods/`. Leave
   the recipe and preview out. Never overwrite: if a name is taken (yours
   or Quoterm's), rename the new one: its file or folder, the `mod` names in
   the layout, and the mod's own `mods/<name>/` paths.
3. Fit it to this setup only where its assumptions don't hold (a missing
   program, a name clash) or the person asks. If the files don't work on
   this version, or the person wants it different, build it from the
   recipe instead.
4. A mod's `keys.json`: merge it into the person's. Add its sections and
   keys, and ask before replacing a key they already use.
5. `herdr-app check` each mod; for a layout, then `layout.switch {name}`.
   The person's own layout stays as it was; `ctrl-shift-l` switches back,
   and deleting the files removes it.

To share one: put that folder in a public GitHub repo (one folder each if
there are several), write its `RECIPE.md`, save a screenshot of it as
`preview.png` and add the repo topic `herdr-layout` for a layout or
`herdr-mod` for a mod. It shows up at herdr.dev/layouts or herdr.dev/mods
within the hour.

A `RECIPE.md` is a brief: another agent with an empty folder builds the
layout or mod from it. Write it from the real files, in this order:

1. `# Name`, one paragraph of what the person sees, `![Name](preview.png)`.
2. **What you see:** the regions top to bottom or left to right, their
   sizes, colors and type; what each one shows.
3. **How it behaves:** every agent status (working, blocked, done, idle)
   and how it looks; what clicks, keys and hovers do; what moves.
4. **Built from:** the layout's node tree and blocks, each mod and its
   `props` roles, the shipped mods it uses, the `herdr` functions and
   commands it calls, any programs it runs, its art.
5. **Watch out:** what tripped the build up and what a fresh build would
   get wrong; limits (sizes, counts); controls that do nothing yet; what
   it assumes about the setup.
6. **Done when:** checks that prove a build works, each one something the
   build really does.

The person and what they see come first; code only in Built from and
Watch out. Exact over vague (`#ab7748`, 29px, `agent.focus`), and nothing
the build doesn't do.

## Keys: `keys.json`

On upgrade, an untouched keys file from an earlier release gets the current
shortcuts. Any edit, even whitespace, keeps the entire file as yours; new default
shortcuts must then be added by hand.

```json
{
  "global":   { "ctrl-shift-t": "tab.new", "ctrl-shift-o": "pane.split:right", "alt-1": "space.select:1" },
  "terminal": { "ctrl-shift-c": "terminal.copy", "ctrl-left": "send:\u001bb", "ctrl-1": "terminal" },
  "layout:terminals": { "ctrl-shift-pagedown": "space.next", "ctrl-shift-pageup": "space.prev" },
  "mod:editor": { "ctrl-s": "editor.save" }
}
```

- Sections: `global`, `layout:<name>` (while `layouts/<name>.json` shows),
  `terminal` (a terminal has focus), `mod:<name>`. The more specific section
  wins: `layout:terminals` over `global`, `terminal` over both.
- An action is a command (`name`, or `name:value`: the value fills the
  command's first argument), `send:<text>` (types into the terminal),
  `<mod>.<command>` (delivered to that mod's `nextCommand()`), or `terminal`
  (the program gets the key).
- Named, typed command arguments use an object instead of a string:
  `"ctrl-shift-r": {"command": "layout.resize", "args": {"id": "sidebar", "px": 240}}`.
  `command` names an app command; `args` is an object (optional, defaults to `{}`).
  It can pass several arguments, numbers, booleans, arrays or nested objects.
  String actions keep their literal first-argument shorthand, including numeric
  indexes. `agent.select:2` selects the second agent in navigation order.
  `space.new:{work}` names a space `{work}`, and `space.new:{}` names it `{}`.
  Invalid binding objects or rejected arguments show an error toast when pressed;
  the key does not go to the terminal program.
- Plain ctrl+letters go to the program unless bound. Programs rely on
  ctrl+c, ctrl+d, ctrl+l, ctrl+r, ctrl+w, ctrl+a, ctrl+e, ctrl+u, ctrl+k,
  ctrl+z and ctrl+[ (Escape); ctrl+alt is AltGr on Windows; option+digits
  and letters type characters on many Mac keyboards (`[`, `@`). Don't pick
  these on your own. If the person asks for one, bind it and tell them what
  it takes from typing.
- Windows AltGr and dead-key compositions type text in terminals. macOS
  dead keys compose accents through native text input; Option keeps its
  keyboard-layout characters rather than acting as Alt.
- On macOS, shifted punctuation shortcuts accept both spellings from the
  current layout: `cmd-shift-]` and `cmd-}` match the same US-layout keypress.
  Existing `keys.json` files don't need to change.
- The macOS menu bar runs the same commands and shows the key that keys.json
  binds to each (string actions only). Rebinding updates the menus live.
- Terminal keys honor the program's negotiated Kitty mode, including on Windows.
- Windows terminal Escape stays separate from the following key.
- Search: `ctrl-shift-f` (Cmd-F on macOS) opens a find bar inside the focused terminal;
  Enter/Shift-Enter moves through matches and Escape closes it while the find field
  has focus. Clicking the terminal puts typing, including Escape, back in the program;
  the bar and its matches stay.
  Each terminal keeps its own query, and reopening selects it so typing replaces it. Search covers the screen and scrollback without replacing text selection.

## Commands

The one way to change anything; keys, mods (`run(name, args)`), menus and
you use the same list. `herdr-app commands` prints every one with its arguments
(which are required) and what it does. Unknown argument names are errors and list
valid names; they never fall back to the current target. For example, closing a
space uses `herdr-app do space.close --id <id> --confirmed true`, not `--space`.
Target IDs (`id`, `pane`, `space`, `terminal`) must be strings. Other non-null
types are rejected before a current-target default applies; null means omitted.
The main ones:

- Spaces: `space.new {name?, folder?, tab?, argv?, task?, machine?, focus?}`
  (machine: another machine from `qc machine ls`; omitted: the focused space's
  machine for keys and clicks, this computer for scripts; `""`: this computer.
  The space lives there, its tabs and splits stay there, and `spaces()` gives
  each space's `machine`, null here. Without folder, its terminals start in
  the focused terminal's folder when that terminal is on the same machine,
  else in that machine's home),
  `space.close {id?, confirmed?}`, `space.rename {id?, name}` ("": Quoterm's name again),
  `space.move {id, index}`, `space.select {index | id}`, `space.next`, `space.prev`.
  With no `argv`, the target core chooses that machine's default shell (PowerShell 7 when available on Windows).
- Tabs: `tab.new {name?, space?, folder?, argv?, task?, focus?}` (argv: an
  agent to run, task: its first message). Agents run in your interactive
  shell (including fish), which stays open after the agent exits. A terminal
  that exits with a nonzero code within two seconds of launch shows an error
  toast with its exit code and last output lines. Or `tab.new {name?, space?, mod,
  props?, focus?}` for a tab whose only pane is a mod (a file, a board; split a shell
  in beside it like any tab), `tab.close {id?, confirmed?}` (closing the last tab
  closes its space and asks first unless confirmed),
  `tab.rename {id?, name}` ("": its number again), `tab.move {id?, index | by}` (by: places left (-) or right (+), skipping settled tabs as `tab.next` does, wrapping),
  `tab.select {index | id}`, `tab.next`, `tab.prev`,
  `tab.settle {id?}`, `tab.unsettle {id?}` (index, next and prev
  skip settled tabs).
- New spaces and tabs are shown at once. `focus: false` on `space.new` or
  `tab.new` keeps the shown space and the target space's selected tab (with no
  space shown, the new space is shown), for work the person looks at later;
  such tabs go last in their space, in the order made. `focus` is a boolean.
- Panes: `pane.split {direction: "right" | "down", pane?, argv? | mod?, props?}` (a new
  terminal, or a mod pane), `pane.close {pane?}`,
  `pane.zoom {pane?}`, `pane.focus {pane | terminal}`, `pane.go {direction}`,
  `pane.swap {pane?, direction | target}`, `pane.rename {pane?, name}` ("": unnamed
  again; `panes()[i].name`, kept with its tab), `pane.resize {direction, pane?, px?}` (moves
  the nearest border along that axis by px, default 40, as a drag would; a keyboard
  resize mode is a mod that runs it on h/j/k/l).
  `pane.zoom` also makes the pane its tab's focused one (the tab isn't
  selected); on the zoomed pane it unzooms and focus stays. A tab with one
  pane doesn't zoom, and a zoom ends when its tab is back to one pane.
  `pane.go` prefers the most recently focused pane along the nearest edge in that
  direction; unvisited panes fall back to overlap, then top/left layout order.
  `pane.go` also reaches visible mods whose `mod.json` says `"focusable": true`, and
  starts from that mod while it holds the keyboard.
  `pane.swap {direction}` uses geometry only. Focus history lasts until the window closes.
  `pane.swap {target}` trades the places of `pane` (default: the focused one) and
  `target`, another pane of the same tab; give `direction` or `target`, not both.
  A swap moves panes, not focus: the focused pane stays focused in its new place.
  `pane.focus {terminal}` prefers the first visible layout terminal block showing that
  address, then its model pane. Clicking a terminal block focuses it too.
  While a layout terminal block is focused, implicit split/close/zoom/go/swap and
  `terminal.show` fail, as do `terminal.open`/`terminal.keep` with place right/down.
  They never act on the terminal's source pane. An explicit `pane` still targets that
  model pane; composition edits belong to the mod (edit its layout instead).
  Closing panes, tabs or spaces ends the terminals in them. Core ends dependent
  children and keeps children started with `--outlive-parent` running.
  On cores older than 0.1.13, Quoterm ends hidden children too, stopping at
  children with a pane or `herdr.space` label.
- Terminals: `terminal.open {argv?, folder?, place?, name?}` (`folder` sets the
  starting directory for tabs and right/down splits, with or without `argv`),
  `terminal.kill {terminal}` (ends the sub-agent tree, stopping at children with a
  pane or `herdr.space` label; core still applies parent-lifetime rules),
  `terminal.keep {terminal, place?}`, `terminal.park {terminal}`,
  `terminal.peek {terminal}` (peek over the tab, with keep-as-tab and close),
  `terminal.show {terminal?, pane?}`, `terminal.search` (screen and scrollback;
  find bar state stays with that terminal), `terminal.select_all {terminal?}` (selects the whole
  screen and scrollback for copying; only the alternate screen in vim and similar apps;
  Cmd+A on macOS, no default on Linux/Windows), `terminal.copy`, `terminal.paste` (copied
  files, such as Finder's or a clipboard manager's image, as if dropped; an image
  alone as `terminal.paste_image` pastes it), `terminal.paste_image` (Ctrl+V: an
  image, into a terminal on another machine: copied there, its path pasted; on
  Windows, clipboard text is pasted; otherwise Ctrl+V goes to the program, which
  reads the clipboard itself). TIFF and BMP clipboard
  images are converted to PNG before sending,
  `terminal.send_key {keys, terminal?}` (one key in keys.json syntax, defaulting to
  the focused terminal; requires an attached view and uses the terminal's current
  keyboard mode and typing connection),
  `terminal.right_click {to: "program" | "menu", terminal?}` (where right-clicks go
  when the program takes the mouse; kept as its label `herdr.right-click=program`;
  Shift+right-click is always Quoterm's menu),
  `terminal.scroll {lines | pages | to: "top" | "bottom", terminal?}` (moves Quoterm's view of the
  history, not the program: negative lines or pages go up, toward history; pages may be
  fractional, one page is the terminal's rows; on the alternate screen, such as vim or less,
  there is no history, so nothing moves),
  `terminal.select {terminal?, at?: {row, col} | "cursor", to?: {row, col}, mode?: "cell" | "word" | "line"}`
  replaces the selection, starting at the program's cursor by default.
  With `to`, the view follows the exact moving end. Line mode with `to` covers whole screen
  rows, including blank and soft-wrapped rows. Without `to`, word and line still act like
  double and triple click.
  `terminal.adjust_selection {terminal?, direction}` (left, right, up, down, page_up, page_down,
  home, end, line_start, line_end; moves the selection's end and follows it in the view;
  fails with no selection), `terminal.clear_selection {terminal?}`.
  These default to the focused terminal, like scroll, and add no default keys or copy mode.
  `terminal.copy` copies the focused terminal's selection. `terminals()` and `focused()` expose
  `selection: {start: {row, col}, end: {row, col}} | null` when the selection changes.
  Start at the cursor with `terminal.select`; use `selection.end` as a copy-mode cursor.
  Cells are zero-based; rows count from the oldest retained history through the active screen,
  so output doesn't move an existing position unless history is pruned or reflowed.
  Selection endpoints are inclusive: start is the anchor, end is the moving end, even when reversed.
  Selection is null when absent or when no terminal view is attached.
  `terminal.pin {terminal, pinned}` (pins an agent to the top of the agent lists;
  kept on the terminal as `herdr.pinned`, so every Quoterm client shows it, and
  gone when the terminal ends; read it as `agents()` `pinned`). Copy, paste, paste-image and implicit
  right-click targeting follow keyboard focus, including peek and floating terminals;
  with no terminal holding keyboard focus, they use the focused pane or block.
  Dragging a text selection past the terminal's top or bottom scrolls while held;
  releasing stops it. Programs that track the mouse still get their mouse events
  (hold Shift to select text instead). A drag stays with the terminal where it
  started, including its release outside the pane; other panes don't receive it.
  Shift+click with a selection moves its end to the clicked cell, keeping its start.
  Terminals display Kitty graphics, including Unicode placeholder images used by
  programs such as yazi; partial images and scrolling follow the placeholder cells.
- Agents: `agent.next`, `agent.prev`, `agent.select {index}`, `agent.focus {terminal}`.
- Layout: `layout.switch {name?}`, `layout.toggle {id}`, `layout.show {id}`, `layout.hide {id}`,
  `layout.resize {id, px | weight}`, `layout.select {stack, child}`, `layout.set {layout}`
  (personal tree edits; on shipped layouts only click/look fields change),
  `layout.reset {name?}` (reset a shipped layout and its clicks),
  `layout.clone {name, as?}` (duplicate, then switch; default `<name>-copy`).
- App: `mod.clone {name, as?}` (duplicate; default `<name>-copy`), `mod.open {name}` (again: closes it), `overlay.close {id?}`, `app.help` (again: closes it), `app.palette` (again: closes it), `app.settings {section?}`
  (sections: `look`, `machines`, `alerts`, `updates`, `privacy`, `agents`, `accounts`, `bots`;
  Agents (Quoterm) sets the permission mode and the arguments agents and any command start with, see settings.json's `agents` and `commands`;
  Bots (Quoterm) turns the bots panel off or moves it, see Bots below; Machines lists, updates, renames and removes ssh machines; Accounts (Quoterm) shows the account Claude, Codex and agy are signed in to, its plan and every limit window from the `limits` mod's readings, and adds more Claude and Codex accounts (see Accounts below); settings edit the same files you do).
  `app.check_updates` (only a successful check reports Up to date; a failed check clears the checked time and can be retried), `app.update_core` (a newer core of this generation, terminals kept;
  never one a package manager owns), `app.welcome`, `app.whats_new`, `app.feedback {message?, from?}` (from `"person"` or `"agent"`; opens a review window, where the person can paste up to 3 screenshots; never sends until the person clicks Send), `app.reset`,
  `app.theme {name}`, `app.zoom_in`, `app.zoom_out`, `app.zoom_reset`,
  `app.update` (restart into a downloaded update).
  Add machine lists all named ssh-config hosts in a scrollable list. Machines
  that need a password, a new host key or the core installed show what to run
  in your own terminal; the picker updates once it is added. Other machines are
  added quietly. Update remote cores older than 0.1.13 from Settings → Machines so children started there end with their parent by default.
  If a Linux server reports that programs stop at logout, its
  added card warns that agents stop when you disconnect and offers the administrator's
  `sudo loginctl enable-linger -- <user>` command with Copy. A warning mark in
  Settings > Machines and the sidebar opens that card; it clears automatically
  after the administrator enables lingering. Older cores show no warning.
  Login guidance includes Copy. A machine that needs a login shows
  `qc machine login <name>` with Copy in Settings > Machines, its sidebar group,
  the welcome screen and the failed New space toast. If a remote machine was rebuilt
  or replaced and a different core answers there, its sidebar offers Connect:
  explicitly forget the old identity and pair again with the same name and target.
  Other unreachable machines don't offer this.
- Window: `window.minimize`, `window.maximize` (or back), `window.close`.
- macOS: `app.quit`, `app.hide`, `app.hide_others`, `app.show_all`.

When the user runs a command without a required name (a key, a click), Quoterm
asks them. **You never get a dialog**: pass every required argument, or the
command says what's missing.

From a shell:

```sh
herdr-app do tab.new --name "fix login" --argv '["claude"]' --task "look at the login bug"
herdr-app do pane.split:right
herdr-app ls          # spaces, their tabs and terminals (sub-agents under their parent)
herdr-app status      # what's on screen: layout, focus, overlays, zoom, errors from files and mods
herdr-app commands    # every command and its arguments
```

`herdr-app do` prints what the command made (`{ "space", "tab",
"terminal" }`, `{ "pane", "terminal" }`) or `{ "error": "..." }` and exits 1.

## The person: `settings.json`

What's about the user, never a look:

```json
{ "zoom": 1, "sounds": { "enabled": true } }
```

- `zoom` scales the whole app: terminals, mods, the layout's px sizes
  (0.5 to 3; the zoom keys change it). Write sizes as designed at zoom 1.
- `sounds`: `{ "enabled": true, "done": "<file>", "blocked": "<file>" }`.
  When an agent needs the person, or finishes while they aren't looking at
  it, Quoterm plays a sound and (unless they're looking) posts a toast that
  goes there when clicked. `done` / `blocked` replace the bundled MP3s
  (path absolute or relative to `~/.config/quoterm`). Changes apply live,
  including the Play buttons in Settings > Alerts.
- `core`: the core binary to use, when it isn't where Quoterm looks
  (PATH, the login shell's PATH, `~/.local/bin`, Homebrew, mise, Nix,
  cargo, and on macOS `~/.local/share/quoterm-core/current`, Quoterm Core.app).
  In each place `qc` comes first, then `herdr-core` and `hc` (a core from
  before the rename). A core found by an old name is run as the `qc` beside
  it when that is the same release. Read at start.
- `worktrees`: `{ "directory": "~/Developer/worktrees" }` sets where the shipped
  New worktree dialog creates checkouts: `<directory>/<repo>/<branch>` (branch
  slashes become dashes). Default: `~/.herdr/worktrees`. Use an absolute path or
  `~` / `~/...`; Windows paths work too. The setting lives in this app's
  settings.json; the path and `~` refer to the space's machine, including remote
  spaces. Read when New worktree opens; existing checkouts are not moved, and
  Open / Remove worktree still use Git's checkout list. No mod clones needed.
  The app does not read the TUI's config.toml; set its `[worktrees] directory`
  to the same place if both should create checkouts together.
- `agents` and `commands` (Quoterm; Settings → Agents): what the app adds to
  every program it starts from a command (`tab.new`, `space.new`,
  `pane.split`, `terminal.open` with `argv`: new tabs, the New menu,
  worktrees, `herdr-app do tab.new --argv`) and to the commands of bots set to
  Settings (their routines too). Read at each start, so a change applies to
  the next one; running agents keep theirs.

  ```json
  "agents": {
    "permissions": "full-access",
    "claude": { "permissions": "ask", "args": "--model sonnet", "env": { "DEBUG": "1" } }
  },
  "commands": { "gemini": "--yolo", "codex": "--search" }
  ```

  `agents.permissions` is every agent's mode: `own` (no flag: the agent's own
  config decides), `ask`, `accept-edits`, `auto`, `full-access` (no
  questions, no sandbox: YOLO). Absent: `full-access`. `agents.<key>` (a
  programs.json key: `claude`, `codex`, `antigravity` for `agy`, `pi`, ...;
  any agent people start) has the agent's own `permissions` (where it has
  modes), `args` (one line, words as sh splits them) and `env`. A name other
  programs use too (programs.json's `shared`: `agent`, `hermes`), or a key
  that isn't the agent's command (`cursor`, `antigravity`: editors' CLIs
  too; Cursor's command is `agent`, Antigravity's `agy`), gets nothing
  from `agents` when typed as any command; when the app starts the agent
  itself (the New menu passes `agent: "cursor"` to `tab.new`; the same
  `agent` on `space.new`, `pane.split`, `terminal.open` and `launchArgv`) it
  gets its agent's flags. Each mode's flags are programs.json's
  `permissions` (Claude: `--permission-mode manual|acceptEdits|auto`,
  `--dangerously-skip-permissions`; Codex: `-a on-request -s read-only`,
  `-a on-request -s workspace-write`,
  `--dangerously-bypass-approvals-and-sandbox`; agy: `--mode auto`,
  `--dangerously-skip-permissions`); a mode an agent has no flag for adds
  nothing. `commands.<name>`: arguments for that command (its file name, any
  program); leading `NAME=value` words are its environment. Flags go right
  after the program (`claude <added> <yours>`), environment through `env`
  in front (`env DEBUG=1 claude ...`, beside an account's
  `CLAUDE_CONFIG_DIR`). A command, or its `args` / `commands` from Settings,
  that names any permission flag of its agent (programs.json's
  `permission_flags` and its modes' flags: Claude `--permission-mode`,
  `--dangerously-skip-permissions`, `--allow-dangerously-skip-permissions`;
  Codex `-a`/`--ask-for-approval`, `-s`/`--sandbox`, `--yolo`, `--full-auto`,
  `--approve-for-me`, `--dangerously-bypass-approvals-and-sandbox`; agy
  `--mode`, `--yolo`, `--dangerously-skip-permissions`) gets no mode flags:
  `claude --permission-mode plan` stays as it is. A one-value option the
  command already gives wins over the same option from Settings (a bot's
  `-m o3` over `args: "-m gpt-5"`, in either spelling: programs.json's
  `flag_aliases` says `-m` is `--model`); repeatable ones (`--add-dir`,
  `--mcp-config`, `-e`) are added beside it, and `-c`/`--config key=value`
  from Settings is left out only when the command sets that key (a Codex
  bot's `-c model_reasoning_effort=high` beats Settings' for that key;
  Settings' `-c foo=1` is still added). A mod gets the same with `launchArgv(argv, {
  permissions? })`, and `launchPermissions(argv, { permissions? })` swaps
  only an argv's permission flags. `qc run claude` from any terminal gets
  the same: Quoterm writes them to `~/.config/quoterm-core/launch.json`
  whenever settings.json changes, and the core (0.1.22-qt.8 or newer) adds
  them to a program `qc run` starts here (not to a quoted shell line, a
  template or `--on`). What you type in a shell runs as typed: Quoterm
  doesn't change your shell.

  Last, every agent Quoterm or its core starts here gets its **qc skill**, so
  it knows `qc` (start, message, wait for and read other agents; send mail)
  from its first turn without being told; an agent started anywhere else
  (Terminal, another app) doesn't, and nothing goes into the agent's own
  config (`~/.claude`, `~/.codex`, `~/.agents`). Quoterm writes the kit to
  `qc-skill/` here on each start, and the manual itself is always the
  installed `qc --skill`. Claude Code: `CLAUDE_CODE_PLUGIN_DIRS=<here>/qc-skill/claude`,
  a plugin whose `qc` skill inlines `qc --skill` when Claude loads it; every
  terminal Quoterm starts on this machine has the variable, so a `claude`
  typed in its shell gets it too. Codex: `-c developer_instructions=...`, a
  pointer to `qc --skill` (left out when the command sets that key). agy:
  `--add-dir <here>/qc-skill/agy` (its `.agents/skills/qc`), only once
  `agy --help` shows `--add-dir`; an older agy starts as before. A command
  whose `env` prefix sets the same variable keeps its own value. Bots get it
  in their command (`launchSkill(argv, { agent? })` adds just the skill;
  `launchArgv` includes it). Not on another machine (`--on`, a remote
  space). To leave an agent without it, set its `"skill": ""` in
  programs.json.
- `terminal_line_height` (default 1, 0.8..2), `terminal_cell_width`
  (default 1, 0.8..2) and `terminal_scroll_speed` (default 1, 0.1..5):
  terminal row height, column width and wheel/trackpad speed, used where the
  layout leaves them unset.
- `font`, `font_size`, `font_weight`, `font_weight_bold`, `ui_font`: used where
  the layout doesn't set its own. Quoterm (main) leaves these unset. Bigger panels: `zoom`.
- `font_ligatures`: programming ligatures are off by default; set `true` to
  enable them in terminal fonts such as JetBrains Mono and Fira Code. The cursor
  and background changes (including selections) break ligatures so individual cells stay clear.
- `theme`: a theme name or `{light, dark}`; used where the layout sets none.
  The theme picker overrides any layout and stays on that layout.
- `colors`: theme color overrides (`{"accent":"#ff8800"}`), with the same
  precedence as fonts.
- `appearance`: `"light"` or `"dark"` always; absent, the system's. A layout
  with a light and a dark theme shows the matching one.
- Updates: Quoterm has no release feed of its own yet, so the app does not
  update itself: a newer Quoterm is installed by hand, and Settings → Updates
  says so (`updates().app.manual`). The core still updates as below.
  Quoterm's core (`qc`, q0tik/quoterm-core, a fork of Herdr's herdr-core,
  versions like `0.1.22-qt.7`) comes from its releases: installs, updates and
  installs on other machines. `app.update_core` also moves Herdr's own
  herdr-core, and Quoterm's cores from before the rename (`hc`), to it: the
  same update that keeps terminals running; after it the app runs `qc`. With a
  feed, an installed app downloads updates by itself and offers Restart and
  What changed. If the app crashes or is killed with a verified newer update
  waiting, the next launch installs it before opening a window. The first
  start after an app update also updates the core
  to the latest release of the same generation, keeping terminals running.
  Package-managed cores stay with their package manager; Settings shows available releases.
  A core update error can be dismissed with its × or `overlay.close {id:"core-update-error"}`
  until the error changes or the update recovers.
  Settings → Updates keeps app and core actions together;
  its What's new button opens the waiting update's release range, or this
  version's notes, in the What's new window. Reading never clears the waiting-update dot.
  Rare spotlight releases open What’s new after restart, once; otherwise a
  quiet Updated pill lasts for that launch. A build from source never updates.
  Curated notes come from the bundled root `CHANGELOG.md`; remote notes and
  media are optional. `update-notes.json` records the last successful app
  version and presented spotlights; `update-notes-cache.md` caches remote
  notes; `update-notes-media/` caches HTTPS images (including animated WebP clips),
  referenced below its item in the changelog as `![label](https://...)`.
  Each version uses `### New` with `- **Headline.** detail` highlights and
  `### Fixed` with short bullet items. Unsectioned bullets are plain items.
  Notes expose `items` with `headline`, `detail`, `fixed`, and cached `media`
  objects (`path`, pixel `width`, pixel `height`). Highlights use matching cards:
  edge-to-edge media at its original aspect ratio, then headline and detail.
  For local release-media previews only, launch with
  `HERDR_NOTES_MEDIA_DIR=/var/tmp/herdr-notes-media`: URLs under
  `https://media.herdr.dev/<version>/<scene>.webp` use that directory's
  `<version>/<scene>.webp` instead of downloading. Without the variable,
  media uses the normal HTTPS cache.
  Mods use `updates().notes` and `presentUpdateNotes([version])` only
  for spotlight entries actually shown expanded, not collapsed headlines.
  macOS releases require Apple Silicon; Intel Macs must build from source.
  Keep signed macOS bundles unchanged: don't edit their Info.plist or
  re-sign them. On launch, an installed macOS bundle creates or repairs its
  own `~/.local/bin/herdr-app` symlink, leaving personal files and other
  apps' links alone. Disk-image and translocated launches don't create it.
  Finder launches load the login shell's PATH, with the usual install
  folders as a fallback.
- `option_as_alt`: macOS only, `"auto"` (default), `"on"`, `"off"`, `"left"`, or `"right"`.
  Available in Settings → Keyboard.
  `"auto"` sends Option as Alt on US, US International, ABC and ABC-India;
  other layouts keep native Option text and dead keys. `"on"` enables terminal
  Alt shortcuts (including Option+E without composition); `"off"` keeps native
  Option input on every layout. `"left"` / `"right"` makes only that Option
  key act as Alt; the other types characters. Changes apply immediately, including layout
  switches. Linux and Windows are unchanged.
- `minimum_contrast`: terminal text contrast ratio, `1` (default) leaves
  program colors unchanged. Set it to `1.6` to enable the previous readability
  adjustment, or another number from `1` to `21`. Text below that ratio is
  replaced with near-white or near-black, whichever contrasts more with its
  background; this is a threshold, not a guaranteed resulting ratio.
  Box/block, Powerline and sprite glyph colors are never adjusted.
  Changes apply immediately, including text already on screen.
- `clipboard_write`: `false` blocks terminal programs from writing the local
  clipboard (default `true`, including remote terminals attached in this window).
  OSC 52 accepts base64 UTF-8 text up to 1 MiB: `c` writes the system clipboard,
  `p` writes Linux primary selection. `s` is ignored; cut buffers `0`–`7`
  are treated as the system clipboard.
  Clipboard reads (`?`) are never allowed.
- `copy_on_select`: copy a mouse selection to the clipboard on release (default
  `true`). Set `false` to leave the clipboard untouched while keeping the selection
  visible; `terminal.copy` (Cmd+C/Ctrl+Shift+C) still copies it. Where Linux
  supports PRIMARY, terminal selections set it independently of this setting
  and middle-click pastes it. On Wayland without PRIMARY support, middle-click
  pastes clipboard text. Middle-click pastes the clipboard on Windows and does
  nothing on macOS. Programs that capture the mouse still receive middle-clicks.
  Hold Shift while dragging in programs that capture the mouse.
- `startup_animation`: `false` turns off the Quoterm mark animating over a
  newly opened window (default `true`; Settings → Look). It lasts under half a
  second, never delays input, and is skipped when the system asks for reduced
  motion, when an open window is raised again, and on a layout that draws its
  own start: root `"splash": false` in the layout, or a mod it shows with
  `"splash": false` in its mod.json (Quoterm 98's boot screen does both).
  Welcome and What's New open after it.
- `pane_scrollbars`: `false` hides the scroll position thumb at a terminal
  pane's right edge (default `true`). It shows only when the pane has
  scrollback — never on the alternate screen (editors, pagers) — and
  drags to move through it.
- `telemetry`: `false` stops anonymous usage data and deletes what wasn't
  sent (on when absent; Settings → Privacy shows each report word for
  word, and `telemetry()` in mods). Once a day the app sends counts:
  version, OS, which known agents ran, how many spaces, tabs and
  terminals, which layouts, shipped mods and commands were used. Never
  terminal content, names of files, folders, spaces or the person's own
  mods; nothing from herdr-core. `DO_NOT_TRACK=1` or `HERDR_TELEMETRY=0`
  turns it off for one run. A build from source never sends.

## Programs: `programs.json`

Every pane, agent and terminal carries `program`: its name, icon and tile,
from one table, so every mod shows the same, and the app's own toasts
("Kiro finished") use the same names. An agent's own report wins;
else the program the terminal runs (an interpreter shows what it runs:
`node .../vite` is Vite, `npx vitest` is Vitest); shells are `shell`,
anything unlisted is `program` with a color of its own. The built-in table
has 124 programs (agents, editors, runtimes, tools, databases, infra);
`programs.json` here adds to it or changes entries field by field:

```json
{ "programs": {
    "lazygit": { "name": "Git", "tile": "#f05032" },
    "mytool": { "name": "My Tool", "icon": "my-icons/mytool.svg", "tint": true,
                "tile": "#334155", "color": "#ffffff", "match": ["mytool-dev"] } },
  "shells": ["xonsh"], "interpreters": ["pipx"] }
```

- `icon`: a path in the home folder. `tint: true` for a one-color glyph
  (drawn in `color` on a tile, or the text color), false for a picture.
- `match`: other process names (or agents' `app` names) for the entry.
- `run`: how to start it (`["agent"]` for Cursor), for agents people start
  from a menu: `knownAgents()` lists the entries with one, and whether this
  machine (or another) has them installed. For example, override
  `"claude": { "run": ["my-claude"] }` or add
  `"claude-alt": { "name": "Claude (alt)", "icon": "icons/claude.svg", "run": ["my-claude-alt"] }`
  inside `programs`. Use programs or shell functions, not aliases (the launcher
  does not expand them). On macOS both checks and the menu launcher load login profiles before
  running the agent and leaves an interactive login shell when it ends.
  Codex starts as `codex --no-daemon`: a shared Codex daemon would make later
  sessions use the first terminal's identity and stop with it.
  An explicit key still wins over another entry's `match`, so a personal
  `"python3": { "name": "…" }` keeps its name; only the generic `agent`
  fallback yields to a `match` (Cursor's process is `agent`).
  On remote Unix machines, both the installed-agent check and launcher load
  that user's login/interactive shell for sh, bash, zsh, dash, ksh and fish, so
  its PATH includes shell-configured tools. Other shells keep the sh launcher.
  Local Linux launches keep interactive non-login shells. Local and remote checks
  include functions in bash and zsh; fish checks find executables only. Installation
  checks are cached for up to a minute; changing the commands checks again.
  Invalid JSON is reported in `programs.error` (a valid file has no error).
- `skill` (agents): what the agent's command gets so it knows `qc`, a recipe
  like a `permissions` one with `{skill}` for the kit folder (see Settings →
  Agents above); `""` turns it off. `skill_needs`: a flag the agent's
  `--help` must show first (asked once per start and when programs.json
  changes).
- It follows what runs in the terminal now (lazygit, nvim), else what it
  started with.

## Mods: `mods/<name>/`

```
~/.config/quoterm/mods/<name>/
  main.js       the mod's view, if it has one
  link.js       the terminal link handler, if it has one
  mod.json      where it first appears: { "place": "right" | "left" | "top" | "bottom" | "none", "size": 320 }
  *.js, *.svg   more modules ("./ui.js"), its own icons
```

- `"focusable": true` in `mod.json` lets `pane.go` give a shown copy the keyboard.
  It gets `"focus"` from `nextCommand()`: focus your own handle then
  (`this.handle.focus()`) and handle keys with `on_key_down`. The copy gets `"focus"`
  again after a popup over it closes. Leave with `run("pane.go", {direction})`.
  Without this opt-in, navigation and clicks stay unchanged.

- `"title"` and `"icon"` in `mod.json` name the mod for people: the main
  layout's tab bar draws a button for each child of the right panel's stack
  (`panel-body`) that the layout shows, captioned with the node's `title`,
  else the mod's `title`, and the `icon` svg (a path in the app's folder,
  `"mods/<name>/<file>.svg"`). To add a panel, add a block child to
  `panel-body`. `"pick": true` (Files, Changes) shows the button only while
  the welcome's pick, shared `"workspace.panels"`, lists the child (or nothing
  was picked yet). `"tab": { "shared": <key>, "default": {...}, "when": {...} }`
  shows it only while that shared choice, its keys over `default`, has every
  value `when` names; Bots: `{ "shared": "quoterm.bots", "default": { "enabled":
  true, "place": "left" }, "when": { "enabled": true, "place": "right" } }`.
  The tab bar decides from the choice, so no copy of the mod has to run for
  its button to come or go. A child the layout hides (`layout.hide {id}`) has
  no button either way.

- `"settings"` in `mod.json` gives the mod a page in Settings:
  `"settings": { "title": "Office", "icon": "office.svg", "view": "settings.js" }`
  (`icon` an svg in the mod's folder; `view` defaults to `settings.js`). Settings
  lists it after its own pages, by title, and shows it beside its list: the
  page is a view of its own (a default-exported `View`, like `main.js`) that
  imports the mod's files, and writes the mod's shared state or runs layout
  commands as the mod does. `app.settings {section}` opens it by the mod's
  name or the page's title (`app.settings {"section":"accounts"}`); Settings'
  own pages (look, keyboard, machines, alerts, updates, privacy, agents) win
  over a mod named or titled the same, which `"mod:<name>"` still opens. Office,
  Bots and Accounts (the `limits` mod) are such pages.

- `"commands"` in `mod.json` lists the `<mod>.<command>`s that must work with
  no copy of the mod on screen: `"commands": ["card-*", "new"]` (a trailing `*`
  takes any command starting so). A listed one always starts a copy that isn't
  drawn, with `props().command` set to it, whatever copies are on screen (a
  window of the mod reading `nextCommand()` for its own commands never gets
  it); run it there and close the copy with `closeOverlay(props().overlay)`
  (one left open goes after a minute and meanwhile gets the mod's other
  commands). Commands it doesn't list go to the copies on screen. Other mods then just
  `run("<mod>.<command>")`: Bots lists its `card-*`, `open-*`, `new` and
  `import*`, so `run("bots.card-cto")` opens a card wherever the bots are.

- `"palette"` in `mod.json` adds entries each time the command palette opens.
  For example, `"palette": [{ "title": "TUI sessions", "command": "mod.open", "args": { "name": "tui-sessions" }, "words": "agents" }]`.
  Use an app command with its required arguments in `args`, or this mod's own
  `<mod>.<command>` with no arguments. A mod command needs a shown copy listening
  with `nextCommand()`, or its mod.json `"commands"`. Use `mod.open {name}` to open a mod as an overlay, or
  `tab.new {mod, props}` to open one with props. `group` defaults to "Mod"
  ("Recent" is reserved). `words` is an optional string of search terms.
  Malformed entries and duplicate command and argument pairs are skipped.

- The first time Quoterm sees a folder, it docks one copy per `mod.json` into
  the shown layout (`"none"`: only where a layout or another mod puts it).
  After that, the layouts decide. Saving any file reloads every copy in place
  (not files the app writes: `jsconfig.json`, `.d.ts`, hidden ones,
  `node_modules`). The old build's tasks and timers stop: a loop ends at its
  next `cx` use. A broken save keeps the old version running and shows in
  `herdr-app status`; its top-level code has already run, so keep side effects
  on `globalThis` out of the module's top level.
- A copy starts the first time it shows, then stays alive while its block is in
  the layout, shown or not (a hidden column, the other child of a stack, a pane
  in another tab or behind a zoom): switching back finds it as it was. Its
  timers keep running while hidden, so poll gently. Another layout starts its
  mods fresh (pane mods belong to their tab and stay); a block removed or given
  another mod or props starts over. `<mod>.<command>` reaches shown copies only.
- Images and SVGs are referenced from `~/.config/quoterm`:
  `image("mods/<name>/logo.svg")` (full color), `svg("mods/<name>/icon.svg")`
  (tinted with the text color). A mod draws with its own files and the
  shared interface icons, `svg("icons/ui/x.svg")` (`ls ~/.config/quoterm/icons/ui`),
  never with another mod's: that one may be off or gone. Saving an asset under `mods/` updates every
  mod showing it, including images that were missing or invalid on first load.
  An image is smoothed when drawn bigger than its file (an SVG is rasterized
  at twice its size); pixel art adds `.pixelated()`: hard-edged pixels at any
  size (draw at whole multiples), and with an `.id()` a new path keeps
  showing the old picture until it loads.
- The defaults are mods too, read them as examples: `spaces`, `agents`,
  `tabs` (the tab bar), `menu`, `prompt`, `confirm`, `help`, `toast`,
  Terminals' `picker`, `peek`, and `pane` (an
  example pane header, not used by the default layouts), and `worktree`
  (git worktrees as spaces: the space menu's and the + menu's New worktree,
  Open worktree (the repo's checkouts, filtered; one already shown is gone
  to) and Remove worktree open it as a dialog with props `{space, folder?,
  action: "new" | "open" | "remove"}` (the repo: folder, else where the
  space's first terminal is), or with `{branch, tab?, argv?}` to make one at once with
  that first tab; checkouts go to
  `<worktrees.directory>/<repo>/<branch>` on the space's machine (default
  `~/.herdr/worktrees`; see settings.json above); the
  `spaces` sidebar nests worktree spaces under their repo's and shows each
  space's repo, branch, ahead/behind and uncommitted changes). Shipped mods
  are Quoterm's; duplicate with `mod.clone` before editing.
- `limits` (Quoterm): the usage limits of Claude, Codex and Antigravity
  (5-hour, weekly, per model) as a status bar, with a panel on hover
  (fold, refresh, settings: which providers and windows go on the bar and
  in the panel). Not in any shipped layout (`"place": "none"`): put it in a
  block yourself, e.g. `{ "id": "limits", "type": "block", "size":
  { "weight": 2 }, "min": 130, "content": { "mod": "limits" } }` in your own
  layout's 28 px status row. It asks each CLI (`claude`, `codex app-server`,
  `agy`), never reads their tokens, and keeps parsed readings only in
  shared `"quoterm.limits.state"` (choices: `"quoterm.limits.prefs"`;
  `setShared("quoterm.limits.refresh", Date.now())` asks for a new reading).
  It shows the Claude and Codex accounts added in Settings → Accounts (shared
  `"quoterm.accounts"`), each read with its own folder, and marks the one the
  focused agent runs on; props: `claudeAccounts: [{ configDir, name? }]`
  for more Claude logins of your own,
  `border: false` to drop the line above the bar. It is a fork of
  herdr-usage-limits (MIT); a `usage-limits` mod you installed yourself is
  left alone, and its readings and choices are copied once. Settings →
  Accounts shows the same readings with the account each CLI is signed in
  to; where this mod isn't in the layout, that page runs its helpers itself
  (on opening and on Refresh only). Account emails stay on that page, never
  in shared state.

- `mail` (Quoterm): the person's mail with their agents (`qc mail`, see
  `qc mail --help` and the core's MAIL.md). In the `main` layout it sits at
  the right of the status bar (block `mail` in the `status` row): an envelope
  with the unread count, the same count on the Dock icon (`setBadge`), and a
  notification for each conversation with new mail; clicking it opens that
  conversation (an open window switches to it). The Mail window
  (`mod.open {name: "mail"}`: the envelope, Cmd-Shift-M / Ctrl-Shift-M, which
  close it again, and the palette's Mail; `mail.open` and `mail.open-<thread>`
  open it through the bar copy, and an open window takes `mail.open-<thread>` itself) lists conversations, unread first, with their
  `card=` label; an open one shows the person's letters with ✓ (typed into
  the agent) and ✓✓ (read or answered), "returned" with why when the agent
  was gone, and what each answer answers. Mail to the person is marked read
  (`qc mail ack`) only while its conversation is open and the window is
  visible and active. The answer field sends `qc mail reply <the agent's last
  letter>`; once that is answered, `qc mail send <agent> --in <thread>`. Each
  conversation and the new letter keep their own draft. + writes a new letter
  to any agent on this computer that reports status, in a space or not
  (`qc run --bg` ones too); nobody is chosen until the person picks one. It
  reads every mailbox with `qc mail ls --all` every few seconds (the window,
  faster, and a core from before `--all`: `--mailbox owner`); the count, badge,
  notifications and conversations are the owner's mail only. It keeps only agents' names, in
  shared `"quoterm.mail.names"`, so a conversation with an agent that has gone
  still says who it was (`"quoterm.mail.window"` and `"quoterm.mail.show"`
  pass the open window and a conversation to show between its copies). The
  bar also writes the conversations in short to shared `"quoterm.mail.peers"`
  (each one's agent, unread count, time, first line and labels; never the
  letters) when they change, for the `bots` panel, and the latest 50 letters
  between anyone to shared `"quoterm.mail.letters"` (`{ letters: [{ id, from,
  to, at, reply? }] }`, oldest first, never the text or the core's notices),
  for the `office`. Your
  own layout: add `{ "id": "mail", "type": "block", "size": { "px": 52 },
  "content": { "mod": "mail" } }` beside your status bar. A core without mail
  shows nothing. A Quoterm started inside a core terminal (with
  `QC_TERMINAL_ID`, or `HC_TERMINAL_ID` from an older core, set) is taken for that terminal and refused; the window
  says so.

- `items` (Quoterm): agents' items for the person (`qc item`, see `qc item
  --help` and the core's ITEMS.md): work an agent shows the person, with a
  status (needs you, in progress, waiting, planned, done, cancelled), a feed
  and questions with options. In the `main` layout it sits left of `mail` in
  the status bar (block `items`): a checklist with how many items need the
  person, and a notification for each new question (its click opens that
  item) and for an answer that came back because its agent left. No Dock
  badge: that is the mail's. The Items window (`mod.open {name: "items"}`:
  the checklist, Cmd-Shift-I / Ctrl-Shift-I, which close it again, and the
  palette's Items; `items.open` and `items.open-<id>` open it through the bar
  copy, and an open window takes `items.open-<id>` itself) lists items by
  status, Needs you first, with a filter by agent. An open item shows its
  description, links (a url opens in the browser), its feed with the
  person's writes marked waiting, ✓ (typed into the agent), ✓✓ (the agent
  ran `qc mail ack`), returned or not sent; its open questions with their
  options (the recommended one framed): with one question a click answers
  at once, with several the picks go together with Send answers; Own
  answer… adds words (a question without options shows its field).
  The comment field (Cmd/Ctrl-Enter), Done… (an optional note) and Cancel…
  (a reason) write `qc item comment|done|cancel` with
  `--expected-version` of what it shows; `answer` goes without it. When
  the item changed meanwhile, a comment goes again on the new version and
  Done or Cancel say so; a write whose answer was lost is found in the feed,
  not written twice. An agent that has gone can't be answered: its buttons
  are off. It looks with `qc item ls --json` every few seconds (faster while
  the window is open; a hidden or minimized window doesn't look) and keeps, in shared `"quoterm.items.seen"`, the last
  event the person saw of each item (bold until then); `"quoterm.items.window"`
  and `"quoterm.items.show"` pass the open window and an item to show between
  its copies. A bot's card (the `bots` mod) has a Tasks tab with that bot's
  items from all its conversations (`qc item ls --agent bot:<id>`) and New
  task, which gives the bot an item in a conversation of its own: `qc item
  add --bot <id> --status in-progress` (Start now) or `planned` (Plan). Your
  own layout: add `{ "id": "items", "type": "block", "size": { "px": 52 },
  "content": { "mod": "items" } }` beside your status bar, and
  `"cmd-shift-i": "mod.open:items"` (`ctrl-shift-i` off macOS) to your keys. A core without items shows
  nothing.

- `office` (Quoterm, macOS): the person's bots and agents as little people
  in Pixel Office, Orca's pixel-art office (its renderer and engine as they
  are, MIT: `mods/office/plugin/`), drawn on a `canvas`. Each bot and plain
  agent has a desk and walks where its status puts it (working at the desk,
  waiting for the person at the CEO's door with a "!", resting on the sofas
  or in the kitchen); a worker it started sits in "Команды и отделы", the
  agents the worker started are small by it; letters fly as envelopes from
  sender to reader (the `mail` bar's `"quoterm.mail.letters"`). The office
  is the plugin's: the wheel or a two-finger swipe pans, Cmd-wheel or a pinch
  zooms in whole steps (−/+ and Весь офис, F, the arrows), a drag pans, its
  toolbar has Follow, Journal (the last 50 letters, no text), Legend, Theme,
  Life, Decor and its HUD, tooltips and side panel are the plugin's too. A
  click on someone opens their panel and their terminal (`pane.focus`, else
  `terminal.peek`; a bot that isn't running, its card); a click on a bot's
  name plate (zoomed in) opens its card, on your desk (the CEO's) Items. A
  bot's panel shows its avatar (`qc bots`) and its current chat with its last
  answer (the newest conversation in `qc bots --json`, its letters from `qc
  mail ls --conversation`). Places: a tab in the
  right panel (block `office-panel`, the Office button beside Files and
  Changes), a strip above the status bar (block `office`, ▾ folds it), and the
  whole office in the app's center, in place of the tab's terminals (a window
  `in: "tab"`: `mod.open {name: "office"}`, the palette's Office, Cmd-Shift-O /
  Ctrl-Shift-Y, ⤢ in the tab and strip; Esc, ✕ or the same key again close
  it, a click on someone with a pane closes it and shows that pane). A drag
  on the office moves the office, never a window. One office, two places:
  while it is in the center and the right panel shows its Office tab, the
  map is only in the center (with its HUD and hint) and the tab is its
  control panel: the controls (Тема, Жизнь, Оформление, Следить, zoom, Весь
  офис), «Без стола», the page of whoever was clicked on the map (a click
  there chooses them; «Открыть терминал» opens them), and the journal and
  the legend as sections that fold. One state for both: the tab's own office
  sleeps. With the right panel hidden the center has all of it over the map;
  closed, the tab is the small office again. Settings → Office, shared
  `"quoterm.office"`: `{ "enabled": true, "place": "right" | "bottom",
  "spaces": "current" | "all", "who": "all" | "bots" }`, applied at once
  (the tab bar's Office button shows only while the office is on and on the
  right: its mod.json `"tab"`).
  The office's own choices (pins, remembered seats, looks, decor, theme,
  life, animals) are the plugin's storage, kept in shared
  `"quoterm.office.store"` under the plugin's keys, where a bot is its id
  (`appearance:cto`) and anyone else its terminal's address. Its files are
  `~/.config/quoterm/office/`, laid out as the plugin's `office/` folder
  (`map.json`, `skins/` with `index.json`, `animals/`, `agents.json`): a file
  there is read instead of the shipped one (`mods/office/office/`), and a
  change there starts the office again (`office.reload` too). Someone's look
  is changed in the office itself: «Внешность» on their page there, or
  `office.look-<key or bot id>`. Commands
  (`office.<command>`, keys `"cmd-alt-l": "office.legend"`): `legend`,
  `journal`, `fit`, `zoom-in`, `zoom-out`, `follow`, `theme`, `life`,
  `decor`, `overflow` (workers without a desk), `look-<key or bot id>`, `open-<key>` (`bot:<id>` or a terminal's
  address, in any space, whatever Settings → Office shows), `fold`, `unfold`, `reload`; for checks without a mouse,
  `hover-<x>,<y>` and `click-<x>,<y>` (the office's px), `key-<key>`
  (`key-shift-d` the plugin's debug box),
  `act-<panel action>` and `hour-<0..23>` (`hour-now` back to the clock).
  Nothing moves and nothing is asked of the core while the office isn't on
  screen. Your own layout: the blocks `{ "id": "office-panel", "type":
  "block", "content": { "mod": "office", "props": { "place": "right" } } }`
  in the right panel's stack, or `{ "id": "office", "type": "block",
  "size": { "px": 160 }, "content": { "mod": "office", "props": { "place":
  "bottom" } } }` above the status bar.

- `bots` (Quoterm): the person's bots, as Orca lists its bots above the
  projects. With a core that lists its bots (`qc bots`), the bots are
  that list, each with the terminals the core labels `bot=<id>` (headed by
  the one labelled `kind=direct`, else the oldest). With an older core, a bot
  is a bot folder, an agent on this computer with a name (`qc run --name
  cto claude`, or one a template started: `qc run reviewer "..."`), or a
  labelled terminal as above; unnamed agents stay in the Agents list, and a
  named agent another agent started is that agent's helper.
  Each row: the program's icon, the name, its space, and its status (as the
  Agents list draws it; "Needs you" when blocked).
  **Chats** (with the core's bots, `qc bots`): under a bot, folding with its
  chevron, its chats, as Orca lists a bot's chats: the Home Chat (its direct
  conversation) first, then the rest by last activity (chats you started,
  its tasks, routines, asks from other bots), each with its age (`5m`), a
  spinner while the bot replies there, "Waiting for you" when it asks, and
  bold with a dot while it has letters you haven't read. Five show; past
  them only unread or waiting ones, and Show all. A click on the bot opens
  its Home Chat (a new chat before it has one), on a chat that chat, the
  pen on the bot's row a new chat: one click each. Chats open in the
  center (a window `in: "tab"`, `key: "bot-chats"`), as tabs: the chats
  you opened stay open, each with its own draft and attachments, kept when
  the window closes. The chat window, after
  Orca's chat: its head (the bot, the chat, Replying / Waiting for you /
  Idle / Asleep, Terminal: its pane, a peek, or wake it), a red line when
  the core can't be read (also under the bots in the sidebar), your letters on
  the right with their ✓ marks, the bot's on the left in Markdown, the
  core's notices as a line across the feed ("CTO ended its turn without
  answering"; unread like letters until the chat is opened), and
  between them the agent's work as folded steps ("Ran 2 commands and read 1
  file"; a click lists each call; read from the agent's Claude Code
  transcript, the bot's account's folder or `~/.claude`; Codex and agy
  bots' steps are in their terminal, which the chat says), "Working for 12s"
  while it works; the composer: attach files (sent as `Attached: <path>`
  lines; pictures show in the chat), send (⌘↩ / Ctrl+Enter), and Stop
  while the agent works (`qc interrupt <terminal>`). What it asks of the
  core: `qc bots` every 3 s (one read for the sidebar and the window, none
  while the app's window is hidden), `qc mail ls --label from=owner` when a
  chat you started has no title known yet,
  the open chat's `qc mail ls --conversation bot:<id>#<thread>`, a letter
  `qc mail send bot:<id>#<thread> "…"`, a new chat's first letter `qc mail
  send bot:<id> "…" --new --label title=<its first line>` (an ask from you,
  its own conversation), and opening a chat marks what came to you in it
  read (`qc mail ack <m>…`). The transcript is looked for when a letter
  comes or the agent's status changes, among the transcripts written since
  the chat began, then read only as it grows. The open chats are shared
  `"quoterm.bots.chats"`: `{ "tabs": [{ "bot": "cto", "thread": "th12",
  "text": "half a thought", "files": ["/tmp/a.png"] },
  { "bot": "cto", "thread": null, "draft": "new-…" }], "active": "cto#th12"
  }` (a draft: a new chat with nothing sent yet; `text`, `files`: typed and
  attached, not sent); another mod opens a chat
  with `run("bots.chat-<id>.<thread>")`. With an older core, the
  rows show the bot's conversations from the `mail` mod's bar (shared
  `"quoterm.mail.peers"`), opened in the Mail window, and a click on the
  bot focuses its pane, or peeks at it when it runs outside every space
  (`qc run --bg`).
  Where it shows is the person's choice in Settings → Bots, shared
  `"quoterm.bots"`: `{ "enabled": true, "place": "left" }` (the default,
  also when absent) or `"place": "right"`. Left: block `bots` above the
  spaces in the sidebar. Right: block `bots-panel` in the `panel-body`
  stack, opened by a Bots button beside Files and Changes in the tab bar
  (shown only while they are on and on the right: their mod.json `"tab"`). The change applies at once (`layout.show` / `layout.hide` /
  `layout.select`) and stays across restarts. Your own layout (a copy of
  `main`): add `{ "id": "bots", "type": "block", "size": { "weight": 0.7 },
  "min": 90, "content": { "mod": "bots", "props": { "place": "left" } } }`
  as the first child of `sidebar-lists`, and `{ "id": "bots-panel", "type":
  "block", "content": { "mod": "bots", "props": { "place": "right" } } }` to
  `panel-body`'s children. A layout without them shows no bots, and Settings
  → Bots says what's missing. `layout.toggle {id: "bots"}` on a key hides
  and shows the left block until the next start.
  A bot's card, tab Conversations (with the core's bots, `qc bots`): its
  direct conversation with you, its tasks, routines and asks from other bots,
  each with where its agent is (live and its status, asleep, waking, waiting
  for one of the bot's 4 places, paused), turns, unread and owed letters. The
  direct one has Terminal (the live conversation; answers there aren't
  tracked) and Mail (its letters with ✓ typed, ✓✓ read or answered, and a box
  that sends `qc mail send bot:<id> --in <thread>`); after 60 turns it offers
  Start fresh, which asks again and first says how many letters still wait
  for an answer (`qc bots restart <id> <thread>`: the old one is archived
  with them).
  Another conversation's row opens its history (`qc mail ls --conversation
  bot:<id>#<thread>`, items' letters marked) and shows its terminal or wakes
  it (`qc bots wake <id> <thread>`). A letter the bot ended its turn without
  answering shows under No answer with Remind again (`qc mail nudge <m>`), No
  answer needed (`qc mail ack <m> --for bot:<id>#<thread>`) and, on a task,
  routine or ask (never direct), Restart its agent (`qc bots restart`: a fresh
  agent without the old context, the conversation and its letters stay). A
  letter is owed until read, answered or returned, also while it waits to be
  typed again. A line says what has waited for you over a day (`qc mail
  digest`). Tab Routines: each `routines/<name>.md` of the bot's folder with
  its schedule in words (or `on: forgotten`), next run, last run's mark, who
  added it and when (the commit that added the file when the bot's folder is
  a git repository, else the file's birth) and an on/off switch (`enabled:
  no`). Only what is surely wrong is checked here (no `every:`, `once:` or
  `on:`, both `every:` and `once:`, a closed choice with another word, an
  empty text); schedules and dates are the core's to judge, and its error
  shows on the routine. A last run that could not start shows "Failed to
  start" with the core's reason, apart from a skip. Header keys keep their case. Run now (`qc routines run <id>/<name>`), Edit (schedule
  with examples or `once:`, fresh or continue, notify, missed runs, the text;
  other header fields such as `on:` are kept), History (the routine's whole
  conversation: runs with their answers, and the core's skips and failures),
  New routine and Delete. The card reads `qc bots
  show <id>` every 4 s, only while one of these tabs shows.

  **Bot folders.** A bot also lives as a folder, the core's
  `$XDG_CONFIG_HOME/quoterm-core/bots/<id>/` (default `~/.config/quoterm-core/bots/<id>/`;
  `herdr-core/bots/` with a core from before the rename, which the renamed core moves and links;
  `id`: 1-32 of a-z 0-9 -, never changes): `bot.md` (a template's line header
  plus the opening of each conversation as its body), `SOUL.md`, `MEMORY.md`,
  `memory/`, `.agents/skills/<name>/`, `.agents/mcp.json`, `routines/<name>.md`,
  `avatar.png` with `avatar.txt` and `avatars/`. Quoterm writes `AGENTS.md` from
  bot.md's body and links `CLAUDE.md` to it. bot.md's header: `name`
  (required), `description`, `command` (required; what runs, through `sh`),
  `cwd` (default: the bot's folder), `agent` (`claude` | `codex` | `agy` |
  `pi` | `other`), `model`, `effort`, `account` (an id from `accounts.json`),
  `permissions` (`inherit` | `ask` | `accept-edits` | `auto` | `full`; absent: `ask`), `paused` (`yes`: nothing of it
  starts); unknown fields are kept.
  Values are the text after the first colon, one line, no quotes:

  ```markdown
  ---
  name: [CTO] Kolyamba
  description: Runs the Quoterm tasks and accepts the workers' work.
  command: claude --model sonnet --permission-mode auto
  agent: claude
  model: sonnet
  permissions: auto
  ---
  You are the bot [CTO] Kolyamba. Who you are is in SOUL.md, your memory in MEMORY.md.
  ```

  Every bot folder shows in the panel, running or not (a gear opens its card;
  a click on one that isn't running does too; a paused one says so). With
  none, the panel offers New bot. **New bot** (+ in the
  panel's header, the palette, `bots.new`) asks name, id (made from the name,
  Cyrillic spelled in Latin: "[CTO] Колямба" is `cto-kolyamba`; correct it if
  you like), purpose, agent, model and account, and has the avatar block
  (Bot avatars below; optional): what it draws waits in
  `<app>/data/bots/new-bot-avatar/` and Create moves it into the bot's folder
  (a form closed without Create leaves nothing to the next bot; Generate is
  off while Create runs).
  Create makes the folder and opens its card. Opened with `props: { new: true,
  name?, description? }` the form comes filled in. The card is a window;
  another mod opens it with `run("bots.card-cto")` (or `bots.card-cto.<tab>`),
  wherever the bots panel is, or with it off. Its header: avatar, name, purpose, running or
  not, and **Open**: the bot's direct conversation. Until the core runs
  bots itself, Open starts it with `qc run --bg --keep --no-parent --name <id>
  --label bot=<id> --label kind=direct --label conv=direct --cwd <cwd> -- sh -c
  '<command> "$@"' sh -- "<bot.md's body>"` (the body as the agent's first
  prompt, after `--`; an agent that takes none gets it typed in once ready)
  and, once the app lists the terminal, shows it as a peek (keep it as a tab
  from there); while it runs, Open shows that same terminal: its pane, else
  the peek. **Settings** edits name, purpose, agent, model, effort, account
  (Settings → Accounts), permissions and working folder, and shows the final
  command it writes into `command:`. Its permission flags, the agent's
  arguments and environment and any command's arguments come from Settings →
  Agents (`launchArgv`, see below). Permissions **Settings** (`inherit`, what
  a new bot gets) follows Settings → Agents: when a mode there changes, the
  bots panel swaps only the permission flags in such a bot's command (its MCP
  config, prompt files and the rest stay), if the command is plain words that
  start its agent; one with more (`$(...)`, a pipe, another program) is left
  alone and its card says so ("Own command"); a bot's own
  Ask, Accept edits (Claude), Auto or Full access (YOLO) wins over the settings,
  so the owner's default never stands in for "ask"; a Codex bot always gets
  `--disable image_generation` (pictures only from the owner's button). **Soul and memory** edits SOUL.md
  and MEMORY.md. Saving refuses a file changed meanwhile (the bot edits its
  memory too); a new conversation uses the change, a running one keeps its own.
  **Skills and MCP**: skills in `.agents/skills/<name>/` are on, in
  `.agents/skills-off/<name>/` off (a switch moves them); the owner's shared
  skills (`~/.agents/skills`) and any folder with a SKILL.md are added by a
  link, and only a link is ever removed. MCP servers in `.agents/mcp.json`,
  added by a command line or a URL. The card writes only `.agents/mcp.json`;
  then `~/Developer/universal-harness/bin/uh sync <bot folder>` makes each
  agent's files (`.mcp.json` link, `.agents/mcp_config.json`, the managed block
  in `.codex/config.toml`), or, without the harness, a built-in generator
  writes the same bytes and modes (0600, `.gitignore` lines when a server has
  headers or env). **Pause**: `paused: yes` (Open refuses a paused bot until
  the core runs bots). A bot's own notifications come when the core has them.
  Settings → Bots, **Bring bots over from Orca**, opens **Import from Orca**
  (the panel has no import button; the owner moves bots over once): Orca's bots in
  `~/.orca/bots/` (read only), each copied into a new bot folder. Only what is
  known: SOUL.md, MEMORY.md, `avatar.png`, Markdown and pictures (png, jpg,
  gif, webp) in `memory/`, `skills/` (into `.agents/skills/`), the name and
  agent from `bot.json`. Never a link, nothing hidden (a file or folder
  starting with a dot: `.aws/`, `.git-credentials`, `.env`), nor a file whose
  name speaks of a secret or a login (credential, token, password, secret,
  `auth.json`, oauth, `session.json`, `api_key`, keys; any case; "token" only
  outside code and Markdown, so `tokenizer.py` comes across and `token.txt`
  stays); other folder names don't matter (`authoring/`, `session-notes/`, `tokenizer/`). What's left
  is listed by name after the import; Orca's AGENTS.md/CLAUDE.md, chats and
  items stay in Orca. The copy keeps its memory apart from Orca's.
  The same from a shell or a key: `herdr-app do bots.import` (the window),
  `bots.import-<orca folder>` (that bot at once, then its card),
  `bots.new` (the New bot window), `bots.card-<id>` or `bots.card-<id>.<tab>`,
  `bots.open-<id>` (Open) (these work with the panel anywhere or off), `bots.chat-<id>` (its Home Chat) or
  `bots.chat-<id>.<thread>`, `bots.new-chat-<id>`. The open chat window takes
  `bots.chats-type.<text>` (the composer's text), `bots.chats-send`,
  `bots.chats-stop`, `bots.chats-steps` (unfold or fold every run of steps)
  and `bots.chats-close-tab`. An open New bot window takes `bots.new.create` and
  `bots.new.avatar-<command>`; an open card takes `bots.bot-<id>.avatar-<command>`
  (avatar commands: `generate`, `undo`, `choose-<n>`,
  `provider-codex`, `provider-agy`, `account-<id>`).

  The card's tabs are modules, so a mod adds one without touching the card
  (`mods/bots/card/tabs.js` has the full contract):

  ```js
  import { registerTab } from "./card/tabs.js"; // a file of your copy of the bots mod (mod.clone)
  registerTab({
    id: "notes", title: "Notes", order: 50,          // Settings 10, Soul 12, Conversations 20, Routines 30, Skills 40, Pause 45
    when: (bot) => true,                             // optional
    init(bot, ctx) { ctx.state.n = 0; },             // optional, once, when first shown
    render(bot, ctx) { return div().id("bot-notes-body").child(bot.fields.name); },
    tick(bot, ctx, cx) {},                           // optional, ~1/s while shown and the window is visible
    close(bot, ctx) {},                              // optional, when the card closes
  });
  ```

  `bot`: `{ id, dir, fields, body, error, soul, memory, settings, live,
  listing, asset }` (`live`: its running direct terminal or null; `error`: why
  the core would refuse bot.md). `ctx`: `{ t, state, reload, setNote, open,
  close, run, qc, shared, setShared }`; `state` is the tab's own, `reload()`
  rereads the files. `lib/botfiles.js` reads and writes the folder
  (`botsRoot`, `listFolders`, `readBot`, `parseBotMd`, `updateBotMd`,
  `saveBotMd`, `buildCommand`).

- Bot avatars (Quoterm): `mods/bots/avatar/` draws a bot's avatar with an
  image agent through the person's own subscription, never an API key:
  ChatGPT through `codex exec` and its `image_gen` tool (on the Codex account
  chosen from Settings → Accounts: that account's `CODEX_HOME`), or Google
  through `agy -p` and its `generate_image` tool (a plan without an image
  model says so and offers Codex). The prompt is Orca's, word for word, with
  the bot's "How it looks" text as its subject, nothing added (empty until
  written: Purpose is the bot's line in the list, not its looks; Generate
  waits for it). Only Generate / Another variant runs an agent, one picture
  per press (it spends the subscription's limit). The picture is cropped square and saved as a
  512×512 PNG in the bot's folder (`$XDG_CONFIG_HOME/quoterm-core/bots/<id>/`):
  `avatar.png` + `avatar.txt` (its description), every picture made as
  `avatars/<n>.png` + `<n>.txt` (20 kept). From two pictures up they show as
  small circles under the avatar, and any can be chosen; Undo (shown once
  there is something to go back to) puts the earlier avatar back. New bot and
  the card's Settings → Profile embed it (`init`/`tick`/`render`/`close(bot,
  ctx)` in `view.js`); a bot can be made without an avatar and get one later
  in its card. The chosen avatar shows in the bots list, the card's header and
  the bot's panel in the office.

### Accounts (Quoterm)

Settings → Accounts can add more Claude accounts. Add asks a name, makes the
account's own folder `~/.local/share/quoterm/accounts/claude/<name>` (0700:
its `CLAUDE_CONFIG_DIR`), links in what it shares with `~/.claude` (settings,
`CLAUDE.md`, skills, agents, commands, hooks, plugins; never the login,
history, sessions or caches), copies your choices and MCP servers from
`~/.claude.json` once, and opens a tab running `env CLAUDE_CONFIG_DIR=<folder>
claude auth login`: sign in there. Claude keeps the tokens (on macOS in the
Keychain); Quoterm never reads them.

`accounts.json` in this folder lists the added accounts, without secrets:

```json
{ "version": 1,
  "accounts": [{ "id": "claude-work", "provider": "claude", "name": "Work",
                 "configDir": "/home/you/.local/share/quoterm/accounts/claude/work", "hidden": false }],
  "defaults": { "claude": "claude-work" } }
```

The Claude CLI's own login (`~/.claude`) is always the first account; it can't
be hidden or removed. `defaults.claude` is the account agents Quoterm starts
use (the New menu, Start Claude in Accounts): such an agent runs as
`["env", "CLAUDE_CONFIG_DIR=<folder>", "claude"]`; with no default (or a
hidden one) it runs as plain `claude`. `claude` typed in a shell stays on
`~/.claude`, and agents already running stay on their account. Each account
has its own history: `/resume` lists only the sessions started on it. Settings
mirrors the file into shared `"quoterm.accounts"` (the New menu and the
`limits` bar read that); after editing the file by hand, open Accounts or the
New menu once. Start an agent on an account yourself the same way:
`run("tab.new", { argv: ["env", "CLAUDE_CONFIG_DIR=<folder>", "claude"] })`.

Codex accounts work the same way, with `CODEX_HOME`. Add makes
`~/.local/share/quoterm/accounts/codex/<name>` (0700; a short name, so
Codex's daemon socket path fits), links in `config.toml` (settings, MCP
servers, trusted projects), `AGENTS.md`, `AGENTS.override.md`, `hooks.json`,
`skills`, `rules`, `prompts` and `plugins` from `~/.codex` (never `auth.json`,
sessions, history, logs, databases or caches), and opens a tab running
`env CODEX_HOME=<folder> codex login`. Codex keeps the tokens in that folder's
`auth.json`; Quoterm never reads it, nor `~/.codex/auth.json`. Codex's own
login (`~/.codex`) is the first account; `defaults.codex` is what the New
menu and Start Codex use: `["env", "CODEX_HOME=<folder>", "codex",
"--no-daemon"]`, or plain `codex --no-daemon` without a default. `codex`
typed in a shell stays on `~/.codex`; each account's `codex resume` lists only
its own sessions.

Both CLIs save their settings through the links (Claude `settings.json`,
Codex `config.toml`), so a change made on any account reaches `~/.claude` or
`~/.codex`. When a shared setting has become an account's own file anyway, or
a new one appeared in `~/.claude` / `~/.codex`, Accounts says so with **Link
again** (the file is kept as `<name>.own`; folders are never replaced: what
it can't fix, a folder or a `<name>.own` already there, the page says how to
fix by hand). An account folder that is `~/.claude` or `~/.codex` itself, or
inside it, is refused. The
folder script is `mods/limits/accounts/account-folder.sh make|check|link
<claude|codex> <folder>`.

### Terminal link handlers

In `mod.json`, declare what the mod can open:

```json
{"place":"none","link_handlers":[{"kind":"file","pattern":"(?i)\\.png$"}]}
```

Quoterm offers the same URLs and paths it detects for native clicks, including
recognized paths that are missing or remote. Rules use Rust regex search.
File rules match decoded `file:` paths, and URL rules match the full URI.
Each mod gets the link kind from its first matching rule. Plain paths use the
native diagnostic suffix fallback. Bare filenames and backslash paths are skipped.
The first time a mod has link rules on a personal layout, Quoterm adds it to
that layout. Edit `link_handlers` to reorder or remove it.

Export `handleLink(click)` from `link.js` (it can be async). It receives
`{link, source}` and can import the usual functions from `"herdr"`. The source
names the clicked terminal and its machine, cwd, pane, tab and space.
`link.raw` keeps the original text or the OSC 8 destination. `link.path` is
null for remote, unresolved or non-UTF-8 paths. Plain paths can carry a
`:line` or `:line:column` suffix, exposed as optional 1-based `link.line` and
`link.column`. Line ranges (`:5-12`, `#L5-L12`, `#L5-12`) and anchors (`#L5`)
set `link.line` to the first line. A column needs a valid line. Quoterm keeps a
verified literal filename intact and can report coordinates even when
`link.path` is null.
File URIs have no coordinates. Quoterm can verify their local paths when the
host is empty or `localhost`. A link handler starts without opening a view
and shares `localStorage` with views of the same mod with null props.
Return `"handled"` when done or `"pass"` to try the next matching mod.
If all pass, a local terminal uses the usual opener target. A matched file
from a remote terminal has no opener target. A handler has 30 seconds to
answer. A load or handler error stops the click, shows a toast and appears in
`herdr-app status`.

### Check before you finish

```sh
herdr-app check ~/.config/quoterm/mods/<name>
```

Loads and renders the mod's view if it has one. It validates link rules.
For mods with link rules and standalone link mods, it verifies that `link.js`
exports `handleLink` without running the module or its imports. It exits
nonzero with the exact error. Run it after every change.

`init()` runs for real during a check. Import `checking` from `"herdr"` and
use `if (checking()) return;` before starting helpers or writing files.
`checking()` is true throughout a check and false in a live window.
`exec`, `qc` and `writeTextFile` still run during checks and warn when called.

### A mod

```js
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, spaces, theme, run } from "herdr";

export default class Branches extends View {
  init(_props, cx) {
    this.branch = {};
    cx.timer.every(3000, (cx) => this.refresh(cx));
    this.refresh(cx);
  }

  refresh(cx) {
    cx.spawn(async (cx) => {
      for (const p of spaces()) {
        // on: a space on another machine runs git there.
        const r = await exec("git", ["branch", "--show-current"], { cwd: p.folder, on: p.machine });
        this.branch[p.id] = r.stdout.trim();
      }
      cx.notify();
    });
  }

  render(cx) {
    const t = theme();
    return v_flex().size_full().bg(t.surface).p(10).gap(4).text_size(13).children(
      spaces().map((p) =>
        h_flex().id(`b-${p.id}`).gap(8).hover((s) => s.bg(t.raised))
          .on_click(() => run("space.select", { id: p.id }))
          .child(div().text_color(p.active ? t.foreground : t.muted).child(p.name))
          .child(div().text_color(t.dim).child(this.branch[p.id] ?? ""))));
  }
}
```

Rules:
- `main.js` default-exports a class extending `View`. `init(props, cx)` runs
  once; `render(cx)` describes the UI and runs again after `cx.notify()` and
  whenever Quoterm's live data changes (spaces, agents, terminals, focus,
  theme, shared state). Don't poll those.
- Module code runs once per source version and is shared by copies, even after all
  copies close. Keep instance state and host calls in constructor/init, not module
  scope. Each copy gets its own instance and tasks. Views with the same mod
  and props share live `localStorage` values.
- **Never keep a `cx` and use it later.** Every callback gets its own:
  `on_click((event, cx) => …)`, `cx.spawn(async (cx) => …)`,
  `cx.timer.every(ms, (cx) => …)`.
- No `setTimeout`/`setInterval` (use `cx.timer`), no top-level `await` (use
  `cx.spawn` in `init`). Anything slow goes through `exec` or `fetch`.
- Size: put `.id("root").on_size_change((size, cx) => { this.size = size; cx.notify(); })`
  on the root `div()`, `h_flex()` or `v_flex()`. It reports `{width, height}`
  in logical pixels after the first layout and whenever the size changes,
  even with the pointer elsewhere. It does not change `props()`.
- Cleanup: an optional `async close(cx)` on the exported `View` gets one final
  call when its pane, tab, layout-owned slot or overlay goes, and on app quit.
  It is not called for a hidden copy or an inactive tab. Start cleanup inside
  `close()`; don't await work started earlier. Await cleanup directly,
  for example `async close(cx) { await qc(["kill", this.browser]); }`.
  Closing stays responsive: cleanup has at most 250 ms (shared across copies
  on quit), then unfinished tasks are cancelled. On quit, use `exec(...)` and
  `run("terminal.kill", { terminal: address })`: those go out before the event
  loop stops; other commands may not run. An `exec` already started keeps
  running; don't start new long-lived work in `close`. This is best-effort,
  not a guarantee after a crash or forced termination.
  A method that closes the copy's own overlay (Esc, a Cancel button) is not
  `close`: name it `dismiss`. The final call would run it again as the overlay
  goes, and its `closeOverlay` would close an overlay opened under the same id.
- Use `theme()` colors so the mod follows the user's theme.
- **Animate natively, never with a timer.** Every redraw of a mod redraws
  the whole window, so `cx.timer.every(90, () => cx.notify())` for a
  spinner costs real battery. Use `.frames(["⠋", "⠙", …], 90)` (shows
  each string in turn as the element's text), `svg(arc).spin(900)` (turns
  an icon once every 900 ms: a ring spinner, e.g.
  `icons/ui/spinner.svg`), or `.loop("opacity", { from:
  0.4, to: 1, period: 1200 })` (also width, height, left, top), and
  `.transition(...)` for changes: they run without your script and stop
  when not shown. A transition adopts its first value at once; give it
  `from` to animate an element in as it appears: `.opacity(1).transition(
  "opacity", { duration: 160, from: 0 })` fades a panel in each time it
  opens, `.w(n).transition("width", { duration: 550, from: 0 })` grows a
  bar from empty. A `HoverCard`'s content is built each time the card opens,
  so an entrance in it plays on every open. Give such an element a stable
  `.id(...)`. Later changes start from the current value. With reduced
  motion a transition shows its value at once and a `.loop(...)` stays at
  the element's own value. Timers are for data (a clock, a fetch), and only as often
  as what they show changes. Mod timers keep running while the window is
  hidden. To pause a stream or poll, check `window()?.visible` in the timer
  and stop when it turns false. Read it in `render` and restart when true.
  `window()` is null when there is no window (`herdr-app check`), so use `?.`.
  See `herdr.d.ts` for what each platform reports.

### UI

Chained builders with GPUI's snake_case names: `div()`, `h_flex()`,
`v_flex()`; `.size_full()`, `.flex_1()`, `.gap(n)`, `.p(n)`, `.px(n)`,
`.w(n)`, `.h(n)`, `.items_center()`, `.justify_between()`,
`.overflow_y_scrollbar()`; `.child("text")`, `.text_size(n)`, `.font_semibold()`,
`.truncate()`, `.text_color(c)`; `.bg(c)`, `.border(1)`, `.border_color(c)`,
`.rounded(n)`; `.id("unique")` then `.on_click(...)`, `.on_mouse_down("right", ...)`,
`.hover((s) => s.bg(c))`, `.on_scroll_wheel(...)`, `.on_pinch(...)`. Mouse buttons are `left`,
`right`, `middle`, `back` and `forward`; the last two are the mouse's side buttons. Keyboard: `this.h = cx.focus_handle()`
in init, `.track_focus(this.h).on_key_down((e, cx) => …)`, `this.h.focus()`.
`ScrollHandle` from `gpui-base` scrolls a plain `overflow_*_scroll()` or
`overflow_*_scrollbar()` area from code. Create `this.scroll = ScrollHandle.new()`
in `init`, attach `.track_scroll(this.scroll)`, then call
`this.scroll.scroll_to_item(index)` to reveal a zero-based direct child with
only the movement needed. Requests run once after layout; visible children stay put.
It also says where the area is, as does a virtual list's `VirtualListScrollHandle`:
`offset()` (`{x, y}`, counted up from 0 at the start), `content_size()` and
`viewport_size()` (`{width, height}`). They are in the px you write, whatever the
zoom, and are the last layout's: all zero before the first frame, kept while the
area is hidden, and a `scroll_to_*` request shows in them once it has run, not
right away. `content_size()` includes padding and is never smaller than the viewport.
The area is at the end when `offset().y + viewport_size().height >= content_size().height - 1`.
Event positions and `on_size_change` sizes are window px: divide them by
`settings().zoom` before mixing them with these. `list` and `uniform_list` take no handle.
Lazy lists: `list` and `uniform_list` come from `gpui-kit`, where `div` is;
`v_virtual_list` and `h_virtual_list` come from `gpui-base`. They need a
definite height from their container: a `flex_1()` chain with no explicit
`h(n)` anywhere lays out at zero and draws nothing. `track_scroll` works on a
plain scroll area and the virtual-list pair; `list` and `uniform_list` keep
their own position, so pair a `Scrollbar` of the same id instead.
`.on_drop((event, cx) => …)` on a plain layout element receives external files as
`event.paths` (absolute paths). The feedback form accepts dropped images with
the same limits, previews and removal as picked images.
`.id("file-row").drag_paths([absolutePath], { on: machine })` makes a plain layout
element a file/folder drag source for terminals. Omit `on` (or use null)
for local paths; remote paths retain their source machine. Ordinary clicks
still work; dropping outside a terminal cancels without pasting.
A terminal on the source machine receives quoted paths without Enter.
Local files dropped onto a remote terminal are copied there like an OS file
drop; local folders and remote paths dropped onto another machine are refused.
Paths containing control characters are rejected, including clipboard files.
`.on_hover((hovered, cx) => …)` reports pointer entry and exit on buttons
and other interactive controls too.
`.on_mouse_move` and `.on_mouse_up` fire only over the element. For a drag that
should keep following the pointer once it leaves (dragging a tab off the bar),
use `.on_window_mouse_move((e, cx) => …)` and `.on_window_mouse_up("left", (e, cx) => …)`
on a plain layout element. They observe moves and matching releases in the
window, including over terminals, without affecting normal event handling.
Positions are in window pixels, with `local_position` relative to the
element's box. Track a left drag while `pressed_button === "left"`. If it
ends outside the window without a release event, cancel on the next move
that reports no left button.
`.when(cond, (el) => …)`, `.children([...])`. Controls from `gpui-base`
(`Button`, `Checkbox`, `Switch`, `InputState` + `Input`) are unstyled: style
them. Text states (`InputState`, `TextareaState`, `EditorState`) take the
keyboard with `focus()` and give it back with `blur()`. Quoterm then hands the
keyboard to the dialog or pane, and the field stays usable. `release()` frees
the state. Text: `TextView.markdown(id, text)` renders Markdown.
`.raw_html(false)` shows embedded HTML tags and blocks as literal text.
Markdown autolinks stay clickable. With
`.selectable(true)`, `.on_selection_change((s, cx) => …)` gets a settled
selection or `null` when it clears. `s.text` matches what copying the selected
text in that view gives you. When `s.range` is present, use
`markdown.slice(s.range.start, s.range.end)` to get the original Markdown.
`.highlight_range(start, end, color)` paints behind the text rendered from any
Markdown source range, including offsets found with `markdown.indexOf(query)`.
When `s.position` is present, place a popup with
`openOverlay({ mod: "selection-actions", kind: "popup", at: s.position })`.
`EditorState.new({
language, value, readonly, font_family: settings().font_family, syntax: {
keyword: theme().ansi5, ... } })` + `Editor.new(state)` is a code view (readonly)
or editor with syntax highlighting, line numbers and folding. For Markdown
source, set `language: "markdown"` or `"md"`. The `syntax` keys are `heading`,
`strong`, `emphasis`, `code`, `quote`, `list`, and `link` (the URL). Use
`theme()` colors for light and dark layouts. Built-in syntax colors use a
dark-editor palette. Call
`state.set_soft_wrap(wrap)` from a view callback to switch between wrapping
long lines and scrolling sideways while keeping the editor's text and selection.
Tab indents by 2 spaces. Set `tab_size` (1 to 16) for the number of spaces per
indent and the spacing of the indent guides. Set `hard_tabs: true` to insert
literal tabs. The text renderer chooses the displayed width of tab characters.
Once a file's style is known, call `state.set_tab_size(4, false)`.
A viewer opens beside the shell as a pane: `pane.split {direction, mod, props: { file }}`.
Canvas (a game, a map, pixel art drawn by code): `Canvas` and `canvas` from
`gpui-kit` are the web's Canvas 2D, in part. `new Canvas(w, h)` lives in memory
(sprites, tiles; any `globalCompositeOperation`, `getImageData`/`putImageData`,
no text); `Canvas.screen()` is shown by `canvas(surface)` and is as big as that
element in device pixels (`surface.width`, `surface.scale`):
```js
init() { this.screen = Canvas.screen(); this.tile = new Canvas(16, 16); }
draw() {
  const c = this.screen.getContext("2d");
  c.fillStyle = "#101820"; c.fillRect(0, 0, this.screen.width, this.screen.height);
  c.imageSmoothingEnabled = false; // hard-edged pixels
  c.drawImage(this.tile, 0, 0, 16 * 4, 16 * 4);
}
render() { return div().size_full().child(canvas(this.screen).size_full().on_size_change(() => this.draw())); }
```
Draw in events, timers and `on_size_change`, not in `render`: the calls are
queued and sent once after the handler, a frame like the last one draws nothing,
and the view repaints without running `render`. A shown canvas takes `fillRect`,
`drawImage` of other canvases (`source-over`; `multiply` on macOS), lines,
filled paths and `fillText`; `clearRect` of a part lets go only of what lies
wholly in it. It keeps what was drawn until drawn over: start each frame with a
`clearRect` or an opaque `fillRect`/picture over all of it, or the oldest draws
go past 16384. `surface.visible` turns false a moment after it stops being
painted (hidden block, other tab): stop animating then. A canvas nothing
refers to is freed when it is collected, as in a browser; `release()` frees it
at once. Limits: 256 MB for all of a mod's canvases in memory and the
pictures kept of them, 8192 a side for a picture drawn whole (draw a bigger
sheet by parts), 16 Mpx per `getImageData`, 1024px fonts.
The full surface is in `gpui-kit.d.ts` next to this file.

### The `herdr` module

All of it is in `herdr.d.ts`. In short:

- Live data: `spaces()` (each with its tabs, status, name, named, folder,
  machine, branch), `machines()` (name, null for this computer; layout:
  `loading`, `ready`, or `unavailable` on this connection; loading ends on
  the first read even if it fails, and offline machines are unavailable),
  `agents()` (status, app, space, tab, pinned, focused and `since`, which is
  null when the initial time is unknown and stays the same when looking at a
  "done" agent on any Quoterm client turns it "idle"), `terminals()` (every core
  terminal), `focused()`, `layout()`, `theme()` (every color by
  name: background (the terminals', cards), canvas (behind cards), chrome
  (sidebars, bars), surface, popover, raised, hover, selected, border,
  input (a stronger border), foreground, muted, dim, accent,
  accent_foreground, solid and solid_foreground (a primary button),
  selection, working, blocked, done, idle, unknown, ansi0..15; light and
  dark themes name the same ones), `settings()` (with `dark`: the
  appearance now), `keys()`, `commands()` (every app
  command, its arguments and what it does), `layouts()` (the layout names).
  `focused().agent` is the agent an agent block shows.
  `focused().space`/`tab` describe the current window context. With a layout terminal
  block focused, `pane` and `shown` are null; `terminal` and `cwd` describe that block,
  not its source pane. A terminal in a window (`openOverlay` with a `layout`) that has
  the keyboard is reported the same way; pane commands without a `pane` still act on
  the focused pane under the window. Check `focused()?.pane` before offering pane controls.
  `panes()` still lists only model panes; none is focused while a terminal block is.
  `terminalRows(terminal, from, count)` reads up to 128 terminal rows with their cell
  text, widths and wraps for copy-mode motions and searches, or returns null without
  an attached view. Reading rows does not subscribe to terminal output.
  For composition navigation: `run("pane.focus", {terminal: nextAddress})`.
  Terminal copy/paste and implicit right-click routing follow the focused block.
- Floating: `placement()` (null unless this copy floats).
- Act: `run(command, args)`.
- Overlays: `openOverlay({ mod, props, kind: "dialog" | "popup" | "window", width, height, at, frame })`
  returns an id; the mod gets `props().overlay` and closes itself with
  `closeOverlay(id)`; Esc closes the top dialog or popup. `frame: "none"`
  drops Quoterm's border, corners and shadow so the mod draws its own.
  `notify({ title, body, level, icon, timeout })` posts a notification, drawn
  by the layout-chosen mod (default: `toast`).
- Windows (`kind: "window"`): stay open until closed, over the layout and
  under dialogs; a press the mod doesn't stop drags it (stop it on your
  controls, like a title bar's buttons, and on anything that drags, like a
  canvas you pan), it stays where dropped, and the one pressed last is on
  top. Sized by content unless `width`/`height`; at `at` or centered.
  `key: "name"` remembers its spot (opening that key again replaces it);
  `keep: true` with a key reopens it on the next start. A layout switch
  closes windows; kept ones come back with their layout.
- A window `in` a block: `in: "tab"` (the block showing the tab's
  terminals: the app's center) or a block's id. It is drawn in place of
  what that block shows, as big as the block, and stays there: nothing
  drags it, its presses are its own. It has the keyboard while it's open,
  as a dialog does (focus your own handle in `init` to get the keys): a
  split, `pane.go` or an agent's new pane move the focused pane under it,
  never the keys, and the close keys (Cmd-W, Cmd-Shift-W) close it, not the
  tab or pane under it (a window floating over it, opened after it, closes
  first: it's on top). `pane.focus` and `agent.focus` / `next` / `prev` /
  `select` show a pane: they close it first. Closed, the keyboard goes back
  to the pane. Esc is the mod's to close it with
  (`closeOverlay(props().overlay)`). The block's own content (the
  terminals) stays as it was under it, unseen: a done agent there stays
  unread. One window per block: another `in` the same block replaces it.
  `in: "tab"` closes when another tab is shown. With the block not on
  screen it covers the whole window.
  `openOverlay({ mod: "my-board", kind: "window", key: "board", in: "tab" })`.
  A window can hold a layout, terminals too: a terminal keeps its presses
  (selecting text), so give it a mod block to drag by, a title bar:
  `openOverlay({ kind: "window", key: "t7", width: 600, height: 400, layout: { type: "column", children: [{ type: "block", size: { px: 28 }, content: { mod: "my-titlebar" } }, { type: "block", content: { terminal: "t7" } }] } })`.
- Machine: `exec(cmd, args, { cwd, on, timeout })` (the user's real environment; use this,
  not `process.run`; `on: space.machine` runs there, omitted means local).
  `timeout` is milliseconds, defaults to 30,000 and is capped at 600,000 (10 minutes),
  locally and remotely. It rejects on timeout, if the program cannot start or the machine cannot be reached.
  `qc(args)` runs the core the app found (`qc read <t>` gives a terminal's text;
  `exec("qc", …)` is the same; `hc(args)` is its old name, still there). A mod
  that shows a command to type keeps the name in one place and asks
  `qc(["--version"])` once: `hc …` means a core from before the rename, so show `hc`.
  `home()`, `appHome()`, `playSound("done" | "blocked" | file)`.
  `knownAgents({ on })`: the agents people can start (programs.json's
  `run`), most picked first, each `installed` or not there (asked of the
  shell agents start in; a remote Unix machine's login/interactive shell when supported);
  rejects if the check fails (failed checks are not cached); start one with `argv: agent.run`.
  `pickFolder({ prompt })`: the system's folder picker (here only),
  resolves with the folder or null.
  `pickFiles({ prompt, multiple })`: the system's file picker (here only),
  resolves with the files' paths or null on cancel, and rejects if the picker fails
  or a path cannot be represented as a string.
- Files: `readTextFile(path, { on })` (here, or on that machine),
  `writeTextFile(path, text, expected)` (here only), and
  `watchFolder(dir)` (here only; poll a remote space's folder): resolves with the changed paths the next time anything
  under `dir` changes. On Linux, Git-ignored directories and Git objects are skipped,
  and trees above 4096 non-ignored directories reject the watch; use a timer fallback.
  macOS and Windows watch recursively, including ignored directories.
  A returned root path means refresh everything (the pending paths are bounded).
  At most 64 folders can have pending watches at once; further folders reject.
  Idle watches can be reclaimed to make room, so reload when starting a watch.
  The returned promise also has `cancel()`: keep it and cancel when you stop
  showing the folder. Cancellation resolves with `[]` and releases this call
  without stopping other callers: `const watch = watchFolder(dir); watch.cancel();`.
  Closing a mod copy cancels its pending calls.
  `cx.spawn(async (cx) => { for (;;) { await watchFolder(dir); this.reload(); cx.notify(); } })`.
  Files and Changes coalesce watch events and poll while the window is focused.
  Polling starts at 10 seconds, and both kinds of refresh wait longer after slow Git scans.
- Window title: `setWindowTitle(title)` sets the OS window's title, which window switchers,
  taskbars and time trackers read. The last call wins; `null` restores `Quoterm`. Call it when the
  title changes, not on every render.
- App icon badge: `setBadge(text)` puts `text` on the app's Dock icon (macOS; other platforms
  ignore it), e.g. `setBadge(blocked ? String(blocked) : null)`. The last call wins; `null` or `""`
  clears it.
- `notify({ ..., action: { name, args } })`: the toast runs the command when clicked.
- This copy: `props()`, `shared(key)` / `setShared(key, value)` (every mod
  sees it; setting re-renders all), `nextCommand()` (key commands for this
  mod: `cx.spawn(async (cx) => { for (;;) { const c = await nextCommand(); …; cx.notify(); } })`).

Mods are trusted code: commands and network access (including `fetch`) are unrestricted.
Other built-ins: `localStorage` (shared by mod and props), `console.log`, `fetch`,
`import * as fs from "fs/promises"` (read in home, write under `~/.config/quoterm`).

## The core (`qc`)

`herdr-app --skill` prints the manual for driving this window;
`qc --skill` prints the manual for running and coordinating programs and agents,
including a small skill for the core you can install with the user's permission.
With a core from before the rename, type `hc` for `qc` below.
`herdr-app commands` lists app commands and arguments without needing an open window.

- `qc ls --json`, `qc read t3 --lines 50`, `qc run --json --cwd <dir> --label k=v -- <cmd>`,
  `qc label t3 k=v`, `qc send t3 "text"`, `qc wait t3`. `qc --help` for all.
- Mail (`qc mail send|reply|ack|ls|label`): letters that wait until the agent
  reads them. Mail to you arrives tagged `<qc mail="m42" ... reply="qc mail reply m42">`:
  answer with exactly that command, never a new `qc mail send owner` or `qc send`.
  The person reads theirs in the `mail` mod.
- Items (`qc item add|ls|show|set|comment|ask|link|done|cancel`): work you
  show the person. Ask them with `qc item ask <id> --ask "…" --option "…"`,
  never as text on the screen; their answer comes as mail tagged
  `item="i12"`: read it with `qc item show i12`, act, then `qc mail ack`.
  The person sees them in the `items` mod.
- Other machines: `qc machine ls`; `qc run --on <machine> ...` starts a
  terminal there (`vps/t7`), `qc exec --on <machine> git status` runs one
  command there and prints exactly its output.

## Keep in mind

- A task's `cx` belongs to the copy that started it: `cx.notify()` redraws
  that copy, even when another copy woke it (a shared promise).
- One mod per idea. Don't edit `AGENTS.md` or the `.d.ts` files (the app
  rewrites them). Don't touch other mods unless the request
  needs it.
