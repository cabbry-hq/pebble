//! Pebble's desktop shell. The React Island runs in one overlay window; this
//! side watches the keyboard and the focused text box (UI Automation on
//! Windows, the Accessibility API on macOS), tells the Island what's there,
//! and writes picks back.

mod auth;
mod keys;
#[cfg(target_os = "macos")]
mod mac;
mod marks;
mod native;
mod pages;
#[cfg(windows)]
mod win;
mod words;

use tauri::{WebviewUrl, WebviewWindowBuilder};

pub fn run() {
    tauri::Builder::default()
        // First: a second start (from the Start menu, while Pebble already runs
        // from sign-in) opens Settings in the running one and exits. Off the main
        // thread, which building the window waits on.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let app = app.clone();
            std::thread::spawn(move || pages::open(&app, "settings", None));
        }))
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let island = WebviewWindowBuilder::new(app, "island", WebviewUrl::App("island.html".into()))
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
            #[cfg(target_os = "macos")]
            let island = island.visible_on_all_workspaces(true);
            let island = pages::browser_args(island).build()?;
            // A menu bar app: no Dock icon, and the app the writer is in keeps the menu bar.
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            native::start(app.handle().clone(), island)?;
            if pages::first_run(app.handle()) {
                pages::open(app.handle(), "onboarding", None)?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            native::set_island,
            native::pass_key,
            native::replace_before_caret,
            marks::box_text,
            marks::mark_boxes,
            marks::mark_covers,
            native::set_charge_key,
            native::capture_target,
            native::apply_rewrite,
            native::copy_text,
            native::focus_island,
            native::release_island,
            native::start_at_login,
            native::set_start_at_login,
            auth::catch_redirect,
            pages::open_page,
            pages::quit,
        ])
        .run(tauri::generate_context!())
        .expect("Pebble couldn't start");
}
