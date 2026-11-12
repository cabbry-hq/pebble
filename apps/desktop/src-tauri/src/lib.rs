//! Pebble's desktop shell. The React Island runs in one overlay window; this
//! side watches the keyboard and the focused text box (UI Automation on
//! Windows), tells the Island what's there, and writes picks back.

mod auth;
mod native;
#[cfg(windows)]
mod win;

use tauri::{WebviewUrl, WebviewWindowBuilder};

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let mut island = WebviewWindowBuilder::new(app, "island", WebviewUrl::App("island.html".into()))
                .title("Pebble Island")
                .transparent(true)
                .decorations(false)
                .shadow(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .resizable(false)
                .focused(false)
                .focusable(false)
                .visible(false);
            // For testing on the Windows VM: the webview opens Chromium's debugging port.
            if let Ok(port) = std::env::var("PEBBLE_DEVTOOLS_PORT") {
                island = island.additional_browser_args(&format!(
                    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port={port}"
                ));
            }
            let island = island.build()?;
            native::start(app.handle().clone(), island)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            native::set_island,
            native::pass_key,
            native::replace_before_caret,
            native::set_charge_key,
            native::capture_target,
            native::apply_rewrite,
            native::copy_text,
            native::focus_island,
            native::release_island,
            auth::catch_redirect,
        ])
        .run(tauri::generate_context!())
        .expect("Pebble couldn't start");
}
