//! What Windows tells Pebble besides the hooks' keys and clicks, as WinEvents
//! on the hooks' thread:
//! - focus moving, in the window in front or to another: the box is read again;
//! - the window in front moving or resizing: its Marks hide at once, rather than
//!   at the next look at the box;
//! - Chromium asking whether a screen reader listens: Pebble answers, so Slack,
//!   Discord and Teams build their whole accessibility tree before the first box
//!   is read, not only after.

use std::cell::Cell;
use std::sync::OnceLock;
use std::sync::mpsc::Sender;
use std::time::{Duration, Instant};

use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
use windows::Win32::UI::Accessibility::{HWINEVENTHOOK, SetWinEventHook, WINEVENTPROC};
use windows::Win32::UI::WindowsAndMessaging::{
    EVENT_OBJECT_FOCUS, EVENT_OBJECT_LOCATIONCHANGE, EVENT_SYSTEM_ALERT, EVENT_SYSTEM_MOVESIZESTART, EnumChildWindows,
    EnumWindows, GetClassNameW, GetForegroundWindow, GetWindowThreadProcessId, SMTO_ABORTIFHUNG, SendMessageTimeoutW,
    WINEVENT_OUTOFCONTEXT, WINEVENT_SKIPOWNPROCESS, WM_GETOBJECT,
};
use windows::core::BOOL;

use super::{Msg, home, uia};

/// The window itself, not a part of it (a caret, a scroll bar, the pointer).
const OBJID_WINDOW: i32 = 0;
const CHILDID_SELF: i32 = 0;
/// The object id Chromium raises its alert with: a client asking for that
/// object tells Chromium a screen reader is listening.
const CHROMIUM_ASK: i32 = 1;
/// The window class Chromium draws its pages in.
const RENDER_CLASS: &str = "Chrome_RenderWidgetHostHWND";
/// A move or resize sends many location changes; the Island hears one in this long.
const MOVES_EVERY: Duration = Duration::from_millis(50);
/// How long Chromium has to answer: it's asked from a thread of its own.
const ASK_WAIT_MS: u32 = 500;

static SINK: OnceLock<Sender<Msg>> = OnceLock::new();

thread_local! {
    /// When the Island last heard of a move.
    static MOVED_AT: Cell<Option<Instant>> = const { Cell::new(None) };
}

/// Listen, on the calling thread (which must pump messages), and wake the Chromium apps already open.
pub(super) fn install(sink: Sender<Msg>) {
    let _ = SINK.set(sink);
    listen(EVENT_OBJECT_FOCUS, Some(focused), "focus");
    listen(EVENT_SYSTEM_MOVESIZESTART, Some(moved), "move");
    listen(EVENT_OBJECT_LOCATIONCHANGE, Some(moved), "location");
    listen(EVENT_SYSTEM_ALERT, Some(alert), "Chromium");
    std::thread::spawn(|| unsafe {
        let _ = EnumWindows(Some(each_window), LPARAM(0));
    });
}

fn listen(event: u32, proc: WINEVENTPROC, what: &str) {
    let flags = WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS;
    if unsafe { SetWinEventHook(event, event, None, proc, 0, 0, flags) }.is_invalid() {
        eprintln!("Pebble: the {what} hook couldn't be installed");
    }
}

fn send(msg: Msg) {
    if let Some(sink) = SINK.get() {
        let _ = sink.send(msg);
    }
}

/// Closing a find box or a dialog hands focus back to the text with no key
/// left to hear, and later than the reads after the key or click that closed it.
unsafe extern "system" fn focused(_: HWINEVENTHOOK, _: u32, _: HWND, _: i32, _: i32, _: u32, _: u32) {
    send(Msg::Typed);
}

unsafe extern "system" fn moved(_: HWINEVENTHOOK, _: u32, window: HWND, object: i32, child: i32, _: u32, _: u32) {
    if object != OBJID_WINDOW || child != CHILDID_SELF || window != unsafe { GetForegroundWindow() } {
        return;
    }
    let now = Instant::now();
    if MOVED_AT.get().is_some_and(|at| now - at < MOVES_EVERY) {
        return;
    }
    MOVED_AT.set(Some(now));
    send(Msg::Moved);
}

unsafe extern "system" fn alert(_: HWINEVENTHOOK, _: u32, window: HWND, object: i32, _: i32, _: u32, _: u32) {
    if object == CHROMIUM_ASK && is_render(window) {
        let raw = window.0 as isize;
        std::thread::spawn(move || wake(HWND(raw as _)));
    }
}

fn is_render(window: HWND) -> bool {
    let mut buf = [0u16; 64];
    let n = unsafe { GetClassNameW(window, &mut buf) };
    usize::try_from(n).is_ok_and(|n| String::from_utf16_lossy(&buf[..n]) == RENDER_CLASS)
}

/// Ask Chromium's page window for its alert's object, as a screen reader
/// would. Browsers are left alone: the extension works there, not this.
fn wake(window: HWND) {
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(window, Some(&mut pid)) };
    if uia::app_of(pid).is_none_or(|app| home::is_browser(&app.exe)) {
        return;
    }
    let ask = LPARAM(CHROMIUM_ASK as isize);
    unsafe { SendMessageTimeoutW(window, WM_GETOBJECT, WPARAM(0), ask, SMTO_ABORTIFHUNG, ASK_WAIT_MS, None) };
}

unsafe extern "system" fn each_window(window: HWND, _: LPARAM) -> BOOL {
    let _ = unsafe { EnumChildWindows(Some(window), Some(each_child), LPARAM(0)) };
    BOOL(1)
}

unsafe extern "system" fn each_child(window: HWND, _: LPARAM) -> BOOL {
    if is_render(window) {
        wake(window);
    }
    BOOL(1)
}
