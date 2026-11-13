//! Text markers: where Chromium's editors (Slack, Discord) say their text is.
//! Their `AXBoundsForRange` is an empty rectangle in the screen's corner, a
//! marker asked for by index lands elsewhere on the page, and markers stepped
//! from the box's start measure as the whole box. Markers stepped a character
//! at a time from the caret's own are positions in the text, and measure
//! right. So the box's markers are stepped out from the caret to both ends,
//! once per text and caret, and kept while those last.

use std::cell::RefCell;

use core_foundation::array::CFArray;
use core_foundation::base::{CFType, CFTypeRef, TCFType};
use core_foundation::string::CFString;
use core_graphics::geometry::CGRect;

use super::ax::{Element, Range, rect_of};
use super::field;

/// Longer boxes aren't stepped through: each step asks the app (about 0.15 ms).
const MOST: usize = 4000;

#[link(name = "ApplicationServices", kind = "framework")]
unsafe extern "C" {
    fn AXTextMarkerRangeCopyEndMarker(range: CFTypeRef) -> CFTypeRef;
}

/// The markers of one box's text: `at[i]` is the one before UTF-16 unit `i`
/// (none inside a character); empty when the box has no markers that work.
struct Table {
    el: Element,
    value: String,
    caret: isize,
    at: Vec<Option<CFType>>,
}

thread_local! {
    static TABLE: RefCell<Option<Table>> = const { RefCell::new(None) };
}

/// Where `range` is on screen, through the box's text markers.
pub fn bounds(el: &Element, range: Range) -> Option<CGRect> {
    let value = el.string("AXValue")?;
    let caret = field::caret(el)?;
    TABLE.with_borrow_mut(|table| {
        if !table.as_ref().is_some_and(|t| t.el == *el && t.value == value && t.caret == caret) {
            let at = step_out(el, &value, caret).unwrap_or_default();
            *table = Some(Table { el: el.clone(), value, caret, at });
        }
        let at = &table.as_ref()?.at;
        let from = at.get(usize::try_from(range.location).ok()?)?.clone()?;
        let to = at.get(usize::try_from(range.end()).ok()?)?.clone()?;
        let range = between(el, from, to)?;
        el.param("AXBoundsForTextMarkerRange", &range).and_then(rect_of).filter(|b| b.size.height > 0.0)
    })
}

/// Step from the caret's marker to each end of `value`, a character a step,
/// and keep the steps only if the markers at the ends spell `value`.
fn step_out(el: &Element, value: &str, caret: isize) -> Option<Vec<Option<CFType>>> {
    let mut starts = vec![0];
    for c in value.chars() {
        starts.push(starts.last()? + c.len_utf16());
    }
    let len = *starts.last()?;
    let k = starts.iter().position(|&o| o as isize == caret)?;
    if len > MOST {
        return None;
    }
    let selection = el.attr("AXSelectedTextMarkerRange")?;
    let end = unsafe { AXTextMarkerRangeCopyEndMarker(selection.as_CFTypeRef()) };
    if end.is_null() {
        return None;
    }
    let here = unsafe { CFType::wrap_under_create_rule(end) };
    let mut at = vec![None; len + 1];
    at[starts[k]] = Some(here.clone());
    let mut first = here.clone();
    for &o in starts[..k].iter().rev() {
        first = el.param("AXPreviousTextMarkerForTextMarker", &first)?;
        at[o] = Some(first.clone());
    }
    let mut last = here;
    for &o in &starts[k + 1..] {
        last = el.param("AXNextTextMarkerForTextMarker", &last)?;
        at[o] = Some(last.clone());
    }
    let spelled = el.param("AXStringForTextMarkerRange", &between(el, first, last)?)?;
    (spelled.downcast_into::<CFString>()? == CFString::new(value)).then_some(at)
}

fn between(el: &Element, from: CFType, to: CFType) -> Option<CFType> {
    el.param("AXTextMarkerRangeForUnorderedTextMarkers", &CFArray::from_CFTypes(&[from, to]).as_CFType())
}
