//! What the Island asks of the platform, the same on every OS. Windows is
//! the only implementation so far; elsewhere the app starts and does nothing.

use serde::{Deserialize, Serialize};

/// Which keys the keyboard hook keeps from the app (see `src/native.ts`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum KeyLevel {
    None,
    Offering,
    Picking,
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
    pub before: String,
    pub after: String,
    pub anchor: Option<Anchor>,
}

/// A field and its number, which the webview quotes back when it raises the key level.
#[derive(Debug, Clone, Serialize)]
pub struct FieldEvent {
    pub seq: u64,
    pub field: Option<Field>,
}

/// A key kept from the app while the Island offered something (`IslandKey` in `src/native.ts`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "key", rename_all = "lowercase")]
pub enum IslandKey {
    Tab { shift: bool },
    Digit { digit: u8 },
    Enter,
    Space,
    Esc,
    Left,
    Right,
}

#[cfg(windows)]
pub use crate::win::start;

#[cfg(not(windows))]
pub fn start(_app: tauri::AppHandle, _island: tauri::WebviewWindow) -> tauri::Result<()> {
    Ok(())
}

/// What the Island shows for field `seq`: which keys to keep, how many
/// Candidates the digits pick from, and whether the overlay is needed at all.
#[tauri::command]
pub fn set_island(window: tauri::WebviewWindow, level: KeyLevel, count: u8, seq: u64, visible: bool) {
    #[cfg(windows)]
    crate::win::hook::raise(level, count, seq);
    #[cfg(not(windows))]
    let _ = (level, count, seq);
    let _ = if visible { window.show() } else { window.hide() };
}

/// Give the app a key the hook kept but the Island had no use for after all.
#[tauri::command]
pub fn pass_key(key: IslandKey) {
    #[cfg(windows)]
    crate::win::pass_key(&key);
    #[cfg(not(windows))]
    let _ = key;
}

/// Replace the `delete_before` characters before the caret, which must read `expect`, with `text`,
/// in field `seq`: the one the Candidate was offered for.
#[tauri::command]
pub async fn replace_before_caret(seq: u64, delete_before: usize, expect: String, text: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || crate::win::replace_before_caret(seq, delete_before, expect, text))
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = (seq, delete_before, expect, text);
        Err("Writing back works on Windows only, so far.".into())
    }
}
