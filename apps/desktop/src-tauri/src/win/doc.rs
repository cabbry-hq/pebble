//! What the Island and Marks need from a document read through IAccessible2
//! (`ia2.rs`): the same answers `uia.rs` and `marks.rs` give from a text
//! pattern, in UTF-16 units of the paragraphs joined.

use super::ia2::{Doc, Para};
use super::ia2_web::in_page;
use super::marks::{Boxes, PixelRect, Text, View, visible_frame};
use super::uia::{AFTER, App, BEFORE, ScreenRect, Snapshot, Uia, gui_caret};
use crate::marks::Span;
use crate::words::is_word_char;

/// How many characters at the start say where the text sits.
const FIRST: usize = 16;

/// A UTF-16 slice as text, not splitting a character at either end.
fn text(units: &[u16], from: usize, to: usize) -> String {
    let mut from = from.min(units.len());
    let to = to.min(units.len()).max(from);
    if from < to && (0xDC00..0xE000).contains(&units[from]) {
        from += 1;
    }
    String::from_utf16_lossy(&units[from..to])
}

fn screen(r: PixelRect) -> ScreenRect {
    ScreenRect { left: r.left, top: r.top, height: r.height }
}

/// One box per line `start..end` of `para` takes: lines are told apart by where characters sit.
fn lines(para: &Para, start: usize, end: usize) -> Option<Vec<PixelRect>> {
    let first = para.extents(start)?;
    let last = para.extents(end.checked_sub(1)?)?;
    if (first.top - last.top).abs() < 1.0 {
        let right = last.left + last.width;
        return Some(vec![PixelRect { width: right - first.left, ..first }]);
    }
    let mut out: Vec<PixelRect> = Vec::new();
    for at in start..end {
        let Some(r) = para.extents(at) else { continue };
        match out.last_mut() {
            Some(line) if (line.top - r.top).abs() < 1.0 => {
                let right = (line.left + line.width).max(r.left + r.width);
                line.left = line.left.min(r.left);
                line.width = right - line.left;
            }
            _ => out.push(r),
        }
    }
    out.retain(|r| r.width > 0.0);
    (!out.is_empty()).then_some(out)
}

impl Doc {
    pub(super) fn snapshot(&self, app: App) -> Snapshot {
        let all = self.joined();
        let (Some(caret), Some((para, at))) = (self.caret_offset(), self.caret) else {
            // The caret is out of sight: no word to offer for, but the length
            // tells the Marks the paragraphs in sight changed.
            let (before, after, word, at) = (String::new(), String::new(), None, None);
            return Snapshot {
                app: app.exe,
                app_name: app.name,
                before,
                after,
                word,
                at,
                offset: None,
                length: Some(all.len()),
            };
        };
        let before = text(&all, caret.saturating_sub(BEFORE as usize), caret);
        let after = text(&all, caret, caret + AFTER as usize);
        let para = &self.paras[para];
        let word_units: usize = before.chars().rev().take_while(|c| is_word_char(*c)).map(char::len_utf16).sum();
        let word = if word_units > 0 { para.extents(at - word_units).map(screen).or_else(gui_caret) } else { None };
        // Where a Charge points when there's no word: the character before the caret, or the caret itself.
        let near = if at > 0 { para.extents(at - 1) } else { para.extents(at) };
        let at = word.or_else(|| near.map(screen)).or_else(gui_caret);
        Snapshot {
            app: app.exe,
            app_name: app.name,
            before,
            after,
            word,
            at,
            offset: Some(caret),
            length: Some(all.len()),
        }
    }

    /// Select the `before` units before the caret and the `after` after it if they read `expect`.
    pub(super) fn select_around_caret(&self, before: usize, after: usize, expect: &str) -> Result<(), String> {
        let Some((para, at)) = self.caret else { return Err("The text changed. Try again.".into()) };
        let para = &self.paras[para];
        let (start, end) = (at.checked_sub(before), at + after);
        let Some(start) = start.filter(|_| end <= para.units.len()) else {
            return Err("The text changed. Try again.".into());
        };
        if text(&para.units, start, end) != expect {
            return Err("The text changed. Try again.".into());
        }
        if para.select(start, end) { Ok(()) } else { Err("This app didn't let Pebble select the word.".into()) }
    }

    /// The caret back `after` units before where it is now, nothing selected (see `Uia::unselect`).
    pub(super) fn unselect(&self, after: usize) {
        if let Some((para, at)) = self.caret {
            let at = at.saturating_sub(after);
            self.paras[para].select(at, at);
        }
    }

    /// The `units` UTF-16 units before the caret; none with the caret out of sight.
    pub(super) fn before_caret(&self, units: usize) -> String {
        let Some(caret) = self.caret_offset() else { return String::new() };
        text(&self.joined(), caret.saturating_sub(units), caret)
    }

    pub(super) fn box_text(&self, app: App, limit: usize) -> Text {
        let all = self.joined();
        if all.len() <= limit {
            return Text { app: app.exe, text: String::from_utf16_lossy(&all), offset: 0 };
        }
        let from = self.caret_offset().unwrap_or(0).saturating_sub(limit / 2).min(all.len() - limit);
        Text { app: app.exe, text: text(&all, from, from + limit), offset: from }
    }

    pub(super) fn view(&self) -> Option<View> {
        let frame = self.frame()?;
        let first = self.paras.first().map(|p| {
            let at = p.extents(0).map(|r| vec![r.left, r.top, r.width, r.height]).unwrap_or_default();
            (text(&p.units, 0, FIRST), at)
        });
        Some(View::new(frame, first))
    }

    /// Where each span is, if it still holds its text.
    pub(super) fn mark_rects(&self, spans: &[Span]) -> Option<Boxes> {
        let frame = self.frame()?;
        let boxes = spans
            .iter()
            .map(|span| {
                let (para, start, end) = self.locate(span.start, span.end)?;
                (text(&para.units, start, end) == span.text).then_some(())?;
                lines(para, start, end)
            })
            .collect();
        Some(Boxes { frame, boxes, view: self.view(), more: false, el: None })
    }
}

impl Uia {
    /// Where each span is in a document read through IAccessible2. A web page's
    /// is cut, as a text pattern's is, by the panels it scrolls in.
    pub(super) fn doc_rects(&self, doc: Doc, spans: &[Span]) -> Option<Boxes> {
        let found = doc.mark_rects(spans)?;
        match self.focused_element() {
            Ok(el) if in_page(&el) => {
                let frame = unsafe { visible_frame(&self.automation, &el, found.frame) };
                Some(Boxes { frame, el: Some(el), ..found })
            }
            _ => Some(found),
        }
    }
}
