//! Programs of the writer's own system (kwriteconfig6, gsettings, xdg-open),
//! started from Pebble. An AppImage's start points `LD_LIBRARY_PATH`,
//! `QT_PLUGIN_PATH`, `PATH` and more into the AppImage, for Pebble's own
//! libraries; a system program started with them loads those old libraries
//! and fails. Each gets the environment without them.

use std::ffi::OsString;
use std::process::Command;

/// `program`, to run with the system's own environment.
pub fn command(program: &str) -> Command {
    let mut command = Command::new(program);
    let Some(appdir) = std::env::var_os("APPDIR") else { return command };
    for (key, value) in outside(&appdir.to_string_lossy(), std::env::vars_os()) {
        match value {
            Some(value) => command.env(key, value),
            None => command.env_remove(key),
        };
    }
    // Set by the AppImage's start, not the writer: a browser would take its theme, or think it's the AppImage.
    for key in ["APPIMAGE", "ARGV0", "OWD", "GTK_THEME"] {
        command.env_remove(key);
    }
    command
}

/// The variables to change for a program outside the AppImage at `appdir`: a list
/// of paths without those inside it, or none (removed) when only those were there.
fn outside(appdir: &str, vars: impl Iterator<Item = (OsString, OsString)>) -> Vec<(OsString, Option<String>)> {
    let appdir = appdir.trim_end_matches('/');
    if appdir.is_empty() {
        return Vec::new();
    }
    vars.filter_map(|(key, value)| {
        let value = value.to_string_lossy();
        let inside = |p: &str| p == appdir || p.strip_prefix(appdir).is_some_and(|rest| rest.starts_with('/'));
        if !value.split(':').any(inside) {
            return None;
        }
        let kept: Vec<&str> = value.split(':').filter(|p| !p.is_empty() && !inside(p)).collect();
        Some((key, (!kept.is_empty()).then(|| kept.join(":"))))
    })
    .collect()
}

/// Open a web link in the writer's browser, as their desktop chooses.
pub fn open(url: &str) -> Result<(), String> {
    let mut child = command("xdg-open")
        .arg(url)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|e| format!("xdg-open: {e}"))?;
    // xdg-open can wait for the browser: reaped whenever it ends.
    std::thread::spawn(move || child.wait());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn leaves_the_appimage_out_of_system_programs() {
        let vars = [
            ("LD_LIBRARY_PATH", "/tmp/.mount_Peb/usr/lib/:/tmp/.mount_Peb/usr/lib/x86_64-linux-gnu/"),
            ("PATH", "/tmp/.mount_Peb/usr/bin/:/usr/local/bin:/usr/bin"),
            ("HOME", "/home/writer"),
            ("NEARBY", "/tmp/.mount_Pebble2/usr/bin"),
            ("XDG_DATA_DIRS", "/tmp/.mount_Peb/usr/share/:/usr/share:"),
        ]
        .map(|(k, v)| (OsString::from(k), OsString::from(v)));
        let changed = outside("/tmp/.mount_Peb/", vars.into_iter());
        assert_eq!(
            changed,
            vec![
                (OsString::from("LD_LIBRARY_PATH"), None),
                (OsString::from("PATH"), Some("/usr/local/bin:/usr/bin".into())),
                (OsString::from("XDG_DATA_DIRS"), Some("/usr/share".into())),
            ]
        );
    }
}
