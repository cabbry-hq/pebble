//! Pebble's own windows besides the Island: Settings and the setup that runs
//! on first start, each opened once and brought forward after that.

use std::sync::Mutex;

use tauri::{AppHandle, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

/// The settings file, which the store plugin keeps in the app's data folder.
pub const SETTINGS_FILE: &str = "settings.json";

/// Open `page` ("settings" or "onboarding") at `path` (a route such as "/styles"), or bring it forward there.
/// Async: on Windows a window built from a command that isn't would deadlock.
#[tauri::command]
pub async fn open_page(app: AppHandle, page: String, path: Option<String>) -> Result<(), String> {
    open(&app, &page, path.as_deref()).map_err(|e| e.to_string())
}

/// Quit Pebble: the tray's last item.
#[tauri::command]
pub fn quit(app: AppHandle) {
    app.exit(0);
}

/// No settings file yet: Pebble has never run here, so setup opens. The file
/// is started empty, so quitting before any choice doesn't bring setup back.
pub fn first_run(app: &AppHandle) -> bool {
    let Ok(dir) = app.path().app_data_dir() else { return false };
    let file = dir.join(SETTINGS_FILE);
    if file.exists() {
        return false;
    }
    // `create_new`: if the settings store got there first, its file stays as it is.
    let _ = std::fs::create_dir_all(&dir)
        .and_then(|()| std::fs::OpenOptions::new().write(true).create_new(true).open(&file))
        .and_then(|mut f| std::io::Write::write_all(&mut f, b"{}"));
    true
}

/// Tauri's own WebView2 arguments (they're replaced, not added to), and
/// Chromium's window occlusion off: it takes a window under another app's
/// see-through overlay (Grammarly's covers the screen) for hidden and stops
/// drawing it, so the Island froze on its last frame: Marks left over another
/// app, Marks stuck half faded in, no Island at all.
const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion";

/// The same browser arguments for every window: WebView2 won't open a window
/// whose arguments differ from the first one's. For testing on the Windows VM,
/// `PEBBLE_DEVTOOLS_PORT` opens Chromium's debugging port. On Linux, each
/// window's pages also hear which desktop this is (`isKde` in `lib/keys.tsx`)
/// and whether Pebble runs as an AppImage (`island/update.ts`).
pub fn browser_args<'a, R: Runtime, M: Manager<R>>(
    builder: WebviewWindowBuilder<'a, R, M>,
) -> WebviewWindowBuilder<'a, R, M> {
    #[cfg(target_os = "linux")]
    let builder = builder.initialization_script(format!(
        "window.__PEBBLE_DESKTOP__ = \"{}\"; window.__PEBBLE_APPIMAGE__ = {};",
        crate::linux::desktop(),
        std::env::var_os("APPIMAGE").is_some()
    ));
    match std::env::var("PEBBLE_DEVTOOLS_PORT") {
        Ok(port) => builder.additional_browser_args(&format!("{BROWSER_ARGS} --remote-debugging-port={port}")),
        Err(_) => builder.additional_browser_args(BROWSER_ARGS),
    }
}

/// One opening at a time: two quick calls would otherwise both find no window
/// and build two under one name. Held off the main thread only (commands, and
/// `setup` before any command runs): building a window waits on the main thread.
static OPENING: Mutex<()> = Mutex::new(());

pub fn open(app: &AppHandle, page: &str, path: Option<&str>) -> tauri::Result<()> {
    let _one = OPENING.lock().unwrap_or_else(|e| e.into_inner());
    let (title, width, height) = match page {
        "settings" => ("Pebble Settings", 1000.0, 780.0),
        "onboarding" => ("Pebble setup", 820.0, 860.0),
        _ => return Err(tauri::Error::WindowNotFound),
    };
    #[cfg(target_os = "linux")]
    let height = fit_height(app, height);
    // Routes are the app's own ("/styles"); anything else opens the first page.
    let hash = path
        .filter(|p| p.starts_with('/') && p.chars().all(|c| c.is_ascii_alphanumeric() || "/-".contains(c)))
        .map(|p| format!("#{p}"));
    if let Some(window) = app.get_webview_window(page) {
        if let Some(hash) = &hash {
            window.eval(format!("location.hash = {hash:?}"))?;
        }
        let _ = window.unminimize();
        window.show()?;
        forward(&window);
        return Ok(());
    }
    let mut builder =
        browser_args(WebviewWindowBuilder::new(app, page, WebviewUrl::App(format!("{page}.html").into())))
            .title(title)
            .inner_size(width, height)
            .min_inner_size(560.0, 560.0)
            // On a small or scaled screen the window shrinks to fit, title bar included.
            .prevent_overflow()
            .center();
    if let Some(hash) = &hash {
        // Before the page's router starts, and only the first load: a reload keeps where the writer went.
        builder = builder.initialization_script(format!("if (!location.hash) location.hash = {hash:?};"));
    }
    let window = builder.build()?;
    forward(&window);
    Ok(())
}

/// The window's height within the screen. Wayland doesn't tell an app the
/// part of the screen the top bar leaves, so `prevent_overflow` can't shrink
/// it there: this leaves room for the top bar and the title bar.
#[cfg(target_os = "linux")]
fn fit_height(app: &AppHandle, height: f64) -> f64 {
    const ROOM: f64 = 100.0;
    let monitor = app.primary_monitor().ok().flatten().or_else(|| app.available_monitors().ok()?.into_iter().next());
    let Some(monitor) = monitor else { return height };
    let screen = monitor.size().to_logical::<f64>(monitor.scale_factor()).height;
    height.min(screen - ROOM).max(560.0)
}

fn forward(window: &WebviewWindow) {
    #[cfg(windows)]
    if let Ok(hwnd) = window.hwnd() {
        crate::win::focus::bring_forward(hwnd);
    }
    #[cfg(not(windows))]
    let _ = window.set_focus();
}
