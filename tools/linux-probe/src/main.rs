//! linux-probe: answers "can Pebble read and write the box on Linux" with numbers.
//!
//!   linux-probe read               the focused box: text, caret, rectangles (JSON)
//!   linux-probe replace TEXT       writes TEXT over the word before the caret (EditableText)
//!   linux-probe watch SECS         focus and caret events as they arrive, with timings
//!
//! Run it inside a session from `session.sh`, never against the writer's desktop.

mod atspi_box;
mod watch;

use atspi_box::Rect;

fn rect(r: Rect) -> String {
    format!("[{},{},{},{}]", r.0, r.1, r.2, r.3)
}

fn opt(r: Option<Rect>) -> String {
    r.map(rect).unwrap_or_else(|| "null".into())
}

fn json_str(s: &str) -> String {
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 || c == '\u{fffc}' => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

async fn run(args: Vec<String>) -> Result<(), String> {
    let conn = atspi_box::connect().await.map_err(|e| format!("no accessibility bus: {e}"))?;
    match args.first().map(String::as_str) {
        Some("watch") => {
            let secs = args.get(1).and_then(|s| s.parse().ok()).unwrap_or(10);
            return watch::run(&conn, secs).await;
        }
        Some("read") | None => {}
        Some("replace") => {}
        Some(other) => return Err(format!("unknown command {other}")),
    }
    let found = atspi_box::focused(&conn).await.ok_or("no focused box with text")?;
    let r = atspi_box::read(&conn, &found.node).await.map_err(|e| format!("read: {e}"))?;
    if args.first().map(String::as_str) == Some("replace") {
        let with = args.get(1).ok_or("replace needs the text")?;
        let (d, i) = atspi_box::replace(&found.node, r.word.1, r.word.2, with)
            .await
            .map_err(|e| format!("replace: {e}"))?;
        let after = atspi_box::read(&conn, &found.node).await.map_err(|e| format!("reread: {e}"))?;
        println!(
            "{{\"deleted\":{d},\"inserted\":{i},\"before\":{},\"caret\":{}}}",
            json_str(&after.before),
            after.caret
        );
        return Ok(());
    }
    println!(
        concat!(
            "{{\"app\":{},\"toolkit\":{},\"role\":{},\"path\":{},\"editable\":{},",
            "\"find_ms\":{},\"visited\":{},\"read_ms\":{},",
            "\"count\":{},\"caret\":{},\"before\":{},\"after\":{},",
            "\"word\":{},\"word_start\":{},\"word_end\":{},",
            "\"caret_screen\":{},\"caret_window\":{},\"word_screen\":{},\"word_window\":{},",
            "\"box_screen\":{},\"box_window\":{},\"frame_screen\":{},\"frame_window\":{},\"refused\":[{}]}}"
        ),
        json_str(&found.app),
        json_str(&found.toolkit),
        json_str(&found.role),
        json_str(&found.path),
        r.editable,
        found.took.as_millis(),
        found.visited,
        r.took.as_millis(),
        r.count,
        r.caret,
        json_str(&r.before),
        json_str(&r.after),
        json_str(&r.word.0),
        r.word.1,
        r.word.2,
        opt(r.caret_screen),
        opt(r.caret_window),
        opt(r.word_screen),
        opt(r.word_window),
        opt(r.box_screen),
        opt(r.box_window),
        opt(r.frame_screen),
        opt(r.frame_window),
        r.refused.iter().map(|s| json_str(s)).collect::<Vec<_>>().join(","),
    );
    Ok(())
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if let Err(e) = zbus::block_on(run(args)) {
        eprintln!("linux-probe: {e}");
        std::process::exit(1);
    }
}
