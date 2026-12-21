//! Windows: the hooks say when something was typed or clicked, UI Automation
//! reads the focused box, and the Island hears about it on the "field" event.

mod app_name;
mod clipboard;
mod covers;
mod doc;
mod events;
pub mod focus;
mod home;
pub mod hook;
mod ia2;
mod ia2_web;
pub mod input;
mod marks;
mod overlay;
mod page;
mod ranges;
mod safearray;
pub mod startup;
mod target;
mod uia;
mod write;

use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, WebviewWindow};
use windows::Win32::Foundation::HWND;
use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

use self::marks::PixelRect;
use crate::keys::{self, Heard};
use crate::marks::{BoxText, Placed, Rect, Span};
use crate::native::{ChargeKey, Field, FieldEvent, TargetInfo};

pub enum Msg {
    /// A key or click went to the app: the text or the caret may have changed.
    Typed,
    /// The window in front began to move or resize.
    Moved,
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
    /// The focused box's text for Marks, up to `limit` UTF-16 units around the caret.
    Text { limit: usize, until: Instant, reply: Sender<Option<BoxText>> },
    /// Where Marks' spans sit in the focused box.
    Boxes { spans: Vec<Span>, until: Instant, reply: Sender<Option<Placed>> },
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
/// How often focus is checked when nothing is typed (an app switch from the
/// taskbar), and the box looked at for a move, a resize or a scroll no key or click caused.
const IDLE: Duration = Duration::from_millis(100);
/// A look at where the text sits that takes longer than this (the part in sight
/// of a long web box, as the new Outlook's) is spaced out by `VIEW_SPACING` times
/// its length, so Pebble's looks don't keep the app's accessibility busy and every
/// other read waiting behind them.
const SLOW_VIEW: Duration = Duration::from_millis(50);
const VIEW_SPACING: u32 = 4;
/// How often the focused box is read for a change no key made, at most.
const LENGTH_EVERY: Duration = Duration::from_secs(1);
/// How long a write-back may wait for the watcher before it's called off.
const REPLACE_WAIT: Duration = Duration::from_secs(2);
/// How long the Island waits for a read for Marks (the text, where they sit):
/// the new Outlook's long body takes seconds. One it gave up on isn't done.
const READ_WAIT: Duration = Duration::from_secs(5);

pub fn start(app: AppHandle, island: WebviewWindow) -> tauri::Result<()> {
    clipboard::set_owner(island.hwnd()?);
    let overlay = overlay::Overlay::new(island)?;
    let (tx, rx) = channel();
    let (heard_tx, heard_rx) = channel::<Heard>();
    let _ = EVENTS.set(tx.clone());
    hook::start(tx, heard_tx);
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

/// Ask the watcher thread, which owns UI Automation, and wait for its answer
/// a little past `REPLACE_WAIT`: it answers for work it has started.
fn ask<T>(msg: impl FnOnce(Sender<T>) -> Msg) -> Result<T, String> {
    ask_within(REPLACE_WAIT + Duration::from_millis(500), msg)
}

fn ask_within<T>(wait: Duration, msg: impl FnOnce(Sender<T>) -> Msg) -> Result<T, String> {
    let (reply, answer) = channel();
    let events = EVENTS.get().ok_or("Pebble isn't watching the keyboard.")?;
    events.send(msg(reply)).map_err(|_| "Pebble stopped watching the keyboard.")?;
    answer.recv_timeout(wait).map_err(|_| "The app didn't answer in time.".into())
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
    let msg = |reply| Msg::Replace { seq, delete_before, delete_after, expect, text, paste, deadline, reply };
    marks::first(|| ask(msg))?
}

pub fn box_text(limit: usize) -> Result<Option<BoxText>, String> {
    let until = Instant::now() + READ_WAIT;
    marks::first(|| ask_within(READ_WAIT, |reply| Msg::Text { limit, until, reply }))
}

pub fn mark_boxes(spans: Vec<Span>) -> Result<Option<Placed>, String> {
    let until = Instant::now() + READ_WAIT;
    marks::measure(|| ask_within(READ_WAIT, |reply| Msg::Boxes { spans, until, reply }))
}

pub fn mark_covers() -> Result<Option<Vec<Rect>>, String> {
    ask(|reply| Msg::Covers { reply })
}

pub fn capture_target(limit: i32) -> Result<TargetInfo, String> {
    ask(|reply| Msg::Capture { limit, reply })?
}

pub fn apply_rewrite(id: u64, text: String, insert: bool) -> Result<(), String> {
    let deadline = Instant::now() + REPLACE_WAIT;
    marks::first(|| ask(|reply| Msg::Apply { id, text, insert, deadline, reply }))?
}

/// The Charge key, and the apps it doesn't Charge in. Takes effect from the next read of the box.
pub fn set_charge_key(key: Option<ChargeKey>, off: Vec<String>) {
    keys::set_charge_key(key);
    if let Ok(mut apps) = OFF.lock() {
        *apps = off;
    }
}

pub fn copy_text(text: &str) -> Result<(), String> {
    clipboard::copy(text)
}

pub fn pass_key(key: &crate::native::IslandKey) {
    let _ = input::press(key);
}

fn watch(app: AppHandle, mut overlay: overlay::Overlay, rx: Receiver<Msg>) {
    let uia = match uia::Uia::new() {
        Ok(uia) => uia,
        Err(error) => {
            eprintln!("Pebble: UI Automation is unavailable: {error}");
            return;
        }
    };
    let mut last: Option<Field> = None;
    let mut foreground = unsafe { GetForegroundWindow() };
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
        let snap = uia.read()?;
        let anchor = snap.word.and_then(|w| overlay.place(w));
        let caret = snap.at.and_then(|w| overlay.place(w));
        Some(Field {
            app: snap.app,
            app_name: snap.app_name,
            title: app_name::window_title(),
            before: snap.before,
            after: snap.after,
            anchor,
            caret,
            offset: snap.offset,
            length: snap.length,
        })
    };
    // When to read the box next, and whether to read it once more after that.
    let mut due: Option<(Instant, bool)> = None;
    // A key's read goes before a read for Marks: until it, the Island's keys pass to the app.
    let key_first = |overlay: &mut overlay::Overlay, last: &mut Option<Field>, due: &mut Option<(Instant, bool)>| {
        if due.is_some() {
            emit(read(overlay), last);
            *due = Some((Instant::now() + CONFIRM, false));
        }
    };
    // What the last Charge would rewrite, and its number.
    let mut target: Option<(u64, target::Target)> = None;
    let mut captures = 0;
    // The window the Marks were last placed in, and where its box is, in physical pixels.
    let mut boxed: Option<(HWND, PixelRect)> = None;
    let mut page = page::Page::default();
    // Where the box's text sat when the Marks were placed, or after the last key.
    let mut shown: Option<marks::View> = None;
    // Where the text sat at the last measuring, and its number.
    let mut views: (Option<marks::View>, u64) = (None, 0);
    // The idle check keeps its own time: the webview's asks for covers mustn't put it off.
    let mut next_idle = Instant::now() + IDLE;
    // How long the last look at where the text sits took, and when the idle check may look again.
    let mut view_cost = Duration::ZERO;
    let mut next_view = Instant::now();
    let mut next_read = Instant::now();
    loop {
        let at = due.map_or(next_idle, |(at, _)| at);
        let wait = at.saturating_duration_since(Instant::now());
        match rx.recv_timeout(wait) {
            // Each key pushes the read back, so a burst of keys is read once.
            Ok(Msg::Typed) => due = Some((Instant::now() + SETTLE, true)),
            // Hide the Marks now; the idle check or a read places them again once it stops.
            Ok(Msg::Moved) => {
                if shown.is_some() && last.is_some() {
                    let _ = app.emit_to("island", "moving", ());
                }
            }
            Ok(Msg::Replace { seq, delete_before, delete_after, expect, text, paste, deadline, reply }) => {
                let around = (delete_before, delete_after);
                let written = write::replace(&uia, seq, around, &expect, &text, paste, deadline);
                if let Err(error) = &written {
                    eprintln!("Pebble: pick not written: {error}");
                }
                let _ = reply.send(written);
                // Pebble's own typing passes the hook unseen, so a write-back reads the box itself.
                due = Some((Instant::now() + SETTLE, true));
            }
            Ok(Msg::Capture { limit, reply }) => {
                // A failed capture leaves the last one: Rewrites on show may still need it.
                let captured = uia.capture(limit).map(|(kept, mut info)| {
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
                    Some((n, t)) if *n == id => uia.apply(t, insert, &text),
                    _ => Err("Charge again: the text to rewrite is gone.".into()),
                };
                if done.is_ok() {
                    target = None;
                }
                let _ = reply.send(done);
                due = Some((Instant::now() + SETTLE, true));
            }
            // Asked for so long ago the Island stopped waiting: reading now would only hold up what it asks next.
            Ok(Msg::Text { until, .. } | Msg::Boxes { until, .. }) if Instant::now() > until => {}
            Ok(Msg::Text { limit, reply, .. }) => {
                key_first(&mut overlay, &mut last, &mut due);
                let text = uia.box_text(limit).map(|t| BoxText { app: t.app, text: t.text, offset: t.offset });
                let _ = reply.send(text);
            }
            Ok(Msg::Boxes { spans, reply, .. }) => {
                key_first(&mut overlay, &mut last, &mut due);
                // Where the text sits comes with the Marks, taken before they're measured: a zoom
                // or a smooth scroll still running then leaves a view the idle check finds changed,
                // so the Marks are placed again where it stops rather than left where it was midway.
                let placed = uia.mark_rects(&spans).and_then(|found| {
                    // The overlay covers the box's monitor, which no read may have placed it on yet.
                    let PixelRect { left, top, height, .. } = found.frame;
                    overlay.place(uia::ScreenRect { left, top, height })?;
                    let frame = overlay.css(found.frame)?;
                    let css = |rects: Vec<_>| rects.into_iter().filter_map(|r| overlay.css(r)).collect::<Vec<_>>();
                    // The box has focus, so its window is the one in front, unless Snap
                    // Assist or the task switcher passes over it: then it's the one before.
                    let front = unsafe { GetForegroundWindow() };
                    let window = match boxed {
                        Some((before, _)) if uia::passing(front) => before,
                        _ => front,
                    };
                    boxed = Some((window, found.frame));
                    if found.view.is_none() || found.view != views.0 {
                        views = (found.view.clone(), views.1 + 1);
                    }
                    shown = found.view;
                    page.placed(&uia.automation, found.el.as_ref(), &found.frame);
                    let mut covers = covers::covers(window, &found.frame).unwrap_or_default();
                    covers.extend(page.covers(&uia.automation));
                    let covers = css(covers);
                    let boxes = found.boxes.into_iter().map(|b| b.map(css)).collect();
                    Some(Placed { frame, boxes, covers, more: found.more, view: views.1 })
                });
                let _ = reply.send(placed);
            }
            Ok(Msg::Covers { reply }) => {
                let found = match boxed {
                    Some((window, frame)) => covers::covers(window, &frame).map(|mut rects| {
                        rects.extend(page.covers(&uia.automation));
                        rects
                    }),
                    None => Some(Vec::new()),
                };
                let _ = reply.send(found.map(|rects| rects.into_iter().filter_map(|r| overlay.css(r)).collect()));
            }
            Err(RecvTimeoutError::Timeout) => match due.take() {
                Some((_, again)) => {
                    let length = last.as_ref().and_then(|f| f.length);
                    emit(read(&mut overlay), &mut last);
                    // An edit is the check's to place again. A key that only scrolled the
                    // text (Page Down, an arrow off the last line) moves it like a scroll:
                    // the app may still be scrolling, so the Marks hide until it settles.
                    // A slow look waits for the second read.
                    if let Some(was) = &shown
                        && (!again || view_cost < SLOW_VIEW)
                    {
                        let view = look(&uia, &mut view_cost, &mut next_view);
                        let edited = last.as_ref().and_then(|f| f.length) != length;
                        if !edited && view.as_ref().is_some_and(|v| v != was) {
                            let _ = app.emit_to("island", "moving", ());
                        }
                        shown = view;
                    }
                    // The hook hears a key before the app handles it, so the first
                    // read can miss the last key; a second one catches it.
                    if again {
                        due = Some((Instant::now() + CONFIRM, false));
                    }
                }
                None => {
                    next_idle = Instant::now() + IDLE;
                    let now = unsafe { GetForegroundWindow() };
                    if now != foreground {
                        foreground = now;
                        emit(read(&mut overlay), &mut last);
                    }
                    if let (Some(was), true) = (&shown, last.is_some())
                        && Instant::now() >= next_view
                        && let Some(view) = look(&uia, &mut view_cost, &mut next_view)
                        && view != *was
                    {
                        shown = Some(view);
                        let _ = app.emit_to("island", "moving", ());
                    }
                    // A change no key made, or that landed after its key's reads (a long paste, or a
                    // click in a long body, takes the new Outlook seconds; a menu's paste has no key):
                    // the box is read now and then, and told of if its length or the caret moved.
                    if last.is_some() && Instant::now() >= next_read {
                        let start = Instant::now();
                        let field = read(&mut overlay);
                        next_read = Instant::now() + LENGTH_EVERY.max(start.elapsed() * VIEW_SPACING);
                        if field.as_ref().map(|f| (f.length, f.offset)) != last.as_ref().map(|f| (f.length, f.offset)) {
                            emit(field, &mut last);
                        }
                    }
                }
            },
            Err(RecvTimeoutError::Disconnected) => return,
        }
    }
}

/// Where the focused box's text sits, noting how long that took to tell (`cost`)
/// and, when it was slow, when the idle check may look again (`next`).
fn look(uia: &uia::Uia, cost: &mut Duration, next: &mut Instant) -> Option<marks::View> {
    let start = Instant::now();
    let view = uia.box_view();
    *cost = start.elapsed();
    *next = Instant::now() + if *cost > SLOW_VIEW { *cost * VIEW_SPACING } else { Duration::ZERO };
    view
}
