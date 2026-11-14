//! The Island's window: transparent, click-through and never key
//! (`focusable(false)` in `lib.rs`), covering the display the caret is on so
//! the Island can sit anywhere on it. The webview shows and hides it.
//!
//! macOS measures in points from the top left of the main display, as the
//! Accessibility API does and as CSS pixels are, so nothing is scaled here.

use core_graphics::display::CGDisplay;
use core_graphics::geometry::{CGPoint, CGRect};
use objc2_app_kit::{NSWindow, NSWindowCollectionBehavior};
use tauri::{LogicalPosition, LogicalSize, WebviewWindow};

use super::field::ScreenRect;
use crate::marks::Rect;
use crate::native::Anchor;

/// Above other apps' floating panels, below menus and the screen saver (`NSStatusWindowLevel`).
const LEVEL: isize = 25;

/// Over full-screen apps and on every Space, and never in the window cycle.
const ON_EVERY_SPACE: NSWindowCollectionBehavior = NSWindowCollectionBehavior(
    NSWindowCollectionBehavior::CanJoinAllSpaces.0
        | NSWindowCollectionBehavior::FullScreenAuxiliary.0
        | NSWindowCollectionBehavior::Stationary.0
        | NSWindowCollectionBehavior::IgnoresCycle.0,
);

pub struct Overlay {
    window: WebviewWindow,
    display: Option<(f64, f64, f64, f64)>,
}

/// Run `work` with the Island's `NSWindow`, on the main thread, which owns it.
fn with_window(window: &WebviewWindow, work: impl FnOnce(&NSWindow) + Send + 'static) {
    let island = window.clone();
    let _ = window.run_on_main_thread(move || {
        if let Ok(ns) = island.ns_window() {
            // The window lives as long as the app; this runs on the main thread.
            work(unsafe { &*ns.cast::<NSWindow>() });
        }
    });
}

impl Overlay {
    pub fn new(window: WebviewWindow) -> tauri::Result<Self> {
        window.set_ignore_cursor_events(true)?;
        with_window(&window, |ns| {
            ns.setLevel(LEVEL);
            ns.setCollectionBehavior(ON_EVERY_SPACE);
            ns.setHasShadow(false);
        });
        Ok(Self { window, display: None })
    }

    /// Cover the display `word` is on and say where it is in the window's CSS pixels.
    pub fn place(&mut self, word: ScreenRect) -> Option<Anchor> {
        let (ids, found) = CGDisplay::displays_with_point(CGPoint::new(word.left, word.top), 1).ok()?;
        let id = *ids.first().filter(|_| found > 0)?;
        let CGRect { origin, size } = CGDisplay::new(id).bounds();
        let area = (origin.x, origin.y, size.width, size.height);
        if self.display != Some(area) {
            // The webview hears the new size as a `resize` and places the Island again.
            // Size first: macOS keeps a window's bottom left where it is when it resizes.
            self.display = Some(area);
            let _ = self.window.set_size(LogicalSize::new(size.width, size.height));
            let _ = self.window.set_position(LogicalPosition::new(origin.x, origin.y));
        }
        Some(Anchor { left: word.left - origin.x, top: word.top - origin.y, height: word.height })
    }

    /// `rect` in the window's CSS pixels, on the display it covers now.
    pub fn css(&self, rect: CGRect) -> Option<Rect> {
        let (x, y, _, _) = self.display?;
        Some(Rect { left: rect.origin.x - x, top: rect.origin.y - y, width: rect.size.width, height: rect.size.height })
    }
}

/// Show the Island without making Pebble the active app (the app being
/// written in keeps the keyboard), or hide it.
pub fn show(window: &WebviewWindow, visible: bool) {
    if visible {
        with_window(window, |ns| {
            // macOS once dropped the Island back to the desktop's Space alone
            // (why is unknown), and then it missed the full-screen apps already
            // open. Bring it to the Space in front and put it on every Space
            // again from there.
            if !ns.isOnActiveSpace() {
                // A line in the log says the guard acted, so a test can tell.
                eprintln!("Pebble: the Island was off the Space in front; brought it back");
                ns.orderOut(None);
                ns.setCollectionBehavior(
                    NSWindowCollectionBehavior::MoveToActiveSpace | NSWindowCollectionBehavior::FullScreenAuxiliary,
                );
                ns.orderFrontRegardless();
                ns.setCollectionBehavior(ON_EVERY_SPACE);
            }
            ns.orderFrontRegardless();
        });
    } else {
        let _ = window.hide();
    }
}
