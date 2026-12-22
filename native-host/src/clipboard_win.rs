use windows::Win32::Foundation::{HANDLE, HWND};
use windows::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, GetClipboardData, OpenClipboard, SetClipboardData,
};
use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
use windows::Win32::System::Ole::CF_UNICODETEXT;

pub fn write_text(text: &str) -> Result<(), String> {
    unsafe {
        OpenClipboard(Some(HWND::default())).map_err(|_| "打不开剪贴板".to_string())?;
        let _ = EmptyClipboard();
        let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
        let bytes = wide.len() * 2;
        let handle = GlobalAlloc(GMEM_MOVEABLE, bytes).map_err(|_| "剪贴板内存不够".to_string())?;
        let locked = GlobalLock(handle);
        if locked.is_null() {
            let _ = CloseClipboard();
            return Err("剪贴板内存锁不住".to_string());
        }
        std::ptr::copy_nonoverlapping(wide.as_ptr() as *const u8, locked as *mut u8, bytes);
        let _ = GlobalUnlock(handle);
        SetClipboardData(CF_UNICODETEXT.0 as u32, Some(HANDLE(handle.0)))
            .map_err(|_| "写不进剪贴板".to_string())?;
        let _ = CloseClipboard();
        Ok(())
    }
}

pub fn read_text() -> Option<String> {
    unsafe {
        if OpenClipboard(Some(HWND::default())).is_err() {
            return None;
        }
        let handle = GetClipboardData(CF_UNICODETEXT.0 as u32).ok()?;
        let locked = GlobalLock(windows::Win32::Foundation::HGLOBAL(handle.0));
        if locked.is_null() {
            let _ = CloseClipboard();
            return None;
        }
        let mut units = Vec::new();
        let mut cursor = locked as *const u16;
        loop {
            let value = *cursor;
            if value == 0 {
                break;
            }
            units.push(value);
            cursor = cursor.add(1);
        }
        let _ = GlobalUnlock(windows::Win32::Foundation::HGLOBAL(handle.0));
        let _ = CloseClipboard();
        String::from_utf16(&units).ok()
    }
}
