# Pebble for Windows

A Tauri v2 app. The plan and its milestones are in [`docs/desktop.md`](../../docs/desktop.md).

## How it fits together

- `src-tauri/src/win/` is everything Windows:
  - `hook.rs`, low-level keyboard and mouse hooks on their own thread. It keeps keys the way the extension's Island takes them: Tab and Esc while Candidates show; in Pick Mode also the digits up to the number of Candidates, Enter, Space and the arrows. It owns that level: the webview can raise it only for the field it was last told about (each `field` event has a number), and any key or click that reaches the app drops it until the box is read again. A kept key the Island can't use any more goes back to the app (`pass_key`).
  - `uia.rs` reads the focused box through UI Automation: 64 characters before the caret, 16 after, and where the word before the caret is on screen. It stays out of password boxes, browsers and Pebble itself.
  - `overlay.rs` is the Island's window: transparent, click-through, never focused, covering the caret's monitor.
  - `input.rs` types text with `SendInput`, marked so the hook lets it pass.
  - `mod.rs` is the watcher thread that owns UI Automation: it reads the box once typing settles (and once more, since the hook hears a key before the app handles it), and sends the result to the webview as the `field` event. A write-back happens only in the field the Candidate was offered for, checked again right before typing.
- `src/` is the webview. `host.ts` is the shared code's host (see `packages/app/src/lib/host.ts`), `native.ts` the commands and events of the Rust side, and `island/` the session that turns a `field` into Candidates for the shared `<Island>`.

## Building

Rust cross-checks from Linux, which is quick for type errors:

```sh
rustup target add x86_64-pc-windows-msvc
cd apps/desktop/src-tauri
PATH=/usr/lib/llvm-18/bin:$PATH cargo clippy --target x86_64-pc-windows-msvc   # llvm-rc builds the icon resource
```

The app itself builds and runs on the Windows VM (`/vmlab/tools/vmlab/AGENTS.md`):

```sh
vm start win && vm push win .
vm ssh win "npm i -g pnpm@12.11.2; cd C:\cache\src\pebble; pnpm install --frozen-lockfile"
vm ssh win "cd C:\cache\src\pebble\apps\desktop; pnpm app"
```

`pnpm app` builds `src-tauri/target/release/pebble-desktop.exe` without an installer. Start it on the visible desktop with `C:\vmlab\run-interactive.ps1`; anything started over SSH runs where no window is seen.
