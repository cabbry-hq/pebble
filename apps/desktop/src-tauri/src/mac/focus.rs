//! The Composer takes typing: Pebble becomes the active app for it, then
//! hands the keyboard back to the app it came from.

use std::sync::atomic::{AtomicI32, Ordering};

use objc2::rc::autoreleasepool;
use objc2_app_kit::{NSApplicationActivationOptions, NSRunningApplication};
use tauri::WebviewWindow;

/// The app that had the keyboard before the Composer took it.
static BEFORE: AtomicI32 = AtomicI32::new(0);

/// Make the Island the key window. Runs on the main thread (a command that isn't async).
pub fn take(island: &WebviewWindow) -> Result<(), String> {
    island.set_focusable(true).map_err(|e| e.to_string())?;
    // The pointer reaches the Island too, so a click beside the Composer can close it.
    let _ = island.set_ignore_cursor_events(false);
    let front = super::app::frontmost();
    if let Some(pid) = front.filter(|&pid| pid as u32 != std::process::id()) {
        BEFORE.store(pid, Ordering::SeqCst);
    }
    island.set_focus().map_err(|e| {
        give_back(island, false);
        e.to_string()
    })
}

/// Click-through and never key again; with `back`, the app from before gets
/// the keyboard, if Pebble still has it (the writer may have switched to
/// another app meanwhile).
pub fn give_back(island: &WebviewWindow, back: bool) {
    let before = BEFORE.swap(0, Ordering::SeqCst);
    if back && before != 0 {
        autoreleasepool(|_| {
            let ours = NSRunningApplication::currentApplication();
            if ours.isActive()
                && let Some(app) = NSRunningApplication::runningApplicationWithProcessIdentifier(before)
            {
                app.activateWithOptions(NSApplicationActivationOptions::empty());
            }
        });
    }
    let _ = island.set_ignore_cursor_events(true);
    let _ = island.set_focusable(false);
}
