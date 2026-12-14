//! The settings file, kept safe from a crash mid-save. The store plugin
//! writes `settings.json` in place, so a crash (or the power going) while it
//! writes leaves it empty or cut short, and with it the licence and the
//! sign-ins. So each save first writes the same settings whole to
//! `settings.json.bak`, through a temporary file renamed over it (a rename
//! replaces a file at once); and a `settings.json` that doesn't read is read
//! from that copy instead.

use std::collections::HashMap;
use std::error::Error;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use serde_json::Value;

type Settings = HashMap<String, Value>;
type Failure = Box<dyn Error + Send + Sync>;

/// The copy beside the settings file, once the app knows its data folder.
static BACKUP: OnceLock<PathBuf> = OnceLock::new();

/// Where the copy goes: beside `settings` (the file in the app's data folder).
pub fn keep_beside(settings: &Path) {
    let _ = BACKUP.set(settings.with_extension("json.bak"));
}

/// Write `bytes` to `path` whole or not at all: a temporary file beside it, flushed, then renamed over it.
fn write_whole(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let temp = path.with_extension("tmp");
    let mut file = std::fs::File::create(&temp)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    drop(file);
    std::fs::rename(&temp, path)
}

/// The plugin's serializer: the settings as JSON, after they're safe in the copy.
pub fn serialize(settings: &Settings) -> Result<Vec<u8>, Failure> {
    let bytes = serde_json::to_vec_pretty(settings)?;
    if let Some(backup) = BACKUP.get() {
        // Without a copy the save still goes ahead: the file is no worse off than before.
        if let Err(e) = write_whole(backup, &bytes) {
            eprintln!("Pebble: the settings' copy wasn't saved: {e}");
        }
    }
    Ok(bytes)
}

/// The plugin's deserializer: the settings file, or the copy when the file doesn't read.
pub fn deserialize(bytes: &[u8]) -> Result<Settings, Failure> {
    read_or_copy(bytes, BACKUP.get().map(PathBuf::as_path))
}

fn read_or_copy(bytes: &[u8], backup: Option<&Path>) -> Result<Settings, Failure> {
    let error = match serde_json::from_slice(bytes) {
        Ok(settings) => return Ok(settings),
        Err(e) => e,
    };
    let copy = backup.and_then(|path| std::fs::read(path).ok());
    match copy.as_deref().map(serde_json::from_slice::<Settings>) {
        Some(Ok(settings)) => {
            eprintln!("Pebble: the settings file didn't read ({error}); its copy did");
            Ok(settings)
        }
        // Neither reads: start afresh rather than with no settings at all.
        _ if bytes.iter().all(u8::is_ascii_whitespace) => Ok(Settings::new()),
        _ => Err(error.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("pebble-settings-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_file_cut_short_reads_from_its_copy() {
        let backup = folder("cut").join("settings.json.bak");
        let settings = Settings::from([("license".into(), serde_json::json!({ "paid": true, "key": "K" }))]);
        write_whole(&backup, &serde_json::to_vec_pretty(&settings).unwrap()).unwrap();
        for broken in [&b""[..], b"{\n  \"license\": {\n    \"pa"] {
            assert_eq!(read_or_copy(broken, Some(&backup)).unwrap(), settings);
        }
    }

    #[test]
    fn a_good_file_is_read_as_it_is() {
        let backup = folder("good").join("settings.json.bak");
        std::fs::write(&backup, b"{\"old\": 1}").unwrap();
        let got = read_or_copy(b"{\"new\": 2}", Some(&backup)).unwrap();
        assert_eq!(got, Settings::from([("new".into(), serde_json::json!(2))]));
    }

    #[test]
    fn an_empty_file_with_no_copy_starts_afresh() {
        assert!(read_or_copy(b"", None).unwrap().is_empty());
        assert!(read_or_copy(b"{\"cut", None).is_err());
    }

    #[test]
    fn writing_whole_leaves_no_temporary_file() {
        let dir = folder("whole");
        let path = dir.join("settings.json.bak");
        write_whole(&path, b"{}").unwrap();
        write_whole(&path, b"{\"a\": 1}").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"{\"a\": 1}");
        assert!(!dir.join("settings.json.tmp").exists());
    }
}
