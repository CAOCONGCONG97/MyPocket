mod clipboard_win;
mod data;
mod engine;
mod http;
mod ipc;
mod ops;
mod oscrypt;
mod overlay;
mod scan;
mod shutdown;
mod toast;
mod totp;

use crate::data::HostData;
use crate::engine::RestEngine;
use crate::http::{start_http, SharedHost};
use crate::ipc::{tick_runtime, HostCommand};
use std::collections::HashMap;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use tao::dpi::{LogicalSize, PhysicalPosition};
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder};
use tao::platform::windows::WindowBuilderExtWindows;
use tao::window::{Window, WindowBuilder, WindowId};
use tray_icon::menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tray_icon::{Icon, TrayIconBuilder};
use wry::{WebContext, WebView, WebViewBuilder};

struct LiveWindow {
    window: Window,
    webview: WebView,
    kind: String,
}

fn main() {
    if !acquire_single_instance() {
        return;
    }

    let repo_root = find_repo_root();
    let renderer_dir = resolve_renderer_dir(&repo_root);
    let data_dir = resolve_data_dir();
    seed_data_dir(&data_dir);
    let webview_dir = local_app_data().join("mypocket-native-webview");
    let _ = fs::create_dir_all(&webview_dir);

    let host_data = HostData::open(data_dir.clone());
    let engine = RestEngine::new(host_data.engine_config());
    let shared = Arc::new(Mutex::new(SharedHost {
        data: host_data,
        engine,
        prerest_remaining_ms: None,
        shutdown_label: None,
        shutdown_remaining_ms: None,
        shutdown_runtime: crate::shutdown::ShutdownRuntime::from_settings(&HostData::open(data_dir.clone()).settings()),
    }));
    let events = Arc::new(crate::http::EventHub::new());

    let (command_tx, command_rx) = mpsc::channel::<HostCommand>();
    let bridge_js = load_bridge_js(&repo_root);
    let port = start_http(renderer_dir, bridge_js, shared.clone(), command_tx.clone(), events.clone()).expect("本地页面服务启动失败");
    println!("mypocket-host listening on 127.0.0.1:{port}");
    println!("data dir {}", data_dir.display());

    if std::env::var("MYPOCKET_START_REST").ok().as_deref() == Some("1") {
        let _ = command_tx.send(HostCommand::StartRest);
    }

    let event_loop = EventLoopBuilder::<HostCommand>::with_user_event().build();
    let proxy = event_loop.create_proxy();
    thread::spawn({
        let proxy = proxy.clone();
        move || {
            while let Ok(command) = command_rx.recv() {
                let _ = proxy.send_event(command);
            }
        }
    });

    thread::spawn({
        let shared = shared.clone();
        let command_tx = command_tx.clone();
        let events = events.clone();
        move || loop {
            thread::sleep(Duration::from_secs(1));
            if let Ok(mut host) = shared.lock() {
                crate::ipc::poll_clipboard(&mut host.data);
                let crate::http::SharedHost { data, engine, prerest_remaining_ms, shutdown_runtime, .. } = &mut *host;
                tick_runtime(data, engine, &command_tx);
                crate::ipc::tick_shutdown(data, shutdown_runtime, &command_tx, &events);
                let snapshot = engine.snapshot();
                *prerest_remaining_ms = if snapshot.pre_rest_warning { Some(snapshot.work_remaining_ms) } else { None };
                if let Some(remaining) = *prerest_remaining_ms {
                    events.broadcast("prerest:state", serde_json::json!({ "remainingMs": remaining }));
                }
                events.broadcast("overlay:state", serde_json::to_value(&snapshot).unwrap_or(serde_json::json!({})));
            }
        }
    });

    let tray_menu = Menu::new();
    let open_item = MenuItem::new("打开私人口袋", true, None);
    let rest_item = MenuItem::new("立即休息", true, None);
    let quit_item = MenuItem::new("退出", true, None);
    let _ = tray_menu.append(&open_item);
    let _ = tray_menu.append(&rest_item);
    let _ = tray_menu.append(&PredefinedMenuItem::separator());
    let _ = tray_menu.append(&quit_item);
    let tray_icon = load_tray_icon(&repo_root);
    let _tray = TrayIconBuilder::new()
        .with_menu(Box::new(tray_menu))
        .with_tooltip("私人口袋")
        .with_icon(tray_icon)
        .build()
        .expect("托盘创建失败");

    let open_id = open_item.id().clone();
    let rest_id = rest_item.id().clone();
    let quit_id = quit_item.id().clone();
    thread::spawn({
        let proxy = proxy.clone();
        move || loop {
            if let Ok(event) = MenuEvent::receiver().recv() {
                if event.id == open_id {
                    let _ = proxy.send_event(HostCommand::OpenHome);
                } else if event.id == rest_id {
                    let _ = proxy.send_event(HostCommand::StartRest);
                } else if event.id == quit_id {
                    let _ = proxy.send_event(HostCommand::Quit);
                }
            }
        }
    });

    let mut web_context = Some(WebContext::new(Some(webview_dir)));
    let mut windows: HashMap<WindowId, LiveWindow> = HashMap::new();
    let mut home_id: Option<WindowId> = None;
    let mut prerest_id: Option<WindowId> = None;
    let mut shutdown_id: Option<WindowId> = None;
    let mut overlay_ids: Vec<WindowId> = Vec::new();

    let _ = proxy.send_event(HostCommand::OpenHome);

    event_loop.run(move |event, target, control_flow| {
        *control_flow = ControlFlow::Wait;
        match event {
            Event::UserEvent(HostCommand::OpenHome) => {
                if let Some(id) = home_id {
                    if let Some(live) = windows.get(&id) {
                        live.window.set_visible(true);
                        live.window.set_focus();
                        return;
                    }
                }
                if web_context.is_none() {
                    web_context = Some(WebContext::new(Some(local_app_data().join("mypocket-native-webview"))));
                }
                if let Some(context) = web_context.as_mut() {
                    match create_webview_window(
                        target,
                        context,
                        port,
                        "settings",
                        "",
                        "私人口袋",
                        920,
                        900,
                        shared.lock().ok().and_then(|host| host.data.window_bounds()),
                    ) {
                        Ok(live) => {
                            home_id = Some(live.window.id());
                            windows.insert(live.window.id(), live);
                        }
                        Err(error) => eprintln!("打开首页失败: {error}"),
                    }
                }
            }
            Event::UserEvent(HostCommand::OpenPage {
                page,
                query,
                title,
                width,
                height,
            }) => {
                if web_context.is_none() {
                    web_context = Some(WebContext::new(Some(local_app_data().join("mypocket-native-webview"))));
                }
                if let Some(context) = web_context.as_mut() {
                    match create_webview_window(target, context, port, &page, &query, &title, width, height, None) {
                        Ok(live) => {
                            windows.insert(live.window.id(), live);
                        }
                        Err(error) => eprintln!("打开工具窗失败: {error}"),
                    }
                }
            }
            Event::UserEvent(HostCommand::FitHome { content_height }) => {
                if let Some(id) = home_id {
                    if let Some(live) = windows.get(&id) {
                        let current = live.window.inner_size();
                        let next_height = content_height.max(480).min(1400);
                        if next_height > current.height {
                            live.window.set_inner_size(LogicalSize::new(current.width as f64, next_height as f64));
                        }
                    }
                }
            }
            Event::UserEvent(HostCommand::StartRest) => {
                if let Ok(mut host) = shared.lock() {
                    let snapshot = host.engine.snapshot();
                    if snapshot.phase == crate::engine::EnginePhase::Working {
                        let _ = host.engine.start_rest_now();
                    } else {
                        let _ = host.engine.tick();
                    }
                }
                for (id, live) in windows.iter() {
                    if !overlay_ids.contains(id) && Some(*id) != shutdown_id {
                        live.window.set_visible(false);
                    }
                }
                if overlay_ids.is_empty() {
                    if web_context.is_none() {
                        web_context = Some(WebContext::new(Some(local_app_data().join("mypocket-native-webview"))));
                    }
                    if let Some(context) = web_context.as_mut() {
                        for live in create_rest_overlay_windows(target, context, port) {
                            overlay_ids.push(live.window.id());
                            windows.insert(live.window.id(), live);
                        }
                    }
                } else {
                    for id in &overlay_ids {
                        if let Some(live) = windows.get(id) {
                            live.window.set_visible(true);
                            live.window.set_always_on_top(true);
                        }
                    }
                }
            }
            Event::UserEvent(HostCommand::HideRest) => {
                for id in overlay_ids.drain(..) {
                    windows.remove(&id);
                }
                for live in windows.values() {
                    live.window.set_visible(true);
                }
            }
            Event::UserEvent(HostCommand::ShowPreRest { remaining_ms }) => {
                let _ = remaining_ms;
                show_or_create_toast(
                    target,
                    &mut web_context,
                    &mut windows,
                    &mut prerest_id,
                    port,
                    "prerest",
                    "即将休息",
                    360,
                    186,
                    40,
                );
            }
            Event::UserEvent(HostCommand::HidePreRest) => hide_toast(&windows, prerest_id),
            Event::UserEvent(HostCommand::ShowShutdown { label, remaining_ms }) => {
                let _ = (label, remaining_ms);
                show_or_create_toast(
                    target,
                    &mut web_context,
                    &mut windows,
                    &mut shutdown_id,
                    port,
                    "shutdown",
                    "即将关机",
                    380,
                    198,
                    0,
                );
            }
            Event::UserEvent(HostCommand::HideShutdown) => hide_toast(&windows, shutdown_id),
            Event::UserEvent(HostCommand::SetPreRestLayout { layout }) => {
                resize_toast(&windows, prerest_id, 360, if layout == "extend" { 300 } else { 186 }, 40);
            }
            Event::UserEvent(HostCommand::SetShutdownLayout { layout }) => {
                resize_toast(&windows, shutdown_id, 380, if layout == "form" { 320 } else { 198 }, 0);
            }
            Event::UserEvent(HostCommand::TryEmergencySkip { password }) => {
                let _ = password;
            }
            Event::UserEvent(HostCommand::EmergencyFailed) => {}
            Event::UserEvent(HostCommand::ContinueWork) => {}
            Event::UserEvent(HostCommand::Quit) => {
                windows.clear();
                web_context = None;
                *control_flow = ControlFlow::Exit;
            }
            Event::WindowEvent {
                window_id,
                event: WindowEvent::CloseRequested,
                ..
            } => {
                windows.remove(&window_id);
                if home_id == Some(window_id) {
                    home_id = None;
                }
                if windows.is_empty() {
                    // 窗口全关后拆掉 WebView2 环境，托盘宿主继续留着。
                    web_context = None;
                    println!("all windows closed; web context dropped");
                }
            }
            Event::MainEventsCleared => {
                if let Ok(tray_event) = tray_icon::TrayIconEvent::receiver().try_recv() {
                    if matches!(tray_event, tray_icon::TrayIconEvent::DoubleClick { .. }) {
                        let _ = proxy.send_event(HostCommand::OpenHome);
                    }
                }
            }
            _ => {}
        }
    });
}

fn create_rest_overlay_windows(
    target: &tao::event_loop::EventLoopWindowTarget<HostCommand>,
    context: &mut WebContext,
    port: u16,
) -> Vec<LiveWindow> {
    let mut monitors = Vec::new();
    unsafe {
        let _ = windows::Win32::Graphics::Gdi::EnumDisplayMonitors(
            None,
            None,
            Some(enum_monitor),
            windows::Win32::Foundation::LPARAM(&mut monitors as *mut _ as isize),
        );
    }
    if monitors.is_empty() {
        monitors.push((0, 0, 1920, 1080));
    }
    let mut created = Vec::new();
    for (x, y, width, height) in monitors {
        if let Ok(window) = WindowBuilder::new()
            .with_title("强制休息")
            .with_inner_size(LogicalSize::new(width as f64, height as f64))
            .with_position(PhysicalPosition::new(x, y))
            .with_decorations(false)
            .with_always_on_top(true)
            .with_resizable(false)
            .with_skip_taskbar(true)
            .build(target)
        {
            if let Ok(webview) = WebViewBuilder::new_with_web_context(context)
                .with_url(format!("http://127.0.0.1:{port}/overlay/index.html"))
                .build(&window)
            {
                created.push(LiveWindow {
                    window,
                    webview,
                    kind: "overlay".to_string(),
                });
            }
        }
    }
    created
}

unsafe extern "system" fn enum_monitor(
    _monitor: windows::Win32::Graphics::Gdi::HMONITOR,
    _hdc: windows::Win32::Graphics::Gdi::HDC,
    rect: *mut windows::Win32::Foundation::RECT,
    data: windows::Win32::Foundation::LPARAM,
) -> windows::core::BOOL {
    if rect.is_null() {
        return true.into();
    }
    let monitors = unsafe { &mut *(data.0 as *mut Vec<(i32, i32, i32, i32)>) };
    let area = unsafe { *rect };
    monitors.push((area.left, area.top, area.right - area.left, area.bottom - area.top));
    true.into()
}

fn show_or_create_toast(
    target: &tao::event_loop::EventLoopWindowTarget<HostCommand>,
    web_context: &mut Option<WebContext>,
    windows: &mut HashMap<WindowId, LiveWindow>,
    toast_id: &mut Option<WindowId>,
    port: u16,
    page: &str,
    title: &str,
    width: u32,
    height: u32,
    extra_bottom: i32,
) {
    if let Some(id) = *toast_id {
        if let Some(live) = windows.get(&id) {
            live.window.set_visible(true);
            live.window.set_always_on_top(true);
            return;
        }
    }
    if web_context.is_none() {
        *web_context = Some(WebContext::new(Some(local_app_data().join("mypocket-native-webview"))));
    }
    if let Some(context) = web_context.as_mut() {
        if let Ok(live) = create_toast_window(target, context, port, page, title, width, height, extra_bottom) {
            *toast_id = Some(live.window.id());
            windows.insert(live.window.id(), live);
        }
    }
}

fn hide_toast(windows: &HashMap<WindowId, LiveWindow>, toast_id: Option<WindowId>) {
    if let Some(id) = toast_id {
        if let Some(live) = windows.get(&id) {
            live.window.set_visible(false);
        }
    }
}

fn resize_toast(windows: &HashMap<WindowId, LiveWindow>, toast_id: Option<WindowId>, width: u32, height: u32, extra_bottom: i32) {
    if let Some(id) = toast_id {
        if let Some(live) = windows.get(&id) {
            live.window.set_inner_size(LogicalSize::new(width as f64, height as f64));
            place_toast(&live.window, width, height, extra_bottom);
        }
    }
}

fn create_toast_window(
    target: &tao::event_loop::EventLoopWindowTarget<HostCommand>,
    context: &mut WebContext,
    port: u16,
    page: &str,
    title: &str,
    width: u32,
    height: u32,
    extra_bottom: i32,
) -> Result<LiveWindow, String> {
    let window = WindowBuilder::new()
        .with_title(title)
        .with_inner_size(LogicalSize::new(width as f64, height as f64))
        .with_decorations(false)
        .with_always_on_top(true)
        .with_resizable(false)
        .with_skip_taskbar(true)
        .build(target)
        .map_err(|error| error.to_string())?;
    place_toast(&window, width, height, extra_bottom);
    let webview = WebViewBuilder::new_with_web_context(context)
        .with_url(format!("http://127.0.0.1:{port}/{page}/index.html"))
        .build(&window)
        .map_err(|error| error.to_string())?;
    Ok(LiveWindow {
        window,
        webview,
        kind: page.to_string(),
    })
}

fn place_toast(window: &Window, width: u32, height: u32, extra_bottom: i32) {
    use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXSCREEN, SM_CYSCREEN};
    unsafe {
        let screen_w = GetSystemMetrics(SM_CXSCREEN);
        let screen_h = GetSystemMetrics(SM_CYSCREEN);
        let x = screen_w - width as i32 - 16;
        let y = screen_h - height as i32 - 16 - extra_bottom - 40;
        window.set_outer_position(PhysicalPosition::new(x, y));
    }
}

fn create_webview_window(
    target: &tao::event_loop::EventLoopWindowTarget<HostCommand>,
    context: &mut WebContext,
    port: u16,
    page: &str,
    query: &str,
    title: &str,
    width: u32,
    height: u32,
    bounds: Option<(i32, i32, u32, u32)>,
) -> Result<LiveWindow, String> {
    let mut builder = WindowBuilder::new()
        .with_title(title)
        .with_inner_size(LogicalSize::new(width as f64, height as f64))
        .with_min_inner_size(LogicalSize::new(420.0, 480.0));
    if let Some((x, y, saved_width, saved_height)) = bounds {
        builder = builder
            .with_inner_size(LogicalSize::new(saved_width.max(720) as f64, saved_height.max(900) as f64))
            .with_position(PhysicalPosition::new(x, y));
    }
    let window = builder.build(target).map_err(|error| error.to_string())?;
    let url = if query.is_empty() {
        format!("http://127.0.0.1:{port}/{page}/index.html")
    } else {
        format!("http://127.0.0.1:{port}/{page}/index.html?{query}")
    };
    let webview = WebViewBuilder::new_with_web_context(context)
        .with_url(url)
        .build(&window)
        .map_err(|error| error.to_string())?;
    Ok(LiveWindow {
        window,
        webview,
        kind: page.to_string(),
    })
}

fn acquire_single_instance() -> bool {
    use windows::core::w;
    use windows::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS};
    use windows::Win32::System::Threading::CreateMutexW;
    unsafe {
        let handle = CreateMutexW(None, true, w!("Local\\MyPocketNativeHost"));
        if handle.is_err() {
            return false;
        }
        if GetLastError() == ERROR_ALREADY_EXISTS {
            let _ = CloseHandle(handle.unwrap());
            return false;
        }
        true
    }
}

fn resolve_data_dir() -> PathBuf {
    if let Ok(custom) = env::var("MYPOCKET_DATA_DIR") {
        return PathBuf::from(custom);
    }
    local_app_data().join("mypocket-native")
}

fn seed_data_dir(data_dir: &Path) {
    let _ = fs::create_dir_all(data_dir);
    if data_dir.join("Local State").exists() {
        return;
    }
    if let Ok(seed) = env::var("MYPOCKET_SEED_DIR") {
        let _ = copy_dir(Path::new(&seed), data_dir);
    }
}

fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

fn resolve_renderer_dir(repo_root: &Path) -> PathBuf {
    if let Ok(custom) = env::var("MYPOCKET_RENDERER_DIR") {
        return PathBuf::from(custom);
    }
    let installed = repo_root.join("renderer");
    if installed.exists() {
        return installed;
    }
    let built = repo_root.join("out").join("renderer");
    if built.exists() {
        built
    } else {
        repo_root.join("src").join("renderer")
    }
}

fn load_bridge_js(repo_root: &Path) -> String {
    let installed = repo_root.join("native-bridge.js");
    if installed.exists() {
        return fs::read_to_string(installed).unwrap_or_else(|_| "window.pocket = window.pocket || {};".to_string());
    }
    let path = repo_root.join("native-host").join("web").join("native-bridge.js");
    fs::read_to_string(path).unwrap_or_else(|_| "window.pocket = window.pocket || {};".to_string())
}

fn find_repo_root() -> PathBuf {
    if let Ok(custom) = env::var("MYPOCKET_REPO_ROOT") {
        return PathBuf::from(custom);
    }
    if let Ok(exe) = env::current_exe() {
        if let Some(dir) = exe.parent() {
            if dir.join("renderer").exists() || dir.join("resources").exists() {
                return dir.to_path_buf();
            }
        }
    }
    let mut current = env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    for _ in 0..6 {
        if current.join("package.json").exists() && current.join("src").join("renderer").exists() {
            return current;
        }
        if !current.pop() {
            break;
        }
    }
    PathBuf::from(r"C:\Users\caocc\dev\mypocket")
}

fn local_app_data() -> PathBuf {
    env::var("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(r"C:\Users\caocc\AppData\Local"))
}

fn load_tray_icon(repo_root: &Path) -> Icon {
    let png = repo_root.join("resources").join("tray-32.png");
    let fallback = repo_root.join("resources").join("tray.png");
    let path = if png.exists() { png } else { fallback };
    let image = image::open(path).expect("托盘图标读不出").into_rgba8();
    let (width, height) = image.dimensions();
    Icon::from_rgba(image.into_raw(), width, height).expect("托盘图标无效")
}
