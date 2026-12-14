//! Starting at login: a LaunchAgent in the writer's own Library, never the machine's.

use std::path::{Path, PathBuf};

const LABEL: &str = "com.cabbry.pebble";

fn agent() -> Option<PathBuf> {
    let home = std::env::var_os("HOME")?;
    Some(PathBuf::from(home).join("Library/LaunchAgents").join(format!("{LABEL}.plist")))
}

pub fn enabled() -> bool {
    agent().is_some_and(|path| path.exists())
}

pub fn set(on: bool) -> Result<(), String> {
    let path = agent().ok_or("No home folder.")?;
    if !on {
        return match std::fs::remove_file(&path) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        };
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    lasting(&exe)?;
    let exe = escape(&exe.to_string_lossy());
    let plist = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>{LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>{exe}</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>LimitLoadToSessionType</key>
  <string>Aqua</string>
  <key>ProcessType</key>
  <string>Interactive</string>
</dict>
</plist>
"#
    );
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(&path, plist).map_err(|e| e.to_string())
}

/// Said when Pebble runs from where it won't be at the next login.
const MOVE_FIRST: &str = "Move Pebble to your Applications folder and open it from there, then turn this on.";

/// Whether Pebble at `exe` will still be there at the next login: not on the
/// disk image it came on (`/Volumes/…`, gone once ejected), nor the copy macOS
/// runs an app from that was opened where it was downloaded (App Translocation,
/// a temporary folder that changes each time).
fn lasting(exe: &Path) -> Result<(), String> {
    let path = exe.to_string_lossy();
    if exe.starts_with("/Volumes") || path.contains("/AppTranslocation/") {
        return Err(MOVE_FIRST.into());
    }
    Ok(())
}

/// The path as plist text: `&`, `<` and `>` are markup there.
fn escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_lasting_place_starts_at_login() {
        assert!(lasting(Path::new("/Applications/Pebble.app/Contents/MacOS/Pebble")).is_ok());
        assert!(lasting(Path::new("/Users/me/Applications/Pebble.app/Contents/MacOS/Pebble")).is_ok());
        assert!(lasting(Path::new("/Volumes/Pebble/Pebble.app/Contents/MacOS/Pebble")).is_err());
        let translocated = "/private/var/folders/x1/abc/T/AppTranslocation/1F2E/d/Pebble.app/Contents/MacOS/Pebble";
        assert!(lasting(Path::new(translocated)).is_err());
    }
}
