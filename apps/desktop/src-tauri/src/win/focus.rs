//! The Composer takes typing: the click-through overlay comes forward for it,
//! then hands the keyboard back to the window it came from.

use std::ffi::c_void;
use std::sync::atomic::{AtomicIsize, Ordering};

use tauri::WebviewWindow;
use windows::Win32::Foundation::HWND;
use windows::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
use windows::Win32::UI::Input::KeyboardAndMouse::{KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, SetFocus, VIRTUAL_KEY};
use windows::Win32::UI::WindowsAndMessaging::{
    BringWindowToTop, GetForegroundWindow, GetWindowThreadProcessId, IsWindow, SetForegroundWindow,
};

use super::input;

/// The window that had the keyboard before the Composer took it.
static BEFORE: AtomicIsize = AtomicIsize::new(0);

/// Make the Island the foreground window. Windows lets only the foreground
/// app, or the one that sent the last input, do that: this sends a key that
/// does nothing (0xE8, as the Alt mask) and joins the foreground app's input
/// queue for the moment it takes over. Without the key, a letter the hook kept
/// (typing over Rewrites) leaves Pebble without the right.
/// Runs on the main thread, which owns the Island's window (a command that isn't async).
pub fn take(island: &WebviewWindow) -> Result<(), String> {
    let hwnd = island.hwnd().map_err(|e| e.to_string())?;
    island.set_focusable(true).map_err(|e| e.to_string())?;
    // The pointer reaches the Island too, so a click beside the Composer can close it.
    let _ = island.set_ignore_cursor_events(false);
    let before = unsafe { GetForegroundWindow() };
    if before != hwnd {
        BEFORE.store(before.0 as isize, Ordering::SeqCst);
    }
    if bring_forward(hwnd) {
        Ok(())
    } else {
        give_back(island, false);
        Err("Windows didn't let Pebble take the keyboard.".into())
    }
}

/// Make `hwnd` the foreground window with the keyboard (as `take` describes).
/// tao's own `set_focus` presses an Alt to get the right, which the hook would hear as a Charge.
pub fn bring_forward(hwnd: HWND) -> bool {
    unsafe {
        let before = GetForegroundWindow();
        let theirs = GetWindowThreadProcessId(before, None);
        let ours = GetCurrentThreadId();
        let mask = VIRTUAL_KEY(0xE8);
        let _ = input::keys(&[(mask, KEYBD_EVENT_FLAGS(0)), (mask, KEYEVENTF_KEYUP)]);
        let joined = theirs != 0 && theirs != ours && AttachThreadInput(ours, theirs, true).as_bool();
        let _ = BringWindowToTop(hwnd);
        let taken = SetForegroundWindow(hwnd).as_bool();
        // The webview's host window passes this on to the page.
        let _ = SetFocus(Some(hwnd));
        if joined {
            let _ = AttachThreadInput(ours, theirs, false);
        }
        taken
    }
}

/// Click-through and unfocusable again; with `back`, the window from before
/// gets the keyboard, if the Island still has it (the writer may have
/// switched to another app meanwhile).
pub fn give_back(island: &WebviewWindow, back: bool) {
    let before = HWND(BEFORE.swap(0, Ordering::SeqCst) as *mut c_void);
    if back && !before.is_invalid() {
        unsafe {
            let ours = island.hwnd().ok();
            if IsWindow(Some(before)).as_bool() && ours == Some(GetForegroundWindow()) {
                let _ = SetForegroundWindow(before);
            }
        }
    }
    let _ = island.set_ignore_cursor_events(true);
    let _ = island.set_focusable(false);
}
