//! The accessibility bus (AT-SPI), where apps answer what's in their text
//! boxes and where each character is. Marks ask it from the app; on KDE the
//! input method asks it for the caret too.

use std::collections::HashMap;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde::de::DeserializeOwned;
use zbus::blocking::{Connection, connection};
use zbus::zvariant::{OwnedObjectPath, OwnedValue, Structure, Type};

/// AT-SPI's coordinates relative to the app's window.
pub const WINDOW: u32 = 1;
/// How long one app may take to answer one call.
const CALL: Duration = Duration::from_millis(500);
pub const TEXT: &str = "org.a11y.atspi.Text";
const ACCESSIBLE: &str = "org.a11y.atspi.Accessible";
const PROPERTIES: &str = "org.freedesktop.DBus.Properties";
/// How far up from a box its window is looked for, and for how long.
const MOST_PARENTS: usize = 64;
const LOOK_UP: Duration = Duration::from_millis(300);
/// The path of no object, as a root's parent.
const NULL: &str = "/org/a11y/atspi/null";

static BUS: Mutex<Option<Connection>> = Mutex::new(None);
/// Each app's name on the accessibility bus, by process.
static NAMES: Mutex<Option<HashMap<u32, String>>> = Mutex::new(None);

/// The accessibility bus, joined once and again after it fails.
pub fn bus() -> Result<Connection, String> {
    let mut bus = BUS.lock().map_err(|e| e.to_string())?;
    if let Some(connection) = bus.as_ref() {
        return Ok(connection.clone());
    }
    let session = Connection::session().map_err(|e| e.to_string())?;
    let address: String = session
        .call_method(Some("org.a11y.Bus"), "/org/a11y/bus", Some("org.a11y.Bus"), "GetAddress", &())
        .and_then(|m| m.body().deserialize())
        .map_err(|e| e.to_string())?;
    let connection = connection::Builder::address(address.as_str())
        .and_then(|b| b.method_timeout(CALL).build())
        .map_err(|e| e.to_string())?;
    *bus = Some(connection.clone());
    Ok(connection)
}

fn forget_bus() {
    if let Ok(mut bus) = BUS.lock() {
        *bus = None;
    }
    if let Ok(mut names) = NAMES.lock() {
        *names = None;
    }
}

/// The name process `pid` answers to on the accessibility bus.
pub fn name_of(bus: &Connection, pid: u32) -> Option<String> {
    let mut names = NAMES.lock().ok()?;
    if let Some(name) = names.as_ref().and_then(|n| n.get(&pid)) {
        return Some(name.clone());
    }
    let dbus = |method: &str, body: &str| {
        bus.call_method(
            Some("org.freedesktop.DBus"),
            "/org/freedesktop/DBus",
            Some("org.freedesktop.DBus"),
            method,
            &body,
        )
    };
    let all: Vec<String> = bus
        .call_method(
            Some("org.freedesktop.DBus"),
            "/org/freedesktop/DBus",
            Some("org.freedesktop.DBus"),
            "ListNames",
            &(),
        )
        .ok()?
        .body()
        .deserialize()
        .ok()?;
    let found = all.into_iter().filter(|n| n.starts_with(':')).find(|name| {
        dbus("GetConnectionUnixProcessID", name).ok().and_then(|m| m.body().deserialize::<u32>().ok()) == Some(pid)
    })?;
    names.get_or_insert_with(HashMap::new).insert(pid, found.clone());
    Some(found)
}

/// One box on the accessibility bus.
#[derive(Clone)]
pub struct Text {
    bus: Connection,
    pub name: String,
    pub path: String,
}

impl Text {
    /// The box at `path` in the app answering to `name` on the accessibility bus.
    pub fn named(name: &str, path: &str) -> Option<Text> {
        Some(Text { bus: bus().ok()?, name: name.to_string(), path: path.to_string() })
    }

    pub fn at(pid: u32, path: &str) -> Option<Text> {
        let bus = bus().ok()?;
        let name = name_of(&bus, pid)?;
        Some(Text { bus, name, path: path.to_string() })
    }

    pub fn call<B: Serialize + Type, R: DeserializeOwned + Type>(
        &self,
        iface: &str,
        method: &str,
        body: &B,
    ) -> Option<R> {
        let got = self.bus.call_method(Some(self.name.as_str()), self.path.as_str(), Some(iface), method, body);
        match got {
            Ok(m) => m.body().deserialize().ok(),
            Err(zbus::Error::InputOutput(_)) => {
                forget_bus();
                None
            }
            Err(_) => {
                // The app may have gone and its name with it.
                if let Ok(mut names) = NAMES.lock() {
                    *names = None;
                }
                None
            }
        }
    }

    pub fn number(&self, property: &str) -> Option<i32> {
        let value: OwnedValue = self.call("org.freedesktop.DBus.Properties", "Get", &(TEXT, property))?;
        i32::try_from(value).ok()
    }

    pub fn text(&self, start: i32, end: i32) -> Option<String> {
        self.call(TEXT, "GetText", &(start, end))
    }

    /// The selected text; none when nothing is.
    pub fn selected(&self) -> Option<String> {
        let (start, end): (i32, i32) = self.call(TEXT, "GetSelection", &(0,))?;
        (end > start).then(|| self.text(start, end)).flatten().filter(|t| !t.is_empty())
    }

    pub fn char_box(&self, offset: i32) -> Option<(i32, i32, i32, i32)> {
        self.call(TEXT, "GetCharacterExtents", &(offset, WINDOW))
    }

    /// Where the box is in its window; for a text view, the part of it in sight.
    pub fn frame(&self) -> Option<(i32, i32, i32, i32)> {
        self.call("org.a11y.atspi.Component", "GetExtents", &(WINDOW,))
    }

    /// Whether the box is in a web page Chromium shows (Chrome, every Electron
    /// app), which gives its window's size in its own pixels but the page's
    /// places in the screen's device pixels. None when the app didn't answer
    /// in time, to be asked again. A page's own dialog (`role="dialog"`) is in
    /// the page, so the way up goes past dialogs to the page or the window.
    pub fn in_chromium_page(&self) -> Option<bool> {
        self.chromium_page().map(|page| page.is_some())
    }

    /// The page in Chromium the box is in (`in_chromium_page`): its document,
    /// which a character's place counts from. None when the app didn't answer
    /// in time; Some(None) when the box isn't in one.
    pub fn chromium_page(&self) -> Option<Option<Text>> {
        let started = Instant::now();
        let root = Text { path: "/org/a11y/atspi/accessible/root".into(), ..self.clone() };
        let toolkit: OwnedValue = root.call(PROPERTIES, "Get", &("org.a11y.atspi.Application", "ToolkitName"))?;
        if String::try_from(toolkit).ok().as_deref() != Some("Chromium") {
            return Some(None);
        }
        let mut at = self.clone();
        for _ in 0..MOST_PARENTS {
            if started.elapsed() > LOOK_UP {
                return None;
            }
            let role: String = at.call(ACCESSIBLE, "GetRoleName", &())?;
            match role.as_str() {
                "document web" => return Some(Some(at)),
                "frame" | "window" | "application" => return Some(None),
                _ => {}
            }
            let parent: OwnedValue = at.call(PROPERTIES, "Get", &(ACCESSIBLE, "Parent"))?;
            let (name, path) =
                Structure::try_from(parent).ok().and_then(|p| <(String, OwnedObjectPath)>::try_from(p).ok())?;
            if path.as_str() == NULL {
                return Some(None);
            }
            at = Text { name: if name.is_empty() { at.name.clone() } else { name }, path: path.to_string(), ..at };
        }
        Some(None)
    }

    /// The boxes around this one, nearest first, up to its page (which is
    /// one) or its window (which isn't): in a page each may hide what
    /// overflows it, as a scrolling panel does. None when the app didn't
    /// answer in time.
    pub fn ancestors(&self) -> Option<Vec<Text>> {
        let started = Instant::now();
        let mut around = Vec::new();
        let mut at = self.clone();
        for _ in 0..MOST_PARENTS {
            if started.elapsed() > LOOK_UP {
                return None;
            }
            let parent: OwnedValue = at.call(PROPERTIES, "Get", &(ACCESSIBLE, "Parent"))?;
            let (name, path) =
                Structure::try_from(parent).ok().and_then(|p| <(String, OwnedObjectPath)>::try_from(p).ok())?;
            if path.as_str() == NULL {
                break;
            }
            at = Text { name: if name.is_empty() { at.name.clone() } else { name }, path: path.to_string(), ..at };
            let role: String = at.call(ACCESSIBLE, "GetRoleName", &())?;
            match role.as_str() {
                "frame" | "window" | "application" => break,
                "document web" => {
                    around.push(at);
                    break;
                }
                _ => around.push(at.clone()),
            }
        }
        Some(around)
    }

    /// Where the text sits: a number that changes when it scrolls or moves.
    /// The box's first character is measured even when scrolled out of sight
    /// (GTK 4 doesn't answer `GetOffsetAtPoint`), so where it is says how far
    /// the text scrolled, and its size says when it was zoomed. In a rich
    /// editor it's the first block's object character (`doc.rs`), which widens
    /// as it's typed in: there only where it starts counts. 53 bits, so the
    /// Island's JavaScript holds it exactly and can hand it back (`mark_moved`).
    pub fn view(&self, frame: (i32, i32, i32, i32)) -> u64 {
        let mut first = self.char_box(0);
        if self.text(0, 1).is_some_and(|c| c.starts_with(super::doc::OBJECT)) {
            first = first.map(|(x, y, _, _)| (x, y, 0, 0));
        }
        let mut hash = DefaultHasher::new();
        (frame, first).hash(&mut hash);
        hash.finish() >> 11
    }
}
