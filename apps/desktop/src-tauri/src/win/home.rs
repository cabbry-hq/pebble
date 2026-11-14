//! Where a focused box sits and what it's for, as far as staying out goes:
//! UI Automation's parents and the box's own labels.

use windows::Win32::UI::Accessibility::{
    IUIAutomation, IUIAutomationElement, IUIAutomationElement9, UIA_ComboBoxControlTypeId, UIA_ToolBarControlTypeId,
    UIA_WindowControlTypeId,
};
use windows::core::Interface;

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

/// Why an edit box holds no writing (an address, a search, a code), from its
/// name, automation id and help text.
pub(super) unsafe fn stay_out_of_field(el: &IUIAutomationElement) -> Option<String> {
    let labels: Vec<String> = unsafe { [el.CurrentName(), el.CurrentAutomationId(), el.CurrentHelpText()] }
        .into_iter()
        .filter_map(|label| label.ok().map(|l| l.to_string()))
        .collect();
    crate::stay_out::field(labels.iter().map(String::as_str))
}
