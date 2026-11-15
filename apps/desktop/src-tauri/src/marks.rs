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
}

#[cfg(windows)]
use crate::win as os;

#[cfg(target_os = "macos")]
use crate::mac as os;

/// The focused box's text, up to `limit` UTF-16 units around the caret; none
/// when no box has focus or Pebble stays out of it.
#[tauri::command]
pub async fn box_text(limit: usize) -> Result<Option<BoxText>, String> {
    #[cfg(any(windows, target_os = "macos"))]
    {
        let got = crate::native::blocking(move || os::box_text(limit)).await?;
        Ok(got.map(|b| BoxText { text: crate::mail::reply_only(&b.app, b.text), ..b }))
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = limit;
        Ok(None)
    }
}

/// Where `spans` sit in the focused box; none when no box has focus.
#[tauri::command]
pub async fn mark_boxes(spans: Vec<Span>) -> Result<Option<Placed>, String> {
    #[cfg(any(windows, target_os = "macos"))]
    {
        crate::native::blocking(move || os::mark_boxes(spans)).await
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = spans;
        Ok(None)
    }
}

/// What covers the box the Marks were last placed in, as `Placed.covers`;
/// none when its window is no longer on screen, so no Mark should show.
#[tauri::command]
pub async fn mark_covers() -> Result<Option<Vec<Rect>>, String> {
    #[cfg(any(windows, target_os = "macos"))]
    {
        crate::native::blocking(os::mark_covers).await
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        Ok(None)
    }
}
