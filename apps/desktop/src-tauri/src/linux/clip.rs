//! Where Marks may show in their box: what overflows a scrolling panel isn't
//! on screen, so a line scrolled under an editor's toolbar gets no Mark.

use std::sync::Mutex;

use super::atspi::Text;
use super::marks::{Area, Found, meet, place};

/// The boxes around the box last placed in, by its app's name and its path (`clipped`).
static AROUND: Mutex<Option<(String, String, Vec<Text>)>> = Mutex::new(None);

/// `frame` cut to each box around the box, up to its page (`Text::ancestors`):
/// what overflows a scrolling panel isn't on screen, so a line scrolled under
/// an editor's toolbar gets no Mark. One that would leave nothing is passed
/// over, as some report no size, as Windows does (`win/marks.rs`).
pub fn clipped(text: &Text, found: &Found, mut frame: Area) -> Area {
    let known = AROUND.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let around = match known {
        Some((name, path, around)) if name == text.name && path == text.path => around,
        // Asked with the lock let go, as `page_corner` does.
        _ => match text.ancestors() {
            Some(around) => {
                *AROUND.lock().unwrap_or_else(|e| e.into_inner()) =
                    Some((text.name.clone(), text.path.clone(), around.clone()));
                around
            }
            None => return frame,
        },
    };
    for node in &around {
        let Some(seen) = node.frame() else {
            // Gone (the page rebuilt around the box): found again next time.
            *AROUND.lock().unwrap_or_else(|e| e.into_inner()) = None;
            continue;
        };
        if seen.2 <= 0 || seen.3 <= 0 {
            continue;
        }
        let cut = meet(frame, place(found, seen));
        if cut.width > 0.0 && cut.height > 0.0 {
            frame = cut;
        }
    }
    frame
}
