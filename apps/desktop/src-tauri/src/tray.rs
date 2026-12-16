//! What the tray icon needs to know of the desktop around it.

/// Whether the panel the tray icon sits on is light, so the mono icon is drawn
/// dark there. Off the main thread: on Linux it asks the desktop portal.
#[tauri::command(async)]
pub fn light_panel() -> bool {
    #[cfg(target_os = "linux")]
    {
        crate::linux::panel::light()
    }
    #[cfg(not(target_os = "linux"))]
    false
}
