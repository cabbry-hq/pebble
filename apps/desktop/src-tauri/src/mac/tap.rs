//! The event tap: every key and click in the session passes through it first,
//! on its own thread and run loop. It must answer fast or macOS turns it off,
//! so it only reads the key and leaves the rules to `keys`, and everything else
//! to other threads.
//!
//! macOS creates the tap only once the writer has allowed Pebble under
//! Privacy & Security ▸ Accessibility; until then this thread waits for that.

use std::cell::Cell;
use std::ffi::c_void;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicPtr, Ordering};
use std::sync::mpsc::Sender;
use std::time::Duration;

use core_foundation::base::TCFType;
use core_foundation::runloop::{CFRunLoop, kCFRunLoopCommonModes};
use core_graphics::event::{
    CGEvent, CGEventFlags, CGEventTap, CGEventTapLocation, CGEventTapOptions, CGEventTapPlacement, CGEventType,
    CallbackResult, EventField,
};
use foreign_types::ForeignType;

use super::input::{PEBBLE_INPUT, code};
use super::{Msg, ax};
use crate::keys::{self, Heard, Pressed};
use crate::native::{ChargeKey, IslandKey};

/// The modifiers' own bits in an event's flags, left and right apart.
const LEFT_CONTROL: u64 = 0x0001;
const LEFT_SHIFT: u64 = 0x0002;
const RIGHT_SHIFT: u64 = 0x0004;
const LEFT_COMMAND: u64 = 0x0008;
const RIGHT_COMMAND: u64 = 0x0010;
const LEFT_OPTION: u64 = 0x0020;
const RIGHT_OPTION: u64 = 0x0040;
const RIGHT_CONTROL: u64 = 0x2000;
const MODIFIERS: u64 =
    LEFT_CONTROL | LEFT_SHIFT | RIGHT_SHIFT | LEFT_COMMAND | RIGHT_COMMAND | LEFT_OPTION | RIGHT_OPTION | RIGHT_CONTROL;

/// How often the thread checks whether the writer has allowed Pebble yet.
const WAIT_FOR_ACCESS: Duration = Duration::from_secs(1);

static TYPED: OnceLock<Sender<Msg>> = OnceLock::new();
/// The tap's port, to turn it back on when macOS turns it off.
static PORT: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());

thread_local! {
    /// Keys whose key-down was kept: their key-up is kept too.
    static KEPT: Cell<[bool; 128]> = const { Cell::new([false; 128]) };
    /// Pick Mode came from a Tab (Shift held, or not) and no other key has gone to the Island since:
    /// a key that types next meant the Tab for the app (the next table cell, an indent), so the app gets both.
    static TAB_PICK: Cell<Option<bool>> = const { Cell::new(None) };
}

#[link(name = "CoreGraphics", kind = "framework")]
unsafe extern "C" {
    fn CGEventTapEnable(tap: *mut c_void, enable: bool);
    fn CGEventKeyboardGetUnicodeString(event: *mut c_void, max: usize, length: *mut usize, text: *mut u16);
}

pub fn start(typed: Sender<Msg>, heard: Sender<Heard>) {
    let _ = TYPED.set(typed);
    keys::start(heard);
    std::thread::Builder::new()
        .name("pebble-tap".into())
        .spawn(|| {
            loop {
                if ax::trusted(false) {
                    match tap() {
                        Ok(()) => return,
                        Err(()) => eprintln!("Pebble: the event tap couldn't be created"),
                    }
                }
                std::thread::sleep(WAIT_FOR_ACCESS);
            }
        })
        .expect("Pebble: no tap thread");
}

/// Create the tap on this thread and run its loop for good.
fn tap() -> Result<(), ()> {
    let events = vec![
        CGEventType::KeyDown,
        CGEventType::KeyUp,
        CGEventType::FlagsChanged,
        CGEventType::LeftMouseDown,
        CGEventType::RightMouseDown,
        CGEventType::OtherMouseDown,
        CGEventType::LeftMouseUp,
        CGEventType::LeftMouseDragged,
        CGEventType::ScrollWheel,
    ];
    let tap = CGEventTap::new(
        CGEventTapLocation::Session,
        CGEventTapPlacement::HeadInsertEventTap,
        CGEventTapOptions::Default,
        events,
        |_proxy, kind, event| on_event(kind, event),
    )?;
    PORT.store(tap.mach_port().as_concrete_TypeRef().cast(), Ordering::SeqCst);
    let source = tap.mach_port().create_runloop_source(0)?;
    CFRunLoop::get_current().add_source(&source, unsafe { kCFRunLoopCommonModes });
    tap.enable();
    CFRunLoop::run_current();
    Ok(())
}

fn on_event(kind: CGEventType, event: &CGEvent) -> CallbackResult {
    match kind {
        // Too slow once, or the writer's secure input: macOS turned the tap off.
        CGEventType::TapDisabledByTimeout | CGEventType::TapDisabledByUserInput => {
            let port = PORT.load(Ordering::SeqCst);
            if !port.is_null() {
                unsafe { CGEventTapEnable(port, true) };
            }
            CallbackResult::Keep
        }
        _ if event.get_integer_value_field(EventField::EVENT_SOURCE_USER_DATA) == PEBBLE_INPUT => CallbackResult::Keep,
        CGEventType::FlagsChanged => {
            flags_changed(event);
            CallbackResult::Keep
        }
        CGEventType::KeyDown => key_down(event),
        CGEventType::KeyUp => key_up(event),
        CGEventType::LeftMouseDown | CGEventType::RightMouseDown | CGEventType::OtherMouseDown => {
            // A click may move the caret or the focus: the Island waits for a fresh read.
            TAB_PICK.set(None);
            keys::drop_level();
            if keys::charging() {
                keys::spoil_charge();
            }
            typed();
            CallbackResult::Keep
        }
        // The end of a drag (a window moved or resized, text selected) and
        // scrolling move the text on screen: the Marks follow it.
        CGEventType::LeftMouseUp => {
            typed();
            CallbackResult::Keep
        }
        CGEventType::ScrollWheel => {
            keys::moving();
            typed();
            CallbackResult::Keep
        }
        CGEventType::LeftMouseDragged => {
            keys::moving();
            CallbackResult::Keep
        }
        _ => CallbackResult::Keep,
    }
}

fn typed() {
    if let Some(typed) = TYPED.get() {
        let _ = typed.send(Msg::Typed);
    }
}

fn key_code(event: &CGEvent) -> u16 {
    event.get_integer_value_field(EventField::KEYBOARD_EVENT_KEYCODE) as u16
}

/// The bit a modifier key sets while it's down.
fn modifier_bit(code: u16) -> u64 {
    match code {
        54 => RIGHT_COMMAND,
        55 => LEFT_COMMAND,
        56 => LEFT_SHIFT,
        58 => LEFT_OPTION,
        59 => LEFT_CONTROL,
        60 => RIGHT_SHIFT,
        61 => RIGHT_OPTION,
        62 => RIGHT_CONTROL,
        _ => 0,
    }
}

/// The bits of the Charge key the setting names.
fn charge_bits() -> u64 {
    match keys::charge_key() {
        Some(ChargeKey::Alt) => LEFT_OPTION | RIGHT_OPTION,
        Some(ChargeKey::AltRight) => RIGHT_OPTION,
        Some(ChargeKey::Control) => LEFT_CONTROL | RIGHT_CONTROL,
        None => 0,
    }
}

/// A modifier went down or up. Option alone does nothing on a Mac, so the
/// Charge key always reaches the app.
fn flags_changed(event: &CGEvent) {
    let bit = modifier_bit(key_code(event));
    if bit == 0 {
        return;
    }
    let flags = event.get_flags().bits();
    let down = flags & bit != 0;
    if bit & charge_bits() != 0 {
        if down {
            // Modifiers don't repeat: a hold still on here lost its release.
            keys::forget_lost_release(|| false);
            keys::charge_down(flags & MODIFIERS & !bit == 0);
        } else {
            keys::charge_up();
        }
    } else if down && keys::charging() {
        keys::spoil_charge();
    }
}

/// What the key types with the modifiers held, in the writer's layout.
fn typed_text(event: &CGEvent) -> Option<String> {
    let mut buf = [0u16; 8];
    let mut length = 0usize;
    let raw: *mut c_void = event.as_ptr().cast();
    unsafe { CGEventKeyboardGetUnicodeString(raw, buf.len(), &mut length, buf.as_mut_ptr()) };
    let text = String::from_utf16(buf.get(..length)?).ok()?;
    (!text.is_empty() && !text.chars().any(char::is_control)).then_some(text)
}

/// The key as the Island reads it.
fn pressed(code: u16, event: &CGEvent) -> Pressed {
    match code {
        code::TAB => Pressed::Tab,
        code::ESCAPE => Pressed::Esc,
        code::RETURN | code::KEYPAD_ENTER => Pressed::Enter,
        code::DELETE => Pressed::Backspace,
        code::SPACE => Pressed::Space,
        code::LEFT => Pressed::Left,
        code::RIGHT => Pressed::Right,
        code::UP => Pressed::Up,
        code::DOWN => Pressed::Down,
        // The digit it types in the writer's layout (on AZERTY the top row types "&" without Shift).
        _ => match typed_text(event).as_deref().and_then(|t| t.parse::<u8>().ok()) {
            Some(digit @ 1..=9) => Pressed::Digit(digit),
            _ => Pressed::Other,
        },
    }
}

fn key_down(event: &CGEvent) -> CallbackResult {
    let code = key_code(event);
    let flags = event.get_flags();
    let charge = charge_bits();
    keys::forget_lost_release(|| flags.bits() & charge != 0);
    if keys::charging() {
        keys::spoil_charge();
    }
    let slot = usize::from(code & 0x7f);
    let mut kept = KEPT.get();
    if kept[slot] {
        // Auto-repeat of a key the Island took: the whole press is the Island's, up to its release.
        return CallbackResult::Drop;
    }
    let level = keys::level();
    let shift = flags.contains(CGEventFlags::CGEventFlagShift);
    let chord = flags.intersects(
        CGEventFlags::CGEventFlagControl | CGEventFlags::CGEventFlagAlternate | CGEventFlags::CGEventFlagCommand,
    );
    // A Composer opening: the key waits for it.
    if crate::compose::key(&pressed(code, event), chord, || typed_text(event)) {
        kept[slot] = true;
        KEPT.set(kept);
        return CallbackResult::Drop;
    }
    if let Some(key) = keys::island_key(pressed(code, event), shift, chord, level, || typed_text(event)) {
        kept[slot] = true;
        KEPT.set(kept);
        TAB_PICK.set(match key {
            IslandKey::Tab { shift } if level == keys::OFFERING || level == keys::SELECTED => Some(shift),
            _ => None,
        });
        keys::keep(key, level);
        return CallbackResult::Drop;
    }
    // The app has the key: what the Island shows may be out of date.
    keys::drop_level();
    typed();
    let tab = TAB_PICK.take().filter(|_| level == keys::PICKING && !chord && typed_text(event).is_some());
    if let Some(shift) = tab
        && super::input::tab_then(shift, event).is_ok()
    {
        return CallbackResult::Drop;
    }
    CallbackResult::Keep
}

fn key_up(event: &CGEvent) -> CallbackResult {
    let slot = usize::from(key_code(event) & 0x7f);
    let mut kept = KEPT.get();
    if kept[slot] {
        kept[slot] = false;
        KEPT.set(kept);
        return CallbackResult::Drop;
    }
    CallbackResult::Keep
}
