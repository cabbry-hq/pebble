//! The Accessibility API (`AXUIElement`), through which macOS apps say what's
//! in their text boxes and where it is on screen. Ranges count UTF-16 units,
//! as JavaScript strings do.

use std::ffi::c_void;
use std::ptr;

use core_foundation::array::CFArray;
use core_foundation::base::{CFType, CFTypeID, CFTypeRef, TCFType};
use core_foundation::boolean::CFBoolean;
use core_foundation::dictionary::{CFDictionary, CFDictionaryRef};
use core_foundation::number::CFNumber;
use core_foundation::string::{CFString, CFStringRef};
use core_foundation::{declare_TCFType, impl_TCFType};
use core_graphics::geometry::{CGPoint, CGRect, CGSize};

use super::markers;

pub enum Opaque {}
type ElementRef = *const Opaque;
type ValueRef = *const Opaque;

declare_TCFType!(Element, ElementRef);
impl_TCFType!(Element, ElementRef, AXUIElementGetTypeID);
declare_TCFType!(Value, ValueRef);
impl_TCFType!(Value, ValueRef, AXValueGetTypeID);

const VALUE_CG_POINT: u32 = 1;
const VALUE_CG_SIZE: u32 = 2;
const VALUE_CG_RECT: u32 = 3;
const VALUE_CF_RANGE: u32 = 4;

#[link(name = "ApplicationServices", kind = "framework")]
unsafe extern "C" {
    fn AXUIElementGetTypeID() -> CFTypeID;
    fn AXValueGetTypeID() -> CFTypeID;
    fn AXUIElementCreateSystemWide() -> ElementRef;
    fn AXUIElementCreateApplication(pid: i32) -> ElementRef;
    fn AXUIElementCopyAttributeValue(element: ElementRef, attribute: CFStringRef, value: *mut CFTypeRef) -> i32;
    fn AXUIElementCopyParameterizedAttributeValue(
        element: ElementRef,
        attribute: CFStringRef,
        parameter: CFTypeRef,
        value: *mut CFTypeRef,
    ) -> i32;
    fn AXUIElementSetAttributeValue(element: ElementRef, attribute: CFStringRef, value: CFTypeRef) -> i32;
    fn AXUIElementIsAttributeSettable(element: ElementRef, attribute: CFStringRef, settable: *mut u8) -> i32;
    fn AXUIElementGetPid(element: ElementRef, pid: *mut i32) -> i32;
    fn AXUIElementCopyElementAtPosition(application: ElementRef, x: f32, y: f32, element: *mut ElementRef) -> i32;
    fn AXUIElementSetMessagingTimeout(element: ElementRef, seconds: f32) -> i32;
    fn AXValueCreate(kind: u32, value: *const c_void) -> ValueRef;
    fn AXValueGetValue(value: ValueRef, kind: u32, out: *mut c_void) -> u8;
    fn AXIsProcessTrustedWithOptions(options: CFDictionaryRef) -> u8;
}

/// A stretch of text: where it starts and how long it is, in UTF-16 units (`CFRange`).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Range {
    pub location: isize,
    pub length: isize,
}

impl Range {
    pub fn new(location: isize, length: isize) -> Self {
        Self { location, length }
    }

    pub fn end(&self) -> isize {
        self.location + self.length
    }
}

/// Whether macOS lets Pebble use the Accessibility API. With `ask`, the first
/// time it shows the writer the prompt that leads to System Settings.
pub fn trusted(ask: bool) -> bool {
    let key = CFString::new("AXTrustedCheckOptionPrompt");
    let value = if ask { CFBoolean::true_value() } else { CFBoolean::false_value() };
    let options = CFDictionary::from_CFType_pairs(&[(key.as_CFType(), value.as_CFType())]);
    unsafe { AXIsProcessTrustedWithOptions(options.as_concrete_TypeRef()) != 0 }
}

impl Value {
    fn range(range: Range) -> Self {
        unsafe { Self::wrap_under_create_rule(AXValueCreate(VALUE_CF_RANGE, (&raw const range).cast())) }
    }

    fn get<T: Default>(&self, kind: u32) -> Option<T> {
        let mut out = T::default();
        let ok = unsafe { AXValueGetValue(self.as_concrete_TypeRef(), kind, (&raw mut out).cast()) };
        (ok != 0).then_some(out)
    }
}

impl Default for Range {
    fn default() -> Self {
        Self::new(0, 0)
    }
}

impl Element {
    pub fn system_wide() -> Self {
        unsafe { Self::wrap_under_create_rule(AXUIElementCreateSystemWide()) }
    }

    pub fn application(pid: i32) -> Self {
        unsafe { Self::wrap_under_create_rule(AXUIElementCreateApplication(pid)) }
    }

    /// How long a call into an app may take before it's given up on; on the
    /// system-wide element, for every app, so a hung one can't stall Pebble.
    pub fn set_timeout(&self, seconds: f32) {
        unsafe { AXUIElementSetMessagingTimeout(self.as_concrete_TypeRef(), seconds) };
    }

    pub fn attr(&self, name: &str) -> Option<CFType> {
        let name = CFString::new(name);
        let mut value: CFTypeRef = ptr::null();
        let error = unsafe {
            AXUIElementCopyAttributeValue(self.as_concrete_TypeRef(), name.as_concrete_TypeRef(), &mut value)
        };
        (error == 0 && !value.is_null()).then(|| unsafe { CFType::wrap_under_create_rule(value) })
    }

    pub(super) fn param(&self, name: &str, parameter: &CFType) -> Option<CFType> {
        let name = CFString::new(name);
        let mut value: CFTypeRef = ptr::null();
        let error = unsafe {
            AXUIElementCopyParameterizedAttributeValue(
                self.as_concrete_TypeRef(),
                name.as_concrete_TypeRef(),
                parameter.as_CFTypeRef(),
                &mut value,
            )
        };
        (error == 0 && !value.is_null()).then(|| unsafe { CFType::wrap_under_create_rule(value) })
    }

    /// Set an attribute; the error is the API's own code.
    pub fn set(&self, name: &str, value: &CFType) -> Result<(), i32> {
        let name = CFString::new(name);
        let error = unsafe {
            AXUIElementSetAttributeValue(self.as_concrete_TypeRef(), name.as_concrete_TypeRef(), value.as_CFTypeRef())
        };
        if error == 0 { Ok(()) } else { Err(error) }
    }

    pub fn settable(&self, name: &str) -> bool {
        let name = CFString::new(name);
        let mut settable = 0u8;
        let error = unsafe {
            AXUIElementIsAttributeSettable(self.as_concrete_TypeRef(), name.as_concrete_TypeRef(), &mut settable)
        };
        error == 0 && settable != 0
    }

    pub fn pid(&self) -> Option<i32> {
        let mut pid = 0;
        let error = unsafe { AXUIElementGetPid(self.as_concrete_TypeRef(), &mut pid) };
        (error == 0 && pid > 0).then_some(pid)
    }

    /// What a click at `point` would reach (on the system-wide element: in any
    /// app). Windows that let clicks through are passed over, as clicks pass them.
    pub fn at(&self, point: CGPoint) -> Option<Element> {
        let mut found: ElementRef = ptr::null();
        let error = unsafe {
            AXUIElementCopyElementAtPosition(self.as_concrete_TypeRef(), point.x as f32, point.y as f32, &mut found)
        };
        (error == 0 && !found.is_null()).then(|| unsafe { Element::wrap_under_create_rule(found) })
    }

    pub fn element(&self, name: &str) -> Option<Element> {
        self.attr(name)?.downcast_into::<Element>()
    }

    /// The elements an attribute lists ("AXChildren").
    pub fn elements(&self, name: &str) -> Vec<Element> {
        let Some(list) = self.attr(name).and_then(|v| v.downcast_into::<CFArray>()) else { return Vec::new() };
        list.iter()
            .filter(|item| !item.is_null())
            // Each item is an element the list holds; it's retained for the copy kept here.
            .filter_map(|item| unsafe { CFType::wrap_under_get_rule(*item as CFTypeRef) }.downcast_into::<Element>())
            .collect()
    }

    pub fn string(&self, name: &str) -> Option<String> {
        Some(self.attr(name)?.downcast_into::<CFString>()?.to_string())
    }

    pub fn number(&self, name: &str) -> Option<i64> {
        self.attr(name)?.downcast_into::<CFNumber>()?.to_i64()
    }

    pub fn range(&self, name: &str) -> Option<Range> {
        self.attr(name)?.downcast_into::<Value>()?.get(VALUE_CF_RANGE)
    }

    pub fn set_range(&self, name: &str, range: Range) -> Result<(), i32> {
        self.set(name, &Value::range(range).as_CFType())
    }

    /// The text in `range`.
    pub fn string_for(&self, range: Range) -> Option<String> {
        let text = self.param("AXStringForRange", &Value::range(range).as_CFType())?;
        Some(text.downcast_into::<CFString>()?.to_string())
    }

    /// Where `range` is on screen, in points from the top left of the main display.
    /// Chromium's editors (Slack, Discord) answer `AXBoundsForRange` with an
    /// empty rectangle in the screen's corner; their text markers know.
    pub fn bounds_for(&self, range: Range) -> Option<CGRect> {
        let plain = self.param("AXBoundsForRange", &Value::range(range).as_CFType()).and_then(rect_of);
        if plain.is_some_and(|r| r.size.width > 0.0 || r.size.height > 0.0) {
            return plain;
        }
        markers::bounds(self, range).or(plain)
    }
}

impl Element {
    /// Where the element is on screen and how big, in points from the top left of the main display.
    pub fn frame(&self) -> Option<CGRect> {
        let at = self.attr("AXPosition")?.downcast_into::<Value>()?.get::<Point>(VALUE_CG_POINT)?;
        let size = self.attr("AXSize")?.downcast_into::<Value>()?.get::<Size>(VALUE_CG_SIZE)?;
        Some(CGRect::new(&at.0, &size.0))
    }
}

/// `CGPoint` and `CGSize` with defaults, for `Value::get`.
#[repr(transparent)]
#[derive(Default)]
struct Point(CGPoint);

#[repr(transparent)]
#[derive(Default)]
struct Size(CGSize);

/// `CGRect` with a default, for `Value::get`.
#[repr(transparent)]
struct Rect(CGRect);

impl Default for Rect {
    fn default() -> Self {
        Self(CGRect::new(&CGPoint::new(0.0, 0.0), &CGSize::new(0.0, 0.0)))
    }
}

/// The rectangle an `AXValue` holds.
pub(super) fn rect_of(value: CFType) -> Option<CGRect> {
    Some(value.downcast_into::<Value>()?.get::<Rect>(VALUE_CG_RECT)?.0)
}
