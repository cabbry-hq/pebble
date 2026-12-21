//! Marks on Linux. The extension says which box has the keyboard (its app's
//! process and its accessibility path) and where its window sits; this side
//! asks the box itself, over the accessibility bus, for its text and where its
//! words are. Asked from GNOME Shell, each call would hold up the screen while
//! the app answered; asked from here, only this thread waits.
//!
//! The app answers in its window's pixels; the window's place on the Island's
//! monitor makes them the Island's.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use super::anchors::{self, Anchor};
use super::atspi::Text;
use super::clip;
use super::doc::{self, OBJECT};
use super::link;
use crate::marks::{BoxText, Placed, Rect, Span, nearest_first};

/// How long placing may go on before the rest is left for the next time (`Placed::more`).
const BUDGET: Duration = Duration::from_millis(250);

/// The box as the extension tells it (`boxOf` in `marks.js`).
#[derive(Deserialize, Clone, PartialEq)]
pub struct Found {
    app: String,
    pub pid: u32,
    pub path: String,
    scale: f64,
    window: Area,
    /// Where the app's places count from, when not the window's corner: a
    /// page in Chromium on Wayland counts from its window's whole surface,
    /// shadow and all (`_surface` in the extension's `caret.js`).
    #[serde(default)]
    origin: Option<Corner>,
    /// A page in Chromium on Wayland, which counts a character's place from
    /// the page's corner, below the title bar and any infobar (`page_corner`).
    #[serde(default)]
    page: bool,
}

#[derive(Deserialize, Clone, Copy, PartialEq)]
struct Corner {
    left: f64,
    top: f64,
}

#[derive(Deserialize, Serialize, Clone, Copy, PartialEq)]
pub struct Area {
    pub left: f64,
    pub top: f64,
    pub width: f64,
    pub height: f64,
}

/// The box Marks were last placed in, and how its text sat then.
struct Last {
    found: Found,
    frame: Area,
    view: u64,
}

static APP: OnceLock<AppHandle> = OnceLock::new();
static LAST: Mutex<Option<Last>> = Mutex::new(None);
/// The page the box was last found in, by its app's name and its path: the
/// page stays while the box does, though its corner moves (an infobar).
static PAGE: Mutex<Option<(String, String, Option<Text>)>> = Mutex::new(None);
/// Each placing's number: one asked for since stops this one where it is (`Placed::more`).
static PLACING: AtomicU64 = AtomicU64::new(0);
/// Whether the Island has Marks on show, for `look_often` to look whether their text moved.
static WATCHING: AtomicBool = AtomicBool::new(false);
/// While Marks show, how often their text is looked at (`moved_since`): three calls to its app.
/// Until a look finds it moved, the Marks stay where the text was (`follow.ts` then hides them).
const LOOK_EVERY: Duration = Duration::from_millis(25);

pub fn init(app: AppHandle) {
    let _ = APP.set(app);
    let _ = std::thread::Builder::new().name("pebble-view".into()).spawn(look_often);
}

/// The Island has Marks on show, or no longer has.
pub fn mark_watch(on: bool) {
    WATCHING.store(on, Ordering::SeqCst);
}

/// Nothing on Linux hears a scroll (the desktop's shell doesn't see a
/// window's wheel), so while Marks show, whether their text moved is looked
/// at every few frames, and they start following it at once rather than at
/// the next look at what covers them (`mark_covers`). Here rather than asked
/// by the Island: crossing to its webview that often costs more than looking.
fn look_often() {
    loop {
        std::thread::sleep(LOOK_EVERY);
        if WATCHING.load(Ordering::SeqCst) {
            moved_since();
        }
    }
}

impl Text {
    fn open(found: &Found) -> Option<Text> {
        Text::at(found.pid, &found.path)
    }
}

fn found() -> Option<Found> {
    let json = link::ask(|shell| shell.the_box()).ok()?;
    serde_json::from_str::<Option<Found>>(&json).ok().flatten()
}

/// The app's window pixels, on the Island's monitor, cut to the window.
pub fn place(found: &Found, (x, y, w, h): (i32, i32, i32, i32)) -> Area {
    let s = found.scale;
    let origin = found.origin.unwrap_or(Corner { left: found.window.left, top: found.window.top });
    Area { left: origin.left + s * x as f64, top: origin.top + s * y as f64, width: s * w as f64, height: s * h as f64 }
}

pub fn meet(a: Area, b: Area) -> Area {
    let left = a.left.max(b.left);
    let top = a.top.max(b.top);
    let right = (a.left + a.width).min(b.left + b.width);
    let bottom = (a.top + a.height).min(b.top + b.height);
    Area { left, top, width: (right - left).max(0.0), height: (bottom - top).max(0.0) }
}

fn join(a: Area, b: Area) -> Area {
    let left = a.left.min(b.left);
    let top = a.top.min(b.top);
    let right = (a.left + a.width).max(b.left + b.width);
    let bottom = (a.top + a.height).max(b.top + b.height);
    Area { left, top, width: right - left, height: bottom - top }
}

fn rect(a: Area) -> Rect {
    Rect { left: a.left, top: a.top, width: a.width, height: a.height }
}

/// The view of a placing the text moved during: `Text::view` is 53 bits, so it's never one,
/// and the Island's JavaScript holds it exactly.
const MOVED_MEANWHILE: u64 = 1 << 53;

/// Longer than this, the box's text isn't read on each key to say where the caret is in it.
const WHOLE_AT_MOST: i32 = 20_000;

/// Where the caret is in the box at `path` of process `pid`, and how long its
/// text is, in UTF-16 units (`Field.offset` and `Field.length`), which tell
/// the Island when the caret is in a Mark. `told` is the text around the
/// caret and the caret in it, as the desktop told them (`doc::caret_whole`).
pub fn caret_in_box(pid: u32, path: &str, told: (&str, usize)) -> Option<(usize, usize)> {
    let text = Text::at(pid, path)?;
    let count = text.number("CharacterCount")?;
    if count > WHOLE_AT_MOST {
        return None;
    }
    let caret = usize::try_from(text.number("CaretOffset")?).ok()?;
    let all = text.text(0, count)?;
    if all.contains(OBJECT) {
        return doc::caret_whole(text, told, WHOLE_AT_MOST as usize);
    }
    let offset = all.chars().take(caret).map(char::len_utf16).sum();
    Some((offset, all.encode_utf16().count()))
}

/// The focused box's text, up to `limit` characters around the caret.
pub fn box_text(limit: usize) -> Result<Option<BoxText>, String> {
    let Some(found) = found() else { return Ok(None) };
    let Some(text) = Text::open(&found) else { return Ok(None) };
    let (Some(count), Some(caret)) = (text.number("CharacterCount"), text.number("CaretOffset")) else {
        return Ok(None);
    };
    let limit = i32::try_from(limit).unwrap_or(i32::MAX);
    let start = if count <= limit { 0 } else { (caret - limit / 2).clamp(0, count - limit) };
    let Some(part) = text.text(start, (start + limit).min(count)) else { return Ok(None) };
    if part.contains(OBJECT) {
        return Ok(joined_text(text, found.app, limit as usize));
    }
    let offset = if start == 0 { 0 } else { text.text(0, start).map_or(0, |b| b.encode_utf16().count()) };
    Ok(Some(BoxText { app: found.app, text: part, offset }))
}

/// A rich editor's text, its blocks joined (`doc.rs`), up to `limit` characters around the caret.
fn joined_text(root: Text, app: String, limit: usize) -> Option<BoxText> {
    let doc = doc::read_kept(root, WHOLE_AT_MOST as usize)?;
    let count = doc.chars.len();
    let caret = doc.caret.unwrap_or(0);
    let start = if count <= limit { 0 } else { caret.saturating_sub(limit / 2).min(count - limit) };
    let offset = doc.chars[..start].iter().map(|c| c.len_utf16()).sum();
    Some(BoxText { app, text: doc.slice(start, start + limit), offset })
}

/// The corner of the page `text` is in, in its window, where Chromium counts
/// a character's place from; none when it isn't in one or didn't answer.
fn page_corner(text: &Text) -> (i32, i32) {
    let known = PAGE.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let page = match known {
        Some((name, path, page)) if name == text.name && path == text.path => page,
        // Asked with the lock let go: the app may take a while. Only an answer is kept.
        _ => match text.chromium_page() {
            Some(page) => {
                *PAGE.lock().unwrap_or_else(|e| e.into_inner()) =
                    Some((text.name.clone(), text.path.clone(), page.clone()));
                page
            }
            None => None,
        },
    };
    page.and_then(|page| page.frame()).map_or((0, 0), |(x, y, _, _)| (x, y))
}

/// Where `spans` (UTF-16 units from the box's start) sit, a box per line.
pub fn mark_boxes(spans: Vec<Span>) -> Result<Option<Placed>, String> {
    let mine = PLACING.fetch_add(1, Ordering::SeqCst) + 1;
    let Some(found) = found() else { return Ok(None) };
    let Some(text) = Text::open(&found) else { return Ok(None) };
    let Some(seen) = text.frame() else { return Ok(None) };
    let frame =
        meet(place(&found, seen), Area { width: found.window.width, height: found.window.height, ..found.window });
    let frame = clip::clipped(&text, &found, frame);
    if frame.width <= 0.0 || frame.height <= 0.0 {
        return Ok(None);
    }
    let view = text.view(seen);
    let count = text.number("CharacterCount").unwrap_or(0);
    let reach = spans.iter().map(|s| s.end).max().unwrap_or(0);
    let mut chars: Vec<char> =
        text.text(0, count.min(i32::try_from(reach).unwrap_or(i32::MAX))).unwrap_or_default().chars().collect();
    // A rich editor's words are in its blocks: each character is measured in the one it's in.
    let doc = if chars.contains(&OBJECT) { doc::read_kept(text.clone(), WHOLE_AT_MOST as usize) } else { None };
    if let Some(doc) = &doc {
        chars.clone_from(&doc.chars);
    }
    let (dx, dy) = if found.page { page_corner(&text) } else { (0, 0) };
    // Which node holds joined character `i`, and its place there: a Mark's anchor (`anchors.rs`).
    let node_of = |i: usize| match &doc {
        Some(doc) => doc.node_at(i),
        None => Some((text.clone(), i32::try_from(i).ok()?)),
    };
    let measure = |i: usize| {
        let (x, y, w, h) = match &doc {
            Some(doc) => doc.char_box(i),
            None => text.char_box(i32::try_from(i).ok()?),
        }?;
        Some((x + dx, y + dy, w, h))
    };
    // Each character's place in UTF-16 units, and one past the last.
    let mut units = Vec::with_capacity(chars.len() + 1);
    let mut at = 0;
    for c in &chars {
        units.push(at);
        at += c.len_utf16();
    }
    units.push(at);
    let index = |u: usize| units.binary_search(&u).ok();
    let caret = match &doc {
        Some(doc) => doc.caret.and_then(|c| units.get(c).copied()),
        None => text.number("CaretOffset").and_then(|c| units.get(c.max(0) as usize).copied()),
    }
    .unwrap_or(0);

    let started = Instant::now();
    let mut boxes: Vec<Option<Vec<Rect>>> = vec![None; spans.len()];
    let mut more = false;
    let mut anchored = Vec::new();
    for i in nearest_first(&spans, caret) {
        if started.elapsed() > BUDGET || PLACING.load(Ordering::SeqCst) != mine {
            more = true;
            break;
        }
        let span = &spans[i];
        let (Some(from), Some(to)) = (index(span.start), index(span.end)) else { continue };
        if from >= to || chars[from..to].iter().collect::<String>() != span.text {
            continue;
        }
        let Some(found_lines) = lines(&measure, &found, &chars, from, to) else { continue };
        if let (Some((node, offset)), Some(first)) = (node_of(from), measure(from)) {
            anchored.push((span.clone(), Anchor { node, offset, then: place(&found, first) }));
        }
        boxes[i] = Some(found_lines.into_iter().map(rect).collect());
    }
    // The text moved while it was measured (a scroll began): what was measured is neither where
    // it sat nor where it sits, so nothing follows from it (`anchors`), and its view matches none:
    // the next look says it moved, and the Marks are placed again.
    let view = if text.frame().map(|seen| text.view(seen)) == Some(view) {
        anchors::keep(&found, (dx, dy), view, anchored);
        view
    } else {
        MOVED_MEANWHILE
    };

    let covers = covers(frame);
    if let Ok(mut last) = LAST.lock() {
        *last = Some(Last { found, frame, view });
    }
    Ok(Some(Placed { frame: rect(frame), boxes, covers: covers.unwrap_or_default(), more, view }))
}

/// One box per line the characters `from..to` cover, word by word: GTK
/// measures a range by its first character alone, so each word is measured
/// from its first character to its last.
fn lines(
    measure: &dyn Fn(usize) -> Option<(i32, i32, i32, i32)>,
    found: &Found,
    chars: &[char],
    from: usize,
    to: usize,
) -> Option<Vec<Area>> {
    let mut out: Vec<Area> = Vec::new();
    let mut add = |a: usize, b: usize| {
        let (Some(first), Some(last)) = (measure(a), measure(b - 1)) else { return };
        if first.3 <= 0 || last.3 <= 0 {
            return;
        }
        let (first, last) = (place(found, first), place(found, last));
        let word = if (last.top - first.top).abs() < first.height / 2.0 { join(first, last) } else { first };
        match out.last_mut() {
            Some(line) if (word.top - line.top).abs() < line.height / 2.0 => *line = join(*line, word),
            _ => out.push(word),
        }
    };
    let mut word: Option<usize> = None;
    for (i, c) in chars.iter().enumerate().take(to).skip(from) {
        if c.is_whitespace() {
            if let Some(start) = word.take() {
                add(start, i);
            }
        } else if word.is_none() {
            word = Some(i);
        }
    }
    if let Some(start) = word {
        add(start, to);
    }
    (!out.is_empty()).then_some(out)
}

/// What other windows cover of `frame`; none when the box's window left the screen.
fn covers(frame: Area) -> Option<Vec<Rect>> {
    let json = serde_json::to_string(&frame).ok()?;
    let got = link::ask(move |shell| shell.covers(&json)).ok()?;
    let areas: Option<Vec<Area>> = serde_json::from_str(&got).ok()?;
    areas.map(|a| a.into_iter().map(rect).collect())
}

/// What covers the box the Marks were last placed in. When its text scrolled
/// or moved with nothing heard (a scrollbar dragged), the Island hears
/// "moving" and places them again.
pub fn mark_covers() -> Result<Option<Vec<Rect>>, String> {
    let Ok(mut last) = LAST.lock() else { return Ok(Some(Vec::new())) };
    let Some(was) = last.as_mut() else { return Ok(Some(Vec::new())) };
    if let Some(now) = found().filter(|f| f.pid == was.found.pid && f.path == was.found.path)
        && let Some(text) = Text::open(&now)
        && let Some(seen) = text.frame()
    {
        let view = text.view(seen);
        if view != was.view {
            was.view = view;
            moved();
        }
    }
    Ok(covers(was.frame))
}

/// Whether the text of the box the Marks were last placed in moved, as
/// `mark_covers` looks, but asking the box alone: no round trip to the
/// desktop for the box or what covers it.
fn moved_since() {
    let was = LAST.lock().ok().and_then(|last| last.as_ref().map(|l| (l.found.clone(), l.view)));
    let Some((found, view)) = was else { return };
    let Some(now) = Text::open(&found).and_then(|text| text.frame().map(|seen| text.view(seen))) else {
        return;
    };
    // Asked with the lock let go: a placing meanwhile brought its own.
    if now != view
        && let Ok(mut last) = LAST.lock()
        && let Some(last) = last.as_mut()
        && last.view == view
        && last.found.path == found.path
    {
        last.view = now;
        moved();
    }
}

/// The text moved under the Marks: the Island hides them until it stops.
fn moved() {
    doc::moved_kept();
    if let Some(app) = APP.get() {
        let _ = app.emit_to("island", "moving", ());
    }
}
