//! Windows: the hooks say when something was typed or clicked, UI Automation
//! reads the focused box, and the Island hears about it on the "field" event.

pub mod hook;
mod input;
mod overlay;
mod safearray;
mod uia;

use std::sync::OnceLock;
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, WebviewWindow};
use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

use crate::native::{Field, FieldEvent, IslandKey};

pub enum Msg {
    /// A key or click went to the app: the text or the caret may have changed.
    Typed,
    /// Replace the characters before the caret, unless `deadline` has passed; answer on `reply`.
    Replace {
        seq: u64,
        delete_before: usize,
        expect: String,
        text: String,
        deadline: Instant,
        reply: Sender<Result<(), String>>,
    },
}

static EVENTS: OnceLock<Sender<Msg>> = OnceLock::new();

/// How long typing settles before the box is read again.
const SETTLE: Duration = Duration::from_millis(35);
/// How long after that the box is read once more.
const CONFIRM: Duration = Duration::from_millis(120);
/// How often focus is checked when nothing is typed (an app switch from the taskbar).
const IDLE: Duration = Duration::from_millis(250);
/// How long a write-back may wait for the watcher before it's called off.
const REPLACE_WAIT: Duration = Duration::from_secs(2);

pub fn start(app: AppHandle, island: WebviewWindow) -> tauri::Result<()> {
    let overlay = overlay::Overlay::new(island)?;
    let (tx, rx) = channel();
    let (keys_tx, keys_rx) = channel::<IslandKey>();
    let _ = EVENTS.set(tx.clone());
    hook::start(tx, keys_tx);
    // Kept keys go straight to the Island, never behind a slow read of the box.
    let keys_app = app.clone();
    std::thread::Builder::new().name("pebble-keys".into()).spawn(move || {
        for key in keys_rx {
            let _ = keys_app.emit_to("island", "island-key", key);
        }
    })?;
    std::thread::Builder::new().name("pebble-watch".into()).spawn(move || watch(app, overlay, rx))?;
    Ok(())
}

/// Called from a command's blocking task: the watcher thread owns UI Automation.
pub fn replace_before_caret(seq: u64, delete_before: usize, expect: String, text: String) -> Result<(), String> {
    let (reply, answer) = channel();
    let deadline = Instant::now() + REPLACE_WAIT;
    let events = EVENTS.get().ok_or("Pebble isn't watching the keyboard.")?;
    events
        .send(Msg::Replace { seq, delete_before, expect, text, deadline, reply })
        .map_err(|_| "Pebble stopped watching the keyboard.")?;
    // A little past the deadline: the watcher answers for a write-back it has started.
    answer
        .recv_timeout(REPLACE_WAIT + Duration::from_millis(500))
        .map_err(|_| "The app didn't answer in time.".to_string())?
}

pub fn pass_key(key: &IslandKey) {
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
        if field == *last {
            hook::same_field();
        } else {
            let seq = hook::new_field();
            let _ = app.emit_to("island", "field", FieldEvent { seq, field: field.clone() });
            *last = field;
        }
    };
    let read = |overlay: &mut overlay::Overlay| -> Option<Field> {
        let snap = uia.read()?;
        let anchor = snap.word.and_then(|w| overlay.place(w));
        Some(Field { app: snap.app, before: snap.before, after: snap.after, anchor })
    };
    // When to read the box next, and whether to read it once more after that.
    let mut due: Option<(Instant, bool)> = None;
    loop {
        let wait = due.map_or(IDLE, |(at, _)| at.saturating_duration_since(Instant::now()));
        match rx.recv_timeout(wait) {
            // Each key pushes the read back, so a burst of keys is read once.
            Ok(Msg::Typed) => due = Some((Instant::now() + SETTLE, true)),
            Ok(Msg::Replace { seq, delete_before, expect, text, deadline, reply }) => {
                let _ = reply.send(replace(&uia, seq, delete_before, &expect, &text, deadline));
                // Pebble's own typing passes the hook unseen, so a write-back reads the box itself.
                due = Some((Instant::now() + SETTLE, true));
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

/// Write `text` over the word before the caret, only in the field the
/// Candidate was offered for (`seq`) and only while nothing has moved on.
fn replace(uia: &uia::Uia, seq: u64, count: usize, expect: &str, text: &str, deadline: Instant) -> Result<(), String> {
    let moved_on = || Err("The text changed. Try again.".to_string());
    if hook::current_field() != seq {
        return moved_on();
    }
    let window = unsafe { GetForegroundWindow() };
    uia.select_before_caret(count, expect)?;
    std::thread::sleep(Duration::from_millis(10));
    // Checked again right before typing: focus may have moved while the app selected.
    if hook::current_field() != seq || unsafe { GetForegroundWindow() } != window {
        return moved_on();
    }
    if Instant::now() > deadline {
        return Err("The app didn't answer in time.".into());
    }
    input::type_text(text)
}
