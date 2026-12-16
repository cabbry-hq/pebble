//! Electron apps (Slack, Discord, Obsidian, T3 Code) on Linux show other apps
//! their text only when started with Chromium's accessibility switch; nothing
//! turns it on while they run (the Mac asks each app, `AXManualAccessibility`,
//! and Windows apps answer when asked). Pebble puts the switch in the app's
//! launcher, and in its sign-in entry if it has one, from the next start on.
//!
//! The writer's own launcher gets the switch in place (`added`); an app's
//! system one gets a copy in the writer's folder, which wins over it
//! (`copied`). Turned off, Pebble takes back what it put there and no more. A
//! copy follows its source as the app updates, and goes when the app does.

mod files;
mod find;
mod launcher;

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;

use find::Entry;
use launcher::{MARK, SOURCE};

/// One reader or writer of the launchers at a time: Settings and the start-up
/// check can both reach them.
static LAUNCHERS: Mutex<()> = Mutex::new(());

fn lock() -> std::sync::MutexGuard<'static, ()> {
    LAUNCHERS.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

#[derive(Serialize)]
pub struct App {
    /// The launcher's file name, which the desktop knows the app by.
    pub id: String,
    pub name: String,
    /// Started with the switch from now on.
    pub on: bool,
    /// Running now the other way: it takes effect once the app is quit and started again.
    pub restart: bool,
}

/// The Electron apps with a launcher, Pebble's copies brought up to date first.
pub fn list() -> Vec<App> {
    let _held = lock();
    refresh_copies();
    let running = find::running();
    let mut apps: Vec<App> = find::entries()
        .into_iter()
        .filter(shown)
        .filter_map(|e| {
            let state = find::electron(&e, &running);
            if state.is_none() && launcher::field(&e.text, MARK).is_none() {
                return None;
            }
            let on = launcher::on(&e.text);
            Some(App {
                name: launcher::field(&e.text, "Name").unwrap_or(&e.id).to_owned(),
                restart: state.flatten().is_some_and(|flag| flag != on),
                on,
                id: e.id,
            })
        })
        .collect();
    apps.sort_by_key(|a| a.name.to_lowercase());
    apps
}

/// A launcher in the menus, for an app Pebble works in, that runs its `Exec`.
fn shown(e: &Entry) -> bool {
    let yes = |key| launcher::field(&e.text, key).is_some_and(|v| v.eq_ignore_ascii_case("true"));
    let id = e.id.trim_end_matches(".desktop");
    let class = launcher::field(&e.text, "StartupWMClass").unwrap_or_default();
    let program = launcher::field(&e.text, "Exec").and_then(launcher::program).unwrap_or_default();
    let program = program.rsplit('/').next().unwrap_or_default();
    launcher::field(&e.text, "Type").is_none_or(|t| t == "Application")
        && !yes("NoDisplay")
        && !yes("Hidden")
        // Started over D-Bus, the app never reads `Exec`, so the switch can't go in.
        && !yes("DBusActivatable")
        && super::kde::stay_out::stay_out([id, class, program]).is_none()
}

/// Start app `id` with the switch from now on, or without it, and remember
/// the choice so Pebble can put the switch back if the app takes it out.
pub fn set(id: &str, on: bool) -> Result<(), String> {
    let _held = lock();
    let done = apply(id, on);
    if done.is_ok() {
        files::choose(id, on)?;
    }
    if let Some(mine) = find::user_apps() {
        files::tell_menus(&mine);
    }
    done
}

/// At start: the apps the person turned on keep the switch, though an update
/// wrote their launcher afresh or they rewrote their own sign-in entry.
pub fn keep() {
    let _held = lock();
    refresh_copies();
    let installed: Vec<String> = find::entries().into_iter().map(|e| e.id).collect();
    for id in files::chosen() {
        // An app uninstalled for now keeps its place, for when it's back.
        if installed.contains(&id) {
            let _ = apply(&id, true);
        }
    }
    if let Some(mine) = find::user_apps() {
        files::tell_menus(&mine);
    }
}

fn apply(id: &str, on: bool) -> Result<(), String> {
    let entry = find::entries().into_iter().find(|e| e.id == id).ok_or("That app isn't installed any more.")?;
    let mine = find::user_apps().ok_or("No home folder.")?;
    let refused = "Pebble couldn't add the switch to that app's launcher.";
    if !entry.path.starts_with(&mine) {
        if on {
            files::write(&mine.join(&entry.id), &copy_of(&entry).ok_or(refused)?)?;
        }
    } else if launcher::field(&entry.text, MARK) == Some("copied") {
        let source = launcher::field(&entry.text, SOURCE).map(PathBuf::from);
        let source =
            source.and_then(|p| Some(Entry { text: std::fs::read_to_string(&p).ok()?, path: p, id: id.into() }));
        match (on, source) {
            (false, _) => files::remove(&entry.path)?,
            (true, Some(source)) => files::write(&entry.path, &copy_of(&source).ok_or(refused)?)?,
            (true, None) => {}
        }
    } else {
        let text = launcher::with_flag(&entry.text, on, &[(MARK, "added")]).ok_or(refused)?;
        files::write(&entry.path, &text)?;
    }
    sign_in(&entry, on)
}

/// Pebble's copy of the app's own launcher, with the switch. `TryExec` takes
/// it out of the menus once the app's program is gone, as the app's own goes.
fn copy_of(source: &Entry) -> Option<String> {
    let path = source.path.to_string_lossy();
    let mut marks = vec![(MARK, "copied"), (SOURCE, path.as_ref())];
    let program = launcher::field(&source.text, "Exec").and_then(launcher::program);
    let program = program.filter(|p| find::resolve(p).is_some());
    if launcher::field(&source.text, "TryExec").is_none()
        && let Some(program) = &program
    {
        marks.push(("TryExec", program));
    }
    launcher::with_flag(&source.text, true, &marks)
}

/// The app's sign-in entry, so it gets the switch when it starts there too:
/// the one with its launcher's name, or one that runs the same program (the
/// app's own, not a runner such as `flatpak` that starts other apps too).
fn sign_in(entry: &Entry, on: bool) -> Result<(), String> {
    let Some(dir) = find::autostart() else { return Ok(()) };
    let Ok(files) = std::fs::read_dir(&dir) else { return Ok(()) };
    let program = find::own_program(&entry.text);
    for file in files.flatten() {
        let Ok(text) = std::fs::read_to_string(file.path()) else { continue };
        let same =
            file.file_name().to_string_lossy() == entry.id || program.is_some() && find::own_program(&text) == program;
        if same && launcher::on(&text) != on {
            let changed = launcher::with_flag(&text, on, &[(MARK, "added")]);
            files::write(&file.path(), &changed.ok_or("Pebble couldn't add the switch to that app's sign-in entry.")?)?;
        }
    }
    Ok(())
}

/// Pebble's copies follow their source: rewritten when the app's launcher
/// changed with an update, made from wherever it moved, and gone with the app.
fn refresh_copies() {
    let Some(mine) = find::user_apps() else { return };
    let Ok(files) = std::fs::read_dir(&mine) else { return };
    let mut system: Option<Vec<Entry>> = None;
    for file in files.flatten() {
        let path = file.path();
        let id = file.file_name().to_string_lossy().into_owned();
        let Ok(text) = std::fs::read_to_string(&path) else { continue };
        let (Some("copied"), Some(source)) = (launcher::field(&text, MARK), launcher::field(&text, SOURCE)) else {
            continue;
        };
        let source = Path::new(source);
        let found = match std::fs::read_to_string(source) {
            Ok(theirs) => Some(Entry { id, path: source.to_path_buf(), text: theirs }),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                let all = system.get_or_insert_with(find::system_entries);
                all.iter().position(|e| e.id == id).map(|at| all.swap_remove(at))
            }
            Err(_) => continue,
        };
        match found.and_then(|source| copy_of(&source)) {
            Some(fresh) => {
                let _ = files::write(&path, &fresh);
            }
            // Gone with the app: no launcher of its own, and no program.
            None if launcher::field(&text, "Exec")
                .and_then(launcher::program)
                .and_then(|p| find::resolve(&p))
                .is_none() =>
            {
                let _ = files::remove(&path);
            }
            None => {}
        }
    }
}
