//! An app, from its process: its bundle identifier, which settings keep, and the name people know it by.

use objc2::rc::autoreleasepool;
use objc2_app_kit::{NSRunningApplication, NSWorkspace};

pub struct App {
    /// "com.tinyspeck.slackmacgap"; the name, for the rare app without one.
    pub id: String,
    /// "Slack".
    pub name: String,
}

pub fn of(pid: i32) -> Option<App> {
    autoreleasepool(|_| {
        let app = NSRunningApplication::runningApplicationWithProcessIdentifier(pid)?;
        let name = app.localizedName().map(|n| n.to_string());
        let id = app.bundleIdentifier().map(|id| id.to_string()).or_else(|| name.clone())?;
        Some(App { name: name.unwrap_or_else(|| id.clone()), id })
    })
}

/// The process of the app in front, as the Dock and Command+Tab see it.
pub fn frontmost() -> Option<i32> {
    autoreleasepool(|_| NSWorkspace::sharedWorkspace().frontmostApplication().map(|app| app.processIdentifier()))
}
