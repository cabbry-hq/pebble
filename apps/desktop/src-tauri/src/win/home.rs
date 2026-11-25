//! Where a focused box sits and what it's for, as far as staying out goes:
//! UI Automation's parents and the box's own labels.

use windows::Win32::UI::Accessibility::{
    IUIAutomation, IUIAutomationElement, IUIAutomationElement9, UIA_ComboBoxControlTypeId, UIA_EditControlTypeId,
    UIA_ToolBarControlTypeId, UIA_WindowControlTypeId,
};
use windows::Win32::UI::HiDpi::GetDpiForWindow;
use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
use windows::core::Interface;

use super::uia::App;

/// A box narrower than this, in DIPs, holds a number or a code, not writing
/// (Grammarly draws the same line).
const MIN_WIDTH_DIPS: f64 = 150.0;

/// The program file of Windows' emoji panel, touch keyboard and voice typing:
/// focus passes through them while the box under them is written in.
pub(super) const TEXT_INPUT: &str = "textinputhost.exe";

/// WebView2's program file: an app drawn as a web page (the new Outlook, Teams)
/// has its boxes in a process of this, not in its own.
const WEBVIEW: &str = "msedgewebview2.exe";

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

/// Whether `exe` is a browser's program file.
pub(super) fn is_browser(exe: &str) -> bool {
    BROWSERS.contains(&exe)
}

/// How far up a box's parents are looked through for where it sits.
const HOME_DEPTH: usize = 12;

/// Where a box sits, as far as staying out goes: a box that is part of a list
/// of choices (a font size, the Run box's history) or a toolbar holds a setting,
/// and a one-line box in a dialog a command or a file name.
pub(super) enum Home {
    Choices,
    Toolbar,
    Dialog,
    Window,
}

pub(super) unsafe fn home(automation: &IUIAutomation, el: &IUIAutomationElement) -> Home {
    unsafe {
        let Ok(walker) = automation.ControlViewWalker() else { return Home::Window };
        let mut up = walker.GetParentElement(el);
        for _ in 0..HOME_DEPTH {
            let Ok(parent) = up else { break };
            let kind = parent.CurrentControlType().unwrap_or_default();
            if kind == UIA_ComboBoxControlTypeId {
                return Home::Choices;
            }
            if kind == UIA_ToolBarControlTypeId {
                return Home::Toolbar;
            }
            if kind == UIA_WindowControlTypeId {
                let dialog = parent
                    .cast::<IUIAutomationElement9>()
                    .is_ok_and(|p| p.CurrentIsDialog().is_ok_and(|b| b.as_bool()))
                    || parent.CurrentClassName().is_ok_and(|c| c == "#32770");
                return if dialog { Home::Dialog } else { Home::Window };
            }
            up = walker.GetParentElement(&parent);
        }
        Home::Window
    }
}

/// Why a one-line box holds no writing (an address, a search, a code), from its
/// name, automation id and help text. Only an edit box or an editable combo box
/// (the new Outlook's search) is asked: a document's name can be anything, as
/// Outlook names the message body after its subject.
pub(super) unsafe fn stay_out_of_field(el: &IUIAutomationElement) -> Option<String> {
    let kind = unsafe { el.CurrentControlType() }.unwrap_or_default();
    if kind != UIA_EditControlTypeId && kind != UIA_ComboBoxControlTypeId {
        return None;
    }
    let labels: Vec<String> = unsafe { [el.CurrentName(), el.CurrentAutomationId(), el.CurrentHelpText()] }
        .into_iter()
        .filter_map(|label| label.ok().map(|l| l.to_string()))
        .collect();
    crate::stay_out::field(labels.iter().map(String::as_str))
}

/// Whether `el` is too narrow to write in. A box that reports no width at all is let through.
pub(super) unsafe fn too_narrow(el: &IUIAutomationElement) -> bool {
    let Ok(r) = (unsafe { el.CurrentBoundingRectangle() }) else { return false };
    let width = f64::from(r.right - r.left);
    let dpi = f64::from(unsafe { GetDpiForWindow(GetForegroundWindow()) }.max(96));
    width > 0.0 && width * 96.0 / dpi < MIN_WIDTH_DIPS
}

/// The app a box belongs to: one in WebView2's process belongs to the app whose
/// window is in front (`foreground` is its process), so its rules and its name are
/// that app's: the new Outlook's message box is Outlook's, not WebView2's.
pub(super) fn host(app: App, foreground: u32) -> App {
    if app.exe != WEBVIEW {
        return app;
    }
    super::uia::app_of(foreground).filter(|host| host.exe != WEBVIEW).unwrap_or(app)
}
