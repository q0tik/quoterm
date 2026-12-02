# Office in a web view: the stopped design (2026-12-02)

Kept for the record. The pixel office was removed from Quoterm on 2026-12-02
(CEO decision) before this design was built. The last code with the office is
tag `archive/pixel-office-2026-12-02` (master at 0848cc4). Nothing here is
built or shipped.

## The idea

Show Orca's Pixel Office renderer itself in Quoterm, in a native web view,
instead of the mod's own scene. Then one office would serve both products.
The plugin was `orca-pixel-office`, `pixel-office-v4` at 3d41b9b (version
0.7.8, what the owner ran in Orca as a dev plugin).

- **Embedding (macOS).** wry 0.57 (WKWebView) as a child NSView of the GPUI
  window (`build_as_child`). A mod element `webview(state)` inserts a hitbox.
  After every frame (a small GPUI hook) the app reads the drawn hitboxes:
  no hitbox means hidden (another tab, a closed panel), so `set_visible(false)`;
  otherwise the frame follows the hitbox and its content mask.
- **Layers above it.** A native view always draws over GPUI. An occluding
  hitbox drawn later that overlaps the view (palette, menu, toast, Settings)
  would hide it, and GPUI would draw its last snapshot (`takeSnapshot`) in its
  place. `window.refresh()` repaints cached views when this switches.
- **App zoom.** `pageZoom = zoom` plus `devicePixelRatio = backing × zoom`
  injected into the page: WebKit, unlike Chromium (Orca), keeps
  `devicePixelRatio` at 2 under `pageZoom` (probe below). Without the
  override a 1.2 zoom blurs the canvas.
- **Data.** The plugin's editor page (`plugin/editor/main.ts`) is a canvas
  that talks only to a global `orca`: `orca.plugin.request/on`
  (`office.desks`, `office.extras`, `office.mail`, `office.chat`,
  `office.openBot`, `office.openWorker`), `orca.storage` and `fetch('../office/*')`.
  A shim of `window.orca` would forward these as IPC to the mod. The mod
  would build `Desk`/`Extras`/`Mail` in the plugin's format from
  `qc bots`/`qc item ls`, `terminals()`/`agents()`/`spaces()` and the mail
  bar's letters. The plugin itself needed no change.
- **Bridge and safety.** Page → `window.ipc.postMessage` → the mod's
  `on_message`, with a whitelist of office requests; mod → page through
  `evaluate_script`. Navigation limited to the app's own scheme, no new
  windows, CSP without network, `office/*` served from `~/.config/quoterm/office`
  then the built-in packs.
- **Windows, Linux.** wry only under `cfg(target_os = "macos")`. WebView2 as a
  child HWND sits under GPUI's topmost DirectComposition target; wry on Linux
  needs GTK, which GPUI does not run. The old scene would have stayed there.

## The probe (`probe.swift`)

A borderless 300×200 WKWebView, nearly transparent, never focused:

```
dpr=2 iw=300 vis=visible raf/s=30 timer/s=11
== pageZoom 1.2
dpr=2 iw=249 vis=visible raf/s=30 timer/s=11      <- dpr stays 2
== hidden (isHidden = true)
dpr=2 iw=249 vis=hidden raf/s=0 timer/s=1         <- rAF stops, timers 1/s
== shown
dpr=2 iw=249 vis=visible raf/s=32 timer/s=12
== window orderOut
dpr=2 iw=249 vis=hidden raf/s=0 timer/s=1
```

Build: `swiftc -O probe.swift -o probe && ./probe`.
