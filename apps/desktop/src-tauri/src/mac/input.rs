//! Typing into the focused app as if from the keyboard, marked so the event tap lets it pass.

use core_graphics::event::{CGEvent, CGEventFlags, CGEventTapLocation, CGKeyCode, EventField};
use core_graphics::event_source::{CGEventSource, CGEventSourceStateID};
use foreign_types::ForeignType;

use crate::native::IslandKey;

/// Marks the input Pebble sends itself (the event's user data), so the tap lets it through unseen.
pub const PEBBLE_INPUT: i64 = 0x5042_4C45;

/// Key codes, which name places on the keyboard, not what they type.
pub mod code {
    pub const RETURN: u16 = 36;
    /// Delete, which deletes backwards (Backspace).
    pub const DELETE: u16 = 51;
    pub const TAB: u16 = 48;
    pub const SPACE: u16 = 49;
    pub const ESCAPE: u16 = 53;
    pub const KEYPAD_ENTER: u16 = 76;
    pub const LEFT: u16 = 123;
    pub const RIGHT: u16 = 124;
    pub const DOWN: u16 = 125;
    pub const UP: u16 = 126;
    /// "V" on a US keyboard, which Command+V is sent as.
    pub const V: u16 = 9;
}

/// Most a keyboard event carries as its text.
const CHUNK: usize = 20;

fn source() -> Result<CGEventSource, String> {
    // Its own state: a modifier the writer holds doesn't change what Pebble types.
    CGEventSource::new(CGEventSourceStateID::Private).map_err(|()| "macOS didn't let Pebble type.".to_string())
}

fn event(source: &CGEventSource, code: CGKeyCode, down: bool, flags: CGEventFlags) -> Result<CGEvent, String> {
    let event =
        CGEvent::new_keyboard_event(source.clone(), code, down).map_err(|()| "macOS didn't let Pebble type.")?;
    event.set_flags(flags);
    event.set_integer_value_field(EventField::EVENT_SOURCE_USER_DATA, PEBBLE_INPUT);
    Ok(event)
}

/// Press and release `code` with `flags` held.
pub fn key(code: CGKeyCode, flags: CGEventFlags) -> Result<(), String> {
    let source = source()?;
    let down = event(&source, code, true, flags)?;
    let up = event(&source, code, false, flags)?;
    down.post(CGEventTapLocation::HID);
    up.post(CGEventTapLocation::HID);
    Ok(())
}

#[link(name = "CoreGraphics", kind = "framework")]
unsafe extern "C" {
    fn CGEventCreateCopy(event: *mut std::ffi::c_void) -> *mut std::ffi::c_void;
}

/// Press Tab in the app (with Shift, as it was when the tap kept it), then
/// the key-down `then` the writer pressed after it, which the tap drops.
pub fn tab_then(shift: bool, then: &CGEvent) -> Result<(), String> {
    let flags = if shift { CGEventFlags::CGEventFlagShift } else { CGEventFlags::CGEventFlagNull };
    key(code::TAB, flags)?;
    let copy = unsafe { CGEventCreateCopy(then.as_ptr().cast()) };
    if copy.is_null() {
        return Err("macOS didn't let Pebble type.".into());
    }
    // Owned (a Create function's result): dropped, it's released.
    let copy = unsafe { CGEvent::from_ptr(copy.cast()) };
    copy.set_integer_value_field(EventField::EVENT_SOURCE_USER_DATA, PEBBLE_INPUT);
    copy.post(CGEventTapLocation::HID);
    Ok(())
}

/// Type `text` over whatever is selected, a few characters to a keystroke.
pub fn type_text(text: &str) -> Result<(), String> {
    let source = source()?;
    let mut chunk: Vec<u16> = Vec::with_capacity(CHUNK);
    let send = |chunk: &mut Vec<u16>| -> Result<(), String> {
        for down in [true, false] {
            let event = event(&source, 0, down, CGEventFlags::CGEventFlagNull)?;
            event.set_string_from_utf16_unchecked(chunk);
            event.post(CGEventTapLocation::HID);
        }
        chunk.clear();
        Ok(())
    };
    for c in text.chars() {
        // A character never splits across keystrokes.
        if chunk.len() + c.len_utf16() > CHUNK {
            send(&mut chunk)?;
        }
        let mut units = [0u16; 2];
        chunk.extend_from_slice(c.encode_utf16(&mut units));
    }
    if !chunk.is_empty() {
        send(&mut chunk)?;
    }
    Ok(())
}

/// Press `key` in the app, as the writer did before the tap kept it.
pub fn press(key: &IslandKey) -> Result<(), String> {
    let arrow = CGEventFlags::CGEventFlagNumericPad | CGEventFlags::CGEventFlagSecondaryFn;
    let none = CGEventFlags::CGEventFlagNull;
    let (code, flags) = match key {
        IslandKey::Digit { digit } => return type_text(&digit.to_string()),
        IslandKey::Space => return type_text(" "),
        IslandKey::Text { text } => return type_text(text),
        IslandKey::Tab { shift: true } => (code::TAB, CGEventFlags::CGEventFlagShift),
        IslandKey::Tab { shift: false } => (code::TAB, none),
        IslandKey::Enter => (code::RETURN, none),
        IslandKey::Esc => (code::ESCAPE, none),
        IslandKey::Left => (code::LEFT, arrow),
        IslandKey::Right => (code::RIGHT, arrow),
        IslandKey::Up => (code::UP, arrow),
        IslandKey::Down => (code::DOWN, arrow),
    };
    self::key(code, flags)
}
