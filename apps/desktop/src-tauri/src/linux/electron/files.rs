//! The files Pebble keeps for Electron apps: launchers written whole, and the
//! apps the person turned on, so Pebble can put the switch back when an app's
//! update or its own settings write its launcher afresh.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};

/// A launcher changed since the menus last heard.
static CHANGED: AtomicBool = AtomicBool::new(false);

/// Writes `text` to the launcher at `path`, whole or not at all: the menus
/// read launchers as they change. Through a link to a file of the writer's,
/// that file; its permissions stay as they were.
pub fn write(path: &Path, text: &str) -> Result<(), String> {
    if std::fs::read_to_string(path).is_ok_and(|now| now == text) {
        return Ok(());
    }
    let target = through_link(path)?;
    let dir = target.parent().ok_or("No folder for that launcher.")?;
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    static NEXT: AtomicU32 = AtomicU32::new(0);
    let name = target.file_name().unwrap_or_default().to_string_lossy();
    let part = dir.join(format!(".{name}.{}-{}.pebble-part", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
    let written = (|| {
        let mut file = std::fs::File::create(&part)?;
        file.write_all(text.as_bytes())?;
        if let Ok(was) = std::fs::metadata(&target) {
            file.set_permissions(was.permissions())?;
        }
        file.sync_all()?;
        std::fs::rename(&part, &target)
    })();
    if written.is_err() {
        let _ = std::fs::remove_file(&part);
    }
    written.map_err(|e| e.to_string())?;
    CHANGED.store(true, Ordering::Relaxed);
    Ok(())
}

/// The file a launcher really is. A link into the writer's home is followed;
/// one elsewhere (into the system's files) isn't Pebble's to change.
fn through_link(path: &Path) -> Result<PathBuf, String> {
    if !std::fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink()) {
        return Ok(path.to_path_buf());
    }
    let target = std::fs::canonicalize(path).map_err(|_| "That launcher links to a file that isn't there.")?;
    let home = std::env::var_os("HOME").map(PathBuf::from).ok_or("No home folder.")?;
    if target.starts_with(&home) {
        Ok(target)
    } else {
        Err("That launcher links to a file of the system's, which Pebble can't change.".into())
    }
}

pub fn remove(path: &Path) -> Result<(), String> {
    match std::fs::remove_file(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        Err(_) => Ok(()),
        Ok(()) => {
            CHANGED.store(true, Ordering::Relaxed);
            Ok(())
        }
    }
}

/// Tells the menus their launchers changed, where they keep a cache of them
/// (KDE's, and the MIME list), when any did.
pub fn tell_menus(apps: &Path) {
    if !CHANGED.swap(false, Ordering::Relaxed) {
        return;
    }
    let apps = apps.to_path_buf();
    let kde = std::env::var("XDG_CURRENT_DESKTOP").is_ok_and(|d| d.to_uppercase().contains("KDE"));
    std::thread::spawn(move || {
        let run = |program: &str, args: &[&std::ffi::OsStr]| {
            let _ = std::process::Command::new(program).args(args).output();
        };
        run("update-desktop-database", &[apps.as_os_str()]);
        if kde {
            run("kbuildsycoca6", &[]);
        }
    });
}

fn choices_file() -> Option<PathBuf> {
    let config = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| Some(PathBuf::from(std::env::var_os("HOME")?).join(".config")))?;
    Some(config.join("com.cabbry.pebble/electron-apps"))
}

/// The launchers of the apps the person turned on, one id a line.
pub fn chosen() -> Vec<String> {
    let Some(file) = choices_file() else { return Vec::new() };
    let text = std::fs::read_to_string(file).unwrap_or_default();
    text.lines().map(str::trim).filter(|l| !l.is_empty()).map(str::to_owned).collect()
}

pub fn choose(id: &str, on: bool) -> Result<(), String> {
    let file = choices_file().ok_or("No home folder.")?;
    let mut ids: Vec<String> = chosen().into_iter().filter(|i| i != id).collect();
    if on {
        ids.push(id.to_owned());
    }
    std::fs::create_dir_all(file.parent().ok_or("No config folder.")?).map_err(|e| e.to_string())?;
    let text: String = ids.iter().map(|i| format!("{i}\n")).collect();
    std::fs::write(file, text).map_err(|e| e.to_string())
}
