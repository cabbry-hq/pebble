//! Which windows sit in front of the box, so its Marks aren't drawn over
//! them. The Island's window is topmost, so it keeps no z-order of its own:
//! the windows above the box's in the desktop's order stand in.

use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::Graphics::Dwm::{DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS, DwmGetWindowAttribute};
use windows::Win32::UI::WindowsAndMessaging::{
    GW_HWNDPREV, GWL_EXSTYLE, GetWindow, GetWindowLongW, GetWindowRect, IsIconic, IsWindow, IsWindowVisible,
    WS_EX_TRANSPARENT,
};

use super::marks::PixelRect;

/// More windows than this above the box, and the rest are let be.
const MAX_WINDOWS: usize = 512;

/// Where `window` shows, if it does: visible, not minimized, not hidden by
/// the shell (a Store app's window in the background is "cloaked"), and not
/// see-through to the pointer (overlays like the Island's own).
fn shown(window: HWND) -> Option<PixelRect> {
    unsafe {
        if !IsWindowVisible(window).as_bool() || IsIconic(window).as_bool() {
            return None;
        }
        if GetWindowLongW(window, GWL_EXSTYLE) as u32 & WS_EX_TRANSPARENT.0 != 0 {
            return None;
        }
        let mut cloaked = 0u32;
        let size = size_of::<u32>() as u32;
        if DwmGetWindowAttribute(window, DWMWA_CLOAKED, (&raw mut cloaked).cast(), size).is_ok() && cloaked != 0 {
            return None;
        }
        // The frame as drawn: the window's rectangle also counts the resize borders, which are invisible.
        let mut r = RECT::default();
        let size = size_of::<RECT>() as u32;
        if DwmGetWindowAttribute(window, DWMWA_EXTENDED_FRAME_BOUNDS, (&raw mut r).cast(), size).is_err() {
            GetWindowRect(window, &mut r).ok()?;
        }
        Some(PixelRect {
            left: r.left as f64,
            top: r.top as f64,
            width: (r.right - r.left) as f64,
            height: (r.bottom - r.top) as f64,
        })
    }
}

fn overlap(a: &PixelRect, b: &PixelRect) -> Option<PixelRect> {
    let left = a.left.max(b.left);
    let top = a.top.max(b.top);
    let right = (a.left + a.width).min(b.left + b.width);
    let bottom = (a.top + a.height).min(b.top + b.height);
    (right > left && bottom > top).then_some(PixelRect { left, top, width: right - left, height: bottom - top })
}

/// The parts of `frame` that windows in front of `window` cover; none when
/// that window is gone or minimized.
pub fn covers(window: HWND, frame: &PixelRect) -> Option<Vec<PixelRect>> {
    unsafe {
        if !IsWindow(Some(window)).as_bool() || shown(window).is_none() {
            return None;
        }
        let mut out = Vec::new();
        let mut next = GetWindow(window, GW_HWNDPREV);
        for _ in 0..MAX_WINDOWS {
            let Ok(above) = next else { break };
            if above.is_invalid() {
                break;
            }
            out.extend(shown(above).and_then(|r| overlap(&r, frame)));
            next = GetWindow(above, GW_HWNDPREV);
        }
        Some(out)
    }
}
