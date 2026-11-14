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
