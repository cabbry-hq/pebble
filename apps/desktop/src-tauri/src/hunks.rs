//! A Rewrite written back a piece at a time: only the words it changed are
//! replaced, so the words it kept keep their bold, italic or colour in a rich
//! text editor (pasted text takes the formatting of what it replaces).

/// More pieces than this are merged, nearest first: each is a paste of its
/// own, and a step of its own for Undo.
pub const MAX_HUNKS: usize = 6;

/// Past this many token pairs the diff isn't worth its time: one piece then.
const MAX_CELLS: usize = 4_000_000;

/// Replace `start..end` of the old text (UTF-16 units) with `text`, which is never empty.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Hunk {
    pub start: usize,
    pub end: usize,
    pub old: String,
    pub text: String,
}

/// The pieces that turn `old` into `new`, in order; none when they're the same.
pub fn hunks(old: &str, new: &str, max: usize) -> Vec<Hunk> {
    if old == new {
        return Vec::new();
    }
    let (a, b) = (tokens(old), tokens(new));
    let spans = if a.len().saturating_mul(b.len()) > MAX_CELLS { trimmed(&a, &b) } else { diff(&a, &b) };
    let spans = merge(spans.into_iter().map(|s| filled(s, &a, &b)).collect(), max);
    let starts = offsets(&a);
    spans
        .into_iter()
        .map(|s| Hunk {
            start: starts[s.a.0],
            end: starts[s.a.1],
            old: a[s.a.0..s.a.1].concat(),
            text: b[s.b.0..s.b.1].concat(),
        })
        .collect()
}

/// A changed run: tokens `a.0..a.1` of the old text become `b.0..b.1` of the new.
#[derive(Debug, Clone, Copy)]
struct Span {
    a: (usize, usize),
    b: (usize, usize),
}

/// Words, runs of spaces, and each other character alone.
fn tokens(s: &str) -> Vec<&str> {
    let kind = |c: char| {
        if c.is_alphanumeric() || c == '\'' || c == '’' {
            1
        } else if c.is_whitespace() {
            2
        } else {
            3
        }
    };
    let mut out = Vec::new();
    let mut start = 0;
    let mut last = 0;
    for (i, c) in s.char_indices() {
        let k = kind(c);
        if i > start && (k != last || k == 3) {
            out.push(&s[start..i]);
            start = i;
        }
        last = k;
    }
    if start < s.len() {
        out.push(&s[start..]);
    }
    out
}

/// Where each token starts in UTF-16 units, and the end after the last.
fn offsets(tokens: &[&str]) -> Vec<usize> {
    let mut at = 0;
    let mut out = vec![0];
    for t in tokens {
        at += t.encode_utf16().count();
        out.push(at);
    }
    out
}

/// One span between the common start and the common end.
fn trimmed(a: &[&str], b: &[&str]) -> Vec<Span> {
    let head = a.iter().zip(b).take_while(|(x, y)| x == y).count();
    let tail = a[head..].iter().rev().zip(b[head..].iter().rev()).take_while(|(x, y)| x == y).count();
    vec![Span { a: (head, a.len() - tail), b: (head, b.len() - tail) }]
}

/// The changed runs of the longest common run of tokens.
fn diff(a: &[&str], b: &[&str]) -> Vec<Span> {
    let (n, m) = (a.len(), b.len());
    // How long the common run of a[i..] and b[j..] is.
    let mut len = vec![0u32; (n + 1) * (m + 1)];
    for i in (0..n).rev() {
        for j in (0..m).rev() {
            len[i * (m + 1) + j] = if a[i] == b[j] {
                len[(i + 1) * (m + 1) + j + 1] + 1
            } else {
                len[(i + 1) * (m + 1) + j].max(len[i * (m + 1) + j + 1])
            };
        }
    }
    let mut out = Vec::new();
    let (mut i, mut j) = (0, 0);
    let mut open: Option<(usize, usize)> = None;
    while i < n || j < m {
        if i < n && j < m && a[i] == b[j] {
            if let Some((si, sj)) = open.take() {
                out.push(Span { a: (si, i), b: (sj, j) });
            }
            i += 1;
            j += 1;
            continue;
        }
        open.get_or_insert((i, j));
        if j < m && (i == n || len[i * (m + 1) + j + 1] >= len[(i + 1) * (m + 1) + j]) {
            j += 1;
        } else {
            i += 1;
        }
    }
    if let Some((si, sj)) = open {
        out.push(Span { a: (si, n), b: (sj, m) });
    }
    out
}

/// A span that only deletes takes in a token beside it, so its paste has text:
/// the one before if there is one, else the one after.
fn filled(s: Span, a: &[&str], b: &[&str]) -> Span {
    if s.b.0 < s.b.1 {
        return s;
    }
    if s.a.0 > 0 && s.b.0 > 0 {
        Span { a: (s.a.0 - 1, s.a.1), b: (s.b.0 - 1, s.b.1) }
    } else if s.a.1 < a.len() && s.b.1 < b.len() {
        Span { a: (s.a.0, s.a.1 + 1), b: (s.b.0, s.b.1 + 1) }
    } else {
        s
    }
}

/// Spans that touch become one, then the two nearest join until at most `max` are left.
fn merge(spans: Vec<Span>, max: usize) -> Vec<Span> {
    let mut out: Vec<Span> = Vec::new();
    for s in spans {
        match out.last_mut() {
            Some(last) if s.a.0 <= last.a.1 => {
                *last = Span { a: (last.a.0, s.a.1.max(last.a.1)), b: (last.b.0, s.b.1.max(last.b.1)) }
            }
            _ => out.push(s),
        }
    }
    while out.len() > max.max(1) {
        let i = (1..out.len()).min_by_key(|&i| out[i].a.0 - out[i - 1].a.1).unwrap_or(1);
        let s = out.remove(i);
        let last = &mut out[i - 1];
        *last = Span { a: (last.a.0, s.a.1), b: (last.b.0, s.b.1) };
    }
    out
}

#[cfg(test)]
mod tests {
    use super::{Hunk, MAX_HUNKS, hunks};

    /// `old` with the hunks applied last to first, as the write-back does.
    fn apply(old: &str, hs: &[Hunk]) -> String {
        let mut units: Vec<u16> = old.encode_utf16().collect();
        for h in hs.iter().rev() {
            units.splice(h.start..h.end, h.text.encode_utf16());
        }
        String::from_utf16(&units).unwrap()
    }

    fn check(old: &str, new: &str) -> Vec<Hunk> {
        let hs = hunks(old, new, MAX_HUNKS);
        assert_eq!(apply(old, &hs), new);
        assert!(hs.iter().all(|h| !h.text.is_empty()), "{hs:?}");
        hs
    }

    #[test]
    fn keeps_the_words_a_rewrite_kept() {
        let hs = check(
            "The shipment is for the customer and arrives on Monday.",
            "The shipment is intended for the customer and will arrive on Monday.",
        );
        assert!(hs.iter().all(|h| !h.old.contains("shipment") && !h.old.contains("customer")), "{hs:?}");
    }

    #[test]
    fn a_deletion_takes_a_space_with_it() {
        let hs = check("It is very big.", "It is big.");
        assert_eq!(hs, vec![Hunk { start: 5, end: 11, old: " very ".into(), text: " ".into() }]);
    }

    #[test]
    fn deletes_at_the_start_and_end() {
        check("Well, it works.", "It works.");
        check("It works, I think.", "It works.");
        check("Yes", "No");
    }

    #[test]
    fn merges_down_to_the_limit() {
        let old = "a b c d e f g h i j k l m n";
        let new = "A b C d E f G h I j K l M n";
        let hs = check(old, new);
        assert!(hs.len() <= MAX_HUNKS);
    }

    #[test]
    fn counts_in_utf16_units() {
        let hs = check("Good 😀 news, frends.", "Good 😀 news, friends.");
        assert_eq!(hs[0].old, "frends");
        assert_eq!(hs[0].start, 14);
    }

    #[test]
    fn nothing_for_the_same_text() {
        assert!(hunks("Same.", "Same.", MAX_HUNKS).is_empty());
    }
}
