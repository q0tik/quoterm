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

/// Whether `in: cover` names block `n`: its id, or `"tab"` for the block showing the tab.
fn in_block(cover: Option<&str>, n: &Node) -> bool {
    cover.is_some_and(|b| b == n.id || (b == TAB && matches!(n.content(), Some(Content::Context { .. }))))
}

impl AppWindow {
    /// The window drawn in block `n` now (one per block: opening another replaces it).
    pub(super) fn cover_of(&self, n: &Node) -> Option<&Overlay> {
        self.overlays.iter().rev().find(|o| in_block(o.cover.as_deref(), n))
    }

    /// The window in a block opened last, which has the keyboard when no dialog does.
    pub(super) fn top_cover(&self) -> Option<&Overlay> {
        self.overlays.iter().rev().find(|o| o.cover.is_some())
    }

    /// What has the keyboard instead of the panes: the top dialog, else the
    /// window in a block opened last. While one is open, nothing that moves the
    /// focused pane (a split, `pane.go`, an agent's new pane) takes the keys
    /// to a pane, and the close keys close it, not what's under it.
    pub(super) fn key_holder(&self) -> Option<&Overlay> {
        self.overlays.iter().rev().find(|o| o.kind.modal_keys()).or_else(|| self.top_cover())
    }

    /// What the close keys (⌘W, ⌘⇧W, `overlay.close` without an id) close:
    /// the key holder, except that a window floating over a window in a block
    /// (opened after it, so drawn on top: the bot card's Office look over the
    /// office in the center) goes first, as what the person sees on top.
    pub(super) fn close_target(&self) -> Option<&Overlay> {
        let holder = self.key_holder()?;
        if holder.cover.is_none() {
            return Some(holder);
        }
        let at = self.overlays.iter().position(|o| o.id == holder.id)?;
        self.overlays[at + 1..].iter().rev().find(|o| o.kind == OverlayKind::Window && o.cover.is_none()).or(Some(holder))
    }

    /// The block of the layout a window `in` names, when on screen.
    pub(super) fn cover_block(&self, cover: &str) -> Option<&Node> {
        self.chrome.visible_blocks().into_iter().find(|n| in_block(Some(cover), n))
    }

    /// What windows in blocks hide: the blocks they're drawn in, and true when
    /// one has no block on screen and so covers the whole window. Hidden
    /// terminals aren't looked at (done stays unread) and can't get the keys.
    pub(super) fn hidden_by_covers(&self) -> (HashSet<String>, bool) {
        let mut blocks = HashSet::new();
        for b in self.overlays.iter().filter_map(|o| o.cover.as_deref()) {
            match self.cover_block(b) {
                Some(n) => blocks.insert(n.id.clone()),
                None => return (blocks, true),
            };
        }
        (blocks, false)
    }

    /// One window per block: the ones already in the block `cover` names go.
    pub(super) fn replace_cover(&mut self, cover: &str, window: &mut Window, cx: &mut Context<Self>) {
        let block = self.cover_block(cover).map(|n| n.id.clone());
        let same = |b: &str| b == cover || block.as_deref().is_some_and(|id| self.cover_block(b).is_some_and(|n| n.id == id));
        let gone: Vec<String> = self.overlays.iter().filter(|o| o.cover.as_deref().is_some_and(same)).map(|o| o.id.clone()).collect();
        for id in gone {
            self.remove_overlay(&id, window, cx);
        }
    }

    /// `pane.focus` and the agent commands show a pane: the windows hiding the
    /// tab (or the block `target`) close first, so the pane is seen with the keys.
    pub(super) fn uncover(&mut self, target: Option<&str>, window: &mut Window, cx: &mut Context<Self>) {
        let gone: Vec<String> = self
            .overlays
            .iter()
            .filter(|o| {
                o.cover.as_deref().is_some_and(|b| match self.cover_block(b) {
                    None => true,
                    Some(n) => matches!(n.content(), Some(Content::Context { .. })) || Some(n.id.as_str()) == target,
                })
            })
            .map(|o| o.id.clone())
            .collect();
        for id in gone {
            self.close_overlay(&id, window, cx);
        }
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
