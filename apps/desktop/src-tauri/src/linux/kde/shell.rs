//! The bridge's end of the line to the app, the same as the GNOME extension's
//! (`link.js`): it answers at `com.cabbry.Pebble.Shell`, the app says Hello
//! first, and from then on the bridge answers that one app alone and tells
//! what it hears to that app alone. Typed keys never leave this process: only
//! the box Pebble works in, the keys the Island keeps, and the Charge key.
//!
//! On KDE the app places the Island itself (a layer above every window), so
//! the methods about the Island's window answer as if done, but for handing
//! the keyboard back to the writer's window, which KWin doesn't do itself.

use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use serde::Serialize;
use zbus::blocking::Connection;
use zbus::message::Header;
use zbus::{fdo, interface};

use super::window::{self, Rect, Told};
use super::{bridge, caret, edit, field, keyboard};
use crate::compose;
use crate::keys::{self, Heard};
use crate::native::{ChargeEvent, ChargeKey, KeyLevel};

const NAME: &str = "com.cabbry.Pebble.Shell";
const PATH: &str = "/com/cabbry/Pebble/Shell";
const KWIN_PATH: &str = "/com/cabbry/Pebble/KWin";
const APP_PATH: &str = "/com/cabbry/Pebble/App";
const APP_INTERFACE: &str = "com.cabbry.Pebble.App";
/// The same as the GNOME extension's: the app speaks to both alike.
const PROTOCOL: u32 = 1;
/// The Pebble app's program, as its packages install it and as `cargo` builds it.
const PROGRAMS: [&str; 3] = ["Pebble", "pebble", "pebble-desktop"];

/// What goes to the app, in order: a method on its object and its one argument.
static TELLS: OnceLock<Mutex<Sender<(&'static str, String)>>> = OnceLock::new();

/// Tell the app something (`method` on its object): no answer is awaited.
pub(super) fn tell(method: &'static str, value: String) {
    if let Some(tells) = TELLS.get() {
        let _ = tells.lock().unwrap_or_else(|e| e.into_inner()).send((method, value));
    }
}

/// Answer at `com.cabbry.Pebble.Shell`, and pass what `heard` hears to the app.
pub(super) fn start(heard: Receiver<Heard>) -> zbus::Result<Connection> {
    let bus = zbus::blocking::connection::Builder::session()?
        .method_timeout(Duration::from_secs(2))
        .serve_at(PATH, Shell)?
        .serve_at(KWIN_PATH, Told)?
        .build()?;
    bus.request_name_with_flags(
        NAME,
        fdo::RequestNameFlags::ReplaceExisting | fdo::RequestNameFlags::AllowReplacement,
    )?;
    let (tells, told) = channel();
    let _ = TELLS.set(Mutex::new(tells));
    let to_app = bus.clone();
    std::thread::Builder::new().name("pebble-kde-tell".into()).spawn(move || send(&to_app, told))?;
    std::thread::Builder::new().name("pebble-kde-heard".into()).spawn(move || {
        for event in heard {
            match event {
                Heard::Key(key) => tell("Kept", serde_json::to_string(&key).unwrap_or_default()),
                Heard::Charge(event) => tell("Charge", charge_name(event).into()),
                // Scrolls reach the app, which hears them itself.
                Heard::Moving => {}
            }
        }
    })?;
    let watching = bus.clone();
    std::thread::Builder::new().name("pebble-kde-gone".into()).spawn(move || watch(&watching))?;
    Ok(bus)
}

fn charge_name(event: ChargeEvent) -> &'static str {
    match event {
        ChargeEvent::Down => "down",
        ChargeEvent::Up => "up",
        ChargeEvent::Cancel => "cancel",
    }
}

fn send(bus: &Connection, told: Receiver<(&'static str, String)>) {
    for (method, value) in told {
        let Some(app) = bridge().as_ref().and_then(|b| b.app.as_ref().map(|a| a.0.clone())) else { continue };
        if let Err(e) = bus.call_method(Some(app.as_str()), APP_PATH, Some(APP_INTERFACE), method, &(value,)) {
            eprintln!("Pebble (KDE): the app didn't take {method}: {e}");
        }
    }
}

/// The app leaving the bus unlinks it, as quitting does.
fn watch(bus: &Connection) {
    let Ok(dbus) = zbus::blocking::fdo::DBusProxy::new(bus) else { return };
    let Ok(changes) = dbus.receive_name_owner_changed() else { return };
    for change in changes {
        let Ok(args) = change.args() else { continue };
        if args.new_owner().is_some() {
            continue;
        }
        let gone = args.name().to_string();
        let mut guard = bridge();
        let Some(bridge) = guard.as_mut() else { continue };
        if bridge.app.as_ref().is_some_and(|a| a.0 == gone) {
            bridge.app = None;
            drop(guard);
            linked();
        }
    }
}

/// An app said Hello or left: whatever the Island showed is gone.
fn linked() {
    keys::raise(KeyLevel::None, 0, 0);
    compose::finish();
    field::forget();
    keyboard::forget();
}

/// Whether `header` comes from the app that said Hello.
fn from_app(header: &Header<'_>) -> fdo::Result<()> {
    let sender = header.sender().map(|s| s.to_string());
    let app = bridge().as_ref().and_then(|b| b.app.as_ref().map(|a| a.0.clone()));
    if sender.is_some() && sender == app { Ok(()) } else { Err(fdo::Error::AccessDenied("Say Hello first.".into())) }
}

/// A part of the screen relative to the Island's monitor, as Marks place it.
#[derive(Serialize, serde::Deserialize, Clone, Copy)]
struct Area {
    left: f64,
    top: f64,
    width: f64,
    height: f64,
}

fn area(rect: Rect, origin: (f64, f64)) -> Area {
    Area { left: rect.x - origin.0, top: rect.y - origin.1, width: rect.width, height: rect.height }
}

/// Where two parts of the screen meet, if they do.
fn meet(a: Area, b: Area) -> Option<Area> {
    let left = a.left.max(b.left);
    let top = a.top.max(b.top);
    let right = (a.left + a.width).min(b.left + b.width);
    let bottom = (a.top + a.height).min(b.top + b.height);
    (right > left && bottom > top).then_some(Area { left, top, width: right - left, height: bottom - top })
}

struct Shell;

#[interface(name = "com.cabbry.Pebble.Shell")]
impl Shell {
    async fn hello(
        &self,
        _protocol: u32,
        #[zbus(header)] header: Header<'_>,
        #[zbus(connection)] bus: &zbus::Connection,
    ) -> fdo::Result<u32> {
        let sender = header.sender().ok_or_else(|| fdo::Error::AccessDenied("Who's asking?".into()))?.to_owned();
        let dbus = fdo::DBusProxy::new(bus).await?;
        let pid = dbus.get_connection_unix_process_id(sender.clone().into()).await?;
        let program = std::fs::read_link(format!("/proc/{pid}/exe"))
            .ok()
            .and_then(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()))
            .unwrap_or_default();
        // Updated by its package while running, the program on disk is a new one.
        let program = program.strip_suffix(" (deleted)").unwrap_or(&program);
        if !PROGRAMS.contains(&program) {
            return Err(fdo::Error::AccessDenied(format!("{program} isn't Pebble.")));
        }
        // A newer start of Pebble takes over from the one before.
        if let Some(bridge) = bridge().as_mut() {
            bridge.app = Some((sender.to_string(), pid));
        }
        linked();
        Ok(PROTOCOL)
    }

    fn set_level(&self, level: String, count: u8, field: u64, #[zbus(header)] header: Header<'_>) -> fdo::Result<()> {
        from_app(&header)?;
        let level = serde_json::from_value::<KeyLevel>(serde_json::Value::String(level)).unwrap_or(KeyLevel::None);
        keys::raise(level, count, field);
        Ok(())
    }

    fn set_charge(&self, key: String, off: Vec<String>, #[zbus(header)] header: Header<'_>) -> fdo::Result<()> {
        from_app(&header)?;
        keys::set_charge_key(match key.as_str() {
            "Alt" => Some(ChargeKey::Alt),
            "AltRight" => Some(ChargeKey::AltRight),
            "Control" => Some(ChargeKey::Control),
            _ => None,
        });
        if let Some(bridge) = bridge().as_mut() {
            bridge.off.clone_from(&off);
        }
        field::recharge(&off);
        Ok(())
    }

    fn start_compose(&self, #[zbus(header)] header: Header<'_>) -> fdo::Result<()> {
        from_app(&header)?;
        compose::start();
        Ok(())
    }

    fn finish_compose(&self, #[zbus(header)] header: Header<'_>) -> fdo::Result<String> {
        from_app(&header)?;
        Ok(compose::finish())
    }

    fn replace(&self, edit: String, #[zbus(header)] header: Header<'_>) -> fdo::Result<String> {
        from_app(&header)?;
        Ok(wrote(edit::replace(&edit)))
    }

    fn capture(&self, limit: i32, #[zbus(header)] header: Header<'_>) -> fdo::Result<String> {
        from_app(&header)?;
        Ok(edit::capture(limit))
    }

    fn apply(&self, id: u64, text: String, insert: bool, #[zbus(header)] header: Header<'_>) -> fdo::Result<String> {
        from_app(&header)?;
        Ok(wrote(edit::apply(id, &text, insert)))
    }

    #[zbus(name = "Type")]
    fn type_text(&self, text: String, #[zbus(header)] header: Header<'_>) -> fdo::Result<String> {
        from_app(&header)?;
        Ok(wrote(edit::type_text(&text)))
    }

    fn pass_key(&self, key: String, #[zbus(header)] header: Header<'_>) -> fdo::Result<()> {
        from_app(&header)?;
        keyboard::pass(&key);
        Ok(())
    }

    /// Through Klipper, Plasma's clipboard, which may set it without a window of its own in focus.
    async fn copy(
        &self,
        text: String,
        #[zbus(header)] header: Header<'_>,
        #[zbus(connection)] bus: &zbus::Connection,
    ) -> fdo::Result<()> {
        from_app(&header)?;
        bus.call_method(
            Some("org.kde.klipper"),
            "/klipper",
            Some("org.kde.klipper.klipper"),
            "setClipboardContents",
            &(text,),
        )
        .await
        .map(|_| ())
        .map_err(|_| fdo::Error::Failed("Plasma's clipboard (Klipper) isn't running.".into()))
    }

    fn focus_island(&self, #[zbus(header)] header: Header<'_>) -> fdo::Result<bool> {
        from_app(&header)?;
        Ok(true)
    }

    fn release_island(&self, back: bool, #[zbus(header)] header: Header<'_>) -> fdo::Result<()> {
        from_app(&header)?;
        if back {
            window::activate_writing();
        }
        Ok(())
    }

    fn holds_island(&self, #[zbus(header)] header: Header<'_>) -> fdo::Result<bool> {
        from_app(&header)?;
        Ok(false)
    }

    fn show_island(&self, _shown: bool, #[zbus(header)] header: Header<'_>) -> fdo::Result<()> {
        from_app(&header)
    }

    /// The box Marks are for and where its window is, relative to the Island's monitor; null when none.
    #[zbus(name = "Box")]
    fn the_box(&self, #[zbus(header)] header: Header<'_>) -> fdo::Result<String> {
        from_app(&header)?;
        let found = window::active().filter(|a| !a.minimized).and_then(|active| {
            let output = active.output?;
            let (pid, path, scale) = caret::focused(&active)?;
            Some(serde_json::json!({
                "app": active.app(),
                "pid": pid,
                "path": path,
                "scale": scale,
                "window": area(active.client, (output.x, output.y)),
            }))
        });
        Ok(serde_json::to_string(&found).unwrap_or_default())
    }

    /// The parts of `frame` (relative to the Island's monitor) the windows in front of the box's cover.
    fn covers(&self, frame: String, #[zbus(header)] header: Header<'_>) -> fdo::Result<String> {
        from_app(&header)?;
        let own = bridge().as_ref().and_then(|b| b.app.as_ref().map(|a| a.1));
        let covers = window::active().filter(|a| !a.minimized).and_then(|active| {
            let output = active.output?;
            let frame: Area = serde_json::from_str(&frame).ok()?;
            let origin = (output.x, output.y);
            let above = active.above.iter().filter(|w| Some(w.pid) != own);
            Some(above.filter_map(|w| meet(area(w.frame, origin), frame)).collect::<Vec<_>>())
        });
        Ok(serde_json::to_string(&covers).unwrap_or_default())
    }
}

/// A write went through: the box is read again, as after a key.
fn wrote(error: String) -> String {
    if error.is_empty() {
        field::after_key();
    }
    error
}
