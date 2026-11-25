//! A reply in a mail app quotes the mail it answers, and that text is someone
//! else's: Marks go only on what the writer wrote. The box's text keeps its
//! length up to where the quoted thread starts (so offsets still count from the
//! box's start), and quoted lines inside the reply turn to spaces.

/// Mail apps: program files on Windows, bundle identifiers on the Mac.
const MAIL_APPS: &[&str] = &["outlook.exe", "olk.exe", "thunderbird.exe", "com.microsoft.Outlook", "com.apple.mail"];

/// The first line of the header a mail app writes above the quoted mail, and
/// what one of the next few lines starts with: English, German, French, Spanish.
const HEADERS: &[(&str, &[&str])] = &[
    ("From:", &["Sent:", "Date:"]),
    ("Von:", &["Gesendet:", "Datum:"]),
    ("De :", &["Envoyé :", "Date :"]),
    ("De:", &["Enviado:", "Fecha:", "Envoyé :"]),
];

/// A line that opens a quoted or forwarded mail on its own.
const SEPARATORS: &[&str] = &["Original Message", "Forwarded message", "Begin forwarded message:"];

/// How the line before the quoted mail ends when a mail app writes "On … wrote:".
const WROTE: &[&str] = &["wrote:", "schrieb:", "a écrit :", "escribió:"];

/// How many lines below a header's first line its second may be.
const HEADER_SPAN: usize = 4;

/// `text`, from a box in `app`, with the quoted thread taken out if `app` is a mail app.
pub fn reply_only(app: &str, text: String) -> String {
    if !MAIL_APPS.contains(&app) {
        return text;
    }
    let lines = lines(&text);
    let cut = lines.iter().enumerate().find(|(i, line)| opens_quote(&lines, *i, line.1)).map(|(_, line)| line.0);
    let mut out = String::with_capacity(text.len());
    let end = cut.unwrap_or(text.len());
    let mut at = 0;
    for &(start, line) in lines.iter().take_while(|(start, _)| *start < end) {
        out.push_str(&text[at..start]);
        if line.trim_start().starts_with('>') {
            out.extend(line.chars().flat_map(|c| std::iter::repeat_n(' ', c.len_utf16())));
        } else {
            out.push_str(line);
        }
        at = start + line.len();
    }
    out.push_str(&text[at..end]);
    out
}

/// Each line of `text` with where it starts, split at any line break a mail editor uses.
fn lines(text: &str) -> Vec<(usize, &str)> {
    let mut out = Vec::new();
    let mut start = 0;
    for (i, c) in text.char_indices() {
        if matches!(c, '\r' | '\n' | '\u{b}' | '\u{2028}' | '\u{2029}') {
            out.push((start, &text[start..i]));
            start = i + c.len_utf8();
        }
    }
    out.push((start, &text[start..]));
    out
}

/// Whether line `i` starts the quoted thread.
fn opens_quote(lines: &[(usize, &str)], i: usize, line: &str) -> bool {
    let line = line.trim();
    if SEPARATORS.iter().any(|s| line.trim_matches(|c| c == '-' || c == ' ').starts_with(s)) {
        return true;
    }
    if line.starts_with("On ") && WROTE.iter().any(|w| line.ends_with(w)) {
        return true;
    }
    HEADERS.iter().any(|(first, next)| {
        line.starts_with(first)
            && lines[i + 1..].iter().take(HEADER_SPAN).any(|(_, l)| next.iter().any(|n| l.trim().starts_with(n)))
    })
}

#[cfg(test)]
mod tests {
    use super::reply_only;

    fn units(s: &str) -> usize {
        s.encode_utf16().count()
    }

    #[test]
    fn leaves_other_apps_alone() {
        let text = "Hi\rFrom: A\rSent: today\r> quoted".to_string();
        assert_eq!(reply_only("notepad.exe", text.clone()), text);
    }

    #[test]
    fn cuts_an_outlook_reply_at_its_header() {
        let text = "Thanks, I'll send it tomorow.\r\rFrom: Sam <sam@example.com>\rSent: Monday\rTo: me\rSubject: Re\r\rThe pakage is late.";
        assert_eq!(reply_only("outlook.exe", text.to_string()), "Thanks, I'll send it tomorow.\r\r");
    }

    #[test]
    fn cuts_at_on_wrote_and_original_message() {
        let wrote = "Sounds good.\nOn Mon, 16 Nov 2026, Sam wrote:\n> The pakage";
        assert_eq!(reply_only("com.apple.mail", wrote.to_string()), "Sounds good.\n");
        let original = "Yes.\r-----Original Message-----\rFrom: Sam";
        assert_eq!(reply_only("outlook.exe", original.to_string()), "Yes.\r");
    }

    #[test]
    fn blanks_quoted_lines_inside_a_reply_and_keeps_offsets() {
        let text = "Answer one.\n> a qestion 😀\nAnswer too.";
        let got = reply_only("thunderbird.exe", text.to_string());
        assert_eq!(units(&got), units(text));
        assert!(!got.contains("qestion"));
        assert!(got.ends_with("\nAnswer too."));
    }

    #[test]
    fn keeps_a_from_line_with_no_header_after_it() {
        let text = "From: the team, thanks.\rSee you soon.".to_string();
        assert_eq!(reply_only("outlook.exe", text.clone()), text);
    }
}
