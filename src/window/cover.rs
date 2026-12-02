//! Windows in a block: a mod opened with `kind: "window", in: "tab"` (or a
//! block id) is drawn in place of what that block shows: the center of the
//! app for `"tab"`, the block showing the tab's terminals. It fills the
//! block and stays there (nothing drags it, its presses are its own), takes
//! the keyboard while open (what it covers isn't on screen), and closing it
//! shows the block's own content again, untouched: the terminals stay
//! attached under it, as an unselected tab's do. With the block not on
//! screen (another layout, a hidden panel) it covers the whole window.
//! `in: "tab"` also closes when another tab is shown, as that tab's content.

use super::*;

/// `in`'s word for the block showing the tab's terminals.
pub const TAB: &str = "tab";

impl AppWindow {
    /// The window drawn in block `n` now: the last one opened in it.
    pub(super) fn cover_of(&self, n: &Node) -> Option<&Overlay> {
        let tab = matches!(n.content(), Some(Content::Context { .. }));
        self.overlays.iter().rev().find(|o| o.cover.as_deref().is_some_and(|b| b == n.id || (b == TAB && tab)))
    }

    /// The window in a block opened last, which has the keyboard when no dialog does.
    pub(super) fn top_cover(&self) -> Option<&Overlay> {
        self.overlays.iter().rev().find(|o| o.cover.is_some())
    }

    /// A window in a block: as big as the block, with a pane's corners unless `frame: "none"`.
    pub(super) fn render_cover(&self, o: &Overlay, rendered_dividers: &mut HashSet<(String, usize)>, cx: &mut Context<Self>) -> AnyElement {
        let content = match &o.layout {
            Some(l) => self.render_node(l, &HashSet::new(), None, rendered_dividers, cx),
            None => self.render_slot(&o.slot, cx),
        };
        let (bounds, slot) = (self.bounds.clone(), o.slot.clone());
        let body = div()
            .id(SharedString::from(format!("ov-{}", o.id)))
            .track_focus(&o.focus)
            .size_full()
            .flex()
            .overflow_hidden()
            .when(!o.bare, |d| d.bg(c("background")).border_1().border_color(c("border")).rounded(settings::z(10.0)))
            .occlude()
            // Its presses are its own: nothing under it or around it hears them, nothing drags it.
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .child(content);
        // Where it is (its border included), for checks and `herdr-app shot`.
        div()
            .relative()
            .size_full()
            .flex()
            .child(canvas(move |b, _, _| { bounds.borrow_mut().insert(slot, b); }, |_, _, _, _| {}).absolute().size_full())
            .child(body)
            .into_any_element()
    }

    /// `in: "tab"` stands for the tab it opened over: another tab shown closes it.
    pub(super) fn follow_tab(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(tab) = self.model.active_tab().map(|t| t.id.clone()) else { return };
        let mut gone = Vec::new();
        for o in self.overlays.iter_mut().filter(|o| o.cover.as_deref() == Some(TAB)) {
            match &o.cover_tab {
                None => o.cover_tab = Some(tab.clone()),
                Some(t) if *t != tab => gone.push(o.id.clone()),
                Some(_) => {}
            }
        }
        if !gone.is_empty() {
            cx.defer_in(window, move |this, window, cx| {
                for id in &gone {
                    this.close_overlay(id, window, cx);
                }
            });
        }
    }
}
