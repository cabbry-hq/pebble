//! What a shipping watcher would hear instead of polling: focus changes, caret
//! moves and text changes, each stamped with the time since the probe started.

use std::time::{Duration, Instant};

use atspi::connection::AccessibilityConnection;
use atspi::events::object::{StateChangedEvent, TextCaretMovedEvent, TextChangedEvent};
use atspi::events::{Event, ObjectEvents};
use atspi::State;
use futures_lite::StreamExt;

pub async fn run(conn: &AccessibilityConnection, secs: u64) -> Result<(), String> {
    let e = |e: atspi::AtspiError| e.to_string();
    conn.register_event::<StateChangedEvent>().await.map_err(e)?;
    conn.register_event::<TextCaretMovedEvent>().await.map_err(e)?;
    conn.register_event::<TextChangedEvent>().await.map_err(e)?;
    let start = Instant::now();
    let deadline = start + Duration::from_secs(secs);
    let mut events = std::pin::pin!(conn.event_stream());
    println!("listening {secs}s");
    while Instant::now() < deadline {
        let left = deadline.saturating_duration_since(Instant::now());
        let next = futures_lite::future::or(async { events.next().await }, async {
            async_io::Timer::after(left).await;
            None
        })
        .await;
        let Some(Ok(ev)) = next else { continue };
        let t = start.elapsed().as_millis();
        match ev {
            Event::Object(ObjectEvents::StateChanged(s)) if s.state == State::Focused && s.enabled => {
                println!("{t:>6} ms focus {} {}", s.item.name_as_str().unwrap_or("?"), s.item.path_as_str());
            }
            Event::Object(ObjectEvents::TextCaretMoved(c)) => {
                println!("{t:>6} ms caret {} at {}", c.item.path_as_str(), c.position);
            }
            Event::Object(ObjectEvents::TextChanged(c)) => {
                println!("{t:>6} ms text {:?} at {} {:?}", c.operation, c.start_pos, c.text);
            }
            _ => {}
        }
    }
    Ok(())
}
