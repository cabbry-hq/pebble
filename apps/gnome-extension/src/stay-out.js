// Apps Pebble stays out of on Linux, as on Windows and Mac (`stay_out.rs` and
// the browser lists beside it): browsers Pebble's browser extension works in
// (GNOME Web isn't one); terminals and code editors, whose text isn't prose;
// password managers; and remote desktops, whose keys belong to another computer.
// Matched by desktop file id, Flatpak or Snap id, or window class, in lower case.
// Pebble's KDE side reads these lists from this file too (`linux/kde/stay_out.rs`).

const BROWSERS = [
  "google-chrome",
  "google-chrome-beta",
  "google-chrome-unstable",
  "com.google.chrome",
  "chromium",
  "chromium-browser",
  "chromium_chromium",
  "org.chromium.chromium",
  "firefox",
  "firefox_firefox",
  "firefox-esr",
  "firefox-developer-edition",
  "org.mozilla.firefox",
  "microsoft-edge",
  "microsoft-edge-beta",
  "microsoft-edge-dev",
  "com.microsoft.edge",
  "brave-browser",
  "brave_brave",
  "com.brave.browser",
  "vivaldi-stable",
  "com.vivaldi.vivaldi",
  "opera",
  "opera_opera",
  "com.opera.opera",
  "zen",
  "app.zen_browser.zen",
  "librewolf",
  "io.gitlab.librewolf-community",
  "waterfox",
  "mullvad-browser",
  "thorium-browser",
  "yandex-browser",
];

const TERMINALS = [
  "org.gnome.terminal",
  "gnome-terminal-server",
  "org.gnome.ptyxis",
  "org.gnome.console",
  "kgx",
  "org.kde.konsole",
  "konsole",
  "org.kde.yakuake",
  "yakuake",
  "kitty",
  "alacritty",
  "org.alacritty.alacritty",
  "org.wezfurlong.wezterm",
  "com.mitchellh.ghostty",
  "com.raggesilver.blackbox",
  "com.gexperts.tilix",
  "tilix",
  "terminator",
  "xterm",
  "foot",
  "dev.warp.warp",
  "warp",
  "tabby",
  "termius-app",
];

const CODE_EDITORS = [
  "code",
  "code-insiders",
  "code-url-handler",
  "com.visualstudio.code",
  "com.microsoft.vscode",
  "code_code",
  "code-oss",
  "com.visualstudio.code-oss",
  "codium",
  "vscodium",
  "com.vscodium.codium",
  "cursor",
  "windsurf",
  "dev.zed.zed",
  "zed",
  "sublime_text",
  "com.sublimetext.three",
  "org.gnome.builder",
  "org.kde.kdevelop",
];

const PASSWORD_MANAGERS = [
  "1password",
  "com.onepassword.onepassword",
  "proton-pass",
  "proton pass",
  "me.proton.pass",
  "bitwarden",
  "com.bitwarden.desktop",
  "keepassxc",
  "org.keepassxc.keepassxc",
  "org.gnome.world.secrets",
  "org.gnome.seahorse.application",
  "org.kde.kwalletmanager",
  "org.kde.kwalletmanager5",
  "enpass",
  "nordpass",
  "keeper",
];

const REMOTE_DESKTOPS = [
  "org.remmina.remmina",
  "org.gnome.connections",
  "org.kde.krdc",
  "rustdesk",
  "anydesk",
  "teamviewer",
];

const WHAT = new Map([
  ...BROWSERS.map((id) => [id, "a browser"]),
  ...TERMINALS.map((id) => [id, "a terminal"]),
  ...CODE_EDITORS.map((id) => [id, "a code editor"]),
  ...PASSWORD_MANAGERS.map((id) => [id, "a password manager"]),
  ...REMOTE_DESKTOPS.map((id) => [id, "a remote desktop"]),
]);

/** Families of apps that share a prefix. */
const PREFIXES = [
  ["jetbrains-", "a code editor"],
  ["com.jetbrains.", "a code editor"],
];

/**
 * Why Pebble stays out of an app known by any of `names` (its desktop file id,
 * sandbox id, window class), if it does.
 * @param {Array<string | null | undefined>} names
 * @returns {string | null}
 */
export function stayOut(names) {
  for (const name of names) {
    if (!name) continue;
    const id = name.toLowerCase().replace(/\.desktop$/, "");
    const what = WHAT.get(id) ?? PREFIXES.find(([prefix]) => id.startsWith(prefix))?.[1];
    if (what) return what;
  }
  return null;
}
