//! A box whose text sits in its children. Rich editors in Chromium and
//! Firefox (Lexical, ProseMirror, CodeMirror, Slate: Slack's, Discord's,
//! Obsidian's, T3 Code's) take the keyboard at the editor, whose own text is
//! one object character (U+FFFC) per block; each block holds its words, its
//! caret and its character boxes. The box here is its text with each block's
//! put in, a line break between blocks, so offsets count from the editor's
//! start; each character keeps which node it's in, for its box on screen.
//!
//! A box with no blocks is read as it is, in one piece.

use zbus::zvariant::OwnedObjectPath;

use super::atspi::Text;

/// The object character an editor's text holds in each child's place.
pub const OBJECT: char = '\u{FFFC}';
/// How deep blocks are looked into (a list, its items, their paragraphs).
const DEPTH: u8 = 4;
/// How many blocks are read at most: more is a page, not a box.
const MOST_BLOCKS: usize = 400;
const ACCESSIBLE: &str = "org.a11y.atspi.Accessible";
const HYPERTEXT: &str = "org.a11y.atspi.Hypertext";
const HYPERLINK: &str = "org.a11y.atspi.Hyperlink";
/// Children read inline, in their line: the rest are blocks of their own.
const INLINE: [&str; 4] = ["link", "image", "static", "label"];

/// Where one run of the joined text comes from: `len` characters of `node`
/// from `from`, or a line break between blocks (no node).
struct Run {
    node: Option<usize>,
    from: i32,
    at: usize,
    len: usize,
}

pub struct Doc {
    nodes: Vec<Text>,
    runs: Vec<Run>,
    /// The joined text.
    pub chars: Vec<char>,
    /// Where the caret is in it, in characters.
    pub caret: Option<usize>,
}

impl Doc {
    /// The box `root`, its blocks joined, up to `most` characters; none when it can't be read.
    pub fn read(root: Text, most: usize) -> Option<Doc> {
        let mut doc = Doc { nodes: Vec::new(), runs: Vec::new(), chars: Vec::new(), caret: None };
        doc.walk(root, DEPTH, true, most)?;
        Some(doc)
    }

    /// Joined `node`'s text in; `on_caret` while the caret is in it.
    fn walk(&mut self, node: Text, depth: u8, on_caret: bool, most: usize) -> Option<()> {
        let count = node.number("CharacterCount")?;
        let text: Vec<char> = node.text(0, count)?.chars().collect();
        let caret = if on_caret { node.number("CaretOffset").filter(|c| *c >= 0) } else { None };
        let index = self.nodes.len();
        self.nodes.push(node);
        let mut run_from = 0;
        for (i, c) in text.iter().enumerate() {
            if *c != OBJECT || depth == 0 {
                if caret == Some(i as i32) {
                    self.caret = Some(self.chars.len() + i - run_from);
                }
                continue;
            }
            self.flush(index, &text, run_from, i, most);
            run_from = i + 1;
            let Some((kid, inline)) = self.child(index, i) else { continue };
            if !inline {
                self.line_break();
            }
            let here = caret == Some(i as i32);
            if self.nodes.len() >= MOST_BLOCKS || self.walk(kid, depth - 1, here, most).is_none() {
                return Some(()); // Enough is read: the rest of the box is left out.
            }
            if !inline {
                self.line_break();
            }
        }
        if caret == Some(text.len() as i32) {
            self.caret = Some(self.chars.len() + text.len() - run_from);
        }
        self.flush(index, &text, run_from, text.len(), most);
        Some(())
    }

    /// The node in object character `offset` of node `index`, and whether it reads inline.
    fn child(&self, index: usize, offset: usize) -> Option<(Text, bool)> {
        let kid = embedded(&self.nodes[index], offset as i32)?;
        let role: String = kid.call(ACCESSIBLE, "GetRoleName", &()).unwrap_or_default();
        Some((kid, INLINE.contains(&role.as_str())))
    }

    /// `text[from..to]` of node `index`, as one run.
    fn flush(&mut self, index: usize, text: &[char], from: usize, to: usize, most: usize) {
        let to = to.min(from + most.saturating_sub(self.chars.len()));
        if to <= from {
            return;
        }
        self.runs.push(Run { node: Some(index), from: from as i32, at: self.chars.len(), len: to - from });
        self.chars.extend_from_slice(&text[from..to]);
    }

    /// One line break between blocks, never two, none at the start.
    fn line_break(&mut self) {
        if self.chars.last().is_none_or(|c| *c == '\n') {
            return;
        }
        self.runs.push(Run { node: None, from: 0, at: self.chars.len(), len: 1 });
        self.chars.push('\n');
    }

    /// The node and its offset that hold joined character `i`.
    fn source(&self, i: usize) -> Option<(&Text, i32)> {
        let run = self.runs.iter().rev().find(|r| r.at <= i)?;
        if i >= run.at + run.len {
            return None;
        }
        Some((&self.nodes[run.node?], run.from + (i - run.at) as i32))
    }

    /// Where joined character `i` is in its window: x, y, width, height.
    pub fn char_box(&self, i: usize) -> Option<(i32, i32, i32, i32)> {
        let (node, offset) = self.source(i)?;
        node.char_box(offset)
    }

    /// The joined text from `start` to `end` characters.
    pub fn slice(&self, start: usize, end: usize) -> String {
        self.chars[start.min(self.chars.len())..end.min(self.chars.len())].iter().collect()
    }
}

/// The node in object character `offset` of `node`, through its hypertext:
/// the plain runs of text between objects are children too (Chromium), so a
/// child's place among them doesn't say which object it is.
fn embedded(node: &Text, offset: i32) -> Option<Text> {
    let link: i32 = node.call(HYPERTEXT, "GetLinkIndex", &(offset,))?;
    if link < 0 {
        return None;
    }
    let (name, path): (String, OwnedObjectPath) = node.call(HYPERTEXT, "GetLink", &(link,))?;
    let link = Text::named(if name.is_empty() { &node.name } else { &name }, path.as_str())?;
    let (name, path): (String, OwnedObjectPath) = link.call(HYPERLINK, "GetObject", &(0,))?;
    Text::named(if name.is_empty() { &node.name } else { &name }, path.as_str())
}

/// The node the caret is in under `root`, and its offset there: `root`'s own
/// when it holds no block. Only the blocks on the caret's way are asked.
pub fn caret_node(root: Text) -> Option<(Text, i32)> {
    let mut node = root;
    for _ in 0..DEPTH {
        let caret = node.number("CaretOffset")?;
        if caret < 0 {
            return None;
        }
        let here = node.text(caret, caret + 1)?;
        if !here.starts_with(OBJECT) {
            return Some((node, caret));
        }
        node = embedded(&node, caret)?;
    }
    None
}
