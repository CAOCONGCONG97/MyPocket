use crate::data::HostData;
use crate::engine::RestEngine;
use crate::ipc::{handle_ipc, HostCommand};
use serde_json::{Value, json};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex};
use std::thread;
use tiny_http::{Header, Method, Response, Server, StatusCode};

pub struct SharedHost {
    pub data: HostData,
    pub engine: RestEngine,
}

pub fn start_http(
    renderer_dir: PathBuf,
    bridge_js: String,
    shared: Arc<Mutex<SharedHost>>,
    commands: Sender<HostCommand>,
) -> Result<u16, String> {
    let server = Server::http("127.0.0.1:0").map_err(|error| error.to_string())?;
    let port = server.server_addr().to_ip().map(|addr| addr.port()).unwrap_or(0);
    thread::spawn(move || {
        for mut request in server.incoming_requests() {
            let url = request.url().to_string();
            if request.method() == &Method::Post && url.starts_with("/ipc") {
                let mut body = String::new();
                let _ = request.as_reader().read_to_string(&mut body);
                let response = handle_ipc_body(&shared, &commands, &body);
                let _ = request.respond(json_response(response));
                continue;
            }
            if url.starts_with("/events") {
                let payload = "retry: 2000\n\n";
                let response = Response::from_string(payload).with_header(header("Content-Type", "text/event-stream"));
                let _ = request.respond(response);
                continue;
            }
            if url.starts_with("/native-bridge.js") {
                let response = Response::from_string(bridge_js.clone())
                    .with_header(header("Content-Type", "application/javascript; charset=utf-8"));
                let _ = request.respond(response);
                continue;
            }
            let response = serve_static(&renderer_dir, &url);
            let _ = request.respond(response);
        }
    });
    Ok(port)
}

fn handle_ipc_body(shared: &Arc<Mutex<SharedHost>>, commands: &Sender<HostCommand>, body: &str) -> String {
    let parsed: Value = serde_json::from_str(body).unwrap_or(json!({}));
    let ns = parsed.get("ns").and_then(|value| value.as_str()).unwrap_or("");
    let method = parsed.get("method").and_then(|value| value.as_str()).unwrap_or("");
    let args = parsed
        .get("args")
        .and_then(|value| value.as_array())
        .cloned()
        .unwrap_or_default();
    let mut host = match shared.lock() {
        Ok(guard) => guard,
        Err(_) => return json!({ "error": "宿主状态锁失败" }).to_string(),
    };
    let crate::http::SharedHost { data, engine } = &mut *host;
    match handle_ipc(data, engine, commands, ns, method, &args) {
        Ok(result) => json!({ "result": result }).to_string(),
        Err(error) => json!({ "error": error }).to_string(),
    }
}

fn serve_static(renderer_dir: &Path, url: &str) -> Response<std::io::Cursor<Vec<u8>>> {
    let path_only = url.split('?').next().unwrap_or("/");
    let relative = path_only.trim_start_matches('/');
    let file_path = if relative.is_empty() {
        renderer_dir.join("settings").join("index.html")
    } else {
        renderer_dir.join(relative.replace('/', std::path::MAIN_SEPARATOR_STR))
    };
    if !file_path.starts_with(renderer_dir) {
        return Response::from_data(b"forbidden".to_vec()).with_status_code(StatusCode(403));
    }
    match fs::read(&file_path) {
        Ok(mut bytes) => {
            if file_path.extension().and_then(|ext| ext.to_str()) == Some("html") {
                if let Ok(html) = String::from_utf8(bytes.clone()) {
                    bytes = inject_bridge(&html).into_bytes();
                }
            }
            Response::from_data(bytes).with_header(header("Content-Type", mime_of(&file_path)))
        }
        Err(_) => Response::from_data(b"not found".to_vec()).with_status_code(StatusCode(404)),
    }
}

fn inject_bridge(html: &str) -> String {
    if html.contains("/native-bridge.js") {
        return html.to_string();
    }
    html.replacen("<script", "<script src=\"/native-bridge.js\"></script>\n    <script", 1)
}

fn mime_of(path: &Path) -> &'static str {
    match path.extension().and_then(|ext| ext.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" => "application/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "json" => "application/json; charset=utf-8",
        "woff2" => "font/woff2",
        _ => "application/octet-stream",
    }
}

fn json_response(body: String) -> Response<std::io::Cursor<Vec<u8>>> {
    Response::from_string(body).with_header(header("Content-Type", "application/json; charset=utf-8"))
}

fn header(name: &str, value: &str) -> Header {
    Header::from_bytes(name.as_bytes(), value.as_bytes()).unwrap()
}
