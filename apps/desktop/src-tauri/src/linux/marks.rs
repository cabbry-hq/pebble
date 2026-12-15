//! Marks on Linux. The extension says which box has the keyboard (its app's
//! process and its accessibility path) and where its window sits; this side
//! asks the box itself, over the accessibility bus, for its text and where its
//! words are. Asked from GNOME Shell, each call would hold up the screen while
//! the app answered; asked from here, only this thread waits.
//!
//! The app answers in its window's pixels; the window's place on the Island's
//! monitor makes them the Island's.

use std::collections::HashMap;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};
use zbus::blocking::{Connection, connection};
use zbus::zvariant::{OwnedValue, Type};

use super::link;
use crate::marks::{BoxText, Placed, Rect, Span, nearest_first};

/// AT-SPI's coordinates relative to the app's window.
const WINDOW: u32 = 1;
/// How long one app may take to answer one call.
const CALL: Duration = Duration::from_millis(500);
/// How long placing may go on before the rest is left for the next time (`Placed::more`).
const BUDGET: Duration = Duration::from_millis(250);
const TEXT: &str = "org.a11y.atspi.Text";

/// The box as the extension tells it (`boxOf` in `marks.js`).
#[derive(Deserialize, Clone, PartialEq)]
struct Found {
    app: String,
    pid: u32,
    path: String,
    scale: f64,
    window: Area,
}

#[derive(Deserialize, Serialize, Clone, Copy, PartialEq)]
struct Area {
    left: f64,
    top: f64,
    width: f64,
    height: f64,
}

/// The box Marks were last placed in, and how its text sat then.
struct Last {
    found: Found,
    frame: Area,
    view: u64,
}

static APP: OnceLock<AppHandle> = OnceLock::new();
static BUS: Mutex<Option<Connection>> = Mutex::new(None);
/// Each app's name on the accessibility bus, by process.
static NAMES: Mutex<Option<HashMap<u32, String>>> = Mutex::new(None);
static LAST: Mutex<Option<Last>> = Mutex::new(None);

pub fn init(app: AppHandle) {
    let _ = APP.set(app);
}

/// The accessibility bus, joined once and again after it fails.
fn bus() -> Result<Connection, String> {
    let mut bus = BUS.lock().map_err(|e| e.to_string())?;
    if let Some(connection) = bus.as_ref() {
        return Ok(connection.clone());
    }
    let session = Connection::session().map_err(|e| e.to_string())?;
    let address: String = session
        .call_method(Some("org.a11y.Bus"), "/org/a11y/bus", Some("org.a11y.Bus"), "GetAddress", &())
        .and_then(|m| m.body().deserialize())
        .map_err(|e| e.to_string())?;
    let connection = connection::Builder::address(address.as_str())
        .and_then(|b| b.method_timeout(CALL).build())
        .map_err(|e| e.to_string())?;
    *bus = Some(connection.clone());
    Ok(connection)
}

fn forget_bus() {
    if let Ok(mut bus) = BUS.lock() {
        *bus = None;
    }
    if let Ok(mut names) = NAMES.lock() {
        *names = None;
    }
}

/// The name process `pid` answers to on the accessibility bus.
fn name_of(bus: &Connection, pid: u32) -> Option<String> {
    let mut names = NAMES.lock().ok()?;
    if let Some(name) = names.as_ref().and_then(|n| n.get(&pid)) {
        return Some(name.clone());
    }
    let dbus = |method: &str, body: &str| {
        bus.call_method(
            Some("org.freedesktop.DBus"),
            "/org/freedesktop/DBus",
            Some("org.freedesktop.DBus"),
            method,
            &body,
        )
    };
    let all: Vec<String> = bus
        .call_method(
            Some("org.freedesktop.DBus"),
            "/org/freedesktop/DBus",
            Some("org.freedesktop.DBus"),
            "ListNames",
            &(),
        )
        .ok()?
        .body()
        .deserialize()
        .ok()?;
    let found = all.into_iter().filter(|n| n.starts_with(':')).find(|name| {
        dbus("GetConnectionUnixProcessID", name).ok().and_then(|m| m.body().deserialize::<u32>().ok()) == Some(pid)
    })?;
    names.get_or_insert_with(HashMap::new).insert(pid, found.clone());
    Some(found)
}

/// One box on the accessibility bus.
struct Text {
    bus: Connection,
    name: String,
    path: String,
}

impl Text {
    fn open(found: &Found) -> Option<Text> {
        Text::at(found.pid, &found.path)
    }

    fn at(pid: u32, path: &str) -> Option<Text> {
        let bus = bus().ok()?;
        let name = name_of(&bus, pid)?;
        Some(Text { bus, name, path: path.to_string() })
    }

    fn call<B: Serialize + Type, R: DeserializeOwned + Type>(&self, iface: &str, method: &str, body: &B) -> Option<R> {
        let got = self.bus.call_method(Some(self.name.as_str()), self.path.as_str(), Some(iface), method, body);
        match got {
            Ok(m) => m.body().deserialize().ok(),
            Err(zbus::Error::InputOutput(_)) => {
                forget_bus();
                None
            }
            Err(_) => {
                // The app may have gone and its name with it.
                if let Ok(mut names) = NAMES.lock() {
                    *names = None;
                }
                None
            }
        }
    }

    fn number(&self, property: &str) -> Option<i32> {
        let value: OwnedValue = self.call("org.freedesktop.DBus.Properties", "Get", &(TEXT, property))?;
        i32::try_from(value).ok()
    }

    fn text(&self, start: i32, end: i32) -> Option<String> {
        self.call(TEXT, "GetText", &(start, end))
    }

    fn char_box(&self, offset: i32) -> Option<(i32, i32, i32, i32)> {
        self.call(TEXT, "GetCharacterExtents", &(offset, WINDOW))
    }

    /// Where the box is in its window; for a text view, the part of it in sight.
    fn frame(&self) -> Option<(i32, i32, i32, i32)> {
        self.call("org.a11y.atspi.Component", "GetExtents", &(WINDOW,))
    }

    /// Where the text sits: a number that changes when it scrolls or moves.
    /// The box's first character is measured even when scrolled out of sight
    /// (GTK 4 doesn't answer `GetOffsetAtPoint`), so where it is says how far
    /// the text scrolled.
    fn view(&self, frame: (i32, i32, i32, i32)) -> u64 {
        let mut hash = DefaultHasher::new();
        (frame, self.char_box(0)).hash(&mut hash);
        hash.finish()
    }
}

fn found() -> Option<Found> {
    let json = link::ask(|shell| shell.the_box()).ok()?;
    serde_json::from_str::<Option<Found>>(&json).ok().flatten()
}

/// The app's window pixels, on the Island's monitor, cut to the window.
fn place(found: &Found, (x, y, w, h): (i32, i32, i32, i32)) -> Area {
    let s = found.scale;
    Area {
        left: found.window.left + s * x as f64,
        top: found.window.top + s * y as f64,
        width: s * w as f64,
        height: s * h as f64,
    }
}

fn meet(a: Area, b: Area) -> Area {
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

/// Longer than this, the box's text isn't read on each key to say where the caret is in it.
const WHOLE_AT_MOST: i32 = 20_000;

/// Where the caret is in the box at `path` of process `pid`, and how long its
/// text is, in UTF-16 units (`Field.offset` and `Field.length`), which tell
/// the Island when the caret is in a Mark.
pub fn caret_in_box(pid: u32, path: &str) -> Option<(usize, usize)> {
    let text = Text::at(pid, path)?;
    let count = text.number("CharacterCount")?;
    if count > WHOLE_AT_MOST {
        return None;
    }
    let caret = usize::try_from(text.number("CaretOffset")?).ok()?;
    let all = text.text(0, count)?;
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
    let offset = if start == 0 { 0 } else { text.text(0, start).map_or(0, |b| b.encode_utf16().count()) };
    Ok(Some(BoxText { app: found.app, text: part, offset }))
}

/// Where `spans` (UTF-16 units from the box's start) sit, a box per line.
pub fn mark_boxes(spans: Vec<Span>) -> Result<Option<Placed>, String> {
    let Some(found) = found() else { return Ok(None) };
    let Some(text) = Text::open(&found) else { return Ok(None) };
    let Some(seen) = text.frame() else { return Ok(None) };
    let frame =
        meet(place(&found, seen), Area { width: found.window.width, height: found.window.height, ..found.window });
    if frame.width <= 0.0 || frame.height <= 0.0 {
        return Ok(None);
    }
    let view = text.view(seen);
    let count = text.number("CharacterCount").unwrap_or(0);
    let reach = spans.iter().map(|s| s.end).max().unwrap_or(0);
    let chars: Vec<char> =
        text.text(0, count.min(i32::try_from(reach).unwrap_or(i32::MAX))).unwrap_or_default().chars().collect();
    // Each character's place in UTF-16 units, and one past the last.
    let mut units = Vec::with_capacity(chars.len() + 1);
    let mut at = 0;
    for c in &chars {
        units.push(at);
        at += c.len_utf16();
    }
    units.push(at);
    let index = |u: usize| units.binary_search(&u).ok();
    let caret = text.number("CaretOffset").and_then(|c| units.get(c.max(0) as usize).copied()).unwrap_or(0);

    let started = Instant::now();
    let mut boxes: Vec<Option<Vec<Rect>>> = vec![None; spans.len()];
    let mut more = false;
    for i in nearest_first(&spans, caret) {
        if started.elapsed() > BUDGET {
            more = true;
            break;
        }
        let span = &spans[i];
        let (Some(from), Some(to)) = (index(span.start), index(span.end)) else { continue };
        if from >= to || chars[from..to].iter().collect::<String>() != span.text {
            continue;
        }
        boxes[i] = lines(&text, &found, &chars, from, to).map(|l| l.into_iter().map(rect).collect());
    }

    let covers = covers(frame);
    if let Ok(mut last) = LAST.lock() {
        *last = Some(Last { found, frame, view });
    }
    Ok(Some(Placed { frame: rect(frame), boxes, covers: covers.unwrap_or_default(), more, view }))
}

/// One box per line the characters `from..to` cover, word by word: GTK
/// measures a range by its first character alone, so each word is measured
/// from its first character to its last.
fn lines(text: &Text, found: &Found, chars: &[char], from: usize, to: usize) -> Option<Vec<Area>> {
    let mut out: Vec<Area> = Vec::new();
    let mut add = |a: usize, b: usize| {
        let (Some(first), Some(last)) = (text.char_box(a as i32), text.char_box(b as i32 - 1)) else { return };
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
            if let Some(app) = APP.get() {
                let _ = app.emit_to("island", "moving", ());
            }
        }
    }
    Ok(covers(was.frame))
}
