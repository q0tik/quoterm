//! The startup animation: the Quoterm mark drawn over the first frames of a
//! freshly opened window, then faded out to show the window under it.
//!
//! It never holds anything up and never takes input: the window, its
//! terminals and the core connection are already live underneath, the layer
//! has no hitbox (clicks and keys go to the window), and it is gone
//! [`DURATION`] after the window comes on screen. It plays once per process (not when an open window is raised
//! again), not on the Win98 layout (that one has its own boot screen), not
//! with `startup_animation: false` in settings.json, and not when the system
//! asks for reduced motion.
//!
//! The mark is the one in `assets/brand/quoterm-mark.svg`, in the same
//! ring-centred units: the ring draws itself around, the tail slides out of
//! it, the ears pop up with a little spring, and the whole layer fades.

use gpui::{Bounds, Hsla, PathBuilder, Pixels, Point, Window, canvas, div, point, prelude::*, px, rgb};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// From the window coming on screen to the layer being gone.
pub const DURATION: Duration = Duration::from_millis(440);

// Phase boundaries in milliseconds from the clock's start.
const RING: (f32, f32) = (0.0, 170.0);
const TAIL: (f32, f32) = (120.0, 250.0);
const LEFT_EAR: (f32, f32) = (190.0, 320.0);
const RIGHT_EAR: (f32, f32) = (215.0, 345.0);
const FADE: (f32, f32) = (360.0, 440.0);

// The mark, ring-centred (see assets/brand/quoterm-mark.svg).
const OUTER: f32 = 278.0;
const INNER: f32 = 197.0;
const TAIL_SHAPE: [(f32, f32); 5] = [(107.0, 93.0), (287.0, 273.0), (252.0, 308.0), (202.0, 308.0), (47.0, 153.0)];
/// Left ear: tip, then the two corners buried in the ring.
const EAR: [(f32, f32); 3] = [(-262.0, -290.0), (-229.0, -120.0), (-100.0, -241.0)];
/// The mark's height in units (ear tips to the tail's end), and its box's centre.
const HEIGHT: f32 = 598.0;
const CENTRE: (f32, f32) = (4.5, 9.0);

const GRAPHITE: u32 = 0x0D0E14;
const IVORY: u32 = 0xF9EEDC;

static PLAYED: AtomicBool = AtomicBool::new(false);

/// Whether a new window should play it. `first` comes from [`first_window`].
pub fn wanted(enabled: bool, reduce_motion: bool, own_start: bool, first: bool) -> bool {
    enabled && !reduce_motion && !own_start && first
}

/// True for the first window of this process only (and never in tests, where
/// windows open by the hundred and time doesn't pass).
pub fn first_window() -> bool {
    !cfg!(test) && !PLAYED.swap(true, Ordering::Relaxed)
}

/// The system's "reduce motion": macOS reports it; elsewhere, whatever GPUI was told.
pub fn reduce_motion(cx: &gpui::App) -> bool {
    cx.reduce_motion() || platform::reduce_motion()
}

#[derive(Default)]
pub struct Splash {
    /// The first frame drawn.
    shown: Option<Instant>,
    /// When the animation's clock started: once the window is on screen.
    started: Option<Instant>,
    frames: u32,
}

/// The longest the clock waits for the window to become active (one opened
/// behind another app never does).
const WAIT: Duration = Duration::from_millis(600);

impl Splash {
    fn elapsed(&self) -> Duration {
        self.started.map_or(Duration::ZERO, |s| s.elapsed())
    }

    /// Fading out: what opens after it (Welcome, What's New) can open now,
    /// under the layer, and show through as it fades.
    pub fn fading(&self) -> bool {
        self.elapsed().as_secs_f32() * 1000.0 >= FADE.0
    }

    /// The layer for this frame, or None once it is over (drop it then).
    ///
    /// The window's first frames are drawn before macOS puts it on screen, and
    /// the app finishes starting up in between: the clock starts when the
    /// window becomes active, so no phase plays unseen. Until then the layer
    /// is plain graphite, so the window doesn't flash its content first.
    pub fn element(&mut self, window: &mut Window) -> Option<impl IntoElement + use<>> {
        let shown = *self.shown.get_or_insert_with(Instant::now);
        if self.started.is_none() && (window.is_window_active() || shown.elapsed() >= WAIT) {
            tracing::info!("startup animation: starts {:?} after the first frame", shown.elapsed());
            self.started = Some(Instant::now());
        }
        let elapsed = self.elapsed();
        if elapsed >= DURATION {
            tracing::info!("startup animation: done, {} frames in {:?}", self.frames, shown.elapsed());
            return None;
        }
        self.frames += 1;
        window.request_animation_frame();
        let ms = elapsed.as_secs_f32() * 1000.0;
        Some(
            div().absolute().top_0().left_0().size_full().child(
                canvas(|_, _, _| {}, move |bounds, _, window, _| paint(ms, bounds, window)).size_full(),
            ),
        )
    }
}

/// Where `ms` is within `(from, to)`, 0..1.
fn progress(ms: f32, (from, to): (f32, f32)) -> f32 {
    ((ms - from) / (to - from)).clamp(0.0, 1.0)
}

fn ease_out_cubic(t: f32) -> f32 {
    1.0 - (1.0 - t).powi(3)
}

/// Overshoots a little past 1 and settles: the ears' spring.
fn ease_out_back(t: f32) -> f32 {
    let c1 = 2.2;
    let c3 = c1 + 1.0;
    1.0 + c3 * (t - 1.0).powi(3) + c1 * (t - 1.0).powi(2)
}

/// What the frame at `ms` shows, in mark units: ring sweep (0..1), tail
/// offset along its diagonal and opacity, each ear's scale, and the layer's
/// opacity and the mark's scale while it fades.
#[derive(Debug, PartialEq)]
pub struct Frame {
    pub ring: f32,
    pub tail_offset: f32,
    pub tail_alpha: f32,
    pub ears: [f32; 2],
    pub alpha: f32,
    pub zoom: f32,
}

pub fn frame(ms: f32) -> Frame {
    let tail = ease_out_cubic(progress(ms, TAIL));
    let fade = progress(ms, FADE);
    Frame {
        ring: ease_out_cubic(progress(ms, RING)),
        tail_offset: (1.0 - tail) * -150.0,
        tail_alpha: progress(ms, (TAIL.0, TAIL.0 + 40.0)),
        ears: [LEFT_EAR, RIGHT_EAR].map(|phase| {
            let t = progress(ms, phase);
            if t == 0.0 { 0.0 } else { ease_out_back(t) }
        }),
        alpha: 1.0 - fade * fade,
        zoom: 1.0 + 0.06 * fade,
    }
}

fn paint(ms: f32, bounds: Bounds<Pixels>, window: &mut Window) {
    let f = frame(ms);
    let with_alpha = |hex: u32, a: f32| -> Hsla {
        let mut c: Hsla = rgb(hex).into();
        c.a = a;
        c
    };
    window.paint_quad(gpui::fill(bounds, with_alpha(GRAPHITE, f.alpha)));
    let ivory = with_alpha(IVORY, f.alpha);
    let side = f32::from(bounds.size.width).min(f32::from(bounds.size.height));
    // About a fifth of the window's short side, within reason.
    let scale = (side * 0.2).clamp(72.0, 168.0) / HEIGHT * f.zoom;
    let centre = bounds.center();
    let origin = (f32::from(centre.x) - CENTRE.0 * scale, f32::from(centre.y) - CENTRE.1 * scale);
    let at = |(x, y): (f32, f32)| -> Point<Pixels> { point(px(origin.0 + x * scale), px(origin.1 + y * scale)) };

    // The ring: a thick stroke drawn around from where the tail crosses it.
    if f.ring > 0.0 {
        let radius = (OUTER + INNER) / 2.0;
        let start = std::f32::consts::FRAC_PI_4;
        let sweep = std::f32::consts::TAU * f.ring;
        let steps = ((96.0 * f.ring).ceil() as usize).max(2);
        let mut path = PathBuilder::stroke(px((OUTER - INNER) * scale));
        for i in 0..=steps {
            let a = start - sweep * i as f32 / steps as f32;
            let p = at((radius * a.cos(), radius * a.sin()));
            if i == 0 { path.move_to(p) } else { path.line_to(p) }
        }
        if let Ok(path) = path.build() {
            window.paint_path(path, ivory);
        }
    }

    // The tail slides out along its diagonal.
    if f.tail_alpha > 0.0 {
        let shift = f.tail_offset;
        let mut path = PathBuilder::fill();
        let points: Vec<_> = TAIL_SHAPE.iter().map(|&(x, y)| at((x + shift, y + shift))).collect();
        path.add_polygon(&points, true);
        if let Ok(path) = path.build() {
            window.paint_path(path, with_alpha(IVORY, f.alpha * f.tail_alpha));
        }
    }

    // The ears grow from their base in the ring, overshooting a little.
    for (side, grow) in [(-1.0f32, f.ears[0]), (1.0, f.ears[1])] {
        if grow <= 0.0 {
            continue;
        }
        let ear = if side < 0.0 { EAR } else { EAR.map(|(x, y)| (-x, y)) };
        let base = ((ear[1].0 + ear[2].0) / 2.0, (ear[1].1 + ear[2].1) / 2.0);
        let points: Vec<_> = ear
            .iter()
            .map(|&(x, y)| at((base.0 + (x - base.0) * grow, base.1 + (y - base.1) * grow)))
            .collect();
        let mut path = PathBuilder::fill();
        path.add_polygon(&points, true);
        if let Ok(path) = path.build() {
            window.paint_path(path, ivory);
        }
    }
}

#[cfg(target_os = "macos")]
mod platform {
    /// System Settings › Accessibility › Display › Reduce motion.
    pub fn reduce_motion() -> bool {
        use objc2::runtime::{AnyClass, AnyObject, Bool};
        use objc2::msg_send;
        let Some(class) = AnyClass::get(c"NSWorkspace") else { return false };
        // SAFETY: both are documented NSWorkspace methods without arguments;
        // the shared workspace is a singleton that outlives this call.
        unsafe {
            let workspace: *mut AnyObject = msg_send![class, sharedWorkspace];
            if workspace.is_null() {
                return false;
            }
            let reduce: Bool = msg_send![&*workspace, accessibilityDisplayShouldReduceMotion];
            reduce.as_bool()
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod platform {
    pub fn reduce_motion() -> bool {
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The app names no layout or mod to skip the animation: a layout says so
    /// at its root (`"splash": false`), a mod in its mod.json. Quoterm 98 does both
    /// (its mod covers a person's own copy of the layout, made before the flag).
    #[test]
    fn a_layout_or_a_mod_that_draws_its_own_start_says_so() {
        let layout: crate::layout::Node = serde_json::from_str(include_str!("../../defaults/layouts/win98.json")).unwrap();
        assert_eq!(layout.splash, Some(false));
        let hint: crate::mods::Hint = serde_json::from_str(include_str!("../../defaults/mods/win98/mod.json")).unwrap();
        assert_eq!(hint.splash, Some(false));
        let main: crate::layout::Node = serde_json::from_str(include_str!("../../defaults/layouts/main.json")).unwrap();
        assert_eq!(main.splash, None);
        let source = include_str!("../window.rs");
        let start = source.find("fn draws_own_start").unwrap();
        let body = &source[start..start + source[start..].find("\n    }\n").unwrap()];
        assert!(!body.contains('"'), "the check names no layout or mod: {body}");
    }

    #[test]
    fn plays_only_when_wanted() {
        assert!(wanted(true, false, false, true));
        assert!(!wanted(false, false, false, true), "startup_animation: false");
        assert!(!wanted(true, true, false, true), "reduce motion");
        assert!(!wanted(true, false, true, true), "the layout or a mod in it draws its own start (Quoterm 98's boot screen)");
        assert!(!wanted(true, false, false, false), "a window raised again, or a second one");
        // Tests open many windows: none of them plays it.
        assert!(!first_window());
    }

    #[test]
    fn every_phase_shows_and_the_layer_ends_within_its_budget() {
        assert!(DURATION >= Duration::from_millis(300) && DURATION <= Duration::from_millis(450));
        let start = frame(0.0);
        assert_eq!((start.ring, start.tail_alpha, start.ears, start.alpha), (0.0, 0.0, [0.0, 0.0], 1.0));
        // Ring half drawn before the tail shows.
        let early = frame(60.0);
        assert!(early.ring > 0.4 && early.ring < 1.0 && early.tail_alpha == 0.0, "{early:?}");
        // The tail out, the ears springing past full size.
        let ears = frame(280.0);
        assert_eq!(ears.ring, 1.0);
        assert_eq!(ears.tail_offset, 0.0);
        assert!(ears.ears[0] > 1.0, "a little overshoot: {ears:?}");
        // Held whole, then faded to nothing.
        let held = frame(355.0);
        assert_eq!((held.ears, held.alpha), ([1.0, 1.0], 1.0));
        assert_eq!(frame(DURATION.as_millis() as f32).alpha, 0.0);
    }
}
