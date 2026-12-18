//! The Composer opening: from the first letter typed over Rewrites, or the
//! Charge key's tap, until the Composer has the keyboard. Taking it takes a
//! moment (and a tap first reads what's rewritten), and fast typing must not
//! land in the app meanwhile ("shorter" leaving "horter" in the document).
//! So every key is kept here then, its text gathered, and the Composer takes
//! the text once it has the keyboard; or, if it never opens, the app does.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use crate::keys::{self, Pressed};

/// The text kept so far, and when keeping began; `None` while no Composer is opening.
static PENDING: Mutex<Option<(String, Instant)>> = Mutex::new(None);

/// However slow the app is, keys go back to it after this: a Composer that
/// never said it opened must not keep the keyboard.
const AT_MOST: Duration = Duration::from_secs(3);

fn pending() -> std::sync::MutexGuard<'static, Option<(String, Instant)>> {
    PENDING.lock().unwrap_or_else(|e| e.into_inner())
}

/// A Composer is opening: keys are kept from now on (once begun, it goes on;
/// one that never opened is over, and what it kept with it).
pub fn start() {
    let mut pending = pending();
    if !pending.as_ref().is_some_and(|(_, since)| since.elapsed() < AT_MOST) {
        *pending = Some((String::new(), Instant::now()));
    }
    keys::set_level(keys::COMPOSING);
}

/// Keys are being kept for a Composer.
pub fn opening() -> bool {
    pending().as_ref().is_some_and(|(_, since)| since.elapsed() < AT_MOST)
}

/// The key `pressed`, while a Composer opens: true when it's kept (dropped
/// from the app). A key that types adds its text, Backspace takes the last
/// character back, and the rest (Enter, Esc, Tab, the arrows) wait for the
/// Composer, where they mean something; shortcuts (`chord`) still reach the app.
/// On Linux, KDE's bridge asks this too; GNOME keeps them in its extension (`policy.js`).
#[cfg_attr(not(any(windows, target_os = "macos")), allow(dead_code))]
pub fn key(pressed: &Pressed, chord: bool, typed: impl FnOnce() -> Option<String>) -> bool {
    if chord || keys::level() != keys::COMPOSING {
        return false;
    }
    let mut pending = pending();
    let Some((text, since)) = pending.as_mut() else {
        return false;
    };
    if since.elapsed() >= AT_MOST {
        eprintln!("Pebble: the Composer never opened; its {} kept characters are dropped", text.chars().count());
        *pending = None;
        keys::set_level(keys::NONE);
        return false;
    }
    match pressed {
        Pressed::Backspace => {
            text.pop();
        }
        Pressed::Tab | Pressed::Esc | Pressed::Enter | Pressed::Left | Pressed::Right | Pressed::Up | Pressed::Down => {
        }
        _ => {
            if let Some(t) = typed() {
                text.push_str(&t);
            }
        }
    }
    true
}

/// Keeping ends: the text kept, for the Composer (it has the keyboard now) or
/// for the app (it never opened). Keys reach whoever has the keyboard from here.
pub fn finish() -> String {
    let text = pending().take().map(|(text, _)| text).unwrap_or_default();
    if keys::level() == keys::COMPOSING {
        keys::set_level(keys::NONE);
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_typing_until_the_composer_takes_it() {
        let _turn = keys::TEST_TURN.lock().unwrap_or_else(|e| e.into_inner());
        start();
        assert!(opening());
        for c in ["h", "o", "r", "x"] {
            assert!(key(&Pressed::Other, false, || Some(c.to_string())));
        }
        assert!(key(&Pressed::Backspace, false, || None));
        assert!(key(&Pressed::Space, false, || Some(" ".into())));
        assert!(key(&Pressed::Enter, false, || None));
        // A shortcut is the app's.
        assert!(!key(&Pressed::Other, true, || Some("v".into())));
        assert_eq!(finish(), "hor ");
        assert!(!opening());
        assert_eq!(keys::level(), keys::NONE);
        // Done: keys go to whoever has the keyboard.
        assert!(!key(&Pressed::Other, false, || Some("t".into())));
        assert_eq!(finish(), "");
    }

    #[test]
    fn a_composer_started_after_one_that_never_opened_starts_afresh() {
        let _turn = keys::TEST_TURN.lock().unwrap_or_else(|e| e.into_inner());
        // One began long ago and nothing finished it (focus moved on before it opened).
        let long_ago = Instant::now().checked_sub(AT_MOST + Duration::from_millis(1)).unwrap();
        *pending() = Some(("o".into(), long_ago));
        start();
        assert!(key(&Pressed::Other, false, || Some("n".into())));
        assert_eq!(finish(), "n");
    }
}
