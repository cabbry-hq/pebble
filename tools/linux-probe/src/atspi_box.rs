//! Finds the focused box over AT-SPI and reads what Pebble's `focused_field`,
//! `caret_rect` and Marks need from it: the text near the caret, the caret,
//! and where the caret and the word before it sit, in screen and window terms.

use std::time::{Duration, Instant};

use atspi::connection::AccessibilityConnection;
use atspi::proxy::accessible::{AccessibleProxy, ObjectRefExt};
use atspi::proxy::proxy_ext::ProxyExt;
use atspi::{CoordType, Granularity, Role, State};

pub type Rect = (i32, i32, i32, i32);

pub struct Found<'a> {
    pub app: String,
    pub toolkit: String,
    pub node: AccessibleProxy<'a>,
    pub role: String,
    pub path: String,
    pub visited: usize,
    pub took: Duration,
}

pub async fn connect() -> atspi::Result<AccessibilityConnection> {
    AccessibilityConnection::new().await
}

/// Walks every app for the focused node that has text, going only into what's showing.
pub async fn focused<'a>(conn: &'a AccessibilityConnection) -> Option<Found<'a>> {
    let start = Instant::now();
    let root = conn.root_accessible_on_registry().await.ok()?;
    let zbus = conn.connection();
    let mut visited = 0;
    for app_ref in root.get_children().await.ok()? {
        let Ok(app) = app_ref.into_accessible_proxy(zbus).await else { continue };
        let app_name = app.name().await.unwrap_or_default();
        let toolkit = match app.proxies().await {
            Ok(p) => match p.application().await {
                Ok(a) => a.toolkit_name().await.unwrap_or_default(),
                Err(_) => String::new(),
            },
            Err(_) => String::new(),
        };
        let mut stack = vec![app];
        while let Some(node) = stack.pop() {
            visited += 1;
            if visited > 20_000 {
                break;
            }
            let Ok(states) = node.get_state().await else { continue };
            let ifaces = node.get_interfaces().await.unwrap_or_default();
            if states.contains(State::Focused) && ifaces.contains(atspi::Interface::Text) {
                let role = node.get_role_name().await.unwrap_or_default();
                let path = node.inner().path().to_string();
                return Some(Found {
                    app: app_name,
                    toolkit,
                    node,
                    role,
                    path,
                    visited,
                    took: start.elapsed(),
                });
            }
            // Below an app its windows; below a window only what's showing.
            let is_app = node.get_role().await.map(|r| r == Role::Application).unwrap_or(false);
            if !is_app && !states.contains(State::Showing) {
                continue;
            }
            if let Ok(children) = node.get_children().await {
                for child in children.into_iter().rev() {
                    if let Ok(p) = child.into_accessible_proxy(zbus).await {
                        stack.push(p);
                    }
                }
            }
        }
    }
    None
}

/// The window (frame) a node is in, for checking which way its rectangles are measured.
pub async fn frame_of<'a>(conn: &'a AccessibilityConnection, node: &AccessibleProxy<'a>) -> Option<AccessibleProxy<'a>> {
    let zbus = conn.connection();
    let mut cur = node.clone();
    for _ in 0..64 {
        let role = cur.get_role().await.ok()?;
        if matches!(role, Role::Frame | Role::Window | Role::Dialog) {
            return Some(cur);
        }
        let parent = cur.parent().await.ok()?;
        cur = parent.into_accessible_proxy(zbus).await.ok()?;
    }
    None
}

pub struct Reading {
    pub count: i32,
    pub caret: i32,
    pub before: String,
    pub after: String,
    pub word: (String, i32, i32),
    pub caret_screen: Option<Rect>,
    pub caret_window: Option<Rect>,
    pub word_screen: Option<Rect>,
    pub word_window: Option<Rect>,
    pub box_screen: Option<Rect>,
    pub box_window: Option<Rect>,
    pub frame_screen: Option<Rect>,
    pub frame_window: Option<Rect>,
    pub editable: bool,
    /// Calls the app refused, by name: what it doesn't implement is part of the answer.
    pub refused: Vec<String>,
    pub took: Duration,
}

fn keep<T>(refused: &mut Vec<String>, what: &str, r: zbus::Result<T>) -> Option<T> {
    match r {
        Ok(v) => Some(v),
        Err(e) => {
            let name = match &e {
                zbus::Error::MethodError(n, _, _) => n.as_str().rsplit('.').next().unwrap_or("?").to_string(),
                other => other.to_string(),
            };
            refused.push(format!("{what}: {name}"));
            None
        }
    }
}

/// Reads the box the way the Windows layer does: 64 characters before the caret, 16 after.
pub async fn read<'a>(conn: &'a AccessibilityConnection, node: &AccessibleProxy<'a>) -> atspi::Result<Reading> {
    let start = Instant::now();
    let mut no = Vec::new();
    let proxies = node.proxies().await?;
    let text = proxies.text().await?;
    let count = text.character_count().await?;
    let caret = text.caret_offset().await?;
    let before = keep(&mut no, "GetText", text.get_text((caret - 64).max(0), caret).await).unwrap_or_default();
    let after = keep(&mut no, "GetText", text.get_text(caret, (caret + 16).min(count)).await).unwrap_or_default();
    // The word the caret is in or just after.
    let probe = if caret > 0 { caret - 1 } else { caret };
    let word = keep(&mut no, "GetStringAtOffset", text.get_string_at_offset(probe, Granularity::Word).await)
        .unwrap_or_default();
    // The caret's own box is the character after it; at the end of the text, the one before.
    let at = if caret < count { caret } else { (caret - 1).max(0) };
    let caret_screen = keep(&mut no, "CharExtents/screen", text.get_character_extents(at, CoordType::Screen).await);
    let caret_window = keep(&mut no, "CharExtents/window", text.get_character_extents(at, CoordType::Window).await);
    let word_screen = keep(&mut no, "RangeExtents/screen", text.get_range_extents(word.1, word.2, CoordType::Screen).await);
    let word_window = keep(&mut no, "RangeExtents/window", text.get_range_extents(word.1, word.2, CoordType::Window).await);
    let (mut box_screen, mut box_window) = (None, None);
    if let Ok(comp) = proxies.component().await {
        box_screen = keep(&mut no, "Extents/screen", comp.get_extents(CoordType::Screen).await);
        box_window = keep(&mut no, "Extents/window", comp.get_extents(CoordType::Window).await);
    }
    let (mut frame_screen, mut frame_window) = (None, None);
    if let Some(frame) = frame_of(conn, node).await {
        if let Ok(fc) = frame.proxies().await?.component().await {
            frame_screen = keep(&mut no, "Frame/screen", fc.get_extents(CoordType::Screen).await);
            frame_window = keep(&mut no, "Frame/window", fc.get_extents(CoordType::Window).await);
        }
    }
    let editable = node.get_state().await?.contains(State::Editable);
    Ok(Reading {
        count,
        caret,
        before,
        after,
        word,
        caret_screen,
        caret_window,
        word_screen,
        word_window,
        box_screen,
        box_window,
        frame_screen,
        frame_window,
        editable,
        refused: no,
        took: start.elapsed(),
    })
}

/// Pebble's `replace_range` through `EditableText`: delete the range, insert at its start.
pub async fn replace<'a>(node: &AccessibleProxy<'a>, start: i32, end: i32, with: &str) -> atspi::Result<(bool, bool)> {
    let proxies = node.proxies().await?;
    let edit = proxies.editable_text().await?;
    let deleted = edit.delete_text(start, end).await?;
    let inserted = edit.insert_text(start, with, with.chars().count() as i32).await?;
    let _ = proxies.text().await?.set_caret_offset(start + with.chars().count() as i32).await;
    Ok((deleted, inserted))
}
