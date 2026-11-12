//! The low-level keyboard hook. It runs on its own thread with a message
//! loop, must answer within the system's timeout, and so only decides whether
//! to keep a key and hands everything else to the watcher thread.

use std::cell::Cell;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::mpsc::Sender;

use windows::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, VIRTUAL_KEY, VK_CONTROL, VK_ESCAPE, VK_LWIN, VK_MENU, VK_NUMPAD1, VK_NUMPAD9,
    VK_RETURN, VK_RWIN, VK_SHIFT, VK_SPACE, VK_TAB,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, DispatchMessageW, GetMessageW, HC_ACTION, KBDLLHOOKSTRUCT, MSG,
    SetWindowsHookExW, TranslateMessage, WH_KEYBOARD_LL, WM_KEYDOWN, WM_SYSKEYDOWN,
};

use super::Msg;
use crate::native::{IslandKey, KeyLevel};

/// Marks the input Pebble sends itself (`SendInput`'s extra info), so the hook lets it through unseen.
pub const PEBBLE_INPUT: usize = 0x5042_4C45;

static LEVEL: AtomicU8 = AtomicU8::new(0);
static EVENTS: OnceLock<Sender<Msg>> = OnceLock::new();

thread_local! {
    /// Keys whose key-down was kept: their key-up is kept too.
    static KEPT: Cell<[bool; 256]> = const { Cell::new([false; 256]) };
}

pub fn set_level(level: KeyLevel) {
    let n = match level {
        KeyLevel::None => 0,
        KeyLevel::Offering => 1,
        KeyLevel::Picking => 2,
    };
    LEVEL.store(n, Ordering::SeqCst);
}

/// Install the hook on a thread of its own, which then pumps its messages forever.
pub fn start(events: Sender<Msg>) {
    let _ = EVENTS.set(events);
    std::thread::Builder::new()
        .name("pebble-keyboard".into())
        .spawn(|| unsafe {
            let module = GetModuleHandleW(None).ok();
            if SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard), module.map(Into::into), 0).is_err()
            {
                eprintln!("Pebble: the keyboard hook couldn't be installed");
                return;
            }
            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        })
        .expect("Pebble: no keyboard thread");
}

fn held(vk: VIRTUAL_KEY) -> bool {
    unsafe { GetAsyncKeyState(vk.0 as i32) as u16 & 0x8000 != 0 }
}

/// The Island key `vk` is at this level, if the Island wants it.
fn island_key(vk: VIRTUAL_KEY, level: u8) -> Option<IslandKey> {
    if level == 0 || held(VK_CONTROL) || held(VK_MENU) || held(VK_LWIN) || held(VK_RWIN) {
        return None;
    }
    let shift = held(VK_SHIFT);
    match vk {
        VK_TAB => Some(IslandKey::Tab { shift }),
        VK_ESCAPE => Some(IslandKey::Esc),
        VIRTUAL_KEY(0x31..=0x39) if !shift => Some(IslandKey::Digit {
            digit: (vk.0 - 0x30) as u8,
        }),
        v if (VK_NUMPAD1.0..=VK_NUMPAD9.0).contains(&v.0) => Some(IslandKey::Digit {
            digit: (v.0 - VK_NUMPAD1.0 + 1) as u8,
        }),
        VK_RETURN if level == 2 => Some(IslandKey::Enter),
        VK_SPACE if level == 2 && !shift => Some(IslandKey::Space),
        _ => None,
    }
}

fn send(msg: Msg) {
    if let Some(events) = EVENTS.get() {
        let _ = events.send(msg);
    }
}

unsafe extern "system" fn keyboard(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        let info = unsafe { &*(lparam.0 as *const KBDLLHOOKSTRUCT) };
        if info.dwExtraInfo != PEBBLE_INPUT {
            let vk = VIRTUAL_KEY(info.vkCode as u16);
            let slot = (info.vkCode & 0xff) as usize;
            let down = matches!(wparam.0 as u32, WM_KEYDOWN | WM_SYSKEYDOWN);
            let mut kept = KEPT.get();
            if down {
                if let Some(key) = island_key(vk, LEVEL.load(Ordering::SeqCst)) {
                    kept[slot] = true;
                    KEPT.set(kept);
                    send(Msg::Key(key));
                    return LRESULT(1);
                }
                send(Msg::Typed);
            } else if kept[slot] {
                kept[slot] = false;
                KEPT.set(kept);
                return LRESULT(1);
            }
        }
    }
    unsafe { CallNextHookEx(None, code, wparam, lparam) }
}
