//! Where the Island's window takes the pointer outside the Composer: over the
//! Island and the menus it opens, so a Candidate or a Rewrite can be clicked,
//! while a click anywhere else on the monitor it covers reaches the app there.
//!
//! On Linux the window's input region is set to these (`linux::pointer`).
//! Windows and macOS take the pointer only for the Composer, all or nothing.

use serde::Deserialize;

/// A rectangle of the Island's window, in its CSS pixels.
#[derive(Debug, Clone, Copy, Deserialize)]
pub struct Area {
    pub left: f64,
    pub top: f64,
    pub width: f64,
    pub height: f64,
}

/// The parts of the Island's window that take the pointer; none while nothing in it can be clicked.
#[tauri::command]
pub fn island_region(areas: Vec<Area>) {
    #[cfg(target_os = "linux")]
    crate::linux::island_region(&areas);
    #[cfg(not(target_os = "linux"))]
    let _ = areas;
}
