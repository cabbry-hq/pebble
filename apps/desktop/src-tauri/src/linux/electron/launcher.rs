//! A launcher (`.desktop` file) with and without the switch that makes an
//! Electron app show other apps its text. Only text in, text out: `mod.rs`
//! reads and writes the files.

/// Chromium builds its accessibility tree for the page only when started with
/// it: on Linux nothing turns it on while the app runs.
pub const FLAG: &str = "--force-renderer-accessibility";
/// Set in a launcher Pebble changed: `added` where it put the switch in the
/// writer's own file, `copied` where the file is Pebble's copy of the app's.
pub const MARK: &str = "X-Pebble-Electron";
/// In a copy, the app's own launcher it was made from, to follow its updates.
pub const SOURCE: &str = "X-Pebble-Electron-Source";

/// A line's key and value, `Key=value` or `Key = value`.
fn entry(line: &str) -> Option<(&str, &str)> {
    let (k, v) = line.split_once('=')?;
    Some((k.trim(), v.trim()))
}

/// `key`'s value in the file's `[Desktop Entry]` group.
pub fn field<'a>(file: &'a str, key: &str) -> Option<&'a str> {
    let mut main = false;
    for line in file.lines() {
        let line = line.trim();
        if line.starts_with('[') {
            main = line == "[Desktop Entry]";
        } else if main
            && let Some((k, v)) = entry(line)
            && k == key
        {
            return Some(v);
        }
    }
    None
}

/// Each word of an `Exec` line with the byte just past it; quotes and
/// backslash escapes taken off, a quoted word keeping its spaces.
fn spans(exec: &str) -> Vec<(String, usize)> {
    let mut out = Vec::new();
    let mut word = String::new();
    let (mut quoted, mut escaped, mut any) = (false, false, false);
    for (i, c) in exec.char_indices() {
        if escaped {
            word.push(c);
            escaped = false;
        } else if c == '\\' {
            escaped = true;
            any = true;
        } else if c == '"' {
            quoted = !quoted;
            any = true;
        } else if c.is_whitespace() && !quoted {
            if any {
                out.push((std::mem::take(&mut word), i));
            }
            any = false;
        } else {
            word.push(c);
            any = true;
        }
    }
    if any {
        out.push((word, exec.len()));
    }
    out
}

/// Which word is the program, past `env` and its options and `NAME=value`s.
fn program_at(words: &[(String, usize)]) -> Option<usize> {
    let mut i = 0;
    if words.first().is_some_and(|(w, _)| w == "env" || w.ends_with("/env")) {
        i = 1;
        while let Some((w, _)) = words.get(i) {
            if w == "-u" || w == "--unset" {
                i += 2;
            } else if w.starts_with('-') || (w.contains('=') && !w.starts_with('/')) {
                i += 1;
            } else {
                break;
            }
        }
    }
    (i < words.len()).then_some(i)
}

/// The words of an `Exec` line, quotes and escapes taken off.
pub fn words(exec: &str) -> Vec<String> {
    spans(exec).into_iter().map(|(w, _)| w).collect()
}

/// The program an `Exec` line runs.
pub fn program(exec: &str) -> Option<String> {
    let words = spans(exec);
    Some(words.get(program_at(&words)?)?.0.clone())
}

/// A shell runs it (`sh -c "…"`): the switch can't be put in safely.
pub fn through_shell(exec: &str) -> bool {
    let Some(program) = program(exec) else { return true };
    let name = program.rsplit('/').next().unwrap_or(&program);
    matches!(name, "sh" | "bash" | "dash" | "zsh" | "fish")
}

/// The line with the switch, straight after the program (after the app's id
/// where `flatpak run` or `snap run` starts it): before `--`, a `--uri`'s
/// value or the codes for what the desktop passes in (`%U`).
fn add(exec: &str) -> Option<String> {
    let words = spans(exec);
    if words.iter().any(|(w, _)| w == FLAG) {
        return Some(exec.to_owned());
    }
    let mut at = program_at(&words)?;
    let name = words[at].0.rsplit('/').next().unwrap_or_default();
    if matches!(name, "flatpak" | "snap") && words.get(at + 1).is_some_and(|(w, _)| w == "run") {
        at += 2;
        while words.get(at).is_some_and(|(w, _)| w.starts_with('-')) {
            at += 1;
        }
    }
    let end = words.get(at)?.1;
    Some(format!("{} {FLAG}{}", &exec[..end], &exec[end..]))
}

fn remove(exec: &str) -> String {
    let words = spans(exec);
    let Some((_, end)) = words.iter().find(|(w, _)| w == FLAG) else { return exec.to_owned() };
    let start = end - FLAG.len();
    // The switch and the space before it.
    let from = exec[..start].trim_end().len();
    format!("{}{}", &exec[..from], &exec[*end..])
}

/// Whether the app's main `Exec` starts it with the switch.
pub fn on(file: &str) -> bool {
    field(file, "Exec").is_some_and(|exec| spans(exec).iter().any(|(w, _)| w == FLAG))
}

/// The file with the switch in its `Exec` (and its actions', where they run
/// the same program) and `marks` set at the top of `[Desktop Entry]`, or with
/// both taken out. None when the switch can't be put in.
pub fn with_flag(file: &str, on: bool, marks: &[(&str, &str)]) -> Option<String> {
    let main = field(file, "Exec").and_then(program);
    let mut out = Vec::new();
    for line in file.lines() {
        let trimmed = line.trim();
        if let Some((key, value)) = entry(trimmed) {
            if key == MARK || key == SOURCE {
                continue; // Pebble's own marks are written afresh below.
            }
            if key == "Exec" {
                let same = program(value) == main;
                let exec = if !same {
                    value.to_owned()
                } else if on {
                    add(value)?
                } else {
                    remove(value)
                };
                out.push(format!("Exec={exec}"));
                continue;
            }
        }
        out.push(line.to_owned());
        if on && trimmed == "[Desktop Entry]" {
            out.extend(marks.iter().map(|(k, v)| format!("{k}={v}")));
        }
    }
    let mut text = out.join("\n");
    text.push('\n');
    Some(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SLACK: &str = "[Desktop Entry]\nName=Slack\nExec=/usr/bin/slack %U\nType=Application\n\n[Desktop Action new]\nExec=/usr/bin/slack --new\n\n[Desktop Action help]\nExec=xdg-open https://slack.com/help\n";

    #[test]
    fn puts_the_switch_after_the_program() {
        let file = with_flag(SLACK, true, &[(MARK, "copied")]).unwrap();
        assert!(file.contains(&format!("Exec=/usr/bin/slack {FLAG} %U")));
        assert!(file.contains(&format!("Exec=/usr/bin/slack {FLAG} --new")));
        // An action running another program is left as it is.
        assert!(file.contains("Exec=xdg-open https://slack.com/help"));
        assert!(file.starts_with("[Desktop Entry]\nX-Pebble-Electron=copied\nName=Slack"));
        assert!(on(&file));
    }

    #[test]
    fn takes_back_exactly_what_it_put_in() {
        let file = with_flag(SLACK, true, &[(MARK, "added")]).unwrap();
        assert_eq!(with_flag(&file, true, &[(MARK, "added")]).unwrap(), file, "twice is once");
        assert_eq!(with_flag(&file, false, &[]).unwrap(), SLACK);
    }

    #[test]
    fn before_what_the_program_is_handed() {
        assert_eq!(add("x -- %U").unwrap(), format!("x {FLAG} -- %U"));
        assert_eq!(add("x --uri %u").unwrap(), format!("x {FLAG} --uri %u"));
        assert_eq!(add("x \"a \\\" %U b\"").unwrap(), format!("x {FLAG} \"a \\\" %U b\""));
        let image = "\"/home/me/T3 Code.AppImage\" %U";
        assert_eq!(add(image).unwrap(), format!("\"/home/me/T3 Code.AppImage\" {FLAG} %U"));
        let env = "env -u X GDK_BACKEND=x11 /opt/a/a %U";
        assert_eq!(add(env).unwrap(), format!("env -u X GDK_BACKEND=x11 /opt/a/a {FLAG} %U"));
        let snap = "/usr/bin/snap run --command=sh telegram-desktop -- %u";
        assert_eq!(add(snap).unwrap(), format!("/usr/bin/snap run --command=sh telegram-desktop {FLAG} -- %u"));
    }

    #[test]
    fn reads_spaces_around_the_equals() {
        let file = "[Desktop Entry] \nName = A\nExec = /opt/a/a %U\n";
        let on_now = with_flag(file, true, &[(MARK, "added")]).unwrap();
        assert!(on_now.contains(&format!("Exec=/opt/a/a {FLAG} %U")));
        assert!(on_now.contains("X-Pebble-Electron=added"));
        assert!(on(&on_now));
    }

    #[test]
    fn reads_the_program_past_quotes_and_env() {
        let image = "\"/home/me/Apps/T3 Code.AppImage\" %U";
        assert_eq!(program(image).as_deref(), Some("/home/me/Apps/T3 Code.AppImage"));
        assert_eq!(program("env -u A --unset B C=1 /opt/app/app %U").as_deref(), Some("/opt/app/app"));
        assert!(through_shell("sh -c \"cd /opt/x && ./x\""));
        assert!(!through_shell("/opt/x/x"));
    }

    #[test]
    fn reads_only_the_main_group() {
        assert_eq!(field(SLACK, "Exec"), Some("/usr/bin/slack %U"));
        assert_eq!(field("[Desktop Action a]\nName=A\n", "Name"), None);
    }
}
