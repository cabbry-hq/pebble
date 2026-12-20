//! What Marks need from the focused box: its text, the part of it on screen,
//! and where each Mark's words are, a box per line.

use core_graphics::geometry::{CGPoint, CGRect, CGSize};

use super::ax::{Element, Range};
use super::field::{self, Reader};
use crate::marks::Span;

/// How far up from the box an enclosing scroll area is looked for.
const SCROLL_AREA_DEPTH: usize = 4;
/// How far up a web page is looked for, which nests far more boxes.
const WEB_DEPTH: usize = 48;

/// The box's text for a check: all of it, or `limit` UTF-16 units around the caret.
pub struct Text {
    pub app: String,
    pub text: String,
    pub offset: usize,
}

/// Where the Marks are, in screen points; the webview's pixels are the overlay's to work out.
pub struct Boxes {
    pub frame: CGRect,
    pub boxes: Vec<Option<Vec<CGRect>>>,
}

impl Reader {
    pub fn box_text(&self, limit: usize) -> Option<Text> {
        let (el, app) = self.focus().ok()?;
        let length = field::count(&el)?;
        let limit = limit as isize;
        let start = if length <= limit {
            0
        } else {
            // Around the caret, or around the part on screen when the caret is scrolled away from it.
            let caret = field::caret(&el).unwrap_or(0);
            let centre = match el.range("AXVisibleCharacterRange") {
                Some(seen) if caret < seen.location || caret > seen.location + seen.length => {
                    seen.location + seen.length / 2
                }
                _ => caret,
            };
            (centre - limit / 2).clamp(0, length - limit)
        };
        let text = field::text(&el, Range::new(start, length.min(limit)))?;
        Some(Text { app: app.id, text, offset: start as usize })
    }

    /// How the focused box sits on screen now: the part of it not scrolled away,
    /// where its whole text view starts, and the first character in sight. A
    /// scroll moves the second or the third even when the first stays put.
    pub fn box_view(&self) -> Option<View> {
        let (el, _) = self.focus().ok()?;
        let frame = visible_frame(&el)?;
        let whole = el.frame().map(|f| f.origin);
        let first = el.range("AXVisibleCharacterRange").map(|r| r.location);
        Some(View { frame, whole, first })
    }

    /// Where each span is, if it still holds its text and is in sight.
    pub fn mark_rects(&self, spans: &[Span]) -> Option<Boxes> {
        let (el, _) = self.focus().ok()?;
        let frame = visible_frame(&el)?;
        let seen = el.range("AXVisibleCharacterRange");
        let boxes = spans
            .iter()
            .map(|span| {
                let range = Range::new(span.start as isize, span.end as isize - span.start as isize);
                if seen.is_some_and(|v| range.end() <= v.location || range.location >= v.end()) {
                    return None;
                }
                if field::text(&el, range).as_deref() != Some(span.text.as_str()) {
                    return None;
                }
                lines(&el, range, &span.text)
            })
            .collect();
        Some(Boxes { frame, boxes })
    }
}

/// How the box sits on screen, from `Reader::box_view`.
#[derive(Clone, Copy)]
pub struct View {
    pub frame: CGRect,
    whole: Option<CGPoint>,
    first: Option<isize>,
}

impl View {
    /// Whether the box moved, resized or scrolled since `was`, by more than rounding.
    pub fn moved_from(&self, was: &View) -> bool {
        let far = |x: f64, y: f64| (x - y).abs() > 0.5;
        let (a, b) = (&was.frame, &self.frame);
        let framed = far(a.origin.x, b.origin.x)
            || far(a.origin.y, b.origin.y)
            || far(a.size.width, b.size.width)
            || far(a.size.height, b.size.height);
        let scrolled = match (was.whole, self.whole) {
            (Some(a), Some(b)) => far(a.x, b.x) || far(a.y, b.y),
            _ => false,
        };
        framed || scrolled || was.first != self.first
    }
}

/// The part of the box on screen: its frame, cut down by the scroll area it sits in
/// (a long text view is as tall as its text, most of it scrolled away). In a web
/// page, by every box around it up to the page: a page scrolls its panels (a code
/// editor's) in plain groups, so a line scrolled under the editor's toolbar would
/// keep its Mark. One that would leave nothing doesn't cut, as on Windows.
fn visible_frame(el: &Element) -> Option<CGRect> {
    let mut frame = el.frame()?;
    let mut around = Vec::new();
    let mut up = el.element("AXParent");
    for _ in 0..WEB_DEPTH {
        let Some(parent) = up else { break };
        let role = parent.string("AXRole");
        if role.as_deref() == Some("AXWebArea") {
            around.push(parent);
            for node in &around {
                let Some(r) = node.frame().filter(|r| r.size.width > 0.0 && r.size.height > 0.0) else { continue };
                let cut = meet(frame, r);
                if cut.size.width > 0.0 && cut.size.height > 0.0 {
                    frame = cut;
                }
            }
            return (frame.size.width > 0.0 && frame.size.height > 0.0).then_some(frame);
        }
        if matches!(role.as_deref(), Some("AXWindow" | "AXApplication")) {
            break;
        }
        up = parent.element("AXParent");
        around.push(parent);
    }
    // Not in a web page: the first scroll area close above cuts it.
    if let Some(area) =
        around.iter().take(SCROLL_AREA_DEPTH).find(|p| p.string("AXRole").as_deref() == Some("AXScrollArea"))
    {
        frame = past_bars(meet(frame, area.frame()?), area);
    }
    (frame.size.width > 0.0 && frame.size.height > 0.0).then_some(frame)
}

/// `frame` without the rulers and scroll bars its scroll area shows along its
/// edges (TextEdit's ruler on top, its scroll bars at the bottom and right):
/// text scrolled under them is out of sight.
fn past_bars(mut frame: CGRect, scroll_area: &Element) -> CGRect {
    for bar in scroll_area.elements("AXChildren") {
        if !matches!(bar.string("AXRole").as_deref(), Some("AXRuler" | "AXScrollBar")) {
            continue;
        }
        let Some(r) = bar.frame() else { continue };
        let (top, left) = (frame.origin.y, frame.origin.x);
        let (bottom, right) = (top + frame.size.height, left + frame.size.width);
        let (r_bottom, r_right) = (r.origin.y + r.size.height, r.origin.x + r.size.width);
        if r.size.width >= r.size.height {
            if r.origin.y <= top + 1.0 && r_bottom > top {
                frame.origin.y = r_bottom;
                frame.size.height = (bottom - r_bottom).max(0.0);
            } else if r_bottom >= bottom - 1.0 && r.origin.y < bottom {
                frame.size.height = (r.origin.y - top).max(0.0);
            }
        } else if r.origin.x <= left + 1.0 && r_right > left {
            frame.origin.x = r_right;
            frame.size.width = (right - r_right).max(0.0);
        } else if r_right >= right - 1.0 && r.origin.x < right {
            frame.size.width = (r.origin.x - left).max(0.0);
        }
    }
    frame
}

/// One box per line `range` covers. Apps answer for a range across lines with
/// the box around all of them, so each word is asked for alone and the words
/// on one line joined.
fn lines(el: &Element, range: Range, text: &str) -> Option<Vec<CGRect>> {
    let mut out: Vec<CGRect> = Vec::new();
    let mut at = range.location;
    let mut word: Option<isize> = None;
    let mut add = |from: isize, to: isize| {
        let Some(b) = el.bounds_for(Range::new(from, to - from)) else { return };
        if b.size.height <= 0.0 {
            return;
        }
        match out.last_mut() {
            Some(line) if (b.origin.y - line.origin.y).abs() < line.size.height / 2.0 => *line = join(*line, b),
            _ => out.push(b),
        }
    };
    for c in text.chars() {
        let units = c.len_utf16() as isize;
        if c.is_whitespace() {
            if let Some(from) = word.take() {
                add(from, at);
            }
        } else if word.is_none() {
            word = Some(at);
        }
        at += units;
    }
    if let Some(from) = word {
        add(from, at);
    }
    (!out.is_empty()).then_some(out)
}

/// The part two rectangles share (empty when none).
fn meet(a: CGRect, b: CGRect) -> CGRect {
    let left = a.origin.x.max(b.origin.x);
    let top = a.origin.y.max(b.origin.y);
    let right = (a.origin.x + a.size.width).min(b.origin.x + b.size.width);
    let bottom = (a.origin.y + a.size.height).min(b.origin.y + b.size.height);
    CGRect::new(&CGPoint::new(left, top), &CGSize::new((right - left).max(0.0), (bottom - top).max(0.0)))
}

/// The rectangle around both.
fn join(a: CGRect, b: CGRect) -> CGRect {
    let left = a.origin.x.min(b.origin.x);
    let top = a.origin.y.min(b.origin.y);
    let right = (a.origin.x + a.size.width).max(b.origin.x + b.size.width);
    let bottom = (a.origin.y + a.size.height).max(b.origin.y + b.size.height);
    CGRect::new(&CGPoint::new(left, top), &CGSize::new(right - left, bottom - top))
}
