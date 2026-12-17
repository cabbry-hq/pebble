//! Where the caret and the word before it are, from the box's accessibility
//! tree (AT-SPI), as on GNOME (`caret.js`): KWin's input method is never told
//! where the caret is. Apps say which box moved its caret or changed as it
//! happens; the box in the active window that last said so is the one asked.
//!
//! Qt apps (most of KDE's) open their accessibility tree only once something
//! asks for it, so the bridge turns accessibility on (`IsEnabled`), as a
//! screen reader does.

use std::collections::HashMap;
use std::sync::Mutex;

use serde::Serialize;
use zbus::blocking::{Connection, MessageIterator};
use zbus::{MatchRule, message};

use super::field;
use super::window::Active;
use crate::linux::atspi::{self, Text};

const EVENTS: [(&str, &str); 3] = [
    ("object:text-caret-moved", "TextCaretMoved"),
    ("object:text-changed", "TextChanged"),
    ("object:state-changed:focused", "StateChanged"),
];

/// The box that last moved its caret or changed: its app's name on the bus, its path and process.
#[derive(Clone)]
struct Source {
    name: String,
    path: String,
    pid: u32,
}

static SOURCE: Mutex<Option<Source>> = Mutex::new(None);
/// The last box asked whether it's in a Chromium page (its bus name and path), and the answer.
static WEB: Mutex<Option<(String, String, bool)>> = Mutex::new(None);

/// A place on screen in KWin's logical pixels.
#[derive(Serialize, Clone, Copy)]
pub(super) struct Spot {
    pub x: f64,
    pub y: f64,
    pub height: f64,
}

/// Where the caret and the word before it are, and the box as Marks ask for it.
pub(super) struct Found {
    pub caret: Spot,
    pub word: Spot,
    pub pid: u32,
    pub path: String,
}

pub(super) fn start() {
    let _ = std::thread::Builder::new().name("pebble-kde-caret".into()).spawn(|| {
        if let Err(e) = listen() {
            eprintln!("Pebble (KDE): no accessibility events, so the caret is unknown: {e}");
        }
    });
}

fn listen() -> Result<(), String> {
    let session = Connection::session().map_err(|e| e.to_string())?;
    let on: (&str, &str, zbus::zvariant::Value) = ("org.a11y.Status", "IsEnabled", true.into());
    let _ =
        session.call_method(Some("org.a11y.Bus"), "/org/a11y/bus", Some("org.freedesktop.DBus.Properties"), "Set", &on);
    let bus = atspi::bus()?;
    for (event, _) in EVENTS {
        let registered = bus.call_method(
            Some("org.a11y.atspi.Registry"),
            "/org/a11y/atspi/registry",
            Some("org.a11y.atspi.Registry"),
            "RegisterEvent",
            // The last, the one app to hear from: none named, every app.
            &(event, Vec::<String>::new(), ""),
        );
        // Older AT-SPI takes the event alone.
        if registered.is_err() {
            let _ = bus.call_method(
                Some("org.a11y.atspi.Registry"),
                "/org/a11y/atspi/registry",
                Some("org.a11y.atspi.Registry"),
                "RegisterEvent",
                &(event,),
            );
        }
    }
    let rule = MatchRule::builder()
        .msg_type(message::Type::Signal)
        .interface("org.a11y.atspi.Event.Object")
        .map_err(|e| e.to_string())?
        .build();
    let mut pids: HashMap<String, u32> = HashMap::new();
    for msg in MessageIterator::for_match_rule(rule, &bus, Some(256)).map_err(|e| e.to_string())? {
        let Ok(msg) = msg else { continue };
        let header = msg.header();
        let (Some(member), Some(sender), Some(path)) = (header.member(), header.sender(), header.path()) else {
            continue;
        };
        let Some(&(_, member_name)) = EVENTS.iter().find(|(_, m)| *m == member.as_str()) else { continue };
        if member_name == "StateChanged" {
            // Only a box gaining focus: ("focused", 1, ...), then fields that differ between versions.
            let gained = msg.body().deserialize_unchecked::<(String, i32)>();
            if !gained.is_ok_and(|(kind, on)| kind == "focused" && on == 1) {
                continue;
            }
        }
        let sender = sender.to_string();
        let pid = match pids.get(&sender) {
            Some(&pid) => pid,
            None => {
                let pid = zbus::blocking::fdo::DBusProxy::new(&bus)
                    .ok()
                    .and_then(|d| d.get_connection_unix_process_id(sender.as_str().try_into().ok()?).ok())
                    .unwrap_or(0);
                pids.insert(sender.clone(), pid);
                pid
            }
        };
        // Only the active window's app: another may be changing text in the background.
        if super::window::active().is_none_or(|a| a.pid != pid) {
            continue;
        }
        // Text changing in another part of the window (a chat's log) isn't where the writer is.
        let path = path.to_string();
        let known = SOURCE
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()
            .is_some_and(|s| s.name == sender && s.path == path);
        if member_name != "StateChanged" && !known && !has_keyboard(&sender, &path) {
            continue;
        }
        *SOURCE.lock().unwrap_or_else(|e| e.into_inner()) = Some(Source { name: sender, path, pid });
        field::read_in(field::SETTLE);
    }
    Ok(())
}

/// Whether the box at `path` has the keyboard (AT-SPI's state 12, `FOCUSED`).
fn has_keyboard(name: &str, path: &str) -> bool {
    let state: Option<Vec<u32>> =
        Text::named(name, path).and_then(|t| t.call("org.a11y.atspi.Accessible", "GetState", &()));
    state.and_then(|s| s.first().copied()).is_some_and(|bits| bits & (1 << 12) != 0)
}

/// Where the character at `offset` starts; past the last one, where the one before it ends.
fn extents(text: &Text, offset: i32) -> Option<(i32, i32, i32)> {
    let (x, y, w, h) = text.char_box(offset)?;
    if w > 0 || h > 0 {
        return Some((x, y, h));
    }
    if offset == 0 {
        return None;
    }
    let (x, y, w, h) = text.char_box(offset - 1)?;
    (w > 0 || h > 0).then_some((x + w, y, h))
}

/// The caret and the start of the word `word` characters before it, in `active`, if its box says.
pub(super) fn read(active: &Active, word: usize) -> Option<Found> {
    let source = SOURCE.lock().unwrap_or_else(|e| e.into_inner()).clone()?;
    if source.pid != active.pid {
        return None;
    }
    let root = Text::named(&source.name, &source.path)?;
    let scale = scale(active, &root);
    // In a rich editor the caret is in one of its blocks (`doc.rs`).
    let (text, caret) = crate::linux::doc::caret_node(root)?;
    let at = |offset: i32| {
        extents(&text, offset).map(|(x, y, h)| Spot {
            x: active.client.x + scale * f64::from(x),
            y: active.client.y + scale * f64::from(y),
            height: scale * f64::from(h),
        })
    };
    let here = at(caret)?;
    let start = caret - i32::try_from(word).unwrap_or(0);
    let word = if start < caret { at(start.max(0)).unwrap_or(here) } else { here };
    Some(Found { caret: here, word, pid: source.pid, path: source.path })
}

/// The box with the keyboard in `active`, as Marks ask it: its process, its
/// accessibility path, and KWin's pixels to one of the box's (`scale`).
pub(super) fn focused(active: &Active) -> Option<(u32, String, f64)> {
    let source = SOURCE.lock().unwrap_or_else(|e| e.into_inner()).clone()?;
    if source.pid != active.pid {
        return None;
    }
    let scale = Text::named(&source.name, &source.path).map_or(1.0, |box_| scale(active, &box_));
    Some((source.pid, source.path, scale))
}

/// KWin's logical pixels to one of the box's. Apps answer in logical pixels
/// too, but a page in Chromium answers in device pixels (`in_chromium_page`).
fn scale(active: &Active, box_: &Text) -> f64 {
    let Some(output) = active.output.filter(|o| o.scale > 0.0 && o.scale != 1.0) else { return 1.0 };
    let known = WEB.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let web = match known {
        Some((name, path, web)) if name == box_.name && path == box_.path => web,
        // Asked with the lock let go: the app may take a while. Only an answer is kept.
        _ => match box_.in_chromium_page() {
            Some(web) => {
                *WEB.lock().unwrap_or_else(|e| e.into_inner()) = Some((box_.name.clone(), box_.path.clone(), web));
                web
            }
            None => false,
        },
    };
    if web { 1.0 / output.scale } else { 1.0 }
}

/// What's selected in the box with the keyboard, as its accessibility tree says: apps
/// don't always tell the input method (GTK doesn't after Ctrl+A).
pub(super) fn selected() -> Option<String> {
    let active = super::window::active()?;
    let source = SOURCE.lock().unwrap_or_else(|e| e.into_inner()).clone()?;
    if source.pid != active.pid {
        return None;
    }
    Text::named(&source.name, &source.path)?.selected()
}
