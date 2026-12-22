use crate::engine::{EnginePhase, EngineSnapshot, format_duration_zh};
use crate::ipc::HostCommand;
use image::GenericImageView;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, Sender};
use std::thread;
use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{
    BeginPaint, CreateCompatibleBitmap, CreateCompatibleDC, CreateFontW, CreateSolidBrush, DEFAULT_CHARSET,
    DEFAULT_QUALITY, DeleteObject, EndPaint, EnumDisplayMonitors, FillRect, GetDC, HBITMAP, HDC, InvalidateRect,
    OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, PAINTSTRUCT, ReleaseDC, SRCCOPY, SelectObject, SetBkMode, SetTextColor,
    StretchBlt, TRANSPARENT, TextOutW, UpdateWindow,
};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, GetClientRect,
    GetSystemMetrics, LoadCursorW, PeekMessageW, RegisterClassW, SetWindowPos, ShowWindow, TranslateMessage,
    CS_HREDRAW, CS_VREDRAW, IDC_ARROW, MSG, PM_REMOVE, SM_CXSCREEN, SM_CYSCREEN, SW_HIDE, SW_SHOW,
    WM_PAINT, WNDCLASSW, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_POPUP, HWND_TOPMOST,
    SWP_NOACTIVATE, SWP_SHOWWINDOW,
};
use windows::core::PCWSTR;

const SCENE_FILES: [&str; 4] = ["rest-lake.jpg", "rest-coast.jpg", "rest-forest.jpg", "rest-hills.jpg"];

enum OverlayCommand {
    Show(EngineSnapshot),
    Hide,
    EmergencyFailed,
}

struct OverlayWindow {
    hwnd: HWND,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
}

struct SceneBitmap {
    hdc: HDC,
    bitmap: HBITMAP,
    width: i32,
    height: i32,
}

/// 强制休息改走原生置顶窗，避免再为每块屏拉起一个网页进程。
pub struct NativeOverlay {
    sender: Sender<OverlayCommand>,
}

impl NativeOverlay {
    pub fn start(scene_dir: PathBuf, commands: Sender<HostCommand>) -> Self {
        let (sender, receiver) = mpsc::channel();
        thread::spawn(move || overlay_thread(scene_dir, receiver, commands));
        Self { sender }
    }

    pub fn show(&self, snapshot: EngineSnapshot) {
        let _ = self.sender.send(OverlayCommand::Show(snapshot));
    }

    pub fn hide(&self) {
        let _ = self.sender.send(OverlayCommand::Hide);
    }

    pub fn emergency_failed(&self) {
        let _ = self.sender.send(OverlayCommand::EmergencyFailed);
    }
}

fn overlay_thread(scene_dir: PathBuf, receiver: Receiver<OverlayCommand>, commands: Sender<HostCommand>) {
    let _ = OVERLAY_COMMANDS.set(commands.clone());
    let class_name = wide("MyPocketNativeRestOverlay");
    unsafe {
        let instance = GetModuleHandleW(None).unwrap_or_default();
        let wnd_class = WNDCLASSW {
            style: CS_HREDRAW | CS_VREDRAW,
            lpfnWndProc: Some(overlay_wnd_proc),
            hInstance: instance.into(),
            lpszClassName: PCWSTR(class_name.as_ptr()),
            hCursor: LoadCursorW(None, IDC_ARROW).unwrap_or_default(),
            hbrBackground: CreateSolidBrush(COLORREF(0x00403124)),
            ..Default::default()
        };
        RegisterClassW(&wnd_class);
    }

    let mut windows: Vec<OverlayWindow> = Vec::new();
    let mut scene_index: usize = 0;
    let mut scene = load_scene(&scene_dir, SCENE_FILES[0]);
    let mut snapshot = EngineSnapshot {
        phase: EnginePhase::Working,
        work_elapsed_ms: 0,
        work_remaining_ms: 0,
        rest_remaining_ms: 0,
        pre_rest_warning: false,
        work_bonus_ms: 0,
        session_paused: false,
    };
    let mut visible = false;

    loop {
        while let Ok(command) = receiver.try_recv() {
            match command {
                OverlayCommand::Show(next) => {
                    snapshot = next;
                    if !visible {
                        scene_index = (scene_index + 1) % SCENE_FILES.len();
                        scene = load_scene(&scene_dir, SCENE_FILES[scene_index]);
                        windows = create_overlay_windows();
                        visible = true;
                    }
                    for window in &windows {
                        unsafe {
                            let _ = InvalidateRect(Some(window.hwnd), None, true);
                        }
                    }
                }
                OverlayCommand::Hide => {
                    hide_password_window();
                    for window in windows.drain(..) {
                        unsafe {
                            let _ = ShowWindow(window.hwnd, SW_HIDE);
                        }
                    }
                    visible = false;
                }
                OverlayCommand::EmergencyFailed => {
                    set_password_error("密码错误");
                }
            }
        }

        unsafe {
            let mut message = MSG::default();
            while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).into() {
                let _ = TranslateMessage(&message);
                DispatchMessageW(&message);
            }
        }

        if visible {
            unsafe {
                LAST_PHASE_CONTINUE = snapshot.phase == EnginePhase::AwaitContinue;
            }
            paint_all(&windows, scene.as_ref(), &snapshot);
            thread::sleep(std::time::Duration::from_millis(250));
        } else {
            thread::sleep(std::time::Duration::from_millis(200));
        }
        let _ = scene_index;
        let _ = commands;
    }
}

unsafe extern "system" fn overlay_wnd_proc(hwnd: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    match message {
        WM_PAINT => {
            let mut paint = PAINTSTRUCT::default();
            let _ = BeginPaint(hwnd, &mut paint);
            let _ = EndPaint(hwnd, &paint);
            LRESULT(0)
        }
        windows::Win32::UI::WindowsAndMessaging::WM_LBUTTONUP => {
            let x = (lparam.0 & 0xFFFF) as i16 as i32;
            let y = ((lparam.0 >> 16) & 0xFFFF) as i16 as i32;
            handle_overlay_click(hwnd, x, y);
            LRESULT(0)
        }
        _ => DefWindowProcW(hwnd, message, wparam, lparam),
    }
}

fn create_overlay_windows() -> Vec<OverlayWindow> {
    let mut monitors = Vec::new();
    unsafe {
        let _ = EnumDisplayMonitors(None, None, Some(enum_monitor), LPARAM(&mut monitors as *mut _ as isize));
    }
    if monitors.is_empty() {
        unsafe {
            monitors.push((0, 0, GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN)));
        }
    }
    let class_name = wide("MyPocketNativeRestOverlay");
    let title = wide("强制休息");
    let mut windows = Vec::new();
    for (x, y, width, height) in monitors {
        unsafe {
            let hwnd = CreateWindowExW(
                WS_EX_TOPMOST | WS_EX_TOOLWINDOW,
                PCWSTR(class_name.as_ptr()),
                PCWSTR(title.as_ptr()),
                WS_POPUP,
                x,
                y,
                width,
                height,
                None,
                None,
                Some(windows::Win32::Foundation::HINSTANCE(
                    GetModuleHandleW(None).unwrap_or_default().0,
                )),
                None,
            )
            .unwrap_or_default();
            let _ = SetWindowPos(hwnd, Some(HWND_TOPMOST), x, y, width, height, SWP_SHOWWINDOW);
            let _ = ShowWindow(hwnd, SW_SHOW);
            let _ = windows::Win32::UI::WindowsAndMessaging::SetForegroundWindow(hwnd);
            let _ = UpdateWindow(hwnd);
            windows.push(OverlayWindow { hwnd, x, y, width, height });
        }
    }
    windows
}

unsafe extern "system" fn enum_monitor(
    _monitor: windows::Win32::Graphics::Gdi::HMONITOR,
    _hdc: HDC,
    rect: *mut RECT,
    data: LPARAM,
) -> windows::core::BOOL {
    if rect.is_null() {
        return true.into();
    }
    let monitors = &mut *(data.0 as *mut Vec<(i32, i32, i32, i32)>);
    let area = *rect;
    monitors.push((area.left, area.top, area.right - area.left, area.bottom - area.top));
    true.into()
}

fn paint_all(windows: &[OverlayWindow], scene: Option<&SceneBitmap>, snapshot: &EngineSnapshot) {
    for window in windows {
        unsafe {
            paint_overlay(window, scene, snapshot);
            let _ = SetWindowPos(
                window.hwnd,
                Some(HWND_TOPMOST),
                window.x,
                window.y,
                window.width,
                window.height,
                SWP_NOACTIVATE | SWP_SHOWWINDOW,
            );
            if !PASSWORD_HWND.0.is_null() {
                let _ = SetWindowPos(
                    PASSWORD_HWND,
                    Some(HWND_TOPMOST),
                    0,
                    0,
                    0,
                    0,
                    SWP_NOACTIVATE | SWP_SHOWWINDOW | windows::Win32::UI::WindowsAndMessaging::SWP_NOMOVE | windows::Win32::UI::WindowsAndMessaging::SWP_NOSIZE,
                );
            }
        }
    }
}

unsafe fn paint_overlay(window: &OverlayWindow, scene: Option<&SceneBitmap>, snapshot: &EngineSnapshot) {
    let hdc = GetDC(Some(window.hwnd));
    let mut client = RECT::default();
    let _ = GetClientRect(window.hwnd, &mut client);
    if let Some(scene) = scene {
        let _ = StretchBlt(
            hdc,
            0,
            0,
            client.right,
            client.bottom,
            Some(scene.hdc),
            0,
            0,
            scene.width,
            scene.height,
            SRCCOPY,
        );
    } else {
        let brush = CreateSolidBrush(COLORREF(0x00765c3e));
        let _ = FillRect(hdc, &client, brush);
        let _ = DeleteObject(brush.into());
    }

    let card_width = 640.min(client.right - 48);
    let card_height = 360;
    let card_left = (client.right - card_width) / 2;
    let card_top = (client.bottom - card_height) / 2;
    let card = RECT {
        left: card_left,
        top: card_top,
        right: card_left + card_width,
        bottom: card_top + card_height,
    };
    let card_brush = CreateSolidBrush(COLORREF(0x00fcfaf8));
    let _ = FillRect(hdc, &card, card_brush);
    let _ = DeleteObject(card_brush.into());

    let _ = SetBkMode(hdc, TRANSPARENT);
    let _ = SetTextColor(hdc, COLORREF(0x00765c3e));
    let eyebrow = wide("强制休息中");
    let _ = TextOutW(hdc, card_left + 220, card_top + 36, &eyebrow[..eyebrow.len() - 1]);

    let countdown = if snapshot.phase == EnginePhase::AwaitContinue {
        "00:00".to_string()
    } else {
        format_clock(snapshot.rest_remaining_ms)
    };
    let font = CreateFontW(
        96,
        0,
        0,
        0,
        700,
        0,
        0,
        0,
        DEFAULT_CHARSET,
        OUT_DEFAULT_PRECIS,
        CLIP_DEFAULT_PRECIS,
        DEFAULT_QUALITY,
        0,
        windows::core::w!("Segoe UI"),
    );
    let old = SelectObject(hdc, font.into());
    let _ = SetTextColor(hdc, COLORREF(0x00403124));
    let countdown_wide = wide(&countdown);
    let _ = TextOutW(hdc, card_left + 180, card_top + 90, &countdown_wide[..countdown_wide.len() - 1]);
    let _ = SelectObject(hdc, old);
    let _ = DeleteObject(font.into());

    let status = if snapshot.phase == EnginePhase::AwaitContinue {
        "休息结束，点托盘或关闭后继续工作".to_string()
    } else {
        format!("请离开屏幕，放松一下 · 还剩 {}", format_duration_zh(snapshot.rest_remaining_ms))
    };
    let status_wide = wide(&status);
    let _ = SetTextColor(hdc, COLORREF(0x00765c3e));
    let _ = TextOutW(hdc, card_left + 80, card_top + 230, &status_wide[..status_wide.len() - 1]);
    let tip = wide("站起来走走，看看远处 6 米外的景物");
    let _ = TextOutW(hdc, card_left + 140, card_top + 270, &tip[..tip.len() - 1]);
    let hint = if snapshot.phase == EnginePhase::AwaitContinue {
        wide("继续工作")
    } else {
        wide("紧急退出…")
    };
    let _ = TextOutW(hdc, card_left + 250, card_top + 310, &hint[..hint.len() - 1]);
    let _ = ReleaseDC(Some(window.hwnd), hdc);
}

fn load_scene(scene_dir: &Path, file_name: &str) -> Option<SceneBitmap> {
    let path = scene_dir.join(file_name);
    let image = image::open(&path).ok()?;
    let rgba = image.to_rgba8();
    let (width, height) = image.dimensions();
    unsafe {
        let screen = GetDC(None);
        let hdc = CreateCompatibleDC(Some(screen));
        let bitmap = CreateCompatibleBitmap(screen, width as i32, height as i32);
        let _ = SelectObject(hdc, bitmap.into());
        for y in 0..height {
            for x in 0..width {
                let pixel = rgba.get_pixel(x, y).0;
                let color = COLORREF(u32::from(pixel[0]) | (u32::from(pixel[1]) << 8) | (u32::from(pixel[2]) << 16));
                let _ = windows::Win32::Graphics::Gdi::SetPixel(hdc, x as i32, y as i32, color);
            }
        }
        let _ = ReleaseDC(None, screen);
        Some(SceneBitmap {
            hdc,
            bitmap,
            width: width as i32,
            height: height as i32,
        })
    }
}

static OVERLAY_COMMANDS: std::sync::OnceLock<Sender<HostCommand>> = std::sync::OnceLock::new();
static mut PASSWORD_HWND: HWND = HWND(std::ptr::null_mut());
static mut PASSWORD_EDIT: HWND = HWND(std::ptr::null_mut());
static mut PASSWORD_ERROR: HWND = HWND(std::ptr::null_mut());
static mut LAST_PHASE_CONTINUE: bool = false;

fn handle_overlay_click(_hwnd: HWND, _x: i32, y: i32) {
    unsafe {
        if LAST_PHASE_CONTINUE {
            if let Some(commands) = OVERLAY_COMMANDS.get() {
                let _ = commands.send(HostCommand::ContinueWork);
            }
            return;
        }
        if y > 200 {
            show_password_window();
        }
    }
}

fn show_password_window() {
    unsafe {
        if !PASSWORD_HWND.0.is_null() {
            let _ = ShowWindow(PASSWORD_HWND, SW_SHOW);
            return;
        }
        register_password_class();
        let class_name = wide("MyPocketEmergencyPassword");
        let title = wide("紧急退出");
        let hwnd = CreateWindowExW(
            WS_EX_TOPMOST | WS_EX_TOOLWINDOW,
            PCWSTR(class_name.as_ptr()),
            PCWSTR(title.as_ptr()),
            windows::Win32::UI::WindowsAndMessaging::WS_OVERLAPPED | windows::Win32::UI::WindowsAndMessaging::WS_CAPTION | windows::Win32::UI::WindowsAndMessaging::WS_SYSMENU,
            640,
            320,
            360,
            200,
            None,
            None,
            Some(windows::Win32::Foundation::HINSTANCE(GetModuleHandleW(None).unwrap_or_default().0)),
            None,
        )
        .unwrap_or_default();
        let edit_class = wide("EDIT");
        let edit = CreateWindowExW(
            Default::default(),
            PCWSTR(edit_class.as_ptr()),
            PCWSTR(wide("").as_ptr()),
            windows::Win32::UI::WindowsAndMessaging::WS_CHILD
                | windows::Win32::UI::WindowsAndMessaging::WS_VISIBLE
                | windows::Win32::UI::WindowsAndMessaging::WS_BORDER
                | windows::Win32::UI::WindowsAndMessaging::WINDOW_STYLE(0x0020),
            24,
            48,
            300,
            28,
            Some(hwnd),
            Some(windows::Win32::UI::WindowsAndMessaging::HMENU(1001 as *mut _)),
            Some(windows::Win32::Foundation::HINSTANCE(GetModuleHandleW(None).unwrap_or_default().0)),
            None,
        )
        .unwrap_or_default();
        let button_class = wide("BUTTON");
        let _ = CreateWindowExW(
            Default::default(),
            PCWSTR(button_class.as_ptr()),
            PCWSTR(wide("确认跳过").as_ptr()),
            windows::Win32::UI::WindowsAndMessaging::WS_CHILD | windows::Win32::UI::WindowsAndMessaging::WS_VISIBLE,
            24,
            96,
            120,
            32,
            Some(hwnd),
            Some(windows::Win32::UI::WindowsAndMessaging::HMENU(1002 as *mut _)),
            Some(windows::Win32::Foundation::HINSTANCE(GetModuleHandleW(None).unwrap_or_default().0)),
            None,
        );
        let _ = CreateWindowExW(
            Default::default(),
            PCWSTR(button_class.as_ptr()),
            PCWSTR(wide("取消").as_ptr()),
            windows::Win32::UI::WindowsAndMessaging::WS_CHILD | windows::Win32::UI::WindowsAndMessaging::WS_VISIBLE,
            160,
            96,
            80,
            32,
            Some(hwnd),
            Some(windows::Win32::UI::WindowsAndMessaging::HMENU(1003 as *mut _)),
            Some(windows::Win32::Foundation::HINSTANCE(GetModuleHandleW(None).unwrap_or_default().0)),
            None,
        );
        let static_class = wide("STATIC");
        let error = CreateWindowExW(
            Default::default(),
            PCWSTR(static_class.as_ptr()),
            PCWSTR(wide("").as_ptr()),
            windows::Win32::UI::WindowsAndMessaging::WS_CHILD | windows::Win32::UI::WindowsAndMessaging::WS_VISIBLE,
            24,
            136,
            300,
            24,
            Some(hwnd),
            None,
            Some(windows::Win32::Foundation::HINSTANCE(GetModuleHandleW(None).unwrap_or_default().0)),
            None,
        )
        .unwrap_or_default();
        PASSWORD_HWND = hwnd;
        PASSWORD_EDIT = edit;
        PASSWORD_ERROR = error;
        let _ = ShowWindow(hwnd, SW_SHOW);
        let _ = windows::Win32::UI::WindowsAndMessaging::SetForegroundWindow(hwnd);
        let _ = windows::Win32::UI::Input::KeyboardAndMouse::SetFocus(Some(edit));
    }
}

fn hide_password_window() {
    unsafe {
        if !PASSWORD_HWND.0.is_null() {
            let _ = ShowWindow(PASSWORD_HWND, SW_HIDE);
        }
    }
}

fn set_password_error(message: &str) {
    unsafe {
        if !PASSWORD_ERROR.0.is_null() {
            let text = wide(message);
            let _ = windows::Win32::UI::WindowsAndMessaging::SetWindowTextW(PASSWORD_ERROR, PCWSTR(text.as_ptr()));
        }
    }
}

fn register_password_class() {
    let class_name = wide("MyPocketEmergencyPassword");
    unsafe {
        let wnd_class = WNDCLASSW {
            style: CS_HREDRAW | CS_VREDRAW,
            lpfnWndProc: Some(password_wnd_proc),
            hInstance: GetModuleHandleW(None).unwrap_or_default().into(),
            lpszClassName: PCWSTR(class_name.as_ptr()),
            hCursor: LoadCursorW(None, IDC_ARROW).unwrap_or_default(),
            hbrBackground: CreateSolidBrush(COLORREF(0x00fcfaf8)),
            ..Default::default()
        };
        RegisterClassW(&wnd_class);
    }
}

unsafe extern "system" fn password_wnd_proc(hwnd: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    match message {
        windows::Win32::UI::WindowsAndMessaging::WM_COMMAND => {
            let control_id = (wparam.0 & 0xFFFF) as u16;
            if control_id == 1002 {
                let password = read_edit_text();
                if let Some(commands) = OVERLAY_COMMANDS.get() {
                    let _ = commands.send(HostCommand::TryEmergencySkip { password });
                }
            } else if control_id == 1003 {
                hide_password_window();
            }
            LRESULT(0)
        }
        windows::Win32::UI::WindowsAndMessaging::WM_CLOSE => {
            hide_password_window();
            LRESULT(0)
        }
        _ => DefWindowProcW(hwnd, message, wparam, lparam),
    }
}

fn read_edit_text() -> String {
    unsafe {
        if PASSWORD_EDIT.0.is_null() {
            return String::new();
        }
        let mut buffer = [0u16; 128];
        let count = windows::Win32::UI::WindowsAndMessaging::GetWindowTextW(PASSWORD_EDIT, &mut buffer);
        String::from_utf16_lossy(&buffer[..count as usize])
    }
}

fn format_clock(ms: u64) -> String {
    let total = ms.div_ceil(1000);
    format!("{:02}:{:02}", total / 60, total % 60)
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}
