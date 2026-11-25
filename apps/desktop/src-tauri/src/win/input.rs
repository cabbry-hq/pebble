//! Typing into the focused app as if from the keyboard, marked so the hook lets it pass.

use windows::Win32::UI::Input::KeyboardAndMouse::{
    INPUT, INPUT_0, INPUT_KEYBOARD, KEYBD_EVENT_FLAGS, KEYBDINPUT, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP,
    KEYEVENTF_UNICODE, SendInput, VIRTUAL_KEY, VK_DOWN, VK_ESCAPE, VK_LEFT, VK_RETURN, VK_RIGHT, VK_SHIFT, VK_TAB,
    VK_UP,
};

use super::hook::PEBBLE_INPUT;
use crate::native::IslandKey;

fn event(vk: VIRTUAL_KEY, scan: u16, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT { wVk: vk, wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: PEBBLE_INPUT },
        },
    }
}

fn send(inputs: &[INPUT]) -> Result<(), String> {
    if inputs.is_empty() {
        return Ok(());
    }
    let sent = unsafe { SendInput(inputs, size_of::<INPUT>() as i32) };
    if sent as usize == inputs.len() {
        Ok(())
    } else {
        Err("Windows blocked the typing (the app may run as administrator).".into())
    }
}

/// Type `text` over whatever is selected, one UTF-16 unit at a time.
pub fn type_text(text: &str) -> Result<(), String> {
    let inputs: Vec<INPUT> = text
        .encode_utf16()
        .flat_map(|c| {
            [event(VIRTUAL_KEY(0), c, KEYEVENTF_UNICODE), event(VIRTUAL_KEY(0), c, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP)]
        })
        .collect();
    send(&inputs)
}

/// Press and release keys in order: `(key, flags)` for each event.
pub fn keys(events: &[(VIRTUAL_KEY, KEYBD_EVENT_FLAGS)]) -> Result<(), String> {
    let inputs: Vec<INPUT> = events.iter().map(|(vk, flags)| event(*vk, 0, *flags)).collect();
    send(&inputs)
}

/// Press Tab in the app, with Shift as it was when the hook kept it (`shift`) whatever
/// is held now (`held_shift`), then the key-down of `vk` the writer pressed after it.
pub fn tab_then(shift: bool, held_shift: bool, vk: VIRTUAL_KEY, scan: u16) -> Result<(), String> {
    let up = KEYEVENTF_KEYUP;
    let none = KEYBD_EVENT_FLAGS(0);
    let mut inputs = Vec::new();
    if shift != held_shift {
        inputs.push(event(VK_SHIFT, 0, if shift { none } else { up }));
    }
    inputs.extend([event(VK_TAB, 0, none), event(VK_TAB, 0, up)]);
    if shift != held_shift {
        inputs.push(event(VK_SHIFT, 0, if shift { up } else { none }));
    }
    inputs.push(event(vk, scan, none));
    send(&inputs)
}

/// Press `key` in the app, as the user did before the hook kept it. Shift, if
/// held, is still down, so Tab arrives as Shift+Tab.
pub fn press(key: &IslandKey) -> Result<(), String> {
    let vk = match key {
        IslandKey::Digit { digit } => return type_text(&digit.to_string()),
        IslandKey::Space => return type_text(" "),
        IslandKey::Text { text } => return type_text(text),
        IslandKey::Tab { .. } => VK_TAB,
        IslandKey::Enter => VK_RETURN,
        IslandKey::Esc => VK_ESCAPE,
        IslandKey::Left => VK_LEFT,
        IslandKey::Right => VK_RIGHT,
        IslandKey::Up => VK_UP,
        IslandKey::Down => VK_DOWN,
    };
    let flags = match key {
        IslandKey::Left | IslandKey::Right | IslandKey::Up | IslandKey::Down => KEYEVENTF_EXTENDEDKEY,
        _ => KEYBD_EVENT_FLAGS(0),
    };
    send(&[event(vk, 0, flags), event(vk, 0, flags | KEYEVENTF_KEYUP)])
}
