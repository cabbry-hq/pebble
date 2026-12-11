# Pebble for desktop

The plan agreed on 2026-11-12 for a Windows (then macOS) app beside the Chrome extension. Each milestone ends verified, reviewed and committed.

## Shape

- **Rust** (`apps/desktop/src-tauri`) does what only the OS can: the keyboard hook, reading the focused field and its caret through UI Automation, writing text back, the always-on-top Island window that never takes focus, the tray, the settings file and the ChatGPT sign-in on `localhost:1455`.
- **React** draws everything, from `packages/app`, the code the extension and the desktop share. That code reaches the platform only through a **host** (`packages/app/src/lib/host.ts`): storage, requests, the rewrite stream, opening links. The extension implements it with `chrome.*`, the desktop with Tauri.
- **The word engine, Harper and the AI calls stay in TypeScript**, running in the one long-lived Island webview. AI requests go through Tauri's HTTP plugin (no CORS). Rust is only the OS layer.

```text
apps/extension/   WXT: entrypoints, the chrome host, Chrome sync, the popup
apps/desktop/     Tauri v2: the desktop host, Island window, settings window, tray
packages/app/     Island, settings pages, onboarding, word engine, AI, license, storage items
```

The agreed sketch split `packages/app` into island, settings, onboarding and core packages. Their imports form one web (storage types come from marks, messages from sync, keys from the ui components), so they stay one package, with those folders inside it, until a cut falls out cleanly.

## Decisions

|              |                                                                                                                                                                                           |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Platform     | Windows first; macOS later, behind the same Rust interface (`focused_field`, `caret_rect`, `replace_range`)                                                                               |
| v1 features  | Candidates, Rewrites with the Composer, Snippets, Marks. No Tips. Marks were added on 2026-11-13, once a study of how Grammarly draws in other apps showed an overlay can follow the text |
| Browsers     | The desktop app stays out of every browser; the extension covers the web                                                                                                                  |
| Settings     | One JSON file owned by Rust; each window hears changes. Same keys as the extension's backup, so a backup imports across                                                                   |
| Keys         | As in the extension. Alt holds and taps go through a mask key (`vkE8`) so Windows doesn't open the menu bar; Tab and digits are swallowed only while the Island offers something          |
| Writing back | Select the word or range through UI Automation, paste, restore the clipboard; typing as the fallback                                                                                      |
| Tray         | A native menu: Pebble on, Pause for 1 hour, Off in this app, Style ▸, Settings…, Pebble Pro, Quit                                                                                         |
| Apps         | Known by their program file (`slack.exe`), shown by its friendly name. Never in password fields                                                                                           |
| Pro          | One Polar key for both                                                                                                                                                                    |
| Sync         | Backup file export and import only                                                                                                                                                        |
| Ships as     | NSIS installer from cabbry.com, updating from GitHub Releases, starting at login; signed before any public link                                                                           |
| Builds       | The Windows VM day to day; GitHub Actions `windows-latest` on `desktop-v*` tags for releases                                                                                              |
| Must work in | Notepad, Word, new Outlook, Teams, Slack, Discord                                                                                                                                         |

## Milestones

1. **The host seam, inside the extension.** Shared code moves to `packages/app` and reaches Chrome only through the host; the extension behaves exactly as before (`pnpm check`, e2e).
2. **Windows proof.** A Tauri app reads the focused field and caret in Notepad and Word, shows the Candidates view at the caret from the keyboard hook, and Tab then a digit writes the word back. Done in Notepad on the VM (2026-11-12); the VM has no Office, so Word waits for milestone 5. A Candidate is written back by typing it over the selected word; pasting with the clipboard restored comes with Rewrites, where the text is long.
3. **The desktop host.** Settings file and events, the engine in the webview, Rewrites through the HTTP plugin, ChatGPT sign-in, license, Snippets. Done in Notepad on the VM with a stand-in model (2026-11-12): a hold rewrites the selection or the whole box, a tap opens the Composer, Snippets paste and the clipboard comes back. Still to see: a real model through the HTTP plugin (the plugin sends `Origin: http://tauri.localhost`), and the ChatGPT sign-in, which starts from the settings window. Differences from the extension for now: Candidates never pre-select the first one, the list always closes after a pick, and the Island takes clicks only while the Composer is open.
4. **Tray, settings window, onboarding**, from the shared pages with the desktop's host. Done on the VM (2026-11-12): setup opens on first start and asks one more question there (start with Windows, written to the writer's own Run key); the tray turns Pebble off, pauses it for an hour, turns it off for the app last used, picks the Style, and opens Settings in its own window. Settings lists apps where Pebble is off by name and hides the tips, which are for sites. Still to see: the ChatGPT sign-in from these windows, and the Chrome extension's store address, which setup links to as a search until it's known (`CHROME_EXTENSION_URL`).
5. **The must-work apps**, each checked by a script on the Windows VM.
   - **macOS.** Candidates, Rewrites, the Composer and Snippets through the Accessibility API and an event tap, done in TextEdit and VS Code's plain inputs on the VM (2026-11-13). VS Code's editor shows the accessibility tree an empty box, as it does to Grammarly, so Pebble stays out of it. Slack, Discord and LibreOffice Writer done on the VM (2026-11-14), with Grammarly running: Candidates at the word, Tab then a digit writes the pick, and Marks under misspellings. Chromium's editors give no bounds for a range, so Pebble measures with text markers stepped from the caret. Discord was checked in its search box: typing in a message box tells the other side. Full screen and switching apps done on the VM (2026-11-14) in Word, TextEdit, Slack, Discord and LibreOffice, by click, Dock, Cmd+Tab and Ctrl+arrow: the Island used to stay on the desktop's Space, because it was made while Pebble was still a regular app. Once, after a long session, it fell back to the desktop's Space alone and missed a full-screen app already open; the cause wasn't found, and showing the Island now brings it to the Space in front and back onto every Space.
   - **Marks**, done in TextEdit and Notepad on the VMs (2026-11-13). The webview checks the box's text after a pause in typing, and Rust gives a box per line for each Mark, clipped to the part of the box on screen. The Island's window draws them. The caret going into a Mark opens its Candidates. Scrolls and drags hide the Marks until the next read places them. A window in front of the box hides the Marks under it (2026-11-13, a topmost window over Notepad and a floating Stickies note over TextEdit): the overlay keeps no z-order, so Rust lists the windows above the box's, as Grammarly does, and the layer is clipped to the rest of the box. A window that lets clicks through to the box's app (Grammarly's overlay) hides nothing.
6. **Shipping**: installer, updater, the release job, the download link. The installers and their art done (2026-11-25): the Windows installer built and opened on the VM; the Mac's app and disk image built on the VM. The updater and the release job to R2 (`downloads.cabbry.com`) done the same day, the update checked on the Windows VM. 0.1.1 released from CI on 2026-11-26 and checked on both VMs: the Windows installer through SmartScreen, the Mac's disk image with its layout (built in CI only with `TAURI_BUNDLER_DMG_IGNORE_CI`), and 0.1.0 updating itself to 0.1.1 on Windows. The download link is on cabbry.com/pebble/ as a beta. Still to do: Apple's and Windows' signing.
