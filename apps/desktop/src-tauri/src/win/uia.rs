//! The focused text box through UI Automation: the text around the caret,
//! where the word before it is on screen, and selecting a range to replace.

use windows::Win32::Foundation::{CloseHandle, HWND, POINT, RECT};
use windows::Win32::Graphics::Gdi::ClientToScreen;
use windows::Win32::System::Com::{
    CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, SAFEARRAY,
};
use windows::Win32::System::Ole::{
    SafeArrayAccessData, SafeArrayDestroy, SafeArrayGetUBound, SafeArrayUnaccessData,
};
use windows::Win32::System::Threading::{
    OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
};
use windows::Win32::UI::Accessibility::{
    CUIAutomation8, IUIAutomation, IUIAutomationTextPattern2, IUIAutomationTextRange,
    TextPatternRangeEndpoint_End, TextPatternRangeEndpoint_Start, TextUnit_Character,
    UIA_TextPattern2Id,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GUITHREADINFO, GetForegroundWindow, GetGUIThreadInfo, GetWindowThreadProcessId,
};
use windows::core::{BOOL, PWSTR, Result};

/// How much text either side of the caret the Island hears.
const BEFORE: i32 = 64;
const AFTER: i32 = 16;

/// Browsers get the extension, which knows the page; the desktop app stays out of them.
const BROWSERS: &[&str] = &[
    "chrome.exe",
    "msedge.exe",
    "firefox.exe",
    "brave.exe",
    "opera.exe",
    "vivaldi.exe",
    "arc.exe",
    "chromium.exe",
    "iexplore.exe",
    "librewolf.exe",
    "waterfox.exe",
    "floorp.exe",
    "zen.exe",
    "thorium.exe",
    "yandex.exe",
];

/// The word before the caret, in physical screen pixels.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ScreenRect {
    pub left: f64,
    pub top: f64,
    pub height: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Snapshot {
    pub app: String,
    pub before: String,
    pub after: String,
    pub word: Option<ScreenRect>,
}

pub struct Uia {
    automation: IUIAutomation,
}

impl Uia {
    /// On the thread that will use it: UI Automation calls stay on one COM apartment.
    pub fn new() -> Result<Self> {
        unsafe {
            CoInitializeEx(None, COINIT_MULTITHREADED).ok()?;
            let automation: IUIAutomation =
                CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER)?;
            Ok(Self { automation })
        }
    }

    /// The focused element's text pattern and its app, unless Pebble stays out of it
    /// (a password box, a browser, Pebble itself, no text pattern at all).
    fn focused(&self) -> Option<(IUIAutomationTextPattern2, String)> {
        unsafe {
            let el = self.automation.GetFocusedElement().ok()?;
            if el.CurrentIsPassword().ok()?.as_bool() {
                return None;
            }
            let pid = el.CurrentProcessId().ok()? as u32;
            if pid == std::process::id() {
                return None;
            }
            let app = exe_name(pid)?;
            if BROWSERS.contains(&app.as_str()) {
                return None;
            }
            let pattern = el
                .GetCurrentPatternAs::<IUIAutomationTextPattern2>(UIA_TextPattern2Id)
                .ok()?;
            Some((pattern, app))
        }
    }

    fn caret(pattern: &IUIAutomationTextPattern2) -> Option<IUIAutomationTextRange> {
        let mut active = BOOL(0);
        unsafe { pattern.GetCaretRange(&mut active).ok() }
    }

    pub fn read(&self) -> Option<Snapshot> {
        let (pattern, app) = self.focused()?;
        let caret = Self::caret(&pattern)?;
        unsafe {
            let before_range = caret.Clone().ok()?;
            before_range
                .MoveEndpointByUnit(TextPatternRangeEndpoint_Start, TextUnit_Character, -BEFORE)
                .ok()?;
            let before = before_range.GetText(-1).ok()?.to_string();
            let after_range = caret.Clone().ok()?;
            after_range
                .MoveEndpointByUnit(TextPatternRangeEndpoint_End, TextUnit_Character, AFTER)
                .ok()?;
            let after = after_range.GetText(-1).ok()?.to_string();
            let word_chars = before
                .chars()
                .rev()
                .take_while(|c| is_word_char(*c))
                .count() as i32;
            let word = if word_chars > 0 {
                word_rect(&caret, word_chars).or_else(gui_caret)
            } else {
                None
            };
            Some(Snapshot {
                app,
                before,
                after,
                word,
            })
        }
    }

    /// Select the `count` characters before the caret if they read `expect`.
    pub fn select_before_caret(
        &self,
        count: usize,
        expect: &str,
    ) -> std::result::Result<(), String> {
        let gone = || "The text box isn't focused any more.".to_string();
        let (pattern, _) = self.focused().ok_or_else(gone)?;
        let caret = Self::caret(&pattern).ok_or_else(gone)?;
        unsafe {
            let range = caret.Clone().map_err(|e| e.to_string())?;
            range
                .MoveEndpointByUnit(
                    TextPatternRangeEndpoint_Start,
                    TextUnit_Character,
                    -(count as i32),
                )
                .map_err(|e| e.to_string())?;
            let text = range.GetText(-1).map_err(|e| e.to_string())?.to_string();
            if text != expect {
                return Err("The text changed. Try again.".into());
            }
            range.Select().map_err(|e| e.to_string())
        }
    }
}

pub fn is_word_char(c: char) -> bool {
    c.is_alphabetic() || c == '\'' || c == '\u{2019}'
}

/// The box around the `chars` characters before the caret: its first line's left, top and height.
unsafe fn word_rect(caret: &IUIAutomationTextRange, chars: i32) -> Option<ScreenRect> {
    unsafe {
        let range = caret.Clone().ok()?;
        range
            .MoveEndpointByUnit(TextPatternRangeEndpoint_Start, TextUnit_Character, -chars)
            .ok()?;
        let rects = doubles(range.GetBoundingRectangles().ok()?);
        let [left, top, _width, height] = rects.get(..4)?.try_into().ok()?;
        (height > 0.0).then_some(ScreenRect { left, top, height })
    }
}

/// The values of a SAFEARRAY of doubles, which is then freed.
unsafe fn doubles(array: *mut SAFEARRAY) -> Vec<f64> {
    if array.is_null() {
        return Vec::new();
    }
    unsafe {
        let mut out = Vec::new();
        if let Ok(upper) = SafeArrayGetUBound(array, 1) {
            let mut data = std::ptr::null_mut();
            if SafeArrayAccessData(array, &mut data).is_ok() {
                let len = (upper + 1).max(0) as usize;
                out.extend_from_slice(std::slice::from_raw_parts(data as *const f64, len));
                let _ = SafeArrayUnaccessData(array);
            }
        }
        let _ = SafeArrayDestroy(array);
        out
    }
}

/// The system caret of the foreground window, for apps whose text ranges have no boxes.
fn gui_caret() -> Option<ScreenRect> {
    unsafe {
        let window = GetForegroundWindow();
        let thread = GetWindowThreadProcessId(window, None);
        let mut info = GUITHREADINFO {
            cbSize: size_of::<GUITHREADINFO>() as u32,
            ..Default::default()
        };
        GetGUIThreadInfo(thread, &mut info).ok()?;
        if info.hwndCaret == HWND::default() {
            return None;
        }
        let RECT {
            left, top, bottom, ..
        } = info.rcCaret;
        let mut at = POINT { x: left, y: top };
        ClientToScreen(info.hwndCaret, &mut at).ok().ok()?;
        Some(ScreenRect {
            left: at.x as f64,
            top: at.y as f64,
            height: (bottom - top) as f64,
        })
    }
}

/// The lowercase file name of process `pid`'s executable ("notepad.exe").
fn exe_name(pid: u32) -> Option<String> {
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = [0u16; 1024];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(
            process,
            PROCESS_NAME_WIN32,
            PWSTR(buf.as_mut_ptr()),
            &mut len,
        );
        let _ = CloseHandle(process);
        ok.ok()?;
        let path = String::from_utf16_lossy(&buf[..len as usize]);
        Some(path.rsplit('\\').next()?.to_lowercase())
    }
}
