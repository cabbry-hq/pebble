# Pebble for GNOME

A GNOME Shell extension: what the Pebble desktop app needs from GNOME on Wayland, where an app may neither watch the keyboard nor place its own windows. It does nothing until the app is running and links to it.

The app carries this folder (`apps/desktop/src-tauri/tauri.linux.conf.json` bundles `src/`) and installs it in the writer's own extensions folder, `~/.local/share/gnome-shell/extensions/pebble@cabbry.com`, when they turn Pebble on in setup (`apps/desktop/src-tauri/src/linux/gnome.rs`). GNOME on Wayland loads a new extension only at the next login, so setup asks for one.

## How it fits together

- `input.js` puts a subclass of GNOME Shell's own input method in its place. Every key typed into a text box reaches it first; `policy.js` decides at once whether the Island keeps it (the same rules as `keys.rs` and `compose.rs` in the app, held in step by `test/policy.test.js`). Everything else goes on to IBus as before.
- `field.js` reads the focused box as the app hears it: the app, the text around the caret, and where the caret and the word before it are on the caret's monitor. Passwords, terminals and the apps in `stay-out.js` (browsers that run Pebble's extension, code editors, password managers, remote desktops) are left alone.
- `caret.js` finds the caret through the app's accessibility tree (AT-SPI), as GNOME's Magnifier does: GTK tells the input method where its caret is only now and then. Apps that keep their accessibility tree off (Chrome) fall back to what the input method says. A page in Chromium (every Electron app) says nothing of its box when its window takes the keyboard back, until the caret moves; `caret.js` moves it one character and back through the accessibility tree so Pebble sees the box at once.
- `edit.js` writes a Candidate or a Rewrite back through the input method, as a keyboard for another language would, after checking the box still reads what Pebble expects. `selection.js` tells whether text is selected, which GTK doesn't always say; where the box's accessibility tree says, it has the last word, since Chromium claims the primary selection again for an old selection as its window comes back.
- `marks.js` tells the app which box has the keyboard and which windows sit in front of it. The app asks the box itself for its words and their places, over the accessibility bus (`linux/marks.rs`): each such call waits on the app, and inside the shell it would hold up the whole screen.
- `island.js` adopts the app's transparent Island window: above every window, out of Alt+Tab and the overview, on the caret's monitor. It hands the window the keyboard while the Composer is open and gives it back after. The app keeps the pointer going through it (`linux/pointer.rs`).
- `link.js` is the line to the app, over the session D-Bus (below).
- `text.js` converts offsets: GNOME counts code points, the app UTF-16 units.

## GNOME versions

46 to 50 (`metadata.json`). GNOME 49 and later let the Island's window be a dock, which never takes the keyboard as it maps and may cover the top bar. Before 49 a window takes the keyboard each time it maps, so the app maps the Island once, the extension gives the keyboard straight back, and from then on the extension shows and hides the window itself (`HoldsIsland`, `ShowIsland`). There the Island stays inside the work area, below the top bar. GNOME 46 also lacks `get_client_content_rect`; `caret.js` works the same out from the frame.

## The link to the app

The extension answers at `com.cabbry.Pebble.Shell` on the session bus. The app says `Hello` first; the extension checks the caller's program name (`pebble-desktop` or `Pebble`, read from `/proc`), and from then on answers that one connection alone and sends what it hears to it alone, never to the bus at large. Typed keys never leave GNOME Shell: only the box Pebble works in, the keys the Island keeps, and the Charge key.

The program-name check keeps out mistakes, not a determined program running as the same user: such a program can already read that user's files, inject into their session bus and run under any name, so no check inside the session would stop it. Nothing is sent off the computer.

## Checks

```sh
pnpm check   # oxlint, oxfmt and the key rules' tests (node --test)
```

To try a change without logging out, run a second GNOME Shell with no window of its own, inside its own session bus:

```sh
dbus-run-session -- gnome-shell --headless --wayland --no-x11 --virtual-monitor 1280x800 --wayland-display pebble-test
```

Before starting it:

- Give it its own `XDG_RUNTIME_DIR`. Otherwise its accessibility bus replaces the real session's, at `$XDG_RUNTIME_DIR/at-spi/bus`, and apps started afterwards lose accessibility until the next login. Keep that folder's path short: a socket's path may be at most 108 bytes.
- Give it its own `XDG_DATA_HOME` and `XDG_CONFIG_HOME`, with `gnome-shell/extensions/pebble@cabbry.com` linking to `src/`, and turn it on with `gsettings` on that bus.

Start the app and a text editor with `WAYLAND_DISPLAY=pebble-test`, `GDK_BACKEND=wayland` and that session bus. `org.gnome.Shell.Screenshot` takes pictures of it. Typing and clicking need the shell's `Eval`, which works only in unsafe mode: turn that on from a small extension used only in the test profile, through `global.context.unsafe_mode`.
