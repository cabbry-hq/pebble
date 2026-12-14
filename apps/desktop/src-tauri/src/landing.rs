//! Telling when an app has pasted, so the clipboard goes back only after it
//! has: given back too soon, an app slow to paste (the new Outlook, Word,
//! Teams) pastes the writer's old clipboard instead.

/// What a box shows at its caret: the text just before it, and what's selected.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct AtCaret {
    pub before: String,
    pub selected: String,
}

/// The characters that count: apps write line breaks their own way (`\r` alone in RichEdit and Word).
fn plain(s: &str) -> String {
    s.chars().filter(|c| !c.is_whitespace()).collect()
}

/// The end of `text` a landed paste shows before the caret.
fn tail(text: &str) -> String {
    let all: Vec<char> = plain(text).chars().collect();
    all[all.len().saturating_sub(24)..].iter().collect()
}

/// How far before the caret to read (in UTF-16 units) to see `text`'s end, with room for its spaces and breaks.
pub fn reach(text: &str) -> usize {
    tail(text).encode_utf16().count() * 2 + 16
}

/// A paste of `text` has landed: the box changed at the caret since `was`
/// (read right before the paste) and the text before the caret ends as `text`
/// does. A change alone says so for a paste of spaces (a word deleted), and
/// the change is needed too where the text before the caret already ended
/// that way (pasting "big" over "very big").
pub fn landed(was: &AtCaret, now: &AtCaret, text: &str) -> bool {
    now != was && plain(&now.before).ends_with(&tail(text))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(before: &str, selected: &str) -> AtCaret {
        AtCaret { before: before.into(), selected: selected.into() }
    }

    #[test]
    fn a_paste_of_spaces_lands_only_once_the_box_changes() {
        // "It is very big." with " very " selected, a word deletion pasting " ".
        let was = at("It is very ", " very ");
        assert!(!landed(&was, &was.clone(), " "));
        assert!(landed(&was, &at("It is ", ""), " "));
    }

    #[test]
    fn text_already_before_the_caret_is_not_a_paste() {
        let was = at("It is very big", "very big");
        assert!(!landed(&was, &was.clone(), "big"));
        assert!(landed(&was, &at("It is big", ""), "big"));
    }

    #[test]
    fn breaks_and_spaces_are_the_app_s_own() {
        let was = at("Hi ", "teh\r\nend");
        assert!(landed(&was, &at("Hi the\rend", ""), "the\nend"));
        assert!(!landed(&was, &at("Hi tha\rend", ""), "the\nend"));
    }

    #[test]
    fn reads_back_far_enough_for_a_long_paste() {
        assert!(reach(&"word ".repeat(40)) >= 24 + 16);
        assert_eq!(reach(" "), 16);
    }
}
