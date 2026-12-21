//! What Marks need from the focused box on Windows: its text, where the caret
//! is in it, the part on screen, and where each Mark's words are, a box per
//! line. Offsets are UTF-16 units of the text UI Automation hands back; a span
//! is found by moving a range by characters and checked against its text, so
//! an app that counts otherwise loses the Mark rather than misplacing it.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use windows::Win32::Foundation::RECT;
use windows::Win32::UI::Accessibility::{
    IUIAutomation, IUIAutomationElement, IUIAutomationTextPattern, IUIAutomationTextRange,
    TextPatternRangeEndpoint_End, TextPatternRangeEndpoint_Start, TextUnit_Character, TextUnit_Line,
    UIA_FontSizeAttributeId, UIA_TabItemControlTypeId, UIA_WindowControlTypeId,
};
use windows::Win32::UI::HiDpi::GetDpiForWindow;
use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

use super::ia2::Doc;
use super::ranges::{lines, offset_of, span_range, units};
use super::safearray::doubles;
use super::uia::{Source, Uia, text_pattern};
use crate::marks::{Span, nearest_first};

/// How far up the box's parents are looked through for the part of it in sight.
const PARENT_DEPTH: usize = 16;
/// In a web page, which nests far more boxes (every scrolling panel among them).
const WEB_PARENT_DEPTH: usize = 48;
/// How many characters in sight say where the text sits.
const FIRST: i32 = 16;
/// How many lines from the top of the part in sight are measured for a line's height.
const SAMPLE_LINES: i32 = 6;
/// A line's height against its font's size, as text boxes usually space lines.
const LINE_SPACING: f64 = 1.25;
/// A measured line shorter than this share of its font's line isn't text.
const MIN_SHARE: f64 = 0.75;
/// Nor is one shorter than this many pixels, whatever the font.
const MIN_LINE: f64 = 6.0;

/// How long one placing may measure: past it, the Marks left (lower in a long
/// web box in sight, at some 25 ms each) aren't placed, rather than the app's
/// answer coming too late for any Mark to show.
const MEASURE_BUDGET: Duration = Duration::from_millis(1800);
/// A measuring longer than this looks again at what's in sight before its places are given.
const SETTLED: Duration = Duration::from_millis(100);

/// The box's text for a check: all of it, or `limit` UTF-16 units around the caret.
pub struct Text {
    pub app: String,
    pub text: String,
    pub offset: usize,
}

/// A rectangle in physical screen pixels.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PixelRect {
    pub left: f64,
    pub top: f64,
    pub width: f64,
    pub height: f64,
}

/// Where the Marks are; the overlay turns them into the webview's pixels. With
/// them, where the text sat when they were measured, from the same look at the
/// part in sight: in a long web box that look is the slow part of a read.
pub struct Boxes {
    pub frame: PixelRect,
    pub boxes: Vec<Option<Vec<PixelRect>>>,
    pub view: Option<View>,
    /// Measuring stopped at its time limit with spans left.
    pub more: bool,
    /// The box, for what its page draws over it (`page`).
    pub el: Option<IUIAutomationElement>,
}

/// Where the box's text sits on screen: the box's rectangle, and the first
/// characters in sight with their rectangles. When it changes with no key or
/// click (a window snapped, a chat box grown, the text scrolled by the app), the
/// Marks hide and are placed again.
#[derive(Clone, PartialEq)]
pub struct View {
    rect: (i32, i32, i32, i32),
    first: Option<(String, Vec<f64>)>,
}

impl View {
    /// A view from a rectangle and the first characters in sight, for a box read otherwise.
    pub(super) fn new(frame: PixelRect, first: Option<(String, Vec<f64>)>) -> Self {
        let (right, bottom) = (frame.left + frame.width, frame.top + frame.height);
        Self { rect: (frame.left as i32, frame.top as i32, right as i32, bottom as i32), first }
    }
}

impl PixelRect {
    pub(super) fn of(r: RECT) -> Self {
        Self {
            left: r.left as f64,
            top: r.top as f64,
            width: (r.right - r.left) as f64,
            height: (r.bottom - r.top) as f64,
        }
    }

    /// Where `self` and `other` overlap, if they do.
    pub(super) fn meet(&self, other: &PixelRect) -> Option<PixelRect> {
        let left = self.left.max(other.left);
        let top = self.top.max(other.top);
        let right = (self.left + self.width).min(other.left + other.width);
        let bottom = (self.top + self.height).min(other.top + other.height);
        (right > left && bottom > top).then_some(PixelRect { left, top, width: right - left, height: bottom - top })
    }
}

/// The part of `el` its parents leave in sight: a document taller than its
/// scroll view (Word, Outlook, a web editor) is cut to the view, and the window
/// cuts everything. A parent with no size, or one that would leave nothing (some
/// frameworks place parents off screen), and tab items, which sit beside their
/// pages, don't cut. In a web page every parent counts: the control view leaves
/// out the plain boxes a page scrolls its panels in (a code editor's), so a line
/// scrolled under the editor's toolbar would keep its Mark.
pub(super) unsafe fn visible_frame(
    automation: &IUIAutomation,
    el: &IUIAutomationElement,
    mut frame: PixelRect,
) -> PixelRect {
    unsafe {
        let web = el.CurrentFrameworkId().is_ok_and(|id| id == "Chrome");
        let walker = if web { automation.RawViewWalker() } else { automation.ControlViewWalker() };
        let Ok(walker) = walker else { return frame };
        let mut up = walker.GetParentElement(el);
        for _ in 0..if web { WEB_PARENT_DEPTH } else { PARENT_DEPTH } {
            let Ok(parent) = up else { break };
            let kind = parent.CurrentControlType().unwrap_or_default();
            if kind != UIA_TabItemControlTypeId
                && let Ok(r) = parent.CurrentBoundingRectangle()
                && let Some(cut) = frame.meet(&PixelRect::of(r))
            {
                frame = cut;
            }
            if kind == UIA_WindowControlTypeId {
                break;
            }
            up = walker.GetParentElement(&parent);
        }
        frame
    }
}

/// How tall a line in sight is: the middle of the heights of the first few
/// lines in sight, leaving out the first (it may hold the box's padding, see
/// below, or be cut by the top) and any much shorter than the font's line (a
/// web page's box, the new Outlook's, measures its empty lines and buttons
/// that short); failing that, the font's line. All the lines in sight at once
/// is more than Notepad will measure.
fn line_height(first_in_sight: &IUIAutomationTextRange) -> Option<f64> {
    let range = unsafe { first_in_sight.Clone().ok()? };
    let font = unsafe {
        range.MoveEndpointByRange(TextPatternRangeEndpoint_End, &range, TextPatternRangeEndpoint_Start).ok()?;
        let first = range.Clone().ok()?;
        first.MoveEndpointByUnit(TextPatternRangeEndpoint_End, TextUnit_Character, 1).ok()?;
        font_line(&first)
    };
    let measured = unsafe {
        range.MoveEndpointByUnit(TextPatternRangeEndpoint_End, TextUnit_Line, SAMPLE_LINES).ok()?;
        range.GetBoundingRectangles().ok().map(|values| doubles(values))
    };
    let shortest = font.map_or(MIN_LINE, |f| (f * MIN_SHARE).max(MIN_LINE));
    let mut heights: Vec<f64> = measured
        .unwrap_or_default()
        .as_chunks::<4>()
        .0
        .iter()
        .skip(1)
        .map(|r| r[3])
        .filter(|h| *h >= shortest)
        .collect();
    heights.sort_by(f64::total_cmp);
    heights.get(heights.len() / 2).copied().or(font)
}

/// The first characters of `first_in_sight` and their rectangles, for a `View`.
fn first_chars(first_in_sight: &IUIAutomationTextRange) -> Option<(String, Vec<f64>)> {
    unsafe {
        let range = first_in_sight.Clone().ok()?;
        range.MoveEndpointByRange(TextPatternRangeEndpoint_End, &range, TextPatternRangeEndpoint_Start).ok()?;
        range.MoveEndpointByUnit(TextPatternRangeEndpoint_End, TextUnit_Character, FIRST).ok()?;
        let text = range.GetText(FIRST + 1).ok()?.to_string();
        Some((text, doubles(range.GetBoundingRectangles().ok()?)))
    }
}

/// A line's height from `range`'s font size, in the front window's pixels.
fn font_line(range: &IUIAutomationTextRange) -> Option<f64> {
    let size = f64::try_from(&unsafe { range.GetAttributeValue(UIA_FontSizeAttributeId) }.ok()?).ok()?;
    let dpi = unsafe { GetDpiForWindow(GetForegroundWindow()) };
    (size > 0.0 && dpi > 0).then(|| size * f64::from(dpi) / 72.0 * LINE_SPACING)
}

/// Windows 11 Notepad counts the padding above its first line as part of that
/// line: a box starting within a line of the top of the text and much taller
/// than a line keeps only its bottom.
fn trim_top_line(rect: &mut PixelRect, frame: &PixelRect, line: f64) {
    if rect.top < frame.top + line && rect.height > line * 1.4 {
        rect.top += rect.height - line;
        rect.height = line;
    }
}

/// The start of the part on screen, if `caret` is out of it.
fn in_sight(pattern: &IUIAutomationTextPattern, caret: &IUIAutomationTextRange) -> Option<IUIAutomationTextRange> {
    unsafe {
        let ranges = pattern.GetVisibleRanges().ok()?;
        let first = ranges.GetElement(0).ok()?;
        let last = ranges.GetElement(ranges.Length().ok()? - 1).ok()?;
        let before =
            caret.CompareEndpoints(TextPatternRangeEndpoint_Start, &first, TextPatternRangeEndpoint_Start).ok()? < 0;
        let after =
            caret.CompareEndpoints(TextPatternRangeEndpoint_Start, &last, TextPatternRangeEndpoint_End).ok()? > 0;
        let start = first.Clone().ok()?;
        start.MoveEndpointByRange(TextPatternRangeEndpoint_End, &start, TextPatternRangeEndpoint_Start).ok()?;
        (before || after).then_some(start)
    }
}

impl Uia {
    /// Where the caret is in the box and how long its text is, in UTF-16 units.
    pub(super) fn offsets(
        pattern: &IUIAutomationTextPattern,
        caret: &IUIAutomationTextRange,
    ) -> Option<(usize, usize)> {
        let length = units(&unsafe { pattern.DocumentRange() }.ok()?)?;
        Some((offset_of(pattern, caret)?, length))
    }

    pub fn box_text(&self, limit: usize) -> Option<Text> {
        let (pattern, app) = match self.source().ok()? {
            (Source::Pattern(pattern), app) => (pattern, app),
            (Source::Doc(doc), app) => return Some(doc.box_text(app, limit)),
        };
        unsafe {
            let all = pattern.DocumentRange().ok()?.GetText(limit as i32 + 1).ok()?.to_string();
            if all.encode_utf16().count() <= limit {
                return Some(Text { app: app.exe, text: all, offset: 0 });
            }
            // Around the caret, or around the part on screen when the caret is scrolled away from it.
            let caret = Self::caret(&pattern)?;
            let range = in_sight(&pattern, &caret).unwrap_or(caret);
            // A whole window's worth, even near either end, so the Island can tell it's a part.
            // A web box's range moves on past its ends into the page around it (the new
            // Outlook's header and folders), so each move is held to what the box has.
            let half = limit / 2;
            let at = offset_of(&pattern, &range)?;
            let back = half.min(at);
            range.MoveEndpointByUnit(TextPatternRangeEndpoint_Start, TextUnit_Character, -(back as i32)).ok()?;
            range.MoveEndpointByUnit(TextPatternRangeEndpoint_End, TextUnit_Character, (limit - back) as i32).ok()?;
            let doc = pattern.DocumentRange().ok()?;
            if range.CompareEndpoints(TextPatternRangeEndpoint_End, &doc, TextPatternRangeEndpoint_End).ok()? > 0 {
                range.MoveEndpointByRange(TextPatternRangeEndpoint_End, &doc, TextPatternRangeEndpoint_End).ok()?;
                // Near the end: the rest of the window's worth comes from before.
                let short = limit.saturating_sub(units(&range)?).min(at - back);
                range.MoveEndpointByUnit(TextPatternRangeEndpoint_Start, TextUnit_Character, -(short as i32)).ok()?;
            }
            let offset = offset_of(&pattern, &range)?;
            let text = range.GetText(limit as i32).ok()?.to_string();
            Some(Text { app: app.exe, text, offset })
        }
    }

    /// Where the focused box's text sits now, to tell when it moves unheard.
    pub fn box_view(&self) -> Option<View> {
        unsafe {
            let el = self.focused_element().ok()?;
            if let Some(doc) = Doc::web_start(&el) {
                return doc.view();
            }
            if text_pattern(&el).is_none()
                && let Ok((Source::Doc(doc), _)) = self.source()
            {
                return doc.view();
            }
            let r = el.CurrentBoundingRectangle().ok()?;
            let first = text_pattern(&el)
                .and_then(|pattern| first_chars(&pattern.GetVisibleRanges().ok()?.GetElement(0).ok()?));
            Some(View { rect: (r.left, r.top, r.right, r.bottom), first })
        }
    }

    /// Where each span is, if it still holds its text and is in sight.
    pub fn mark_rects(&self, spans: &[Span]) -> Option<Boxes> {
        let pattern = match self.source().ok()?.0 {
            Source::Pattern(pattern) => pattern,
            Source::Doc(doc) => return self.doc_rects(doc, spans),
        };
        if let Some(doc) = self.focused_element().ok().as_ref().and_then(Doc::web) {
            return self.doc_rects(doc, spans);
        }
        let (heard, began) = (super::hook::keys_heard(), Instant::now());
        // Only the latest measure is drawn: one asked for since is all that counts.
        if newer() {
            return None;
        }
        unsafe {
            let el = self.focused_element().ok()?;
            let r = el.CurrentBoundingRectangle().ok()?;
            let whole = PixelRect::of(r);
            if whole.width <= 0.0 || whole.height <= 0.0 {
                return None;
            }
            let frame = visible_frame(&self.automation, &el, whole);
            // The part on screen, asked once (a long web box takes half a second to answer),
            // so a span is reached by a short move from where it starts.
            let ranges = pattern.GetVisibleRanges().ok();
            let first = ranges.as_ref().and_then(|ranges| ranges.GetElement(0).ok());
            let view = View { rect: (r.left, r.top, r.right, r.bottom), first: first.as_ref().and_then(first_chars) };
            let seen = ranges.zip(first.clone()).and_then(|(ranges, first)| {
                let last = ranges.GetElement(ranges.Length().ok()? - 1).ok()?;
                let from = offset_of(&pattern, &first)?;
                let end = pattern.DocumentRange().ok()?;
                end.MoveEndpointByRange(TextPatternRangeEndpoint_End, &last, TextPatternRangeEndpoint_End).ok()?;
                Some((first, from, units(&end)?))
            });
            let (base, from, to) = match seen {
                Some(seen) => seen,
                None => (pattern.DocumentRange().ok()?, 0, usize::MAX),
            };
            let line = first.as_ref().and_then(line_height);
            let measure = |span: &Span| {
                if span.end <= from || span.start >= to {
                    return None;
                }
                // A span starting above the part on screen is measured from the box's start.
                let (base, origin) =
                    if span.start >= from { (base.clone(), from) } else { (pattern.DocumentRange().ok()?, 0) };
                let mut rects = lines(&span_range(&base, span.start - origin, span.end - origin, &span.text)?)?;
                if let Some(line) = line {
                    rects.iter_mut().for_each(|r| trim_top_line(r, &frame, line));
                }
                Some(rects)
            };
            // Nearest the caret first: if time runs out, the Marks left are the farthest from the writer.
            let caret = Self::caret(&pattern).and_then(|caret| offset_of(&pattern, &caret)).unwrap_or(from);
            let mut boxes = vec![None; spans.len()];
            let mut more = false;
            // From here: finding the part on screen can take a long web box most of
            // the budget, and the spans would then never be measured, however often asked.
            let start = Instant::now();
            // A key gives way at once: until its read, the Island's keys pass to the app,
            // so a Tab for a pick right after an arrow key would land in the text. A pick
            // waiting to be written does too: it has two seconds before it gives up. So does
            // a read for a check: in a long document the Marks just typed wait on it.
            let keys = super::hook::keys_heard();
            for i in nearest_first(spans, caret) {
                if start.elapsed() > MEASURE_BUDGET || super::hook::keys_heard() != keys || waiting() || newer() {
                    more = true;
                    break;
                }
                boxes[i] = measure(&spans[i]);
            }
            // A key meanwhile (a Page Down), or a zoom or a smooth scroll still running, may have moved
            // the text after it was found there: these places would be where it was, so there are none,
            // and the Island asks again.
            let long = began.elapsed() > SETTLED;
            if (super::hook::keys_heard() != heard || long) && self.box_view().as_ref() != Some(&view) {
                return None;
            }
            Some(Boxes { frame, boxes, view: Some(view), more, el: Some(el) })
        }
    }
}

/// Writes and reads asked for and not yet done: measuring stops for them.
static ASKED: AtomicUsize = AtomicUsize::new(0);

fn waiting() -> bool {
    ASKED.load(Ordering::SeqCst) > 0
}

/// Measures asked for and not yet done, the one being measured among them.
static MEASURES: AtomicUsize = AtomicUsize::new(0);

fn newer() -> bool {
    MEASURES.load(Ordering::SeqCst) > 1
}

/// Asks for Marks to be measured: a measure on its way stops for it.
pub(super) fn measure<T>(ask: impl FnOnce() -> T) -> T {
    MEASURES.fetch_add(1, Ordering::SeqCst);
    let done = ask();
    MEASURES.fetch_sub(1, Ordering::SeqCst);
    done
}

/// Asks for a write or a read, which Marks being measured give way to.
pub(super) fn first<T>(ask: impl FnOnce() -> T) -> T {
    ASKED.fetch_add(1, Ordering::SeqCst);
    let done = ask();
    ASKED.fetch_sub(1, Ordering::SeqCst);
    done
}
