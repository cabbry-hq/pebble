//! The line to Pebble's GNOME Shell extension (`apps/gnome-extension`), over
//! the session D-Bus. The extension answers at `com.cabbry.Pebble.Shell`;
//! Pebble says Hello, and from then on the extension tells Pebble (and Pebble
//! alone) about the focused box, the keys the Island keeps and the Charge key,
//! by calling the object served here, `/com/cabbry/Pebble/App`.
//!
//! Every call to the extension goes through one thread, in order: "a
//! Composer is opening" must reach it before "the Composer has the keyboard".
//! The extension goes away when the screen locks and comes back when it
//! unlocks, and Pebble says Hello again each time it comes.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use zbus::blocking::{Connection, connection, fdo::DBusProxy};
use zbus::{interface, proxy};

/// What the extension and Pebble say to each other; raised with it (`PROTOCOL` in `link.js`).
const PROTOCOL: u32 = 1;
const SHELL: &str = "com.cabbry.Pebble.Shell";
/// How long a call waits for the extension.
const WAIT: Duration = Duration::from_secs(3);
/// What a call says when nothing answers at the other end.
fn off() -> &'static str {
    if super::layer::kde() {
        "Pebble isn't Plasma's input method. Open Pebble's settings to turn it on."
    } else {
        "Pebble's GNOME extension isn't on. Open Pebble's settings to turn it on."
    }
}

#[proxy(
    interface = "com.cabbry.Pebble.Shell",
    default_service = "com.cabbry.Pebble.Shell",
    default_path = "/com/cabbry/Pebble/Shell"
)]
pub trait Shell {
    fn hello(&self, protocol: u32) -> zbus::Result<u32>;
    fn set_level(&self, level: &str, count: u8, field: u64) -> zbus::Result<()>;
    fn set_charge(&self, key: &str, off: &[String]) -> zbus::Result<()>;
    fn start_compose(&self) -> zbus::Result<()>;
    fn finish_compose(&self) -> zbus::Result<String>;
    fn replace(&self, edit: &str) -> zbus::Result<String>;
    fn capture(&self, limit: i32) -> zbus::Result<String>;
    fn apply(&self, id: u64, text: &str, insert: bool) -> zbus::Result<String>;
    #[zbus(name = "Type")]
    fn type_text(&self, text: &str) -> zbus::Result<String>;
    fn pass_key(&self, key: &str) -> zbus::Result<()>;
    fn copy(&self, text: &str) -> zbus::Result<()>;
    fn focus_island(&self) -> zbus::Result<bool>;
    fn release_island(&self, back: bool) -> zbus::Result<()>;
    /// The box Marks are for (`boxOf` in `marks.js`), as JSON.
    #[zbus(name = "Box")]
    fn the_box(&self) -> zbus::Result<String>;
    fn covers(&self, frame: &str) -> zbus::Result<String>;
    /// Whether the extension shows and hides the Island's window itself (GNOME 46 to 48).
    fn holds_island(&self) -> zbus::Result<bool>;
    fn show_island(&self, shown: bool) -> zbus::Result<()>;
}

/// What the extension tells Pebble; `super` turns it into the Island's events.
pub trait Heard: Send + Sync + 'static {
    fn field(&self, json: &str);
    fn kept(&self, json: &str);
    fn charge(&self, event: &str);
}

struct App(Arc<dyn Heard>);

#[interface(name = "com.cabbry.Pebble.App")]
impl App {
    fn field(&self, json: String) {
        self.0.field(&json);
    }
    fn kept(&self, json: String) {
        self.0.kept(&json);
    }
    fn charge(&self, event: String) {
        self.0.charge(&event);
    }
}

type Job = Box<dyn FnOnce(&ShellProxyBlocking<'static>) + Send>;

enum Msg {
    Run(Job),
    /// The extension came (or came back): say Hello.
    Hello,
}

static JOBS: OnceLock<Mutex<Sender<Msg>>> = OnceLock::new();
static LINKED: AtomicBool = AtomicBool::new(false);
static HOLDS: AtomicBool = AtomicBool::new(false);
/// Called once the extension says it holds the Island: the window maps then, not as the first
/// Island shows mid-word, as the keyboard it takes once comes back only a moment later.
static ON_HOLD: OnceLock<Box<dyn Fn() + Send + Sync>> = OnceLock::new();

pub fn on_hold(then: impl Fn() + Send + Sync + 'static) {
    let _ = ON_HOLD.set(Box::new(then));
}
/// Said again after each Hello: the Charge key and the apps it's off in.
static CHARGE: Mutex<Option<(String, Vec<String>)>> = Mutex::new(None);

/// Whether the Island's window stays mapped, and the extension shows and hides it. Mapped
/// again it would be a new window, which GNOME puts in the screen's corner, and which takes
/// the keyboard before GNOME 49.
pub fn holds_island() -> bool {
    HOLDS.load(Ordering::SeqCst)
}

/// Whether the extension is on and answering Pebble.
pub fn linked() -> bool {
    LINKED.load(Ordering::SeqCst)
}

/// Serve Pebble's object and start the thread that talks to the extension.
pub fn start(heard: impl Heard) -> zbus::Result<()> {
    let heard: Arc<dyn Heard> = Arc::new(heard);
    // A call the other end never answers gives up, so the calls after it still go.
    let bus = connection::Builder::session()?
        .method_timeout(WAIT)
        .serve_at("/com/cabbry/Pebble/App", App(heard.clone()))?
        .build()?;
    let (tx, rx) = channel();
    let _ = JOBS.set(Mutex::new(tx.clone()));
    let watching = bus.clone();
    std::thread::Builder::new()
        .name("pebble-gnome".into())
        .spawn(move || run(bus, rx))
        .map_err(|e| zbus::Error::Failure(e.to_string()))?;
    // The extension's name changing hands: it came, went or came back.
    std::thread::Builder::new()
        .name("pebble-gnome-watch".into())
        .spawn(move || watch(watching, tx, heard))
        .map_err(|e| zbus::Error::Failure(e.to_string()))?;
    Ok(())
}

fn run(bus: Connection, jobs: Receiver<Msg>) {
    let Ok(shell) = ShellProxyBlocking::new(&bus) else {
        eprintln!("Pebble: no line to GNOME Shell");
        return;
    };
    hello(&shell);
    for msg in jobs {
        match msg {
            Msg::Run(job) => job(&shell),
            Msg::Hello => hello(&shell),
        }
    }
}

fn hello(shell: &ShellProxyBlocking<'static>) {
    match shell.hello(PROTOCOL) {
        Ok(theirs) => {
            if theirs != PROTOCOL {
                eprintln!("Pebble: the GNOME extension speaks version {theirs}, Pebble {PROTOCOL}");
            }
            LINKED.store(true, Ordering::SeqCst);
            // On GNOME, any extension that answers can show and hide the Island, whatever it
            // says: one from before this version, still running until the writer signs in
            // again, says no on GNOME 49 and later. One from before the question holds nothing.
            // On KDE the Island is a layer, shown and hidden by Pebble itself.
            let holds = if super::layer::kde() { false } else { shell.holds_island().is_ok() };
            HOLDS.store(holds, Ordering::SeqCst);
            if holds && let Some(then) = ON_HOLD.get() {
                then();
            }
            let charge = CHARGE.lock().map(|c| c.clone()).unwrap_or_default();
            if let Some((key, off)) = charge {
                let _ = shell.set_charge(&key, &off);
            }
        }
        Err(e) => {
            LINKED.store(false, Ordering::SeqCst);
            eprintln!("Pebble: the GNOME extension isn't answering: {e}");
        }
    }
}

fn watch(bus: Connection, jobs: Sender<Msg>, heard: Arc<dyn Heard>) {
    let Ok(dbus) = DBusProxy::new(&bus) else { return };
    let Ok(changes) = dbus.receive_name_owner_changed_with_args(&[(0, SHELL)]) else { return };
    for change in changes {
        let came = change.args().is_ok_and(|args| args.new_owner().is_some());
        if came {
            let _ = jobs.send(Msg::Hello);
        } else if LINKED.swap(false, Ordering::SeqCst) {
            // Gone (the screen locked, or it was turned off): what the Island showed for it goes.
            // HOLDS stays: a held Island unmapped now would take the keyboard as it maps again.
            heard.field(r#"{"seq":0,"field":null}"#);
        }
    }
}

/// Say Hello again: the extension forgets the box it last told and reads it anew.
pub fn hello_again() {
    let _ = send(Msg::Hello);
}

fn send(msg: Msg) -> Result<(), String> {
    let jobs = JOBS.get().ok_or(off())?.lock().map_err(|_| off())?;
    jobs.send(msg).map_err(|_| off().to_string())
}

/// Ask the extension and wait for its answer.
pub fn ask<T: Send + 'static>(
    work: impl FnOnce(&ShellProxyBlocking<'static>) -> zbus::Result<T> + Send + 'static,
) -> Result<T, String> {
    let (reply, answer) = channel();
    send(Msg::Run(Box::new(move |shell| {
        let _ = reply.send(work(shell));
    })))?;
    match answer.recv_timeout(WAIT) {
        Ok(Ok(value)) => Ok(value),
        Ok(Err(e)) => Err(explain(e)),
        Err(_) if super::layer::kde() => Err("Pebble's input method didn't answer in time.".into()),
        Err(_) => Err("GNOME Shell didn't answer in time.".into()),
    }
}

/// Tell the extension something, in order with everything else; no answer is awaited.
pub fn tell(work: impl FnOnce(&ShellProxyBlocking<'static>) -> zbus::Result<()> + Send + 'static) {
    let _ = send(Msg::Run(Box::new(move |shell| {
        if let Err(e) = work(shell)
            && linked()
        {
            eprintln!("Pebble: the GNOME extension didn't take a call: {e}");
        }
    })));
}

/// The Charge key and the apps it's off in, kept to say again after each Hello.
pub fn set_charge(key: &str, off: Vec<String>) {
    if let Ok(mut charge) = CHARGE.lock() {
        *charge = Some((key.to_string(), off.clone()));
    }
    let key = key.to_string();
    tell(move |shell| shell.set_charge(&key, &off));
}

/// An error from the extension, as the writer reads it.
fn explain(e: zbus::Error) -> String {
    match e {
        zbus::Error::MethodError(name, Some(message), _) if name.starts_with("com.cabbry.Pebble.Error") => message,
        _ if !linked() => off().into(),
        e => e.to_string(),
    }
}
