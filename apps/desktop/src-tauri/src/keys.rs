//! The key level and the Charge, the same on every OS: the platform's keyboard
//! hook (Windows) or event tap (macOS) says what was pressed, and this decides
//! whether the Island keeps it.
//!
//! The level belongs here. The webview raises it for the field it was shown
//! (`raise`, checked against `FIELD`); anything that may have moved on from
//! there (a new field, a key or click that reached the app) drops it.
//!
//! The Charge key, held alone, starts a Charge; released alone it ends one;
//! anything else meanwhile calls it off.

// Only `raise` is reached where there's no keyboard to watch.
#![cfg_attr(not(any(windows, target_os = "macos")), allow(dead_code))]

use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, AtomicU8, AtomicU64, Ordering};
use std::sync::mpsc::Sender;

use crate::native::{ChargeEvent, ChargeKey, IslandKey, KeyLevel};

pub const NONE: u8 = 0;
pub const OFFERING: u8 = 1;
pub const PICKING: u8 = 2;
pub const REWRITES: u8 = 3;
/// Only Esc, to stop a Charge or the Rewrites being written.
pub const ESCAPE: u8 = 4;
/// Candidates show with the first one selected ("Select the first suggestion"):
/// as `OFFERING`, and Enter takes it.
pub const SELECTED: u8 = 5;
/// A Composer is opening: every key is kept for it (see `compose`).
pub const COMPOSING: u8 = 6;

static LEVEL: AtomicU8 = AtomicU8::new(NONE);
/// The level the webview last set for the current field, for `same_field` to restore.
static RAISED: AtomicU8 = AtomicU8::new(NONE);
/// How many Candidates the digits can pick from.
static COUNT: AtomicU8 = AtomicU8::new(0);
/// The field the webview last heard about; it may raise the level only for that one.
static FIELD: AtomicU64 = AtomicU64::new(0);

/// The Charge key the webview set: none, either Alt (Option), the right one, or either Control.
static CHARGE: AtomicU8 = AtomicU8::new(CHARGE_OFF);
const CHARGE_OFF: u8 = 0;
const CHARGE_ALT: u8 = 1;
const CHARGE_ALT_RIGHT: u8 = 2;
const CHARGE_CONTROL: u8 = 3;
/// The box read last is one a Charge works in (a text box, not in an app the writer turned Pebble off for).
/// Elsewhere the Charge key is left alone.
static CHARGEABLE: AtomicBool = AtomicBool::new(false);

/// Where the Charge key is: up, down alone, or down but called off by another key or a click.
const IDLE: u8 = 0;
const ALONE: u8 = 1;
const SPOILED: u8 = 2;
static HOLD: AtomicU8 = AtomicU8::new(IDLE);

/// What the Island hears from the keyboard and the pointer: a key kept for
/// it, the Charge key, or the text on screen starting to move.
pub enum Heard {
    Key(IslandKey),
    Charge(ChargeEvent),
    Moving,
}

/// When the Island last heard `Moving`, in ms since the epoch: a scroll or a
/// drag sends many events, and the Island needs to hear only that it goes on.
static MOVED_AT: AtomicU64 = AtomicU64::new(0);
const MOVING_EVERY_MS: u64 = 150;

static HEARD: OnceLock<Sender<Heard>> = OnceLock::new();

/// Where kept keys and the Charge go: straight to the Island, never behind a slow read of the box.
pub fn start(heard: Sender<Heard>) {
    let _ = HEARD.set(heard);
}

fn heard(event: Heard) {
    if let Some(heard) = HEARD.get() {
        let _ = heard.send(event);
    }
}

/// A scroll or a drag: the Marks hide until the box is read again.
pub fn moving() {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
    let last = MOVED_AT.load(Ordering::SeqCst);
    if now.saturating_sub(last) >= MOVING_EVERY_MS
        && MOVED_AT.compare_exchange(last, now, Ordering::SeqCst, Ordering::SeqCst).is_ok()
    {
        heard(Heard::Moving);
    }
}

/// Which key Charges, from the setting (`ChargeKey` in the shared settings); `None` turns Charging off.
pub fn set_charge_key(key: Option<ChargeKey>) {
    let n = match key {
        None => CHARGE_OFF,
        Some(ChargeKey::Alt) => CHARGE_ALT,
        Some(ChargeKey::AltRight) => CHARGE_ALT_RIGHT,
        Some(ChargeKey::Control) => CHARGE_CONTROL,
    };
    CHARGE.store(n, Ordering::SeqCst);
}

/// The Charge key the setting names.
pub fn charge_key() -> Option<ChargeKey> {
    match CHARGE.load(Ordering::SeqCst) {
        CHARGE_ALT => Some(ChargeKey::Alt),
        CHARGE_ALT_RIGHT => Some(ChargeKey::AltRight),
        CHARGE_CONTROL => Some(ChargeKey::Control),
        _ => None,
    }
}

/// Whether the box read last is one a Charge works in.
pub fn set_chargeable(yes: bool) {
    CHARGEABLE.store(yes, Ordering::SeqCst);
}

/// A new field is going to the webview: keys go to the app until it answers for this one
/// (unless a Composer is opening, which the keys wait for whatever has focus meanwhile).
pub fn new_field() -> u64 {
    if !crate::compose::opening() {
        LEVEL.store(NONE, Ordering::SeqCst);
        RAISED.store(NONE, Ordering::SeqCst);
    }
    FIELD.fetch_add(1, Ordering::SeqCst) + 1
}

/// The field the webview last heard about.
pub fn current_field() -> u64 {
    FIELD.load(Ordering::SeqCst)
}

/// A read found the field as it was (the key that reached the app changed
/// nothing): what the Island shows still holds, and so do its keys.
pub fn same_field() {
    LEVEL.store(RAISED.load(Ordering::SeqCst), Ordering::SeqCst);
}

/// The webview's level for field `seq`. Lowering always holds; raising only for the current field.
/// While a Composer opens, none does: what the Island showed before it comes late, and the keys are the Composer's.
pub fn raise(level: KeyLevel, count: u8, seq: u64) {
    let n = match level {
        KeyLevel::None => NONE,
        KeyLevel::Offering => OFFERING,
        KeyLevel::Picking => PICKING,
        KeyLevel::Rewrites => REWRITES,
        KeyLevel::Escape => ESCAPE,
        KeyLevel::Selected => SELECTED,
    };
    // A Composer opening keeps its keys until it has the keyboard, whatever the Island shows meanwhile.
    if crate::compose::opening() {
        return;
    }
    if n == NONE || seq == FIELD.load(Ordering::SeqCst) {
        COUNT.store(count, Ordering::SeqCst);
        RAISED.store(n, Ordering::SeqCst);
        LEVEL.store(n, Ordering::SeqCst);
    }
}

pub fn level() -> u8 {
    LEVEL.load(Ordering::SeqCst)
}

/// Set the level from here (`compose`), for the field as it is.
pub fn set_level(n: u8) {
    RAISED.store(n, Ordering::SeqCst);
    LEVEL.store(n, Ordering::SeqCst);
}

/// A key reached the app: what the Island shows may be out of date until the box is read again.
pub fn drop_level() {
    LEVEL.store(NONE, Ordering::SeqCst);
}

/// A key as the platform read it: which one, and what it types.
pub enum Pressed {
    Tab,
    Esc,
    Enter,
    Backspace,
    Space,
    Left,
    Right,
    Up,
    Down,
    /// A key that types this digit in the writer's layout, on the top row or the keypad.
    Digit(u8),
    Other,
}

/// The Island key `pressed` is at `level`, if the Island wants it. As in the
/// extension: Tab and Esc while Candidates show, and Enter when the first is
/// selected; in Pick Mode also the digits up to the number of Candidates,
/// Enter, Space and the arrows. Over Rewrites:
/// Tab, the up and down arrows, Enter, Esc and the digits, and any other key
/// that types a character (`typed`), which starts an Instruction. While a
/// Rewrite is on its way, Esc alone. Never with Control, Alt (Option),
/// Windows or Command held (`chord`), nor Enter with Shift (a new line).
pub fn island_key(
    pressed: Pressed,
    shift: bool,
    chord: bool,
    level: u8,
    typed: impl FnOnce() -> Option<String>,
) -> Option<IslandKey> {
    if level == NONE || chord {
        return None;
    }
    if level == ESCAPE {
        return matches!(pressed, Pressed::Esc).then_some(IslandKey::Esc);
    }
    if level == REWRITES {
        match pressed {
            Pressed::Up => return Some(IslandKey::Up),
            Pressed::Down => return Some(IslandKey::Down),
            Pressed::Left | Pressed::Right => return None,
            _ => {}
        }
    }
    let picking = level == PICKING || level == REWRITES;
    match pressed {
        Pressed::Digit(digit) if picking && !shift => {
            (digit <= COUNT.load(Ordering::SeqCst)).then_some(IslandKey::Digit { digit })
        }
        Pressed::Tab => Some(IslandKey::Tab { shift }),
        Pressed::Esc => Some(IslandKey::Esc),
        Pressed::Enter if (picking || level == SELECTED) && !shift => Some(IslandKey::Enter),
        Pressed::Space if level == PICKING && !shift => Some(IslandKey::Space),
        Pressed::Left if picking => Some(IslandKey::Left),
        Pressed::Right if picking => Some(IslandKey::Right),
        _ if level == REWRITES => typed().map(|text| IslandKey::Text { text }),
        _ => None,
    }
}

/// The Island keeps `key`, pressed at `level`: it goes to the webview, and the
/// level becomes what it will be once the webview answers, since the next key may come first.
pub fn keep(key: IslandKey, level: u8) {
    let next = match key {
        IslandKey::Tab { .. } | IslandKey::Up | IslandKey::Down if level == REWRITES => REWRITES,
        IslandKey::Tab { .. } | IslandKey::Left | IslandKey::Right => PICKING,
        IslandKey::Esc if level == PICKING => OFFERING,
        _ => NONE,
    };
    // Typing over Rewrites opens the Composer: the keys that follow are kept for it.
    if matches!(key, IslandKey::Text { .. }) && level == REWRITES {
        crate::compose::start();
    } else {
        set_level(next);
    }
    heard(Heard::Key(key));
}

/// The Charge key went down. `alone`: no other modifier is held (Alt+Tab,
/// Ctrl+C and AltGr, which holds the left Control too, are not a Charge).
pub fn charge_down(alone: bool) {
    // Held, the key repeats: the Charge started with the first press.
    if HOLD.load(Ordering::SeqCst) == IDLE {
        let alone = alone && CHARGEABLE.load(Ordering::SeqCst);
        HOLD.store(if alone { ALONE } else { SPOILED }, Ordering::SeqCst);
        if alone {
            heard(Heard::Charge(ChargeEvent::Down));
        }
    }
}

/// The Charge key came up. True when it was a Charge, which the Island now hears end.
pub fn charge_up() -> bool {
    if HOLD.swap(IDLE, Ordering::SeqCst) != ALONE {
        return false;
    }
    heard(Heard::Charge(ChargeEvent::Up));
    true
}

/// The Charge key is down alone.
pub fn charging() -> bool {
    HOLD.load(Ordering::SeqCst) == ALONE
}

/// Something other than the Charge key happened while it was down: no Charge.
pub fn spoil_charge() {
    if HOLD.swap(SPOILED, Ordering::SeqCst) == ALONE {
        heard(Heard::Charge(ChargeEvent::Cancel));
    }
}

/// A release the platform never reported (focus handed over while the key is
/// down, as when the Composer opens over Rewrites) would leave the key down
/// here for good, and the next Charge spoiled. Before each key, the keyboard's
/// own word (`held`) settles it: if the key is up, so is the hold. The
/// Island still thinks the key is down, so it hears the Charge called off.
pub fn forget_lost_release(held: impl FnOnce() -> bool) {
    if HOLD.load(Ordering::SeqCst) != IDLE && !held() && HOLD.swap(IDLE, Ordering::SeqCst) == ALONE {
        heard(Heard::Charge(ChargeEvent::Cancel));
    }
}

/// The level, the hold and the Composer opening are one set of statics: tests that touch them take turns.
#[cfg(test)]
pub(crate) static TEST_TURN: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[cfg(test)]
mod tests {
    use std::sync::Mutex;
    use std::sync::mpsc::{Receiver, channel};

    use super::*;

    fn turn() -> std::sync::MutexGuard<'static, ()> {
        TEST_TURN.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The Charge events the Island heard since last asked.
    fn charges() -> Vec<ChargeEvent> {
        static HEARD_HERE: OnceLock<Mutex<Receiver<Heard>>> = OnceLock::new();
        let rx = HEARD_HERE.get_or_init(|| {
            let (tx, rx) = channel();
            start(tx);
            Mutex::new(rx)
        });
        let rx = rx.lock().unwrap_or_else(|e| e.into_inner());
        rx.try_iter().filter_map(|h| if let Heard::Charge(c) = h { Some(c) } else { None }).collect()
    }

    #[test]
    fn a_level_set_while_a_composer_opens_does_not_end_the_keeping() {
        let _turn = turn();
        crate::compose::start();
        for late in [KeyLevel::Offering, KeyLevel::Selected, KeyLevel::Picking, KeyLevel::Rewrites, KeyLevel::Escape] {
            raise(late, 3, current_field());
            assert_eq!(level(), COMPOSING);
        }
        raise(KeyLevel::None, 0, current_field());
        assert_eq!(level(), COMPOSING);
        crate::compose::finish();
        assert_eq!(level(), NONE);
    }

    #[test]
    fn a_lost_release_of_the_charge_key_calls_the_charge_off() {
        let _turn = turn();
        charges();
        set_chargeable(true);
        charge_down(true);
        // The next key says the Charge key is up: the Island hears the Charge end, so its wait doesn't Rewrite.
        forget_lost_release(|| false);
        assert!(!charging());
        // And the next Charge isn't spoiled.
        charge_down(true);
        assert!(charge_up());
        set_chargeable(false);
        assert_eq!(charges(), [ChargeEvent::Down, ChargeEvent::Cancel, ChargeEvent::Down, ChargeEvent::Up]);
    }

    fn key(pressed: Pressed, level: u8) -> Option<IslandKey> {
        island_key(pressed, false, false, level, || Some("x".into()))
    }

    #[test]
    fn enter_takes_the_selected_first_candidate() {
        assert!(matches!(key(Pressed::Enter, SELECTED), Some(IslandKey::Enter)));
        assert!(key(Pressed::Enter, OFFERING).is_none());
        // Shift+Enter is a new line, whatever is selected.
        assert!(island_key(Pressed::Enter, true, false, SELECTED, || None).is_none());
    }

    #[test]
    fn selected_keeps_what_offering_keeps_and_no_more() {
        assert!(matches!(key(Pressed::Tab, SELECTED), Some(IslandKey::Tab { shift: false })));
        assert!(matches!(key(Pressed::Esc, SELECTED), Some(IslandKey::Esc)));
        // Digits, Space and the arrows still type until Pick Mode starts.
        assert!(key(Pressed::Digit(1), SELECTED).is_none());
        assert!(key(Pressed::Space, SELECTED).is_none());
        assert!(key(Pressed::Left, SELECTED).is_none());
        assert!(key(Pressed::Other, SELECTED).is_none());
    }
}
