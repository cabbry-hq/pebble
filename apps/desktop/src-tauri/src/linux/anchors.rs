//! Where the Marks on show moved to, while their text scrolls. Placing them
//! (`marks::mark_boxes`) reads the box's whole text, which in a rich editor is
//! hundreds of calls; asked every frame while it scrolls, it would trail far
//! behind. So each placing keeps, for each Mark it measured, which node holds
//! the Mark's first character and where that character was. Asking how far
//! the text moved is then one call per Mark asked about.

use std::collections::HashMap;
use std::sync::Mutex;

use super::atspi::Text;
use super::marks::{Area, Found, place};
use crate::marks::{Moved, Span};

/// A Mark's first character: the node it's in, its place there, and where it was.
#[derive(Clone)]
pub struct Anchor {
    pub node: Text,
    pub offset: i32,
    pub then: Area,
}

struct Anchors {
    found: Found,
    /// What Chromium counts a page's characters from (`page_corner`).
    corner: (i32, i32),
    /// By the span's start and end, with the text it held.
    by_span: HashMap<(usize, usize), (String, Anchor)>,
}

static ANCHORS: Mutex<Option<Anchors>> = Mutex::new(None);

/// What a placing measured. Another box's anchors are let go.
pub fn keep(found: &Found, corner: (i32, i32), measured: Vec<(Span, Anchor)>) {
    let Ok(mut all) = ANCHORS.lock() else { return };
    let same = all.as_ref().is_some_and(|a| a.found.pid == found.pid && a.found.path == found.path);
    if !same {
        *all = Some(Anchors { found: found.clone(), corner, by_span: HashMap::new() });
    }
    if let Some(all) = all.as_mut() {
        all.found = found.clone();
        all.corner = corner;
        for (span, anchor) in measured {
            all.by_span.insert((span.start, span.end), (span.text, anchor));
        }
    }
}

/// How far each of `spans` moved, in the Island's pixels, since it was last
/// placed: none for one never placed, gone from the text (a virtualized
/// editor dropped its line), or measured at another size (a zoom). None at
/// all when no placing was kept.
pub fn mark_moved(spans: Vec<Span>) -> Result<Moved, String> {
    // The text is moving: a box read before it no longer holds where things are.
    super::doc::forget_kept();
    // Copied out, so the app's answers are waited for with the lock let go.
    let (found, corner, anchors) = {
        let Ok(all) = ANCHORS.lock() else { return Ok(None) };
        let Some(all) = all.as_ref() else { return Ok(None) };
        let anchors: Vec<Option<Anchor>> = spans
            .iter()
            .map(|s| {
                let (text, anchor) = all.by_span.get(&(s.start, s.end))?;
                (*text == s.text).then(|| anchor.clone())
            })
            .collect();
        (all.found.clone(), all.corner, anchors)
    };
    let moved = anchors
        .into_iter()
        .map(|anchor| {
            let anchor = anchor?;
            let (x, y, w, h) = anchor.node.char_box(anchor.offset)?;
            if h <= 0 {
                return None;
            }
            let now = place(&found, (x + corner.0, y + corner.1, w, h));
            let then = anchor.then;
            let same_size = (now.width - then.width).abs() <= 1.0 && (now.height - then.height).abs() <= 1.0;
            same_size.then_some((now.left - then.left, now.top - then.top))
        })
        .collect();
    Ok(Some(moved))
}
