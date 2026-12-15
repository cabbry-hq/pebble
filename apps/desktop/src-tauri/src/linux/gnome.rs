//! Pebble's GNOME Shell extension, which the app carries (bundled from
//! `apps/gnome-extension/src`) and installs in the writer's own extensions
//! folder when they turn it on. GNOME finds a new extension only as the writer
//! signs in, so the first time it starts working after they sign out and back
//! in; an update to it already there takes effect the same way.

use std::path::PathBuf;
use std::process::Command;

use tauri::{AppHandle, Manager};

use super::link;

pub const UUID: &str = "pebble@cabbry.com";

/// Whether Pebble can work here: its extension is on and answering. With
/// `turn_on`, Pebble installs (or updates) the extension and turns it on first.
pub fn ready(app: &AppHandle, turn_on: bool) -> bool {
    if turn_on
        && !link::linked()
        && let Err(e) = install(app)
    {
        eprintln!("Pebble: couldn't turn on the GNOME extension: {e}");
    }
    link::linked()
}

/// `~/.local/share/gnome-shell/extensions/pebble@cabbry.com`, or under `XDG_DATA_HOME`.
fn folder() -> Option<PathBuf> {
    let data = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".local/share")))?;
    Some(data.join("gnome-shell/extensions").join(UUID))
}

fn install(app: &AppHandle) -> Result<(), String> {
    let from = app.path().resource_dir().map_err(|e| e.to_string())?.join("gnome-extension");
    let to = folder().ok_or("No home folder.")?;
    std::fs::create_dir_all(&to).map_err(|e| e.to_string())?;
    let files = std::fs::read_dir(&from).map_err(|e| format!("{}: {e}", from.display()))?;
    for file in files.flatten() {
        if file.file_type().is_ok_and(|t| t.is_file()) {
            std::fs::copy(file.path(), to.join(file.file_name())).map_err(|e| e.to_string())?;
        }
    }
    enable()
}

/// On from the next sign-in (the list GNOME reads then), and now if GNOME knows it already.
fn enable() -> Result<(), String> {
    let list = gsettings(&["get", "org.gnome.shell", "enabled-extensions"])?;
    if let Some(list) = with_pebble(&list) {
        gsettings(&["set", "org.gnome.shell", "enabled-extensions", &list])?;
    }
    let _ = Command::new("gnome-extensions").args(["enable", UUID]).output();
    Ok(())
}

/// The list of extensions with Pebble's added, or None when it's there already.
fn with_pebble(list: &str) -> Option<String> {
    let list = list.trim();
    let quoted = format!("'{UUID}'");
    if list.contains(&quoted) {
        return None;
    }
    let items = list.trim_start_matches("@as").trim().trim_start_matches('[').trim_end_matches(']').trim();
    Some(if items.is_empty() { format!("[{quoted}]") } else { format!("[{items}, {quoted}]") })
}

fn gsettings(args: &[&str]) -> Result<String, String> {
    let out = Command::new("gsettings").args(args).output().map_err(|e| format!("gsettings: {e}"))?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adds_pebble_to_the_extensions_list_once() {
        assert_eq!(with_pebble("@as []").as_deref(), Some("['pebble@cabbry.com']"));
        assert_eq!(with_pebble("['a@b.c']").as_deref(), Some("['a@b.c', 'pebble@cabbry.com']"));
        assert_eq!(with_pebble("['pebble@cabbry.com', 'a@b.c']"), None);
    }
}
