//! Linux on Wayland: an app there may neither watch the keyboard nor place
//! its own windows. On GNOME, Pebble's GNOME Shell extension
//! (`apps/gnome-extension`) does what the Windows hook and the macOS tap do: it
//! reads the focused box through GNOME's input method, keeps the keys the
//! Island asks for (deciding at once, by the rules in `keys.rs` ported to it),
//! writes picks and Rewrites back, and puts the Island's window over the
//! caret's monitor. On KDE Plasma, Pebble's own program does the same as
//! KWin's input method (`kde`), and the Island's window is a layer over every
//! window (`layer`). This side turns what either tells into the Island's
//! events and passes the Island's requests on (`link`), the same for both.
//!
//! Marks need the box's whole text and where each word sits on screen, which
//! the input method doesn't say: `marks` asks the box through accessibility.

mod anchors;
mod atspi;
mod clip;
mod doc;
pub mod electron;
pub mod gnome;
pub mod gpu;
pub mod host;
pub mod kde;
mod layer;
mod link;
mod marks;
pub mod panel;
mod plasma;
mod pointer;
pub mod startup;

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

use serde::Deserialize;
use tauri::{AppHandle, Emitter, LogicalSize, WebviewWindow};

pub use anchors::mark_moved;
pub use marks::{box_text, mark_boxes, mark_covers, mark_watch};
pub use pointer::region as island_region;

use crate::native::{Anchor, ChargeKey, Field, FieldEvent, IslandKey, KeyLevel, TargetInfo};

/// Characters either side of the caret the Island hears (`NativeField` in `src/native.ts`).
const BEFORE: usize = 64;
const AFTER: usize = 16;
const MOVED_ON: &str = "The text changed. Try again.";

/// The number of the box the Island heard about last: a pick is written only into that one.
static FIELD: AtomicU64 = AtomicU64::new(0);

/// Whether Pebble can work here (its GNOME extension or its KDE input method
/// is answering); with `turn_on`, Pebble turns it on first.
pub fn ready(app: &AppHandle, turn_on: bool) -> Result<bool, String> {
    if layer::kde() {
        plasma::ready(turn_on)
    } else if gnome::here() {
        gnome::ready(app, turn_on)
    } else {
        Err("Pebble on Linux works on GNOME and on KDE Plasma, and this desktop is neither.".into())
    }
}

/// Which Linux desktop this is, for the pages' wording: "kde" or "gnome".
pub fn desktop() -> &'static str {
    if layer::kde() { "kde" } else { "gnome" }
}

pub fn start(app: AppHandle, island: WebviewWindow) -> tauri::Result<()> {
    marks::init(app.clone());
    if !layer::kde() {
        let app = app.clone();
        std::thread::spawn(move || gnome::refresh(&app));
    }
    layer::init(&island);
    pointer::init(&island);
    let held = island.clone();
    link::on_hold(move || show(&held, WANTED.load(Ordering::Relaxed)));
    let heard = Island { app, window: island, monitor: Mutex::new(None) };
    if let Err(e) = link::start(heard) {
        eprintln!("Pebble: no session bus, so nothing to work with: {e}");
    }
    Ok(())
}

/// The box as the extension tells it (`readField` in `field.js`).
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Shown {
    app: String,
    app_name: String,
    title: String,
    text: String,
    /// The caret and the selection's other end in `text`, in UTF-16 units.
    cursor: usize,
    caret: Option<Caret>,
    /// Where the word before the caret starts.
    word: Option<Caret>,
    /// The box on the accessibility bus, where the app says.
    access: Option<Access>,
    monitor: Option<Monitor>,
}

#[derive(Deserialize, Clone)]
struct Caret {
    left: f64,
    top: f64,
    height: f64,
}

#[derive(Deserialize)]
struct Access {
    pid: u32,
    path: String,
}

#[derive(Deserialize, PartialEq)]
struct Monitor {
    /// Where the Island's window starts on the screen (KDE places it by this).
    #[serde(default)]
    x: f64,
    #[serde(default)]
    y: f64,
    width: f64,
    height: f64,
}

#[derive(Deserialize)]
struct Told {
    seq: u64,
    field: Option<Shown>,
    /// The box, while its text is out of date (`FieldEvent::stale`).
    #[serde(default)]
    stale: Option<Shown>,
}

/// The Island's side of the line: what the extension tells, as the Island's events.
struct Island {
    app: AppHandle,
    window: WebviewWindow,
    /// The size of the monitor the Island's window covers now.
    monitor: Mutex<Option<(f64, f64)>>,
}

impl Island {
    fn field(&self, told: Shown) -> Field {
        if let Some(monitor) = &told.monitor {
            self.cover(monitor);
        }
        let (before, after) = split(&told.text, told.cursor);
        let whole = told.access.as_ref().and_then(|a| marks::caret_in_box(a.pid, &a.path, (&told.text, told.cursor)));
        let at = |c: Caret| Anchor { left: c.left, top: c.top, height: c.height };
        Field {
            app: told.app,
            app_name: told.app_name,
            title: told.title,
            before,
            after,
            anchor: told.word.or(told.caret.clone()).map(at),
            caret: told.caret.map(at),
            offset: whole.map(|w| w.0),
            length: whole.map(|w| w.1),
        }
    }

    /// Size the window to the caret's monitor; the extension moves it there.
    /// On KDE the window is a layer the compositor sizes to the screen it's put on.
    fn cover(&self, monitor: &Monitor) {
        if layer::on() {
            layer::cover(monitor.x, monitor.y);
            return;
        }
        let size = (monitor.width, monitor.height);
        let Ok(mut now) = self.monitor.lock() else { return };
        if *now != Some(size) {
            // The webview hears the new size as a `resize` and places the Island again.
            *now = Some(size);
            let _ = self.window.set_size(LogicalSize::new(size.0, size.1));
        }
    }
}

impl link::Heard for Island {
    fn field(&self, json: &str) {
        let Ok(told) = serde_json::from_str::<Told>(json) else {
            eprintln!("Pebble: a box the desktop told couldn't be read");
            return;
        };
        FIELD.store(told.seq, Ordering::SeqCst);
        let field = told.field.map(|f| Island::field(self, f));
        let stale = told.stale.map(|f| Island::field(self, f));
        let _ = self.app.emit_to("island", "field", FieldEvent { seq: told.seq, field, stale });
    }

    fn kept(&self, json: &str) {
        if let Ok(key) = serde_json::from_str::<IslandKey>(json) {
            let _ = self.app.emit_to("island", "island-key", key);
        }
    }

    fn charge(&self, event: &str) {
        if matches!(event, "down" | "up" | "cancel") {
            let _ = self.app.emit_to("island", "charge", event);
        }
    }
}

/// Up to `BEFORE` characters before `cursor` (UTF-16 units into `text`) and `AFTER` after it.
fn split(text: &str, cursor: usize) -> (String, String) {
    let mut units = 0;
    let at = text
        .char_indices()
        .find(|(_, c)| {
            let reached = units >= cursor;
            units += c.len_utf16();
            reached
        })
        .map_or(text.len(), |(i, _)| i);
    let (before, after) = text.split_at(at);
    let skip = before.chars().count().saturating_sub(BEFORE);
    (before.chars().skip(skip).collect(), after.chars().take(AFTER).collect())
}

fn level_name(level: KeyLevel) -> &'static str {
    match level {
        KeyLevel::None => "none",
        KeyLevel::Offering => "offering",
        KeyLevel::Picking => "picking",
        KeyLevel::Rewrites => "rewrites",
        KeyLevel::Escape => "escape",
        KeyLevel::Selected => "selected",
    }
}

/// Show the Island's window or hide it. The pointer goes through it (see `pointer`).
pub fn show(window: &WebviewWindow, visible: bool) {
    WANTED.store(visible, Ordering::Relaxed);
    if link::holds_island() {
        // Mapped once and kept: the extension shows and hides the window itself, as mapping it again
        // would make a new window, in the screen's corner, which before GNOME 49 takes the keyboard.
        if !SHOWN.swap(true, Ordering::Relaxed) {
            let _ = window.show();
            // An older extension dropped the move asked for before the window was there: a Hello
            // once it's mapped makes it read the box anew, and move it.
            std::thread::spawn(|| (std::thread::sleep(std::time::Duration::from_millis(500)), link::hello_again()));
        }
        link::tell(move |shell| shell.show_island(visible));
        return;
    }
    let was = SHOWN.swap(visible, Ordering::Relaxed);
    if visible {
        let _ = window.show();
        // KDE's layer: Marks placed while it was hidden were measured against a window of no
        // size and left out, so the webview places them again, as after a scroll.
        if !was {
            let _ = window.emit_to(window.label(), "moving", ());
        }
    } else {
        let _ = window.hide();
    }
}

/// Whether the Island's window is mapped.
static SHOWN: AtomicBool = AtomicBool::new(false);
/// Whether the Island asked to be shown last: said again to an extension that comes back.
static WANTED: AtomicBool = AtomicBool::new(false);

/// What the Island shows for box `seq`; the extension holds it to that box.
pub fn set_island(level: KeyLevel, count: u8, seq: u64) {
    let level = level_name(level);
    link::tell(move |shell| shell.set_level(level, count, seq));
}

pub fn pass_key(key: &IslandKey) {
    if let Ok(json) = serde_json::to_string(key) {
        link::tell(move |shell| shell.pass_key(&json));
    }
}

/// An error string from the extension: empty when the write went through.
fn written(error: String) -> Result<(), String> {
    if error.is_empty() { Ok(()) } else { Err(error) }
}

/// Write `text` over the text around the caret, in box `seq` only. A Snippet
/// spanning lines is committed whole, as typed text is.
pub fn replace_before_caret(
    seq: u64,
    delete_before: usize,
    delete_after: usize,
    expect: String,
    text: String,
) -> Result<(), String> {
    if FIELD.load(Ordering::SeqCst) != seq {
        return Err(MOVED_ON.into());
    }
    let edit = serde_json::json!({ "before": delete_before, "after": delete_after, "expect": expect, "text": text });
    written(link::ask(move |shell| shell.replace(&edit.to_string()))?)
}

pub fn set_charge_key(key: Option<ChargeKey>, off: Vec<String>) {
    let name = match key {
        None => "",
        Some(ChargeKey::Alt) => "Alt",
        Some(ChargeKey::AltRight) => "AltRight",
        Some(ChargeKey::Control) => "Control",
    };
    link::set_charge(name, off);
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Captured {
    #[serde(default)]
    error: Option<String>,
    #[serde(default)]
    id: u64,
    #[serde(default)]
    text: String,
    #[serde(default)]
    whole: bool,
    #[serde(default)]
    before_caret: String,
}

pub fn capture_target(limit: i32) -> Result<TargetInfo, String> {
    let json = link::ask(move |shell| shell.capture(limit))?;
    let captured: Captured = serde_json::from_str(&json).map_err(|e| e.to_string())?;
    if let Some(error) = captured.error {
        return Err(error);
    }
    Ok(TargetInfo { id: captured.id, text: captured.text, whole: captured.whole, before_caret: captured.before_caret })
}

pub fn apply_rewrite(id: u64, text: String, insert: bool) -> Result<(), String> {
    written(link::ask(move |shell| shell.apply(id, &text, insert))?)
}

pub fn copy_text(text: &str) -> Result<(), String> {
    let text = text.to_string();
    link::ask(move |shell| shell.copy(&text))
}

pub fn focus_island() -> Result<(), String> {
    pointer::take(true);
    if layer::on() {
        layer::keyboard(true);
        return Ok(());
    }
    if link::ask(|shell| shell.focus_island())? {
        Ok(())
    } else {
        pointer::take(false);
        Err("The Island's window isn't there.".into())
    }
}

pub fn compose_start() {
    link::tell(|shell| shell.start_compose());
}

/// The Composer has the keyboard: the text typed while it opened.
pub fn composer_ready() -> String {
    link::ask(|shell| shell.finish_compose()).unwrap_or_default()
}

/// The Composer isn't opening after all: what was typed meanwhile goes to the app.
pub fn compose_cancel() {
    link::tell(|shell| {
        let text = shell.finish_compose()?;
        if !text.is_empty() {
            shell.type_text(&text)?;
        }
        Ok(())
    });
}

pub fn release_island(back: bool) {
    pointer::take(false);
    layer::keyboard(false);
    link::tell(move |shell| {
        shell.finish_compose()?;
        shell.release_island(back)
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_at_the_caret_in_utf16_units() {
        assert_eq!(split("hello world", 5), ("hello".into(), " world".into()));
        // The emoji is two UTF-16 units.
        assert_eq!(split("a😀b", 3), ("a😀".into(), "b".into()));
        assert_eq!(split("abc", 3), ("abc".into(), "".into()));
        let long = "x".repeat(100);
        assert_eq!(split(&long, 100).0.len(), BEFORE);
    }
}
