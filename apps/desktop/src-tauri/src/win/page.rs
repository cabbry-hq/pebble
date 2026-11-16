//! What a web app's own page draws over the box: a header the text scrolls
//! under, a floating toolbar, a card, a dialog. The page draws them inside its
//! one window, so the windows in front (`covers`) don't show them; Marks drawn
//! there would sit on top of the app's controls.

use std::time::{Duration, Instant};

use windows::Win32::UI::Accessibility::{
    IUIAutomation, IUIAutomationElement, TreeScope_Children, UIA_BoundingRectanglePropertyId, UIA_DocumentControlTypeId,
};

use super::marks::PixelRect;

/// How far up from the box the page is looked at: the new Outlook's dialogs
/// hang from the thirteenth parent of its message body.
const DEPTH: usize = 24;
/// A look asks once per parent; past this long, what it found so far stands.
const BUDGET: Duration = Duration::from_millis(300);
/// While Marks show, the page is looked at again this often (for a card or a
/// dialog opened since), or `SPACING` times what the last look cost if longer.
const EVERY: Duration = Duration::from_millis(750);
const SPACING: u32 = 8;
/// An overlap thinner than this is two edges touching, not a cover.
const THIN: f64 = 2.0;
/// How many layers, and empty levels in them, are looked into for popups, and how deep.
const LOOKS: usize = 24;
const HOLLOW_DEPTH: usize = 6;

/// The box the Marks were last placed in and what its page draws over it.
#[derive(Default)]
pub(super) struct Page {
    /// The box, if it's in a web page (Chromium's), and the part of it in sight.
    web: Option<(IUIAutomationElement, PixelRect)>,
    covers: Vec<PixelRect>,
    next: Option<Instant>,
}

impl Page {
    /// The Marks were placed in `el`, with `frame` in sight: what its page draws over it.
    pub(super) fn placed(&mut self, automation: &IUIAutomation, el: Option<&IUIAutomationElement>, frame: &PixelRect) {
        let web = el.filter(|el| unsafe { el.CurrentFrameworkId() }.is_ok_and(|id| id == "Chrome"));
        self.web = web.map(|el| (el.clone(), *frame));
        self.covers.clear();
        self.next = None;
        self.covers(automation);
    }

    /// What the page draws over the box now, looked at again if it's been a while.
    pub(super) fn covers(&mut self, automation: &IUIAutomation) -> Vec<PixelRect> {
        let Some((el, frame)) = &self.web else { return Vec::new() };
        if self.next.is_none_or(|next| Instant::now() >= next) {
            let start = Instant::now();
            self.covers = unsafe { drawn_over(automation, el, frame) }.unwrap_or_default();
            self.next = Some(Instant::now() + EVERY.max(start.elapsed() * SPACING));
        }
        self.covers.clone()
    }
}

/// Among the children of each of the box's parents up to the page, the parts
/// of `frame` they overlap. One that holds all of `frame` is a parent of the
/// box, or a layer the page's size that holds it, and draws nothing over it.
unsafe fn drawn_over(
    automation: &IUIAutomation,
    el: &IUIAutomationElement,
    frame: &PixelRect,
) -> Option<Vec<PixelRect>> {
    let start = Instant::now();
    unsafe {
        let walker = automation.RawViewWalker().ok()?;
        let cache = automation.CreateCacheRequest().ok()?;
        cache.AddProperty(UIA_BoundingRectanglePropertyId).ok()?;
        // The raw view: in the control view a group with no name (the bar a
        // header's buttons sit on) gives way to its children, and so does the
        // box, whose own lines would then cover it.
        let raw = automation.RawViewCondition().ok()?;
        cache.SetTreeFilter(&raw).ok()?;
        let mut out = Vec::new();
        // Where popups are drawn, looked into after the walk up: a sibling that holds all of the
        // box (a layer the page's size) or has no size of its own (Fluent's layer host, whose
        // popovers sit a few empty levels down). Each with how large a part it may cover.
        let mut layers: Vec<(IUIAutomationElement, usize, f64)> = Vec::new();
        let small = frame.width * frame.height / 4.0;
        let mut below = el.clone();
        let mut up = walker.GetParentElement(el);
        for _ in 0..DEPTH {
            let Ok(parent) = up else { break };
            if let Ok(children) = parent.FindAllBuildCache(TreeScope_Children, &raw, &cache) {
                for i in 0..children.Length().unwrap_or(0) {
                    let Ok(child) = children.GetElement(i) else { continue };
                    // The child the box hangs from holds it; it isn't drawn over it.
                    if automation.CompareElements(&child, &below).is_ok_and(|same| same.as_bool()) {
                        continue;
                    }
                    let Ok(r) = child.CachedBoundingRectangle() else { continue };
                    let r = PixelRect::of(r);
                    match r.meet(frame) {
                        // In a page-sized layer only what's small is drawn over the box (the
                        // floating toolbar, a card): a large child is more likely a pane behind it.
                        Some(part) if part == *frame => layers.push((child, 0, small)),
                        Some(part) => add(&mut out, part, f64::INFINITY),
                        None if hollow(&r) => layers.push((child, 0, f64::INFINITY)),
                        None => {}
                    }
                }
            }
            if parent.CurrentControlType().unwrap_or_default() == UIA_DocumentControlTypeId || start.elapsed() > BUDGET
            {
                break;
            }
            up = walker.GetParentElement(&parent);
            below = parent;
        }
        let mut looked = 0;
        while let Some((layer, depth, most)) = layers.pop() {
            if looked == LOOKS || start.elapsed() > BUDGET {
                break;
            }
            looked += 1;
            let Ok(children) = layer.FindAllBuildCache(TreeScope_Children, &raw, &cache) else { continue };
            for i in 0..children.Length().unwrap_or(0) {
                let Ok(child) = children.GetElement(i) else { continue };
                let Ok(r) = child.CachedBoundingRectangle() else { continue };
                let r = PixelRect::of(r);
                match r.meet(frame) {
                    Some(part) if part == *frame && depth < HOLLOW_DEPTH => layers.push((child, depth + 1, small)),
                    Some(part) => add(&mut out, part, most),
                    None if hollow(&r) && depth < HOLLOW_DEPTH => layers.push((child, depth + 1, f64::INFINITY)),
                    None => {}
                }
            }
        }
        Some(out)
    }
}

/// An element with no size of its own, which may hold popups placed on the page.
fn hollow(r: &PixelRect) -> bool {
    r.width <= 0.0 || r.height <= 0.0
}

/// `part` of the box is drawn over, unless it's a sliver, larger than `most`, or known.
fn add(out: &mut Vec<PixelRect>, part: PixelRect, most: f64) {
    if part.width >= THIN && part.height >= THIN && part.width * part.height <= most && !out.contains(&part) {
        out.push(part);
    }
}
