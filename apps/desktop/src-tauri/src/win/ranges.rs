//! Text ranges by offset: offsets count the UTF-16 units of the text a range
//! gives (`GetText`), and a range is moved by characters. Where the two differ
//! (a Word list's bullet is in its text but a move passes over it), a span is
//! found by how much text a move really passed.

use windows::Win32::UI::Accessibility::{
    IUIAutomationTextPattern, IUIAutomationTextRange, TextPatternRangeEndpoint_End, TextPatternRangeEndpoint_Start,
    TextUnit_Character,
};

use super::marks::PixelRect;
use super::safearray::doubles;

/// A box longer than this has no offsets, so no Marks: reading it whole after each key would be slow.
pub(super) const MAX_TEXT: i32 = 200_000;

/// How many times a span's place is corrected for text a move passed over.
const CORRECTIONS: usize = 4;

/// How long `range`'s text is, in UTF-16 units; none past `MAX_TEXT`.
pub(super) fn units(range: &IUIAutomationTextRange) -> Option<usize> {
    let text = unsafe { range.GetText(MAX_TEXT + 1) }.ok()?.to_string();
    let n = text.encode_utf16().count();
    (n <= MAX_TEXT as usize).then_some(n)
}

/// Where `at` starts, counted from the box's start.
pub(super) fn offset_of(pattern: &IUIAutomationTextPattern, at: &IUIAutomationTextRange) -> Option<usize> {
    unsafe {
        let range = pattern.DocumentRange().ok()?;
        range.MoveEndpointByRange(TextPatternRangeEndpoint_End, at, TextPatternRangeEndpoint_Start).ok()?;
        units(&range)
    }
}

/// From where `base` starts to `n` characters on.
fn moved(base: &IUIAutomationTextRange, n: usize) -> Option<IUIAutomationTextRange> {
    unsafe {
        let range = base.Clone().ok()?;
        range.MoveEndpointByRange(TextPatternRangeEndpoint_End, &range, TextPatternRangeEndpoint_Start).ok()?;
        range.MoveEndpointByUnit(TextPatternRangeEndpoint_End, TextUnit_Character, n as i32).ok()?;
        Some(range)
    }
}

/// The span `from`..`to` characters past where `base` starts, if it reads `text`.
fn span_at(base: &IUIAutomationTextRange, from: usize, to: usize, text: &str) -> Option<IUIAutomationTextRange> {
    unsafe {
        let range = moved(base, to)?;
        range.MoveEndpointByUnit(TextPatternRangeEndpoint_Start, TextUnit_Character, from as i32).ok()?;
        let got = range.GetText(text.encode_utf16().count() as i32 + 1).ok()?.to_string();
        (got == text).then_some(range)
    }
}

/// The span `from`..`to` units past where `base` starts, if it reads `text`.
pub(super) fn span_range(
    base: &IUIAutomationTextRange,
    from: usize,
    to: usize,
    text: &str,
) -> Option<IUIAutomationTextRange> {
    if let Some(range) = span_at(base, from, to, text) {
        return Some(range);
    }
    // Text a move passes over (the bullets of the list items before the span) puts it nearer
    // than `from` characters: the move is shortened by as much text as it passed beyond `from`.
    let mut n = from;
    for _ in 0..CORRECTIONS {
        let passed = units(&moved(base, n)?)?;
        if passed == from {
            return span_at(base, n, n + (to - from), text);
        }
        n = (n + from).checked_sub(passed)?;
    }
    None
}

/// One box per line `range` covers: UI Automation answers with them already.
pub(super) fn lines(range: &IUIAutomationTextRange) -> Option<Vec<PixelRect>> {
    let values = unsafe { doubles(range.GetBoundingRectangles().ok()?) };
    let out: Vec<PixelRect> = values
        .as_chunks::<4>()
        .0
        .iter()
        .map(|&[left, top, width, height]| PixelRect { left, top, width, height })
        .filter(|r| r.width > 0.0 && r.height > 0.0)
        .collect();
    (!out.is_empty()).then_some(out)
}
