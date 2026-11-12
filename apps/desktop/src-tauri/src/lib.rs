//! Pebble's desktop shell. The React Island runs in one overlay window; this
//! side watches the keyboard and the focused text box (UI Automation on
//! Windows), tells the Island what's there, and writes picks back.

mod native;
#[cfg(windows)]
mod win;

use tauri::{WebviewUrl, WebviewWindowBuilder};

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let island =
                WebviewWindowBuilder::new(app, "island", WebviewUrl::App("island.html".into()))
                    .title("Pebble Island")
                    .transparent(true)
                    .decorations(false)
                    .shadow(false)
                    .always_on_top(true)
                    .skip_taskbar(true)
                    .resizable(false)
                    .focused(false)
                    .visible(false)
                    .build()?;
            native::start(app.handle().clone(), island)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            native::set_key_level,
            native::replace_before_caret
        ])
        .run(tauri::generate_context!())
        .expect("Pebble couldn't start");
}
