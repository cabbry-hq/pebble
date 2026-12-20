//! A box whose text sits in its children. Rich editors in Chromium and
//! Firefox (Lexical, ProseMirror, CodeMirror, Slate: Slack's, Discord's,
//! Obsidian's, T3 Code's) take the keyboard at the editor, whose own text is
//! one object character (U+FFFC) per block; each block holds its words, its
//! caret and its character boxes. The box here is its text with each block's
//! put in, a line break between blocks, so offsets count from the editor's
//! start; each character keeps which node it's in, for its box on screen.
//!
//! A box with no blocks is read as it is, in one piece.

use std::sync::Mutex;
use std::time::{Duration, Instant};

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

/// How long a box read is kept (`read_kept`): a pause in typing reads it four or five times.
const KEPT_FOR: Duration = Duration::from_secs(1);

/// Where one run of the joined text comes from: `len` characters of `node`
/// from `from`, or a line break between blocks (no node).
#[derive(Clone)]
struct Run {
    node: Option<usize>,
    from: i32,
    at: usize,
    len: usize,
}

#[derive(Clone)]
pub struct Doc {
    nodes: Vec<Text>,
    runs: Vec<Run>,
    /// The joined text.
    pub chars: Vec<char>,
    /// Where the caret is in it, in characters.
    pub caret: Option<usize>,
    /// The box's first and last child as read: which node, and its text (`same_ends`).
    ends: Option<((usize, String), (usize, String))>,
}

impl Doc {
    /// The box `root`, its blocks joined, up to `most` characters; none when it can't be read.
    pub fn read(root: Text, most: usize) -> Option<Doc> {
        let mut doc = Doc { nodes: Vec::new(), runs: Vec::new(), chars: Vec::new(), caret: None, ends: None };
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
        if depth == DEPTH - 1 {
            let end = (index, text.iter().collect::<String>());
            self.ends = Some(match self.ends.take() {
                Some((first, _)) => (first, end),
                None => (end.clone(), end),
            });
        }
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

    /// The node that holds joined character `i`, and its place there.
    pub fn node_at(&self, i: usize) -> Option<(Text, i32)> {
        self.source(i).map(|(node, offset)| (node.clone(), offset))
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

/// The box last read whole: its app's name, its path, its own text (an
/// object character per block), and when it was read.
struct Kept {
    name: String,
    path: String,
    own: String,
    doc: Doc,
    at: Instant,
    /// Its text moved since (a scroll): its ends are checked before it's used (`same_ends`).
    moved: bool,
}

static KEPT: Mutex<Option<Kept>> = Mutex::new(None);

/// `Doc::read`, kept a moment. A box in a rich editor is hundreds of calls to
/// read whole, and a pause in typing reads it for the caret, the check and
/// each placing. Kept, it's read again only when its blocks changed (a line
/// added or taken: its own text changed; after a scroll, its first or last
/// block is another) or it's older than `KEPT_FOR`; else only the block the
/// caret is in is read again, which is where typing goes. Marks still check
/// each one's words before placing it (`mark_boxes`).
pub fn read_kept(root: Text, most: usize) -> Option<Doc> {
    let own = root.text(0, root.number("CharacterCount")?)?;
    let kept = KEPT.lock().ok()?.take();
    if let Some(mut kept) =
        kept.filter(|k| k.name == root.name && k.path == root.path && k.own == own && k.at.elapsed() < KEPT_FOR)
        && kept.doc.chars.len() < most
        && (!kept.moved || kept.doc.same_ends(&root, &own))
        && kept.doc.caret_block_again(root.clone()).is_some()
    {
        kept.moved = false;
        let doc = kept.doc.clone();
        *KEPT.lock().ok()? = Some(kept);
        return Some(doc);
    }
    let doc = Doc::read(root.clone(), most)?;
    *KEPT.lock().ok()? =
        Some(Kept { name: root.name, path: root.path, own, doc: doc.clone(), at: Instant::now(), moved: false });
    Some(doc)
}

/// The kept box's text moved under it (a scroll, which in a virtualized
/// editor swaps its blocks for others): before it's used again, its first
/// and last block are checked, a few calls rather than its whole read.
pub fn moved_kept() {
    if let Ok(mut kept) = KEPT.lock()
        && let Some(kept) = kept.as_mut()
    {
        kept.moved = true;
    }
}

/// The last box the caret was asked about (`caret_in_box`): what the desktop
/// told of it, the node the caret was in and its place there, and the answer.
struct CaretWas {
    root: (String, String),
    told: (String, usize),
    at: (String, i32),
    whole: (usize, usize),
}

static CARET_WAS: Mutex<Option<CaretWas>> = Mutex::new(None);

/// Where the caret is in the joined box `root` and how long it is, in UTF-16
/// units. A scroll has the desktop tell the box again, as its caret moved on
/// screen, with nothing in it changed: when what it told (`told`, the text
/// around the caret and the caret in it) and the node the caret is in and its
/// place there are as last asked, the last answer stands, rather than the box
/// read whole while its Marks wait to follow the text.
pub fn caret_whole(root: Text, told: (&str, usize), most: usize) -> Option<(usize, usize)> {
    let (node, offset) = caret_node(root.clone())?;
    let ask = ((root.name.clone(), root.path.clone()), (told.0.to_owned(), told.1), (node.path.clone(), offset));
    if let Ok(was) = CARET_WAS.lock()
        && let Some(was) = was.as_ref()
        && (&was.root, &was.told, &was.at) == (&ask.0, &ask.1, &ask.2)
    {
        return Some(was.whole);
    }
    let doc = read_kept(root, most)?;
    let offset = doc.chars.iter().take(doc.caret?).map(|c| c.len_utf16()).sum();
    let whole = (offset, doc.chars.iter().map(|c| c.len_utf16()).sum());
    if let Ok(mut was) = CARET_WAS.lock() {
        *was = Some(CaretWas { root: ask.0, told: ask.1, at: ask.2, whole });
    }
    Some(whole)
}

impl Doc {
    /// Whether the box's first and last child are still the nodes read, holding
    /// the text read: a virtualized editor scrolled swaps its blocks for others.
    /// `own` is the box's own text, an object character per child.
    fn same_ends(&self, root: &Text, own: &str) -> bool {
        let Some(((first, first_text), (last, last_text))) = &self.ends else { return false };
        let objects: Vec<i32> = own.chars().zip(0..).filter(|(c, _)| *c == OBJECT).map(|(_, i)| i).collect();
        let (Some(&first_at), Some(&last_at)) = (objects.first(), objects.last()) else { return false };
        [(first_at, *first, first_text), (last_at, *last, last_text)].into_iter().all(|(at, index, text)| {
            embedded(root, at).is_some_and(|kid| {
                let was = &self.nodes[index];
                kid.path == was.path
                    && kid.name == was.name
                    && kid.number("CharacterCount").and_then(|n| kid.text(0, n)).is_some_and(|t| t == *text)
            })
        })
    }

    /// Read the block the caret is in again, and the caret: none when that
    /// can't be done in place (the caret isn't in a plain block of this read),
    /// for the whole box to be read again.
    fn caret_block_again(&mut self, root: Text) -> Option<()> {
        let (node, offset) = caret_node(root)?;
        let index = self.nodes.iter().position(|n| n.path == node.path && n.name == node.name)?;
        let mine: Vec<usize> = (0..self.runs.len()).filter(|&r| self.runs[r].node == Some(index)).collect();
        let [run] = mine[..] else { return None };
        let text: Vec<char> = node.text(0, node.number("CharacterCount")?)?.chars().collect();
        if self.runs[run].from != 0 || text.contains(&OBJECT) {
            return None;
        }
        let (at, len) = (self.runs[run].at, self.runs[run].len);
        self.chars.splice(at..at + len, text.iter().copied());
        self.runs[run].len = text.len();
        for later in &mut self.runs[run + 1..] {
            later.at = later.at + text.len() - len;
        }
        self.caret = Some(at + usize::try_from(offset).ok()?.min(text.len()));
        Some(())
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
