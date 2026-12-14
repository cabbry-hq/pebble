//! The focused text box through UI Automation: the text around the caret,
//! where the word before it is on screen, and selecting a range to replace.

use std::cell::RefCell;
use std::time::{Duration, Instant};

use windows::Win32::Foundation::{CloseHandle, HWND, POINT, RECT};
use windows::Win32::Graphics::Gdi::{ClientToScreen, MONITOR_DEFAULTTONEAREST, MonitorFromWindow};
use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx};
use windows::Win32::System::Threading::{
    OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
};
use windows::Win32::UI::Accessibility::{
    CUIAutomation8, IUIAutomation, IUIAutomation2, IUIAutomationElement, IUIAutomationTextPattern,
    IUIAutomationTextPattern2, IUIAutomationTextRange, IUIAutomationValuePattern, TextPatternRangeEndpoint_End,
    TextPatternRangeEndpoint_Start, TextUnit_Character, UIA_EditControlTypeId, UIA_TextPattern2Id, UIA_TextPatternId,
    UIA_ValuePatternId,
};
use windows::Win32::UI::HiDpi::{GetDpiForMonitor, GetDpiForWindow, MDT_EFFECTIVE_DPI};
use windows::Win32::UI::WindowsAndMessaging::{
    GUITHREADINFO, GetClassNameW, GetForegroundWindow, GetGUIThreadInfo, GetWindowThreadProcessId,
};
use windows::core::{BOOL, Interface, PWSTR, Result};

use super::home::{Home, TEXT_INPUT, home, host, is_browser, stay_out_of_field, too_narrow};
use super::ia2::Doc;
use super::safearray::doubles;
use crate::words::is_word_char;

/// How much text either side of the caret the Island hears.
pub(super) const BEFORE: i32 = 64;
pub(super) const AFTER: i32 = 16;
/// How long a call into an app may take before it's given up on, so a hung app can't stall Pebble.
const TIMEOUT_MS: u32 = 1000;
/// How long an app may take to make a selection it accepted: Chromium apps
/// (Slack, Discord) make it a moment after `Select` returns.
pub(super) const SELECT_WAIT: Duration = Duration::from_millis(400);
/// How often the selection is read meanwhile.
pub(super) const SELECT_POLL: Duration = Duration::from_millis(15);
/// How many reads of the selection a slow box gets to show it.
const SELECT_READS: u32 = 3;

/// Whether `window` is one of the shell's windows that come and go over the
/// others without taking their place: Snap Assist, the task switcher, Task View.
pub(super) fn passing(window: HWND) -> bool {
    let mut buf = [0u16; 64];
    let n = unsafe { GetClassNameW(window, &mut buf) };
    let class = String::from_utf16_lossy(&buf[..n.max(0) as usize]);
    PASSING.contains(&class.as_str())
}

/// The passing windows' classes; the second stands in for a moment as one closes.
const PASSING: &[&str] = &["XamlExplorerHostIslandWindow", "ForegroundStaging"];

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
    /// The app's name as people know it.
    pub app_name: String,
    pub before: String,
    pub after: String,
    pub word: Option<ScreenRect>,
    /// The caret, or near it.
    pub at: Option<ScreenRect>,
    /// Where the caret is in the box, and how long its text is, in UTF-16 units;
    /// none for a very long box, and no caret while it's scrolled out of sight.
    pub offset: Option<usize>,
    pub length: Option<usize>,
}

pub struct Uia {
    pub(super) automation: IUIAutomation,
    /// What the last read found, so the log says it once each time it changes.
    found: RefCell<String>,
    /// The element focused last outside the shell's passing windows.
    kept: RefCell<Option<IUIAutomationElement>>,
}

/// Where the focused box's text comes from: UI Automation's text pattern, or,
/// where an app gives none (LibreOffice), IAccessible2's paragraphs.
pub(super) enum Source {
    Pattern(IUIAutomationTextPattern),
    Doc(Doc),
}

impl Uia {
    /// On the thread that will use it: UI Automation calls stay on one COM apartment.
    pub fn new() -> Result<Self> {
        unsafe {
            CoInitializeEx(None, COINIT_MULTITHREADED).ok()?;
            let automation: IUIAutomation = CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER)?;
            if let Ok(timeouts) = automation.cast::<IUIAutomation2>() {
                let _ = timeouts.SetConnectionTimeout(TIMEOUT_MS);
                let _ = timeouts.SetTransactionTimeout(TIMEOUT_MS);
            }
            Ok(Self { automation, found: RefCell::new(String::new()), kept: RefCell::new(None) })
        }
    }

    /// The focused element's text pattern and its app, unless Pebble stays out of it
    /// (a password box, a browser, Pebble itself, no text pattern at all).
    pub(super) fn focused(&self) -> Option<(IUIAutomationTextPattern, App)> {
        self.focus().ok()
    }

    /// `focused`, saying why not.
    pub(super) fn focus(&self) -> std::result::Result<(IUIAutomationTextPattern, App), String> {
        let (el, app) = self.vet()?;
        let pattern = text_pattern(&el).ok_or_else(|| format!("no text pattern in {}", app.exe))?;
        Ok((pattern, app))
    }

    /// The focused box's text, through its text pattern or IAccessible2, and its app.
    pub(super) fn source(&self) -> std::result::Result<(Source, App), String> {
        let (el, app) = self.vet()?;
        if let Some(pattern) = text_pattern(&el) {
            return Ok((Source::Pattern(pattern), app));
        }
        let doc = Doc::of(&el).ok_or_else(|| format!("no text pattern in {}", app.exe))?;
        Ok((Source::Doc(doc), app))
    }

    /// The focused element, or, while one of the shell's passing windows is in
    /// front (Snap Assist, the task switcher), the one focused before it: the
    /// window under it keeps its Marks, cut where the shell's window covers them.
    /// Focus in the emoji panel or the touch keyboard keeps the box they type into.
    pub(super) fn focused_element(&self) -> Result<IUIAutomationElement> {
        let kept = || self.kept.borrow().clone();
        if passing(unsafe { GetForegroundWindow() })
            && let Some(el) = kept()
        {
            return Ok(el);
        }
        let el = unsafe { self.automation.GetFocusedElement()? };
        let pid = unsafe { el.CurrentProcessId() }.unwrap_or_default();
        if app_of(pid as u32).is_some_and(|app| app.exe == TEXT_INPUT)
            && let Some(kept) = kept()
        {
            return Ok(kept);
        }
        self.kept.replace(Some(el.clone()));
        Ok(el)
    }

    /// The focused element and its app, unless Pebble stays out of it.
    fn vet(&self) -> std::result::Result<(IUIAutomationElement, App), String> {
        unsafe {
            // Pebble's own windows: their web content belongs to msedgewebview2.exe, not this process.
            let mut owner = 0;
            GetWindowThreadProcessId(GetForegroundWindow(), Some(&mut owner));
            if owner == std::process::id() {
                return Err("Pebble's own window has focus".into());
            }
            let el = self.focused_element().map_err(|e| format!("no focused element: {e}"))?;
            if el.CurrentIsPassword().map(|b| b.as_bool()).unwrap_or(true) {
                return Err("a password box has focus".into());
            }
            let pid = el.CurrentProcessId().map_err(|e| format!("no process: {e}"))?;
            let app = host(app_of(pid as u32).ok_or("no app name")?, owner);
            if is_browser(&app.exe) {
                return Err(format!("{} is a browser", app.exe));
            }
            if let Some(what) = crate::stay_out::exe(&app.exe) {
                return Err(format!("{} is {what}", app.name));
            }
            if el
                .GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId)
                .is_ok_and(|value| value.CurrentIsReadOnly().is_ok_and(|b| b.as_bool()))
            {
                return Err(format!("a read-only box in {}", app.name));
            }
            let edit = el.CurrentControlType().is_ok_and(|t| t == UIA_EditControlTypeId);
            match home(&self.automation, &el) {
                Home::Choices => return Err(format!("a box in a list of choices in {} (a setting)", app.name)),
                Home::Toolbar => return Err(format!("a box in a toolbar in {} (a setting)", app.name)),
                Home::Dialog if edit => {
                    return Err(format!("a field in a dialog in {} (a command or a file name)", app.name));
                }
                _ => {}
            }
            if too_narrow(&el) {
                return Err(format!("a box too narrow for writing in {}", app.name));
            }
            if let Some(word) = stay_out_of_field(&el) {
                return Err(format!("a field for {word:?} in {}, not writing", app.name));
            }
            Ok((el, app))
        }
    }

    /// The caret as an empty range: TextPattern2 knows it; a plain TextPattern
    /// has only the selection, whose end is where typing goes.
    pub(super) fn caret(pattern: &IUIAutomationTextPattern) -> Option<IUIAutomationTextRange> {
        unsafe {
            if let Ok(pattern2) = pattern.cast::<IUIAutomationTextPattern2>() {
                let mut active = BOOL(0);
                if let Ok(caret) = pattern2.GetCaretRange(&mut active) {
                    return Some(caret);
                }
            }
            let selection = pattern.GetSelection().ok()?;
            if selection.Length().ok()? < 1 {
                return None;
            }
            let range = selection.GetElement(0).ok()?;
            range.MoveEndpointByRange(TextPatternRangeEndpoint_Start, &range, TextPatternRangeEndpoint_End).ok()?;
            Some(range)
        }
    }

    /// The text of the first selected range.
    pub(super) fn selected(pattern: &IUIAutomationTextPattern) -> Option<String> {
        unsafe {
            let selection = pattern.GetSelection().ok()?;
            Some(selection.GetElement(0).ok()?.GetText(-1).ok()?.to_string())
        }
    }

    /// Whether the selection comes to pass `ok` within `SELECT_WAIT` of a `Select`, or a few
    /// reads of it where one takes longer (the new Outlook's long body takes half a second).
    pub(super) fn selection_settles(pattern: &IUIAutomationTextPattern, ok: impl Fn(Option<&str>) -> bool) -> bool {
        let start = Instant::now();
        let mut until = start + SELECT_WAIT;
        loop {
            let asked = Instant::now();
            let now = Self::selected(pattern);
            if ok(now.as_deref()) {
                return true;
            }
            until = until.max(start + asked.elapsed() * SELECT_READS);
            if Instant::now() >= until {
                return false;
            }
            std::thread::sleep(SELECT_POLL);
        }
    }

    /// Log what a read found, once each time it changes: why Pebble reads no
    /// box, or which app's box it reads.
    fn log(&self, found: String) {
        if *self.found.borrow() != found {
            eprintln!("Pebble: {found}");
            self.found.replace(found);
        }
    }

    pub fn read(&self) -> Option<Snapshot> {
        let (source, app) = self.source().map_err(|why| self.log(format!("no box: {why}"))).ok()?;
        let pattern = match source {
            Source::Pattern(pattern) => pattern,
            Source::Doc(doc) => {
                self.log(format!("reading a document in {} through IAccessible2", app.name));
                return Some(doc.snapshot(app));
            }
        };
        self.log(format!("reading a box in {}", app.name));
        let caret = Self::caret(&pattern)?;
        unsafe {
            let before_range = caret.Clone().ok()?;
            before_range.MoveEndpointByUnit(TextPatternRangeEndpoint_Start, TextUnit_Character, -BEFORE).ok()?;
            let before = before_range.GetText(-1).ok()?.to_string();
            let after_range = caret.Clone().ok()?;
            after_range.MoveEndpointByUnit(TextPatternRangeEndpoint_End, TextUnit_Character, AFTER).ok()?;
            let after = after_range.GetText(-1).ok()?.to_string();
            let word_chars = before.chars().rev().take_while(|c| is_word_char(*c)).count() as i32;
            let word = if word_chars > 0 { word_rect(&caret, word_chars).or_else(gui_caret) } else { None };
            // Where a Charge points when there's no word: the character before the caret, or the caret itself.
            let at = word.or_else(|| if before.is_empty() { None } else { word_rect(&caret, 1) }).or_else(gui_caret);
            let (offset, length) = Self::offsets(&pattern, &caret).unzip();
            Some(Snapshot { app: app.exe, app_name: app.name, before, after, word, at, offset, length })
        }
    }

    /// Select the `before` characters before the caret and the `after` after it if they read `expect`.
    pub fn select_around_caret(&self, before: usize, after: usize, expect: &str) -> std::result::Result<(), String> {
        let gone = || "The text box isn't focused any more.".to_string();
        let pattern = match self.source().map_err(|_| gone())?.0 {
            Source::Pattern(pattern) => pattern,
            Source::Doc(doc) => return doc.select_around_caret(before, after, expect),
        };
        let caret = Self::caret(&pattern).ok_or_else(gone)?;
        unsafe {
            let range = caret.Clone().map_err(|e| e.to_string())?;
            range
                .MoveEndpointByUnit(TextPatternRangeEndpoint_Start, TextUnit_Character, -(before as i32))
                .map_err(|e| e.to_string())?;
            if after > 0 {
                range
                    .MoveEndpointByUnit(TextPatternRangeEndpoint_End, TextUnit_Character, after as i32)
                    .map_err(|e| e.to_string())?;
            }
            let text = range.GetText(-1).map_err(|e| e.to_string())?.to_string();
            if text != expect {
                return Err("The text changed. Try again.".into());
            }
            // Some apps accept the selection and don't make it: typing then would add, not replace.
            // One still busy with the last keys can drop it: it's made a second time before giving up.
            for _ in 0..2 {
                range.Select().map_err(|e| e.to_string())?;
                if Self::selection_settles(&pattern, |now| now == Some(expect)) {
                    return Ok(());
                }
            }
        }
        Err("This app didn't let Pebble select the word.".into())
    }

    /// Put the caret back where `select_around_caret` found it, `after` characters
    /// before the selection's end: a pick given up on mustn't leave the word
    /// selected for the next key to replace.
    pub fn unselect(&self, after: usize) {
        let Ok((source, _)) = self.source() else { return };
        let pattern = match source {
            Source::Pattern(pattern) => pattern,
            Source::Doc(doc) => return doc.unselect(after),
        };
        unsafe {
            let Some(range) = pattern.GetSelection().ok().and_then(|s| s.GetElement(0).ok()) else { return };
            if range.MoveEndpointByRange(TextPatternRangeEndpoint_Start, &range, TextPatternRangeEndpoint_End).is_err()
            {
                return;
            }
            if after > 0 && range.Move(TextUnit_Character, -(after as i32)).is_err() {
                return;
            }
            let _ = range.Select();
        }
    }
}

/// The box around the `chars` characters before the caret: its first line's left, top and height.
unsafe fn word_rect(caret: &IUIAutomationTextRange, chars: i32) -> Option<ScreenRect> {
    unsafe {
        let range = caret.Clone().ok()?;
        range.MoveEndpointByUnit(TextPatternRangeEndpoint_Start, TextUnit_Character, -chars).ok()?;
        let rects = doubles(range.GetBoundingRectangles().ok()?);
        let [left, top, _width, height] = rects.get(..4)?.try_into().ok()?;
        (height > 0.0).then_some(ScreenRect { left, top, height })
    }
}

/// The system caret of the foreground window, for apps whose text ranges have no boxes.
pub(super) fn gui_caret() -> Option<ScreenRect> {
    unsafe {
        let thread = GetWindowThreadProcessId(GetForegroundWindow(), None);
        let mut info = GUITHREADINFO { cbSize: size_of::<GUITHREADINFO>() as u32, ..Default::default() };
        GetGUIThreadInfo(thread, &mut info).ok()?;
        let window = info.hwndCaret;
        if window == HWND::default() {
            return None;
        }
        // The caret is in the window's own client units, which Windows scales
        // for apps that aren't DPI aware; the client origin comes out physical.
        let mut origin = POINT::default();
        ClientToScreen(window, &mut origin).ok().ok()?;
        let (mut dpi, mut _dpi_y) = (96, 96);
        let monitor = MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST);
        let _ = GetDpiForMonitor(monitor, MDT_EFFECTIVE_DPI, &mut dpi, &mut _dpi_y);
        let scale = dpi as f64 / GetDpiForWindow(window).max(1) as f64;
        let RECT { left, top, bottom, .. } = info.rcCaret;
        Some(ScreenRect {
            left: origin.x as f64 + left as f64 * scale,
            top: origin.y as f64 + top as f64 * scale,
            height: (bottom - top) as f64 * scale,
        })
    }
}

/// An element's text pattern, through TextPattern2 where it has one.
pub(super) fn text_pattern(el: &IUIAutomationElement) -> Option<IUIAutomationTextPattern> {
    unsafe {
        el.GetCurrentPatternAs::<IUIAutomationTextPattern2>(UIA_TextPattern2Id)
            .ok()
            .and_then(|p| p.cast::<IUIAutomationTextPattern>().ok())
            .or_else(|| el.GetCurrentPatternAs::<IUIAutomationTextPattern>(UIA_TextPatternId).ok())
    }
}

/// An app: its program file ("slack.exe"), which settings keep, and the name people know it by.
pub struct App {
    pub exe: String,
    pub name: String,
}

pub(super) fn app_of(pid: u32) -> Option<App> {
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = [0u16; 1024];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len);
        let _ = CloseHandle(process);
        ok.ok()?;
        let path = String::from_utf16_lossy(&buf[..len as usize]);
        let exe = path.rsplit('\\').next()?.to_lowercase();
        Some(App { exe, name: super::app_name::friendly(&path) })
    }
}
