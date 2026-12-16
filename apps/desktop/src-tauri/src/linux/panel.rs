//! The panel Pebble's tray icon sits on, light or dark, so the mono icon is
//! drawn in the colour that shows on it.

use zbus::blocking::Connection;
use zbus::zvariant::OwnedValue;

/// Whether the panel is light. GNOME's top bar is dark in its light and dark
/// styles alike. Plasma's panel follows the colour scheme, which the desktop
/// portal reports: 1 dark, 2 light, 0 no preference (Breeze, which is light).
pub fn light() -> bool {
    super::layer::kde() && scheme() != Some(1)
}

fn scheme() -> Option<u32> {
    let bus = Connection::session().ok()?;
    let reply = bus
        .call_method(
            Some("org.freedesktop.portal.Desktop"),
            "/org/freedesktop/portal/desktop",
            Some("org.freedesktop.portal.Settings"),
            "ReadOne",
            &("org.freedesktop.appearance", "color-scheme"),
        )
        .ok()?;
    u32::try_from(reply.body().deserialize::<OwnedValue>().ok()?).ok()
}
