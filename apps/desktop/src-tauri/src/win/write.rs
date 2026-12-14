//! Writing a picked Candidate over the word at the caret.

use std::time::{Duration, Instant};

use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

use super::{clipboard, input, uia};
use crate::keys;

/// Write `text` over the word around the caret (`around`: the characters
/// before it and after it), only in the field the Candidate was offered for
/// (`seq`) and only while nothing has moved on.
pub(super) fn replace(
    uia: &uia::Uia,
    seq: u64,
    (before, after): (usize, usize),
    expect: &str,
    text: &str,
    paste: bool,
    deadline: Instant,
) -> Result<(), String> {
    let moved_on = || Err("The text changed. Try again.".to_string());
    if keys::current_field() != seq {
        return moved_on();
    }
    let window = unsafe { GetForegroundWindow() };
    // Snap Assist or the task switcher in front: the box keeps its Marks, but the typing would go to the shell.
    if uia::passing(window) {
        return moved_on();
    }
    let late = || Err("The app didn't answer in time.".to_string());
    // The Island has given up on the pick already: nothing is selected for the next key to replace.
    if Instant::now() > deadline {
        return late();
    }
    uia.select_around_caret(before, after, expect)?;
    std::thread::sleep(Duration::from_millis(10));
    // Checked again right before typing (and before Ctrl+V, after getting the
    // clipboard): focus may have moved while the app selected.
    let still = || keys::current_field() == seq && unsafe { GetForegroundWindow() } == window;
    if !still() {
        return moved_on();
    }
    if Instant::now() > deadline {
        // The word stays as it was, with the caret where it was, not selected for the next key to replace.
        uia.unselect(after);
        return late();
    }
    let written = if paste { clipboard::paste(text, still, || uia.at_caret(text)) } else { input::type_text(text) };
    if written.is_err() && still() {
        uia.unselect(after);
    }
    written
}
