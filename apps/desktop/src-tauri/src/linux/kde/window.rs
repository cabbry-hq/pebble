//! Which window is active, and where: KWin knows, and tells through a script
//! the bridge loads into it (`pebble.js`), which calls back at
//! `/com/cabbry/Pebble/KWin` whenever the active window, its place, its
//! screen or the windows in front of it change.

use std::sync::{Mutex, OnceLock};

use serde::Deserialize;
use zbus::blocking::Connection;
use zbus::interface;
use zbus::message::Header;

use super::field;

const SCRIPT: &str = include_str!("pebble.js");
const PLUGIN: &str = "pebble";
const KWIN: &str = "org.kde.KWin";

#[derive(Deserialize, Clone, Copy, PartialEq, Debug, Default)]
pub(super) struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Deserialize, Clone, Copy, PartialEq, Debug)]
pub(super) struct Output {
    pub index: i32,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    /// Device pixels to a logical one (1.25 at 125%).
    #[serde(default = "one")]
    pub scale: f64,
}

fn one() -> f64 {
    1.0
}

#[derive(Deserialize, Clone, PartialEq, Debug)]
pub(super) struct Above {
    pub pid: u32,
    pub frame: Rect,
}

/// The active window as KWin's script tells it, in KWin's logical pixels.
#[derive(Deserialize, Clone, PartialEq, Debug)]
pub(super) struct Active {
    /// KWin's id for the window, to activate it again.
    #[serde(default)]
    pub id: String,
    pub pid: u32,
    /// Its desktop file id, window class and name, any of which may be empty.
    pub ids: Vec<Option<String>>,
    pub caption: String,
    /// The window less any title bar KWin draws and any shadow the app draws:
    /// where the app counts its accessible places from.
    pub client: Rect,
    pub frame: Rect,
    pub minimized: bool,
    pub output: Option<Output>,
    /// The windows in front of it on this desktop.
    pub above: Vec<Above>,
    /// Where KWin put the bridge's input panel: just under the caret (`panel`).
    #[serde(default)]
    pub panel: Option<Rect>,
}

impl Active {
    /// The app as per-app settings name it: its desktop file id, or else its window class.
    pub fn app(&self) -> String {
        let id = self.ids.iter().flatten().find(|s| !s.is_empty()).cloned().unwrap_or_default();
        id.strip_suffix(".desktop").map(str::to_owned).unwrap_or(id)
    }

    pub fn names(&self) -> impl Iterator<Item = &str> {
        self.ids.iter().flatten().map(String::as_str)
    }
}

static ACTIVE: Mutex<Option<Active>> = Mutex::new(None);
/// The last window active that wasn't Pebble's own (the Island, Settings): where the writer was writing.
static WRITING: Mutex<Option<String>> = Mutex::new(None);

pub(super) fn active() -> Option<Active> {
    ACTIVE.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

/// The object KWin's script calls.
pub(super) struct Told;

#[interface(name = "com.cabbry.Pebble.KWin")]
impl Told {
    fn window(&self, json: String, #[zbus(header)] header: Header<'_>) {
        // Only KWin itself says which window is active.
        let owner = KWIN_OWNER.lock().unwrap_or_else(|e| e.into_inner()).clone();
        if owner.is_none() || header.sender().map(|s| s.to_string()) != owner {
            return;
        }
        let now = serde_json::from_str::<Option<Active>>(&json).ok().flatten();
        let mut active = ACTIVE.lock().unwrap_or_else(|e| e.into_inner());
        let moved = active.as_ref().map(|a| a.pid) != now.as_ref().map(|a| a.pid);
        let own = super::bridge().as_ref().and_then(|b| b.app.as_ref().map(|a| a.1));
        if let Some(now) = now.as_ref().filter(|a| Some(a.pid) != own && !a.id.is_empty()) {
            WRITING.lock().unwrap_or_else(|e| e.into_inner()).clone_from(&Some(now.id.clone()));
        }
        *active = now;
        drop(active);
        if moved {
            // Alt+Tab goes past the input method: the Alt seen going down wasn't a Charge.
            crate::keys::spoil_charge();
        }
        field::read_in(field::SETTLE);
    }
}

/// KWin's own name on the bus, which alone may say which window is active.
static KWIN_OWNER: Mutex<Option<String>> = Mutex::new(None);

static BUS: OnceLock<Connection> = OnceLock::new();

/// Give the keyboard back to the window the writer was in: KWin leaves the
/// Island's layer active after it lets the keyboard go (the Composer).
pub(super) fn activate_writing() {
    let Some(id) = WRITING.lock().unwrap_or_else(|e| e.into_inner()).clone() else { return };
    let Some(bus) = BUS.get().cloned() else { return };
    // Off zbus's own thread, which a blocking call from inside a method it's answering would hold up.
    std::thread::spawn(move || {
        let id = serde_json::to_string(&id).unwrap_or_default();
        let source = format!(
            "for (const w of workspace.windowList()) if (String(w.internalId) === {id}) workspace.activeWindow = w;"
        );
        run(&bus, "pebble-activate", &source);
    });
}

/// Load the script into KWin, replacing one a previous start left.
pub(super) fn start(bus: &Connection) {
    let _ = BUS.set(bus.clone());
    let bus = bus.clone();
    // At login KWin may start its input method before it answers on the bus: tried for a while.
    let _ = std::thread::Builder::new().name("pebble-kde-script".into()).spawn(move || {
        for _ in 0..30 {
            let owner = zbus::blocking::fdo::DBusProxy::new(&bus)
                .ok()
                .and_then(|d| d.get_name_owner(KWIN.try_into().ok()?).ok())
                .map(|o| o.to_string());
            if owner.is_some() {
                *KWIN_OWNER.lock().unwrap_or_else(|e| e.into_inner()) = owner;
                if run(&bus, PLUGIN, SCRIPT) {
                    return;
                }
            }
            std::thread::sleep(std::time::Duration::from_secs(1));
        }
    });
}

/// Run `source` in KWin as script `name`, in place of one of that name already there; whether it runs.
fn run(bus: &Connection, name: &str, source: &str) -> bool {
    let Some(dir) = std::env::var_os("XDG_RUNTIME_DIR") else { return false };
    let path = std::path::Path::new(&dir).join(format!("{name}.js"));
    if let Err(e) = std::fs::write(&path, source) {
        eprintln!("Pebble (KDE): couldn't write KWin's script: {e}");
        return false;
    }
    const PATH: &str = "/Scripting";
    const IFACE: Option<&str> = Some("org.kde.kwin.Scripting");
    let _ = bus.call_method(Some(KWIN), PATH, IFACE, "unloadScript", &(name,));
    let loaded = bus.call_method(Some(KWIN), PATH, IFACE, "loadScript", &(path.to_string_lossy().as_ref(), name));
    match loaded.and_then(|_| bus.call_method(Some(KWIN), PATH, IFACE, "start", &())) {
        Ok(_) => true,
        Err(e) => {
            eprintln!("Pebble (KDE): KWin didn't take Pebble's script: {e}");
            false
        }
    }
}
