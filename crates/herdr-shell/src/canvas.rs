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
//! `clearRect`, an opaque `fillRect` or opaque picture over all of it, or setting
//! its size). What an opaque rectangle or picture, or a `clearRect`, covers
//! wholly is let go, and past `MAX_DRAWS` the oldest draws go, so a canvas never
//! drawn over whole stays bounded. The parts of Canvas 2D it can't do on the GPU
//! are listed where they are refused, and each is reported once.
//!
//! Limits, so a mod's canvas can't take the app down: `MAX_BYTES` for all
//! canvases in memory of one runtime, `MAX_PICTURE_SIDE` for a picture the GPU
//! shows, `MAX_READ_PIXELS` for `getImageData`, `MAX_FONT_PX` for a font, and
//! `MAX_DASHES` per dashed stroke. Points that aren't finite are skipped, as a
//! browser does.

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
                    let px = match unit {
                        "px" => n,
                        "pt" => n * 4. / 3.,
                        "em" | "rem" => n * 10.,
                        _ => return None,
                    };
                    // GPUI would rasterize every glyph at this size into its atlas.
                    break (px <= MAX_FONT_PX).then_some(px)?;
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
    /// Every pixel opaque: what it is drawn over can't show through.
    opaque: bool,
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

impl Draw {
    /// Where it can paint, in canvas pixels (text: unknown).
    fn bounds(&self) -> Option<[f32; 4]> {
        let of_path = |path: &[PathPart], pad: f32| {
            let (mut x0, mut y0, mut x1, mut y1) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
            for part in path {
                if let PathPart::Move(x, y) | PathPart::Line(x, y) = *part {
                    (x0, y0, x1, y1) = (x0.min(x), y0.min(y), x1.max(x), y1.max(y));
                }
            }
            (x0 <= x1).then(|| [x0 - pad, y0 - pad, x1 - x0 + 2. * pad, y1 - y0 + 2. * pad])
        };
        match self {
            Draw::Rect { rect, .. } => Some(*rect),
            Draw::Image { dst, .. } => Some(*dst),
            // Miter joins reach out to twice the width (lyon's miter limit is 4).
            Draw::Stroke { path, width, .. } => of_path(path, 2. * width + 1.),
            Draw::Fill { path, .. } => of_path(path, 1.),
            Draw::Text { .. } => None,
        }
    }

    /// The rectangle it paints over completely: an opaque rectangle or picture.
    fn cover(&self) -> Option<[f32; 4]> {
        match self {
            Draw::Rect { rect, rgba, alpha } if rgba & 0xff == 0xff && *alpha >= 1. => Some(*rect),
            Draw::Image {
                picture,
                dst,
                alpha,
                multiply: false,
                ..
            } if picture.opaque && *alpha >= 1. => Some(*dst),
            _ => None,
        }
    }

    /// Every pixel it touches lies wholly inside `rect`.
    fn inside(&self, rect: [f32; 4]) -> bool {
        self.bounds().is_some_and(|b| {
            b[0].floor() >= rect[0].ceil()
                && b[1].floor() >= rect[1].ceil()
                && (b[0] + b[2]).ceil() <= (rect[0] + rect[2]).floor()
                && (b[1] + b[3]).ceil() <= (rect[1] + rect[3]).floor()
        })
    }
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
    /// The bytes of `picture`.
    picture_bytes: usize,
    /// Pictures of parts of it (a sprite sheet's tiles), of version `parts_version`.
    parts: HashMap<[u32; 4], Rc<Picture>>,
    parts_version: u64,
    parts_bytes: usize,
}

struct Screen {
    draws: Vec<Draw>,
    /// The views that showed it, the latest first (at most `MAX_VIEWERS`): a
    /// change asks them for a frame.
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

impl Screen {
    /// A view showed it: the latest first; a view long gone falls off the end.
    fn seen_by(&mut self, view: EntityId) {
        self.viewers.retain(|v| *v != view);
        self.viewers.insert(0, view);
        self.viewers.truncate(MAX_VIEWERS);
    }

    /// Adds a draw, letting go of what it covers, and of the oldest past
    /// `MAX_DRAWS`. True when old draws were cut that way.
    fn push(&mut self, draw: Draw, width: u32, height: u32) -> bool {
        // Before it is first shown its size is unknown: nothing counts as covering it.
        if let Some(cover) = draw.cover().filter(|_| width > 0 && height > 0) {
            let whole = cover[0] <= 0.
                && cover[1] <= 0.
                && cover[0] + cover[2] >= width as f32
                && cover[1] + cover[3] >= height as f32;
            if whole {
                self.draws.clear();
            } else if cover[2] * cover[3] * COVER_SHARE >= width as f32 * height as f32 {
                self.draws.retain(|d| !d.inside(cover));
            }
        }
        self.draws.push(draw);
        if self.draws.len() > MAX_DRAWS {
            self.draws.drain(..self.draws.len() - MAX_DRAWS * 3 / 4);
            return true;
        }
        false
    }
}

struct Canvas {
    width: u32,
    height: u32,
    surface: Surface,
}

/// The biggest canvas in memory: 64 Mpx (256 MB) is more than any picture a mod
/// shows, and refusing beats an allocation that takes the app down.
pub(crate) const MAX_PIXELS: u64 = 64 * 1024 * 1024;

/// All canvases in memory of one runtime together with the pictures kept of
/// them for the GPU, as QuickJS's own heap limit.
pub(crate) const MAX_BYTES: u64 = 256 * 1024 * 1024;

/// The biggest side of a picture the GPU shows: GPUI's atlas tops out at 16384
/// and makes a texture that big per picture; a sprite sheet larger than this
/// is drawn by its parts (source rectangles), each of which must fit.
pub(crate) const MAX_PICTURE_SIDE: u32 = 8192;

/// The most `getImageData` reads at once: 16 Mpx (64 MB).
pub(crate) const MAX_READ_PIXELS: u64 = 16 * 1024 * 1024;

/// The biggest font, in canvas pixels.
pub(crate) const MAX_FONT_PX: f32 = 1024.;

/// The most dashes one stroke is cut into; a finer dash is drawn solid.
pub(crate) const MAX_DASHES: f32 = 4096.;

/// QuickJS collects after 1/COLLECT_SHARE of the limit in canvases and
/// pictures was made (`CanvasStore::collection_due`).
const COLLECT_SHARE: u64 = 8;

/// The most draws a shown canvas keeps.
pub(crate) const MAX_DRAWS: usize = 16384;

/// An opaque draw at least 1/COVER_SHARE of the canvas lets go of what it covers.
const COVER_SHARE: f32 = 16.;

/// The views a shown canvas remembers.
const MAX_VIEWERS: usize = 8;

/// How long a shown canvas may go without being painted, after it changed,
/// before it counts as hidden.
const HIDDEN_AFTER: Duration = Duration::from_millis(250);

/// Every canvas of one runtime.
pub(crate) struct CanvasStore {
    canvases: RefCell<HashMap<u32, Canvas>>,
    /// The bytes of every canvas in memory.
    bytes: Cell<u64>,
    /// The bytes of the pictures kept of them (whole and parts).
    cached: Cell<u64>,
    /// `MAX_BYTES` (smaller in tests): canvases and kept pictures together.
    limit: u64,
    /// Bytes of canvases and pictures made since QuickJS last collected.
    since_collected: Cell<u64>,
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
            bytes: Cell::new(0),
            cached: Cell::new(0),
            limit: MAX_BYTES,
            since_collected: Cell::new(0),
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
            // A point that isn't finite is skipped, as moveTo and lineTo skip it.
            if kind < 2 && !(x.is_finite() && y.is_finite()) {
                continue;
            }
            out.push(match kind {
                0 => PathPart::Move(x, y),
                1 => PathPart::Line(x, y),
                _ => PathPart::Close,
            });
        }
        Ok(out)
    }
    /// `globalAlpha`: 0 to 1; one that isn't a number is 1, as the setter ignores it.
    fn alpha(&mut self) -> Result<f32, String> {
        let v = self.f()?;
        Ok(if v.is_finite() { v.clamp(0., 1.) } else { 1. })
    }
}

/// The dash list a stroke uses: none (solid) when a value is negative or not
/// finite (setLineDash ignores such a list), when all are zero (Canvas 2D draws
/// those solid), or when the path would be cut into more than `MAX_DASHES`
/// dashes (too fine to see, and the tessellator would take forever).
fn usable_dash(dash: Vec<f32>, path: &[PathPart]) -> (Vec<f32>, bool) {
    if dash.is_empty() || dash.iter().any(|d| !d.is_finite() || *d < 0.) {
        return (Vec::new(), false);
    }
    let period: f32 = dash.iter().sum();
    if period <= 0. || !period.is_finite() {
        return (Vec::new(), false);
    }
    let (mut length, mut at, mut start) = (0f32, (0f32, 0f32), (0f32, 0f32));
    for part in path {
        match *part {
            PathPart::Move(x, y) => (at, start) = ((x, y), (x, y)),
            PathPart::Line(x, y) => {
                length += (x - at.0).hypot(y - at.1);
                at = (x, y);
            }
            PathPart::Close => {
                length += (start.0 - at.0).hypot(start.1 - at.1);
                at = start;
            }
        }
    }
    if !(length / period * dash.len() as f32 <= MAX_DASHES) {
        return (Vec::new(), true);
    }
    (dash, false)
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
                parts: HashMap::new(),
                picture_bytes: 0,
                parts_version: 0,
                parts_bytes: 0,
            })
        };
        let mut canvas = Canvas {
            width: 0,
            height: 0,
            surface,
        };
        self.resize(&mut canvas, width, height)?;
        self.canvases.borrow_mut().insert(id, canvas);
        self.fit_cache();
        Ok(id)
    }

    fn made(&self, bytes: u64) {
        self.since_collected
            .set(self.since_collected.get().saturating_add(bytes));
    }

    /// Whether QuickJS should collect now: a canvas's pixels are the app's
    /// memory, which QuickJS doesn't count, so a mod that drops a big canvas
    /// each turn would reach the limit before QuickJS thought of collecting
    /// the canvases nothing refers to. After an eighth of the limit made since
    /// the last time, yes (and the count starts over).
    pub(crate) fn collection_due(&self) -> bool {
        if self.since_collected.get() < self.limit / COLLECT_SHARE {
            return false;
        }
        self.since_collected.set(0);
        true
    }

    /// Canvases grew: kept pictures go when they no longer fit beside them.
    fn fit_cache(&self) {
        if self.bytes.get() + self.cached.get() > self.limit {
            Self::uncache_all(&mut self.canvases.borrow_mut());
            self.cached.set(0);
        }
    }

    /// Frees a canvas the script let go. Its pictures leave the atlas once no
    /// shown canvas draws them.
    pub(crate) fn release(&self, id: u32) {
        let removed = self.canvases.borrow_mut().remove(&id);
        if let Some(canvas) = &removed {
            self.bytes.set(self.bytes.get() - Self::bytes_of(canvas));
            self.cached.set(self.cached.get() - Self::cached_of(canvas));
        }
        drop(removed);
    }

    fn bytes_of(canvas: &Canvas) -> u64 {
        match &canvas.surface {
            Surface::Memory(m) if m.pixmap.is_some() => {
                canvas.width as u64 * canvas.height as u64 * 4
            }
            _ => 0,
        }
    }

    #[cfg(test)]
    pub(crate) fn count(&self) -> usize {
        self.canvases.borrow().len()
    }

    fn resize(&self, canvas: &mut Canvas, width: u32, height: u32) -> Result<(), String> {
        let old = Self::bytes_of(canvas);
        match &mut canvas.surface {
            Surface::Memory(memory) => {
                let pixels = width as u64 * height as u64;
                if pixels > MAX_PIXELS {
                    return Err(format!("a canvas of {width}×{height} is too big"));
                }
                let total = self.bytes.get() - old + pixels * 4;
                if total > self.limit {
                    return Err(format!(
                        "a canvas of {width}×{height} would take the mod's canvases past {} MB",
                        self.limit >> 20
                    ));
                }
                memory.pixmap = sk::Pixmap::new(width, height);
                let new = if memory.pixmap.is_some() {
                    pixels * 4
                } else {
                    0
                };
                self.bytes.set(self.bytes.get() - old + new);
                self.made(new);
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
                        self.resize(canvas, w, h)?;
                    }
                    self.fit_cache();
                }
                op::FILL_RECT => {
                    let rect = (r.f()?, r.f()?, r.f()?, r.f()?);
                    let (rgba, alpha, comp) =
                        (r.u()?, r.alpha()?, Composite::from_number(r.f()? as f64));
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
                    let (alpha, comp, smooth) = (
                        r.alpha()?,
                        Composite::from_number(r.f()? as f64),
                        r.u()? != 0,
                    );
                    self.draw_image(id, source, src, dst, alpha, comp, smooth);
                }
                op::STROKE => {
                    let (rgba, alpha, comp, width) = (
                        r.u()?,
                        r.alpha()?,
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
                        (r.u()?, r.alpha()?, Composite::from_number(r.f()? as f64));
                    let path = r.path()?;
                    self.fill_path(id, path, rgba, alpha, comp);
                }
                op::FILL_TEXT => {
                    let (text, font) = (r.u()? as usize, r.u()? as usize);
                    let (x, y) = (r.f()?, r.f()?);
                    let (rgba, alpha, comp) =
                        (r.u()?, r.alpha()?, Composite::from_number(r.f()? as f64));
                    let (align, baseline) = (r.u()? as u8, r.u()? as u8);
                    if !(x.is_finite() && y.is_finite()) {
                        continue;
                    }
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

    /// Adds a draw to a shown canvas (see `Screen::push`).
    fn push(&self, id: u32, draw: Draw) {
        let mut cut = false;
        self.with_screen(id, |screen, width, height| {
            cut = screen.push(draw, width, height)
        });
        if cut {
            self.warn("a shown canvas keeps its latest draws only; clear it (or draw over it whole) each frame");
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
            self.push(id, Draw::Rect { rect, rgba, alpha });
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
                // Before its first size nothing can be known to lie under it.
                if width == 0 || height == 0 {
                    return;
                }
                if rect[0] <= 0.
                    && rect[1] <= 0.
                    && rect[0] + rect[2] >= width as f32
                    && rect[1] + rect[3] >= height as f32
                {
                    screen.draws.clear();
                } else {
                    // What lies wholly inside goes; what only overlaps it stays whole.
                    screen.draws.retain(|d| !d.inside(rect));
                    partial = screen.draws.iter().any(|d| {
                        d.bounds().is_none_or(|b| {
                            b[0] < rect[0] + rect[2]
                                && rect[0] < b[0] + b[2]
                                && b[1] < rect[1] + rect[3]
                                && rect[1] < b[1] + b[3]
                        })
                    });
                }
            });
            if partial {
                self.warn("clearRect on a shown canvas clears what lies wholly inside it; draws it only overlaps stay");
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
            self.push(
                id,
                Draw::Image {
                    picture,
                    dst,
                    nearest: !smooth,
                    alpha,
                    multiply,
                },
            );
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
        if path.is_empty() || !width.is_finite() || width <= 0. {
            return;
        }
        let (dash, too_fine) = usable_dash(dash, &path);
        if too_fine {
            self.warn("a dash too fine for its line is drawn solid");
        }
        if self.is_screen(id) {
            if comp != Composite::SourceOver {
                self.warn("stroke on a shown canvas draws over (source-over) whatever globalCompositeOperation says");
            }
            self.push(
                id,
                Draw::Stroke {
                    path,
                    width,
                    dash,
                    rgba,
                    alpha,
                },
            );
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
            self.push(id, Draw::Fill { path, rgba, alpha });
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
        self.push(
            id,
            Draw::Text {
                text,
                font,
                x,
                y,
                align,
                baseline,
                rgba,
                alpha,
            },
        );
    }

    /// A picture of a canvas in memory for the GPU, made once per version (or a
    /// part of it, for a source rectangle, once per version and rectangle: the
    /// same tile of a sprite sheet is the same picture every frame). Pictures are
    /// kept within the runtime's budget with the canvases: past it every kept
    /// picture is let go, and one that doesn't fit even then isn't drawn.
    fn picture(&self, id: u32, part: Option<[f32; 4]>) -> Option<Rc<Picture>> {
        let mut canvases = self.canvases.borrow_mut();
        let Canvas {
            surface: Surface::Memory(memory),
            ..
        } = canvases.get_mut(&id)?
        else {
            return None;
        };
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
        let key = [x, y, w, h];
        match part {
            None => {
                if let Some((version, picture)) = &memory.picture
                    && *version == memory.version
                {
                    return Some(picture.clone());
                }
            }
            Some(_) => {
                if memory.parts_version != memory.version {
                    self.cached
                        .set(self.cached.get() - memory.parts_bytes as u64);
                    memory.parts.clear();
                    memory.parts_bytes = 0;
                    memory.parts_version = memory.version;
                }
                if let Some(picture) = memory.parts.get(&key) {
                    return Some(picture.clone());
                }
            }
        }
        if w > MAX_PICTURE_SIDE || h > MAX_PICTURE_SIDE {
            drop(canvases);
            self.warn("drawImage of a picture wider or taller than 8192 pixels is skipped: draw it by parts");
            return None;
        }
        let size = w as u64 * h as u64 * 4;
        if self.bytes.get() + self.cached.get() + size > self.limit {
            Self::uncache_all(&mut canvases);
            self.cached.set(0);
            if self.bytes.get() + size > self.limit {
                drop(canvases);
                self.warn("drawImage is skipped: the mod's canvases and their pictures would pass its memory limit");
                return None;
            }
        }
        let Some(Canvas {
            surface: Surface::Memory(memory),
            ..
        }) = canvases.get_mut(&id)
        else {
            return None;
        };
        let pixmap = memory.pixmap.as_ref()?;
        // GPUI's pictures are BGRA with straight (not premultiplied) alpha.
        let mut bytes = Vec::with_capacity(size as usize);
        let mut opaque = true;
        for row in y..y + h {
            for col in x..x + w {
                let p = pixmap.pixel(col, row)?.demultiply();
                opaque &= p.alpha() == 255;
                bytes.extend_from_slice(&[p.blue(), p.green(), p.red(), p.alpha()]);
            }
        }
        let buffer = image::RgbaImage::from_raw(w, h, bytes)?;
        let image = Arc::new(RenderImage::new([image::Frame::new(buffer)]));
        let picture = Rc::new(Picture { image, opaque });
        match part {
            None => {
                if memory.picture.is_some() {
                    self.cached
                        .set(self.cached.get() - memory.picture_bytes as u64);
                }
                memory.picture = Some((memory.version, picture.clone()));
                memory.picture_bytes = size as usize;
            }
            Some(_) => {
                memory.parts_bytes += size as usize;
                memory.parts.insert(key, picture.clone());
            }
        }
        self.cached.set(self.cached.get() + size);
        self.made(size);
        Some(picture)
    }

    /// Lets go of every kept picture (they stay alive while a shown canvas draws them).
    fn uncache_all(canvases: &mut HashMap<u32, Canvas>) {
        for canvas in canvases.values_mut() {
            if let Surface::Memory(memory) = &mut canvas.surface {
                memory.picture = None;
                memory.picture_bytes = 0;
                memory.parts.clear();
                memory.parts_bytes = 0;
            }
        }
    }

    /// The bytes of the pictures a canvas keeps.
    fn cached_of(canvas: &Canvas) -> u64 {
        match &canvas.surface {
            Surface::Memory(m) => {
                (if m.picture.is_some() {
                    m.picture_bytes
                } else {
                    0
                } + m.parts_bytes) as u64
            }
            _ => 0,
        }
    }

    /// `getImageData`: straight RGBA, row by row, zero outside the canvas.
    pub(crate) fn read(&self, id: u32, x: i32, y: i32, w: u32, h: u32) -> Result<Vec<u8>, String> {
        if w as u64 * h as u64 > MAX_READ_PIXELS {
            return Err(format!(
                "getImageData: {w}×{h} is more than {} Mpx at once",
                MAX_READ_PIXELS >> 20
            ));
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
            screen.seen_by(view);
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

    /// A shown canvas as if painted at `w`×`h`.
    fn sized(s: &CanvasStore, id: u32, w: u32, h: u32) {
        if let Some(c) = s.canvases.borrow_mut().get_mut(&id) {
            c.width = w;
            c.height = h;
        }
    }

    fn draws(s: &CanvasStore, id: u32) -> usize {
        match &s.canvases.borrow()[&id].surface {
            Surface::Screen(screen) => screen.draws.len(),
            _ => unreachable!(),
        }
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

    fn image_op(screen: u32, source: u32, src: [f64; 4], dst: [f64; 4], alpha: f64) -> Vec<f64> {
        let mut v = vec![op::DRAW_IMAGE as f64, screen as f64, source as f64];
        v.extend(src);
        v.extend(dst);
        v.extend([alpha, 0., 0.]);
        v
    }

    fn stroke_op(id: u32, dash: &[f64], points: &[(f64, f64, f64)]) -> Vec<f64> {
        let mut v = vec![
            op::STROKE as f64,
            id as f64,
            RED,
            1.,
            0.,
            1.,
            dash.len() as f64,
        ];
        v.extend(dash);
        v.push(points.len() as f64);
        for (k, x, y) in points {
            v.extend([*k, *x, *y]);
        }
        v
    }

    fn stroke_of(s: &CanvasStore, id: u32) -> (Vec<f32>, usize) {
        match &s.canvases.borrow()[&id].surface {
            Surface::Screen(screen) => match screen.draws.last() {
                Some(Draw::Stroke { dash, path, .. }) => (dash.clone(), path.len()),
                _ => panic!("no stroke"),
            },
            _ => unreachable!(),
        }
    }

    /// GPUI's dasher walks the line one dash at a time: all-zero dashes would
    /// never move it, and a dash far finer than its line takes forever.
    #[test]
    fn dashes_that_would_stall_the_tessellator_draw_solid() {
        let s = store();
        let id = s.create(0, 0, true).unwrap();
        sized(&s, id, 100, 100);
        let line = [(0., 0., 0.), (1., 100., 0.)];
        s.apply(&stroke_op(id, &[0., 0.], &line), &[]).unwrap();
        assert_eq!(stroke_of(&s, id).0, Vec::<f32>::new(), "all zero: solid");
        s.apply(&stroke_op(id, &[1., -1.], &line), &[]).unwrap();
        assert_eq!(stroke_of(&s, id).0, Vec::<f32>::new(), "negative: ignored");
        s.apply(&stroke_op(id, &[f64::NAN, 2.], &line), &[])
            .unwrap();
        assert_eq!(
            stroke_of(&s, id).0,
            Vec::<f32>::new(),
            "not a number: ignored"
        );
        let long = [(0., 0., 0.), (1., 1e7, 0.)];
        s.apply(&stroke_op(id, &[0.01, 0.01], &long), &[]).unwrap();
        assert_eq!(
            stroke_of(&s, id).0,
            Vec::<f32>::new(),
            "too fine for its line: solid"
        );
        s.apply(&stroke_op(id, &[0., 4.], &line), &[]).unwrap();
        assert_eq!(
            stroke_of(&s, id).0,
            vec![0., 4.],
            "a zero among others moves on: kept"
        );
        s.apply(&stroke_op(id, &[4., 2.], &line), &[]).unwrap();
        assert_eq!(stroke_of(&s, id).0, vec![4., 2.]);
    }

    /// lyon panics on a point that isn't finite; a browser skips the call.
    #[test]
    fn points_that_arent_finite_are_skipped() {
        let s = store();
        let id = s.create(0, 0, true).unwrap();
        sized(&s, id, 100, 100);
        let points = [
            (0., 0., 0.),
            (1., f64::NAN, 5.),
            (1., 5., f64::INFINITY),
            (1., 10., 10.),
        ];
        s.apply(&stroke_op(id, &[], &points), &[]).unwrap();
        assert_eq!(stroke_of(&s, id).1, 2, "only the finite points");
        let before = draws(&s, id);
        let mut fill = vec![op::FILL_PATH as f64, id as f64, RED, 1., 0., 2.];
        fill.extend([0., f64::NEG_INFINITY, 0., 1., 1., f64::NAN]);
        s.apply(&fill, &[]).unwrap();
        assert_eq!(
            draws(&s, id),
            before,
            "nothing finite to fill: nothing drawn"
        );
        // A stroke as wide as infinity is no stroke.
        let mut wide = stroke_op(id, &[], &[(0., 0., 0.), (1., 1., 1.)]);
        wide[5] = f64::INFINITY;
        s.apply(&wide, &[]).unwrap();
        assert_eq!(draws(&s, id), before);
    }

    /// A shown canvas never drawn over whole stays bounded: what an opaque
    /// picture or rectangle covers goes, a part cleared lets go of what lies in
    /// it, and past MAX_DRAWS the oldest go.
    #[test]
    fn a_shown_canvas_keeps_a_bounded_list() {
        let s = store();
        let id = s.create(0, 0, true).unwrap();
        sized(&s, id, 100, 100);
        let opaque = s.create(10, 10, false).unwrap();
        s.apply(
            &[
                op::FILL_RECT as f64,
                opaque as f64,
                0.,
                0.,
                10.,
                10.,
                RED,
                1.,
                0.,
            ],
            &[],
        )
        .unwrap();
        let clear = s.create(10, 10, false).unwrap();
        s.apply(
            &[
                op::FILL_RECT as f64,
                clear as f64,
                0.,
                0.,
                5.,
                10.,
                RED,
                1.,
                0.,
            ],
            &[],
        )
        .unwrap();
        // A frame: an opaque picture over all of it, then a see-through one.
        for _ in 0..40 {
            s.apply(
                &image_op(id, opaque, [0., 0., 10., 10.], [0., 0., 100., 100.], 1.),
                &[],
            )
            .unwrap();
            s.apply(
                &image_op(id, clear, [0., 0., 10., 10.], [10., 10., 20., 20.], 1.),
                &[],
            )
            .unwrap();
        }
        assert_eq!(draws(&s, id), 2, "each frame starts over the last");
        // An opaque picture over a quarter: what lies inside it goes, what pokes out stays.
        s.apply(
            &image_op(id, clear, [0., 0., 10., 10.], [80., 80., 30., 30.], 1.),
            &[],
        )
        .unwrap();
        s.apply(
            &image_op(id, opaque, [0., 0., 10., 10.], [0., 0., 50., 50.], 1.),
            &[],
        )
        .unwrap();
        assert_eq!(
            draws(&s, id),
            3,
            "background and the inner picture covered: {}",
            draws(&s, id)
        );
        // A see-through picture covers nothing; half alpha neither.
        s.apply(
            &image_op(id, opaque, [0., 0., 10., 10.], [0., 0., 50., 50.], 0.5),
            &[],
        )
        .unwrap();
        assert_eq!(draws(&s, id), 4);
        // clearRect of a part lets go of what lies wholly inside it.
        s.apply(&[op::CLEAR_RECT as f64, id as f64, 0., 0., 60., 60.], &[])
            .unwrap();
        assert_eq!(
            draws(&s, id),
            2,
            "the background and the picture at 80,80 are left"
        );
        // Half-transparent fills forever: the list stays at most MAX_DRAWS.
        let mut fills = Vec::new();
        for i in 0..(MAX_DRAWS + 100) {
            let x = (i % 90) as f64;
            fills.extend([
                op::FILL_RECT as f64,
                id as f64,
                x,
                0.,
                10.,
                10.,
                RED,
                0.5,
                0.,
            ]);
        }
        s.apply(&fills, &[]).unwrap();
        assert!(draws(&s, id) <= MAX_DRAWS, "{}", draws(&s, id));
        assert!(draws(&s, id) >= MAX_DRAWS / 2);
    }

    /// The same tile of a sprite sheet is the same picture each frame (one
    /// upload, and a frame like the last asks for no redraw).
    #[test]
    fn parts_of_a_picture_are_made_once_per_version() {
        let s = store();
        let id = s.create(0, 0, true).unwrap();
        sized(&s, id, 100, 100);
        let sheet = s.create(4, 4, false).unwrap();
        s.apply(
            &[
                op::FILL_RECT as f64,
                sheet as f64,
                0.,
                0.,
                4.,
                4.,
                RED,
                1.,
                0.,
            ],
            &[],
        )
        .unwrap();
        let tile = |s: &CanvasStore| {
            s.apply(
                &image_op(id, sheet, [2., 0., 2., 2.], [0., 0., 8., 8.], 1.),
                &[],
            )
            .unwrap();
            match &s.canvases.borrow()[&id].surface {
                Surface::Screen(sc) => match sc.draws.last() {
                    Some(Draw::Image { picture, .. }) => picture.image.id,
                    _ => panic!("no picture"),
                },
                _ => unreachable!(),
            }
        };
        let first = tile(&s);
        assert_eq!(tile(&s), first, "the same tile: the same picture");
        s.apply(
            &[
                op::FILL_RECT as f64,
                sheet as f64,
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
        assert_ne!(tile(&s), first, "the sheet changed: a new picture");
    }

    /// GPUI makes a texture per picture as big as it, up to 16384 a side.
    #[test]
    fn a_picture_too_big_for_the_gpu_is_skipped_but_its_parts_draw() {
        let s = store();
        let id = s.create(0, 0, true).unwrap();
        sized(&s, id, 100, 100);
        let wide = s.create(MAX_PICTURE_SIDE + 1, 1, false).unwrap();
        s.apply(
            &image_op(
                id,
                wide,
                [0., 0., (MAX_PICTURE_SIDE + 1) as f64, 1.],
                [0., 0., 50., 1.],
                1.,
            ),
            &[],
        )
        .unwrap();
        assert_eq!(draws(&s, id), 0, "skipped");
        s.apply(
            &image_op(id, wide, [0., 0., 16., 1.], [0., 0., 16., 1.], 1.),
            &[],
        )
        .unwrap();
        assert_eq!(draws(&s, id), 1, "a part of it draws");
    }

    /// All canvases of a runtime share MAX_BYTES; getImageData reads at most MAX_READ_PIXELS.
    #[test]
    fn canvases_in_memory_share_one_limit() {
        let s = store();
        let side = 4096u32;
        let quarter = (MAX_BYTES / 4 / 4) as u32 / side; // rows of 4096 px in a quarter
        let ids: Vec<u32> = (0..4)
            .map(|_| s.create(side, quarter, false).unwrap())
            .collect();
        assert!(s.create(1, 1, false).is_err(), "past the limit");
        // Growing one past it fails too, through the size command.
        assert!(
            s.apply(
                &[
                    op::SIZE as f64,
                    ids[0] as f64,
                    side as f64,
                    (quarter + 1) as f64
                ],
                &[]
            )
            .is_err()
        );
        s.release(ids[1]);
        assert!(
            s.create(1, 1, false).is_ok(),
            "room again once one is let go"
        );
        assert!(
            s.read(ids[0], 0, 0, 4097, 4097).is_err(),
            "more than MAX_READ_PIXELS at once"
        );
        assert!(s.read(ids[0], 0, 0, 1, 1).is_ok());
    }

    #[test]
    fn a_shown_canvas_remembers_its_latest_views_only() {
        let s = store();
        let id = s.create(0, 0, true).unwrap();
        let mut canvases = s.canvases.borrow_mut();
        let Surface::Screen(screen) = &mut canvases.get_mut(&id).unwrap().surface else {
            unreachable!()
        };
        for v in 0..100u64 {
            screen.seen_by(EntityId::from(v + 1));
        }
        screen.seen_by(EntityId::from(50));
        assert_eq!(screen.viewers.len(), MAX_VIEWERS);
        assert_eq!(screen.viewers[0], EntityId::from(50), "the latest first");
        assert_eq!(screen.viewers[1], EntityId::from(100));
    }

    /// A see-through rectangle over all of it covers nothing: what is under it stays.
    #[test]
    fn a_see_through_fill_over_all_of_it_keeps_what_is_under_it() {
        let s = store();
        let id = s.create(0, 0, true).unwrap();
        sized(&s, id, 100, 100);
        s.apply(
            &[
                op::FILL_RECT as f64,
                id as f64,
                10.,
                10.,
                5.,
                5.,
                RED,
                1.,
                0.,
            ],
            &[],
        )
        .unwrap();
        // Half globalAlpha, then a colour half transparent itself.
        s.apply(
            &[
                op::FILL_RECT as f64,
                id as f64,
                0.,
                0.,
                100.,
                100.,
                BLUE,
                0.5,
                0.,
            ],
            &[],
        )
        .unwrap();
        let half_blue = 0x0000ff80u32 as f64;
        s.apply(
            &[
                op::FILL_RECT as f64,
                id as f64,
                0.,
                0.,
                100.,
                100.,
                half_blue,
                1.,
                0.,
            ],
            &[],
        )
        .unwrap();
        assert_eq!(draws(&s, id), 3, "the red square still shows through both");
        // An opaque one over all of it starts over.
        s.apply(
            &[
                op::FILL_RECT as f64,
                id as f64,
                0.,
                0.,
                100.,
                100.,
                BLUE,
                1.,
                0.,
            ],
            &[],
        )
        .unwrap();
        assert_eq!(draws(&s, id), 1);
    }

    /// Before its first size a shown canvas is 0×0: nothing covers it, nothing is dropped.
    #[test]
    fn a_canvas_not_shown_yet_drops_nothing() {
        let s = store();
        let id = s.create(0, 0, true).unwrap();
        let sprite = s.create(8, 8, false).unwrap();
        s.apply(
            &[
                op::FILL_RECT as f64,
                sprite as f64,
                0.,
                0.,
                8.,
                8.,
                RED,
                1.,
                0.,
            ],
            &[],
        )
        .unwrap();
        s.apply(
            &[
                op::FILL_RECT as f64,
                id as f64,
                0.,
                0.,
                200.,
                100.,
                BLUE,
                1.,
                0.,
            ],
            &[],
        )
        .unwrap();
        s.apply(
            &[
                op::FILL_RECT as f64,
                id as f64,
                50.,
                50.,
                10.,
                10.,
                RED,
                1.,
                0.,
            ],
            &[],
        )
        .unwrap();
        s.apply(
            &image_op(id, sprite, [0., 0., 8., 8.], [0., 0., 8., 8.], 1.),
            &[],
        )
        .unwrap();
        assert_eq!(draws(&s, id), 3);
        // Nor does a clearRect: at 0×0 any rectangle looks like all of it.
        s.apply(&[op::CLEAR_RECT as f64, id as f64, 0., 0., 10., 10.], &[])
            .unwrap();
        assert_eq!(draws(&s, id), 3);
    }

    /// What the kept pictures of `s` really take, counted from the pictures.
    fn kept(s: &CanvasStore) -> u64 {
        s.canvases
            .borrow()
            .values()
            .map(|c| match &c.surface {
                Surface::Memory(m) => {
                    let size = |p: &Rc<Picture>| {
                        let image = &p.image;
                        (image.size(0).width.0 * image.size(0).height.0 * 4) as u64
                    };
                    m.picture.iter().map(|(_, p)| size(p)).sum::<u64>()
                        + m.parts.values().map(size).sum::<u64>()
                }
                _ => 0,
            })
            .sum()
    }

    /// The count of kept pictures follows a sheet that is drawn on (its old
    /// parts and its old whole picture go) and one that is resized past what
    /// is left (every kept picture goes).
    #[test]
    fn the_count_follows_redrawn_and_resized_sheets() {
        let s = CanvasStore {
            limit: 4 * 1024 * 1024,
            ..CanvasStore::default()
        };
        let id = s.create(0, 0, true).unwrap();
        sized(&s, id, 256, 256);
        let sheet = s.create(256, 256, false).unwrap();
        let paint = |color: f64| {
            s.apply(
                &[
                    op::FILL_RECT as f64,
                    sheet as f64,
                    0.,
                    0.,
                    256.,
                    256.,
                    color,
                    1.,
                    0.,
                ],
                &[],
            )
            .unwrap();
        };
        let show = || {
            let mut ops = image_op(id, sheet, [0., 0., 256., 256.], [0., 0., 32., 32.], 1.);
            ops.extend(image_op(
                id,
                sheet,
                [16., 16., 16., 16.],
                [40., 0., 16., 16.],
                1.,
            ));
            s.apply(&ops, &[]).unwrap();
        };
        paint(RED);
        show();
        let one = 256 * 256 * 4 + 16 * 16 * 4;
        assert_eq!((s.cached.get(), kept(&s)), (one, one));
        // Drawn on: the next frame's parts and whole replace the old ones.
        for color in [BLUE, RED, BLUE] {
            paint(color);
            show();
            assert_eq!((s.cached.get(), kept(&s)), (one, one), "redrawn in {color}");
        }
        // Grown so that it fits only without the kept pictures: they go.
        s.apply(&[op::SIZE as f64, sheet as f64, 1024., 1000.], &[])
            .unwrap();
        assert_eq!(s.bytes.get(), 1024 * 1000 * 4);
        assert_eq!((s.cached.get(), kept(&s)), (0, 0));
        assert!(s.bytes.get() + s.cached.get() <= s.limit);
    }

    /// The pictures kept for the GPU (whole and parts) count with the canvases
    /// against one limit: scrolling over many tiles of many sheets stays within
    /// it, and drawing goes on.
    #[test]
    fn kept_pictures_share_the_limit_with_the_canvases() {
        let s = CanvasStore {
            limit: 4 * 1024 * 1024,
            ..CanvasStore::default()
        };
        let id = s.create(0, 0, true).unwrap();
        sized(&s, id, 256, 256);
        let sheets: Vec<u32> = (0..4).map(|_| s.create(256, 256, false).unwrap()).collect();
        for sheet in &sheets {
            s.apply(
                &[
                    op::FILL_RECT as f64,
                    *sheet as f64,
                    0.,
                    0.,
                    256.,
                    256.,
                    RED,
                    1.,
                    0.,
                ],
                &[],
            )
            .unwrap();
        }
        // 40 frames of a camera scrolling a pixel at a time over 16×16 tiles of every sheet.
        for frame in 0..40 {
            let mut ops = vec![
                op::FILL_RECT as f64,
                id as f64,
                0.,
                0.,
                256.,
                256.,
                BLUE,
                1.,
                0.,
            ];
            for (i, sheet) in sheets.iter().enumerate() {
                for t in 0..16 {
                    let (sx, sy) = ((t * 14 + frame % 16) as f64, (i * 40 + frame) as f64);
                    ops.extend(image_op(
                        id,
                        *sheet,
                        [sx, sy, 16., 16.],
                        [t as f64 * 16., 0., 16., 16.],
                        1.,
                    ));
                }
                // And the whole sheet, small.
                ops.extend(image_op(
                    id,
                    *sheet,
                    [0., 0., 256., 256.],
                    [0., 100., 32., 32.],
                    1.,
                ));
            }
            s.apply(&ops, &[]).unwrap();
            assert!(
                s.bytes.get() + kept(&s) <= s.limit,
                "frame {frame}: canvases {} + pictures {} > {}",
                s.bytes.get(),
                kept(&s),
                s.limit
            );
            assert_eq!(s.cached.get(), kept(&s), "the count is what is kept");
            assert_eq!(draws(&s, id), 1 + 4 * 17, "every draw still made");
        }
        // A canvas that grows past what is left lets the kept pictures go.
        let big = s.create(512, 1024, false).unwrap();
        assert!(s.bytes.get() + s.cached.get() <= s.limit);
        s.release(big);
        s.apply(
            &image_op(id, sheets[0], [0., 0., 256., 256.], [0., 0., 32., 32.], 1.),
            &[],
        )
        .unwrap();
        let before = s.cached.get();
        assert!(before >= 256 * 256 * 4, "the sheet is kept again");
        s.release(sheets[0]);
        assert_eq!(
            s.cached.get(),
            kept(&s),
            "a canvas let go takes its pictures along"
        );
        assert!(s.cached.get() < before);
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
        assert!(FontSpec::parse("1024px sans-serif").is_some());
        assert!(
            FontSpec::parse("1025px sans-serif").is_none(),
            "past MAX_FONT_PX"
        );
        assert!(FontSpec::parse("200em sans-serif").is_none());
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
