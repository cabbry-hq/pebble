//! Pebble's GNOME Shell extension, which the app carries (bundled from
//! `apps/gnome-extension/src`) and installs in the writer's own extensions
//! folder when they turn it on. GNOME finds a new extension only as the writer
//! signs in, so the first time it starts working after they sign out and back
//! in; an update to it already there takes effect the same way.

use std::path::PathBuf;

use tauri::{AppHandle, Manager};

use super::link;

pub const UUID: &str = "pebble@cabbry.com";

/// Whether Pebble can work here: its extension is on and answering. With
/// `turn_on`, Pebble installs (or updates) the extension and turns it on first.
pub fn ready(app: &AppHandle, turn_on: bool) -> Result<bool, String> {
    if !link::linked() {
        supported(app)?;
    }
    if turn_on && !link::linked() {
        install(app).map_err(|e| format!("Pebble couldn't turn on its GNOME extension: {e}"))?;
    }
    Ok(link::linked())
}

/// Whether the extension says it works on this GNOME (`shell-version` in its
/// `metadata.json`): GNOME won't load it on another, so setup says so plainly.
fn supported(app: &AppHandle) -> Result<(), String> {
    static RUNNING: std::sync::OnceLock<Option<String>> = std::sync::OnceLock::new();
    // "GNOME Shell 50.1" gives "50".
    let running = RUNNING.get_or_init(|| {
        let out = super::host::command("gnome-shell").arg("--version").output().ok()?;
        let text = String::from_utf8_lossy(&out.stdout).into_owned();
        Some(text.split_whitespace().last()?.split('.').next()?.to_owned())
    });
    let Some(running) = running else { return Ok(()) };
    let metadata = app.path().resource_dir().map_err(|e| e.to_string())?.join("gnome-extension/metadata.json");
    let Ok(metadata) = std::fs::read_to_string(metadata) else { return Ok(()) };
    let versions: Vec<String> = serde_json::from_str::<serde_json::Value>(&metadata)
        .ok()
        .and_then(|m| serde_json::from_value(m["shell-version"].clone()).ok())
        .unwrap_or_default();
    let number = |v: &str| v.parse::<u32>().ok();
    match (versions.first(), versions.last(), number(running)) {
        (Some(first), Some(last), Some(now)) if !versions.contains(running) => {
            let later = if number(last).is_some_and(|last| now > last) { " A Pebble update will add it." } else { "" };
            Err(format!("Pebble works on GNOME {first} to {last}, and this is GNOME {running}.{later}"))
        }
        _ => Ok(()),
    }
}

/// Whether this is GNOME (`XDG_CURRENT_DESKTOP` is "GNOME", or "ubuntu:GNOME", and so on).
pub fn here() -> bool {
    std::env::var("XDG_CURRENT_DESKTOP")
        .map_or(true, |d| d.is_empty() || d.split(':').any(|d| d.eq_ignore_ascii_case("GNOME")))
}

/// Bring an installed extension up to the one this Pebble carries, as Pebble
/// updates; GNOME runs it from the next sign-in. One never installed stays so.
pub fn refresh(app: &AppHandle) {
    let Some(to) = folder().filter(|f| f.join("metadata.json").exists()) else { return };
    match copy(app, &to) {
        Ok(true) => eprintln!("Pebble: updated its GNOME extension, which runs from the next sign-in"),
        Ok(false) => {}
        Err(e) => eprintln!("Pebble: couldn't update its GNOME extension: {e}"),
    }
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
    let to = folder().ok_or("No home folder.")?;
    copy(app, &to)?;
    enable()
}

/// Copy the extension Pebble carries into `to`; whether a file there changed.
fn copy(app: &AppHandle, to: &std::path::Path) -> Result<bool, String> {
    let from = app.path().resource_dir().map_err(|e| e.to_string())?.join("gnome-extension");
    std::fs::create_dir_all(to).map_err(|e| e.to_string())?;
    let files = std::fs::read_dir(&from).map_err(|e| format!("{}: {e}", from.display()))?;
    let mut changed = false;
    for file in files.flatten() {
        if !file.file_type().is_ok_and(|t| t.is_file()) {
            continue;
        }
        let ours = std::fs::read(file.path()).map_err(|e| e.to_string())?;
        let there = to.join(file.file_name());
        if std::fs::read(&there).ok().as_ref() != Some(&ours) {
            std::fs::write(&there, &ours).map_err(|e| e.to_string())?;
            changed = true;
        }
    }
    Ok(changed)
}

/// On from the next sign-in (the list GNOME reads then), and now if GNOME knows it already.
fn enable() -> Result<(), String> {
    let list = gsettings(&["get", "org.gnome.shell", "enabled-extensions"])?;
    if let Some(list) = with_pebble(&list) {
        gsettings(&["set", "org.gnome.shell", "enabled-extensions", &list])?;
    }
    let _ = super::host::command("gnome-extensions").args(["enable", UUID]).output();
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
    let out = super::host::command("gsettings").args(args).output().map_err(|e| format!("gsettings: {e}"))?;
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
