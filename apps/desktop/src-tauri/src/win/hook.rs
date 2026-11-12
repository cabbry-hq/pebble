//! The low-level keyboard and mouse hooks. They run on their own thread with
//! a message loop and must answer within the system's timeout, so they only
//! decide whether to keep a key and hand everything else to other threads.
//!
//! The hook owns the key level. The webview raises it for the field it was
//! shown (`raise`, checked against `FIELD`); anything that may have moved on
//! from there (a new field, a key or click that reached the app) drops it.

use std::cell::Cell;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicU8, AtomicU64, Ordering};
use std::sync::mpsc::Sender;

use windows::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, GetKeyboardLayout, MAPVK_VK_TO_CHAR, MapVirtualKeyExW, VIRTUAL_KEY, VK_CAPITAL, VK_CONTROL,
    VK_ESCAPE, VK_LCONTROL, VK_LEFT, VK_LMENU, VK_LSHIFT, VK_LWIN, VK_MENU, VK_NUMPAD1, VK_NUMPAD9, VK_RCONTROL,
    VK_RETURN, VK_RIGHT, VK_RMENU, VK_RSHIFT, VK_RWIN, VK_SHIFT, VK_SPACE, VK_TAB,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, DispatchMessageW, GetForegroundWindow, GetMessageW, GetWindowThreadProcessId, HC_ACTION,
    KBDLLHOOKSTRUCT, MSG, SetWindowsHookExW, TranslateMessage, WH_KEYBOARD_LL, WH_MOUSE_LL, WM_KEYDOWN, WM_LBUTTONDOWN,
    WM_MBUTTONDOWN, WM_RBUTTONDOWN, WM_SYSKEYDOWN, WM_XBUTTONDOWN,
};

use super::Msg;
use crate::native::{IslandKey, KeyLevel};

/// Marks the input Pebble sends itself (`SendInput`'s extra info), so the hook lets it through unseen.
pub const PEBBLE_INPUT: usize = 0x5042_4C45;

const NONE: u8 = 0;
const OFFERING: u8 = 1;
const PICKING: u8 = 2;

static LEVEL: AtomicU8 = AtomicU8::new(NONE);
/// The level the webview last set for the current field, for `same_field` to restore.
static RAISED: AtomicU8 = AtomicU8::new(NONE);
/// How many Candidates the digits can pick from.
static COUNT: AtomicU8 = AtomicU8::new(0);
/// The field the webview last heard about; it may raise the level only for that one.
static FIELD: AtomicU64 = AtomicU64::new(0);

struct Channels {
    typed: Sender<Msg>,
    keys: Sender<IslandKey>,
}
static CHANNELS: OnceLock<Channels> = OnceLock::new();

thread_local! {
    /// Keys whose key-down was kept: their key-up is kept too.
    static KEPT: Cell<[bool; 256]> = const { Cell::new([false; 256]) };
}

/// A new field is going to the webview: keys go to the app until it answers for this one.
pub fn new_field() -> u64 {
    LEVEL.store(NONE, Ordering::SeqCst);
    RAISED.store(NONE, Ordering::SeqCst);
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
pub fn raise(level: KeyLevel, count: u8, seq: u64) {
    let n = match level {
        KeyLevel::None => NONE,
        KeyLevel::Offering => OFFERING,
        KeyLevel::Picking => PICKING,
    };
    if n == NONE || seq == FIELD.load(Ordering::SeqCst) {
        COUNT.store(count, Ordering::SeqCst);
        RAISED.store(n, Ordering::SeqCst);
        LEVEL.store(n, Ordering::SeqCst);
    }
}

/// Install both hooks on a thread of their own, which then pumps its messages forever.
pub fn start(typed: Sender<Msg>, keys: Sender<IslandKey>) {
    let _ = CHANNELS.set(Channels { typed, keys });
    std::thread::Builder::new()
        .name("pebble-hooks".into())
        .spawn(|| unsafe {
            let module = GetModuleHandleW(None).ok().map(Into::into);
            if SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard), module, 0).is_err() {
                eprintln!("Pebble: the keyboard hook couldn't be installed");
                return;
            }
            if SetWindowsHookExW(WH_MOUSE_LL, Some(mouse), module, 0).is_err() {
                eprintln!("Pebble: the mouse hook couldn't be installed");
            }
            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        })
        .expect("Pebble: no hook thread");
}

fn held(vk: VIRTUAL_KEY) -> bool {
    unsafe { GetAsyncKeyState(vk.0 as i32) as u16 & 0x8000 != 0 }
}

fn is_modifier(vk: VIRTUAL_KEY) -> bool {
    matches!(
        vk,
        VK_SHIFT
            | VK_LSHIFT
            | VK_RSHIFT
            | VK_CONTROL
            | VK_LCONTROL
            | VK_RCONTROL
            | VK_MENU
            | VK_LMENU
            | VK_RMENU
            | VK_LWIN
            | VK_RWIN
            | VK_CAPITAL
    )
}

/// The digit a top-row key types in the foreground app's layout (on AZERTY it types "&", not "1").
fn layout_digit(vk: VIRTUAL_KEY) -> Option<u8> {
    let char = unsafe {
        let thread = GetWindowThreadProcessId(GetForegroundWindow(), None);
        MapVirtualKeyExW(vk.0 as u32, MAPVK_VK_TO_CHAR, Some(GetKeyboardLayout(thread)))
    };
    (0x31..=0x39).contains(&char).then(|| (char - 0x30) as u8)
}

/// The Island key `vk` is at this level, if the Island wants it. As in the
/// extension: Tab and Esc while Candidates show; in Pick Mode also the digits
/// up to the number of Candidates, Enter, Space and the arrows.
fn island_key(vk: VIRTUAL_KEY, level: u8) -> Option<IslandKey> {
    if level == NONE || held(VK_CONTROL) || held(VK_MENU) || held(VK_LWIN) || held(VK_RWIN) {
        return None;
    }
    let shift = held(VK_SHIFT);
    let picking = level == PICKING;
    let digit = match vk {
        _ if !picking || shift => None,
        VIRTUAL_KEY(0x31..=0x39) => layout_digit(vk),
        v if (VK_NUMPAD1.0..=VK_NUMPAD9.0).contains(&v.0) => Some((v.0 - VK_NUMPAD1.0 + 1) as u8),
        _ => None,
    };
    if let Some(digit) = digit {
        return (digit <= COUNT.load(Ordering::SeqCst)).then_some(IslandKey::Digit { digit });
    }
    match vk {
        VK_TAB => Some(IslandKey::Tab { shift }),
        VK_ESCAPE => Some(IslandKey::Esc),
        VK_RETURN if picking => Some(IslandKey::Enter),
        VK_SPACE if picking && !shift => Some(IslandKey::Space),
        VK_LEFT if picking => Some(IslandKey::Left),
        VK_RIGHT if picking => Some(IslandKey::Right),
        _ => None,
    }
}

/// The level right after `key`, before the webview answers: the next key may come first.
fn level_after(key: &IslandKey, level: u8) -> u8 {
    match key {
        IslandKey::Tab { .. } | IslandKey::Left | IslandKey::Right => PICKING,
        IslandKey::Esc if level == PICKING => OFFERING,
        _ => NONE,
    }
}

fn typed() {
    if let Some(c) = CHANNELS.get() {
        let _ = c.typed.send(Msg::Typed);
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
            if down && kept[slot] {
                // Auto-repeat of a key the Island took: the whole press is the Island's, up to its release.
                return LRESULT(1);
            }
            if down {
                let level = LEVEL.load(Ordering::SeqCst);
                if let Some(key) = island_key(vk, level) {
                    let next = level_after(&key, level);
                    LEVEL.store(next, Ordering::SeqCst);
                    RAISED.store(next, Ordering::SeqCst);
                    kept[slot] = true;
                    KEPT.set(kept);
                    if let Some(c) = CHANNELS.get() {
                        let _ = c.keys.send(key);
                    }
                    return LRESULT(1);
                }
                if !is_modifier(vk) {
                    // The app has the key: what the Island shows may be out of date.
                    LEVEL.store(NONE, Ordering::SeqCst);
                    typed();
                }
            } else if kept[slot] {
                kept[slot] = false;
                KEPT.set(kept);
                return LRESULT(1);
            }
        }
    }
    unsafe { CallNextHookEx(None, code, wparam, lparam) }
}

/// A click may move the caret or the focus: the Island waits for a fresh read.
unsafe extern "system" fn mouse(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32
        && matches!(wparam.0 as u32, WM_LBUTTONDOWN | WM_RBUTTONDOWN | WM_MBUTTONDOWN | WM_XBUTTONDOWN)
    {
        LEVEL.store(NONE, Ordering::SeqCst);
        typed();
    }
    unsafe { CallNextHookEx(None, code, wparam, lparam) }
}
