//! Each key the grab hears, decided the moment it arrives, in the order the
//! Windows hook decides (`win/hook.rs`): the Charge key, a Composer opening,
//! then the Island's keys at the level the app set. True keeps the key from
//! the app; the rest go on as they were.

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

use wayland_protocols::wp::input_method::zv1::client::zwp_input_method_context_v1::ZwpInputMethodContextV1;
use xkbcommon::xkb::{self, Keycode, Keysym};

use super::input::{Keys, flush};
use super::{bridge, field};
use crate::compose;
use crate::keys::{self, Pressed};
use crate::native::{ChargeKey, IslandKey};

/// Linux key codes (XKB's less 8).
const TAB: u32 = 15;
const CONTROLS: [u32; 2] = [29, 97];
const ALTS: [u32; 2] = [56, 100];
/// Shift, Control, Alt and Super, left and right.
const MODIFIERS: [u32; 8] = [42, 54, 29, 97, 56, 100, 125, 126];

#[derive(Default)]
struct Held {
    /// Keys down now, as the grab heard them.
    down: HashSet<u32>,
    /// Keys the Island took: their repeats and releases are its too.
    kept: HashSet<u32>,
    /// The Tab that started Pick Mode, and whether with Shift: a letter typed
    /// next means the writer wanted the Tab, so it goes to the app first.
    tab_pick: Option<bool>,
    /// Each kept key as the app may give it back (`PassKey`), with its code.
    raw: HashMap<String, u32>,
    /// The last key's serial and time, for keys sent on later.
    last: (u32, u32),
}

static HELD: Mutex<Option<Held>> = Mutex::new(None);

fn with<R>(then: impl FnOnce(&mut Held) -> R) -> R {
    let mut guard = HELD.lock().unwrap_or_else(|e| e.into_inner());
    then(guard.get_or_insert_with(Held::default))
}

/// The keyboard went to another box: what was held there is gone, and keys let go
/// elsewhere (Alt after Alt+Tab) were never heard going up.
pub(super) fn forget() {
    with(|held| {
        held.down.clear();
        held.kept.clear();
        held.tab_pick = None;
    });
    keys::spoil_charge();
}

fn is_charge(code: u32) -> bool {
    match keys::charge_key() {
        Some(ChargeKey::Alt) => ALTS.contains(&code),
        Some(ChargeKey::AltRight) => code == ALTS[1],
        Some(ChargeKey::Control) => CONTROLS.contains(&code),
        None => false,
    }
}

/// The key `code` as the Island reads it, in the writer's layout.
fn pressed(sym: Keysym) -> Pressed {
    use xkbcommon::xkb::keysyms as k;
    match sym.raw() {
        k::KEY_Tab | k::KEY_ISO_Left_Tab => Pressed::Tab,
        k::KEY_Escape => Pressed::Esc,
        k::KEY_Return | k::KEY_KP_Enter => Pressed::Enter,
        k::KEY_BackSpace => Pressed::Backspace,
        k::KEY_space => Pressed::Space,
        k::KEY_Left | k::KEY_KP_Left => Pressed::Left,
        k::KEY_Right | k::KEY_KP_Right => Pressed::Right,
        k::KEY_Up | k::KEY_KP_Up => Pressed::Up,
        k::KEY_Down | k::KEY_KP_Down => Pressed::Down,
        s @ k::KEY_1..=k::KEY_9 => Pressed::Digit((s - k::KEY_0) as u8),
        s @ k::KEY_KP_1..=k::KEY_KP_9 => Pressed::Digit((s - k::KEY_KP_0) as u8),
        _ => Pressed::Other,
    }
}

/// Decide key `code`, pressed or released: true when the Island keeps it.
pub(super) fn decide(
    board: &Keys,
    code: u32,
    down: bool,
    serial: u32,
    time: u32,
    context: &ZwpInputMethodContextV1,
) -> bool {
    let Some(xkb) = board.state.as_ref() else { return false };
    let key = Keycode::new(code + 8);
    let sym = xkb.key_get_one_sym(key);
    let (charge_held, others_held, was_kept) = with(|held| {
        held.last = (serial, time);
        let charge_held = held.down.iter().any(|&c| is_charge(c));
        let others = held.down.iter().any(|&c| c != code && MODIFIERS.contains(&c));
        if down {
            held.down.insert(code);
        } else {
            held.down.remove(&code);
        }
        (charge_held, others, held.kept.contains(&code))
    });
    if !linked() {
        return false;
    }
    if down {
        keys::forget_lost_release(|| charge_held);
    }
    if is_charge(code) {
        if down {
            keys::charge_down(!others_held);
        } else {
            keys::charge_up();
        }
        return false;
    } else if down && keys::charging() {
        keys::spoil_charge();
    }
    if !down {
        // The release of a key the Island took is its too.
        return was_kept && with(|held| held.kept.remove(&code));
    }
    if was_kept {
        return true;
    }
    let active = |name: &str| xkb.mod_name_is_active(name, xkb::STATE_MODS_EFFECTIVE);
    let chord = active(xkb::MOD_NAME_CTRL) || active(xkb::MOD_NAME_ALT) || active(xkb::MOD_NAME_LOGO);
    let shift = active(xkb::MOD_NAME_SHIFT);
    let modifier = MODIFIERS.contains(&code) || sym.is_modifier_key();
    let typing = || {
        let text = xkb.key_get_utf8(key);
        (!text.is_empty() && !text.chars().any(char::is_control)).then_some(text)
    };
    let level = keys::level();
    if !modifier && compose::key(&pressed(sym), chord, typing) {
        with(|held| held.kept.insert(code));
        return true;
    }
    if let Some(island) = keys::island_key(pressed(sym), shift, chord, level, typing) {
        let tab = match island {
            IslandKey::Tab { shift } if level == keys::OFFERING || level == keys::SELECTED => Some(shift),
            _ => None,
        };
        let raw = serde_json::to_string(&island).unwrap_or_default();
        with(|held| {
            held.kept.insert(code);
            held.tab_pick = tab;
            held.raw.insert(raw, code);
        });
        keys::keep(island, level);
        return true;
    }
    if !modifier {
        // The app has the key: what the Island shows may be out of date until the box is read again.
        keys::drop_level();
        if let Some(bridge) = bridge().as_mut() {
            bridge.unsure();
        }
        field::after_key();
        let tab = with(|held| held.tab_pick.take()).filter(|_| level == keys::PICKING && !chord && typing().is_some());
        if tab.is_some() {
            // The Tab first, then this key, as the writer typed them.
            context.key(serial, time, TAB, 1);
            context.key(serial, time, TAB, 0);
            flush();
        }
    }
    false
}

/// Whether an app has said Hello: before that, every key is the app's.
fn linked() -> bool {
    bridge().as_ref().is_some_and(|b| b.app.is_some())
}

/// Give the app a key the Island kept but had no use for after all.
pub(super) fn pass(key: &str) {
    let Some((code, (serial, time))) = with(|held| held.raw.get(key).copied().map(|c| (c, held.last))) else {
        return;
    };
    let context = bridge().as_ref().and_then(|b| b.context.as_ref()).map(|c| c.proxy.clone());
    if let Some(context) = context {
        context.key(serial, time, code, 1);
        context.key(serial, time, code, 0);
        flush();
    }
}
