//! HERDR: `Canvas` and `canvas(surface)` drawn by GPUI: what a script's 2D context
//! puts on the screen, how it is sampled and blended, and that its pictures leave
//! the window's atlas when nothing draws them any more.

use std::{ops::Deref as _, rc::Rc};

use gpui::{RenderImage, TestAppContext, VisualTestContext};

use crate::{ScriptView, ShellRuntime};

const NEAREST: u32 = 1;
const MULTIPLY: u32 = 2;
const CLAMP: u32 = 4;

const BOARD: &str = r##"
import { div, View, image, Canvas, canvas } from "gpui-kit";
export default class Board extends View {
  init() {
    this.screen = Canvas.screen();
    this.sprite = new Canvas(2, 2);
    this.paint("#ff0000");
    this.sizes = [];
    this.show = true;
    globalThis.board = this;
  }
  paint(color) {
    const s = this.sprite.getContext("2d");
    s.fillStyle = color; s.fillRect(0, 0, 1, 1);
    s.fillStyle = "rgb(0, 0, 255)"; s.fillRect(1, 1, 1, 1);
  }
  draw() {
    const c = this.screen.getContext("2d");
    const k = this.screen.scale;
    c.fillStyle = "#101010"; c.fillRect(0, 0, this.screen.width, this.screen.height);
    c.imageSmoothingEnabled = false;
    c.drawImage(this.sprite, 0, 0, 40 * k, 40 * k);
    c.imageSmoothingEnabled = true;
    c.drawImage(this.sprite, 50 * k, 0, 40 * k, 40 * k);
    c.globalCompositeOperation = "multiply";
    c.globalAlpha = 0.5;
    c.drawImage(this.sprite, 100 * k, 0, 40 * k, 40 * k);
    c.globalCompositeOperation = "source-over";
    c.globalAlpha = 1;
    c.strokeStyle = "#ffffff"; c.beginPath(); c.moveTo(0, 50 * k); c.lineTo(100 * k, 50 * k); c.stroke();
    c.font = "12px sans-serif"; c.fillStyle = "#fff"; c.fillText("hi", 0, 70 * k);
  }
  render() {
    const root = div().size_full().relative()
      .child(image("a.svg").absolute().left(0).top(120).w(20).h(20));
    if (!this.show) return root;
    return root.child(div().absolute().left(0).top(0).w(200).h(100).child(
      canvas(this.screen).size_full().on_size_change((size) => {
        this.sizes.push([size.width, size.height, this.screen.width, this.screen.height, this.screen.visible]);
        this.draw();
      })));
  }
}
"##;

struct Board {
    runtime: Rc<ShellRuntime>,
    context: VisualTestContext,
    view: gpui::Entity<ScriptView>,
    scale: f32,
}

impl Board {
    fn open(cx: &mut TestAppContext) -> Self {
        cx.update(crate::init);
        let dir = tempfile::tempdir().expect("tempdir").keep();
        std::fs::write(
            dir.join("a.svg"),
            r##"<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><rect width="2" height="2" fill="#0f0"/></svg>"##,
        )
        .expect("a.svg");
        cx.update(|cx| cx.set_asset_source(std::sync::Arc::new(crate::AppAssets::new(dir))));
        let runtime = ShellRuntime::new_isolated().expect("runtime");
        cx.update(|cx| runtime.set_global(cx));
        let view_type = runtime.load_source("board.js", BOARD).expect("load");
        let for_view = Rc::clone(&runtime);
        let window = cx.add_window(move |window, cx| {
            let object = for_view
                .instantiate(&view_type, window, cx)
                .expect("instantiate");
            ScriptView::new(for_view, object)
        });
        let view = window.root(cx).expect("root");
        let mut context = VisualTestContext::from_window(*window.deref(), cx);
        let scale = context.update(|window, _| window.scale_factor());
        let mut board = Self {
            runtime,
            context,
            view,
            scale,
        };
        board.frame();
        board
    }

    /// Draws until nothing more changes: the size callback draws, its flush asks
    /// for the next frame.
    fn frame(&mut self) {
        for _ in 0..3 {
            self.context.update(|window, cx| window.draw(cx).clear(cx));
            self.context.run_until_parked();
        }
    }

    fn eval<T: for<'js> rquickjs::FromJs<'js> + 'static>(&mut self, source: &str) -> T {
        let runtime = Rc::clone(&self.runtime);
        let source = source.to_owned();
        self.context
            .update(|window, cx| runtime.eval_for_test(&source, window, cx))
    }

    /// The polychrome sprites of the last frame: (flags, left edge in window pixels, width).
    fn sprites(&mut self) -> Vec<(u32, f32, f32)> {
        let scale = self.scale;
        let mut sprites: Vec<(u32, f32, f32)> = self.context.update(|window, _| {
            let flags = window.test_sprite_flags();
            window
                .test_image_sprites()
                .into_iter()
                .zip(flags)
                .map(|((_, bounds, _), flags)| {
                    (
                        flags,
                        bounds.origin.x.0 / scale,
                        bounds.size.width.0 / scale,
                    )
                })
                .collect()
        });
        sprites.sort_by(|a, b| a.1.total_cmp(&b.1).then(a.0.cmp(&b.0)));
        sprites
    }

    /// The pictures the last frame drew, the canvas's and the svg image's.
    fn pictures(&mut self) -> Vec<std::sync::Arc<RenderImage>> {
        self.context.update(|window, _| window.displayed_images())
    }

    fn in_atlas(&mut self, picture: &RenderImage) -> bool {
        self.context
            .update(|window, _| window.has_image_atlas_entry(picture))
    }

    /// Renders the script again, as its own `cx.notify()` would.
    fn refresh(&mut self) {
        let view = self.view.clone();
        self.context
            .update(|_, cx| view.update(cx, |view, cx| view.refresh(cx)));
    }
}

/// A shown canvas is as big as its element in device pixels, told so through
/// its size callback, and visible once painted. Its pictures are drawn at their
/// place, nearest when smoothing is off and multiplied with `multiply`; an
/// ordinary image beside it is drawn as before, with none of a canvas's flags.
#[gpui::test]
fn a_canvas_draws_its_pictures_sampled_and_blended_as_the_script_asked(cx: &mut TestAppContext) {
    let mut board = Board::open(cx);
    let scale = board.scale;
    let sizes: Vec<Vec<f64>> = board.eval("board.sizes.map((s) => s.map(Number))");
    assert_eq!(sizes.len(), 1, "told once: {sizes:?}");
    let device = |v: f32| f64::from((v * scale).round());
    assert_eq!(
        sizes[0],
        vec![200., 100., device(200.), device(100.), 1.],
        "logical size, device size, painted"
    );
    let visible: bool = board.eval("board.screen.visible");
    assert!(visible, "painted since its last change: visible");

    let sprites = board.sprites();
    let at = |x: f32| {
        sprites
            .iter()
            .find(|s| (s.1 - x).abs() < 0.01 && s.2 == 40.)
            .unwrap_or_else(|| panic!("no sprite at {x}: {sprites:?}"))
    };
    assert_eq!(at(0.).0, CLAMP | NEAREST, "smoothing off: nearest");
    assert_eq!(at(50.).0, CLAMP, "smoothing on: smoothed within its tile");
    assert_eq!(
        at(100.).0,
        CLAMP | MULTIPLY,
        "multiply: blended with what is under it"
    );
    for x in [0., 50., 100.] {
        assert_eq!(at(x).2, 40., "drawn at the size asked");
    }
    let image = sprites
        .iter()
        .find(|s| s.2 == 20.)
        .expect("the ordinary image");
    assert_eq!(
        image.0 & (CLAMP | MULTIPLY),
        0,
        "an ordinary image keeps its own path: {sprites:?}"
    );
    assert_eq!(sprites.len(), 4, "{sprites:?}");

    // The same frame again: nothing new reaches the atlas.
    let ids = |pictures: Vec<std::sync::Arc<RenderImage>>| {
        let mut ids: Vec<_> = pictures.iter().map(|p| p.id).collect();
        ids.sort();
        ids
    };
    let before = ids(board.pictures());
    board.eval::<()>("board.draw()");
    board.frame();
    assert_eq!(
        ids(board.pictures()),
        before,
        "an unchanged sprite is the same picture"
    );
}

/// A canvas's pictures leave the window's atlas once nothing draws them: the old
/// picture of a sprite that changed, and every picture of a canvas let go.
#[gpui::test]
fn a_canvas_lets_go_of_pictures_nothing_draws(cx: &mut TestAppContext) {
    let mut board = Board::open(cx);
    let first = board.pictures();
    assert_eq!(
        first.len(),
        2,
        "the svg image and one picture of the sprite"
    );
    assert!(first.iter().all(|p| board.in_atlas(p)));
    board.eval::<()>(r##"board.paint("#00ff00"); board.draw()"##);
    board.frame();
    let second = board.pictures();
    assert_eq!(second.len(), 2);
    let old: Vec<_> = first
        .iter()
        .filter(|p| !second.iter().any(|q| q.id == p.id))
        .cloned()
        .collect();
    assert_eq!(old.len(), 1, "the changed sprite is a new picture");
    assert!(!board.in_atlas(&old[0]), "its old picture left the atlas");

    let sprite: Vec<_> = second
        .iter()
        .filter(|p| !first.iter().any(|q| q.id == p.id))
        .cloned()
        .collect();
    board.eval::<()>("board.sprite.release(); board.draw = () => {}; board.screen.getContext('2d').fillRect(0, 0, 1e6, 1e6)");
    board.frame();
    board.frame();
    assert!(
        !board.in_atlas(&sprite[0]),
        "a released canvas leaves nothing behind"
    );
    assert_eq!(board.pictures().len(), 1, "only the svg image");
    assert_eq!(
        board.sprites().iter().filter(|s| s.0 & CLAMP != 0).count(),
        0
    );
}

/// A shown canvas that stops being painted is not visible after a moment, and
/// says so to a script that asks.
#[gpui::test]
fn a_canvas_out_of_the_layout_is_not_visible(cx: &mut TestAppContext) {
    let mut board = Board::open(cx);
    assert!(board.eval::<bool>("board.screen.visible"));
    board.eval::<()>("board.show = false");
    board.refresh();
    board.frame();
    // Changed while out of the layout: past the grace period, hidden. The period is
    // wall-clock time, as a script's frame timers are.
    board.eval::<()>(r##"board.paint("#0000ff"); board.draw()"##);
    board.frame();
    assert!(
        board.eval::<bool>("board.screen.visible"),
        "just changed: still visible for a moment"
    );
    std::thread::sleep(std::time::Duration::from_millis(300));
    assert!(
        !board.eval::<bool>("board.screen.visible"),
        "not painted: hidden"
    );
}

/// The 2D context reads colours as CSS does, measures text with the window's
/// fonts and reads its pixels back.
#[gpui::test]
fn the_context_parses_colors_measures_text_and_reads_pixels(cx: &mut TestAppContext) {
    let mut board = Board::open(cx);
    let pixels: Vec<u8> = board.eval(
        r##"(() => {
          const c = new __canvas_api.Canvas(6, 1).getContext("2d");
          const colors = ["#f00", "#00ff0080", "rgb(0 0 255)", "rgba(255, 255, 255, 0.5)", "hsl(120, 100%, 50%)", "teal"];
          colors.forEach((color, x) => { c.fillStyle = color; c.fillRect(x, 0, 1, 1); });
          c.fillStyle = "not a colour"; // ignored, as in a browser
          return Array.from(c.getImageData(0, 0, 6, 1).data);
        })()"##,
    );
    assert_eq!(
        pixels,
        vec![
            255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 255, 255, 255, 255, 128, 0, 255, 0, 255, 0,
            128, 128, 255
        ]
    );
    // Text is measured with the platform's fonts; the canvas is checked on macOS.
    if !cfg!(target_os = "macos") {
        return;
    }
    let widths: Vec<f64> = board.eval(
        r#"(() => {
          const c = board.screen.getContext("2d");
          c.font = "12px monospace";
          return [c.measureText("").width, c.measureText("ab").width, c.measureText("abcd").width];
        })()"#,
    );
    assert_eq!(widths[0], 0.);
    assert!(widths[1] > 0., "{widths:?}");
    assert!(
        (widths[2] - 2. * widths[1]).abs() < 0.5,
        "monospace: twice the width: {widths:?}"
    );
}

/// drawImage's three forms and fillRect land where the transform puts them (their fast path
/// writes the commands itself).
#[gpui::test]
fn draw_image_and_fill_rect_follow_the_arguments_and_the_transform(cx: &mut TestAppContext) {
    let mut board = Board::open(cx);
    let pixels: Vec<u8> = board.eval(
        r##"(() => {
          const { Canvas } = __canvas_api;
          const s = new Canvas(2, 1), sc = s.getContext("2d");
          sc.fillStyle = "#f00"; sc.fillRect(0, 0, 1, 1);
          sc.fillStyle = "#00f"; sc.fillRect(1, 0, 1, 1);
          const c = new Canvas(10, 1).getContext("2d");
          c.imageSmoothingEnabled = false;
          c.translate(1, 0);
          c.drawImage(s, 0, 0);                   // 3 arguments: its own size, moved by 1
          c.drawImage(sc, 2, 0, 2, 1);            // 5 arguments; a context stands for its canvas
          c.resetTransform();
          c.drawImage(s, 1, 0, 1, 1, 5, 0, 1, 1); // 9 arguments: only the blue pixel
          c.scale(2, 1);
          c.fillStyle = "#0f0"; c.fillRect(3.5, 0, 1, 1); // x 7 and 8
          return Array.from(c.getImageData(0, 0, 10, 1).data);
        })()"##,
    );
    let px = |x: usize| &pixels[x * 4..x * 4 + 4];
    let (red, blue, green, none) = (
        [255, 0, 0, 255],
        [0, 0, 255, 255],
        [0, 255, 0, 255],
        [0, 0, 0, 0],
    );
    let want: [[u8; 4]; 10] = [none, red, blue, red, blue, blue, none, green, green, none];
    for (x, w) in want.iter().enumerate() {
        assert_eq!(px(x), w, "pixel {x}: {pixels:?}");
    }
}

/// Strokes and fills a browser would draw or skip quietly paint without
/// stalling GPUI's dasher (all-zero dashes, a dash far finer than its line)
/// and without points lyon can't take (NaN, Infinity).
#[gpui::test]
fn odd_strokes_paint_without_stalling_or_panicking(cx: &mut TestAppContext) {
    let mut board = Board::open(cx);
    board.eval::<()>(
        r##"(() => {
          board.draw = () => {
            const c = board.screen.getContext("2d");
            c.strokeStyle = "#fff"; c.fillStyle = "#fff";
            c.setLineDash([0, 0]); c.beginPath(); c.moveTo(0, 0); c.lineTo(100, 0); c.stroke();
            c.setLineDash([0.001, 0.001]); c.beginPath(); c.moveTo(0, 0); c.lineTo(1e7, 0); c.stroke();
            c.setLineDash([]);
            c.beginPath(); c.moveTo(0, 0); c.lineTo(NaN, 5); c.lineTo(5, Infinity); c.lineTo(10, 10); c.stroke(); c.fill();
            c.beginPath(); c.arc(NaN, 0, 5, 0, 7); c.rect(0, 0, Infinity, 1); c.fill();
          };
          board.draw();
        })()"##,
    );
    board.frame();
    let visible: bool = board.eval("board.screen.visible");
    assert!(visible, "painted");
}

/// A canvas nothing refers to any more is let go once QuickJS collects it, as
/// a browser does: a sprite cache a mod clears doesn't keep its pictures until
/// the mod's memory runs out. With and without a context (a cycle the
/// collector finds); one released by hand is released once.
#[gpui::test]
fn canvases_nothing_refers_to_are_let_go(cx: &mut TestAppContext) {
    let mut board = Board::open(cx);
    let start = board.runtime.canvases().count();
    let _: i32 = board.eval(
        "{ const Canvas = board.sprite.constructor; \
           for (let i = 0; i < 500; i++) new Canvas(16, 36); } 0",
    );
    board.frame();
    assert_eq!(board.runtime.canvases().count(), start, "dropped canvases");

    let _: i32 = board.eval(
        "(() => { const Canvas = board.sprite.constructor; const cache = new Map(); \
           for (let i = 0; i < 500; i++) { const c = new Canvas(16, 36); \
             c.getContext('2d').fillRect(0, 0, 4, 4); cache.set(i, c); } \
           cache.clear(); })(); \
         (() => { const junk = []; for (let i = 0; i < 200000; i++) junk.push({ i }); })(); 0",
    );
    board.frame();
    assert_eq!(board.runtime.canvases().count(), start, "a cleared cache's canvases");

    let _: i32 = board.eval(
        "{ const Canvas = board.sprite.constructor; globalThis.kept = new Canvas(4, 4); \
           const gone = new Canvas(4, 4); gone.release(); gone.release(); } 0",
    );
    board.frame();
    assert_eq!(board.runtime.canvases().count(), start + 1, "a kept canvas stays");
}

/// A canvas's pixels are the app's memory, not QuickJS's, so a mod that drops
/// a big canvas each turn would pass its limit before QuickJS thought of
/// collecting anything: the canvases made since the last collection ask for
/// one, and the next turn finds room. 200 turns of a 4 MB canvas (800 MB in
/// all, three times the limit), each with a context (a cycle), and no other
/// garbage to wake the collector.
#[gpui::test]
fn big_dropped_canvases_are_collected_before_the_limit(cx: &mut TestAppContext) {
    let mut board = Board::open(cx);
    let start = board.runtime.canvases().count();
    let made: i32 = board.eval("globalThis.made = 0; 0");
    assert_eq!(made, 0);
    for _ in 0..200 {
        let _: i32 = board.eval(
            "(() => { const c = new (board.sprite.constructor)(1024, 1024); \
               c.getContext('2d').fillRect(0, 0, 1, 1); made++; })(); 0",
        );
    }
    let made: i32 = board.eval("made");
    assert_eq!(made, 200, "every canvas was made");
    assert!(
        board.runtime.canvases().count() < start + 40,
        "dropped canvases pile up: {}",
        board.runtime.canvases().count()
    );
}
