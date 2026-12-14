//! What a Rewrite replaces: the selection, or else the whole box, captured
//! when the Charge key goes down and written over when a Rewrite is applied.

use super::ax::{Element, Range};
use super::clipboard;
use super::field::{self, Reader};
use crate::native::TargetInfo;

/// The target as the watcher keeps it, until the next Charge.
pub struct Target {
    element: Element,
    range: Range,
    /// No selection: the whole box, however long it is when the Rewrite comes.
    whole: bool,
    text: String,
}

/// The webview knows this one: it puts the Rewrite at the caret instead, and says so.
pub const CHANGED: &str = "changed";

impl Reader {
    /// The selection, else the whole box: what a Charge rewrites. The error
    /// names the step that failed, for the webview's console.
    pub fn capture(&self, limit: i32) -> Result<(Target, TargetInfo), String> {
        let (element, _) = self.focus()?;
        let selection = element.range("AXSelectedTextRange").ok_or("no selection")?;
        let whole = selection.length <= 0;
        let range = if whole { Range::new(0, field::count(&element).ok_or("no length")?) } else { selection };
        let shown = Range::new(range.location, range.length.min(limit as isize + 1));
        let text = field::text(&element, shown).ok_or("no text")?;
        let caret = selection.end();
        let before_caret =
            if caret > 0 { field::text(&element, Range::new(caret - 1, 1)).unwrap_or_default() } else { String::new() };
        let info = TargetInfo { id: 0, text: text.clone(), whole, before_caret };
        Ok((Target { element, range, whole, text }, info))
    }

    /// Write `text` over the target, or (`insert`) at the caret.
    /// Fails when focus moved to another box, or (replacing) the target's text changed meanwhile.
    pub fn apply(&self, target: &Target, insert: bool, text: &str) -> Result<(), String> {
        let moved = || "Go back to the text you were writing, then try again.".to_string();
        let (el, _) = self.focus().map_err(|_| moved())?;
        if el != target.element {
            return Err(moved());
        }
        let range = if insert {
            // Where the caret is now: the writer may have typed or clicked since the Charge.
            let caret = field::caret(&el).ok_or("This app didn't say where the caret is.")?;
            let at = Range::new(caret, 0);
            field::select(&el, at).map_err(|()| "This app didn't let Pebble put the caret back.".to_string())?;
            at
        } else {
            let range = if target.whole { Range::new(0, field::count(&el).ok_or_else(moved)?) } else { target.range };
            let unchanged = || field::text(&el, range).as_deref() == Some(target.text.as_str());
            if !unchanged() {
                return Err(CHANGED.into());
            }
            // The first select can go to macOS taking its own pending autocorrection
            // instead: if that left the target as it was, select it again.
            if field::select(&el, range).is_err() {
                std::thread::sleep(std::time::Duration::from_millis(20));
                if !unchanged() {
                    return Err(CHANGED.into());
                }
                field::select(&el, range).map_err(|()| "This app didn't let Pebble select the text.".to_string())?;
            }
            range
        };
        // Checked again right before Command+V: setting the pasteboard can take a moment.
        let ready = || {
            self.focus().is_ok_and(|(now, _)| now == target.element) && el.range("AXSelectedTextRange") == Some(range)
        };
        clipboard::paste(text, ready, || self.at_caret(text))
    }
}
