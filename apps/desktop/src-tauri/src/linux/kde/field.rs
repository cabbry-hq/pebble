//! The focused box as the app hears it (`Shown` in `linux/mod.rs`, the same
//! as the GNOME extension's `readField`): which app, the text around the
//! caret, and where the caret is relative to its screen. Read a moment after
//! anything changes, so a burst of keys is read once, and told to the app
//! only when it changed.

use std::sync::Mutex;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::json;

use super::caret::{self, Spot};
use super::stay_out::stay_out;
use super::window::{self, Active};
use super::{Around, bridge, shell};
use crate::keys;

/// How long a change settles before the box is read: a burst of keys is read once.
pub(super) const SETTLE: Duration = Duration::from_millis(15);
/// After a key reaches the app, the box is read once the app has taken it...
const AFTER_KEY: Duration = Duration::from_millis(35);
/// ...and once more a little later, for an app slow to say.
const CONFIRM: Duration = Duration::from_millis(120);

/// Input method purposes (`zwp_text_input_v1`'s) Pebble stays out of: passwords and terminals.
const PASSWORD: u32 = 8;
const TERMINAL: u32 = 12;
/// Hints for a box whose text is secret: hidden, or sensitive.
const SECRET: u32 = 0x40 | 0x80;

static READS: Mutex<Option<Sender<Instant>>> = Mutex::new(None);
/// The box last told to the app, as sent.
static LAST: Mutex<String> = Mutex::new(String::new());
/// The app of the box read last, out of date or not: where a Charge would start.
static APP: Mutex<Option<String>> = Mutex::new(None);

pub(super) fn start() {
    let (tx, rx) = channel();
    *READS.lock().unwrap_or_else(|e| e.into_inner()) = Some(tx);
    let _ = std::thread::Builder::new().name("pebble-kde-field".into()).spawn(move || reader(rx));
}

/// Read the box `after` from now, unless a read is already due by then.
pub(super) fn read_in(after: Duration) {
    if let Some(reads) = READS.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
        let _ = reads.send(Instant::now() + after);
    }
}

/// A key reached the app: read once it has taken it, and once more later.
pub(super) fn after_key() {
    read_in(AFTER_KEY);
    read_in(CONFIRM);
}

/// The writer turned Pebble off in `off`: whether a Charge starts in the box read last.
pub(super) fn recharge(off: &[String]) {
    let app = APP.lock().unwrap_or_else(|e| e.into_inner());
    keys::set_chargeable(app.as_ref().is_some_and(|a| !off.contains(a)));
}

/// The box is told again from scratch (a new app said Hello).
pub(super) fn forget() {
    LAST.lock().unwrap_or_else(|e| e.into_inner()).clear();
    read_in(Duration::ZERO);
}

fn reader(reads: Receiver<Instant>) {
    let mut due: Vec<Instant> = Vec::new();
    loop {
        let next = due.iter().min().copied();
        let got = match next {
            Some(at) => reads.recv_timeout(at.saturating_duration_since(Instant::now())),
            None => reads.recv().map_err(|_| std::sync::mpsc::RecvTimeoutError::Disconnected),
        };
        match got {
            Ok(at) => due.push(at),
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => return,
        }
        let now = Instant::now();
        if due.iter().any(|&at| at <= now) {
            // Every read due by now is this one; later ones stay due.
            due.retain(|&at| at > now);
            read();
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Shown {
    app: String,
    app_name: String,
    title: String,
    text: String,
    cursor: usize,
    anchor: usize,
    caret: Option<serde_json::Value>,
    word: Option<serde_json::Value>,
    access: Option<serde_json::Value>,
    monitor: Option<serde_json::Value>,
}

/// UTF-16 units in the first `bytes` bytes of `text`.
fn units(text: &str, bytes: usize) -> usize {
    text.get(..bytes).map_or(0, |s| s.encode_utf16().count())
}

/// The letters, digits and apostrophes `before` ends with: the word being written, in characters.
fn word_length(before: &str) -> usize {
    before.chars().rev().take_while(|c| c.is_alphanumeric() || matches!(c, '\'' | '’')).count()
}

/// A line's height where only the caret's foot is known.
const LINE: f64 = 20.0;

/// Where the caret is when the box's accessibility tree can't say: its foot is
/// where KWin put the bridge's input panel (`panel`). The word before it is
/// taken to start there too.
fn under_panel(active: &Active) -> Option<caret::Found> {
    let panel = active.panel?;
    let caret = Spot { x: panel.x, y: panel.y - LINE, height: LINE };
    Some(caret::Found { caret, word: caret, pid: active.pid, path: String::new() })
}

/// The box as the app hears it, or None where Pebble has nothing to do.
fn shown(around: &Around, purpose: u32, hint: u32, active: &Active, own: Option<u32>) -> Option<Shown> {
    if own == Some(active.pid) || purpose == PASSWORD || purpose == TERMINAL || hint & SECRET != 0 {
        return None;
    }
    // Browsers have Pebble's browser extension; the rest hold no prose (`stay-out.js`).
    if stay_out(active.names()).is_some() {
        return None;
    }
    let before = &around.text[..around.cursor];
    let found = caret::read(active, word_length(before)).or_else(|| under_panel(active));
    let output = active.output;
    let place = |spot: Spot, origin: (f64, f64)| json!({ "left": spot.x - origin.0, "top": spot.y - origin.1, "height": spot.height });
    let (caret, word, access, monitor) = match (found, output) {
        (Some(found), Some(o)) => (
            Some(place(found.caret, (o.x, o.y))),
            Some(place(found.word, (o.x, o.y))),
            // Marks ask the box through its accessibility path, where it has one.
            (!found.path.is_empty()).then(|| json!({ "pid": found.pid, "path": found.path })),
            Some(json!({ "index": o.index, "x": o.x, "y": o.y, "width": o.width, "height": o.height })),
        ),
        _ => (None, None, None, None),
    };
    Some(Shown {
        app: active.app(),
        app_name: active.ids.get(1).cloned().flatten().unwrap_or_default(),
        title: active.caption.clone(),
        text: around.text.clone(),
        cursor: units(&around.text, around.cursor),
        anchor: units(&around.text, around.anchor),
        caret,
        word,
        access,
        monitor,
    })
}

/// Read the box and tell the app if it changed; unchanged, what the Island shows still holds.
fn read() {
    let (context, stale, own, off) = {
        let mut guard = bridge();
        let Some(bridge) = guard.as_mut() else { return };
        if bridge.app.is_none() {
            return;
        }
        let stale = bridge.stale();
        let context = bridge.context.as_ref().and_then(|c| Some((c.around.clone()?, c.purpose, c.hint)));
        (context, stale, bridge.app.as_ref().map(|a| a.1), bridge.off.clone())
    };
    let active = window::active().filter(|a| !a.minimized);
    let field = match (context, active) {
        (Some((around, purpose, hint)), Some(active)) => shown(&around, purpose, hint, &active, own),
        _ => None,
    };
    let chargeable = field.as_ref().is_some_and(|f| !off.contains(&f.app));
    APP.lock().unwrap_or_else(|e| e.into_inner()).clone_from(&field.as_ref().map(|f| f.app.clone()));
    // Out of date, the box isn't offered to the app (no Candidates for text it no longer
    // has), but it's still there: a Charge can start in it, as after Ctrl+A.
    let (field, stale) = if stale { (None, field) } else { (field, None) };
    let sent = serde_json::to_string(&(&field, &stale)).unwrap_or_default();
    let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
    if *last == sent {
        keys::same_field();
        return;
    }
    last.clone_from(&sent);
    drop(last);
    let seq = keys::new_field();
    keys::set_chargeable(chargeable);
    shell::tell("Field", json!({ "seq": seq, "field": field, "stale": stale }).to_string());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_the_word_before_the_caret() {
        assert_eq!(word_length("I recie"), 5);
        assert_eq!(word_length("don’t"), 5);
        assert_eq!(word_length("end. "), 0);
    }

    #[test]
    fn counts_utf16_units_from_bytes() {
        assert_eq!(units("a😀b", 5), 3);
        assert_eq!(units("abc", 2), 2);
    }
}
