//! QUOTERM: `transition(property, { from })`, an entrance value.
//!
//! A transition's state adopts its first target at once, so an element that
//! mounts (a hover card's content, a bar drawn for the first time) cannot fade
//! or grow in. `from` is where a newly created state starts instead. The value
//! tests drive `gpui_base::motion` directly, the way the materializer does;
//! the script tests check the declaration reaches it and asks for frames.

use std::{
    cell::{Cell, RefCell},
    ops::Deref,
    rc::Rc,
    time::Duration,
};

use gpui::{
    AppContext as _, Entity, IntoElement as _, Modifiers, Render, TestAppContext,
    VisualTestContext, WindowHandle, point, px, size,
};
use gpui_base::motion::{MotionStatus, MotionValue, Transition, transition_from_with_status};

use crate::{ScriptView, ShellRuntime};

struct EntranceView {
    initial: Option<f32>,
    target: Rc<Cell<f32>>,
    samples: Rc<RefCell<Vec<MotionValue<f32>>>>,
}

impl Render for EntranceView {
    fn render(
        &mut self,
        window: &mut gpui::Window,
        cx: &mut gpui::Context<Self>,
    ) -> impl gpui::IntoElement {
        self.samples.borrow_mut().push(transition_from_with_status(
            ("entrance-test", "value"),
            self.initial,
            self.target.get(),
            Transition::new(Duration::from_millis(100)).ease(|t| t),
            window,
            cx,
        ));
        gpui::div()
    }
}

struct Entrance {
    window: WindowHandle<EntranceView>,
    target: Rc<Cell<f32>>,
    samples: Rc<RefCell<Vec<MotionValue<f32>>>>,
}

impl Entrance {
    fn open(cx: &mut TestAppContext, initial: Option<f32>, target: f32) -> Self {
        let target = Rc::new(Cell::new(target));
        let samples = Rc::new(RefCell::new(Vec::new()));
        let window = cx.open_window(size(px(100.), px(100.)), {
            let target = target.clone();
            let samples = samples.clone();
            move |_, _| EntranceView {
                initial,
                target,
                samples,
            }
        });
        cx.run_until_parked();
        Self {
            window,
            target,
            samples,
        }
    }

    fn first(&self) -> MotionValue<f32> {
        self.samples.borrow()[0]
    }

    fn after(&self, cx: &mut TestAppContext, ms: u64) -> MotionValue<f32> {
        cx.executor().advance_clock(Duration::from_millis(ms));
        self.window
            .update(cx, |_, window, _| window.refresh())
            .unwrap();
        cx.run_until_parked();
        *self.samples.borrow().last().unwrap()
    }

    fn pending_frames(&self, cx: &mut TestAppContext) -> usize {
        self.window
            .update(cx, |_, window, cx| window.simulate_next_frame(cx))
            .unwrap()
    }
}

#[gpui::test]
fn the_first_value_is_the_entrance_value_then_it_moves_to_the_target(cx: &mut TestAppContext) {
    let e = Entrance::open(cx, Some(0.0), 10.0);
    assert_eq!(e.first().value, 0.0);
    assert_eq!(e.first().status, MotionStatus::Running);
    assert_eq!(e.after(cx, 50).value, 5.0);
    let done = e.after(cx, 50);
    assert_eq!(done.value, 10.0);
    assert_eq!(done.status, MotionStatus::Finished);
}

#[gpui::test]
fn the_entrance_value_only_applies_to_a_new_state(cx: &mut TestAppContext) {
    let e = Entrance::open(cx, Some(0.0), 10.0);
    assert_eq!(e.after(cx, 100).value, 10.0);
    e.target.set(20.0);
    assert_eq!(
        e.after(cx, 0).value,
        10.0,
        "a later change starts from the current value, not from the entrance value"
    );
    assert_eq!(e.after(cx, 50).value, 15.0);
}

#[gpui::test]
fn without_an_entrance_value_the_first_target_is_adopted(cx: &mut TestAppContext) {
    let e = Entrance::open(cx, None, 10.0);
    assert_eq!(e.first().value, 10.0);
    assert_eq!(e.first().status, MotionStatus::Idle);
    assert_eq!(e.pending_frames(cx), 0);
}

#[gpui::test]
fn reduced_motion_shows_the_target_at_once(cx: &mut TestAppContext) {
    cx.update(|cx| cx.set_reduce_motion(true));
    let e = Entrance::open(cx, Some(0.0), 10.0);
    assert_eq!(e.first().value, 10.0);
    assert_eq!(e.first().status, MotionStatus::Finished);
    assert_eq!(e.pending_frames(cx), 0, "a skipped entrance asks for no frames");
}

const GROWING_BAR: &str = r#"
import { View, div } from "gpui-kit";

export default class Bar extends View {
  render() {
    return div().child(div().id("fill").h(4).w(120).transition("width", POLICY));
  }
}
"#;

fn script(cx: &mut TestAppContext, policy: &str) -> (VisualTestContext, Entity<ScriptView>) {
    cx.update(|cx| crate::init(cx));
    let runtime = ShellRuntime::new_isolated().expect("runtime");
    cx.update(|cx| runtime.set_global(cx));
    let source = GROWING_BAR.replace("POLICY", policy);
    let view_type = runtime.load_source("entrance", &source).expect("load");
    let window = cx.add_window(|_, _| Empty);
    let mut context = VisualTestContext::from_window(*window.deref(), cx);
    let view = context.update(|window, cx| {
        let object = runtime
            .instantiate(&view_type, window, cx)
            .expect("instantiate");
        cx.new(|_| ScriptView::new(runtime.clone(), object))
    });
    (context, view)
}

fn first_frame(context: &mut VisualTestContext, view: &Entity<ScriptView>) -> usize {
    let view = view.clone();
    context.draw(gpui::Point::default(), size(px(400.), px(300.)), move |_, _| {
        view.into_any_element()
    });
    context.update(|window, cx| window.simulate_next_frame(cx))
}

fn tree(context: &mut VisualTestContext, view: &Entity<ScriptView>) -> String {
    context.update(|_, cx| {
        view.read(cx)
            .snapshot()
            .map(crate::RenderSnapshot::debug_tree)
            .unwrap_or_default()
    })
}

#[gpui::test]
fn a_script_entrance_is_kept_in_the_snapshot_and_animates_natively(cx: &mut TestAppContext) {
    let (mut context, view) = script(cx, "{ duration: 600, from: 0 }");
    assert_eq!(
        first_frame(&mut context, &view),
        1,
        "a mounting value with `from` must ask for native frames"
    );
    let tree = tree(&mut context, &view);
    assert!(
        tree.contains(":transition(width, 600ms, 0ms, ease-out, from 0)"),
        "the entrance value was not retained in the snapshot: {tree}"
    );
}

#[gpui::test]
fn a_script_transition_without_from_mounts_at_its_value(cx: &mut TestAppContext) {
    let (mut context, view) = script(cx, "{ duration: 600 }");
    assert_eq!(first_frame(&mut context, &view), 0);
    let tree = tree(&mut context, &view);
    assert!(
        tree.contains(":transition(width, 600ms, 0ms, ease-out)"),
        "unchanged declaration: {tree}"
    );
}

#[gpui::test]
fn a_script_entrance_under_reduced_motion_asks_for_no_frames(cx: &mut TestAppContext) {
    cx.update(|cx| cx.set_reduce_motion(true));
    let (mut context, view) = script(cx, "{ duration: 600, from: 0 }");
    assert_eq!(first_frame(&mut context, &view), 0);
}

#[gpui::test]
fn a_script_entrance_must_be_a_finite_number(cx: &mut TestAppContext) {
    cx.update(|cx| crate::init(cx));
    let runtime = ShellRuntime::new_isolated().expect("runtime");
    cx.update(|cx| runtime.set_global(cx));
    let window = cx.add_window(|_, _| Empty);
    let mut context = VisualTestContext::from_window(*window.deref(), cx);
    for (name, from) in [("text", "\"0\""), ("nan", "NaN"), ("infinite", "Infinity")] {
        let source = GROWING_BAR.replace("POLICY", &format!("{{ duration: 600, from: {from} }}"));
        let view_type = runtime.load_source(name, &source).expect("load");
        let object = context
            .update(|window, cx| runtime.instantiate(&view_type, window, cx))
            .expect("instantiate");
        let error = context
            .update(|window, cx| runtime.render_to_spec(&object, None, window, cx))
            .expect_err("an entrance value Rust cannot sample must fail at the call site");
        assert!(
            error.to_string().contains("transition from must be a finite number"),
            "`from: {from}` must explain its invalid field: {error}"
        );
    }
}

struct Empty;

impl Render for Empty {
    fn render(
        &mut self,
        _: &mut gpui::Window,
        _: &mut gpui::Context<Self>,
    ) -> impl gpui::IntoElement {
        gpui::div()
    }
}

/// A hover card with an entrance in its content. Its trigger is at the top
/// left; the content is what the entrance is on.
const HOVER_CARD_ENTRANCE: &str = r#"
import { View, div } from "gpui-kit";
import { v_flex, HoverCard } from "gpui-base";

export default class Card extends View {
  render() {
    return v_flex().w(400).h(400).child(
      HoverCard.new("card").anchor("top_left").open_delay(50).close_delay(50)
        .trigger(div().w(300).h(40).child("Hover"))
        .content(div().id("body").w(200).h(160).opacity(1).transition("opacity", { duration: 600, from: 0 })),
    );
  }
}
"#;

/// One card view in a window, drawn once.
fn hover_card_view(cx: &mut TestAppContext, source: &str) -> VisualTestContext {
    cx.update(|cx| crate::init(cx));
    let runtime = ShellRuntime::new_isolated().expect("runtime");
    cx.update(|cx| runtime.set_global(cx));
    let view_type = runtime.load_source("card.js", source).expect("load");
    let window = cx.add_window(move |window, cx| {
        let object = runtime.instantiate(&view_type, window, cx).expect("instantiate");
        ScriptView::new(runtime, object)
    });
    let mut context = VisualTestContext::from_window(*window.deref(), cx);
    // The pointer starts at the origin, on the trigger: move it off first.
    context.simulate_mouse_move(point(px(390.), px(390.)), None, Modifiers::default());
    context.update(|window, cx| window.draw(cx).clear(cx));
    context
}

fn pending_frames(context: &mut VisualTestContext) -> usize {
    context.update(|window, cx| window.simulate_next_frame(cx))
}

fn wait(context: &mut VisualTestContext, ms: u64) {
    context.executor().advance_clock(Duration::from_millis(ms));
    context.run_until_parked();
    context.update(|window, cx| window.draw(cx).clear(cx));
    context.update(|window, cx| window.draw(cx).clear(cx));
}

/// The entrance must play when the card actually opens, every time, and not
/// run out while the card is shut (base builds the content only when open).
#[gpui::test]
fn a_hover_card_entrance_plays_on_each_open_not_while_shut(cx: &mut TestAppContext) {
    let still = HOVER_CARD_ENTRANCE.replace(r#".transition("opacity", { duration: 600, from: 0 })"#, "");
    let baseline = pending_frames(&mut hover_card_view(cx, &still));
    let mut context = hover_card_view(cx, HOVER_CARD_ENTRANCE);
    assert_eq!(
        pending_frames(&mut context),
        baseline,
        "a shut card's entrance must not run, nor ask for frames of its own"
    );
    wait(&mut context, 2000);

    for open in 1..=2 {
        context.simulate_mouse_move(point(px(20.), px(20.)), None, Modifiers::default());
        wait(&mut context, 60);
        assert!(
            pending_frames(&mut context) > 0,
            "open {open}: the entrance starts when the card opens, after 2 s shut"
        );
        wait(&mut context, 300);
        assert!(pending_frames(&mut context) > 0, "open {open}: still running 360 ms in");
        wait(&mut context, 700);
        assert!(
            (0..3).any(|_| pending_frames(&mut context) == 0),
            "open {open}: and it finishes, so frames stop"
        );
        context.simulate_mouse_move(point(px(390.), px(390.)), None, Modifiers::default());
        wait(&mut context, 60);
        wait(&mut context, 2000);
        assert!((0..3).any(|_| pending_frames(&mut context) == 0), "shut again: nothing runs");
    }
}

/// Materializations of a pulsing view over 300 ms of clock, after its first draw.
fn loop_rematerializations(cx: &mut TestAppContext, reduce: bool) -> u64 {
    cx.update(|cx| crate::init(cx));
    cx.update(|cx| cx.set_reduce_motion(reduce));
    let runtime = ShellRuntime::new_isolated().expect("runtime");
    cx.update(|cx| runtime.set_global(cx));
    let source = r#"
import { View, div } from "gpui-kit";
export default class Pulse extends View {
  render() {
    return div().child(div().id("dot").w(10).h(10).opacity(1).loop("opacity", { from: 0.45, to: 1, period: 1200 }));
  }
}
"#;
    let view_type = runtime.load_source("pulse.js", source).expect("load");
    let for_view = Rc::clone(&runtime);
    let (_root, context) = cx.add_window_view(move |window, cx| {
        let object = for_view.instantiate(&view_type, window, cx).expect("instantiate");
        let view = cx.new(|_| ScriptView::new(for_view, object));
        crate::root::ShellRoot::new(view.into(), window, cx)
    });
    let mut context = context.clone();
    context.update(|window, cx| window.draw(cx).clear(cx));
    wait(&mut context, 0);
    let before = runtime.metrics().read().materializations();
    for _ in 0..3 {
        wait(&mut context, 100);
    }
    runtime.metrics().read().materializations() - before
}

#[gpui::test]
fn a_loop_animates_natively(cx: &mut TestAppContext) {
    assert!(loop_rematerializations(cx, false) > 0, "a loop wakes its view to move");
}

#[gpui::test]
fn reduced_motion_keeps_a_loop_still(cx: &mut TestAppContext) {
    assert_eq!(loop_rematerializations(cx, true), 0, "a still loop wakes nothing");
}
