//! Apps and one-line boxes that hold no writing, which Pebble stays out of:
//! a terminal's commands, a password manager, an address or a search box. The
//! Mac and Windows readers ask here with what they know of the app and the box.

/// Apps whose text isn't prose (a terminal, an IDE) or is secret (a password
/// manager, the system asking for a password), with what each is.
const APPS: &[(&str, &str)] = &[
    ("com.apple.Terminal", "a terminal"),
    ("com.googlecode.iterm2", "a terminal"),
    ("dev.warp.Warp-Stable", "a terminal"),
    ("com.mitchellh.ghostty", "a terminal"),
    ("net.kovidgoyal.kitty", "a terminal"),
    ("org.alacritty", "a terminal"),
    ("com.github.wez.wezterm", "a terminal"),
    ("co.zeit.hyper", "a terminal"),
    ("com.apple.dt.Xcode", "a code editor"),
    ("dev.zed.Zed", "a code editor"),
    ("com.sublimetext.4", "a code editor"),
    ("com.panic.Nova", "a code editor"),
    ("com.1password.1password", "a password manager"),
    ("com.agilebits.onepassword7", "a password manager"),
    ("com.bitwarden.desktop", "a password manager"),
    ("com.lastpass.LastPass", "a password manager"),
    ("com.dashlane.Dashlane", "a password manager"),
    ("com.nordsec.nordpass", "a password manager"),
    ("com.apple.Passwords", "a password manager"),
    ("com.apple.keychainaccess", "a password manager"),
    ("com.apple.loginwindow", "the system asking for a password"),
    ("com.apple.SecurityAgent", "the system asking for a password"),
    ("com.apple.LocalAuthentication.UIAgent", "the system asking for a password"),
];

/// Families of apps that share a prefix.
const APP_PREFIXES: &[(&str, &str)] = &[("com.jetbrains.", "a code editor")];

/// Why Pebble stays out of the app with bundle identifier `id`, if it does.
pub fn app(id: &str) -> Option<&'static str> {
    APPS.iter()
        .find(|(app, _)| *app == id)
        .or_else(|| APP_PREFIXES.iter().find(|(prefix, _)| id.starts_with(prefix)))
        .map(|(_, what)| *what)
}

/// The same on Windows, by program file in lower case.
const EXES: &[(&str, &str)] = &[
    ("windowsterminal.exe", "a terminal"),
    ("wt.exe", "a terminal"),
    ("openconsole.exe", "a terminal"),
    ("conhost.exe", "a terminal"),
    ("cmd.exe", "a terminal"),
    ("powershell.exe", "a terminal"),
    ("pwsh.exe", "a terminal"),
    ("mintty.exe", "a terminal"),
    ("alacritty.exe", "a terminal"),
    ("wezterm-gui.exe", "a terminal"),
    ("putty.exe", "a terminal"),
    ("kitty.exe", "a terminal"),
    ("tabby.exe", "a terminal"),
    ("hyper.exe", "a terminal"),
    ("warp.exe", "a terminal"),
    ("termius.exe", "a terminal"),
    ("code.exe", "a code editor"),
    ("code - insiders.exe", "a code editor"),
    ("cursor.exe", "a code editor"),
    ("windsurf.exe", "a code editor"),
    ("zed.exe", "a code editor"),
    ("devenv.exe", "a code editor"),
    ("sublime_text.exe", "a code editor"),
    ("ssms.exe", "a code editor"),
    ("studio64.exe", "a code editor"),
    ("1password.exe", "a password manager"),
    ("bitwarden.exe", "a password manager"),
    ("keepass.exe", "a password manager"),
    ("keepassxc.exe", "a password manager"),
    ("nordpass.exe", "a password manager"),
    ("keeperpasswordmanager.exe", "a password manager"),
    ("dashlane.exe", "a password manager"),
    ("enpass.exe", "a password manager"),
    ("roboform.exe", "a password manager"),
    ("mstsc.exe", "a remote desktop"),
    ("msrdc.exe", "a remote desktop"),
    ("vmconnect.exe", "a remote desktop"),
    ("anydesk.exe", "a remote desktop"),
    ("teamviewer.exe", "a remote desktop"),
    ("remotedesktopmanager.exe", "a remote desktop"),
    ("lockapp.exe", "the lock screen"),
    ("logonui.exe", "the system asking for a password"),
    ("consent.exe", "the system asking for a password"),
    ("credentialuibroker.exe", "the system asking for a password"),
];

/// JetBrains IDEs on Windows: `idea64.exe`, `rider64.exe`, `pycharm64.exe` and the rest.
const JETBRAINS: &[&str] =
    &["idea", "rider", "pycharm", "webstorm", "clion", "goland", "phpstorm", "rubymine", "datagrip", "fleet"];

/// Why Pebble stays out of the Windows app whose program file is `exe` (in lower case), if it does.
pub fn exe(exe: &str) -> Option<&'static str> {
    if let Some((_, what)) = EXES.iter().find(|(name, _)| *name == exe) {
        return Some(what);
    }
    let stem = exe.strip_suffix(".exe")?.trim_end_matches("64");
    JETBRAINS.contains(&stem).then_some("a code editor")
}

/// A one-line box's whole label when it names a mail's recipients ("To", "Cc").
const RECIPIENTS: &[&str] = &["to", "cc", "bcc", "from"];

/// Words in a one-line box's label that say it holds no writing: searches,
/// addresses, names, numbers, codes and secrets, which spelling help only gets in the way of.
const WORDS: &[&str] = &[
    "search",
    "find",
    "filter",
    "url",
    "email",
    "username",
    "login",
    "password",
    "passcode",
    "pin",
    "otp",
    "code",
    "phone",
    "mobile",
    "tel",
    "zip",
    "postcode",
    "address",
    "account",
    "card",
    "cvv",
    "cvc",
    "iban",
    "ssn",
    "captcha",
    "token",
    "secret",
    "key",
    "name",
    "firstname",
    "lastname",
    "surname",
    "filename",
    "date",
    "birthday",
    "dob",
    "age",
    "number",
    "amount",
    "price",
    "quantity",
    "city",
    "country",
];

/// Two-word labels that mean the same (after "e-mail" or "logIn" is split into words).
const PAIRS: &[[&str; 2]] = &[["e", "mail"], ["log", "in"], ["sign", "in"], ["sign", "up"], ["user", "id"]];

/// Why Pebble stays out of a one-line box whose labels (its title, placeholder,
/// description, identifiers) are `labels`, if it does: the word that gave it away.
pub fn field<'a>(labels: impl IntoIterator<Item = &'a str>) -> Option<String> {
    for label in labels {
        if label.contains('@') && label.split_whitespace().any(looks_like_email) {
            return Some("an email address".into());
        }
        let words = split_words(label);
        if words.len() == 1 && RECIPIENTS.contains(&words[0].as_str()) {
            return Some(words[0].clone());
        }
        if let Some(word) = words.iter().find(|w| WORDS.contains(&w.as_str())) {
            return Some(word.clone());
        }
        if let Some(pair) = words.windows(2).find(|w| PAIRS.iter().any(|p| p[0] == w[0] && p[1] == w[1])) {
            return Some(pair.join(" "));
        }
    }
    None
}

fn looks_like_email(token: &str) -> bool {
    let Some((user, host)) = token.split_once('@') else { return false };
    !user.is_empty() && host.split('.').filter(|part| !part.is_empty()).count() >= 2
}

/// A label's words in lower case, split at anything not a letter or digit and
/// where camelCase turns ("searchField" → "search", "field").
fn split_words(label: &str) -> Vec<String> {
    let mut words = Vec::new();
    let mut word = String::new();
    let mut lower_before = false;
    for c in label.chars() {
        if !c.is_alphanumeric() {
            lower_before = false;
            if !word.is_empty() {
                words.push(std::mem::take(&mut word));
            }
            continue;
        }
        if c.is_uppercase() && lower_before && !word.is_empty() {
            words.push(std::mem::take(&mut word));
        }
        lower_before = c.is_lowercase() || c.is_ascii_digit();
        word.extend(c.to_lowercase());
    }
    if !word.is_empty() {
        words.push(word);
    }
    words
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stays_out_of_terminals_and_password_managers() {
        assert_eq!(app("com.apple.Terminal"), Some("a terminal"));
        assert_eq!(app("com.jetbrains.intellij"), Some("a code editor"));
        assert_eq!(app("com.bitwarden.desktop"), Some("a password manager"));
        assert_eq!(app("com.apple.TextEdit"), None);
        assert_eq!(app("com.tinyspeck.slackmacgap"), None);
        assert_eq!(exe("windowsterminal.exe"), Some("a terminal"));
        assert_eq!(exe("rider64.exe"), Some("a code editor"));
        assert_eq!(exe("keepassxc.exe"), Some("a password manager"));
        assert_eq!(exe("notepad.exe"), None);
        assert_eq!(exe("slack.exe"), None);
        assert_eq!(exe("winword.exe"), None);
    }

    #[test]
    fn stays_out_of_fields_that_hold_no_writing() {
        assert_eq!(field(["To"]), Some("to".into()));
        assert_eq!(field(["", "Search"]), Some("search".into()));
        assert_eq!(field(["searchField"]), Some("search".into()));
        assert_eq!(field(["E-mail address"]), Some("address".into()));
        assert_eq!(field(["Your e-mail"]), Some("e mail".into()));
        assert_eq!(field(["Log in"]), Some("log in".into()));
        assert_eq!(field(["First name"]), Some("name".into()));
        assert_eq!(field(["Reply to sam@example.com"]), Some("an email address".into()));
    }

    #[test]
    fn works_in_fields_for_writing() {
        assert_eq!(field(["Subject"]), None);
        assert_eq!(field(["Title", "Add a title"]), None);
        assert_eq!(field(["Message #general", "Jot something down"]), None);
        assert_eq!(field(["Reply to the thread"]), None);
        assert_eq!(field(["Keywords"]), None);
        assert_eq!(field([]), None);
    }
}
