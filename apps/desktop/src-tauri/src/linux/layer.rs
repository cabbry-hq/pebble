//! The Island's window on KDE Plasma: a layer over every window, fullscreen
//! ones too, that the compositor never gives the keyboard unless asked
//! (wlr layer-shell). On GNOME the extension places the window instead.
//!
//! It covers one whole screen, as on GNOME, so the Island and Marks are
//! placed in that screen's pixels; the pointer goes through it (`pointer`).

use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};

use gtk::prelude::*;
use gtk_layer_shell::{Edge, KeyboardMode, Layer, LayerShell};
use tauri::WebviewWindow;

static ISLAND: OnceLock<WebviewWindow> = OnceLock::new();
static ON: AtomicBool = AtomicBool::new(false);

/// Whether this session is KDE Plasma's, where Pebble's input method does what the GNOME extension does.
pub fn kde() -> bool {
    std::env::var("XDG_CURRENT_DESKTOP").is_ok_and(|d| d.split(':').any(|d| d.eq_ignore_ascii_case("KDE")))
}

/// Whether the Island's window is a layer (KDE, where the compositor allows it).
pub fn on() -> bool {
    ON.load(Ordering::Relaxed)
}

/// Make the Island's window a layer, before it first shows.
pub fn init(island: &WebviewWindow) {
    if !kde() {
        return;
    }
    let _ = ISLAND.set(island.clone());
    let window = island.clone();
    let _ = island.run_on_main_thread(move || {
        let Ok(gtk) = window.gtk_window() else { return };
        // A layer must be set before the window is first drawn.
        if gtk.is_realized() {
            gtk.unrealize();
        }
        gtk.init_layer_shell();
        gtk.set_namespace("pebble-island");
        gtk.set_layer(Layer::Overlay);
        for edge in [Edge::Left, Edge::Right, Edge::Top, Edge::Bottom] {
            gtk.set_anchor(edge, true);
        }
        // The whole screen, panels too, so its pixels are the screen's.
        gtk.set_exclusive_zone(-1);
        gtk.set_keyboard_mode(KeyboardMode::None);
        ON.store(true, Ordering::Relaxed);
    });
}

/// Cover the screen whose top left corner is at `x`, `y` (logical pixels).
pub fn cover(x: f64, y: f64) {
    let Some(island) = ISLAND.get().filter(|_| on()) else { return };
    let window = island.clone();
    let _ = island.run_on_main_thread(move || {
        let Ok(gtk) = window.gtk_window() else { return };
        let Some(display) = gtk::gdk::Display::default() else { return };
        let at = |m: &gtk::gdk::Monitor| {
            let g = m.geometry();
            (f64::from(g.x()) - x).abs() < 1.0 && (f64::from(g.y()) - y).abs() < 1.0
        };
        let monitor = (0..display.n_monitors()).filter_map(|i| display.monitor(i)).find(at);
        let now = LayerShell::monitor(&gtk);
        if let Some(monitor) = monitor.filter(|m| now.as_ref() != Some(m)) {
            gtk.set_monitor(&monitor);
        }
    });
}

/// Give the Island the keyboard (the Composer), or give it back.
pub fn keyboard(takes: bool) {
    let Some(island) = ISLAND.get().filter(|_| on()) else { return };
    let window = island.clone();
    let _ = island.run_on_main_thread(move || {
        if let Ok(gtk) = window.gtk_window() {
            let mode = if takes { KeyboardMode::Exclusive } else { KeyboardMode::None };
            gtk.set_keyboard_mode(mode);
        }
    });
}
