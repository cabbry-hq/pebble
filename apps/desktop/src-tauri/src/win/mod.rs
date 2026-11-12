//! Windows: a keyboard hook says when something was typed, UI Automation
//! reads the focused box, and the Island hears about it on the "field" event.

pub mod hook;
mod input;
mod overlay;
mod uia;

use std::sync::OnceLock;
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, WebviewWindow};
use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

use crate::native::{Field, IslandKey};

pub enum Msg {
    /// A key went to the app: the text may have changed.
    Typed,
    /// A key the hook kept for the Island.
    Key(IslandKey),
    /// Replace the characters before the caret; answer on `reply`.
    Replace {
        delete_before: usize,
        expect: String,
        text: String,
        reply: Sender<Result<(), String>>,
    },
}

static EVENTS: OnceLock<Sender<Msg>> = OnceLock::new();

/// How long typing settles before the box is read again.
const SETTLE: Duration = Duration::from_millis(35);
/// How long after that the box is read once more.
const CONFIRM: Duration = Duration::from_millis(120);
/// How often focus is checked when nothing is typed (a click elsewhere, an app switch).
const IDLE: Duration = Duration::from_millis(250);

pub fn start(app: AppHandle, island: WebviewWindow) -> tauri::Result<()> {
    let overlay = overlay::Overlay::new(island)?;
    let (tx, rx) = channel();
    let _ = EVENTS.set(tx.clone());
    hook::start(tx);
    std::thread::Builder::new()
        .name("pebble-watch".into())
        .spawn(move || watch(app, overlay, rx))?;
    Ok(())
}

/// Called from a command's blocking task: the watcher thread owns UI Automation.
pub fn replace_before_caret(
    delete_before: usize,
    expect: String,
    text: String,
) -> Result<(), String> {
    let (reply, answer) = channel();
    let events = EVENTS.get().ok_or("Pebble isn't watching the keyboard.")?;
    events
        .send(Msg::Replace {
            delete_before,
            expect,
            text,
            reply,
        })
        .map_err(|_| "Pebble stopped watching the keyboard.")?;
    answer
        .recv_timeout(Duration::from_secs(2))
        .map_err(|_| "The app didn't answer in time.".to_string())?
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
    let emit = |field: Option<Field>, last: &mut Option<Field>| {
        if field != *last {
            let _ = app.emit_to("island", "field", &field);
            *last = field;
        }
    };
    let read = |overlay: &mut overlay::Overlay| -> Option<Field> {
        let snap = uia.read()?;
        let anchor = snap.word.and_then(|w| overlay.place(w));
        Some(Field {
            app: snap.app,
            before: snap.before,
            after: snap.after,
            anchor,
        })
    };
    // When to read the box next, and whether to read it once more after that.
    let mut due: Option<(Instant, bool)> = None;
    loop {
        let wait = due.map_or(IDLE, |(at, _)| at.saturating_duration_since(Instant::now()));
        match rx.recv_timeout(wait) {
            // Each key pushes the read back, so a burst of keys is read once.
            Ok(Msg::Typed) => due = Some((Instant::now() + SETTLE, true)),
            Ok(other) => {
                // Pebble's own typing passes the hook unseen, so a write-back reads the box itself.
                if handle(&app, &uia, other) {
                    due = Some((Instant::now() + SETTLE, true));
                }
            }
            Err(RecvTimeoutError::Timeout) => match due.take() {
                Some((_, again)) => {
                    emit(read(&mut overlay), &mut last);
                    // The hook hears a key before the app handles it, so the first
                    // read can miss the last key; a second one catches it.
                    if again {
                        due = Some((Instant::now() + CONFIRM, false));
                    }
                }
                None => {
                    let now = unsafe { GetForegroundWindow() };
                    if now != foreground {
                        foreground = now;
                        emit(read(&mut overlay), &mut last);
                    }
                }
            },
            Err(RecvTimeoutError::Disconnected) => return,
        }
    }
}

/// Act on `msg`; true when the box's text changed.
fn handle(app: &AppHandle, uia: &uia::Uia, msg: Msg) -> bool {
    match msg {
        Msg::Typed => false,
        Msg::Key(key) => {
            let _ = app.emit_to("island", "island-key", key);
            false
        }
        Msg::Replace {
            delete_before,
            expect,
            text,
            reply,
        } => {
            let result = uia
                .select_before_caret(delete_before, &expect)
                .and_then(|()| {
                    std::thread::sleep(Duration::from_millis(10));
                    input::type_text(&text)
                });
            let wrote = result.is_ok();
            let _ = reply.send(result);
            wrote
        }
    }
}
