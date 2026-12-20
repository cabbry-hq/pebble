//! Marks on desktop: the webview checks the focused box's text, and Rust says
//! where each Mark sits on screen, read through accessibility as the word at
//! the caret is. Nothing goes into the app: the Island's window draws the
//! lines over the box, and lets the pointer through.

use serde::{Deserialize, Serialize};

/// A rectangle in the Island window's CSS pixels.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Rect {
    pub left: f64,
    pub top: f64,
    pub width: f64,
    pub height: f64,
}

/// The focused box's text, for the webview to check (`BoxText` in `src/native.ts`).
#[derive(Debug, Clone, Serialize)]
pub struct BoxText {
    /// The app it's in, as `Field.app` names it.
    pub app: String,
    /// All of it, or for a long text the part around the caret.
    pub text: String,
    /// Where `text` starts in the box, in UTF-16 units.
    pub offset: usize,
}

/// A Mark's span in UTF-16 units from the box's start, and the text it held when checked.
#[derive(Debug, Clone, Deserialize)]
pub struct Span {
    pub start: usize,
    pub end: usize,
    pub text: String,
}

/// Where the Marks sit (`MarkBoxes` in `src/native.ts`).
#[derive(Debug, Clone, Serialize)]
pub struct Placed {
    /// The part of the box on screen: nothing is drawn outside it.
    pub frame: Rect,
    /// For each span, one box per line it covers; none when it's scrolled
    /// away or no longer holds its text.
    pub boxes: Vec<Option<Vec<Rect>>>,
    /// The parts of `frame` other windows cover, in front of the box's own:
    /// nothing is drawn there either.
    pub covers: Vec<Rect>,
    /// Time ran out before every span was measured: those left are `None`
    /// though they may be in sight, and are asked for again.
    pub more: bool,
    /// Where the text sat, as a number that changes when it moves: Marks placed in the same view
    /// are still where they were, so a measuring cut short leaves the ones it didn't reach.
    pub view: u64,
}

/// How far each span moved since it was placed, `(dx, dy)` in the Island's
/// pixels, or none when that can't be told (`MarkMoved` in `src/native.ts`);
/// none at all when nothing placed was kept.
pub type Moved = Option<Vec<Option<(f64, f64)>>>;

/// The order to measure `spans` in when there may not be time for all of them:
/// nearest the caret (`caret`, in UTF-16 units) first, as that's where the writer is.
#[cfg_attr(not(any(windows, target_os = "linux")), allow(dead_code))]
pub fn nearest_first(spans: &[Span], caret: usize) -> Vec<usize> {
    let mut order: Vec<usize> = (0..spans.len()).collect();
    order.sort_by_key(|&i| {
        let span = &spans[i];
        if caret < span.start { span.start - caret } else { caret.saturating_sub(span.end) }
    });
    order
}

#[cfg(windows)]
use crate::win as os;

#[cfg(target_os = "macos")]
use crate::mac as os;

#[cfg(target_os = "linux")]
use crate::linux as os;

/// The focused box's text, up to `limit` UTF-16 units around the caret; none
/// when no box has focus or Pebble stays out of it.
#[tauri::command]
pub async fn box_text(limit: usize) -> Result<Option<BoxText>, String> {
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    {
        let got = crate::native::blocking(move || os::box_text(limit)).await?;
        Ok(got.map(|b| BoxText { text: crate::mail::reply_only(&b.app, b.text), ..b }))
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    {
        let _ = limit;
        Ok(None)
    }
}

/// Where `spans` sit in the focused box; none when no box has focus.
#[tauri::command]
pub async fn mark_boxes(spans: Vec<Span>) -> Result<Option<Placed>, String> {
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    {
        crate::native::blocking(move || os::mark_boxes(spans)).await
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    {
        let _ = spans;
        Ok(None)
    }
}

/// How far each of `spans` moved since it was placed as the text sat at
/// `view` (the placing the Island drew), while its text scrolls:
/// one call per span, not a placing's whole read. Linux only so far: elsewhere
/// none, and the Island measures them again instead (`follow.ts`).
#[tauri::command]
pub async fn mark_moved(spans: Vec<Span>, view: u64) -> Result<Moved, String> {
    #[cfg(target_os = "linux")]
    {
        crate::native::blocking(move || os::mark_moved(spans, view)).await
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (spans, view);
        Ok(None)
    }
}

/// The Island has Marks on show, or no longer has: on Linux, while it has,
/// whether their text moved is looked at often (`linux/marks.rs`), as
/// nothing there hears a scroll. Windows' hook and macOS's tap hear the wheel.
#[tauri::command]
pub fn mark_watch(on: bool) {
    #[cfg(target_os = "linux")]
    os::mark_watch(on);
    #[cfg(not(target_os = "linux"))]
    let _ = on;
}

/// What covers the box the Marks were last placed in, as `Placed.covers`;
/// none when its window is no longer on screen, so no Mark should show.
#[tauri::command]
pub async fn mark_covers() -> Result<Option<Vec<Rect>>, String> {
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    {
        crate::native::blocking(os::mark_covers).await
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    {
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use super::{Span, nearest_first};

    fn span(start: usize, end: usize) -> Span {
        Span { start, end, text: String::new() }
    }

    #[test]
    fn the_spans_nearest_the_caret_come_first() {
        let spans = [span(0, 4), span(10, 14), span(50, 55), span(90, 94)];
        assert_eq!(nearest_first(&spans, 92), [3, 2, 1, 0]);
        assert_eq!(nearest_first(&spans, 12), [1, 0, 2, 3]);
        assert_eq!(nearest_first(&spans, 48), [2, 1, 3, 0]);
    }
}
