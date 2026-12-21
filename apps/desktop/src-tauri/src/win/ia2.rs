//! LibreOffice on Windows keeps its document out of UI Automation's tree: the
//! focused element has no text pattern. Its MSAA object answers IAccessible2
//! instead, one object per paragraph, each with its own text, caret and
//! character boxes. A box here is the paragraphs the document holds as children
//! (Writer gives only the ones on screen), joined by line breaks, so offsets
//! count from the first of them and shift when a scroll brings in others.
//!
//! Chromium (Electron apps) gives its rich editors no text pattern either: `ia2_web.rs`.

use std::cell::RefCell;
use std::time::Instant;

use windows::Win32::System::Com::IServiceProvider;
use windows::Win32::System::Variant::{VARIANT, VT_I4};
use windows::Win32::UI::Accessibility::{
    IAccessible, IUIAutomationElement, IUIAutomationLegacyIAccessiblePattern, UIA_LegacyIAccessiblePatternId,
};
use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
use windows::core::{BSTR, HRESULT, IUnknown, IUnknown_Vtbl, Interface, interface};

use super::marks::PixelRect;
use super::uia::{SELECT_POLL, SELECT_WAIT};

/// How far below the window the document is looked for.
const DEPTH: usize = 8;
/// MSAA roles: the document, and what lies between it and the window.
const ROLE_DOCUMENT: i32 = 15;
/// STATE_SYSTEM_FOCUSED.
const STATE_FOCUSED: i32 = 0x4;
const ROUTE: &[i32] = &[9, 10, 16, ROLE_DOCUMENT];
/// How many children an object may have for its paragraphs to be read: more is not a document page.
const MAX_CHILDREN: i32 = 400;
/// IA2_COORDTYPE_SCREEN_RELATIVE.
const SCREEN: i32 = 0;

/// IAccessible2's text interface, its methods in the IDL's order (the vtable's);
/// the ones after `n_characters` aren't used, so aren't declared.
#[interface("24FD2FFB-3AAD-4a08-8335-A3AD89C0FB4B")]
pub(super) unsafe trait IAccessibleText: IUnknown {
    fn add_selection(&self, start: i32, end: i32) -> HRESULT;
    fn attributes(&self, offset: i32, start: *mut i32, end: *mut i32, attributes: *mut BSTR) -> HRESULT;
    fn caret_offset(&self, offset: *mut i32) -> HRESULT;
    fn character_extents(
        &self,
        offset: i32,
        coords: i32,
        x: *mut i32,
        y: *mut i32,
        w: *mut i32,
        h: *mut i32,
    ) -> HRESULT;
    fn n_selections(&self, n: *mut i32) -> HRESULT;
    fn offset_at_point(&self, x: i32, y: i32, coords: i32, offset: *mut i32) -> HRESULT;
    fn selection(&self, index: i32, start: *mut i32, end: *mut i32) -> HRESULT;
    fn text(&self, start: i32, end: i32, text: *mut BSTR) -> HRESULT;
    fn text_before_offset(
        &self,
        offset: i32,
        boundary: i32,
        start: *mut i32,
        end: *mut i32,
        text: *mut BSTR,
    ) -> HRESULT;
    fn text_after_offset(&self, offset: i32, boundary: i32, start: *mut i32, end: *mut i32, text: *mut BSTR)
    -> HRESULT;
    fn text_at_offset(&self, offset: i32, boundary: i32, start: *mut i32, end: *mut i32, text: *mut BSTR) -> HRESULT;
    fn remove_selection(&self, index: i32) -> HRESULT;
    fn set_caret_offset(&self, offset: i32) -> HRESULT;
    fn set_selection(&self, index: i32, start: i32, end: i32) -> HRESULT;
    fn n_characters(&self, n: *mut i32) -> HRESULT;
}

/// One paragraph: its text interface and its text, in UTF-16 units.
pub(super) struct Para {
    text: IAccessibleText,
    pub(super) units: Vec<u16>,
}

/// The paragraphs in sight, which one holds the caret and where in it.
pub(super) struct Doc {
    pub(super) container: IAccessible,
    pub(super) paras: Vec<Para>,
    /// The caret's paragraph, and its offset there; none while a scroll has
    /// taken the caret's paragraph out of sight.
    pub(super) caret: Option<(usize, usize)>,
}

impl Para {
    pub(super) fn of(text: IAccessibleText) -> Option<Self> {
        unsafe {
            let mut n = 0;
            text.n_characters(&mut n).ok().ok()?;
            let mut got = BSTR::new();
            if n > 0 {
                text.text(0, n, &mut got).ok().ok()?;
            }
            Some(Self { text, units: got.to_vec() })
        }
    }

    /// The first `most` units of `text` at most, for where it sits.
    pub(super) fn head(text: IAccessibleText, most: i32) -> Option<Self> {
        unsafe {
            let mut n = 0;
            text.n_characters(&mut n).ok().ok()?;
            let mut got = BSTR::new();
            if n.min(most) > 0 {
                text.text(0, n.min(most), &mut got).ok().ok()?;
            }
            Some(Self { text, units: got.to_vec() })
        }
    }

    /// The caret, if this paragraph holds it: Chromium answers S_FALSE where it doesn't.
    pub(super) fn caret_held(&self) -> Option<usize> {
        let mut at = -1;
        (unsafe { self.text.caret_offset(&mut at) } == HRESULT(0)).then_some(())?;
        usize::try_from(at).ok()
    }

    /// Where the character at `offset` is on screen, in physical pixels.
    pub(super) fn extents(&self, offset: usize) -> Option<PixelRect> {
        let (mut x, mut y, mut w, mut h) = (0, 0, 0, 0);
        unsafe { self.text.character_extents(offset as i32, SCREEN, &mut x, &mut y, &mut w, &mut h).ok().ok()? };
        (h > 0).then_some(PixelRect { left: x as f64, top: y as f64, width: w as f64, height: h as f64 })
    }

    /// Select `start..end` and wait until the app has. An app still busy with the
    /// last keys can drop a selection: it's made a second time before giving up.
    pub(super) fn select(&self, start: usize, end: usize) -> bool {
        (0..2).any(|_| self.select_once(start as i32, end as i32))
    }

    fn select_once(&self, start: i32, end: i32) -> bool {
        unsafe {
            let mut n = 0;
            let _ = self.text.n_selections(&mut n);
            let made = if n > 0 { self.text.set_selection(0, start, end) } else { self.text.add_selection(start, end) };
            if made.is_err() {
                return false;
            }
            let until = Instant::now() + SELECT_WAIT;
            loop {
                let (mut s, mut e) = (0, 0);
                if self.text.selection(0, &mut s, &mut e).is_ok() && (s.min(e), s.max(e)) == (start, end) {
                    return true;
                }
                if Instant::now() >= until {
                    return false;
                }
                std::thread::sleep(SELECT_POLL);
            }
        }
    }
}

/// An object's IAccessibleText: on the object itself, or through its service provider.
pub(super) fn text_of(acc: &IAccessible) -> Option<IAccessibleText> {
    acc.cast::<IAccessibleText>()
        .ok()
        .or_else(|| unsafe { acc.cast::<IServiceProvider>().ok()?.QueryService(&IAccessible::IID).ok() })
}

fn role(acc: &IAccessible) -> i32 {
    let role = unsafe { acc.get_accRole(&child_id(0)) };
    role.map_or(0, |v| unsafe { v.Anonymous.Anonymous.Anonymous.lVal })
}

thread_local! {
    /// The document last found, and its window: the next read looks there first.
    static FOUND: RefCell<Option<(isize, IAccessible)>> = const { RefCell::new(None) };
}

fn focused(acc: &IAccessible) -> bool {
    let state = unsafe { acc.get_accState(&child_id(0)) };
    state.is_ok_and(|v| unsafe { v.Anonymous.Anonymous.Anonymous.lVal } & STATE_FOCUSED != 0)
}

fn caret_in(text: &IAccessibleText) -> Option<usize> {
    let mut at = -1;
    unsafe { text.caret_offset(&mut at).ok().ok()? };
    usize::try_from(at).ok()
}

/// A child id (0 is the object itself) as the VARIANT IAccessible takes.
pub(super) fn child_id(id: i32) -> VARIANT {
    let mut v = VARIANT::default();
    unsafe {
        (*v.Anonymous.Anonymous).vt = VT_I4;
        (*v.Anonymous.Anonymous).Anonymous.lVal = id;
    }
    v
}

/// An object's children that are objects of their own (not simple child ids),
/// asked for one by one: the objects LibreOffice's child enumerator hands
/// `AccessibleChildren` are disconnected.
pub(super) fn children(acc: &IAccessible) -> Vec<IAccessible> {
    let n = unsafe { acc.accChildCount() }.unwrap_or(0);
    if n <= 0 || n > MAX_CHILDREN {
        return Vec::new();
    }
    (1..=n).filter_map(|id| unsafe { acc.get_accChild(&child_id(id)) }.ok()?.cast::<IAccessible>().ok()).collect()
}

impl Doc {
    /// The document the focused element is in or is, if a paragraph of it holds the caret.
    pub(super) fn of(el: &IUIAutomationElement) -> Option<Self> {
        let acc = unsafe {
            el.GetCurrentPatternAs::<IUIAutomationLegacyIAccessiblePattern>(UIA_LegacyIAccessiblePatternId)
                .ok()?
                .GetIAccessible()
                .ok()?
        };
        if super::ia2_web::in_page(el) {
            return Self::editor(acc);
        }
        let paragraph = text_of(&acc).is_some();
        // Something else in the window has focus: a button, a list, a box of its own.
        if !paragraph && !ROUTE.contains(&role(&acc)) {
            return None;
        }
        let window = unsafe { GetForegroundWindow() }.0 as isize;
        let cached = FOUND.with_borrow(|found| found.as_ref().filter(|(w, _)| *w == window).map(|(_, c)| c.clone()));
        let known = cached.and_then(Self::within);
        if known.as_ref().is_some_and(|doc| doc.caret.is_some()) {
            return known;
        }
        // A paragraph has focus, or had it: UI Automation can keep the one the
        // caret left (after Enter, say), so its siblings are looked through. Or the
        // window has it (after a switch back), and the document is found below.
        let parent = || unsafe { acc.accParent() }.ok()?.cast::<IAccessible>().ok();
        let found = if paragraph { parent().and_then(Self::within) } else { Self::find(acc.clone(), DEPTH) };
        // With no paragraph in sight holding the caret, the text scrolled away
        // from it: the document is still the box, its Marks on the paragraphs in sight.
        let doc = match found {
            Some(doc) if doc.caret.is_some() => doc,
            found => known.or(found)?,
        };
        FOUND.set(Some((window, doc.container.clone())));
        Some(doc)
    }

    /// The document below `acc`, through the window's panes.
    fn find(acc: IAccessible, depth: usize) -> Option<Self> {
        if role(&acc) == ROLE_DOCUMENT {
            return Self::within(acc);
        }
        if depth == 0 {
            return None;
        }
        children(&acc).into_iter().filter(|kid| ROUTE.contains(&role(kid))).find_map(|kid| Self::find(kid, depth - 1))
    }

    /// `container`'s paragraphs, and the one holding the caret.
    fn within(container: IAccessible) -> Option<Self> {
        let mut paras = Vec::new();
        let mut caret = None;
        for kid in children(&container) {
            let Some(text) = text_of(&kid) else { continue };
            // A paragraph keeps its caret while a box in the toolbar has focus, but not its focus.
            if caret.is_none()
                && let Some(at) = caret_in(&text)
                && focused(&kid)
            {
                caret = Some((paras.len(), at));
            }
            paras.push(Para::of(text)?);
        }
        if paras.is_empty() {
            return None;
        }
        let caret = caret.map(|(para, at): (usize, usize)| (para, at.min(paras[para].units.len())));
        Some(Self { container, paras, caret })
    }

    /// Where each paragraph starts in the joined text.
    pub(super) fn starts(&self) -> Vec<usize> {
        let mut at = 0;
        self.paras
            .iter()
            .map(|p| {
                let start = at;
                at += p.units.len() + 1;
                start
            })
            .collect()
    }

    /// The paragraphs as one text, a line break between each.
    pub(super) fn joined(&self) -> Vec<u16> {
        let mut out = Vec::new();
        for (i, p) in self.paras.iter().enumerate() {
            if i > 0 {
                out.push(u16::from(b'\n'));
            }
            out.extend_from_slice(&p.units);
        }
        out
    }

    /// The caret in the joined text, if it's in sight.
    pub(super) fn caret_offset(&self) -> Option<usize> {
        let (para, at) = self.caret?;
        Some(self.starts()[para] + at)
    }

    /// The paragraph holding `start..end` of the joined text, and where that is in it.
    pub(super) fn locate(&self, start: usize, end: usize) -> Option<(&Para, usize, usize)> {
        let starts = self.starts();
        let i = starts.iter().rposition(|&s| s <= start)?;
        let para = &self.paras[i];
        (end <= starts[i] + para.units.len()).then(|| (para, start - starts[i], end - starts[i]))
    }

    /// The document's rectangle on screen.
    pub(super) fn frame(&self) -> Option<PixelRect> {
        let (mut x, mut y, mut w, mut h) = (0, 0, 0, 0);
        unsafe { self.container.accLocation(&mut x, &mut y, &mut w, &mut h, &child_id(0)).ok()? };
        (w > 0 && h > 0).then_some(PixelRect { left: x as f64, top: y as f64, width: w as f64, height: h as f64 })
    }
}
