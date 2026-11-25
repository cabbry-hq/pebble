//! Starting with Windows: a value under the writer's own Run key, never the
//! machine's, even when Pebble runs as an administrator.

use std::ffi::c_void;

use windows::Win32::Foundation::ERROR_SUCCESS;
use windows::Win32::System::Registry::{
    HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_BINARY, RRF_RT_REG_SZ, RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW,
};
use windows::core::{HSTRING, w};

const RUN: windows::core::PCWSTR = w!(r"Software\Microsoft\Windows\CurrentVersion\Run");
/// Where Task Manager's Startup page keeps what the writer turned off there.
const APPROVED: windows::core::PCWSTR = w!(r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run");
const NAME: windows::core::PCWSTR = w!("Pebble");

/// Pebble's Run value is there and Task Manager hasn't turned it off.
pub fn enabled() -> bool {
    unsafe {
        let mut size = 0u32;
        if RegGetValueW(HKEY_CURRENT_USER, RUN, NAME, RRF_RT_REG_SZ, None, None, Some(&mut size)) != ERROR_SUCCESS {
            return false;
        }
        // Task Manager's flag: an even first byte is on, odd is off.
        let mut flag = [0u8; 12];
        let mut len = flag.len() as u32;
        let found = RegGetValueW(
            HKEY_CURRENT_USER,
            APPROVED,
            NAME,
            RRF_RT_REG_BINARY,
            None,
            Some(flag.as_mut_ptr() as *mut c_void),
            Some(&mut len),
        );
        found != ERROR_SUCCESS || flag[0] % 2 == 0
    }
}

pub fn set(on: bool) -> Result<(), String> {
    unsafe {
        // Task Manager's own off switch would otherwise outlast this one.
        let _ = RegDeleteKeyValueW(HKEY_CURRENT_USER, APPROVED, NAME);
        if !on {
            let gone = RegDeleteKeyValueW(HKEY_CURRENT_USER, RUN, NAME);
            return if gone == ERROR_SUCCESS || !enabled() { Ok(()) } else { Err(gone.to_hresult().message()) };
        }
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        // Quoted: the path may have spaces ("C:\Program Files\…").
        let command = HSTRING::from(format!("\"{}\"", exe.display()));
        let bytes = (command.len() + 1) * 2;
        let set = RegSetKeyValueW(
            HKEY_CURRENT_USER,
            RUN,
            NAME,
            REG_SZ.0,
            Some(command.as_ptr() as *const c_void),
            bytes as u32,
        );
        if set == ERROR_SUCCESS { Ok(()) } else { Err(set.to_hresult().message()) }
    }
}
