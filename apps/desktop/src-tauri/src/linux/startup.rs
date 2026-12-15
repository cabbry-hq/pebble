//! Starting at sign-in: an autostart entry in the writer's own
//! `~/.config/autostart`, never the machine's.

use std::path::PathBuf;

const ENTRY: &str = "com.cabbry.pebble.desktop";

fn entry() -> Option<PathBuf> {
    let config = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".config")))?;
    Some(config.join("autostart").join(ENTRY))
}

pub fn enabled() -> bool {
    entry().is_some_and(|path| path.exists())
}

pub fn set(on: bool) -> Result<(), String> {
    let path = entry().ok_or("No home folder.")?;
    if !on {
        return match std::fs::remove_file(&path) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        };
    }
    let exe = program()?;
    let text = format!(
        "[Desktop Entry]\nType=Application\nName=Pebble\nComment=Spelling, grammar and AI rewrites at your cursor\nExec={}\nIcon=pebble\nNoDisplay=true\nX-GNOME-Autostart-enabled=true\n",
        exec(&exe.to_string_lossy())
    );
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(&path, text).map_err(|e| e.to_string())
}

/// Pebble's program as a desktop entry starts it. An AppImage runs from a
/// mount that's gone after sign-out: the AppImage itself.
pub(super) fn program() -> Result<PathBuf, String> {
    match std::env::var_os("APPIMAGE") {
        Some(image) => Ok(PathBuf::from(image)),
        None => std::env::current_exe().map_err(|e| e.to_string()),
    }
}

/// A program path quoted for a desktop entry's `Exec`.
pub(super) fn exec(path: &str) -> String {
    let mut out = String::from("\"");
    for c in path.chars() {
        match c {
            // Escaped once for the quoting and once more for the key file.
            '"' | '`' | '$' => out.push_str(&format!("\\\\{c}")),
            '\\' => out.push_str("\\\\\\\\"),
            '%' => out.push_str("%%"),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quotes_the_program_for_exec() {
        assert_eq!(exec("/opt/Pebble/pebble"), "\"/opt/Pebble/pebble\"");
        assert_eq!(exec("/home/a b/Pebble.AppImage"), "\"/home/a b/Pebble.AppImage\"");
        assert_eq!(exec("/x/$y"), "\"/x/\\\\$y\"");
    }
}
