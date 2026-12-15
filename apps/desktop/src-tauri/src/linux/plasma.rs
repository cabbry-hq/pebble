//! Turning Pebble on in KDE Plasma: KWin starts one input method, named in
//! its settings (`kwinrc`, `[Wayland] InputMethod`) by a desktop file, and
//! starts it again as soon as the setting changes. Pebble writes its own
//! desktop file, which starts Pebble's program as the input method
//! (`kde::ARG`), and names it there. No sign-out is needed.
//!
//! Plasma runs one input method at a time. Where another is on (Fcitx, IBus,
//! the on-screen keyboard), Pebble leaves it: the writer can choose Pebble
//! instead in System Settings, under Keyboard ▸ Virtual Keyboard, which lists
//! Pebble's desktop file.

use std::path::PathBuf;

use super::startup::{exec, program};
use super::{kde, link};

const FILE: &str = "com.cabbry.Pebble.InputMethod.desktop";

/// Whether Pebble can work here: its input method is running and answering.
/// With `turn_on`, Pebble makes itself Plasma's input method first, unless another is.
pub fn ready(turn_on: bool) -> Result<bool, String> {
    if turn_on && !link::linked() {
        install()?;
    }
    Ok(link::linked())
}

/// `~/.local/share/applications`, or under `XDG_DATA_HOME`.
fn applications() -> Option<PathBuf> {
    let data = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".local/share")))?;
    Some(data.join("applications"))
}

fn entry(program: &str) -> String {
    format!(
        "[Desktop Entry]\nType=Application\nName=Pebble\nComment=Spelling, grammar and AI rewrites at your cursor\n\
         Exec={} {}\nIcon=pebble\nNoDisplay=true\nX-KDE-Wayland-VirtualKeyboard=true\n",
        exec(program),
        kde::ARG
    )
}

fn install() -> Result<(), String> {
    let program = program()?;
    let folder = applications().ok_or("No home folder.")?;
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let file = folder.join(FILE);
    std::fs::write(&file, entry(&program.to_string_lossy())).map_err(|e| e.to_string())?;
    let now = read("InputMethod").unwrap_or_default();
    if !now.is_empty() && !now.ends_with(FILE) {
        let other = std::path::Path::new(&now).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or(now);
        return Err(format!(
            "Another input method is on ({other}), and Plasma runs one at a time. To use Pebble instead, choose \
             Pebble in System Settings, under Keyboard ▸ Virtual Keyboard."
        ));
    }
    write("VirtualKeyboardEnabled", "true", false)?;
    // Already Pebble's (one that failed, or a moved AppImage): KWin hears only of a change.
    if !now.is_empty() {
        write("InputMethod", "", true)?;
    }
    // KWin hears this and starts Pebble's input method straight away.
    write("InputMethod", &file.to_string_lossy(), true)
}

/// A key in `kwinrc`'s `[Wayland]` group, through Plasma 6's tool or Plasma 5's.
fn read(key: &str) -> Option<String> {
    ["kreadconfig6", "kreadconfig5"].iter().find_map(|tool| {
        let out =
            super::host::command(tool).args(["--file", "kwinrc", "--group", "Wayland", "--key", key]).output().ok()?;
        out.status.success().then(|| String::from_utf8_lossy(&out.stdout).trim().to_owned())
    })
}

fn write(key: &str, value: &str, notify: bool) -> Result<(), String> {
    let mut args = vec!["--file", "kwinrc", "--group", "Wayland", "--key", key];
    if notify {
        args.push("--notify");
    }
    args.push(value);
    for tool in ["kwriteconfig6", "kwriteconfig5"] {
        if let Ok(out) = super::host::command(tool).args(&args).output() {
            return if out.status.success() { Ok(()) } else { Err(String::from_utf8_lossy(&out.stderr).trim().into()) };
        }
    }
    Err("Pebble couldn't change Plasma's settings: kwriteconfig6 isn't installed.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn starts_pebbles_program_as_the_input_method() {
        assert!(entry("/usr/bin/Pebble").contains("\nExec=\"/usr/bin/Pebble\" --kde-input-method\n"));
    }
}
