use image::{DynamicImage, RgbaImage};
use windows::Win32::Foundation::HWND;
use windows::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits, ReleaseDC,
    SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, SRCCOPY,
};
use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN};

pub fn scan_all_screens() -> Vec<serde_json::Value> {
    let Some(image) = capture_virtual_screen() else {
        return Vec::new();
    };
    decode_otpauth(&image)
        .into_iter()
        .map(|uri| serde_json::json!({ "uri": uri, "displayId": "all", "displayLabel": "全部屏幕" }))
        .collect()
}

pub fn scan_image_file(path: &str) -> Option<String> {
    let image = image::open(path).ok()?;
    decode_otpauth(&image).into_iter().next()
}

pub fn scan_region(x: i32, y: i32, width: i32, height: i32) -> Option<String> {
    let image = capture_region(x, y, width, height)?;
    decode_otpauth(&image).into_iter().next()
}

fn decode_otpauth(image: &DynamicImage) -> Vec<String> {
    let gray = image.to_luma8();
    let mut prepared = rqrr::PreparedImage::prepare(gray);
    prepared
        .detect_grids()
        .into_iter()
        .filter_map(|grid| grid.decode().ok().map(|item| item.1))
        .filter(|text| text.starts_with("otpauth://"))
        .collect()
}

fn capture_virtual_screen() -> Option<DynamicImage> {
    unsafe {
        let x = GetSystemMetrics(SM_XVIRTUALSCREEN);
        let y = GetSystemMetrics(SM_YVIRTUALSCREEN);
        let width = GetSystemMetrics(SM_CXVIRTUALSCREEN);
        let height = GetSystemMetrics(SM_CYVIRTUALSCREEN);
        capture_region(x, y, width, height)
    }
}

fn capture_region(x: i32, y: i32, width: i32, height: i32) -> Option<DynamicImage> {
    if width <= 0 || height <= 0 {
        return None;
    }
    unsafe {
        let screen = GetDC(Some(HWND::default()));
        let memory = CreateCompatibleDC(Some(screen));
        let bitmap = CreateCompatibleBitmap(screen, width, height);
        let old = SelectObject(memory, bitmap.into());
        let _ = BitBlt(memory, 0, 0, width, height, Some(screen), x, y, SRCCOPY);
        let mut info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width,
                biHeight: -height,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut pixels = vec![0u8; (width * height * 4) as usize];
        let copied = GetDIBits(
            memory,
            bitmap,
            0,
            height as u32,
            Some(pixels.as_mut_ptr() as *mut _),
            &mut info,
            DIB_RGB_COLORS,
        );
        SelectObject(memory, old);
        let _ = DeleteObject(bitmap.into());
        let _ = DeleteDC(memory);
        let _ = ReleaseDC(Some(HWND::default()), screen);
        if copied == 0 {
            return None;
        }
        for chunk in pixels.chunks_exact_mut(4) {
            chunk.swap(0, 2);
        }
        let rgba = RgbaImage::from_raw(width as u32, height as u32, pixels)?;
        Some(DynamicImage::ImageRgba8(rgba))
    }
}
