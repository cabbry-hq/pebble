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

/// The window of app `pid` that holds `frame`: its frontmost one that overlaps it.
pub fn window_of(pid: i32, frame: &CGRect) -> Option<i64> {
    on_screen().into_iter().find(|w| w.pid == pid as i64 && overlap(&w.bounds, frame).is_some()).map(|w| w.id)
}

/// The parts of `frame` that windows in front of window `id` cover; none when
/// that window is no longer on screen (closed, minimized, on another Space).
pub fn covers(id: i64, frame: &CGRect) -> Option<Vec<CGRect>> {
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
        out.extend(overlap(&w.bounds, frame));
    }
    None
}
