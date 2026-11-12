//! Reading the SAFEARRAYs UI Automation hands back.

use windows::Win32::System::Com::SAFEARRAY;
use windows::Win32::System::Ole::{SafeArrayAccessData, SafeArrayDestroy, SafeArrayGetUBound, SafeArrayUnaccessData};

/// The values of a one-dimensional SAFEARRAY of doubles, which is then freed.
pub unsafe fn doubles(array: *mut SAFEARRAY) -> Vec<f64> {
    if array.is_null() {
        return Vec::new();
    }
    unsafe {
        let mut out = Vec::new();
        if let Ok(upper) = SafeArrayGetUBound(array, 1) {
            let mut data = std::ptr::null_mut();
            if SafeArrayAccessData(array, &mut data).is_ok() {
                let len = (upper + 1).max(0) as usize;
                out.extend_from_slice(std::slice::from_raw_parts(data as *const f64, len));
                let _ = SafeArrayUnaccessData(array);
            }
        }
        let _ = SafeArrayDestroy(array);
        out
    }
}
