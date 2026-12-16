//! Which launchers start an Electron app. Its files say so: Electron ships
//! `resources/app.asar` (or `resources/app/`) and `LICENSE.electron.txt`
//! beside its program. An AppImage hides them inside itself until it runs, so
//! a running Electron app names the AppImage it came from (`APPIMAGE`).

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use super::launcher;

/// One launcher, under the id the desktop knows it by (its file name).
pub struct Entry {
    pub id: String,
    pub path: PathBuf,
    pub text: String,
}

fn home() -> Option<PathBuf> {
    std::env::var_os("HOME").map(PathBuf::from)
}

fn xdg(var: &str, fallback: &str) -> Option<PathBuf> {
    std::env::var_os(var).map(PathBuf::from).filter(|p| p.is_absolute()).or_else(|| Some(home()?.join(fallback)))
}

/// Where the writer's own launchers go, which win over the system's.
pub fn user_apps() -> Option<PathBuf> {
    Some(xdg("XDG_DATA_HOME", ".local/share")?.join("applications"))
}

/// Where the apps that start at sign-in are listed.
pub fn autostart() -> Option<PathBuf> {
    Some(xdg("XDG_CONFIG_HOME", ".config")?.join("autostart"))
}

/// Every folder of launchers, the writer's first. Run from an AppImage, the
/// environment names Pebble's own folders too: those are left out, and the
/// usual system ones are always looked in.
fn folders() -> Vec<PathBuf> {
    let appdir = std::env::var_os("APPDIR").map(PathBuf::from);
    let data = std::env::var("XDG_DATA_DIRS").unwrap_or_default();
    let mut all: Vec<PathBuf> = user_apps().into_iter().collect();
    let system = ["/usr/local/share", "/usr/share", "/var/lib/snapd/desktop"];
    for dir in data.split(':').filter(|d| !d.is_empty()).map(PathBuf::from).chain(system.map(PathBuf::from)) {
        let dir = dir.join("applications");
        if appdir.as_ref().is_some_and(|a| dir.starts_with(a)) || all.contains(&dir) {
            continue;
        }
        all.push(dir);
    }
    all
}

/// Every launcher, the first of each id: the one the desktop uses.
pub fn entries() -> Vec<Entry> {
    entries_in(folders())
}

/// The launchers the system has, under the writer's own: what a copy is made from.
pub fn system_entries() -> Vec<Entry> {
    let mine = user_apps();
    entries_in(folders().into_iter().filter(|d| Some(d) != mine.as_ref()).collect())
}

fn entries_in(dirs: Vec<PathBuf>) -> Vec<Entry> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for dir in dirs {
        let Ok(files) = std::fs::read_dir(&dir) else { continue };
        for file in files.flatten() {
            let id = file.file_name().to_string_lossy().into_owned();
            if !id.ends_with(".desktop") || !seen.insert(id.clone()) {
                continue;
            }
            let Ok(text) = std::fs::read_to_string(file.path()) else { continue };
            out.push(Entry { id, path: file.path(), text });
        }
    }
    out
}

/// Electron's own files sit in `dir`.
fn electron_dir(dir: &Path) -> bool {
    dir.join("resources/app.asar").is_file()
        || dir.join("resources/app").is_dir()
        || dir.join("LICENSE.electron.txt").is_file()
}

/// An Electron app somewhere in `root` (a Flatpak's or Snap's files), a few folders down at most.
fn electron_under(root: &Path, depth: u8) -> bool {
    if electron_dir(root) {
        return true;
    }
    let Ok(dirs) = std::fs::read_dir(root) else { return false };
    depth > 0 && dirs.flatten().any(|d| d.file_type().is_ok_and(|t| t.is_dir()) && electron_under(&d.path(), depth - 1))
}

/// `name` as a file: itself when it's a path, else the first in `PATH`.
pub fn resolve(name: &str) -> Option<PathBuf> {
    if name.contains('/') {
        return std::fs::canonicalize(name).ok();
    }
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path).map(|d| d.join(name)).find(|p| p.is_file()).and_then(|p| std::fs::canonicalize(p).ok())
}

/// The folders a launcher script runs a program from (`exec /opt/Discord/Discord "$@"`).
fn script_targets(file: &Path) -> Vec<PathBuf> {
    // A script is small and starts `#!`; a program can be hundreds of megabytes.
    if std::fs::metadata(file).map_or(true, |m| m.len() > 64 * 1024) {
        return Vec::new();
    }
    let Ok(bytes) = std::fs::read(file) else { return Vec::new() };
    if !bytes.starts_with(b"#!") {
        return Vec::new();
    }
    let text = String::from_utf8_lossy(&bytes);
    text.split(|c: char| c.is_whitespace() || c == '"' || c == '\'' || c == '=')
        .filter(|w| w.starts_with('/') && !w.starts_with("/bin/") && !w.starts_with("/usr/bin/env"))
        .filter_map(|w| Path::new(w).parent().map(Path::to_path_buf))
        .collect()
}

/// The Electron apps running now, each under its program (and the AppImage
/// it came from): whether its main process has the switch, if it's seen.
pub type Running = HashMap<PathBuf, Option<bool>>;

pub fn running() -> Running {
    let mut found = Running::new();
    let Ok(procs) = std::fs::read_dir("/proc") else { return found };
    for proc in procs.flatten() {
        if !proc.file_name().to_string_lossy().bytes().all(|b| b.is_ascii_digit()) {
            continue;
        }
        // Another person's processes can't be read, and needn't be.
        let Ok(exe) = std::fs::read_link(proc.path().join("exe")) else { continue };
        if !exe.parent().is_some_and(electron_dir) {
            continue;
        }
        let args = std::fs::read(proc.path().join("cmdline")).unwrap_or_default();
        let mut args = args.split(|b| *b == 0);
        // Chromium's helpers carry `--type=renderer` and the like; the main process none.
        let main = !args.clone().any(|a| a.starts_with(b"--type="));
        let flag = main.then(|| args.any(|a| a == launcher::FLAG.as_bytes()));
        let mut keys = vec![exe.clone()];
        if let Ok(env) = std::fs::read(proc.path().join("environ")) {
            let var = |name: &[u8]| {
                env.split(|b| *b == 0)
                    .find_map(|v| v.strip_prefix(name))
                    .map(|v| PathBuf::from(String::from_utf8_lossy(v).as_ref()))
            };
            // An AppImage's program runs from where it's mounted (`APPDIR`); a
            // process merely started by one inherits `APPIMAGE` without that.
            let inside = var(b"APPDIR=").is_some_and(|dir| exe.starts_with(dir));
            keys.extend(var(b"APPIMAGE=").filter(|_| inside).and_then(|i| std::fs::canonicalize(i).ok()));
        }
        for key in keys {
            let seen = found.entry(key).or_insert(None);
            *seen = seen.or(flag);
        }
    }
    found
}

/// The Snap a launcher starts: `/snap/bin/name`, or `snap run name`.
fn snap_of(program: &str, exec: &str) -> Option<String> {
    let bin = ["/snap/bin/", "/var/lib/snapd/snap/bin/"];
    if let Some(name) = bin.iter().find_map(|b| program.strip_prefix(b)) {
        return Some(name.split('.').next().unwrap_or(name).to_owned());
    }
    if program.rsplit('/').next() != Some("snap") {
        return None;
    }
    let words = launcher::words(exec);
    let mut rest = words.iter().skip_while(|w| *w != "run").skip(1).skip_while(|w| w.starts_with('-'));
    rest.next().map(|w| w.split('.').next().unwrap_or(w).to_owned())
}

/// An Electron app `entry` starts: `Some` with whether its main process now
/// runs with the switch (`None` when it isn't running or can't be told).
pub fn electron(entry: &Entry, running: &Running) -> Option<Option<bool>> {
    let exec = launcher::field(&entry.text, "Exec")?;
    if launcher::through_shell(exec) {
        return None;
    }
    let program = launcher::program(exec)?;
    let name = program.rsplit('/').next().unwrap_or(&program);
    // Differs from the other packages: a Flatpak's accessibility goes through
    // a proxy, a process of its own, so Pebble couldn't match the app's boxes
    // to its window even with the switch. Left out until it can.
    if name == "flatpak" || launcher::field(&entry.text, "X-Flatpak").is_some() {
        return None;
    }
    if let Some(snap) = snap_of(&program, exec) {
        let roots = ["/snap", "/var/lib/snapd/snap"];
        return roots.iter().any(|r| electron_under(&Path::new(r).join(&snap).join("current"), 3)).then_some(None);
    }
    let file = resolve(&program)?;
    if let Some(state) = running.get(&file) {
        return Some(*state);
    }
    let dir = match file.parent().filter(|d| electron_dir(d)) {
        Some(dir) => dir.to_path_buf(),
        None => script_targets(&file).into_iter().find(|d| electron_dir(d))?,
    };
    Some(running.iter().find(|(exe, _)| exe.parent() == Some(dir.as_path())).and_then(|(_, state)| *state))
}

/// The program a launcher runs, as a file, when it's a particular app's: not
/// a runner many apps share (`flatpak`, `env`, `python3`, a bare `electron`).
pub fn own_program(text: &str) -> Option<PathBuf> {
    let program = launcher::program(launcher::field(text, "Exec")?)?;
    let file = resolve(&program)?;
    let name = file.file_name()?.to_string_lossy().to_lowercase();
    let shared = ["flatpak", "snap", "env", "sh", "bash", "dash", "zsh", "node", "gjs", "xdg-open"];
    let families = ["python", "electron", "java", "ruby", "perl"];
    (!shared.contains(&name.as_str()) && !families.iter().any(|f| name.starts_with(f))).then_some(file)
}
