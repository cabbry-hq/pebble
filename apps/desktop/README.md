# Pebble for Windows and macOS

A Tauri v2 app. The plan and its milestones are in [`docs/desktop.md`](../../docs/desktop.md).

## How it fits together

- `src-tauri/src/win/` is everything Windows:
  - `hook.rs`, low-level keyboard and mouse hooks on their own thread. It keeps keys the way the extension's Island takes them: Tab and Esc while Candidates show, and Enter too when the first is selected ("Select the first suggestion"); in Pick Mode also the digits up to the number of Candidates, Enter, Space and the arrows; over Rewrites Tab, the up and down arrows, Enter, Esc, the digits, and any other key that types a character (it starts an Instruction); while a Charge or a Rewrite is on its way, Esc alone. It owns that level: the webview can raise it only for the field it was last told about (each `field` event has a number), and any key or click that reaches the app drops it until the box is read again. A kept key the Island can't use any more goes back to the app (`pass_key`). It also hears the Charge key, only while the box read last is one a Charge works in (a text box, outside the apps Pebble is off in): a press alone sends `charge` down, its release up, and any other key or click meanwhile cancels it. There an Alt released alone is masked with `vkE8` so the menu bar stays shut; everywhere else Alt works as usual.
  - `uia.rs` reads the focused box through UI Automation: 64 characters before the caret, 16 after, and where the word before the caret is on screen. While Snap Assist or the task switcher passes over the window, it keeps the box focused before, so its Marks stay, cut where the shell's window covers them (no pick or key goes to the box meanwhile). It stays out of password boxes, browsers and Pebble itself; `home.rs` keeps it out of boxes that hold a setting (in a list of choices, a toolbar), one-line boxes in dialogs and boxes narrower than 150 DIPs. While the emoji panel, the touch keyboard or voice typing has focus, the box under it stays the box.
  - `ia2.rs` and `doc.rs` read a document UI Automation gives no text for, LibreOffice Writer's, through IAccessible2: the focused element's MSAA object, or the document found below the window, has a text object per paragraph. The box is the paragraphs the document holds (the ones on screen), joined by line breaks; the paragraph with the caret must also have focus, so a box in the toolbar isn't taken for the document. When a scroll takes the caret's paragraph out of sight, the document stays the box with no caret: its Marks are checked again on the paragraphs in sight, and the Island waits for the caret. Rewrites don't work there yet.
  - `marks.rs` gives Marks the box's text and offsets, and a box per line for each Mark. A Mark is found by moving a range from the part on screen, and its text checked. Windows 11 Notepad counts the padding above its first line as part of it, so a box at the top of the text much taller than a line keeps only its bottom; a line is measured from the first few lines in sight (Notepad won't measure all of a long document's at once), or from the font's size when that fails.
  - `covers.rs` finds what of the box other windows cover, so its Marks aren't drawn over them: the Island's window is topmost, so the windows above the box's own in the desktop's order stand in. Click-through, cloaked and minimized windows don't count, nor does a window where a click in the middle of what it covers would reach the box's window anyway (an overlay drawn see-through with per-pixel alpha, such as Grammarly's assistant).
  - `target.rs` takes what a Charge rewrites (the selection, else the whole box) and writes the Rewrite back over it, after checking the text hasn't changed meanwhile. It writes only the pieces that changed (`hunks.rs`, at most six, last to first), so the words kept keep their formatting in Word; Undo steps back through the pieces.
  - `clipboard.rs` pastes: it keeps the clipboard (or pastes nothing if it can't), puts the text there, checks the box still has focus, sends Ctrl+V, waits until the box shows the text (2 s at most), and puts the old contents back unless another app has copied meanwhile. The Island's window owns the clipboard while Pebble has it; that's how it tells.
  - `focus.rs` hands the keyboard to the Island while the Composer is open, and back to the app after.
  - `overlay.rs` is the Island's window: transparent, click-through, never focused, covering the caret's monitor.
  - `input.rs` types text with `SendInput`, marked so the hook lets it pass.
  - `startup.rs` starts Pebble with Windows, from the writer's own `Run` key (never the machine's, even as an administrator).
  - `app_name.rs` names an app the way people know it ("Notepad"), from its program file.
  - `events.rs` hooks WinEvents: focus changes, and the window in front starting to move or resize (Marks hide at once). It tells Chromium apps (Slack, Discord, Teams) that a screen reader listens, so they build their whole tree.
  - `mod.rs` is the watcher thread that owns UI Automation: it reads the box once typing settles (and once more, since the hook hears a key before the app handles it) and whenever focus moves, inside a window too (a find box closing hands focus back with no key to hear), and sends the result to the webview as the `field` event. A key that moved the text without editing it (Page Down) sends `moving`, as a scroll does, since the app may still be scrolling. A write-back happens only in the field the Candidate was offered for, checked again right before typing.
- `src-tauri/src/auth.rs` catches the ChatGPT sign-in's redirect on `localhost:1455`.
- `src-tauri/src/compose.rs` keeps every key while the Composer opens (from the first letter typed over Rewrites, or the Charge key's tap, until the Composer's box has focus) and hands their text to it then (`island/composer-keys.ts`), so fast typing never lands in the app; a Composer that doesn't open gives it to the app.
- `src-tauri/src/settings_file.rs` keeps the settings file safe from a crash mid-save: the store plugin writes `settings.json` in place, so each save first writes the same settings whole to `settings.json.bak` (a temporary file renamed over it), and a `settings.json` that doesn't read is read from that copy.
- `src-tauri/src/save.rs` saves the backup file (Settings ▸ Backup ▸ Export) where the writer chooses, through the system's Save dialog: WKWebView drops a webview's download on a Mac.
- `src-tauri/src/pages.rs` opens Settings and setup in their own windows, once each, and opens setup on the first start (no settings file yet). Pebble runs once: a second start opens Settings in the running one. Every window gets the same browser arguments: WebView2 won't open one whose arguments differ.
- `src-tauri/src/mac/` is the same for macOS, through the Accessibility API and an event tap (`tap.rs`). Its `covers.rs` takes the windows in front of the box's from the window server's list, counting only apps' levels (below the Dock's, which has an invisible window the size of the screen). The box's window is the app's one that holds the whole box (not a panel such as TextEdit's Fonts). Another app's window counts only if a click in the middle of what it covers wouldn't reach the box's app: Grammarly's overlays and the full-screen window of a screen-reading tool let clicks through. `markers.rs` measures text in Chromium's editors (Slack, Discord), whose `AXBoundsForRange` is empty: it steps text markers out from the caret's own. `overlay.rs` keeps the Island on every Space, over full-screen apps too. That works only because Pebble is an accessory app (no Dock icon) from launch, set in `lib.rs` before `run`: macOS keeps a window a regular app made out of other apps' full-screen Spaces, even after the app turns accessory, and tao makes every app regular at launch whatever `LSUIElement` says. `field.rs` logs what it finds when that changes (`Pebble: reading a box in Slack`, `Pebble: no box: …`). `src-tauri/src/marks.rs` holds the three Marks commands both share; a box too long to check whole is read as a window of 20,000 characters around the part in sight, and in a mail app without the quoted thread under a reply (`mail.rs`); `mark_covers` is asked again every 250 ms while Marks show.
- `src/` is the webview. `host.ts` is the shared code's host (see `packages/app/src/lib/host.ts`): settings in `settings.json` through the store plugin (`host/storage.ts`), and every `https` request through the HTTP plugin (`host/fetch.ts`). `native.ts` holds the commands and events of the Rust side. `island/` is the session: `session.ts` turns a `field` into Candidates or Snippets, `rewrites.ts` runs Charges, the Composer and Rewrites, `kept.ts` holds a Rewrite while the writer is in another app (it goes on there, and shows again when they're back), `marks.ts` checks the box and draws its Marks (one read at a time; a long box is checked again when a scroll stops), `hold.ts` holds a Mark on the word being typed for 0.5 s after the last key, `mark-keys.ts` names boxes and Marks and remembers the ones dismissed, `prefs.ts` reads the settings they use, `tray.ts` is the icon by the clock and its menu, `switch.ts` the tray's on and pause settings. `settings/` and `onboarding/` mount the shared pages in their windows.

## Building

Rust cross-checks from Linux, which is quick for type errors:

```sh
rustup target add x86_64-pc-windows-msvc
cd apps/desktop/src-tauri
PATH=/usr/lib/llvm-18/bin:$PATH cargo clippy --target x86_64-pc-windows-msvc   # llvm-rc builds the icon resource
# macOS (rustup target add x86_64-apple-darwin): clang builds objc2's helper; links only on a Mac
PATH=/usr/lib/llvm-18/bin:$PATH CC_x86_64_apple_darwin=clang AR_x86_64_apple_darwin=llvm-ar cargo check --target x86_64-apple-darwin
```

The app itself builds on the system it runs on. On Windows, with Rust (MSVC) and Node installed:

```sh
pnpm install --frozen-lockfile
cd apps/desktop
pnpm app
```

`pnpm app` builds `src-tauri/target/release/Pebble.exe` without an installer. Started over SSH, it runs where no window is seen: start it from the desktop session.

Pro needs Polar's build settings, the same `WXT_POLAR_*` the extension uses: put them in `apps/desktop/.env` (see [`.env.example`](.env.example)) or in the extension's `apps/extension/.env`, which the desktop build reads too, so one file serves both. Without them the app works fully except Pro, whose buttons say it isn't set up in this build. A build on a VM needs the file there too.

### Installers

`pnpm tauri build` makes the installer of the system it runs on: `bundle/nsis/Pebble_<version>_x64-setup.exe` on Windows, installing for the writer alone into `%LOCALAPPDATA%\Pebble`; `bundle/macos/Pebble.app` and `bundle/dmg/Pebble_<version>_<arch>.dmg` on a Mac. What differs per system is in `tauri.windows.conf.json` and `tauri.macos.conf.json`, laid over `tauri.conf.json`.

The art is in `src-tauri/installer/`: the Windows installer's side panel (first and last pages) and header, and the disk image's window, with an arrow from Pebble to Applications. `node apps/desktop/installer/render.mjs` draws them again from the icon's SVG (`design/logo/final/logo.svg`). Finder names the disk image's icons in near-black whatever the Mac's appearance, so its ground stays light. Off a CI machine, the disk image's layout needs Terminal (or SSH) to control Finder; `CI=true` skips the layout.

The app icon (`src-tauri/icons/`) shows on macOS 26 as it is, without the grey plate macOS 26 puts behind icons that don't fill its shape, so no Icon Composer file is needed.

### Releases and updates

Raising the version in `tauri.conf.json` on master runs `.github/workflows/desktop-release.yml`: `pnpm check` (types, lint, format and unit tests), the Windows installer and one Mac build for both kinds of Mac, then `release/publish.mjs` publishes them as a GitHub release. Each build also runs the Rust side's unit tests (`cargo test --lib`). Only once the checks and both builds pass does it tag `desktop-v<version>`, on the commit they were built from, so the tag is the source of the release's binaries. A version whose release is out already is never built for release again. A release stops before building if any of Pro's build settings (the `WXT_POLAR_*` secrets) is empty, since the app would build with Pro turned off; a trial only warns. Besides the versioned files, each release carries `Pebble-Setup.exe` and `Pebble.dmg` for the website's links and `latest.json` for installed apps, all reached through `releases/latest/download/`, so only desktop releases may be marked latest. The release is filled as a draft and published last, so no link names a file that isn't there yet.

The workflow can also be run by hand (Actions → Desktop release → Run workflow). Left as it is, that's a trial: both apps are built and kept as the run's artifacts, and nothing is tagged or published. With "publish" ticked, on master only (anywhere else the run stops), it ships the version in `tauri.conf.json` if it isn't out yet. That's how a failed release is finished: push the fix (it needn't touch `tauri.conf.json`), then run it with "publish" ticked. A `desktop-v<version>` tag on another commit with no release published under it (from a run that failed while publishing, or pushed by hand) is moved to the commit built, with a warning, and a draft left by such a run is replaced.

Versions 0.1.0 and 0.1.1 came from `downloads.cabbry.com` (an R2 bucket) and look for updates there. After the first GitHub release, `node apps/desktop/release/bridge-r2.mjs <version>` copies its `latest.json` to the bucket once, so those installs move over.

Installed apps look at start and every 6 hours (`src/island/update.ts`). Found at start, an update goes in at once and Pebble starts again; found later, the tray offers "Restart to update". Updates are signed with the updater's own key (not Apple's or Windows' signing): its public half is in `tauri.conf.json`, the private one and its password are the GitHub secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, with a copy in the maintainer's `~/.tauri/`. Lost, installed apps can't be updated again; they'd need a new install. Checked on Windows (2026-11-25): 0.1.0 found 0.1.1 at start, installed it and started again in 10 seconds, and refused an update with the wrong signature.

## Testing

Two switches help a script drive the app:

- `VITE_PEBBLE_FAKE_AI=1` at build time (`$env:VITE_PEBBLE_FAKE_AI="1"; pnpm app`) answers Rewrites with a stand-in model (`Rewritten: …`, `Also: …`) and puts the session on `window.pebble`. With `VITE_PEBBLE_FAKE_AI_MS=4000` too, each answer takes that long.
- `PEBBLE_DEVTOOLS_PORT=9222` at run time opens the webviews' debugging port (the Island, Settings and setup are each a page there), for a CDP client to read their state and console.

On a Mac, keys sent by accessibility automation tools may not reach Pebble's event tap; type through real key events. Sign the build with the same identity each time (`codesign --identifier com.cabbry.pebble`) so the Accessibility grant holds. Over SSH, the login keychain must be unlocked (`security unlock-keychain`) before `codesign` can use a self-signed signing identity. Start the build with `open --stdout /tmp/pebble.log --stderr /tmp/pebble.log -a /Applications/Pebble.app` to read its `Pebble:` lines. Test full screen with Ctrl+Cmd+F and switch Spaces with Ctrl+arrow or Cmd+Tab: in a VM the Dock may not slide up over a full-screen app. If Grammarly Desktop runs there too, its underlines look like Marks, so check `Pebble:` lines or the Island's Candidates rather than a red line alone.

To see setup again, delete `%APPDATA%\com.cabbry.pebble\settings.json`. The tray icon may sit under the taskbar's "Show Hidden Icons" arrow; a script finds it with UI Automation (a button named `Pebble`) and works its menu with the arrow keys.
