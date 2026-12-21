//! The pointer goes through the Island's window to the apps under it, except
//! over the Island itself and the menus it opens (`region`), so a Candidate or
//! a Rewrite can be clicked, and over the whole window while the Composer has
//! the keyboard, so a click beside it closes it, as on Windows and Mac.
//!
//! GTK gives a client-decorated window its whole area for input again each
//! time it lays the window out (`update_csd_shape`), so the window's input
//! region is set again after every layout, not once.
//!
//! A click on the Island leaves the keyboard with the box: GNOME 49 and later
//! never focus a dock for a click; before that the extension hands the
//! keyboard straight back (`island.js`); on KDE the Island is a layer that
//! takes no keyboard.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};

use gtk::cairo::{RectangleInt, Region};
use gtk::prelude::*;
use tauri::WebviewWindow;

use crate::region::Area;

static ISLAND: OnceLock<WebviewWindow> = OnceLock::new();
/// The Composer is open: the Island takes the pointer.
static TAKES: AtomicBool = AtomicBool::new(false);
/// Where the Island and its menus are, in the window's pixels.
static AREAS: Mutex<Vec<RectangleInt>> = Mutex::new(Vec::new());
/// How far past its edges the Island takes the pointer, so its rounded corners and shadow aren't gaps.
const MARGIN: i32 = 2;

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

/// Whether the Island takes the pointer everywhere: while the Composer is open.
pub fn take(takes: bool) {
    TAKES.store(takes, Ordering::Relaxed);
    again();
}

/// Where the Island and its menus are now: the window takes the pointer there.
pub fn region(areas: &[Area]) {
    let rects = areas
        .iter()
        .filter(|a| a.width > 0.0 && a.height > 0.0)
        .map(|a| {
            let (left, top) = (a.left.floor() as i32 - MARGIN, a.top.floor() as i32 - MARGIN);
            let (right, bottom) = ((a.left + a.width).ceil() as i32 + MARGIN, (a.top + a.height).ceil() as i32 + MARGIN);
            RectangleInt::new(left, top, right - left, bottom - top)
        })
        .collect();
    if let Ok(mut now) = AREAS.lock() {
        *now = rects;
    }
    again();
}

fn again() {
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
    let region = if TAKES.load(Ordering::Relaxed) {
        let all = gtk.allocation();
        Region::create_rectangle(&RectangleInt::new(0, 0, all.width(), all.height()))
    } else {
        match AREAS.lock() {
            Ok(areas) if !areas.is_empty() => Region::create_rectangles(&areas),
            _ => Region::create(),
        }
    };
    surface.input_shape_combine_region(&region, 0, 0);
}
