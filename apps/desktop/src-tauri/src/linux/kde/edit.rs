//! Writing into the focused box through the input method, as on GNOME
//! (`edit.js`): delete the text around the caret, then commit the new text;
//! with text selected, commit alone, which the app writes over the
//! selection. Each write first checks the box still reads what Pebble
//! expects.
//!
//! The input method counts in bytes of UTF-8, the app in UTF-16 units. KWin
//! drops a deletion that starts after the caret, so every one here starts at
//! or before it.

use std::sync::Mutex;

use serde::Deserialize;
use serde_json::json;

use super::input::flush;
use super::{Around, bridge};

const CHANGED: &str = "The text changed. Try again.";
const NO_BOX: &str = "Pebble can't see a text box here.";
const LOST: &str =
    "Pebble lost track of the cursor here. Type a letter or move the cursor with an arrow key, then try again.";
const TOO_LONG: &str = "This text is too long to rewrite whole here. Select the part to rewrite.";
/// Apps pass at most about 4000 bytes of text around the caret; a box near that may be cut.
const CUT_BYTES: usize = 3800;

/// The box as the bridge last heard it, whether that may be out of date, and how to write to it.
struct Writing {
    around: Around,
    stale: bool,
    proxy: wayland_protocols::wp::input_method::zv1::client::zwp_input_method_context_v1::ZwpInputMethodContextV1,
    serial: u32,
}

fn writing() -> Option<Writing> {
    let mut guard = bridge();
    let bridge = guard.as_mut()?;
    let stale = bridge.stale();
    let context = bridge.context.as_ref()?;
    Some(Writing { around: context.around.clone()?, stale, proxy: context.proxy.clone(), serial: context.serial })
}

/// UTF-16 units in the first `bytes` bytes of `text`.
fn units(text: &str, bytes: usize) -> usize {
    text.get(..bytes).map_or(0, |s| s.encode_utf16().count())
}

/// The byte where `units` UTF-16 units into `text` fall, if on a character's edge.
fn byte_at(text: &str, units: usize) -> Option<usize> {
    let mut counted = 0;
    for (i, c) in text.char_indices() {
        if counted == units {
            return Some(i);
        }
        if counted > units {
            return None;
        }
        counted += c.len_utf16();
    }
    (counted == units).then_some(text.len())
}

impl Writing {
    /// Delete bytes `from..to` of the box's text and put `insert` there.
    fn write(&self, from: usize, to: usize, insert: &str) {
        if to > from {
            let index = i32::try_from(from).unwrap_or(0) - i32::try_from(self.around.cursor).unwrap_or(0);
            self.proxy.delete_surrounding_text(index, u32::try_from(to - from).unwrap_or(0));
        }
        self.commit(insert);
    }

    fn commit(&self, text: &str) {
        self.proxy.commit_string(self.serial, text.to_owned());
        flush();
    }
}

#[derive(Deserialize)]
struct Edit {
    before: usize,
    after: usize,
    expect: String,
    text: String,
}

/// Replace `before` UTF-16 units before the caret and `after` after it,
/// which must read `expect`, with `text` (a Candidate or a Snippet).
pub(super) fn replace(edit: &str) -> String {
    let Ok(edit) = serde_json::from_str::<Edit>(edit) else { return CHANGED.into() };
    let Some(box_) = writing() else { return NO_BOX.into() };
    if box_.stale {
        return CHANGED.into();
    }
    let text = &box_.around.text;
    let cursor = units(text, box_.around.cursor);
    let span = cursor
        .checked_sub(edit.before)
        .and_then(|from| Some((byte_at(text, from)?, byte_at(text, cursor + edit.after)?)));
    match span {
        Some((from, to)) if text[from..to] == edit.expect => {
            box_.write(from, to, &edit.text);
            String::new()
        }
        _ => CHANGED.into(),
    }
}

/// What a Rewrite replaces: the selection the app said, or the whole box.
struct Captured {
    id: u64,
    whole: bool,
    around: Around,
    /// Selected text the app didn't tell the input method of, read from its accessibility tree.
    selected: Option<String>,
}

static CAPTURED: Mutex<(u64, Option<Captured>)> = Mutex::new((0, None));

/// The selection, or else the whole box, up to `limit` UTF-16 units and one more (`capture_target`).
pub(super) fn capture(limit: i32) -> String {
    let error = |e: &str| json!({ "error": e }).to_string();
    let Some(box_) = writing() else { return error(NO_BOX) };
    let Around { text, cursor, anchor } = &box_.around;
    // A selection the app told of; else one it didn't, as after Ctrl+A; else the whole box.
    let said = cursor != anchor && !box_.stale;
    let selected = if said { None } else { super::caret::selected() };
    let whole = !said && selected.is_none();
    if whole && box_.stale {
        return error(LOST);
    }
    if whole && text.len() >= CUT_BYTES {
        return error(TOO_LONG);
    }
    let target = match &selected {
        Some(selected) => selected.as_str(),
        None if whole => text.as_str(),
        None => &text[*cursor.min(anchor)..*cursor.max(anchor)],
    };
    let shown: String = {
        let limit = usize::try_from(limit).unwrap_or(0) + 1;
        let mut units = 0;
        target.chars().take_while(|c| (units += c.len_utf16(), units <= limit).1).collect()
    };
    let before = text[..*cursor].chars().next_back().map(String::from).unwrap_or_default();
    let mut captured = CAPTURED.lock().unwrap_or_else(|e| e.into_inner());
    captured.0 += 1;
    let id = captured.0;
    captured.1 = Some(Captured { id, whole, around: box_.around.clone(), selected });
    json!({ "id": id, "text": shown, "whole": whole, "beforeCaret": before }).to_string()
}

/// Write `text` over the target captured as `id`, or (`insert`) at the caret.
pub(super) fn apply(id: u64, text: &str, insert: bool) -> String {
    let mut captured = CAPTURED.lock().unwrap_or_else(|e| e.into_inner());
    let Some(target) = captured.1.as_ref().filter(|c| c.id == id) else {
        return "Charge again: the text to rewrite is gone.".into();
    };
    let Some(box_) = writing() else { return NO_BOX.into() };
    if insert {
        // At the caret: whatever is selected stays, and the Rewrite goes after it.
        if box_.around.cursor != box_.around.anchor || super::caret::selected().is_some() {
            return "changed".into();
        }
        box_.commit(text);
    } else if let Some(selected) = &target.selected {
        if super::caret::selected().as_ref() != Some(selected) {
            return "changed".into();
        }
        box_.commit(text);
    } else {
        if box_.stale || box_.around != target.around {
            return "changed".into();
        }
        if target.whole {
            box_.write(0, box_.around.text.len(), text);
        } else {
            box_.commit(text);
        }
    }
    captured.1 = None;
    String::new()
}

/// Type `text` at the caret (the Composer's text, when it never opened).
pub(super) fn type_text(text: &str) -> String {
    let Some(box_) = writing() else { return NO_BOX.into() };
    if !text.is_empty() {
        box_.commit(text);
    }
    String::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_bytes_from_utf16_units() {
        assert_eq!(byte_at("a😀b", 0), Some(0));
        assert_eq!(byte_at("a😀b", 1), Some(1));
        // Between the emoji's two halves.
        assert_eq!(byte_at("a😀b", 2), None);
        assert_eq!(byte_at("a😀b", 3), Some(5));
        assert_eq!(byte_at("a😀b", 4), Some(6));
        assert_eq!(byte_at("a😀b", 5), None);
    }
}
