//! The low-level keyboard and mouse hooks. They run on their own thread with
//! a message loop and must answer within the system's timeout, so they only
//! read the key and leave the rules to `keys`, and everything else to other threads.
//! The WinEvents (`events.rs`) are heard on the same thread.

use std::cell::Cell;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicIsize, AtomicU32, Ordering};
use std::sync::mpsc::Sender;

use windows::Win32::Foundation::{LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::GetCurrentThreadId;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, GetKeyState, GetKeyboardLayout, HKL, KEYBD_EVENT_FLAGS, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP,
    MAPVK_VK_TO_CHAR, MapVirtualKeyExW, ToUnicodeEx, VIRTUAL_KEY, VK_BACK, VK_CAPITAL, VK_CONTROL, VK_DOWN, VK_END,
    VK_ESCAPE, VK_HOME, VK_LCONTROL, VK_LEFT, VK_LMENU, VK_LSHIFT, VK_LWIN, VK_MENU, VK_NEXT, VK_NUMPAD1, VK_NUMPAD9,
    VK_PRIOR, VK_RCONTROL, VK_RETURN, VK_RIGHT, VK_RMENU, VK_RSHIFT, VK_RWIN, VK_SHIFT, VK_SPACE, VK_TAB, VK_UP,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, DispatchMessageW, GetForegroundWindow, GetMessageW, GetSystemMetrics, GetWindowThreadProcessId,
    HC_ACTION, HHOOK, KBDLLHOOKSTRUCT, MSG, MSLLHOOKSTRUCT, PostThreadMessageW, SM_CXDRAG, SM_CYDRAG,
    SetWindowsHookExW, TranslateMessage, UnhookWindowsHookEx, WH_KEYBOARD_LL, WH_MOUSE_LL, WM_APP, WM_KEYDOWN,
    WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MBUTTONDOWN, WM_MOUSEHWHEEL, WM_MOUSEMOVE, WM_MOUSEWHEEL, WM_RBUTTONDOWN,
    WM_SYSKEYDOWN, WM_XBUTTONDOWN,
};

use super::{Msg, input};
use crate::keys::{self, Heard, Pressed};
use crate::native::{ChargeKey, IslandKey};

/// Marks the input Pebble sends itself (`SendInput`'s extra info), so the hook lets it through unseen.
pub const PEBBLE_INPUT: usize = 0x5042_4C45;

static TYPED: OnceLock<Sender<Msg>> = OnceLock::new();

/// The hook thread, and its keyboard hook.
static THREAD: AtomicU32 = AtomicU32::new(0);
static KEYBOARD: AtomicIsize = AtomicIsize::new(0);
/// Asks the hook thread to put its keyboard hook first again.
const COME_FIRST: u32 = WM_APP + 1;

thread_local! {
    /// Keys whose key-down was kept: their key-up is kept too.
    static KEPT: Cell<[bool; 256]> = const { Cell::new([false; 256]) };
    /// Where the left button went down, while it's down: moving the pointer past the system's
    /// drag distance from there drags (a window, a selection, a scroll bar); a click's jiggle doesn't.
    static LEFT_DOWN: Cell<Option<POINT>> = const { Cell::new(None) };
    /// Pick Mode came from a Tab (Shift held, or not) and no other key has gone to the Island since:
    /// a key that types next meant the Tab for the app (the next table cell, an indent), so the app gets both.
    static TAB_PICK: Cell<Option<bool>> = const { Cell::new(None) };
}

/// Install both hooks on a thread of their own, which then pumps its messages forever.
pub fn start(typed: Sender<Msg>, heard: Sender<Heard>) {
    let _ = TYPED.set(typed);
    keys::start(heard);
    std::thread::Builder::new()
        .name("pebble-hooks".into())
        .spawn(|| unsafe {
            let module = GetModuleHandleW(None).ok().map(Into::into);
            let Ok(hook) = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard), module, 0) else {
                eprintln!("Pebble: the keyboard hook couldn't be installed");
                return;
            };
            KEYBOARD.store(hook.0 as isize, Ordering::SeqCst);
            THREAD.store(GetCurrentThreadId(), Ordering::SeqCst);
            if SetWindowsHookExW(WH_MOUSE_LL, Some(mouse), module, 0).is_err() {
                eprintln!("Pebble: the mouse hook couldn't be installed");
            }
            if let Some(sink) = TYPED.get() {
                super::events::install(sink.clone());
            }
            let mut msg = MSG::default();
            let mut hooked = std::time::Instant::now();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                if msg.message == COME_FIRST {
                    // At most once a second: the Island offers again after most keys.
                    if hooked.elapsed() < std::time::Duration::from_secs(1) {
                        continue;
                    }
                    hooked = std::time::Instant::now();
                    // The new hook goes in before the old one comes out, so no key slips past.
                    if let Ok(hook) = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard), module, 0) {
                        let old = KEYBOARD.swap(hook.0 as isize, Ordering::SeqCst);
                        let _ = UnhookWindowsHookEx(HHOOK(old as *mut _));
                    }
                    continue;
                }
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        })
        .expect("Pebble: no hook thread");
}

/// Put Pebble's keyboard hook ahead of other apps' again. The last hook
/// installed hears a key first, and Grammarly's, installed after Pebble's
/// (it was restarted), took Tab while its card was open: a pick with Tab and
/// a digit then never reached Pebble. Done as the Island starts offering.
pub fn come_first() {
    let thread = THREAD.load(Ordering::SeqCst);
    if thread != 0 {
        let _ = unsafe { PostThreadMessageW(thread, COME_FIRST, WPARAM(0), LPARAM(0)) };
    }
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

/// The keyboard layout of the app being typed in.
fn foreground_layout() -> HKL {
    unsafe { GetKeyboardLayout(GetWindowThreadProcessId(GetForegroundWindow(), None)) }
}

/// The digit a top-row key types in the foreground app's layout (on AZERTY it types "&", not "1").
fn layout_digit(vk: VIRTUAL_KEY) -> Option<u8> {
    let char = unsafe { MapVirtualKeyExW(vk.0 as u32, MAPVK_VK_TO_CHAR, Some(foreground_layout())) };
    (0x31..=0x39).contains(&char).then(|| (char - 0x30) as u8)
}

/// What a key types in the foreground app's layout, with Shift and Caps Lock as they are: a
/// printable character, or none (a control key, or an accent waiting for its letter).
fn typed_char(vk: VIRTUAL_KEY, scan: u32) -> Option<String> {
    let mut state = [0u8; 256];
    for key in [VK_SHIFT, VK_LSHIFT, VK_RSHIFT] {
        if held(key) {
            state[key.0 as usize] = 0x80;
        }
    }
    if unsafe { GetKeyState(VK_CAPITAL.0 as i32) } & 1 != 0 {
        state[VK_CAPITAL.0 as usize] = 1;
    }
    let mut buf = [0u16; 8];
    // 4: leave the keyboard's accent state alone, so an accent typed before still reaches the app.
    let n = unsafe { ToUnicodeEx(vk.0 as u32, scan, &state, &mut buf, 4, Some(foreground_layout())) };
    let text = String::from_utf16(buf.get(..usize::try_from(n).ok()?)?).ok()?;
    (!text.is_empty() && !text.chars().any(char::is_control)).then_some(text)
}

/// The key `vk` as the Island reads it.
fn pressed(vk: VIRTUAL_KEY) -> Pressed {
    match vk {
        VK_TAB => Pressed::Tab,
        VK_ESCAPE => Pressed::Esc,
        VK_RETURN => Pressed::Enter,
        VK_BACK => Pressed::Backspace,
        VK_SPACE => Pressed::Space,
        VK_LEFT => Pressed::Left,
        VK_RIGHT => Pressed::Right,
        VK_UP => Pressed::Up,
        VK_DOWN => Pressed::Down,
        VIRTUAL_KEY(0x31..=0x39) => layout_digit(vk).map_or(Pressed::Other, Pressed::Digit),
        v if (VK_NUMPAD1.0..=VK_NUMPAD9.0).contains(&v.0) => Pressed::Digit((v.0 - VK_NUMPAD1.0 + 1) as u8),
        _ => Pressed::Other,
    }
}

/// How many keys the hook has heard, the Island's too, for a long measuring to give way to what follows one.
static HEARD_KEYS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

pub fn keys_heard() -> u64 {
    HEARD_KEYS.load(Ordering::SeqCst)
}

fn typed() {
    HEARD_KEYS.fetch_add(1, Ordering::SeqCst);
    if let Some(typed) = TYPED.get() {
        let _ = typed.send(Msg::Typed);
    }
}

/// Whether `vk` is the Charge key the setting names.
fn is_charge_key(vk: VIRTUAL_KEY) -> bool {
    match keys::charge_key() {
        Some(ChargeKey::Alt) => vk == VK_LMENU || vk == VK_RMENU,
        Some(ChargeKey::AltRight) => vk == VK_RMENU,
        Some(ChargeKey::Control) => vk == VK_LCONTROL || vk == VK_RCONTROL,
        None => false,
    }
}

/// Only the Charge key may be down: Alt+Tab, Ctrl+C and AltGr (which holds
/// the left Control too) are not a Charge.
fn others_held(vk: VIRTUAL_KEY) -> bool {
    let keys = [VK_LSHIFT, VK_RSHIFT, VK_LCONTROL, VK_RCONTROL, VK_LMENU, VK_RMENU, VK_LWIN, VK_RWIN];
    keys.iter().any(|&k| k != vk && held(k))
}

/// The Charge key is down now, by the keyboard's own account.
fn charge_key_held() -> bool {
    match keys::charge_key() {
        Some(ChargeKey::Alt) => held(VK_LMENU) || held(VK_RMENU),
        Some(ChargeKey::AltRight) => held(VK_RMENU),
        Some(ChargeKey::Control) => held(VK_LCONTROL) || held(VK_RCONTROL),
        None => false,
    }
}

/// The Charge key, down or up. True when the hook keeps this event from the app.
fn charge_key(vk: VIRTUAL_KEY, down: bool) -> bool {
    if down {
        keys::charge_down(!others_held(vk));
        return false;
    }
    if !keys::charge_up() || (vk != VK_LMENU && vk != VK_RMENU) {
        return false;
    }
    // Alt pressed and released alone opens the app's menu bar. A key Windows
    // leaves unassigned (0xE8) slipped in before the release stops that; the
    // release is kept and sent again after it, so the order holds.
    let flags = if vk == VK_RMENU { KEYEVENTF_EXTENDEDKEY } else { KEYBD_EVENT_FLAGS(0) };
    let mask = VIRTUAL_KEY(0xE8);
    input::keys(&[(mask, KEYBD_EVENT_FLAGS(0)), (mask, KEYEVENTF_KEYUP), (vk, flags | KEYEVENTF_KEYUP)]).is_ok()
}

unsafe extern "system" fn keyboard(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        let info = unsafe { &*(lparam.0 as *const KBDLLHOOKSTRUCT) };
        if info.dwExtraInfo != PEBBLE_INPUT {
            let vk = VIRTUAL_KEY(info.vkCode as u16);
            let slot = (info.vkCode & 0xff) as usize;
            let down = matches!(wparam.0 as u32, WM_KEYDOWN | WM_SYSKEYDOWN);
            // The keyboard's state is from before this key, so a release is still "held" here.
            if down {
                keys::forget_lost_release(charge_key_held);
            }
            if is_charge_key(vk) {
                if charge_key(vk, down) {
                    return LRESULT(1);
                }
            } else if down && keys::charging() {
                keys::spoil_charge();
            }
            let mut kept = KEPT.get();
            if down && kept[slot] {
                // Auto-repeat of a key the Island took: the whole press is the Island's, up to its release.
                return LRESULT(1);
            }
            // Keys that scroll the text or leave its window: the Marks hide now, not after a read finds it moved.
            let paging = matches!(vk, VK_PRIOR | VK_NEXT) || (held(VK_CONTROL) && matches!(vk, VK_HOME | VK_END));
            if down && (paging || (vk == VK_TAB && held(VK_MENU))) {
                keys::moving();
            }
            if down {
                let level = keys::level();
                let chord = held(VK_CONTROL) || held(VK_MENU) || held(VK_LWIN) || held(VK_RWIN);
                let typing = || typed_char(vk, info.scanCode);
                // Snap Assist or the task switcher in front: its keys (Esc) are its own.
                let shell = super::uia::passing(unsafe { GetForegroundWindow() });
                // A Composer opening: the key waits for it.
                if !is_modifier(vk) && crate::compose::key(&pressed(vk), chord, typing) {
                    kept[slot] = true;
                    KEPT.set(kept);
                    return LRESULT(1);
                }
                if !shell && let Some(key) = keys::island_key(pressed(vk), held(VK_SHIFT), chord, level, typing) {
                    kept[slot] = true;
                    KEPT.set(kept);
                    TAB_PICK.set(match key {
                        IslandKey::Tab { shift } if level == keys::OFFERING || level == keys::SELECTED => Some(shift),
                        _ => None,
                    });
                    HEARD_KEYS.fetch_add(1, Ordering::SeqCst);
                    keys::keep(key, level);
                    return LRESULT(1);
                }
                if !is_modifier(vk) {
                    // The app has the key: what the Island shows may be out of date.
                    keys::drop_level();
                    typed();
                    let tab = TAB_PICK.take().filter(|_| level == keys::PICKING && !chord && typing().is_some());
                    if let Some(shift) = tab
                        && input::tab_then(shift, held(VK_SHIFT), vk, info.scanCode as u16).is_ok()
                    {
                        return LRESULT(1);
                    }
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

fn dragged(from: POINT, to: POINT) -> bool {
    let (x, y) = unsafe { (GetSystemMetrics(SM_CXDRAG), GetSystemMetrics(SM_CYDRAG)) };
    (to.x - from.x).abs() > x || (to.y - from.y).abs() > y
}

/// A click may move the caret or the focus: the Island waits for a fresh read.
/// The end of a drag (a window moved or resized, text selected) and scrolling
/// move the text on screen: the Marks follow it.
unsafe extern "system" fn mouse(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        let at = unsafe { (*(lparam.0 as *const MSLLHOOKSTRUCT)).pt };
        match wparam.0 as u32 {
            message @ (WM_LBUTTONDOWN | WM_RBUTTONDOWN | WM_MBUTTONDOWN | WM_XBUTTONDOWN) => {
                if message == WM_LBUTTONDOWN {
                    LEFT_DOWN.set(Some(at));
                }
                TAB_PICK.set(None);
                keys::drop_level();
                if keys::charging() {
                    keys::spoil_charge();
                }
                typed();
            }
            WM_LBUTTONUP => {
                LEFT_DOWN.set(None);
                typed();
            }
            WM_MOUSEWHEEL | WM_MOUSEHWHEEL => {
                keys::moving();
                typed();
            }
            WM_MOUSEMOVE if LEFT_DOWN.get().is_some_and(|down| dragged(down, at)) => keys::moving(),
            _ => {}
        }
    }
    unsafe { CallNextHookEx(None, code, wparam, lparam) }
}
