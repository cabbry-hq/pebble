//! Saving a file where the writer chooses, through the system's own Save
//! dialog: the backup's Export. A webview's download won't do it on a Mac,
//! where WKWebView cancels a download nothing handles.

use std::path::PathBuf;

/// Ask where to save `name` (over `window`), then write `contents` there.
/// False when the writer cancelled. Not `async`: Tauri runs it on the main
/// thread, where both systems' dialogs must run.
#[tauri::command]
pub fn save_file(window: tauri::WebviewWindow, name: String, contents: String) -> Result<bool, String> {
    let Some(path) = ask(&window, &name)? else {
        return Ok(false);
    };
    std::fs::write(&path, contents).map_err(|e| format!("Pebble couldn't save the file: {e}"))?;
    Ok(true)
}

#[cfg(target_os = "macos")]
fn ask(_window: &tauri::WebviewWindow, name: &str) -> Result<Option<PathBuf>, String> {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSApplicationActivationOptions, NSModalResponseOK, NSRunningApplication, NSSavePanel};
    use objc2_foundation::NSString;

    let mtm = MainThreadMarker::new().ok_or("The Save dialog can open only on the main thread.")?;
    // An accessory app (no Dock icon) comes forward, so the dialog isn't behind the app in front.
    NSRunningApplication::currentApplication().activateWithOptions(NSApplicationActivationOptions::empty());
    let panel = NSSavePanel::savePanel(mtm);
    panel.setNameFieldStringValue(&NSString::from_str(name));
    panel.setCanCreateDirectories(true);
    if panel.runModal() != NSModalResponseOK {
        return Ok(None);
    }
    let path = panel.URL().and_then(|url| url.path()).ok_or("macOS gave no place to save the file.")?;
    Ok(Some(PathBuf::from(path.to_string())))
}

#[cfg(windows)]
fn ask(window: &tauri::WebviewWindow, name: &str) -> Result<Option<PathBuf>, String> {
    use windows::Win32::Foundation::ERROR_CANCELLED;
    use windows::Win32::System::Com::{
        CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree,
    };
    use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
    use windows::Win32::UI::Shell::{FileSaveDialog, IFileSaveDialog, SIGDN_FILESYSPATH};
    use windows::core::{HRESULT, HSTRING, w};

    let say = |e: windows::core::Error| format!("Windows couldn't show the Save dialog: {e}");
    let owner = window.hwnd().map_err(|e| e.to_string())?;
    unsafe {
        // The main thread's apartment is set up already (WebView2 needs one); this only makes sure.
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let dialog: IFileSaveDialog = CoCreateInstance(&FileSaveDialog, None, CLSCTX_INPROC_SERVER).map_err(say)?;
        let types = [COMDLG_FILTERSPEC { pszName: w!("Pebble backup"), pszSpec: w!("*.json") }];
        dialog.SetFileTypes(&types).map_err(say)?;
        dialog.SetDefaultExtension(w!("json")).map_err(say)?;
        dialog.SetFileName(&HSTRING::from(name)).map_err(say)?;
        if let Err(e) = dialog.Show(Some(owner)) {
            return if e.code() == HRESULT::from_win32(ERROR_CANCELLED.0) { Ok(None) } else { Err(say(e)) };
        }
        let raw = dialog.GetResult().and_then(|item| item.GetDisplayName(SIGDN_FILESYSPATH)).map_err(say)?;
        let path = raw.to_string();
        CoTaskMemFree(Some(raw.0 as _));
        Ok(Some(PathBuf::from(path.map_err(|e| e.to_string())?)))
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
fn ask(_window: &tauri::WebviewWindow, _name: &str) -> Result<Option<PathBuf>, String> {
    Err("Saving a file isn't there on this system.".into())
}
