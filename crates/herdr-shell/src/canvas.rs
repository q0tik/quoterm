//! HERDR: a canvas for mods: the part of HTML's Canvas 2D that pixel art and
//! simple drawing need.
//!
//! A script draws through a `CanvasRenderingContext2D` written in JavaScript
//! (`engine/quickjs/canvas_api.rs`). Each call is a few numbers in one buffer;
//! the buffer crosses into Rust once, when the script's turn ends, and is
//! applied here in order:
//!
//! * a canvas in memory (`new Canvas(w, h)`) is pixels, drawn by tiny-skia:
//!   sprites, tiles, scratch pictures. A picture of it is made for the GPU only
//!   when it is drawn onto a shown canvas, and again only after it changed;
//! * a shown canvas (`Canvas.screen()`, put in the layout with `canvas(surface)`)
//!   is a list of draws the GPU paints: `drawImage` is a sprite from the atlas
//!   (nearest-neighbour when smoothing is off), `fillRect` a quad, a stroke a
//!   path, `fillText` GPUI's text. Its size is the element's in device pixels,
//!   so one canvas pixel is one pixel of the screen. Nothing is drawn on the
//!   CPU for it, and the window is asked for a frame only when the list
//!   changed.
//!
//! A shown canvas keeps what was drawn since it was last cleared whole (a
//! `clearRect` or an opaque `fillRect` over all of it, or setting its size).
//! The parts of Canvas 2D it can't do on the GPU are listed where they are
//! refused, and each is reported once.

use std::{
    cell::{Cell, RefCell},
    collections::{HashMap, HashSet},
    hash::{Hash, Hasher},
    rc::Rc,
    sync::Arc,
    time::{Duration, Instant},
};

use gpui::{
    App, Bounds, Element, ElementId, EntityId, FontStyle, FontWeight, GlobalElementId, Hsla,
    InspectorElementId, IntoElement, LayoutId, Pixels, Position, RenderImage, Rgba, SharedString,
    Style, TextAlign, TextRun, Window, point, px, size,
};
use tiny_skia as sk;

/// The ops a flush carries, each followed by its numbers.
pub(crate) mod op {
    /// `[id, w, h]`: a new size, cleared.
    pub const SIZE: u32 = 1;
    /// `[id, x, y, w, h, rgba, alpha, composite]`.
    pub const FILL_RECT: u32 = 2;
    /// `[id, x, y, w, h]`.
    pub const CLEAR_RECT: u32 = 3;
    /// `[id, source, sx, sy, sw, sh, dx, dy, dw, dh, alpha, composite, smooth]`.
    pub const DRAW_IMAGE: u32 = 4;
    /// `[id, rgba, alpha, composite, width, dashes, ...dash, points, (kind, x, y)...]`.
    pub const STROKE: u32 = 5;
    /// `[id, text, font, x, y, rgba, alpha, composite, align, baseline]`
    /// (text and font index the flush's strings).
    pub const FILL_TEXT: u32 = 6;
    /// `[id, rgba, alpha, composite, points, (kind, x, y)...]`.
    pub const FILL_PATH: u32 = 7;
}

/// `globalCompositeOperation`, as the script numbers it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Composite {
    SourceOver,
    Multiply,
    DestinationIn,
    DestinationOut,
    SourceIn,
    SourceAtop,
    DestinationOver,
    Copy,
    Lighter,
    Xor,
    Screen,
    Darken,
    Lighten,
    DestinationAtop,
    SourceOut,
}

impl Composite {
    fn from_number(n: f64) -> Self {
        match n as u32 {
            1 => Self::Multiply,
            2 => Self::DestinationIn,
            3 => Self::DestinationOut,
            4 => Self::SourceIn,
            5 => Self::SourceAtop,
            6 => Self::DestinationOver,
            7 => Self::Copy,
            8 => Self::Lighter,
            9 => Self::Xor,
            10 => Self::Screen,
            11 => Self::Darken,
            12 => Self::Lighten,
            13 => Self::DestinationAtop,
            14 => Self::SourceOut,
            _ => Self::SourceOver,
        }
    }

    fn blend(self) -> sk::BlendMode {
        match self {
            Self::SourceOver => sk::BlendMode::SourceOver,
            Self::Multiply => sk::BlendMode::Multiply,
            Self::DestinationIn => sk::BlendMode::DestinationIn,
            Self::DestinationOut => sk::BlendMode::DestinationOut,
            Self::SourceIn => sk::BlendMode::SourceIn,
            Self::SourceAtop => sk::BlendMode::SourceAtop,
            Self::DestinationOver => sk::BlendMode::DestinationOver,
            Self::Copy => sk::BlendMode::Source,
            Self::Lighter => sk::BlendMode::Plus,
            Self::Xor => sk::BlendMode::Xor,
            Self::Screen => sk::BlendMode::Screen,
            Self::Darken => sk::BlendMode::Darken,
            Self::Lighten => sk::BlendMode::Lighten,
            Self::DestinationAtop => sk::BlendMode::DestinationAtop,
            Self::SourceOut => sk::BlendMode::SourceOut,
        }
    }

    /// Canvas 2D applies these to the whole canvas: outside what was drawn the
    /// source is transparent, which clears the destination there.
    fn clears_outside(self) -> bool {
        matches!(
            self,
            Self::DestinationIn
                | Self::SourceIn
                | Self::Copy
                | Self::DestinationAtop
                | Self::SourceOut
        )
    }
}

/// A font as `ctx.font` names it, resolved to what GPUI has.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct FontSpec {
    /// In canvas (device) pixels.
    pub size: f32,
    pub weight: FontWeight,
    pub style: FontStyle,
    /// The families named, generic ones turned into real ones, in order.
    pub families: Vec<SharedString>,
}

impl FontSpec {
    /// `[style] [variant] [weight] <size>px[/line-height] <family>[, family]...`.
    pub(crate) fn parse(text: &str) -> Option<Self> {
        let mut weight = FontWeight::NORMAL;
        let mut style = FontStyle::Normal;
        let mut rest = text.trim();
        let size = loop {
            let (word, tail) = rest.split_once(char::is_whitespace)?;
            rest = tail.trim_start();
            match word {
                "normal" | "small-caps" => {}
                "italic" => style = FontStyle::Italic,
                "oblique" => style = FontStyle::Oblique,
                "bold" | "bolder" => weight = FontWeight::BOLD,
                "lighter" => weight = FontWeight::LIGHT,
                w if w.parse::<f32>().is_ok() && !w.ends_with("px") => {
                    weight = FontWeight(w.parse::<f32>().ok()?);
                }
                w => {
                    let size = w.split('/').next()?;
                    let (number, unit) = size
                        .find(|c: char| c.is_ascii_alphabetic() || c == '%')
                        .map(|i| size.split_at(i))?;
                    let n = number
                        .parse::<f32>()
                        .ok()
                        .filter(|n| n.is_finite() && *n > 0.)?;
                    break match unit {
                        "px" => n,
                        "pt" => n * 4. / 3.,
                        "em" | "rem" => n * 10.,
                        _ => return None,
                    };
                }
            }
        };
        let families = rest
            .split(',')
            .map(|f| f.trim().trim_matches(|c| c == '"' || c == '\'').trim())
            .filter(|f| !f.is_empty())
            .flat_map(|f| match f {
                "ui-monospace" => vec![".AppleSystemUIFontMonospaced", "SF Mono", "Menlo"],
                "monospace" => vec!["Menlo", "Monaco", "DejaVu Sans Mono", "Consolas"],
                "system-ui" | "ui-sans-serif" | "sans-serif" | "-apple-system" => {
                    vec![".SystemUIFont"]
                }
                "serif" | "ui-serif" => vec!["Times New Roman", "Times"],
                f => vec![f],
            })
            .map(|f| SharedString::from(f.to_owned()))
            .collect::<Vec<_>>();
        if families.is_empty() {
            return None;
        }
        Some(Self {
            size,
            weight,
            style,
            families,
        })
    }

    /// The GPUI font: the first family this machine has, the rest as fallbacks.
    fn font(&self, known: &HashSet<String>) -> gpui::Font {
        let available: Vec<String> = self
            .families
            .iter()
            .filter(|f| f.starts_with('.') || known.contains(f.as_ref()))
            .map(|f| f.to_string())
            .collect();
        let family = available
            .first()
            .cloned()
            .unwrap_or_else(|| ".SystemUIFont".into());
        let mut font = gpui::font(family);
        font.weight = self.weight;
        font.style = self.style;
        if available.len() > 1 {
            font.fallbacks = Some(gpui::FontFallbacks::from_fonts(available[1..].to_vec()));
        }
        font
    }
}

/// A canvas the GPU shows: one picture of a canvas in memory, as one version of
/// it was. A window uploads it once and lets it go from its atlas by itself when
/// neither of its last two frames drew it (see `Window::draw`).
pub(crate) struct Picture {
    image: Arc<RenderImage>,
}

#[derive(Clone)]
enum PathPart {
    Move(f32, f32),
    Line(f32, f32),
    Close,
}

#[derive(Clone)]
enum Draw {
    Rect {
        rect: [f32; 4],
        rgba: u32,
        alpha: f32,
    },
    Image {
        picture: Rc<Picture>,
        dst: [f32; 4],
        nearest: bool,
        alpha: f32,
        multiply: bool,
    },
    Stroke {
        path: Vec<PathPart>,
        width: f32,
        dash: Vec<f32>,
        rgba: u32,
        alpha: f32,
    },
    Fill {
        path: Vec<PathPart>,
        rgba: u32,
        alpha: f32,
    },
    Text {
        text: SharedString,
        font: Rc<FontSpec>,
        x: f32,
        y: f32,
        align: u8,
        baseline: u8,
        rgba: u32,
        alpha: f32,
    },
}

impl Hash for Draw {
    fn hash<H: Hasher>(&self, h: &mut H) {
        let f = |h: &mut H, v: f32| v.to_bits().hash(h);
        let path = |h: &mut H, path: &[PathPart]| {
            for part in path {
                match part {
                    PathPart::Move(x, y) => (0u8, x.to_bits(), y.to_bits()).hash(h),
                    PathPart::Line(x, y) => (1u8, x.to_bits(), y.to_bits()).hash(h),
                    PathPart::Close => 2u8.hash(h),
                }
            }
        };
        match self {
            Draw::Rect { rect, rgba, alpha } => {
                0u8.hash(h);
                rect.iter().for_each(|v| f(h, *v));
                rgba.hash(h);
                f(h, *alpha);
            }
            Draw::Image {
                picture,
                dst,
                nearest,
                alpha,
                multiply,
            } => {
                1u8.hash(h);
                picture.image.id.0.hash(h);
                dst.iter().for_each(|v| f(h, *v));
                (nearest, multiply).hash(h);
                f(h, *alpha);
            }
            Draw::Stroke {
                path: p,
                width,
                dash,
                rgba,
                alpha,
            } => {
                2u8.hash(h);
                path(h, p);
                f(h, *width);
                dash.iter().for_each(|v| f(h, *v));
                rgba.hash(h);
                f(h, *alpha);
            }
            Draw::Fill {
                path: p,
                rgba,
                alpha,
            } => {
                3u8.hash(h);
                path(h, p);
                rgba.hash(h);
                f(h, *alpha);
            }
            Draw::Text {
                text,
                font,
                x,
                y,
                align,
                baseline,
                rgba,
                alpha,
            } => {
                4u8.hash(h);
                text.hash(h);
                f(h, font.size);
                font.families.hash(h);
                f(h, font.weight.0);
                f(h, *x);
                f(h, *y);
                (align, baseline, rgba).hash(h);
                f(h, *alpha);
            }
        }
    }
}

struct Memory {
    pixmap: Option<sk::Pixmap>,
    /// Bumped by every change: a picture of an older version is stale.
    version: u64,
    picture: Option<(u64, Rc<Picture>)>,
}

struct Screen {
    draws: Vec<Draw>,
    /// The views that showed it: a change asks them for a frame.
    viewers: Vec<EntityId>,
    /// The list the views were last asked to show.
    notified: u64,
    /// Device pixels per window pixel where it was last shown.
    scale: f32,
    /// Asked for a frame and not shown since: a hidden canvas.
    unpainted_since: Option<Instant>,
    painted: bool,
    /// The size last reported to the script.
    reported: Option<(u32, u32)>,
}

enum Surface {
    Memory(Memory),
    Screen(Screen),
}

struct Canvas {
    width: u32,
    height: u32,
    surface: Surface,
}

/// The biggest canvas in memory: 64 Mpx (256 MB) is more than any picture a mod
/// shows, and refusing beats an allocation that takes the app down.
pub(crate) const MAX_PIXELS: u64 = 64 * 1024 * 1024;

/// How long a shown canvas may go without being painted, after it changed,
/// before it counts as hidden.
const HIDDEN_AFTER: Duration = Duration::from_millis(250);

/// Every canvas of one runtime.
pub(crate) struct CanvasStore {
    canvases: RefCell<HashMap<u32, Canvas>>,
    next: Cell<u32>,
    notifier: RefCell<Option<async_channel::Sender<EntityId>>>,
    pending: RefCell<Vec<EntityId>>,
    fonts: RefCell<HashMap<String, Option<Rc<FontSpec>>>>,
    known_fonts: RefCell<Option<Rc<HashSet<String>>>>,
    warned: RefCell<HashSet<&'static str>>,
}

impl Default for CanvasStore {
    fn default() -> Self {
        Self {
            canvases: RefCell::default(),
            next: Cell::new(1),
            notifier: RefCell::default(),
            pending: RefCell::default(),
            fonts: RefCell::default(),
            known_fonts: RefCell::default(),
            warned: RefCell::default(),
        }
    }
}

fn unpack(rgba: u32) -> (u8, u8, u8, u8) {
    (
        (rgba >> 24) as u8,
        (rgba >> 16) as u8,
        (rgba >> 8) as u8,
        rgba as u8,
    )
}

fn hsla(rgba: u32, alpha: f32) -> Hsla {
    let (r, g, b, a) = unpack(rgba);
    Hsla::from(Rgba {
        r: r as f32 / 255.,
        g: g as f32 / 255.,
        b: b as f32 / 255.,
        a: a as f32 / 255. * alpha.clamp(0., 1.),
    })
}

fn sk_paint(rgba: u32, alpha: f32, composite: Composite) -> sk::Paint<'static> {
    let (r, g, b, a) = unpack(rgba);
    let mut paint = sk::Paint::default();
    paint.set_color_rgba8(r, g, b, (a as f32 * alpha.clamp(0., 1.)).round() as u8);
    paint.blend_mode = composite.blend();
    paint.anti_alias = true;
    paint
}

/// A rectangle with its width and height made positive, or none when empty.
fn normalized(x: f32, y: f32, w: f32, h: f32) -> Option<[f32; 4]> {
    let (x, w) = if w < 0. { (x + w, -w) } else { (x, w) };
    let (y, h) = if h < 0. { (y + h, -h) } else { (y, h) };
    (w > 0. && h > 0. && [x, y, w, h].iter().all(|v| v.is_finite())).then_some([x, y, w, h])
}

/// Reads the numbers of one flush, failing on a short buffer.
struct Reader<'a> {
    ops: &'a [f64],
    at: usize,
}

impl Reader<'_> {
    fn f(&mut self) -> Result<f32, String> {
        let v = *self
            .ops
            .get(self.at)
            .ok_or("a canvas command ended early")?;
        self.at += 1;
        Ok(v as f32)
    }
    fn u(&mut self) -> Result<u32, String> {
        let v = *self
            .ops
            .get(self.at)
            .ok_or("a canvas command ended early")?;
        self.at += 1;
        Ok(v as u32)
    }
    fn path(&mut self) -> Result<Vec<PathPart>, String> {
        let n = self.u()? as usize;
        if n > self.ops.len() {
            return Err("a canvas path is longer than its command".into());
        }
        let mut out = Vec::with_capacity(n);
        for _ in 0..n {
            let kind = self.u()?;
            let (x, y) = (self.f()?, self.f()?);
            out.push(match kind {
                0 => PathPart::Move(x, y),
                1 => PathPart::Line(x, y),
                _ => PathPart::Close,
            });
        }
        Ok(out)
    }
}

fn sk_path(parts: &[PathPart]) -> Option<sk::Path> {
    let mut b = sk::PathBuilder::new();
    for part in parts {
        match *part {
            PathPart::Move(x, y) => b.move_to(x, y),
            PathPart::Line(x, y) => b.line_to(x, y),
            PathPart::Close => b.close(),
        }
    }
    b.finish()
}

impl CanvasStore {
    /// A new canvas: in memory (`shown` false) or shown on the screen.
    pub(crate) fn create(&self, width: u32, height: u32, shown: bool) -> Result<u32, String> {
        let id = self.next.get();
        self.next.set(id.wrapping_add(1).max(1));
        let surface = if shown {
            Surface::Screen(Screen {
                draws: Vec::new(),
                viewers: Vec::new(),
                notified: 0,
                scale: 1.,
                unpainted_since: None,
                painted: false,
                reported: None,
            })
        } else {
            Surface::Memory(Memory {
                pixmap: None,
                version: 0,
                picture: None,
            })
        };
        let mut canvas = Canvas {
            width: 0,
            height: 0,
            surface,
        };
        Self::resize(&mut canvas, width, height)?;
        self.canvases.borrow_mut().insert(id, canvas);
        Ok(id)
    }

    /// Frees a canvas the script let go. Its pictures leave the atlas once no
    /// shown canvas draws them.
    pub(crate) fn release(&self, id: u32) {
        let removed = self.canvases.borrow_mut().remove(&id);
        drop(removed);
    }

    #[cfg(test)]
    pub(crate) fn count(&self) -> usize {
        self.canvases.borrow().len()
    }

    fn resize(canvas: &mut Canvas, width: u32, height: u32) -> Result<(), String> {
        match &mut canvas.surface {
            Surface::Memory(memory) => {
                if width as u64 * height as u64 > MAX_PIXELS {
                    return Err(format!("a canvas of {width}×{height} is too big"));
                }
                memory.pixmap = sk::Pixmap::new(width, height);
                memory.version += 1;
                canvas.width = width;
                canvas.height = height;
            }
            // A shown canvas takes its size from where it is shown; setting it clears it.
            Surface::Screen(screen) => screen.draws.clear(),
        }
        Ok(())
    }

    /// The canvas's size, in its own pixels, and for a shown one the device
    /// pixels per window pixel and whether it is on the screen.
    pub(crate) fn info(&self, id: u32) -> Option<(u32, u32, f32, bool)> {
        let canvases = self.canvases.borrow();
        let canvas = canvases.get(&id)?;
        Some(match &canvas.surface {
            Surface::Memory(_) => (canvas.width, canvas.height, 1., false),
            Surface::Screen(s) => (
                canvas.width,
                canvas.height,
                s.scale,
                s.painted && s.unpainted_since.is_none_or(|t| t.elapsed() < HIDDEN_AFTER),
            ),
        })
    }

    fn warn(&self, what: &'static str) {
        if self.warned.borrow_mut().insert(what) {
            tracing::warn!("canvas: {what}");
        }
    }

    /// Applies one flush: the commands of every canvas, in the order drawn.
    pub(crate) fn apply(&self, ops: &[f64], strings: &[String]) -> Result<(), String> {
        let mut r = Reader { ops, at: 0 };
        let mut touched: Vec<u32> = Vec::new();
        while r.at < ops.len() {
            let code = r.u()?;
            let id = r.u()?;
            if touched.last() != Some(&id) && !touched.contains(&id) {
                touched.push(id);
            }
            match code {
                op::SIZE => {
                    let (w, h) = (r.u()?, r.u()?);
                    if let Some(canvas) = self.canvases.borrow_mut().get_mut(&id) {
                        Self::resize(canvas, w, h)?;
                    }
                }
                op::FILL_RECT => {
                    let rect = (r.f()?, r.f()?, r.f()?, r.f()?);
                    let (rgba, alpha, comp) =
                        (r.u()?, r.f()?, Composite::from_number(r.f()? as f64));
                    self.fill_rect(id, rect, rgba, alpha, comp);
                }
                op::CLEAR_RECT => {
                    let rect = (r.f()?, r.f()?, r.f()?, r.f()?);
                    self.clear_rect(id, rect);
                }
                op::DRAW_IMAGE => {
                    let source = r.u()?;
                    let src = [r.f()?, r.f()?, r.f()?, r.f()?];
                    let dst = [r.f()?, r.f()?, r.f()?, r.f()?];
                    let (alpha, comp, smooth) =
                        (r.f()?, Composite::from_number(r.f()? as f64), r.u()? != 0);
                    self.draw_image(id, source, src, dst, alpha, comp, smooth);
                }
                op::STROKE => {
                    let (rgba, alpha, comp, width) = (
                        r.u()?,
                        r.f()?,
                        Composite::from_number(r.f()? as f64),
                        r.f()?,
                    );
                    let dashes = r.u()? as usize;
                    if dashes > ops.len() {
                        return Err("a canvas dash list is longer than its command".into());
                    }
                    let dash = (0..dashes).map(|_| r.f()).collect::<Result<Vec<_>, _>>()?;
                    let path = r.path()?;
                    self.stroke(id, path, width, dash, rgba, alpha, comp);
                }
                op::FILL_PATH => {
                    let (rgba, alpha, comp) =
                        (r.u()?, r.f()?, Composite::from_number(r.f()? as f64));
                    let path = r.path()?;
                    self.fill_path(id, path, rgba, alpha, comp);
                }
                op::FILL_TEXT => {
                    let (text, font) = (r.u()? as usize, r.u()? as usize);
                    let (x, y) = (r.f()?, r.f()?);
                    let (rgba, alpha, comp) =
                        (r.u()?, r.f()?, Composite::from_number(r.f()? as f64));
                    let (align, baseline) = (r.u()? as u8, r.u()? as u8);
                    let text = strings.get(text).ok_or("fillText: no such text")?;
                    let font = strings.get(font).ok_or("fillText: no such font")?;
                    let Some(font) = self.font(font) else {
                        self.warn("fillText: a font it can't read is skipped");
                        continue;
                    };
                    if comp != Composite::SourceOver {
                        self.warn("fillText draws over (source-over) whatever globalCompositeOperation says");
                    }
                    self.text(id, text, font, x, y, align, baseline, rgba, alpha);
                }
                other => return Err(format!("unknown canvas command {other}")),
            }
        }
        self.after_change(&touched);
        Ok(())
    }

    fn font(&self, text: &str) -> Option<Rc<FontSpec>> {
        self.fonts
            .borrow_mut()
            .entry(text.to_owned())
            .or_insert_with(|| FontSpec::parse(text).map(Rc::new))
            .clone()
    }

    /// Shown canvases whose list changed ask the views that show them for a frame.
    fn after_change(&self, touched: &[u32]) {
        let mut canvases = self.canvases.borrow_mut();
        let mut wake = Vec::new();
        for id in touched {
            let Some(Canvas {
                surface: Surface::Screen(screen),
                ..
            }) = canvases.get_mut(id)
            else {
                continue;
            };
            let mut h = std::collections::hash_map::DefaultHasher::new();
            screen.draws.hash(&mut h);
            let hash = h.finish();
            if hash == screen.notified {
                continue;
            }
            screen.notified = hash;
            screen.unpainted_since.get_or_insert_with(Instant::now);
            wake.extend(screen.viewers.iter().copied());
        }
        drop(canvases);
        if wake.is_empty() {
            return;
        }
        match &*self.notifier.borrow() {
            Some(tx) => wake.into_iter().for_each(|id| {
                let _ = tx.try_send(id);
            }),
            None => self.pending.borrow_mut().extend(wake),
        }
    }

    fn with_memory<R>(&self, id: u32, body: impl FnOnce(&mut sk::Pixmap) -> R) -> Option<R> {
        let mut canvases = self.canvases.borrow_mut();
        let Canvas {
            surface: Surface::Memory(memory),
            ..
        } = canvases.get_mut(&id)?
        else {
            return None;
        };
        let pixmap = memory.pixmap.as_mut()?;
        memory.version += 1;
        Some(body(pixmap))
    }

    fn with_screen(&self, id: u32, body: impl FnOnce(&mut Screen, u32, u32)) {
        if let Some(Canvas {
            surface: Surface::Screen(screen),
            width,
            height,
        }) = self.canvases.borrow_mut().get_mut(&id)
        {
            body(screen, *width, *height);
        }
    }

    fn is_screen(&self, id: u32) -> bool {
        matches!(
            self.canvases.borrow().get(&id),
            Some(Canvas {
                surface: Surface::Screen(_),
                ..
            })
        )
    }

    /// Clears what an unbounded composite leaves outside the drawn rectangle.
    fn clear_outside(pixmap: &mut sk::Pixmap, rect: [f32; 4]) {
        let (w, h) = (pixmap.width() as f32, pixmap.height() as f32);
        let mut paint = sk::Paint::default();
        paint.blend_mode = sk::BlendMode::Clear;
        let [x, y, rw, rh] = rect;
        let parts = [
            (0., 0., w, y),
            (0., y + rh, w, h - y - rh),
            (0., y, x, rh),
            (x + rw, y, w - x - rw, rh),
        ];
        for (px_, py_, pw, ph) in parts {
            if let Some(r) = sk::Rect::from_xywh(px_, py_, pw, ph) {
                pixmap.fill_rect(r, &paint, sk::Transform::identity(), None);
            }
        }
    }

    fn fill_rect(
        &self,
        id: u32,
        (x, y, w, h): (f32, f32, f32, f32),
        rgba: u32,
        alpha: f32,
        comp: Composite,
    ) {
        let Some(rect) = normalized(x, y, w, h) else {
            return;
        };
        if self.is_screen(id) {
            self.with_screen(id, |screen, width, height| {
                let opaque = (rgba & 0xff) == 0xff && alpha >= 1.;
                let covers = rect[0] <= 0.
                    && rect[1] <= 0.
                    && rect[0] + rect[2] >= width as f32
                    && rect[1] + rect[3] >= height as f32;
                if opaque && covers && comp == Composite::SourceOver {
                    screen.draws.clear();
                }
                screen.draws.push(Draw::Rect { rect, rgba, alpha });
            });
            if comp != Composite::SourceOver {
                self.warn("fillRect on a shown canvas draws over (source-over) whatever globalCompositeOperation says");
            }
            return;
        }
        self.with_memory(id, |pixmap| {
            if let Some(r) = sk::Rect::from_xywh(rect[0], rect[1], rect[2], rect[3]) {
                pixmap.fill_rect(
                    r,
                    &sk_paint(rgba, alpha, comp),
                    sk::Transform::identity(),
                    None,
                );
            }
            if comp.clears_outside() {
                Self::clear_outside(pixmap, rect);
            }
        });
    }

    fn clear_rect(&self, id: u32, (x, y, w, h): (f32, f32, f32, f32)) {
        let Some(rect) = normalized(x, y, w, h) else {
            return;
        };
        if self.is_screen(id) {
            let mut partial = false;
            self.with_screen(id, |screen, width, height| {
                if rect[0] <= 0.
                    && rect[1] <= 0.
                    && rect[0] + rect[2] >= width as f32
                    && rect[1] + rect[3] >= height as f32
                {
                    screen.draws.clear();
                } else {
                    partial = true;
                }
            });
            if partial {
                self.warn(
                    "clearRect on a shown canvas clears only the whole canvas; a part is skipped",
                );
            }
            return;
        }
        self.with_memory(id, |pixmap| {
            let mut paint = sk::Paint::default();
            paint.blend_mode = sk::BlendMode::Clear;
            if let Some(r) = sk::Rect::from_xywh(rect[0], rect[1], rect[2], rect[3]) {
                pixmap.fill_rect(r, &paint, sk::Transform::identity(), None);
            }
        });
    }

    /// The source rectangle cut to the source's bounds, and the destination cut
    /// with it, as Canvas 2D does.
    fn clip_source(src: [f32; 4], dst: [f32; 4], sw: u32, sh: u32) -> Option<([f32; 4], [f32; 4])> {
        let [sx, sy, sww, shh] = normalized(src[0], src[1], src[2], src[3])?;
        let [dx, dy, dw, dh] = normalized(dst[0], dst[1], dst[2], dst[3])?;
        let (kx, ky) = (dw / sww, dh / shh);
        let x0 = sx.max(0.);
        let y0 = sy.max(0.);
        let x1 = (sx + sww).min(sw as f32);
        let y1 = (sy + shh).min(sh as f32);
        if x1 <= x0 || y1 <= y0 {
            return None;
        }
        Some((
            [x0, y0, x1 - x0, y1 - y0],
            [
                dx + (x0 - sx) * kx,
                dy + (y0 - sy) * ky,
                (x1 - x0) * kx,
                (y1 - y0) * ky,
            ],
        ))
    }

    #[allow(clippy::too_many_arguments)]
    fn draw_image(
        &self,
        id: u32,
        source: u32,
        src: [f32; 4],
        dst: [f32; 4],
        alpha: f32,
        comp: Composite,
        smooth: bool,
    ) {
        if self.is_screen(source) {
            self.warn(
                "drawImage from a shown canvas is skipped: only canvases in memory are sources",
            );
            return;
        }
        let Some((sw, sh)) = self
            .canvases
            .borrow()
            .get(&source)
            .map(|c| (c.width, c.height))
        else {
            return;
        };
        let Some((src, dst)) = Self::clip_source(src, dst, sw, sh) else {
            return;
        };
        if self.is_screen(id) {
            let whole = src == [0., 0., sw as f32, sh as f32];
            let Some(picture) = self.picture(source, (!whole).then_some(src)) else {
                return;
            };
            let multiply = comp == Composite::Multiply;
            if !matches!(comp, Composite::SourceOver | Composite::Multiply) {
                self.warn("drawImage on a shown canvas knows source-over and multiply only; others draw over");
            }
            self.with_screen(id, |screen, _, _| {
                screen.draws.push(Draw::Image {
                    picture,
                    dst,
                    nearest: !smooth,
                    alpha,
                    multiply,
                });
            });
            return;
        }
        // From a canvas in memory to another (or itself: then from a copy).
        let pixels = {
            let canvases = self.canvases.borrow();
            let Some(Canvas {
                surface: Surface::Memory(m),
                ..
            }) = canvases.get(&source)
            else {
                return;
            };
            let Some(pixmap) = m.pixmap.as_ref() else {
                return;
            };
            if source == id {
                Some(pixmap.clone())
            } else {
                None
            }
        };
        let mut canvases = self.canvases.borrow_mut();
        let Some(mut target) = canvases.remove(&id) else {
            return;
        };
        let source_pixmap = match &pixels {
            Some(copy) => Some(copy.as_ref()),
            None => match canvases.get(&source) {
                Some(Canvas {
                    surface: Surface::Memory(m),
                    ..
                }) => m.pixmap.as_ref().map(|p| p.as_ref()),
                _ => None,
            },
        };
        if let (Some(source_pixmap), Surface::Memory(memory)) = (source_pixmap, &mut target.surface)
            && let Some(pixmap) = memory.pixmap.as_mut()
        {
            memory.version += 1;
            let (kx, ky) = (dst[2] / src[2], dst[3] / src[3]);
            let transform =
                sk::Transform::from_row(kx, 0., 0., ky, dst[0] - src[0] * kx, dst[1] - src[1] * ky);
            let quality = if smooth {
                sk::FilterQuality::Bilinear
            } else {
                sk::FilterQuality::Nearest
            };
            let pattern = sk::Pattern::new(
                source_pixmap,
                sk::SpreadMode::Pad,
                quality,
                alpha.clamp(0., 1.),
                transform,
            );
            let paint = sk::Paint {
                shader: pattern,
                blend_mode: comp.blend(),
                anti_alias: true,
                ..Default::default()
            };
            if let Some(r) = sk::Rect::from_xywh(dst[0], dst[1], dst[2], dst[3]) {
                pixmap.fill_rect(r, &paint, sk::Transform::identity(), None);
            }
            if comp.clears_outside() {
                Self::clear_outside(pixmap, dst);
            }
        }
        canvases.insert(id, target);
    }

    #[allow(clippy::too_many_arguments)]
    fn stroke(
        &self,
        id: u32,
        path: Vec<PathPart>,
        width: f32,
        dash: Vec<f32>,
        rgba: u32,
        alpha: f32,
        comp: Composite,
    ) {
        if path.is_empty() || width.is_nan() || width <= 0. {
            return;
        }
        if self.is_screen(id) {
            if comp != Composite::SourceOver {
                self.warn("stroke on a shown canvas draws over (source-over) whatever globalCompositeOperation says");
            }
            self.with_screen(id, |screen, _, _| {
                screen.draws.push(Draw::Stroke {
                    path,
                    width,
                    dash,
                    rgba,
                    alpha,
                })
            });
            return;
        }
        self.with_memory(id, |pixmap| {
            let Some(p) = sk_path(&path) else { return };
            let mut stroke = sk::Stroke {
                width,
                ..Default::default()
            };
            if !dash.is_empty() {
                stroke.dash = sk::StrokeDash::new(dash, 0.);
            }
            pixmap.stroke_path(
                &p,
                &sk_paint(rgba, alpha, comp),
                &stroke,
                sk::Transform::identity(),
                None,
            );
        });
    }

    fn fill_path(&self, id: u32, path: Vec<PathPart>, rgba: u32, alpha: f32, comp: Composite) {
        if path.is_empty() {
            return;
        }
        if self.is_screen(id) {
            if comp != Composite::SourceOver {
                self.warn("fill on a shown canvas draws over (source-over) whatever globalCompositeOperation says");
            }
            self.with_screen(id, |screen, _, _| {
                screen.draws.push(Draw::Fill { path, rgba, alpha })
            });
            return;
        }
        self.with_memory(id, |pixmap| {
            let Some(p) = sk_path(&path) else { return };
            pixmap.fill_path(
                &p,
                &sk_paint(rgba, alpha, comp),
                sk::FillRule::Winding,
                sk::Transform::identity(),
                None,
            );
        });
    }

    #[allow(clippy::too_many_arguments)]
    fn text(
        &self,
        id: u32,
        text: &str,
        font: Rc<FontSpec>,
        x: f32,
        y: f32,
        align: u8,
        baseline: u8,
        rgba: u32,
        alpha: f32,
    ) {
        if !self.is_screen(id) {
            self.warn("fillText on a canvas in memory is skipped: text goes on a shown canvas");
            return;
        }
        let text: SharedString = text.replace(['\n', '\r'], " ").into();
        self.with_screen(id, |screen, _, _| {
            screen.draws.push(Draw::Text {
                text,
                font,
                x,
                y,
                align,
                baseline,
                rgba,
                alpha,
            });
        });
    }

    /// A picture of a canvas in memory for the GPU, made once per version (or a
    /// part of it, for a source rectangle).
    fn picture(&self, id: u32, part: Option<[f32; 4]>) -> Option<Rc<Picture>> {
        let mut canvases = self.canvases.borrow_mut();
        let Canvas {
            surface: Surface::Memory(memory),
            ..
        } = canvases.get_mut(&id)?
        else {
            return None;
        };
        if part.is_none()
            && let Some((version, picture)) = &memory.picture
            && *version == memory.version
        {
            return Some(picture.clone());
        }
        let pixmap = memory.pixmap.as_ref()?;
        let (x, y, w, h) = match part {
            Some([x, y, w, h]) => {
                let (x0, y0) = (x.floor().max(0.) as u32, y.floor().max(0.) as u32);
                let x1 = ((x + w).ceil() as u32).min(pixmap.width());
                let y1 = ((y + h).ceil() as u32).min(pixmap.height());
                (x0, y0, x1.saturating_sub(x0), y1.saturating_sub(y0))
            }
            None => (0, 0, pixmap.width(), pixmap.height()),
        };
        if w == 0 || h == 0 {
            return None;
        }
        // GPUI's pictures are BGRA with straight (not premultiplied) alpha.
        let mut bytes = Vec::with_capacity((w * h * 4) as usize);
        for row in y..y + h {
            for col in x..x + w {
                let p = pixmap.pixel(col, row)?.demultiply();
                bytes.extend_from_slice(&[p.blue(), p.green(), p.red(), p.alpha()]);
            }
        }
        let buffer = image::RgbaImage::from_raw(w, h, bytes)?;
        let image = Arc::new(RenderImage::new([image::Frame::new(buffer)]));
        let picture = Rc::new(Picture { image });
        if part.is_none() {
            memory.picture = Some((memory.version, picture.clone()));
        }
        Some(picture)
    }

    /// `getImageData`: straight RGBA, row by row, zero outside the canvas.
    pub(crate) fn read(&self, id: u32, x: i32, y: i32, w: u32, h: u32) -> Result<Vec<u8>, String> {
        if w as u64 * h as u64 > MAX_PIXELS {
            return Err("getImageData: too big".into());
        }
        let canvases = self.canvases.borrow();
        let canvas = canvases.get(&id).ok_or("getImageData: no such canvas")?;
        let Surface::Memory(memory) = &canvas.surface else {
            return Err(
                "getImageData reads canvases in memory only; a shown canvas is drawn by the GPU"
                    .into(),
            );
        };
        let mut out = vec![0u8; (w * h * 4) as usize];
        let Some(pixmap) = memory.pixmap.as_ref() else {
            return Ok(out);
        };
        for row in 0..h {
            for col in 0..w {
                let (sx, sy) = (x + col as i32, y + row as i32);
                if sx < 0 || sy < 0 {
                    continue;
                }
                if let Some(p) = pixmap.pixel(sx as u32, sy as u32) {
                    let p = p.demultiply();
                    let i = ((row * w + col) * 4) as usize;
                    out[i..i + 4].copy_from_slice(&[p.red(), p.green(), p.blue(), p.alpha()]);
                }
            }
        }
        Ok(out)
    }

    /// `putImageData`: straight RGBA in, replacing what is there.
    pub(crate) fn write(
        &self,
        id: u32,
        x: i32,
        y: i32,
        w: u32,
        h: u32,
        data: &[u8],
    ) -> Result<(), String> {
        if data.len() < (w as usize) * (h as usize) * 4 {
            return Err("putImageData: the data is shorter than its size".into());
        }
        let is_memory = matches!(
            self.canvases.borrow().get(&id),
            Some(Canvas {
                surface: Surface::Memory(_),
                ..
            })
        );
        if !is_memory {
            return Err("putImageData writes canvases in memory only".into());
        }
        self.with_memory(id, |pixmap| {
            let (pw, ph) = (pixmap.width() as i32, pixmap.height() as i32);
            let pixels = pixmap.pixels_mut();
            for row in 0..h as i32 {
                for col in 0..w as i32 {
                    let (dx, dy) = (x + col, y + row);
                    if dx < 0 || dy < 0 || dx >= pw || dy >= ph {
                        continue;
                    }
                    let i = ((row * w as i32 + col) * 4) as usize;
                    let c = sk::ColorU8::from_rgba(data[i], data[i + 1], data[i + 2], data[i + 3]);
                    pixels[(dy * pw + dx) as usize] = c.premultiply();
                }
            }
        });
        Ok(())
    }

    /// `measureText`: the width in canvas pixels, as the shown canvas will draw it.
    pub(crate) fn measure(&self, text: &str, font: &str, window: &Window, cx: &App) -> f32 {
        let Some(font) = self.font(font) else {
            return 0.;
        };
        let scale = window.scale_factor();
        let known = self.known_fonts(cx);
        let gfont = font.font(&known);
        let text: SharedString = text.replace(['\n', '\r'], " ").into();
        let run = TextRun {
            len: text.len(),
            font: gfont,
            color: gpui::black(),
            background_color: None,
            underline: None,
            strikethrough: None,
        };
        let line = window
            .text_system()
            .shape_line(text, px(font.size / scale), &[run], None);
        f32::from(line.width) * scale
    }

    fn known_fonts(&self, cx: &App) -> Rc<HashSet<String>> {
        self.known_fonts
            .borrow_mut()
            .get_or_insert_with(|| Rc::new(cx.text_system().all_font_names().into_iter().collect()))
            .clone()
    }

    /// Starts the task that asks views for frames: once, from the first paint.
    fn ensure_notifier(&self, cx: &mut App) {
        if self.notifier.borrow().is_some() {
            return;
        }
        let (tx, rx) = async_channel::unbounded::<EntityId>();
        for id in self.pending.borrow_mut().drain(..) {
            let _ = tx.try_send(id);
        }
        *self.notifier.borrow_mut() = Some(tx);
        cx.spawn(async move |cx| {
            while let Ok(id) = rx.recv().await {
                let mut ids = vec![id];
                while let Ok(more) = rx.try_recv() {
                    if !ids.contains(&more) {
                        ids.push(more);
                    }
                }
                cx.update(|cx| ids.into_iter().for_each(|id| cx.notify(id)));
            }
        })
        .detach();
    }

    /// Paints a shown canvas into `bounds` and records its size there. Returns
    /// whether its size changed (the script is told).
    fn paint(&self, id: u32, bounds: Bounds<Pixels>, window: &mut Window, cx: &mut App) -> bool {
        self.ensure_notifier(cx);
        let scale = window.scale_factor();
        let origin = point(
            (f32::from(bounds.origin.x) * scale).round(),
            (f32::from(bounds.origin.y) * scale).round(),
        );
        let width = (f32::from(bounds.size.width) * scale).round().max(0.) as u32;
        let height = (f32::from(bounds.size.height) * scale).round().max(0.) as u32;
        let view = window.current_view();
        let (draws, resized) = {
            let mut canvases = self.canvases.borrow_mut();
            let Some(canvas) = canvases.get_mut(&id) else {
                return false;
            };
            let Surface::Screen(screen) = &mut canvas.surface else {
                return false;
            };
            canvas.width = width;
            canvas.height = height;
            screen.scale = scale;
            screen.painted = true;
            screen.unpainted_since = None;
            if !screen.viewers.contains(&view) {
                screen.viewers.push(view);
            }
            let resized = screen.reported != Some((width, height));
            screen.reported = Some((width, height));
            (screen.draws.clone(), resized)
        };
        if draws.is_empty() {
            return resized;
        }
        let at = |x: f32, y: f32| point(px((origin.x + x) / scale), px((origin.y + y) / scale));
        let rect =
            |r: [f32; 4]| Bounds::new(at(r[0], r[1]), size(px(r[2] / scale), px(r[3] / scale)));
        let known = self.known_fonts(cx);
        let mask = gpui::ContentMask { bounds };
        window.with_content_mask(Some(mask), |window| {
            for draw in &draws {
                match draw {
                    Draw::Rect {
                        rect: r,
                        rgba,
                        alpha,
                    } => window.paint_quad(gpui::fill(rect(*r), hsla(*rgba, *alpha))),
                    Draw::Image {
                        picture,
                        dst,
                        nearest,
                        alpha,
                        multiply,
                    } => {
                        drop(window.paint_canvas_image(
                            rect(*dst),
                            picture.image.clone(),
                            *nearest,
                            *alpha,
                            *multiply,
                        ));
                    }
                    Draw::Stroke {
                        path,
                        width: w,
                        dash,
                        rgba,
                        alpha,
                    } => {
                        let mut b = gpui::PathBuilder::stroke(px(w / scale));
                        if !dash.is_empty() {
                            let dash: Vec<Pixels> = dash.iter().map(|d| px(d / scale)).collect();
                            b = b.dash_array(&dash);
                        }
                        for part in path {
                            match *part {
                                PathPart::Move(x, y) => b.move_to(at(x, y)),
                                PathPart::Line(x, y) => b.line_to(at(x, y)),
                                PathPart::Close => b.close(),
                            }
                        }
                        if let Ok(p) = b.build() {
                            window.paint_path(p, hsla(*rgba, *alpha));
                        }
                    }
                    Draw::Fill { path, rgba, alpha } => {
                        let mut b = gpui::PathBuilder::fill();
                        for part in path {
                            match *part {
                                PathPart::Move(x, y) => b.move_to(at(x, y)),
                                PathPart::Line(x, y) => b.line_to(at(x, y)),
                                PathPart::Close => b.close(),
                            }
                        }
                        if let Ok(p) = b.build() {
                            window.paint_path(p, hsla(*rgba, *alpha));
                        }
                    }
                    Draw::Text {
                        text,
                        font,
                        x,
                        y,
                        align,
                        baseline,
                        rgba,
                        alpha,
                    } => {
                        let gfont = font.font(&known);
                        let font_size = px(font.size / scale);
                        let run = TextRun {
                            len: text.len(),
                            font: gfont.clone(),
                            color: hsla(*rgba, *alpha),
                            background_color: None,
                            underline: None,
                            strikethrough: None,
                        };
                        let line =
                            window
                                .text_system()
                                .shape_line(text.clone(), font_size, &[run], None);
                        let font_id = window.text_system().resolve_font(&gfont);
                        let ascent =
                            f32::from(window.text_system().ascent(font_id, font_size)) * scale;
                        let descent = f32::from(window.text_system().descent(font_id, font_size))
                            .abs()
                            * scale;
                        let w = f32::from(line.width) * scale;
                        let left = match align {
                            1 => x - w / 2.,
                            2 => x - w,
                            _ => *x,
                        };
                        let base = match baseline {
                            1 | 4 => y + ascent,
                            2 => y + (ascent - descent) / 2.,
                            3 | 5 => y - descent,
                            _ => *y,
                        };
                        let top = base - ascent;
                        drop(line.paint(
                            at(left, top),
                            px((ascent + descent) / scale),
                            TextAlign::Left,
                            None,
                            window,
                            cx,
                        ));
                    }
                }
            }
        });
        resized
    }
}

/// The element that paints a shown canvas: it fills its parent, the `canvas()`
/// element a script put in the layout.
pub(crate) struct CanvasPaint {
    pub store: Rc<CanvasStore>,
    pub id: u32,
    /// Told when the canvas's size in device pixels changes.
    pub on_resize: Option<Box<dyn Fn(Bounds<Pixels>, &mut Window, &mut App)>>,
}

impl IntoElement for CanvasPaint {
    type Element = Self;
    fn into_element(self) -> Self {
        self
    }
}

impl Element for CanvasPaint {
    type RequestLayoutState = ();
    type PrepaintState = ();

    fn id(&self) -> Option<ElementId> {
        None
    }
    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> {
        None
    }

    fn request_layout(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        window: &mut Window,
        cx: &mut App,
    ) -> (LayoutId, ()) {
        let mut style = Style::default();
        style.position = Position::Absolute;
        style.inset.top = px(0.).into();
        style.inset.left = px(0.).into();
        style.inset.right = px(0.).into();
        style.inset.bottom = px(0.).into();
        style.size.width = gpui::relative(1.).into();
        style.size.height = gpui::relative(1.).into();
        (window.request_layout(style, [], cx), ())
    }

    fn prepaint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        _: &mut (),
        _: &mut Window,
        _: &mut App,
    ) {
    }

    fn paint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        _: &mut (),
        _: &mut (),
        window: &mut Window,
        cx: &mut App,
    ) {
        if self.store.paint(self.id, bounds, window, cx)
            && let Some(on_resize) = self.on_resize.take()
        {
            window.defer(cx, move |window, cx| on_resize(bounds, window, cx));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> CanvasStore {
        CanvasStore::default()
    }

    fn px_at(store: &CanvasStore, id: u32, x: i32, y: i32) -> [u8; 4] {
        let v = store.read(id, x, y, 1, 1).unwrap();
        [v[0], v[1], v[2], v[3]]
    }

    const RED: f64 = 0xff0000ffu32 as f64;
    const BLUE: f64 = 0x0000ffffu32 as f64;

    #[test]
    fn fill_rect_paints_pixels_in_memory() {
        let s = store();
        let id = s.create(4, 4, false).unwrap();
        s.apply(
            &[op::FILL_RECT as f64, id as f64, 1., 1., 2., 2., RED, 1., 0.],
            &[],
        )
        .unwrap();
        assert_eq!(px_at(&s, id, 0, 0), [0, 0, 0, 0]);
        assert_eq!(px_at(&s, id, 1, 1), [255, 0, 0, 255]);
        assert_eq!(px_at(&s, id, 2, 2), [255, 0, 0, 255]);
        assert_eq!(px_at(&s, id, 3, 3), [0, 0, 0, 0]);
    }

    #[test]
    fn global_alpha_and_clear() {
        let s = store();
        let id = s.create(2, 1, false).unwrap();
        s.apply(
            &[
                op::FILL_RECT as f64,
                id as f64,
                0.,
                0.,
                2.,
                1.,
                RED,
                0.5,
                0.,
            ],
            &[],
        )
        .unwrap();
        let p = px_at(&s, id, 0, 0);
        assert!((p[3] as i32 - 128).abs() <= 1, "{p:?}");
        s.apply(&[op::CLEAR_RECT as f64, id as f64, 1., 0., 1., 1.], &[])
            .unwrap();
        assert_eq!(px_at(&s, id, 1, 0), [0, 0, 0, 0]);
        assert_eq!(px_at(&s, id, 0, 0)[3], p[3]);
    }

    #[test]
    fn draw_image_scales_nearest_without_smoothing() {
        let s = store();
        let src = s.create(2, 1, false).unwrap();
        let dst = s.create(8, 2, false).unwrap();
        s.apply(
            &[
                op::FILL_RECT as f64,
                src as f64,
                0.,
                0.,
                1.,
                1.,
                RED,
                1.,
                0.,
                op::FILL_RECT as f64,
                src as f64,
                1.,
                0.,
                1.,
                1.,
                BLUE,
                1.,
                0.,
                op::DRAW_IMAGE as f64,
                dst as f64,
                src as f64,
                0.,
                0.,
                2.,
                1.,
                0.,
                0.,
                8.,
                2.,
                1.,
                0.,
                0.,
            ],
            &[],
        )
        .unwrap();
        // ×4: hard edge between the 4th and the 5th pixel, no blend.
        assert_eq!(px_at(&s, dst, 3, 1), [255, 0, 0, 255]);
        assert_eq!(px_at(&s, dst, 4, 1), [0, 0, 255, 255]);
    }

    #[test]
    fn draw_image_smooths_when_asked() {
        let s = store();
        let src = s.create(2, 1, false).unwrap();
        let dst = s.create(8, 1, false).unwrap();
        s.apply(
            &[
                op::FILL_RECT as f64,
                src as f64,
                0.,
                0.,
                1.,
                1.,
                RED,
                1.,
                0.,
                op::FILL_RECT as f64,
                src as f64,
                1.,
                0.,
                1.,
                1.,
                BLUE,
                1.,
                0.,
                op::DRAW_IMAGE as f64,
                dst as f64,
                src as f64,
                0.,
                0.,
                2.,
                1.,
                0.,
                0.,
                8.,
                1.,
                1.,
                0.,
                1.,
            ],
            &[],
        )
        .unwrap();
        let mid = px_at(&s, dst, 4, 0);
        assert!(
            mid[0] > 20 && mid[2] > 20,
            "blended across the edge: {mid:?}"
        );
    }

    #[test]
    fn multiply_and_destination_in_composite_in_memory() {
        let s = store();
        let a = s.create(2, 1, false).unwrap();
        let grey = 0x808080ffu32 as f64;
        let white = 0xffffffffu32 as f64;
        s.apply(
            &[
                op::FILL_RECT as f64,
                a as f64,
                0.,
                0.,
                2.,
                1.,
                white,
                1.,
                0.,
                // multiply by grey: white → grey
                op::FILL_RECT as f64,
                a as f64,
                0.,
                0.,
                1.,
                1.,
                grey,
                1.,
                1.,
            ],
            &[],
        )
        .unwrap();
        assert_eq!(px_at(&s, a, 0, 0), [128, 128, 128, 255]);
        assert_eq!(px_at(&s, a, 1, 0), [255, 255, 255, 255]);
        // destination-in with a 1×1 opaque mask at x=0: x=1 is cleared (outside the source).
        let mask = s.create(1, 1, false).unwrap();
        s.apply(
            &[
                op::FILL_RECT as f64,
                mask as f64,
                0.,
                0.,
                1.,
                1.,
                RED,
                1.,
                0.,
                op::DRAW_IMAGE as f64,
                a as f64,
                mask as f64,
                0.,
                0.,
                1.,
                1.,
                0.,
                0.,
                1.,
                1.,
                1.,
                2.,
                0.,
            ],
            &[],
        )
        .unwrap();
        assert_eq!(px_at(&s, a, 0, 0), [128, 128, 128, 255]);
        assert_eq!(px_at(&s, a, 1, 0), [0, 0, 0, 0]);
    }

    #[test]
    fn put_and_get_image_data_round_trip() {
        let s = store();
        let id = s.create(2, 2, false).unwrap();
        let data: Vec<u8> = vec![10, 20, 30, 255, 0, 0, 0, 0, 1, 2, 3, 255, 200, 100, 50, 255];
        s.write(id, 0, 0, 2, 2, &data).unwrap();
        assert_eq!(s.read(id, 0, 0, 2, 2).unwrap(), data);
        // Outside the canvas reads as transparent.
        assert_eq!(s.read(id, -1, 0, 1, 1).unwrap(), vec![0, 0, 0, 0]);
    }

    #[test]
    fn a_shown_canvas_keeps_draws_until_cleared_whole() {
        let s = store();
        let id = s.create(0, 0, true).unwrap();
        if let Some(c) = s.canvases.borrow_mut().get_mut(&id) {
            c.width = 10;
            c.height = 10;
        }
        let draws = |s: &CanvasStore| match &s.canvases.borrow()[&id].surface {
            Surface::Screen(screen) => screen.draws.len(),
            _ => unreachable!(),
        };
        s.apply(
            &[op::FILL_RECT as f64, id as f64, 0., 0., 2., 2., RED, 1., 0.],
            &[],
        )
        .unwrap();
        s.apply(
            &[op::FILL_RECT as f64, id as f64, 2., 2., 2., 2., RED, 1., 0.],
            &[],
        )
        .unwrap();
        assert_eq!(draws(&s), 2);
        // An opaque rectangle over all of it starts a new picture.
        s.apply(
            &[
                op::FILL_RECT as f64,
                id as f64,
                0.,
                0.,
                10.,
                10.,
                BLUE,
                1.,
                0.,
            ],
            &[],
        )
        .unwrap();
        assert_eq!(draws(&s), 1);
        s.apply(&[op::CLEAR_RECT as f64, id as f64, 0., 0., 10., 10.], &[])
            .unwrap();
        assert_eq!(draws(&s), 0);
    }

    #[test]
    fn pictures_are_made_once_per_version() {
        let s = store();
        let screen = s.create(0, 0, true).unwrap();
        let sprite = s.create(2, 2, false).unwrap();
        s.apply(
            &[
                op::FILL_RECT as f64,
                sprite as f64,
                0.,
                0.,
                2.,
                2.,
                RED,
                1.,
                0.,
            ],
            &[],
        )
        .unwrap();
        let draw = [
            op::DRAW_IMAGE as f64,
            screen as f64,
            sprite as f64,
            0.,
            0.,
            2.,
            2.,
            0.,
            0.,
            8.,
            8.,
            1.,
            0.,
            0.,
        ];
        s.apply(&draw, &[]).unwrap();
        s.apply(&draw, &[]).unwrap();
        let ids = |s: &CanvasStore| match &s.canvases.borrow()[&screen].surface {
            Surface::Screen(sc) => sc
                .draws
                .iter()
                .filter_map(|d| match d {
                    Draw::Image {
                        picture, nearest, ..
                    } => Some((picture.image.id, *nearest)),
                    _ => None,
                })
                .collect::<Vec<_>>(),
            _ => unreachable!(),
        };
        let first = ids(&s);
        assert_eq!(first.len(), 2);
        assert_eq!(first[0].0, first[1].0, "unchanged: the same picture");
        assert!(first[0].1, "smoothing off: nearest");
        s.apply(
            &[
                op::FILL_RECT as f64,
                sprite as f64,
                0.,
                0.,
                1.,
                1.,
                BLUE,
                1.,
                0.,
            ],
            &[],
        )
        .unwrap();
        s.apply(&draw, &[]).unwrap();
        let after = ids(&s);
        assert_ne!(after[2].0, first[0].0, "changed: a new picture");
    }

    #[test]
    fn released_canvases_are_forgotten() {
        let s = store();
        let screen = s.create(0, 0, true).unwrap();
        let sprite = s.create(1, 1, false).unwrap();
        s.apply(
            &[
                op::DRAW_IMAGE as f64,
                screen as f64,
                sprite as f64,
                0.,
                0.,
                1.,
                1.,
                0.,
                0.,
                1.,
                1.,
                1.,
                0.,
                0.,
            ],
            &[],
        )
        .unwrap();
        s.release(sprite);
        assert_eq!(s.count(), 1);
        s.release(screen);
        assert_eq!(s.count(), 0);
    }

    #[test]
    fn fonts_parse_as_css_names_them() {
        let f = FontSpec::parse(r#"bold 20px ui-monospace, "SF Mono", Menlo, monospace"#).unwrap();
        assert_eq!(f.size, 20.);
        assert_eq!(f.weight, FontWeight::BOLD);
        assert_eq!(f.families[0].as_ref(), ".AppleSystemUIFontMonospaced");
        assert!(f.families.iter().any(|x| x.as_ref() == "Menlo"));
        let g = FontSpec::parse("12px sans-serif").unwrap();
        assert_eq!(g.weight, FontWeight::NORMAL);
        assert_eq!(g.size, 12.);
        assert!(FontSpec::parse("nonsense").is_none());
    }

    #[test]
    fn a_short_buffer_is_an_error_not_a_panic() {
        let s = store();
        let id = s.create(1, 1, false).unwrap();
        assert!(
            s.apply(&[op::FILL_RECT as f64, id as f64, 0., 0.], &[])
                .is_err()
        );
        assert!(s.apply(&[99., id as f64], &[]).is_err());
    }
}
