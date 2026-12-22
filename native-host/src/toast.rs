use crate::engine::format_duration_zh;
use crate::ipc::HostCommand;
use std::sync::mpsc::{self, Receiver, Sender};
use std::thread;
use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::Graphics::Gdi::{CreateSolidBrush, GetDC, ReleaseDC, SetBkMode, SetTextColor, TextOutW, TRANSPARENT};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, GetSystemMetrics, LoadCursorW, PeekMessageW, RegisterClassW,
    SetWindowPos, ShowWindow, TranslateMessage, CS_HREDRAW, CS_VREDRAW, IDC_ARROW, MSG, PM_REMOVE, SM_CXSCREEN,
    SM_CYSCREEN, SW_HIDE, SW_SHOW, WM_LBUTTONUP, WM_PAINT, WNDCLASSW, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_POPUP,
    HWND_TOPMOST, SWP_SHOWWINDOW,
};
use windows::core::PCWSTR;

enum ToastCommand {
    ShowPreRest { remaining_ms: u64 },
    HidePreRest,
    ShowShutdown { label: String, remaining_ms: u64 },
    HideShutdown,
}

pub struct NativeToasts {
    sender: Sender<ToastCommand>,
}

impl NativeToasts {
    pub fn start(commands: Sender<HostCommand>) -> Self {
        let (sender, receiver) = mpsc::channel();
        thread::spawn(move || toast_thread(receiver, commands));
        Self { sender }
    }

    pub fn show_prerest(&self, remaining_ms: u64) {
        let _ = self.sender.send(ToastCommand::ShowPreRest { remaining_ms });
    }

    pub fn hide_prerest(&self) {
        let _ = self.sender.send(ToastCommand::HidePreRest);
    }

    pub fn show_shutdown(&self, label: String, remaining_ms: u64) {
        let _ = self.sender.send(ToastCommand::ShowShutdown { label, remaining_ms });
    }

    pub fn hide_shutdown(&self) {
        let _ = self.sender.send(ToastCommand::HideShutdown);
    }
}

fn toast_thread(receiver: Receiver<ToastCommand>, commands: Sender<HostCommand>) {
    register_class("MyPocketPreRestToast");
    register_class("MyPocketShutdownToast");
    let mut prerest = None;
    let mut shutdown = None;
    let mut prerest_text = String::new();
    let mut shutdown_text = String::new();
    loop {
        while let Ok(command) = receiver.try_recv() {
            match command {
                ToastCommand::ShowPreRest { remaining_ms } => {
                    prerest_text = format!("还有 {} 进入强制休息", format_duration_zh(remaining_ms));
                    if prerest.is_none() {
                        prerest = Some(create_toast("MyPocketPreRestToast", "休息前提醒", 360, 120));
                    }
                    if let Some(hwnd) = prerest {
                        unsafe {
                            let _ = ShowWindow(hwnd, SW_SHOW);
                        }
                    }
                }
                ToastCommand::HidePreRest => {
                    if let Some(hwnd) = prerest.take() {
                        unsafe {
                            let _ = ShowWindow(hwnd, SW_HIDE);
                        }
                    }
                }
                ToastCommand::ShowShutdown { label, remaining_ms } => {
                    shutdown_text = format!("将在 {label} 关机 · 还剩 {}", format_duration_zh(remaining_ms));
                    if shutdown.is_none() {
                        shutdown = Some(create_toast("MyPocketShutdownToast", "关机提醒", 380, 120));
                    }
                    if let Some(hwnd) = shutdown {
                        unsafe {
                            let _ = ShowWindow(hwnd, SW_SHOW);
                        }
                    }
                }
                ToastCommand::HideShutdown => {
                    if let Some(hwnd) = shutdown.take() {
                        unsafe {
                            let _ = ShowWindow(hwnd, SW_HIDE);
                        }
                    }
                }
            }
        }
        unsafe {
            let mut message = MSG::default();
            while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).into() {
                if message.message == WM_LBUTTONUP {
                    if Some(message.hwnd) == prerest {
                        let _ = commands.send(HostCommand::HidePreRest);
                    }
                    if Some(message.hwnd) == shutdown {
                        let _ = commands.send(HostCommand::HideShutdown);
                    }
                }
                let _ = TranslateMessage(&message);
                DispatchMessageW(&message);
            }
        }
        if let Some(hwnd) = prerest {
            paint_toast(hwnd, "休息前提醒", &prerest_text, "点一下关闭");
        }
        if let Some(hwnd) = shutdown {
            paint_toast(hwnd, "关机提醒", &shutdown_text, "点一下关闭");
        }
        thread::sleep(std::time::Duration::from_millis(250));
    }
}

fn register_class(name: &str) {
    let class_name = wide(name);
    unsafe {
        let wnd_class = WNDCLASSW {
            style: CS_HREDRAW | CS_VREDRAW,
            lpfnWndProc: Some(toast_wnd_proc),
            hInstance: GetModuleHandleW(None).unwrap_or_default().into(),
            lpszClassName: PCWSTR(class_name.as_ptr()),
            hCursor: LoadCursorW(None, IDC_ARROW).unwrap_or_default(),
            hbrBackground: CreateSolidBrush(COLORREF(0x00fcfaf8)),
            ..Default::default()
        };
        RegisterClassW(&wnd_class);
    }
}

fn create_toast(class_name: &str, title: &str, width: i32, height: i32) -> HWND {
    unsafe {
        let screen_w = GetSystemMetrics(SM_CXSCREEN);
        let screen_h = GetSystemMetrics(SM_CYSCREEN);
        let class_wide = wide(class_name);
        let title_wide = wide(title);
        let hwnd = CreateWindowExW(
            WS_EX_TOPMOST | WS_EX_TOOLWINDOW,
            PCWSTR(class_wide.as_ptr()),
            PCWSTR(title_wide.as_ptr()),
            WS_POPUP,
            screen_w - width - 24,
            screen_h - height - 72,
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
        let _ = SetWindowPos(hwnd, Some(HWND_TOPMOST), screen_w - width - 24, screen_h - height - 72, width, height, SWP_SHOWWINDOW);
        hwnd
    }
}

fn paint_toast(hwnd: HWND, title: &str, body: &str, hint: &str) {
    unsafe {
        let hdc = GetDC(Some(hwnd));
        let _ = SetBkMode(hdc, TRANSPARENT);
        let _ = SetTextColor(hdc, COLORREF(0x00403124));
        let title_wide = wide(title);
        let body_wide = wide(body);
        let hint_wide = wide(hint);
        let _ = TextOutW(hdc, 16, 16, &title_wide[..title_wide.len() - 1]);
        let _ = TextOutW(hdc, 16, 48, &body_wide[..body_wide.len() - 1]);
        let _ = TextOutW(hdc, 16, 80, &hint_wide[..hint_wide.len() - 1]);
        let _ = ReleaseDC(Some(hwnd), hdc);
    }
}

unsafe extern "system" fn toast_wnd_proc(hwnd: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    unsafe { DefWindowProcW(hwnd, message, wparam, lparam) }
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}
