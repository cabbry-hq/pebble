//! Electron apps on Linux, whose text Pebble sees only when they start with
//! Chromium's accessibility switch (`linux/electron`). Nothing to do elsewhere.

#[cfg(target_os = "linux")]
pub use crate::linux::electron::App;

#[cfg(not(target_os = "linux"))]
#[derive(serde::Serialize)]
pub struct App {}

/// The Electron apps with a launcher, and whether each starts with the switch.
#[tauri::command(async)]
pub fn electron_apps() -> Vec<App> {
    #[cfg(target_os = "linux")]
    {
        crate::linux::electron::list()
    }
    #[cfg(not(target_os = "linux"))]
    Vec::new()
}

/// Start app `id` (its launcher's file name) with the switch from its next start, or without it.
#[tauri::command(async)]
pub fn set_electron_app(id: String, on: bool) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        crate::linux::electron::set(&id, on)
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (id, on);
        Err("Only on Linux.".into())
    }
}
