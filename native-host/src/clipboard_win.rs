use sha2::{Digest, Sha256};
use windows::Win32::Foundation::{HANDLE, HWND};
use windows::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, GetClipboardData, OpenClipboard, SetClipboardData,
};
use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
use windows::Win32::Graphics::Gdi::{
    CreateCompatibleDC, DeleteDC, GetDIBits, GetDC, ReleaseDC, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
    HBITMAP,
};
use windows::Win32::System::Ole::{CF_DIB, CF_UNICODETEXT};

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

pub fn read_image_png() -> Option<(String, String)> {
    unsafe {
        if OpenClipboard(Some(HWND::default())).is_err() {
            return None;
        }
        let handle = GetClipboardData(CF_DIB.0 as u32).ok();
        let Some(handle) = handle else {
            let _ = CloseClipboard();
            return None;
        };
        let locked = GlobalLock(windows::Win32::Foundation::HGLOBAL(handle.0));
        if locked.is_null() {
            let _ = CloseClipboard();
            return None;
        }
        let header = &*(locked as *const BITMAPINFOHEADER);
        let width = header.biWidth;
        let height = header.biHeight.abs();
        if width <= 0 || height <= 0 || header.biBitCount < 24 {
            let _ = GlobalUnlock(windows::Win32::Foundation::HGLOBAL(handle.0));
            let _ = CloseClipboard();
            return None;
        }
        let header_size = header.biSize as usize;
        let stride = ((width * i32::from(header.biBitCount) + 31) / 32) * 4;
        let pixels_ptr = (locked as *const u8).add(header_size);
        let mut rgba = vec![0u8; (width * height * 4) as usize];
        for y in 0..height {
            let src_y = if header.biHeight > 0 { height - 1 - y } else { y };
            for x in 0..width {
                let src = pixels_ptr.add((src_y * stride + x * i32::from(header.biBitCount) / 8) as usize);
                let dst = ((y * width + x) * 4) as usize;
                rgba[dst] = *src.add(2);
                rgba[dst + 1] = *src.add(1);
                rgba[dst + 2] = *src;
                rgba[dst + 3] = 255;
            }
        }
        let _ = GlobalUnlock(windows::Win32::Foundation::HGLOBAL(handle.0));
        let _ = CloseClipboard();
        let image = image::RgbaImage::from_raw(width as u32, height as u32, rgba)?;
        let mut png = Vec::new();
        image::DynamicImage::ImageRgba8(image)
            .write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)
            .ok()?;
        let digest = Sha256::digest(&png);
        let id = digest.iter().map(|byte| format!("{byte:02x}")).collect::<String>();
        let encoded = base64::Engine::encode(&base64::engine::general_purpose::STANDARD, &png);
        Some((id, encoded))
    }
}

#[allow(dead_code)]
fn unused_bitmap_helpers() {
    let _ = (
        CreateCompatibleDC,
        DeleteDC,
        GetDIBits,
        GetDC,
        ReleaseDC,
        BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER::default(),
            ..Default::default()
        },
        BI_RGB,
        DIB_RGB_COLORS,
        HBITMAP::default(),
    );
}
