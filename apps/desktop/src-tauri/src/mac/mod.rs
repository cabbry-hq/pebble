//! macOS: the event tap says when something was typed or clicked, the
//! Accessibility API reads the focused box, and the Island hears about it on
//! the "field" event. Both need the writer to allow Pebble under Privacy &
//! Security ▸ Accessibility, which macOS asks them on the first start.

mod app;
mod ax;
mod clipboard;
mod covers;
mod field;
pub mod focus;
pub mod input;
mod markers;
mod marks;
pub mod overlay;
pub mod startup;
mod tap;
mod target;

use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use core_graphics::geometry::CGRect;
use tauri::{AppHandle, Emitter, WebviewWindow};

use crate::keys::{self, Heard};
use crate::marks::{BoxText, Placed, Rect, Span};
use crate::native::{ChargeKey, Field, FieldEvent, TargetInfo};
use field::Reader;

pub enum Msg {
    /// A key or click went to the app: the text or the caret may have changed.
    Typed,
    /// Replace the characters around the caret, unless `deadline` has passed; answer on `reply`.
    Replace {
        seq: u64,
        delete_before: usize,
        delete_after: usize,
        expect: String,
        text: String,
        paste: bool,
        deadline: Instant,
        reply: Sender<Result<(), String>>,
    },
    /// Remember what a Rewrite would replace, up to `limit` characters (and one more).
    Capture { limit: i32, reply: Sender<Result<TargetInfo, String>> },
    /// Write a Rewrite over target `id`, if it's the one captured last, or at the caret.
    Apply { id: u64, text: String, insert: bool, deadline: Instant, reply: Sender<Result<(), String>> },
    /// The box's text, for Marks.
    Text { limit: usize, reply: Sender<Option<BoxText>> },
    /// Where Marks sit.
    Boxes { spans: Vec<Span>, reply: Sender<Option<Placed>> },
    /// What covers the box the Marks were last placed in.
    Covers { reply: Sender<Option<Vec<Rect>>> },
}

static EVENTS: OnceLock<Sender<Msg>> = OnceLock::new();
/// The apps the writer turned Pebble off in: no Charge there.
static OFF: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// How long typing settles before the box is read again.
const SETTLE: Duration = Duration::from_millis(35);
/// How long after that the box is read once more.
const CONFIRM: Duration = Duration::from_millis(120);
/// How often, when nothing is typed, focus is checked (an app switch from the Dock or
/// Command+Tab) and the box with Marks is looked at: its window may move, resize, scroll or
/// leave full screen with no key or click Pebble hears, and the Marks hide at once.
const IDLE: Duration = Duration::from_millis(100);
/// While there is a box, how many idle checks pass between reads of it, for the Island to follow.
const BOX_EVERY: u32 = 2;
/// With no box, how many idle checks pass between reads: a sheet closing or a field gaining
/// focus with nothing Pebble hears (a click from another tool) brings a box back.
const NO_BOX_EVERY: u32 = 10;
/// How long a write-back may wait for the watcher before it's called off.
const REPLACE_WAIT: Duration = Duration::from_secs(2);

pub fn start(app: AppHandle, island: WebviewWindow) -> tauri::Result<()> {
    // The first time, macOS shows the writer the way to System Settings.
    ax::trusted(true);
    let overlay = overlay::Overlay::new(island)?;
    let (tx, rx) = channel();
    let (heard_tx, heard_rx) = channel::<Heard>();
    let _ = EVENTS.set(tx.clone());
    tap::start(tx, heard_tx);
    // Kept keys and the Charge key go straight to the Island, never behind a slow read of the box.
    let keys_app = app.clone();
    std::thread::Builder::new().name("pebble-keys".into()).spawn(move || {
        for heard in heard_rx {
            let _ = match heard {
                Heard::Key(key) => keys_app.emit_to("island", "island-key", key),
                Heard::Charge(event) => keys_app.emit_to("island", "charge", event),
                Heard::Moving => keys_app.emit_to("island", "moving", ()),
            };
        }
    })?;
    std::thread::Builder::new().name("pebble-watch".into()).spawn(move || watch(app, overlay, rx))?;
    Ok(())
}

/// Ask the watcher thread, which reads the boxes, and wait for its answer
/// a little past `REPLACE_WAIT`: it answers for work it has started.
fn ask<T>(msg: impl FnOnce(Sender<T>) -> Msg) -> Result<T, String> {
    let (reply, answer) = channel();
    let events = EVENTS.get().ok_or("Pebble isn't watching the keyboard.")?;
    events.send(msg(reply)).map_err(|_| "Pebble stopped watching the keyboard.")?;
    answer.recv_timeout(REPLACE_WAIT + Duration::from_millis(500)).map_err(|_| "The app didn't answer in time.".into())
}

/// Called from a command's blocking task, as are the two below.
pub fn replace_before_caret(
    seq: u64,
    delete_before: usize,
    delete_after: usize,
    expect: String,
    text: String,
    paste: bool,
) -> Result<(), String> {
    let deadline = Instant::now() + REPLACE_WAIT;
    ask(|reply| Msg::Replace { seq, delete_before, delete_after, expect, text, paste, deadline, reply })?
}

pub fn box_text(limit: usize) -> Result<Option<BoxText>, String> {
    ask(|reply| Msg::Text { limit, reply })
}

pub fn mark_boxes(spans: Vec<Span>) -> Result<Option<Placed>, String> {
    ask(|reply| Msg::Boxes { spans, reply })
}

pub fn mark_covers() -> Result<Option<Vec<Rect>>, String> {
    ask(|reply| Msg::Covers { reply })
}

pub fn capture_target(limit: i32) -> Result<TargetInfo, String> {
    ask(|reply| Msg::Capture { limit, reply })?
}

pub fn apply_rewrite(id: u64, text: String, insert: bool) -> Result<(), String> {
    let deadline = Instant::now() + REPLACE_WAIT;
    ask(|reply| Msg::Apply { id, text, insert, deadline, reply })?
}

/// The Charge key, and the apps it doesn't Charge in. Takes effect from the next read of the box.
pub fn set_charge_key(key: Option<ChargeKey>, off: Vec<String>) {
    keys::set_charge_key(key);
    if let Ok(mut apps) = OFF.lock() {
        *apps = off;
    }
}

/// Whether the writer has allowed Pebble under Privacy & Security ▸ Accessibility.
pub fn accessibility_allowed() -> bool {
    ax::trusted(false)
}

pub fn copy_text(text: &str) -> Result<(), String> {
    clipboard::copy(text)
}

pub fn pass_key(key: &crate::native::IslandKey) {
    let _ = input::press(key);
}

fn watch(app: AppHandle, mut overlay: overlay::Overlay, rx: Receiver<Msg>) {
    let reader = Reader::new();
    let mut last: Option<Field> = None;
    let mut focused = reader.focused_pid();
    // A new field drops the key level until the webview answers for it.
    let emit = |field: Option<Field>, last: &mut Option<Field>| {
        let off = |app: &String| OFF.lock().map(|apps| apps.contains(app)).unwrap_or(false);
        keys::set_chargeable(field.as_ref().is_some_and(|f| !off(&f.app)));
        if field == *last {
            keys::same_field();
        } else {
            let seq = keys::new_field();
            let _ = app.emit_to("island", "field", FieldEvent { seq, field: field.clone(), stale: None });
            *last = field;
        }
    };
    let read = |overlay: &mut overlay::Overlay| -> Option<Field> {
        let snap = reader.read()?;
        let anchor = snap.word.and_then(|w| overlay.place(w));
        let caret = snap.at.and_then(|w| overlay.place(w));
        Some(Field {
            app: snap.app,
            app_name: snap.app_name,
            title: snap.title,
            before: snap.before,
            after: snap.after,
            anchor,
            caret,
            offset: Some(snap.offset),
            length: Some(snap.length),
        })
    };
    // When to read the box next, and whether to read it once more after that.
    let mut due: Option<(Instant, bool)> = None;
    // What the last Charge would rewrite, and its number.
    let mut target: Option<(u64, target::Target)> = None;
    let mut captures = 0;
    // The window the Marks were last placed in, and where its box is, in screen points.
    let mut boxed: Option<(i64, i32, CGRect)> = None;
    // Where the box was when the Marks were last placed, in screen points.
    let mut shown: Option<marks::View> = None;
    let mut idle: u32 = 0;
    // The idle check keeps its own clock: the webview asks for covers every 250 ms
    // while Marks show, and a wait restarted by each message would rarely run out.
    let mut next_idle = Instant::now() + IDLE;
    loop {
        let at = due.map_or(next_idle, |(at, _)| at);
        let wait = at.saturating_duration_since(Instant::now());
        match rx.recv_timeout(wait) {
            // Each key pushes the read back, so a burst of keys is read once.
            Ok(Msg::Typed) => due = Some((Instant::now() + SETTLE, true)),
            Ok(Msg::Replace { seq, delete_before, delete_after, expect, text, paste, deadline, reply }) => {
                let around = (delete_before, delete_after);
                let _ = reply.send(replace(&reader, seq, around, &expect, &text, paste, deadline));
                // Pebble's own typing passes the tap unseen, so a write-back reads the box itself.
                due = Some((Instant::now() + SETTLE, true));
            }
            Ok(Msg::Capture { limit, reply }) => {
                // A failed capture leaves the last one: Rewrites on show may still need it.
                let captured = reader.capture(limit).map(|(kept, mut info)| {
                    captures += 1;
                    info.id = captures;
                    target = Some((captures, kept));
                    info
                });
                let _ = reply.send(captured);
            }
            Ok(Msg::Apply { id, text, insert, deadline, reply }) => {
                let done = match &target {
                    _ if Instant::now() > deadline => Err("The app didn't answer in time.".into()),
                    Some((n, t)) if *n == id => reader.apply(t, insert, &text),
                    _ => Err("Charge again: the text to rewrite is gone.".into()),
                };
                if done.is_ok() {
                    target = None;
                }
                let _ = reply.send(done);
                due = Some((Instant::now() + SETTLE, true));
            }
            Ok(Msg::Text { limit, reply }) => {
                let text = reader.box_text(limit).map(|t| BoxText { app: t.app, text: t.text, offset: t.offset });
                let _ = reply.send(text);
            }
            Ok(Msg::Boxes { spans, reply }) => {
                // Taken before the measuring, as on Windows: a scroll still running then leaves a changed view.
                let view = reader.box_view();
                let placed = reader.mark_rects(&spans).and_then(|found| {
                    // The overlay covers the box's display, which no read may have placed it on yet.
                    let origin = found.frame.origin;
                    overlay.place(field::ScreenRect {
                        left: origin.x,
                        top: origin.y,
                        height: found.frame.size.height,
                    })?;
                    let frame = overlay.css(found.frame)?;
                    let css = |rects: Vec<_>| rects.into_iter().filter_map(|r| overlay.css(r)).collect::<Vec<_>>();
                    let pid = reader.focused_pid();
                    shown = view;
                    boxed = pid.and_then(|pid| Some((covers::window_of(pid, &found.frame)?, pid, found.frame)));
                    let covers = boxed
                        .and_then(|(id, pid, frame)| covers::covers(id, pid, &frame, |p| reader.pid_at(p)))
                        .map(css)
                        .unwrap_or_default();
                    let boxes = found.boxes.into_iter().map(|b| b.map(css)).collect();
                    Some(Placed { frame, boxes, covers, more: false, view: 0 })
                });
                let _ = reply.send(placed);
            }
            Ok(Msg::Covers { reply }) => {
                // A window that couldn't be found among those on screen hides nothing.
                let found = match boxed {
                    Some((id, pid, frame)) => covers::covers(id, pid, &frame, |p| reader.pid_at(p)).or_else(|| {
                        // Full screen can give the box a new window: find it again before calling it gone.
                        let again = covers::window_of(pid, &frame).filter(|&other| other != id)?;
                        boxed = Some((again, pid, frame));
                        covers::covers(again, pid, &frame, |p| reader.pid_at(p))
                    }),
                    None => Some(Vec::new()),
                };
                let _ = reply.send(found.map(|rects| rects.into_iter().filter_map(|r| overlay.css(r)).collect()));
            }
            Err(RecvTimeoutError::Timeout) => match due.take() {
                Some((_, again)) => {
                    emit(read(&mut overlay), &mut last);
                    // The tap hears a key before the app handles it, so the first
                    // read can miss the last key; a second one catches it.
                    if again {
                        due = Some((Instant::now() + CONFIRM, false));
                    }
                }
                None => {
                    next_idle = Instant::now() + IDLE;
                    idle = idle.wrapping_add(1);
                    let now = reader.focused_pid();
                    if now != focused
                        || (last.is_some() && idle.is_multiple_of(BOX_EVERY))
                        || idle.is_multiple_of(NO_BOX_EVERY)
                    {
                        focused = now;
                        emit(read(&mut overlay), &mut last);
                    }
                    // The box moved, resized, scrolled or went full screen with nothing heard
                    // (a scrollbar drag, paging by keys): the webview hides the Marks and
                    // places them again, as after a heard scroll.
                    if let (Some(was), true) = (shown, last.is_some())
                        && let Some(view) = reader.box_view()
                        && view.moved_from(&was)
                    {
                        shown = Some(view);
                        let _ = app.emit_to("island", "moving", ());
                    }
                }
            },
            Err(RecvTimeoutError::Disconnected) => return,
        }
    }
}

/// Write `text` over the word around the caret (`around`: the UTF-16 units
/// before it and after it), only in the field the Candidate was offered for
/// (`seq`) and only while nothing has moved on.
fn replace(
    reader: &Reader,
    seq: u64,
    (before, after): (usize, usize),
    expect: &str,
    text: &str,
    paste: bool,
    deadline: Instant,
) -> Result<(), String> {
    let moved_on = || Err("The text changed. Try again.".to_string());
    if keys::current_field() != seq {
        return moved_on();
    }
    let late = || Err("The app didn't answer in time.".to_string());
    // The Island has given up on the pick already: nothing is selected for the next key to replace.
    if Instant::now() > deadline {
        return late();
    }
    let app = reader.focused_pid();
    if !reader.select_around_caret(before, after, expect, text)? {
        return Ok(());
    }
    std::thread::sleep(Duration::from_millis(10));
    // Checked again right before typing (and before Command+V, after setting
    // the pasteboard): focus may have moved while the app selected.
    let still = || keys::current_field() == seq && reader.focused_pid() == app;
    if !still() {
        return moved_on();
    }
    if Instant::now() > deadline {
        // The word stays as it was, with the caret where it was, not selected for the next key to replace.
        reader.unselect(after);
        return late();
    }
    let written = if paste { clipboard::paste(text, still, || reader.at_caret(text)) } else { input::type_text(text) };
    if written.is_err() && still() {
        reader.unselect(after);
    }
    written
}
