//! Writing long text by pasting it: the clipboard is borrowed, kept out of
//! Windows' clipboard history, and given back as it was.
//!
//! The Island's window owns the clipboard while Pebble has it, which is how a
//! restore tells that nothing else has copied meanwhile: each check happens
//! with the clipboard open, so no other app can change it in between.

use std::sync::atomic::{AtomicIsize, Ordering};
use std::time::{Duration, Instant};

use windows::Win32::Foundation::{GlobalFree, HANDLE, HGLOBAL, HWND};
use windows::Win32::Graphics::Gdi::{CopyEnhMetaFileW, DeleteEnhMetaFile, HENHMETAFILE};
use windows::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, EnumClipboardFormats, GetClipboardData, GetClipboardOwner, OpenClipboard,
    RegisterClipboardFormatW, SetClipboardData,
};
use windows::Win32::System::Memory::{GMEM_MOVEABLE, GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock};
use windows::Win32::UI::Input::KeyboardAndMouse::{KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_CONTROL};
use windows::core::w;

use super::input;
use crate::landing::{AtCaret, landed};

const CF_UNICODETEXT: u32 = 13;
const CF_ENHMETAFILE: u32 = 14;
/// Formats held as GDI handles, not memory. Windows makes the bitmap and the
/// old metafile from the DIB and the enhanced metafile, which are kept, so
/// only the rare rest are left out.
const HANDLE_FORMATS: &[u32] = &[2, 3, 9, 0x80, 0x82, 0x83, 0x8E];
/// Private formats and GDI objects: their handles aren't memory either.
const PRIVATE_FORMATS: std::ops::RangeInclusive<u32> = 0x200..=0x3FF;
/// How long the app gets to paste before the clipboard is given back regardless.
const PASTE_WAIT: Duration = Duration::from_secs(2);
/// How often the box is checked for the pasted text meanwhile.
const PASTE_POLL: Duration = Duration::from_millis(40);

static OWNER: AtomicIsize = AtomicIsize::new(0);

/// The Island's window, which owns the clipboard while Pebble has it.
pub fn set_owner(window: HWND) {
    OWNER.store(window.0 as isize, Ordering::SeqCst);
}

fn owner() -> HWND {
    HWND(OWNER.load(Ordering::SeqCst) as *mut _)
}

/// The clipboard, open until dropped. Another app may hold it for a moment, so opening retries.
struct Open;

impl Open {
    fn new() -> Result<Self, String> {
        let owner = Some(owner()).filter(|h| !h.is_invalid());
        for _ in 0..20 {
            if unsafe { OpenClipboard(owner) }.is_ok() {
                return Ok(Self);
            }
            std::thread::sleep(Duration::from_millis(15));
        }
        Err("Another app is holding the clipboard. Try again.".into())
    }

    /// Nothing has replaced what Pebble last put there.
    fn still_ours(&self) -> bool {
        unsafe { GetClipboardOwner() }.is_ok_and(|h| h == owner())
    }
}

impl Drop for Open {
    fn drop(&mut self) {
        let _ = unsafe { CloseClipboard() };
    }
}

/// One format of the clipboard as it was.
enum Saved {
    Memory(u32, Vec<u8>),
    Picture(HENHMETAFILE),
}

/// What was on the clipboard, put back on drop if not before.
struct Snapshot(Vec<Saved>);

impl Drop for Snapshot {
    fn drop(&mut self) {
        for saved in self.0.drain(..) {
            if let Saved::Picture(emf) = saved {
                let _ = unsafe { DeleteEnhMetaFile(Some(emf)) };
            }
        }
    }
}

/// Everything on the (open) clipboard that can be kept, format by format.
fn save(_open: &Open) -> Snapshot {
    let mut saved = Snapshot(Vec::new());
    let mut format = 0;
    loop {
        format = unsafe { EnumClipboardFormats(format) };
        if format == 0 {
            break;
        }
        if HANDLE_FORMATS.contains(&format) || PRIVATE_FORMATS.contains(&format) {
            continue;
        }
        unsafe {
            let Ok(handle) = GetClipboardData(format) else { continue };
            if format == CF_ENHMETAFILE {
                let copy = CopyEnhMetaFileW(HENHMETAFILE(handle.0), None);
                if !copy.is_invalid() {
                    saved.0.push(Saved::Picture(copy));
                }
                continue;
            }
            let global = HGLOBAL(handle.0);
            let size = GlobalSize(global);
            let data = GlobalLock(global);
            if data.is_null() {
                continue;
            }
            if size > 0 {
                saved.0.push(Saved::Memory(format, std::slice::from_raw_parts(data as *const u8, size).to_vec()));
            }
            let _ = GlobalUnlock(global);
        }
    }
    saved
}

/// Put back what `saved` holds on the (open, emptied) clipboard.
fn restore(_open: &Open, mut saved: Snapshot) {
    for item in saved.0.drain(..) {
        match item {
            Saved::Memory(format, bytes) => {
                let _ = put(format, &bytes);
            }
            Saved::Picture(emf) => {
                // On success the clipboard owns the picture.
                if unsafe { SetClipboardData(CF_ENHMETAFILE, Some(HANDLE(emf.0))) }.is_err() {
                    let _ = unsafe { DeleteEnhMetaFile(Some(emf)) };
                }
            }
        }
    }
}

/// Put `bytes` on the (open, emptied) clipboard as `format`.
fn put(format: u32, bytes: &[u8]) -> Result<(), String> {
    unsafe {
        let global = GlobalAlloc(GMEM_MOVEABLE, bytes.len().max(1)).map_err(|e| e.to_string())?;
        let data = GlobalLock(global);
        if data.is_null() {
            let _ = GlobalFree(Some(global));
            return Err("No memory for the clipboard.".into());
        }
        std::ptr::copy_nonoverlapping(bytes.as_ptr(), data as *mut u8, bytes.len());
        let _ = GlobalUnlock(global);
        // On success the clipboard owns the memory; on failure it's still Pebble's to free.
        SetClipboardData(format, Some(HANDLE(global.0))).map(|_| ()).map_err(|e| {
            let _ = GlobalFree(Some(global));
            e.to_string()
        })
    }
}

fn utf16(text: &str) -> Vec<u8> {
    text.encode_utf16().chain([0]).flat_map(u16::to_le_bytes).collect()
}

/// Replace the (open) clipboard with `text`; `private` keeps it out of the history (Win+V) and cloud sync.
fn set_text(_open: &Open, text: &str, private: bool) -> Result<(), String> {
    unsafe { EmptyClipboard() }.map_err(|e| e.to_string())?;
    put(CF_UNICODETEXT, &utf16(text))?;
    if private {
        unsafe {
            let exclude = RegisterClipboardFormatW(w!("ExcludeClipboardContentFromMonitorProcessing"));
            let history = RegisterClipboardFormatW(w!("CanIncludeInClipboardHistory"));
            let cloud = RegisterClipboardFormatW(w!("CanUploadToCloudClipboard"));
            let _ = put(exclude, &[0]);
            let _ = put(history, &0u32.to_le_bytes());
            let _ = put(cloud, &0u32.to_le_bytes());
        }
    }
    Ok(())
}

/// Copy `text` for the writer to paste themselves.
pub fn copy(text: &str) -> Result<(), String> {
    let open = Open::new()?;
    set_text(&open, text, false)
}

/// Give the clipboard back, unless another app has copied since Pebble took it.
fn give_back(saved: Snapshot) {
    let Ok(open) = Open::new() else { return };
    if open.still_ours() && unsafe { EmptyClipboard() }.is_ok() {
        restore(&open, saved);
    }
}

/// Paste `text` over the app's selection, then give the clipboard back as it was.
/// `ready` is asked right before Ctrl+V whether the same box still has focus;
/// the clipboard goes back once `look` (what the box shows at its caret) says the
/// app has pasted, or after `PASTE_WAIT` (never sooner when `look` can't tell).
pub fn paste(text: &str, ready: impl Fn() -> bool, look: impl Fn() -> Option<AtCaret>) -> Result<(), String> {
    let saved = {
        let open = Open::new()?;
        let saved = save(&open);
        if let Err(error) = set_text(&open, text, true) {
            if unsafe { EmptyClipboard() }.is_ok() {
                restore(&open, saved);
            }
            return Err(error);
        }
        saved
    };
    if !ready() {
        give_back(saved);
        return Err("Go back to the text you were writing, then try again.".into());
    }
    // The last moment another app could have copied: Ctrl+V would paste that instead.
    if !Open::new().is_ok_and(|open| open.still_ours()) {
        return Err("Another app used the clipboard just then. Try again.".into());
    }
    let was = look();
    let v = VIRTUAL_KEY(b'V' as u16);
    let none = KEYBD_EVENT_FLAGS(0);
    let sent = input::keys(&[(VK_CONTROL, none), (v, none), (v, KEYEVENTF_KEYUP), (VK_CONTROL, KEYEVENTF_KEYUP)]);
    if sent.is_ok() {
        let until = Instant::now() + PASTE_WAIT;
        loop {
            std::thread::sleep(PASTE_POLL);
            let done = was.as_ref().is_some_and(|was| look().is_some_and(|now| landed(was, &now, text)));
            if done || Instant::now() > until {
                break;
            }
        }
    }
    give_back(saved);
    sent
}
