//! The Island's window: transparent, click-through, never focused, covering
//! the monitor the caret is on so the Island can sit anywhere on it.

use tauri::{PhysicalPosition, PhysicalSize, WebviewWindow};
use windows::Win32::Foundation::{HWND, POINT, RECT};
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromPoint,
};
use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
use windows::Win32::UI::WindowsAndMessaging::{
    GWL_EXSTYLE, GetWindowLongPtrW, SW_SHOWNOACTIVATE, SetWindowLongPtrW, ShowWindow,
    WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
};

use super::uia::ScreenRect;
use crate::native::Anchor;

pub struct Overlay {
    window: WebviewWindow,
    monitor: Option<RECT>,
}

impl Overlay {
    pub fn new(window: WebviewWindow) -> tauri::Result<Self> {
        window.set_ignore_cursor_events(true)?;
        let hwnd = HWND(window.hwnd()?.0 as _);
        unsafe {
            let style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let extra = (WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT).0 as isize;
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, style | extra);
        }
        Ok(Self {
            window,
            monitor: None,
        })
    }

    /// Cover the monitor `word` is on and say where it is in the window's CSS pixels.
    pub fn place(&mut self, word: ScreenRect) -> Option<Anchor> {
        unsafe {
            let at = POINT {
                x: word.left as i32,
                y: word.top as i32,
            };
            let monitor = MonitorFromPoint(at, MONITOR_DEFAULTTONEAREST);
            let mut info = MONITORINFO {
                cbSize: size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            if !GetMonitorInfoW(monitor, &mut info).as_bool() {
                return None;
            }
            let (mut dpi_x, mut dpi_y) = (96, 96);
            let _ = GetDpiForMonitor(monitor, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y);
            let area = info.rcMonitor;
            if self.monitor != Some(area) {
                self.monitor = Some(area);
                let _ = self
                    .window
                    .set_position(PhysicalPosition::new(area.left, area.top));
                let _ = self.window.set_size(PhysicalSize::new(
                    (area.right - area.left) as u32,
                    (area.bottom - area.top) as u32,
                ));
                let hwnd = HWND(self.window.hwnd().ok()?.0 as _);
                let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            }
            let scale = dpi_x as f64 / 96.0;
            Some(Anchor {
                left: (word.left - area.left as f64) / scale,
                top: (word.top - area.top as f64) / scale,
                height: word.height / scale,
            })
        }
    }
}
