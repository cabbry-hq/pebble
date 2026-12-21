//! Pebble's desktop shell. The React Island runs in one overlay window; this
//! side watches the keyboard and the focused text box (UI Automation on
//! Windows, the Accessibility API on macOS), tells the Island what's there,
//! and writes picks back.

mod auth;
mod compose;
mod electron;
mod keys;
#[cfg(target_os = "linux")]
mod linux;
// Asked only by the Windows and Mac writers.
#[allow(dead_code)]
mod landing;
#[cfg(target_os = "macos")]
mod mac;
mod marks;
mod native;
mod pages;
mod region;
mod save;
mod settings_file;
mod tray;
// Asked only by the Windows writer.
#[allow(dead_code)]
mod hunks;
// Asked only by the Windows and Mac readers.
#[allow(dead_code)]
mod mail;
// Each reader asks its own half: bundle identifiers on the Mac, program files on Windows.
#[allow(dead_code)]
mod stay_out;
#[cfg(windows)]
mod win;
mod words;

use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

pub fn run() {
    // Started by KWin as its input method: the bridge, not the app (`linux::kde`).
    #[cfg(target_os = "linux")]
    if std::env::args().any(|a| a == linux::kde::ARG) {
        linux::kde::run();
        return;
    }
    #[cfg(target_os = "linux")]
    linux::gpu::choose();
    #[cfg_attr(not(target_os = "macos"), allow(unused_mut))]
    let mut app = tauri::Builder::default()
        // First: a second start (from the Start menu, while Pebble already runs
        // from sign-in) opens Settings in the running one and exits. Off the main
        // thread, which building the window waits on.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let app = app.clone();
            std::thread::spawn(move || pages::open(&app, "settings", None));
        }))
        // Each save keeps a whole copy first, which a file cut short by a crash is read from.
        .plugin(
            tauri_plugin_store::Builder::new()
                .default_serialize_fn(settings_file::serialize)
                .default_deserialize_fn(settings_file::deserialize)
                .build(),
        )
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            if let Ok(dir) = app.path().app_data_dir() {
                settings_file::keep_beside(&dir.join(pages::SETTINGS_FILE));
            }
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
            native::start(app.handle().clone(), island)?;
            #[cfg(target_os = "linux")]
            std::thread::spawn(linux::electron::keep);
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
            marks::mark_moved,
            marks::mark_watch,
            native::set_charge_key,
            native::capture_target,
            native::apply_rewrite,
            native::copy_text,
            native::focus_island,
            native::release_island,
            region::island_region,
            native::compose_start,
            native::composer_ready,
            native::compose_cancel,
            native::accessibility,
            native::open_link,
            native::start_at_login,
            native::set_start_at_login,
            auth::catch_redirect,
            pages::open_page,
            pages::quit,
            save::save_file,
            tray::light_panel,
            electron::electron_apps,
            electron::set_electron_app,
        ])
        .build(tauri::generate_context!())
        .expect("Pebble couldn't start");
    // A menu bar app: no Dock icon, and the app the writer is in keeps the menu
    // bar. Set before the app starts, so it never runs as a regular app: macOS
    // keeps a window made by a regular app (the Island) out of other apps'
    // full-screen Spaces, even after the app becomes an accessory.
    #[cfg(target_os = "macos")]
    app.set_activation_policy(tauri::ActivationPolicy::Accessory);
    app.run(|_, _| {});
}
