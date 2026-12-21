//! Chromium's documents through IAccessible2 (`ia2.rs`), for Electron apps
//! (Slack, Discord, T3 Code). Their rich editors have no text pattern: the
//! focused editor is the document, standing in each block it holds (a line's
//! `<div>`, a `<p>`) by one embedded-object character, the blocks holding the
//! text, all of them, in sight or not. Their text boxes have one (UI
//! Automation's, made from IAccessible2), whose moves are slow and which won't
//! say what's in sight: a Mark there was reached by moving from the start of the
//! text, seconds of moves in a long one. IAccessible2 places a character in one
//! call, so Marks are measured through it there too.

use windows::Win32::UI::Accessibility::{
    IAccessible, IUIAutomationElement, IUIAutomationLegacyIAccessiblePattern, UIA_LegacyIAccessiblePatternId,
};
use windows::core::Interface;

use super::ia2::{Doc, Para, child_id, children, text_of};

/// The character IAccessible2 puts in a text for each object inside it.
const EMBED: u16 = 0xFFFC;
/// How many levels of blocks in blocks (a list's items, a quote's lines) are read through.
const BLOCK_DEPTH: usize = 4;
/// How much of the first block says where the text sits (`doc::FIRST`, and a little).
const HEAD: i32 = 32;

/// The paragraphs of `acc`: itself when its text is its own, or, when its text
/// is only its blocks' embedded characters, theirs, read in order.
fn blocks(acc: &IAccessible, depth: usize, paras: &mut Vec<Para>, caret: &mut Option<(usize, usize)>) {
    let Some(para) = text_of(acc).and_then(Para::of) else { return };
    if only_blocks(&para.units) && depth > 0 {
        children(acc).iter().for_each(|kid| blocks(kid, depth - 1, paras, caret));
        return;
    }
    if caret.is_none()
        && let Some(at) = para.caret_held()
    {
        *caret = Some((paras.len(), at));
    }
    paras.push(para);
}

/// `el`'s IAccessible, if it's in a Chromium page.
fn page_acc(el: &IUIAutomationElement) -> Option<IAccessible> {
    if !in_page(el) {
        return None;
    }
    unsafe {
        el.GetCurrentPatternAs::<IUIAutomationLegacyIAccessiblePattern>(UIA_LegacyIAccessiblePatternId)
            .ok()?
            .GetIAccessible()
            .ok()
    }
}

/// Whether a text is only its blocks' embedded characters, with line breaks between.
fn only_blocks(units: &[u16]) -> bool {
    units.contains(&EMBED) && units.iter().all(|&u| u == EMBED || u == u16::from(b'\n'))
}

/// Whether `el` is in a Chromium page (an Electron app's).
pub(super) fn in_page(el: &IUIAutomationElement) -> bool {
    unsafe { el.CurrentFrameworkId() }.is_ok_and(|id| id == "Chrome")
}

impl Doc {
    /// A Chromium editor's blocks, and the one holding the caret: the only one
    /// whose caret answers S_OK (the others answer S_FALSE). An editor with no
    /// blocks (one line of text) is its own paragraph.
    pub(super) fn editor(root: IAccessible) -> Option<Self> {
        let mut paras = Vec::new();
        let mut caret = None;
        blocks(&root, BLOCK_DEPTH, &mut paras, &mut caret);
        if paras.is_empty() {
            return None;
        }
        let caret = caret.map(|(para, at): (usize, usize)| (para, at.min(paras[para].units.len())));
        Some(Self { container: root, paras, caret })
    }

    /// A Chromium box, editor or text box, read through IAccessible2.
    pub(super) fn web(el: &IUIAutomationElement) -> Option<Self> {
        Self::editor(page_acc(el)?)
    }

    /// A Chromium box with only the start of its first block read, for where its
    /// text sits (`view`): the idle check asks often, and needn't read it all.
    pub(super) fn web_start(el: &IUIAutomationElement) -> Option<Self> {
        let root = page_acc(el)?;
        let mut at = root.clone();
        for _ in 0..=BLOCK_DEPTH {
            let para = Para::head(text_of(&at)?, HEAD)?;
            if !only_blocks(&para.units) {
                return Some(Self { container: root, paras: vec![para], caret: None });
            }
            at = unsafe { at.get_accChild(&child_id(1)) }.ok()?.cast::<IAccessible>().ok()?;
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn units(text: &str) -> Vec<u16> {
        text.encode_utf16().collect()
    }

    #[test]
    fn a_text_of_only_blocks_is_read_through() {
        assert!(only_blocks(&units("\u{FFFC}\u{FFFC}\u{FFFC}")));
        assert!(only_blocks(&units("\u{FFFC}\n\u{FFFC}")));
    }

    #[test]
    fn a_text_of_its_own_is_a_paragraph() {
        assert!(!only_blocks(&units("")));
        assert!(!only_blocks(&units("Line 1: teh")));
        // A link inside a line stands in by its character, among the line's words.
        assert!(!only_blocks(&units("see \u{FFFC} here")));
    }
}
