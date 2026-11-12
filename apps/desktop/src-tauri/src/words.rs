//! What counts as part of a word, as the shared `wordBefore` counts it.

// Only the platforms that read text boxes ask.
#![cfg_attr(not(any(windows, target_os = "macos")), allow(dead_code))]

/// A letter, a combining mark or an apostrophe, as the shared `wordBefore` counts them.
pub fn is_word_char(c: char) -> bool {
    c.is_alphabetic() || c == '\'' || c == '\u{2019}' || is_mark(c)
}

/// The combining marks `char::is_alphabetic` leaves out (accents typed
/// separately, Indic viramas, variation selectors).
fn is_mark(c: char) -> bool {
    matches!(c,
        '\u{0300}'..='\u{036F}' | '\u{0483}'..='\u{0489}' | '\u{0591}'..='\u{05BD}' | '\u{064B}'..='\u{065F}'
        | '\u{094D}' | '\u{09CD}' | '\u{0A4D}' | '\u{0ACD}' | '\u{0B4D}' | '\u{0BCD}' | '\u{0C4D}' | '\u{0CCD}'
        | '\u{0D4D}' | '\u{1AB0}'..='\u{1AFF}' | '\u{1DC0}'..='\u{1DFF}' | '\u{20D0}'..='\u{20FF}'
        | '\u{FE00}'..='\u{FE0F}' | '\u{FE20}'..='\u{FE2F}')
}
