//! Which windows sit in front of the box, so its Marks aren't drawn over
//! them. The Island's window floats above every app, so it keeps no z-order of
//! its own: the window server's list of windows, front to back, stands in.

use core_foundation::base::{CFType, TCFType};
use core_foundation::dictionary::{CFDictionary, CFDictionaryRef};
use core_foundation::number::CFNumber;
use core_foundation::string::CFString;
use core_graphics::geometry::{CGPoint, CGRect, CGSize};
use core_graphics::window::{
    copy_window_info, kCGNullWindowID, kCGWindowAlpha, kCGWindowBounds, kCGWindowLayer,
    kCGWindowListExcludeDesktopElements, kCGWindowListOptionOnScreenOnly, kCGWindowNumber, kCGWindowOwnerPID,
};

/// The Dock's level. Apps' windows sit below it: normal ones at 0, floating
/// panels and utility windows a little higher. The Dock, the menu bar and
/// overlays above it (some invisible and the size of the screen) are let be.
const DOCK_LEVEL: i64 = 20;

/// A window on screen, as the window server lists it.
struct Shown {
    id: i64,
    pid: i64,
    layer: i64,
    bounds: CGRect,
    alpha: f64,
}

/// The windows on screen, front to back.
fn on_screen() -> Vec<Shown> {
    let Some(list) =
        copy_window_info(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID)
    else {
        return Vec::new();
    };
    list.iter()
        .filter_map(|item| {
            // Each item is a dictionary the list owns.
            let info: CFDictionary<CFString, CFType> =
                unsafe { CFDictionary::wrap_under_get_rule(*item as CFDictionaryRef) };
            let number = |key| unsafe { info.find(CFString::wrap_under_get_rule(key)) }?.downcast::<CFNumber>();
            let bounds =
                unsafe { info.find(CFString::wrap_under_get_rule(kCGWindowBounds)) }?.downcast::<CFDictionary>()?;
            let bounds: CFDictionary<CFString, CFType> =
                unsafe { CFDictionary::wrap_under_get_rule(bounds.as_concrete_TypeRef()) };
            let side = |key: &str| bounds.find(CFString::new(key))?.downcast::<CFNumber>()?.to_f64();
            Some(Shown {
                id: number(unsafe { kCGWindowNumber })?.to_i64()?,
                pid: number(unsafe { kCGWindowOwnerPID })?.to_i64()?,
                layer: number(unsafe { kCGWindowLayer }).and_then(|n| n.to_i64()).unwrap_or(0),
                bounds: CGRect::new(
                    &CGPoint::new(side("X")?, side("Y")?),
                    &CGSize::new(side("Width")?, side("Height")?),
                ),
                alpha: number(unsafe { kCGWindowAlpha }).and_then(|n| n.to_f64()).unwrap_or(1.0),
            })
        })
        .collect()
}

fn overlap(a: &CGRect, b: &CGRect) -> Option<CGRect> {
    let left = a.origin.x.max(b.origin.x);
    let top = a.origin.y.max(b.origin.y);
    let right = (a.origin.x + a.size.width).min(b.origin.x + b.size.width);
    let bottom = (a.origin.y + a.size.height).min(b.origin.y + b.size.height);
    (right > left && bottom > top)
        .then(|| CGRect::new(&CGPoint::new(left, top), &CGSize::new(right - left, bottom - top)))
}

/// The window of app `pid` that holds `frame`: its frontmost one around it,
/// not a panel of the app's in front that only overlaps it (TextEdit's
/// Fonts); failing that, its frontmost one that overlaps it.
pub fn window_of(pid: i32, frame: &CGRect) -> Option<i64> {
    let mine: Vec<Shown> = on_screen().into_iter().filter(|w| w.pid == pid as i64).collect();
    let around = |w: &&Shown| {
        overlap(&w.bounds, frame)
            .is_some_and(|o| o.size.width >= frame.size.width - 1.0 && o.size.height >= frame.size.height - 1.0)
    };
    mine.iter().find(around).or_else(|| mine.iter().find(|w| overlap(&w.bounds, frame).is_some())).map(|w| w.id)
}

/// The parts of `frame` that windows in front of window `id` (app `pid`'s)
/// cover; none when that window is no longer on screen (closed, minimized, on
/// another Space). `reaches` says which process a click at a point would reach.
pub fn covers(id: i64, pid: i32, frame: &CGRect, reaches: impl Fn(CGPoint) -> Option<i32>) -> Option<Vec<CGRect>> {
    let me = std::process::id() as i64;
    let mut out = Vec::new();
    for w in on_screen() {
        if w.id == id {
            return Some(out);
        }
        // The Island's own window, windows drawn fully see-through, and the system's above apps.
        if w.pid == me || w.alpha <= 0.0 || !(0..DOCK_LEVEL).contains(&w.layer) {
            continue;
        }
        let Some(part) = overlap(&w.bounds, frame) else { continue };
        // Another app's window that clicks pass through to the box hides
        // nothing: its underlines over the same box (Grammarly's), a cursor
        // drawn over the whole screen. The window server's list can't tell
        // those from a window; a click can, so ask where one in the middle
        // would land. (The box's own app's windows all answer as the app.)
        let middle = CGPoint::new(part.origin.x + part.size.width / 2.0, part.origin.y + part.size.height / 2.0);
        if w.pid != pid as i64 && reaches(middle) == Some(pid) {
            continue;
        }
        out.push(part);
    }
    None
}
