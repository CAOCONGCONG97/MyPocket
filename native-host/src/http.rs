use crate::data::HostData;
use crate::engine::RestEngine;
use crate::ipc::{handle_ipc, HostCommand};
use serde_json::{Value, json};
use std::fs;
use std::io::{Read, Result as IoResult};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use tiny_http::{Header, Method, Response, Server, StatusCode};

pub struct SharedHost {
    pub data: HostData,
    pub engine: RestEngine,
    pub prerest_remaining_ms: Option<u64>,
    pub shutdown_label: Option<String>,
    pub shutdown_remaining_ms: Option<u64>,
    pub shutdown_runtime: crate::shutdown::ShutdownRuntime,
}

pub struct EventHub {
    clients: Mutex<Vec<Sender<String>>>,
}

impl EventHub {
    pub fn new() -> Self {
        Self {
            clients: Mutex::new(Vec::new()),
        }
    }

    pub fn subscribe(&self) -> Receiver<String> {
        let (sender, receiver) = mpsc::channel();
        if let Ok(mut clients) = self.clients.lock() {
            clients.push(sender);
        }
        receiver
    }

    pub fn broadcast(&self, channel: &str, data: Value) {
        let payload = format!(
            "data: {}\n\n",
            json!({ "channel": channel, "data": data })
        );
        if let Ok(mut clients) = self.clients.lock() {
            clients.retain(|client| client.send(payload.clone()).is_ok());
        }
    }
}

struct EventReader {
    receiver: Receiver<String>,
    buffer: Vec<u8>,
    offset: usize,
}

impl Read for EventReader {
    fn read(&mut self, output: &mut [u8]) -> IoResult<usize> {
        if self.offset >= self.buffer.len() {
            match self.receiver.recv() {
                Ok(chunk) => {
                    self.buffer = chunk.into_bytes();
                    self.offset = 0;
                }
                Err(_) => return Ok(0),
            }
        }
        let remain = &self.buffer[self.offset..];
        let count = remain.len().min(output.len());
        output[..count].copy_from_slice(&remain[..count]);
        self.offset += count;
        Ok(count)
    }
}

pub fn start_http(
    renderer_dir: PathBuf,
    bridge_js: String,
    shared: Arc<Mutex<SharedHost>>,
    commands: Sender<HostCommand>,
    events: Arc<EventHub>,
) -> Result<u16, String> {
    let server = Server::http("127.0.0.1:0").map_err(|error| error.to_string())?;
    let port = server.server_addr().to_ip().map(|addr| addr.port()).unwrap_or(0);
    thread::spawn(move || {
        for request in server.incoming_requests() {
            let shared = shared.clone();
            let commands = commands.clone();
            let events = events.clone();
            let renderer_dir = renderer_dir.clone();
            let bridge_js = bridge_js.clone();
            thread::spawn(move || handle_request(request, renderer_dir, bridge_js, shared, commands, events));
        }
    });
    Ok(port)
}

fn handle_request(
    mut request: tiny_http::Request,
    renderer_dir: PathBuf,
    bridge_js: String,
    shared: Arc<Mutex<SharedHost>>,
    commands: Sender<HostCommand>,
    events: Arc<EventHub>,
) {
    let url = request.url().to_string();
    if request.method() == &Method::Post && url.starts_with("/ipc") {
        let mut body = String::new();
        let _ = request.as_reader().read_to_string(&mut body);
        let response = handle_ipc_body(&shared, &commands, &body);
        let _ = request.respond(json_response(response));
        return;
    }
    if url.starts_with("/events") {
        let receiver = events.subscribe();
        let reader = EventReader {
            receiver,
            buffer: b"retry: 1000\n\n".to_vec(),
            offset: 0,
        };
        let response = Response::new(
            StatusCode(200),
            vec![header("Content-Type", "text/event-stream"), header("Cache-Control", "no-cache")],
            reader,
            None,
            None,
        );
        let _ = request.respond(response);
        return;
    }
    if url.starts_with("/native-bridge.js") {
        let response = Response::from_string(bridge_js)
            .with_header(header("Content-Type", "application/javascript; charset=utf-8"));
        let _ = request.respond(response);
        return;
    }
    let response = serve_static(&renderer_dir, &url);
    let _ = request.respond(response);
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
    let SharedHost { data, engine, .. } = &mut *host;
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
