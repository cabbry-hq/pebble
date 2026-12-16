//! KDE Plasma on Wayland. KWin lets no app watch the keyboard, but it starts
//! one input method, which sees every key typed into a text box and the text
//! around the caret, and writes text back. Pebble's own program, started by
//! KWin with `--kde-input-method` (`setup`), is that input method: the bridge.
//!
//! The bridge does on KDE what Pebble's GNOME Shell extension does on GNOME,
//! and answers the app the same way, at `com.cabbry.Pebble.Shell` (`shell`),
//! so the app's side (`linux::link`) is the same on both. Keys are decided
//! here, the moment they arrive, by the same rules the app runs on Windows
//! and macOS (`keys.rs`, `compose.rs`), this process holding its own copy of
//! their state. KWin tells which window is active and where through a script
//! the bridge loads (`window`); the caret's place comes from the box's
//! accessibility tree (`caret`), or else from where KWin puts the bridge's
//! input panel (`panel`).

mod caret;
mod edit;
mod field;
mod input;
mod keyboard;
mod panel;
mod shell;
pub(crate) mod stay_out;
mod window;

use std::sync::{Mutex, MutexGuard};

use wayland_protocols::wp::input_method::zv1::client::zwp_input_method_context_v1::ZwpInputMethodContextV1;

/// The argument KWin starts Pebble with to run the bridge instead of the app.
pub const ARG: &str = "--kde-input-method";

/// The text box with the keyboard, as its app tells the input method.
pub(super) struct Context {
    proxy: ZwpInputMethodContextV1,
    /// The text around the caret, with the caret and the selection's other end in bytes.
    around: Option<Around>,
    purpose: u32,
    hint: u32,
    /// How many times the app has said what's around its caret: a key that
    /// reached the app leaves it out of date until the next.
    reports: u64,
    /// The serial of the app's last state, quoted back with each write.
    serial: u32,
}

#[derive(Clone, PartialEq, Eq)]
pub(super) struct Around {
    pub text: String,
    pub cursor: usize,
    pub anchor: usize,
}

/// What the bridge's parts share.
#[derive(Default)]
pub(super) struct Bridge {
    context: Option<Context>,
    /// `reports` when a key last reached the app; None once the app has said what changed.
    unsaid: Option<u64>,
    /// The app that said Hello: its bus name and process.
    app: Option<(String, u32)>,
    /// The apps the writer turned Pebble off in, where the Charge key is left alone.
    off: Vec<String>,
}

static BRIDGE: Mutex<Option<Bridge>> = Mutex::new(None);

/// The bridge's state, for a moment: never held across a call to another process.
pub(super) fn bridge() -> MutexGuard<'static, Option<Bridge>> {
    BRIDGE.lock().unwrap_or_else(|e| e.into_inner())
}

impl Bridge {
    /// A key reached the app, or the box was written: until the app says what's around its caret, that's unknown.
    fn unsure(&mut self) {
        self.unsaid = self.context.as_ref().map(|c| c.reports);
    }

    /// The caret may have moved without the app saying (GTK's Home, End and Ctrl+A).
    fn stale(&mut self) -> bool {
        let now = self.context.as_ref().map(|c| c.reports);
        if self.unsaid.is_some() && self.unsaid != now {
            self.unsaid = None;
        }
        self.unsaid.is_some()
    }
}

/// Run the bridge: never returns while KWin keeps the input method. On a
/// failure it aborts: KWin starts an input method again only after a crash.
pub fn run() {
    // A panic anywhere ends the bridge as a crash, which KWin restarts.
    std::panic::set_hook(Box::new(|info| fail("a fault", &info.to_string())));
    // First, while this is the only thread: it takes KWin's socket out of the environment.
    let connection = input::connect().unwrap_or_else(|e| fail("no connection to KWin", &e));
    *bridge() = Some(Bridge::default());
    let (heard, keys) = std::sync::mpsc::channel();
    crate::keys::start(heard);
    let bus = shell::start(keys).unwrap_or_else(|e| fail("no session bus", &e.to_string()));
    field::start();
    window::start(&bus);
    caret::start();
    if let Err(e) = input::run(connection) {
        fail("KWin's input method ended", &e);
    }
}

fn fail(what: &str, e: &str) -> ! {
    eprintln!("Pebble (KDE): {what}: {e}");
    std::process::abort()
}
