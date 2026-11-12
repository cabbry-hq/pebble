//! The Island's window: transparent, click-through and never focused
//! (`focusable(false)` in `lib.rs`), covering the monitor the caret is on so
//! the Island can sit anywhere on it. The webview shows and hides it.

use tauri::{PhysicalPosition, PhysicalSize, WebviewWindow};
use windows::Win32::Foundation::{POINT, RECT};
use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromPoint};
use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};

use super::marks::PixelRect;
use super::uia::ScreenRect;
use crate::marks::Rect;
use crate::native::Anchor;

pub struct Overlay {
    window: WebviewWindow,
    monitor: Option<RECT>,
    /// The monitor's physical pixels per CSS pixel.
    scale: f64,
}

impl Overlay {
    pub fn new(window: WebviewWindow) -> tauri::Result<Self> {
        window.set_ignore_cursor_events(true)?;
        Ok(Self { window, monitor: None, scale: 1.0 })
    }

    /// Cover the monitor `word` is on and say where it is in the window's CSS pixels.
    pub fn place(&mut self, word: ScreenRect) -> Option<Anchor> {
        unsafe {
            let at = POINT { x: word.left as i32, y: word.top as i32 };
            let monitor = MonitorFromPoint(at, MONITOR_DEFAULTTONEAREST);
            let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
            if !GetMonitorInfoW(monitor, &mut info).as_bool() {
                return None;
            }
            let (mut dpi_x, mut dpi_y) = (96, 96);
            let _ = GetDpiForMonitor(monitor, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y);
            let area = info.rcMonitor;
            if self.monitor != Some(area) {
                // The webview hears the new size as a `resize` and places the Island again.
                self.monitor = Some(area);
                let _ = self.window.set_position(PhysicalPosition::new(area.left, area.top));
                let (width, height) = ((area.right - area.left) as u32, (area.bottom - area.top) as u32);
                let _ = self.window.set_size(PhysicalSize::new(width, height));
            }
            let scale = dpi_x as f64 / 96.0;
            self.scale = scale;
            Some(Anchor {
                left: (word.left - area.left as f64) / scale,
                top: (word.top - area.top as f64) / scale,
                height: word.height / scale,
            })
        }
    }

    /// `rect` in the window's CSS pixels, on the monitor it covers now.
    pub fn css(&self, rect: PixelRect) -> Option<Rect> {
        let area = self.monitor?;
        let scale = self.scale;
        Some(Rect {
            left: (rect.left - area.left as f64) / scale,
            top: (rect.top - area.top as f64) / scale,
            width: rect.width / scale,
            height: rect.height / scale,
        })
    }
}
