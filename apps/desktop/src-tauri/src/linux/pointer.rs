//! The pointer goes through the Island's window to the apps under it, except
//! while the Composer has the keyboard, as on Windows and Mac.
//!
//! GTK gives a client-decorated window its whole area for input again each
//! time it lays the window out (`update_csd_shape`), so the window's input
//! region is set again after every layout, not once.

use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};

use gtk::cairo::Region;
use gtk::prelude::*;
use tauri::WebviewWindow;

static ISLAND: OnceLock<WebviewWindow> = OnceLock::new();
/// The Composer is open: the Island takes the pointer.
static TAKES: AtomicBool = AtomicBool::new(false);

pub fn init(island: &WebviewWindow) {
    let _ = ISLAND.set(island.clone());
    let window = island.clone();
    let _ = island.run_on_main_thread(move || {
        let Ok(gtk) = window.gtk_window() else { return };
        // After GTK's own handler, which put the whole window back.
        gtk.connect_size_allocate(|gtk, _| apply(gtk));
        apply(&gtk);
    });
}

/// Whether the Island takes the pointer: only while the Composer is open.
pub fn take(takes: bool) {
    TAKES.store(takes, Ordering::Relaxed);
    let Some(island) = ISLAND.get() else { return };
    let window = island.clone();
    let _ = island.run_on_main_thread(move || {
        if let Ok(gtk) = window.gtk_window() {
            apply(&gtk);
        }
    });
}

fn apply(gtk: &impl IsA<gtk::Widget>) {
    let Some(surface) = gtk.window() else { return };
    if TAKES.load(Ordering::Relaxed) {
        let all = gtk.allocation();
        let whole = gtk::cairo::RectangleInt::new(0, 0, all.width(), all.height());
        surface.input_shape_combine_region(&Region::create_rectangle(&whole), 0, 0);
    } else {
        surface.input_shape_combine_region(&Region::create(), 0, 0);
    }
}
