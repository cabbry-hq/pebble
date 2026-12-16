//! How WebKitGTK draws Pebble's windows. By default it hands frames over as
//! DMA-BUF buffers, and on some machines a frame never reaches the screen: a
//! Settings page that doesn't change on a click until the window is resized,
//! a Select that opens unseen, part of a page left unpainted. Seen with
//! NVIDIA's driver (beside Intel's or alone), nouveau, virtual machines and
//! some Mesa releases, so no driver check catches them all. WebKit's
//! shared-memory path draws right everywhere, at a cost no one sees in windows
//! this size. Anyone can still choose by setting the variable themselves.

const VAR: &str = "WEBKIT_DISABLE_DMABUF_RENDERER";

/// Picks the renderer. First thing in `run`, before any thread starts: it sets
/// the process's environment, which GTK and WebKit read when they start.
pub fn choose() {
    if std::env::var_os(VAR).is_none() {
        // SAFETY: nothing else runs yet (no Tauri, GTK or other thread), so no one reads the environment meanwhile.
        unsafe { std::env::set_var(VAR, "1") };
    }
}
