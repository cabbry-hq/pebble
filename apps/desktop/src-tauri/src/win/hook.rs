//! The low-level keyboard and mouse hooks. They run on their own thread with
//! a message loop and must answer within the system's timeout, so they only
//! decide whether to keep a key and hand everything else to other threads.
//!
//! The hook owns the key level. The webview raises it for the field it was
//! shown (`raise`, checked against `FIELD`); anything that may have moved on
//! from there (a new field, a key or click that reached the app) drops it.
//!
//! It also watches the Charge key: held alone it starts a Charge, released
//! alone it ends one, and anything else meanwhile calls it off.

use std::cell::Cell;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, AtomicU8, AtomicU64, Ordering};
use std::sync::mpsc::Sender;

use windows::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, GetKeyState, GetKeyboardLayout, HKL, KEYBD_EVENT_FLAGS, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP,
    MAPVK_VK_TO_CHAR, MapVirtualKeyExW, ToUnicodeEx, VIRTUAL_KEY, VK_CAPITAL, VK_CONTROL, VK_DOWN, VK_ESCAPE,
    VK_LCONTROL, VK_LEFT, VK_LMENU, VK_LSHIFT, VK_LWIN, VK_MENU, VK_NUMPAD1, VK_NUMPAD9, VK_RCONTROL, VK_RETURN,
    VK_RIGHT, VK_RMENU, VK_RSHIFT, VK_RWIN, VK_SHIFT, VK_SPACE, VK_TAB, VK_UP,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, DispatchMessageW, GetForegroundWindow, GetMessageW, GetWindowThreadProcessId, HC_ACTION,
    KBDLLHOOKSTRUCT, MSG, SetWindowsHookExW, TranslateMessage, WH_KEYBOARD_LL, WH_MOUSE_LL, WM_KEYDOWN, WM_LBUTTONDOWN,
    WM_MBUTTONDOWN, WM_RBUTTONDOWN, WM_SYSKEYDOWN, WM_XBUTTONDOWN,
};

use super::{Msg, input};
use crate::native::{ChargeEvent, ChargeKey, IslandKey, KeyLevel};

/// Marks the input Pebble sends itself (`SendInput`'s extra info), so the hook lets it through unseen.
pub const PEBBLE_INPUT: usize = 0x5042_4C45;

const NONE: u8 = 0;
const OFFERING: u8 = 1;
const PICKING: u8 = 2;
const REWRITES: u8 = 3;
/// Only Esc, to stop a Charge or the Rewrites being written.
const ESCAPE: u8 = 4;

static LEVEL: AtomicU8 = AtomicU8::new(NONE);
/// The level the webview last set for the current field, for `same_field` to restore.
static RAISED: AtomicU8 = AtomicU8::new(NONE);
/// How many Candidates the digits can pick from.
static COUNT: AtomicU8 = AtomicU8::new(0);
/// The field the webview last heard about; it may raise the level only for that one.
static FIELD: AtomicU64 = AtomicU64::new(0);

/// What the hook heard for the Island: a key it kept, or the Charge key.
pub enum Heard {
    Key(IslandKey),
    Charge(ChargeEvent),
}

struct Channels {
    typed: Sender<Msg>,
    heard: Sender<Heard>,
}
static CHANNELS: OnceLock<Channels> = OnceLock::new();

/// The Charge key the webview set: none, either Alt, the right Alt, or either Control.
static CHARGE: AtomicU8 = AtomicU8::new(CHARGE_OFF);
const CHARGE_OFF: u8 = 0;
const CHARGE_ALT: u8 = 1;
const CHARGE_ALT_RIGHT: u8 = 2;
const CHARGE_CONTROL: u8 = 3;
/// The box read last is one a Charge works in (a text box, not in an app the writer turned Pebble off for).
/// Elsewhere the Charge key is left alone: no Charge, and Alt opens the menu bar as usual.
static CHARGEABLE: AtomicBool = AtomicBool::new(false);

/// Where the Charge key is: up, down alone, or down but called off by another key or a click.
const IDLE: u8 = 0;
const ALONE: u8 = 1;
const SPOILED: u8 = 2;
static HOLD: AtomicU8 = AtomicU8::new(IDLE);

thread_local! {
    /// Keys whose key-down was kept: their key-up is kept too.
    static KEPT: Cell<[bool; 256]> = const { Cell::new([false; 256]) };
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

/// Whether the box read last is one a Charge works in.
pub fn set_chargeable(yes: bool) {
    CHARGEABLE.store(yes, Ordering::SeqCst);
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
        KeyLevel::Rewrites => REWRITES,
        KeyLevel::Escape => ESCAPE,
    };
    if n == NONE || seq == FIELD.load(Ordering::SeqCst) {
        COUNT.store(count, Ordering::SeqCst);
        RAISED.store(n, Ordering::SeqCst);
        LEVEL.store(n, Ordering::SeqCst);
    }
}

/// Install both hooks on a thread of their own, which then pumps its messages forever.
pub fn start(typed: Sender<Msg>, heard: Sender<Heard>) {
    let _ = CHANNELS.set(Channels { typed, heard });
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

/// The Island key `vk` is at this level, if the Island wants it. As in the
/// extension: Tab and Esc while Candidates show; in Pick Mode also the digits
/// up to the number of Candidates, Enter, Space and the arrows. Over Rewrites:
/// Tab, the up and down arrows, Enter, Esc and the digits, and any other key
/// that types a character, which starts an Instruction. While a Rewrite is on
/// its way, Esc alone. Never with Control, Alt or Windows held, nor Enter with
/// Shift (a new line).
fn island_key(vk: VIRTUAL_KEY, scan: u32, level: u8) -> Option<IslandKey> {
    if level == NONE || held(VK_CONTROL) || held(VK_MENU) || held(VK_LWIN) || held(VK_RWIN) {
        return None;
    }
    if level == ESCAPE {
        return (vk == VK_ESCAPE).then_some(IslandKey::Esc);
    }
    let shift = held(VK_SHIFT);
    if level == REWRITES {
        match vk {
            VK_UP => return Some(IslandKey::Up),
            VK_DOWN => return Some(IslandKey::Down),
            VK_LEFT | VK_RIGHT => return None,
            _ => {}
        }
    }
    let picking = level == PICKING || level == REWRITES;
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
        VK_RETURN if picking && !shift => Some(IslandKey::Enter),
        VK_SPACE if level == PICKING && !shift => Some(IslandKey::Space),
        VK_LEFT if picking => Some(IslandKey::Left),
        VK_RIGHT if picking => Some(IslandKey::Right),
        _ if level == REWRITES => typed_char(vk, scan).map(|text| IslandKey::Text { text }),
        _ => None,
    }
}

/// The level right after `key`, before the webview answers: the next key may come first.
fn level_after(key: &IslandKey, level: u8) -> u8 {
    match key {
        IslandKey::Tab { .. } | IslandKey::Up | IslandKey::Down if level == REWRITES => REWRITES,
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

fn heard(event: Heard) {
    if let Some(c) = CHANNELS.get() {
        let _ = c.heard.send(event);
    }
}

/// Whether `vk` is the Charge key the setting names.
fn is_charge_key(vk: VIRTUAL_KEY) -> bool {
    match CHARGE.load(Ordering::SeqCst) {
        CHARGE_ALT => vk == VK_LMENU || vk == VK_RMENU,
        CHARGE_ALT_RIGHT => vk == VK_RMENU,
        CHARGE_CONTROL => vk == VK_LCONTROL || vk == VK_RCONTROL,
        _ => false,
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
    match CHARGE.load(Ordering::SeqCst) {
        CHARGE_ALT => held(VK_LMENU) || held(VK_RMENU),
        CHARGE_ALT_RIGHT => held(VK_RMENU),
        CHARGE_CONTROL => held(VK_LCONTROL) || held(VK_RCONTROL),
        _ => false,
    }
}

/// A release the hook never heard (Windows hands focus over while the key is
/// down, as when the Composer opens over Rewrites) would leave the key down
/// here for good, and the next Charge spoiled. Before each key the hook takes
/// the keyboard's word for it: if the key is up, so is the hold.
fn forget_lost_release() {
    if HOLD.load(Ordering::SeqCst) != IDLE && !charge_key_held() {
        HOLD.store(IDLE, Ordering::SeqCst);
    }
}

/// Something other than the Charge key happened while it was down: no Charge.
fn spoil_charge() {
    if HOLD.swap(SPOILED, Ordering::SeqCst) == ALONE {
        heard(Heard::Charge(ChargeEvent::Cancel));
    }
}

/// The Charge key, down or up. True when the hook keeps this event from the app.
fn charge_key(vk: VIRTUAL_KEY, down: bool) -> bool {
    if down {
        // Held, the key repeats: the Charge started with the first press.
        if HOLD.load(Ordering::SeqCst) == IDLE {
            let alone = CHARGEABLE.load(Ordering::SeqCst) && !others_held(vk);
            HOLD.store(if alone { ALONE } else { SPOILED }, Ordering::SeqCst);
            if alone {
                heard(Heard::Charge(ChargeEvent::Down));
            }
        }
        return false;
    }
    if HOLD.swap(IDLE, Ordering::SeqCst) != ALONE {
        return false;
    }
    heard(Heard::Charge(ChargeEvent::Up));
    if vk != VK_LMENU && vk != VK_RMENU {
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
                forget_lost_release();
            }
            if is_charge_key(vk) {
                if charge_key(vk, down) {
                    return LRESULT(1);
                }
            } else if down && HOLD.load(Ordering::SeqCst) == ALONE {
                spoil_charge();
            }
            let mut kept = KEPT.get();
            if down && kept[slot] {
                // Auto-repeat of a key the Island took: the whole press is the Island's, up to its release.
                return LRESULT(1);
            }
            if down {
                let level = LEVEL.load(Ordering::SeqCst);
                if let Some(key) = island_key(vk, info.scanCode, level) {
                    let next = level_after(&key, level);
                    LEVEL.store(next, Ordering::SeqCst);
                    RAISED.store(next, Ordering::SeqCst);
                    kept[slot] = true;
                    KEPT.set(kept);
                    heard(Heard::Key(key));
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
        if HOLD.load(Ordering::SeqCst) == ALONE {
            spoil_charge();
        }
        typed();
    }
    unsafe { CallNextHookEx(None, code, wparam, lparam) }
}
