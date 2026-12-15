//! KWin's input method (`zwp_input_method_v1`) as the bridge holds it. KWin
//! starts this process with a private connection (`WAYLAND_SOCKET`) that
//! alone may be the input method. When a text box takes the keyboard, KWin
//! hands over a context: the box's text around the caret and the kind of
//! box. The bridge grabs the keyboard on it, so every key typed into the box
//! comes here first; `keyboard` keeps the Island's and the rest go on to the
//! app, as they were.

use std::sync::OnceLock;

use wayland_client::protocol::{wl_keyboard, wl_registry};
use wayland_client::{Connection, Dispatch, EventQueue, QueueHandle, WEnum};
use wayland_protocols::wp::input_method::zv1::client::zwp_input_method_context_v1::{
    self as context, ZwpInputMethodContextV1,
};
use wayland_protocols::wp::input_method::zv1::client::zwp_input_method_v1::{self as method, ZwpInputMethodV1};
use xkbcommon::xkb;

use super::panel::Panel;
use super::{Around, Context, bridge, field, keyboard};

static CONNECTION: OnceLock<Connection> = OnceLock::new();

/// Send what was asked of KWin now, from whichever thread asked.
pub(super) fn flush() {
    if let Some(connection) = CONNECTION.get() {
        let _ = connection.flush();
    }
}

/// The keyboard as the grab reads it.
pub(super) struct Keys {
    context: xkb::Context,
    pub state: Option<xkb::State>,
}

pub(super) struct State {
    keys: Keys,
    /// Where KWin puts it tells where the caret is (`panel`).
    panel: Panel,
    /// Kept for the context's lifetime: the grab ends with it.
    grab: Option<wl_keyboard::WlKeyboard>,
}

/// KWin's private connection, taken before any other thread starts: connecting
/// takes `WAYLAND_SOCKET` out of the environment, so nothing else can use it.
pub fn connect() -> Result<Connection, String> {
    Connection::connect_to_env().map_err(|e| e.to_string())
}

pub fn run(connection: Connection) -> Result<(), String> {
    let _ = CONNECTION.set(connection.clone());
    let mut queue: EventQueue<State> = connection.new_event_queue();
    let qh = queue.handle();
    connection.display().get_registry(&qh, ());
    let mut state = State {
        keys: Keys { context: xkb::Context::new(xkb::CONTEXT_NO_FLAGS), state: None },
        panel: Panel::default(),
        grab: None,
    };
    loop {
        queue.blocking_dispatch(&mut state).map_err(|e| e.to_string())?;
    }
}

impl Dispatch<wl_registry::WlRegistry, ()> for State {
    fn event(
        state: &mut Self,
        registry: &wl_registry::WlRegistry,
        event: wl_registry::Event,
        _: &(),
        _: &Connection,
        qh: &QueueHandle<Self>,
    ) {
        if let wl_registry::Event::Global { name, interface, .. } = event {
            if interface == "zwp_input_method_v1" {
                registry.bind::<ZwpInputMethodV1, _, _>(name, 1, qh, ());
            }
            state.panel.bind(registry, name, &interface, qh);
        }
    }
}

impl Dispatch<ZwpInputMethodV1, ()> for State {
    fn event(
        state: &mut Self,
        _: &ZwpInputMethodV1,
        event: method::Event,
        _: &(),
        _: &Connection,
        qh: &QueueHandle<Self>,
    ) {
        match event {
            method::Event::Activate { id } => {
                // The grab belongs to the context: each new one is grabbed again.
                if let Some(grab) = state.grab.replace(id.grab_keyboard(qh, ())) {
                    grab.release();
                }
                state.panel.make(qh);
                if let Some(bridge) = bridge().as_mut() {
                    bridge.context =
                        Some(Context { proxy: id, around: None, purpose: 0, hint: 0, reports: 0, serial: 0 });
                    bridge.unsaid = None;
                }
                field::read_in(field::SETTLE);
            }
            method::Event::Deactivate { context } => {
                let current = bridge().as_mut().is_some_and(|bridge| {
                    let current = bridge.context.as_ref().is_some_and(|c| c.proxy == context);
                    if current {
                        bridge.context = None;
                    }
                    current
                });
                context.destroy();
                // One that ended after the next began: the next one's grab stays.
                if !current {
                    return;
                }
                if let Some(grab) = state.grab.take() {
                    grab.release();
                }
                keyboard::forget();
                field::read_in(field::SETTLE);
            }
            _ => {}
        }
    }

    wayland_client::event_created_child!(State, ZwpInputMethodV1, [
        method::EVT_ACTIVATE_OPCODE => (ZwpInputMethodContextV1, ()),
    ]);
}

impl Dispatch<ZwpInputMethodContextV1, ()> for State {
    fn event(
        _: &mut Self,
        proxy: &ZwpInputMethodContextV1,
        event: context::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        let mut guard = bridge();
        let Some(context) = guard.as_mut().and_then(|b| b.context.as_mut()).filter(|c| c.proxy == *proxy) else {
            return;
        };
        match event {
            context::Event::SurroundingText { text, cursor, anchor } => {
                let (cursor, anchor) = (cursor as usize, anchor as usize);
                // Byte offsets that don't fall between characters say nothing to go by.
                let fits = |at: usize| text.is_char_boundary(at);
                context.around = (fits(cursor) && fits(anchor)).then_some(Around { text, cursor, anchor });
                context.reports += 1;
            }
            context::Event::ContentType { hint, purpose } => {
                context.hint = hint;
                context.purpose = purpose;
            }
            context::Event::CommitState { serial } => {
                context.serial = serial;
                drop(guard);
                field::read_in(field::SETTLE);
            }
            context::Event::Reset => {
                drop(guard);
                field::read_in(field::SETTLE);
            }
            _ => {}
        }
    }
}

impl State {
    /// Key `code` released, pressed or repeated (`how`: Wayland's 0, 1, 2): decided as
    /// the Windows hook decides it, and on to the app unless the Island keeps it.
    fn key(&self, code: u32, how: u32, serial: u32, time: u32) {
        let Some(context) = current() else { return };
        if keyboard::decide(&self.keys, code, how != 0, serial, time, &context) {
            return;
        }
        // A repeat goes on as one: the app drops a second press of a key that's down.
        context.key(serial, time, code, how);
        flush();
    }
}

impl Dispatch<wl_keyboard::WlKeyboard, ()> for State {
    fn event(
        state: &mut Self,
        _: &wl_keyboard::WlKeyboard,
        event: wl_keyboard::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        match event {
            wl_keyboard::Event::Keymap { format: WEnum::Value(wl_keyboard::KeymapFormat::XkbV1), fd, size } => {
                // SAFETY: KWin hands over a keymap file of `size` bytes, mapped read-only.
                let keymap = unsafe {
                    xkb::Keymap::new_from_fd(
                        &state.keys.context,
                        fd,
                        size as usize,
                        xkb::KEYMAP_FORMAT_TEXT_V1,
                        xkb::KEYMAP_COMPILE_NO_FLAGS,
                    )
                };
                state.keys.state = keymap.ok().flatten().map(|k| xkb::State::new(&k));
            }
            wl_keyboard::Event::Modifiers { serial, mods_depressed, mods_latched, mods_locked, group } => {
                if let Some(xkb) = state.keys.state.as_mut() {
                    xkb.update_mask(mods_depressed, mods_latched, mods_locked, 0, 0, group);
                }
                if let Some(context) = current() {
                    context.modifiers(serial, mods_depressed, mods_latched, mods_locked, group);
                    flush();
                }
            }
            wl_keyboard::Event::Key { serial, time, key, state: how } => {
                // KWin repeats a held key itself, as `Repeated`.
                let how = match how {
                    WEnum::Value(wl_keyboard::KeyState::Released) => 0,
                    WEnum::Value(wl_keyboard::KeyState::Pressed) => 1,
                    _ => 2,
                };
                state.key(key, how, serial, time);
            }
            _ => {}
        }
    }
}

/// The context the keyboard is grabbed on.
fn current() -> Option<ZwpInputMethodContextV1> {
    bridge().as_ref().and_then(|b| b.context.as_ref()).map(|c| c.proxy.clone())
}
