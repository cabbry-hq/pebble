//! The focused text box through the Accessibility API: the text around the
//! caret, where the word before it is on screen, and selecting a range to replace.

use std::cell::RefCell;
use std::collections::HashSet;
use std::time::{Duration, Instant};

use core_foundation::base::TCFType;
use core_foundation::boolean::CFBoolean;
use core_graphics::geometry::CGPoint;

use super::app::{self, App};
use super::ax::{Element, Range};
use crate::landing::{self, AtCaret};
use crate::words::is_word_char;

/// How much text either side of the caret the Island hears.
const BEFORE: isize = 64;
const AFTER: isize = 16;
/// How long a call into an app may take before it's given up on, so a hung app can't stall Pebble.
const TIMEOUT_SECONDS: f32 = 1.0;
/// How long macOS may take to write its own autocorrection once the selection moves.
const AUTOCORRECTED: Duration = Duration::from_millis(20);
/// How long an app may take to make a selection Pebble set, and how often that's checked.
const SELECT_WAIT: Duration = Duration::from_millis(150);
const SELECT_POLL: Duration = Duration::from_millis(10);

/// Browsers get the extension, which knows the page; the desktop app stays out of them.
/// Safari has no Pebble extension, so the desktop app works there.
const BROWSERS: &[&str] = &[
    "com.google.Chrome",
    "com.google.Chrome.beta",
    "com.google.Chrome.dev",
    "com.google.Chrome.canary",
    "com.microsoft.edgemac",
    "com.microsoft.edgemac.Beta",
    "com.microsoft.edgemac.Dev",
    "org.mozilla.firefox",
    "org.mozilla.firefoxdeveloperedition",
    "org.mozilla.nightly",
    "com.brave.Browser",
    "com.operasoftware.Opera",
    "com.vivaldi.Vivaldi",
    "company.thebrowser.Browser",
    "company.thebrowser.dia",
    "org.chromium.Chromium",
    "app.zen-browser.zen",
    "com.kagi.kagimacOS",
    "ru.yandex.desktop.yandex-browser",
];

/// The roles of boxes the writer types in.
const TEXT_ROLES: &[&str] = &["AXTextField", "AXTextArea", "AXComboBox"];
/// How far up a box's parents are looked through for a toolbar, a sheet or a dialog.
const HOME_DEPTH: usize = 12;

/// A spot on screen, in points from the top left of the main display.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ScreenRect {
    pub left: f64,
    pub top: f64,
    pub height: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Snapshot {
    /// The app's bundle identifier ("com.tinyspeck.slackmacgap"), which settings keep.
    pub app: String,
    /// The app's name as people know it.
    pub app_name: String,
    /// The window's title.
    pub title: String,
    pub before: String,
    pub after: String,
    pub word: Option<ScreenRect>,
    /// The caret, or near it.
    pub at: Option<ScreenRect>,
    /// Where the caret is in the box, and how long its text is, in UTF-16 units.
    pub offset: usize,
    pub length: usize,
}

pub struct Reader {
    system: Element,
    /// The processes already asked to build their accessibility tree.
    asked: RefCell<HashSet<i32>>,
    /// What the last read found, logged when it changes.
    found: RefCell<String>,
}

impl Reader {
    pub fn new() -> Self {
        let system = Element::system_wide();
        system.set_timeout(TIMEOUT_SECONDS);
        Self { system, asked: RefCell::new(HashSet::new()), found: RefCell::new(String::new()) }
    }

    /// The process of the app with focus. Electron and Chromium apps answer
    /// for it only once their tree is built, so the app in front stands in.
    pub fn focused_pid(&self) -> Option<i32> {
        self.system.element("AXFocusedApplication").and_then(|app| app.pid()).or_else(app::frontmost)
    }

    /// The process a click at `point` would reach.
    pub fn pid_at(&self, point: CGPoint) -> Option<i32> {
        self.system.at(point)?.pid()
    }

    /// The focused text box and its app, unless Pebble stays out of it (a
    /// password box, a browser, Pebble itself, no text at all), saying why.
    pub fn focus(&self) -> Result<(Element, App), String> {
        let pid = self.focused_pid().ok_or("no app has focus")?;
        if pid as u32 == std::process::id() {
            return Err("Pebble's own window has focus".into());
        }
        let app = app::of(pid).ok_or("no app name")?;
        let owner = Element::application(pid);
        if BROWSERS.contains(&app.id.as_str()) {
            return Err(format!("{} is a browser", app.name));
        }
        if let Some(what) = crate::stay_out::app(&app.id) {
            return Err(format!("{} is {what}", app.name));
        }
        self.ask_for_tree(pid, &owner);
        let el = owner.element("AXFocusedUIElement").ok_or_else(|| format!("nothing has focus in {}", app.name))?;
        let role = el.string("AXRole").unwrap_or_default();
        let subrole = el.string("AXSubrole").unwrap_or_default();
        if role == "AXSecureTextField" || subrole == "AXSecureTextField" {
            return Err("a password box has focus".into());
        }
        // A Find bar or a search box holds a query, not writing.
        if subrole == "AXSearchField" {
            return Err(format!("a search field in {}", app.name));
        }
        if !TEXT_ROLES.contains(&role.as_str()) && !el.settable("AXValue") {
            return Err(format!("no text box in {} ({role})", app.name));
        }
        match home(&el) {
            Home::Toolbar => return Err(format!("a box in a toolbar in {} (a setting)", app.name)),
            Home::Dialog if role == "AXTextField" => {
                return Err(format!("a field in a dialog in {} (a file name)", app.name));
            }
            _ => {}
        }
        if role != "AXTextArea"
            && let Some(word) = stay_out_of_field(&el)
        {
            return Err(format!("a field for {word:?} in {}, not writing", app.name));
        }
        if el.range("AXSelectedTextRange").is_none() {
            return Err(format!("no caret in {}", app.name));
        }
        Ok((el, app))
    }

    /// Electron and Chromium apps (Slack, Discord, Teams) build their
    /// accessibility tree only when asked: this asks, once per process.
    fn ask_for_tree(&self, pid: i32, owner: &Element) {
        if self.asked.borrow_mut().insert(pid) {
            let _ = owner.set("AXManualAccessibility", &CFBoolean::true_value().as_CFType());
        }
    }

    /// Log what a read found, once each time it changes: why Pebble reads no
    /// box, or which app's box it reads.
    fn log(&self, found: String) {
        if *self.found.borrow() != found {
            eprintln!("Pebble: {found}");
            self.found.replace(found);
        }
    }

    pub fn read(&self) -> Option<Snapshot> {
        let snap = self.snapshot();
        self.log(match &snap {
            Ok(snap) => format!("reading a box in {}", snap.app_name),
            Err(why) => format!("no box: {why}"),
        });
        snap.ok()
    }

    fn snapshot(&self) -> Result<Snapshot, String> {
        let (el, app) = self.focus()?;
        let caret = caret(&el).ok_or_else(|| format!("no caret in {}", app.name))?;
        let start = (caret - BEFORE).max(0);
        let before = text(&el, Range::new(start, caret - start))
            .ok_or_else(|| format!("no text before the caret in {}", app.name))?;
        let length = count(&el).unwrap_or(caret + AFTER);
        let after = text(&el, Range::new(caret, AFTER.min(length - caret).max(0))).unwrap_or_default();
        let word_units: usize = before.chars().rev().take_while(|c| is_word_char(*c)).map(char::len_utf16).sum();
        let word =
            if word_units > 0 { rect(&el, Range::new(caret - word_units as isize, word_units as isize)) } else { None };
        // Where a Charge points when there's no word: the character before the caret, or the caret itself.
        let last = before.chars().next_back().map_or(0, char::len_utf16) as isize;
        let at = word
            .or_else(|| if last > 0 { rect(&el, Range::new(caret - last, last)) } else { None })
            .or_else(|| rect(&el, Range::new(caret, 0)));
        let word = word.or(at.filter(|_| word_units > 0));
        let title = el.element("AXWindow").and_then(|w| w.string("AXTitle")).unwrap_or_default();
        let (offset, length) = (caret as usize, length.max(caret) as usize);
        Ok(Snapshot { app: app.id, app_name: app.name, title, before, after, word, at, offset, length })
    }

    /// Select the `before` UTF-16 units before the caret and the `after` after
    /// it if they read `expect`, to write `pick` over them. `false`: the box
    /// already reads `pick`, so there's nothing to write.
    pub fn select_around_caret(&self, before: usize, after: usize, expect: &str, pick: &str) -> Result<bool, String> {
        let gone = || "The text box isn't focused any more.".to_string();
        let changed = || "The text changed. Try again.".to_string();
        let (el, _) = self.focus().map_err(|_| gone())?;
        let caret = caret(&el).ok_or_else(gone)?;
        let range = Range::new(caret - before as isize, (before + after) as isize);
        if range.location < 0 || text(&el, range).as_deref() != Some(expect) {
            return Err(changed());
        }
        if select(&el, range).is_ok() {
            return Ok(true);
        }
        // Moving the selection makes macOS take its own pending autocorrection
        // of the word first, and put the caret back after it. The word it
        // wrote, starting where the old one did, is the one to replace now.
        if after > 0 || !expect.chars().all(is_word_char) {
            return Err("This app didn't let Pebble select the word.".into());
        }
        std::thread::sleep(AUTOCORRECTED);
        let (now, word) = word_before_caret(&el).ok_or_else(changed)?;
        if now.location != range.location {
            return Err(changed());
        }
        if word == pick {
            return Ok(false);
        }
        select(&el, now).map_err(|()| "This app didn't let Pebble select the word.".to_string())?;
        Ok(true)
    }

    /// Put the caret back where `select_around_caret` found it, `after` characters
    /// before the selection's end: a pick given up on mustn't leave the word
    /// selected for the next key to replace.
    pub fn unselect(&self, after: usize) {
        let Ok((el, _)) = self.focus() else { return };
        let Some(selected) = el.range("AXSelectedTextRange") else { return };
        let at = (selected.location + selected.length - after as isize).max(0);
        let _ = el.set_range("AXSelectedTextRange", Range::new(at, 0));
    }

    /// What the box shows at its caret, read far enough back to see a paste of `text` land.
    pub fn at_caret(&self, text_sent: &str) -> Option<AtCaret> {
        let (el, _) = self.focus().ok()?;
        let caret = caret(&el)?;
        let back = (landing::reach(text_sent) as isize).min(caret);
        let before = text(&el, Range::new(caret - back, back))?;
        Some(AtCaret { before, selected: el.string("AXSelectedText").unwrap_or_default() })
    }
}

/// Why a one-line box holds no writing (an address, a search, a code), read
/// from what it says about itself.
fn stay_out_of_field(el: &Element) -> Option<String> {
    const LABELS: &[&str] =
        &["AXTitle", "AXDescription", "AXPlaceholderValue", "AXIdentifier", "AXDOMIdentifier", "AXHelp"];
    let labels: Vec<String> = LABELS.iter().filter_map(|name| el.string(name)).collect();
    crate::stay_out::field(labels.iter().map(String::as_str))
}

/// Where a box sits, from its parents.
enum Home {
    /// A toolbar: its boxes hold a setting (LibreOffice's font name and size are
    /// text areas in combo boxes there), never writing.
    Toolbar,
    /// A sheet or a dialog (Save As, Open, Print): a one-line box there holds a
    /// file name or a setting, and a Mark or a pick could rename a file.
    Dialog,
    Window,
}

fn home(el: &Element) -> Home {
    let mut up = el.element("AXParent");
    for _ in 0..HOME_DEPTH {
        let Some(parent) = up else { break };
        match parent.string("AXRole").as_deref() {
            Some("AXToolbar") => return Home::Toolbar,
            Some("AXSheet") => return Home::Dialog,
            Some("AXWindow") => {
                let subrole = parent.string("AXSubrole").unwrap_or_default();
                let dialog = subrole == "AXDialog" || subrole == "AXSystemDialog";
                return if dialog { Home::Dialog } else { Home::Window };
            }
            _ => {}
        }
        up = parent.element("AXParent");
    }
    Home::Window
}

/// The word right before the caret, and where it is.
fn word_before_caret(el: &Element) -> Option<(Range, String)> {
    let caret = caret(el)?;
    let start = (caret - BEFORE).max(0);
    let before = text(el, Range::new(start, caret - start))?;
    let word: String = {
        let mut chars: Vec<char> = before.chars().rev().take_while(|c| is_word_char(*c)).collect();
        chars.reverse();
        chars.into_iter().collect()
    };
    let units = word.encode_utf16().count() as isize;
    (units > 0).then(|| (Range::new(caret - units, units), word))
}

/// Where typing goes: the end of the selection, as on Windows.
pub fn caret(el: &Element) -> Option<isize> {
    Some(el.range("AXSelectedTextRange")?.end())
}

/// How long the box's text is, in UTF-16 units.
pub fn count(el: &Element) -> Option<isize> {
    let n = el.number("AXNumberOfCharacters").map(|n| n as isize);
    n.or_else(|| el.string("AXValue").map(|v| v.encode_utf16().count() as isize))
}

/// The text in `range`: asked for directly, or else cut from the whole value.
pub fn text(el: &Element, range: Range) -> Option<String> {
    if range.length <= 0 {
        return Some(String::new());
    }
    el.string_for(range).or_else(|| {
        let units: Vec<u16> = el.string("AXValue")?.encode_utf16().collect();
        let start = usize::try_from(range.location).ok()?;
        let end = usize::try_from(range.end()).ok()?.min(units.len());
        Some(String::from_utf16_lossy(units.get(start..end)?))
    })
}

/// Select `range`, and check the app did: some accept the selection and don't
/// make it, and Chromium makes it a moment later.
pub fn select(el: &Element, range: Range) -> Result<(), ()> {
    el.set_range("AXSelectedTextRange", range).map_err(|_| ())?;
    let until = Instant::now() + SELECT_WAIT;
    loop {
        if el.range("AXSelectedTextRange") == Some(range) {
            return Ok(());
        }
        if Instant::now() > until {
            return Err(());
        }
        std::thread::sleep(SELECT_POLL);
    }
}

/// Where `range` starts on screen: its left, top and height.
fn rect(el: &Element, range: Range) -> Option<ScreenRect> {
    let bounds = el.bounds_for(range)?;
    (bounds.size.height > 0.0).then_some(ScreenRect {
        left: bounds.origin.x,
        top: bounds.origin.y,
        height: bounds.size.height,
    })
}
