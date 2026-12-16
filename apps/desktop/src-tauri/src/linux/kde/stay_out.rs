//! The apps Pebble stays out of on Linux, read from the GNOME extension's
//! list (`apps/gnome-extension/src/stay-out.js`) when Pebble is built, so
//! GNOME and KDE keep one list.

use std::sync::OnceLock;

const LIST: &str = include_str!("../../../../../gnome-extension/src/stay-out.js");

/// Each list in the file and what its apps are.
const KINDS: [(&str, &str); 5] = [
    ("BROWSERS", "a browser"),
    ("TERMINALS", "a terminal"),
    ("CODE_EDITORS", "a code editor"),
    ("PASSWORD_MANAGERS", "a password manager"),
    ("REMOTE_DESKTOPS", "a remote desktop"),
];

struct Lists {
    ids: Vec<(String, &'static str)>,
    prefixes: Vec<(String, String)>,
}

/// The quoted strings in `const NAME = [...]`.
fn strings_of(name: &str) -> Vec<String> {
    let Some(start) = LIST.find(&format!("const {name} = [")) else { return Vec::new() };
    let body = &LIST[start..];
    let body = &body[..body.find("];").unwrap_or(body.len())];
    body.split('"').skip(1).step_by(2).map(str::to_owned).collect()
}

fn lists() -> &'static Lists {
    static LISTS: OnceLock<Lists> = OnceLock::new();
    LISTS.get_or_init(|| {
        let ids =
            KINDS.iter().flat_map(|&(name, what)| strings_of(name).into_iter().map(move |id| (id, what))).collect();
        // `["jetbrains-", "a code editor"]`: the prefix and what it is, in pairs.
        let pairs = strings_of("PREFIXES");
        let prefixes = pairs.chunks(2).filter_map(|p| Some((p.first()?.clone(), p.get(1)?.clone()))).collect();
        Lists { ids, prefixes }
    })
}

/// Why Pebble stays out of an app known by any of `names` (its desktop file id, window class), if it does.
pub(crate) fn stay_out<'a>(names: impl IntoIterator<Item = &'a str>) -> Option<String> {
    let lists = lists();
    for name in names {
        let id = name.to_lowercase();
        let id = id.strip_suffix(".desktop").unwrap_or(&id);
        if let Some((_, what)) = lists.ids.iter().find(|(known, _)| known == id) {
            return Some((*what).to_owned());
        }
        if let Some((_, what)) = lists.prefixes.iter().find(|(prefix, _)| id.starts_with(prefix.as_str())) {
            return Some(what.clone());
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_gnome_extensions_list() {
        assert_eq!(stay_out(["firefox"]).as_deref(), Some("a browser"));
        assert_eq!(stay_out(["org.kde.konsole.desktop"]).as_deref(), Some("a terminal"));
        assert_eq!(stay_out(["", "jetbrains-idea"]).as_deref(), Some("a code editor"));
        assert_eq!(stay_out(["org.kde.krdc"]).as_deref(), Some("a remote desktop"));
        assert_eq!(stay_out(["org.kde.kate", "kate"]), None);
        // Every list was found.
        for (name, _) in KINDS {
            assert!(!strings_of(name).is_empty(), "{name}");
        }
    }
}
