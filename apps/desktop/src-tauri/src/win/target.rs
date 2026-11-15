//! What a Rewrite replaces: the selection, or else the whole box, captured
//! when the Charge key goes down and written over when a Rewrite is applied.

use windows::Win32::UI::Accessibility::{
    IUIAutomationElement, IUIAutomationTextPattern, IUIAutomationTextRange, TextPatternRangeEndpoint_End,
    TextPatternRangeEndpoint_Start, TextUnit_Character,
};

use super::clipboard;
use super::uia::{Source, Uia};
use crate::hunks::{Hunk, MAX_HUNKS, hunks};
use crate::native::TargetInfo;

/// The target as the watcher keeps it, until the next Charge.
pub struct Target {
    element: IUIAutomationElement,
    range: IUIAutomationTextRange,
    text: String,
}

impl Uia {
    /// The selection, else the whole box: what a Charge rewrites. The error
    /// names the step that failed, for the webview's console.
    pub fn capture(&self, limit: i32) -> Result<(Target, TargetInfo), String> {
        fn step(what: &'static str) -> impl Fn(windows::core::Error) -> String {
            move |e| format!("{what}: {e}")
        }
        let (pattern, _) = self.focus()?;
        unsafe {
            let element = self.automation.GetFocusedElement().map_err(step("focused element"))?;
            let caret = Self::caret(&pattern).ok_or("no caret")?;
            let selection = pattern.GetSelection().map_err(step("selection"))?;
            let count = selection.Length().map_err(step("selection length"))?;
            let selected = if count > 0 { selection.GetElement(0).ok() } else { None };
            let selected = selected.filter(|r| r.GetText(1).map(|t| !t.is_empty()).unwrap_or(false));
            let whole = selected.is_none();
            let range = match selected {
                Some(range) => range,
                None => pattern.DocumentRange().map_err(step("document"))?,
            };
            let text = range.GetText(limit + 1).map_err(step("text"))?.to_string();
            let before = caret.Clone().map_err(step("caret"))?;
            // At the very start there's nothing before the caret, which some apps report as an error.
            let _ = before.MoveEndpointByUnit(TextPatternRangeEndpoint_Start, TextUnit_Character, -1);
            let before_caret = before.GetText(1).map(|t| t.to_string()).unwrap_or_default();
            let info = TargetInfo { id: 0, text: text.clone(), whole, before_caret };
            Ok((Target { element, range, text }, info))
        }
    }

    /// Write `text` over the target, or (`insert`) at the caret.
    /// Fails when focus moved to another box, or (replacing) the target's text changed meanwhile.
    pub fn apply(&self, target: &Target, insert: bool, text: &str) -> Result<(), String> {
        let moved = || "Go back to the text you were writing, then try again.".to_string();
        let (pattern, _) = self.focused().ok_or_else(moved)?;
        if !self.still_in(target) {
            return Err(moved());
        }
        unsafe {
            if insert {
                // Where the caret is now: the writer may have typed or clicked since the Charge.
                let caret = Self::caret(&pattern).ok_or("This app didn't say where the caret is.")?;
                caret.Select().map_err(|e| e.to_string())?;
                // Pasting over a selection the app kept would replace, not insert.
                if !Self::selection_settles(&pattern, |now| now.is_none_or(str::is_empty)) {
                    return Err("This app didn't let Pebble put the caret back.".into());
                }
            } else {
                let limit = target.text.encode_utf16().count() as i32 + 1;
                let current = target.range.GetText(limit).map_err(|e| e.to_string())?.to_string();
                if current != target.text {
                    return Err(CHANGED.into());
                }
                // Only the words the Rewrite changed, so the ones it kept keep their formatting.
                if let Some(done) = self.apply_pieces(&pattern, target, text) {
                    return done;
                }
                target.range.Select().map_err(|e| e.to_string())?;
                // Some apps accept the selection and don't make it: pasting then would add, not replace.
                if !Self::selection_settles(&pattern, |now| now == Some(target.text.as_str())) {
                    return Err("This app didn't let Pebble select the text.".into());
                }
            }
        }
        // Checked again right before Ctrl+V: getting the clipboard can take a moment.
        let selection = if insert { String::new() } else { target.text.clone() };
        let ready = || self.still_in(target) && Self::selected(&pattern).unwrap_or_default() == selection;
        clipboard::paste(text, ready, || self.landed(text))
    }

    /// The Rewrite written a piece at a time, last first, so each piece's place
    /// is still where it was captured. None, before anything is pasted, when it's
    /// one piece anyway or a piece isn't where the diff says: the whole is pasted then.
    unsafe fn apply_pieces(
        &self,
        pattern: &IUIAutomationTextPattern,
        target: &Target,
        text: &str,
    ) -> Option<Result<(), String>> {
        let pieces = hunks(&target.text, text, MAX_HUNKS);
        let whole = target.text.encode_utf16().count();
        if pieces.is_empty() || (pieces.len() == 1 && pieces[0].start == 0 && pieces[0].end == whole) {
            return None;
        }
        let origin = unsafe { target.range.Clone().ok()? };
        unsafe {
            origin.MoveEndpointByRange(TextPatternRangeEndpoint_End, &origin, TextPatternRangeEndpoint_Start).ok()?
        };
        // Every piece found before the first is pasted.
        if !pieces.iter().all(|piece| piece_range(&origin, piece).is_some()) {
            return None;
        }
        for piece in pieces.iter().rev() {
            let Some(range) = piece_range(&origin, piece) else { return Some(Err(CHANGED.into())) };
            let picked = unsafe { range.Select() }.is_ok()
                && Self::selection_settles(pattern, |now| now == Some(piece.old.as_str()));
            if !picked {
                return Some(Err("This app didn't let Pebble select the text.".into()));
            }
            let ready = || self.still_in(target) && Self::selected(pattern).unwrap_or_default() == piece.old;
            if let Err(e) = clipboard::paste(&piece.text, ready, || self.landed(&piece.text)) {
                return Some(Err(e));
            }
        }
        Some(Ok(()))
    }

    /// The box the target came from still has focus.
    fn still_in(&self, target: &Target) -> bool {
        unsafe {
            self.focused().is_some()
                && self
                    .automation
                    .GetFocusedElement()
                    .and_then(|now| self.automation.CompareElements(&now, &target.element))
                    .is_ok_and(|same| same.as_bool())
        }
    }

    /// Whether the text just before the caret ends as `text` does: a paste of it has landed.
    /// Apps write line breaks their own way (`\r` alone in RichEdit and Word), so only the
    /// characters other than spaces and breaks count.
    pub(super) fn landed(&self, text: &str) -> bool {
        let plain = |s: &str| s.chars().filter(|c| !c.is_whitespace()).collect::<String>();
        let tail: String = {
            let all: Vec<char> = plain(text).chars().collect();
            all[all.len().saturating_sub(24)..].iter().collect()
        };
        if tail.is_empty() {
            return true;
        }
        let pattern = match self.source() {
            Ok((Source::Pattern(pattern), _)) => pattern,
            Ok((Source::Doc(doc), _)) => {
                return plain(&doc.before_caret(tail.encode_utf16().count() * 2 + 16)).ends_with(&tail);
            }
            Err(_) => return false,
        };
        let Some(caret) = Self::caret(&pattern) else { return false };
        unsafe {
            let Ok(before) = caret.Clone() else { return false };
            // Room for the spaces and breaks among those characters.
            let back = tail.encode_utf16().count() as i32 * 2 + 16;
            if before.MoveEndpointByUnit(TextPatternRangeEndpoint_Start, TextUnit_Character, -back).is_err() {
                return false;
            }
            before.GetText(-1).is_ok_and(|got| plain(&got.to_string()).ends_with(&tail))
        }
    }
}

/// The webview knows this one: it puts the Rewrite at the caret instead, and says so.
pub const CHANGED: &str = "changed";

/// Where `piece` is, counted from `origin` (the target's start), if it still holds the old words.
fn piece_range(origin: &IUIAutomationTextRange, piece: &Hunk) -> Option<IUIAutomationTextRange> {
    let to = |n: usize| i32::try_from(n).ok();
    unsafe {
        let range = origin.Clone().ok()?;
        range.MoveEndpointByUnit(TextPatternRangeEndpoint_End, TextUnit_Character, to(piece.end)?).ok()?;
        range.MoveEndpointByUnit(TextPatternRangeEndpoint_Start, TextUnit_Character, to(piece.start)?).ok()?;
        let got = range.GetText(to(piece.old.encode_utf16().count() + 1)?).ok()?.to_string();
        (got == piece.old).then_some(range)
    }
}
