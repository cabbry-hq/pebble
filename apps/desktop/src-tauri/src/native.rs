//! What the Island asks of the platform, the same on every OS: Windows (`win`)
//! and macOS (`mac`) each answer it; elsewhere the app starts and does nothing.

use serde::{Deserialize, Serialize};

/// Which keys the keyboard hook keeps from the app (see `src/native.ts`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum KeyLevel {
    None,
    Offering,
    Picking,
    Rewrites,
    Escape,
    Selected,
}

/// The key that Charges (`ChargeKey` in the shared settings).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
pub enum ChargeKey {
    Alt,
    AltRight,
    Control,
}

/// The Charge key went down alone, came up alone, or something else happened meanwhile.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ChargeEvent {
    Down,
    Up,
    Cancel,
}

/// What a Rewrite would replace: the selection, or else the whole box (`NativeTarget` in `src/native.ts`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TargetInfo {
    /// This capture's number, which `apply_rewrite` quotes back.
    pub id: u64,
    /// Up to the limit asked for and one character more, so the webview can tell it's too long.
    pub text: String,
    /// No selection: the whole box.
    pub whole: bool,
    /// The character before the caret, so an inserted Rewrite can keep a gap from it.
    pub before_caret: String,
}

/// Where the Island points: the word before the caret, in the overlay's CSS pixels.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Anchor {
    pub left: f64,
    pub top: f64,
    pub height: f64,
}

/// The focused text box, as the Island hears it (`NativeField` in `src/native.ts`).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Field {
    pub app: String,
    /// The app's name as people know it ("Notepad").
    #[serde(rename = "appName")]
    pub app_name: String,
    /// The window's title, which tells the model what's being written.
    pub title: String,
    pub before: String,
    pub after: String,
    /// The word before the caret, which Candidates point at.
    pub anchor: Option<Anchor>,
    /// The caret, or near it, which a Charge points at.
    pub caret: Option<Anchor>,
    /// Where the caret is in the box, in UTF-16 units, and how long the box's
    /// text is, where the app says: Marks follow the text with them.
    pub offset: Option<usize>,
    pub length: Option<usize>,
}

/// A field and its number, which the webview quotes back when it raises the key level.
#[derive(Debug, Clone, Serialize)]
pub struct FieldEvent {
    pub seq: u64,
    pub field: Option<Field>,
    /// Linux: the box, while what it last said of its text is out of date (as
    /// after Ctrl+A, which GTK doesn't report). No Candidates, but a Charge can
    /// start there.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stale: Option<Field>,
}

/// A key kept from the app while the Island offered something (`IslandKey` in `src/native.ts`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "key", rename_all = "lowercase")]
pub enum IslandKey {
    Tab {
        shift: bool,
    },
    Digit {
        digit: u8,
    },
    Enter,
    Space,
    Esc,
    Left,
    Right,
    Up,
    Down,
    /// A character typed over Rewrites: it starts an Instruction.
    Text {
        text: String,
    },
}

#[cfg(windows)]
use crate::win as os;

#[cfg(target_os = "macos")]
use crate::mac as os;

#[cfg(target_os = "linux")]
use crate::linux as os;

#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
pub use os::start;

#[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
pub fn start(_app: tauri::AppHandle, _island: tauri::WebviewWindow) -> tauri::Result<()> {
    Ok(())
}

/// What the Island shows for field `seq`: which keys to keep, how many
/// Candidates the digits pick from, and whether the overlay is needed at all.
#[tauri::command]
pub fn set_island(window: tauri::WebviewWindow, level: KeyLevel, count: u8, seq: u64, visible: bool) {
    #[cfg(windows)]
    let was = crate::keys::level();
    crate::keys::raise(level, count, seq);
    #[cfg(windows)]
    if was == crate::keys::NONE && crate::keys::level() != crate::keys::NONE {
        os::hook::come_first();
    }
    #[cfg(target_os = "linux")]
    {
        os::set_island(level, count, seq);
        os::show(&window, visible);
    }
    #[cfg(target_os = "macos")]
    os::overlay::show(&window, visible);
    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    let _ = if visible { window.show() } else { window.hide() };
}

/// Give the app a key the hook kept but the Island had no use for after all.
#[tauri::command]
pub fn pass_key(key: IslandKey) {
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    os::pass_key(&key);
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    let _ = key;
}

/// Replace the `delete_before` characters before the caret and the `delete_after` after it,
/// which together must read `expect`, with `text`, in field `seq`: the one the Candidate was
/// offered for. `paste` goes through the clipboard (a Snippet, which may span lines); otherwise
/// it's typed.
#[tauri::command]
pub async fn replace_before_caret(
    seq: u64,
    delete_before: usize,
    delete_after: usize,
    expect: String,
    text: String,
    paste: bool,
) -> Result<(), String> {
    #[cfg(any(windows, target_os = "macos"))]
    {
        blocking(move || os::replace_before_caret(seq, delete_before, delete_after, expect, text, paste)).await
    }
    #[cfg(target_os = "linux")]
    {
        let _ = paste;
        blocking(move || os::replace_before_caret(seq, delete_before, delete_after, expect, text)).await
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    {
        let _ = (seq, delete_before, delete_after, expect, text, paste);
        Err(ELSEWHERE.into())
    }
}

/// Which key Charges; none turns Charging off (Rewrites off, or Pebble paused). Not in the `off` apps.
#[tauri::command]
pub fn set_charge_key(key: Option<ChargeKey>, off: Vec<String>) {
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    os::set_charge_key(key, off);
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    let _ = (key, off);
}

/// Remember what a Rewrite would replace in the focused box, up to `limit` characters (and one more).
/// Fails, saying which step did, when there's no text box or the app won't say what's in it.
#[tauri::command]
pub async fn capture_target(limit: i32) -> Result<TargetInfo, String> {
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    {
        blocking(move || os::capture_target(limit)).await
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    {
        let _ = limit;
        Err(ELSEWHERE.into())
    }
}

/// Write a Rewrite over target `id`, the one captured last, or (`insert`) at the caret.
/// Fails with "changed" when replacing and the text is no longer what was captured.
#[tauri::command]
pub async fn apply_rewrite(id: u64, text: String, insert: bool) -> Result<(), String> {
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    {
        blocking(move || os::apply_rewrite(id, text, insert)).await
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    {
        let _ = (id, text, insert);
        Err(ELSEWHERE.into())
    }
}

/// Put `text` on the clipboard, kept out of the clipboard's history.
#[tauri::command]
pub async fn copy_text(text: String) -> Result<(), String> {
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    {
        blocking(move || os::copy_text(&text)).await
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    {
        let _ = text;
        Err(ELSEWHERE.into())
    }
}

/// Bring the Island forward to take typing (the Composer), remembering the window it came from.
#[tauri::command]
pub fn focus_island(window: tauri::WebviewWindow) -> Result<(), String> {
    #[cfg(any(windows, target_os = "macos"))]
    {
        os::focus::take(&window)
    }
    #[cfg(target_os = "linux")]
    {
        let _ = window;
        os::focus_island()
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    {
        let _ = window;
        Err(ELSEWHERE.into())
    }
}

/// A Composer is opening (the Charge key's tap): keys are kept for it until `composer_ready`.
#[tauri::command]
pub fn compose_start() {
    crate::compose::start();
    #[cfg(target_os = "linux")]
    os::compose_start();
}

/// The Composer has the keyboard: the text typed while it opened, for its Instruction.
#[tauri::command]
pub fn composer_ready() -> String {
    #[cfg(target_os = "linux")]
    {
        crate::compose::finish();
        os::composer_ready()
    }
    #[cfg(not(target_os = "linux"))]
    crate::compose::finish()
}

/// The Composer isn't opening after all: what was typed meanwhile goes to the app, as typed.
#[tauri::command]
pub fn compose_cancel() {
    let text = crate::compose::finish();
    #[cfg(target_os = "linux")]
    os::compose_cancel();
    #[cfg(any(windows, target_os = "macos"))]
    if !text.is_empty() {
        let _ = os::input::type_text(&text);
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    let _ = text;
}

/// Give the keyboard back: to the window the Composer came from (`back`), or to whatever has it now.
#[tauri::command]
pub fn release_island(window: tauri::WebviewWindow, back: bool) {
    // Whatever was kept for a Composer that closed before it had the keyboard is let go.
    crate::compose::finish();
    #[cfg(any(windows, target_os = "macos"))]
    os::focus::give_back(&window, back);
    #[cfg(target_os = "linux")]
    {
        let _ = window;
        os::release_island(back);
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    let _ = (window, back);
}

/// Open a web link (a sign-in page, Discord) in the writer's browser. On Linux
/// the browser starts without an AppImage's libraries (`linux::host`).
#[tauri::command]
pub fn open_link(app: tauri::AppHandle, url: String) -> Result<(), String> {
    if !["https://", "mailto:"].iter().any(|s| url.starts_with(s)) || url.chars().any(char::is_control) {
        return Err("Pebble opens only web links.".into());
    }
    #[cfg(target_os = "linux")]
    {
        let _ = app;
        crate::linux::host::open(&url)
    }
    #[cfg(not(target_os = "linux"))]
    {
        use tauri_plugin_opener::OpenerExt;
        app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
    }
}

/// Whether macOS lets Pebble read and write other apps' text (Accessibility);
/// with `open`, System Settings opens where the writer allows it. On Linux,
/// whether Pebble's GNOME extension or KDE input method is on; with `open`,
/// Pebble turns it on, or says why it can't. Always true elsewhere.
#[tauri::command]
pub fn accessibility(app: tauri::AppHandle, open: bool) -> Result<bool, String> {
    #[cfg(target_os = "linux")]
    {
        os::ready(&app, open)
    }
    #[cfg(not(target_os = "linux"))]
    let _ = app;
    #[cfg(target_os = "macos")]
    {
        if open {
            let pane = "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility";
            let _ = std::process::Command::new("open").arg(pane).spawn();
        }
        Ok(os::accessibility_allowed())
    }
    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    {
        let _ = open;
        Ok(true)
    }
}

/// Whether Pebble starts when the writer signs in.
#[tauri::command]
pub fn start_at_login() -> bool {
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    {
        os::startup::enabled()
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    false
}

#[tauri::command]
pub fn set_start_at_login(on: bool) -> Result<(), String> {
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    {
        os::startup::set(on)
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    {
        let _ = on;
        Err(ELSEWHERE.into())
    }
}

#[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
const ELSEWHERE: &str = "Writing back works on Windows and macOS only, so far.";

#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
pub(crate) async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())?
}
