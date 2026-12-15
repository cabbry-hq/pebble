//! Where the caret is when the box's accessibility tree can't say (Qt Quick's
//! boxes give every character an empty place). KWin never tells an input
//! method where the caret is, but it places an input method's overlay panel
//! (the candidate popup of a keyboard for another language) just under it.
//! The bridge keeps one panel, a single see-through pixel that takes no
//! input, and KWin's script tells where KWin put it (`pebble.js`).

use std::io::Write;
use std::os::fd::AsFd;

use wayland_client::protocol::{wl_buffer, wl_compositor, wl_region, wl_registry, wl_shm, wl_shm_pool, wl_surface};
use wayland_client::{QueueHandle, delegate_noop};
use wayland_protocols::wp::input_method::zv1::client::zwp_input_panel_surface_v1::ZwpInputPanelSurfaceV1;
use wayland_protocols::wp::input_method::zv1::client::zwp_input_panel_v1::ZwpInputPanelV1;

use super::input::State;

/// What the panel needs from KWin, and whether it's made.
#[derive(Default)]
pub(super) struct Panel {
    compositor: Option<wl_compositor::WlCompositor>,
    shm: Option<wl_shm::WlShm>,
    panel: Option<ZwpInputPanelV1>,
    made: bool,
}

impl Panel {
    /// Bind what the panel needs as KWin offers it.
    pub fn bind(&mut self, registry: &wl_registry::WlRegistry, name: u32, interface: &str, qh: &QueueHandle<State>) {
        match interface {
            "wl_compositor" => self.compositor = Some(registry.bind(name, 4, qh, ())),
            "wl_shm" => self.shm = Some(registry.bind(name, 1, qh, ())),
            "zwp_input_panel_v1" => self.panel = Some(registry.bind(name, 1, qh, ())),
            _ => {}
        }
    }

    /// Make the panel, once: KWin shows it whenever a box has the keyboard.
    pub fn make(&mut self, qh: &QueueHandle<State>) {
        if self.made {
            return;
        }
        let (Some(compositor), Some(shm), Some(panel)) = (&self.compositor, &self.shm, &self.panel) else { return };
        let Some(buffer) = pixel(shm, qh) else { return };
        self.made = true;
        let surface = compositor.create_surface(qh, ());
        // The pointer goes through it.
        let none = compositor.create_region(qh, ());
        surface.set_input_region(Some(&none));
        none.destroy();
        let place = panel.get_input_panel_surface(&surface, qh, ());
        place.set_overlay_panel();
        surface.attach(Some(&buffer), 0, 0);
        surface.commit();
    }
}

/// One see-through pixel, in memory KWin reads.
fn pixel(shm: &wl_shm::WlShm, qh: &QueueHandle<State>) -> Option<wl_buffer::WlBuffer> {
    let dir = std::env::var_os("XDG_RUNTIME_DIR")?;
    let path = std::path::Path::new(&dir).join(format!("pebble-panel-{}", std::process::id()));
    let mut file = std::fs::OpenOptions::new().read(true).write(true).create(true).truncate(true).open(&path).ok()?;
    let _ = std::fs::remove_file(&path);
    file.write_all(&[0; 4]).ok()?;
    let pool = shm.create_pool(file.as_fd(), 4, qh, ());
    let buffer = pool.create_buffer(0, 1, 1, 4, wl_shm::Format::Argb8888, qh, ());
    pool.destroy();
    Some(buffer)
}

delegate_noop!(State: ignore wl_compositor::WlCompositor);
delegate_noop!(State: ignore wl_shm::WlShm);
delegate_noop!(State: ignore wl_shm_pool::WlShmPool);
delegate_noop!(State: ignore wl_buffer::WlBuffer);
delegate_noop!(State: ignore wl_surface::WlSurface);
delegate_noop!(State: ignore wl_region::WlRegion);
delegate_noop!(State: ignore ZwpInputPanelV1);
delegate_noop!(State: ignore ZwpInputPanelSurfaceV1);
