use serde::Serialize;
use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub const WEB_PORT: u16 = 3000;
pub const OCR_PORT: u16 = 8765;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopServiceStatus {
    pub project_root: Option<String>,
    pub web_url: String,
    pub web_ready: bool,
    pub ocr_ready: bool,
    pub web_managed: bool,
    pub ocr_managed: bool,
    pub last_error: Option<String>,
}

struct ManagedChildren {
    project_root: Option<PathBuf>,
    web_port: u16,
    web_child: Option<Child>,
    ocr_child: Option<Child>,
    last_error: Option<String>,
}

pub struct ServiceManager {
    inner: Mutex<ManagedChildren>,
}

impl ServiceManager {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(ManagedChildren {
                project_root: resolve_project_root(),
                web_port: WEB_PORT,
                web_child: None,
                ocr_child: None,
                last_error: None,
            }),
        }
    }

    pub fn web_url(&self) -> String {
        let guard = self.inner.lock().expect("ServiceManager mutex poisoned");
        format!("http://127.0.0.1:{}", guard.web_port)
    }

    pub fn status(&self) -> DesktopServiceStatus {
        let (project_root, web_port, web_managed, ocr_managed, last_error) = {
            let guard = self.inner.lock().expect("ServiceManager mutex poisoned");
            (
                guard.project_root.as_ref().map(|p| p.display().to_string()),
                guard.web_port,
                guard.web_child.is_some(),
                guard.ocr_child.is_some(),
                guard.last_error.clone(),
            )
        };
        DesktopServiceStatus {
            project_root,
            web_url: format!("http://127.0.0.1:{web_port}"),
            web_ready: is_superk_web_ready(web_port),
            ocr_ready: is_port_open(OCR_PORT),
            web_managed,
            ocr_managed,
            last_error,
        }
    }

    pub fn ensure_started(&self, start_web: bool) -> Result<(), String> {
        self.ensure_started_on_ports(start_web, WEB_PORT, OCR_PORT)
    }

    fn ensure_started_on_ports(
        &self,
        start_web: bool,
        web_port: u16,
        ocr_port: u16,
    ) -> Result<(), String> {
        let root = {
            let mut guard = self.inner.lock().expect("ServiceManager mutex poisoned");
            if guard.project_root.is_none() {
                guard.project_root = resolve_project_root();
            }
            guard.project_root.clone()
        };

        let Some(project_root) = root else {
            let msg = "ไม่พบโฟลเดอร์โปรเจกต์ SuperK (.next/standalone/server.js)\nกรุณาตั้งค่า SUPERK_PROJECT_ROOT หรือรัน npm run build ก่อน".to_string();
            self.set_error(Some(msg.clone()));
            return Err(msg);
        };

        let log_dir = project_root.join(".superk-runtime");
        let _ = fs::create_dir_all(&log_dir);

        // Start OCR sidecar if available and ocr_port is not already listening.
        if !is_port_open(ocr_port) {
            if let Some(child) = spawn_ocr_service(&project_root, &log_dir) {
                let mut guard = self.inner.lock().expect("ServiceManager mutex poisoned");
                guard.ocr_child = Some(child);
            }
        }

        // Start Next.js standalone server in release mode unless SuperK is already serving on web_port.
        let mut chosen_port = web_port;
        if start_web {
            if is_superk_web_ready(web_port) {
                let mut guard = self.inner.lock().expect("ServiceManager mutex poisoned");
                guard.web_port = web_port;
                guard.last_error = None;
                return Ok(());
            }

            chosen_port = match find_available_web_port(web_port) {
                Ok(port) => port,
                Err(err) => {
                    self.set_error(Some(err.clone()));
                    return Err(err);
                }
            };

            match spawn_web_server(&project_root, &log_dir, chosen_port) {
                Ok(child) => {
                    let mut guard = self.inner.lock().expect("ServiceManager mutex poisoned");
                    guard.web_port = chosen_port;
                    guard.web_child = Some(child);
                }
                Err(err) => {
                    self.set_error(Some(err.clone()));
                    return Err(err);
                }
            }
        }

        if start_web {
            let deadline = Instant::now() + Duration::from_secs(30);
            while Instant::now() < deadline {
                if is_superk_web_ready(chosen_port) {
                    self.set_error(None);
                    return Ok(());
                }
                if self.web_has_exited() {
                    let msg = format!(
                        "เซิร์ฟเวอร์ SuperK หยุดทำงานระหว่างเริ่มต้น\nตรวจสอบ log ได้ที่: {}",
                        log_dir.join("tauri-web-error.log").display()
                    );
                    self.set_error(Some(msg.clone()));
                    return Err(msg);
                }
                std::thread::sleep(Duration::from_millis(250));
            }
            let msg = format!(
                "SuperK ไม่ตอบสนองบน http://127.0.0.1:{chosen_port} ภายใน 30 วินาที"
            );
            self.set_error(Some(msg.clone()));
            return Err(msg);
        }

        self.set_error(None);
        Ok(())
    }

    pub fn shutdown(&self) {
        let mut guard = self.inner.lock().expect("ServiceManager mutex poisoned");
        if let Some(mut child) = guard.web_child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        if let Some(mut child) = guard.ocr_child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }

    pub fn restart_ocr(&self) -> Result<(), String> {
        let project_root = {
            let mut guard = self.inner.lock().expect("ServiceManager mutex poisoned");
            if let Some(mut child) = guard.ocr_child.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
            if guard.project_root.is_none() {
                guard.project_root = resolve_project_root();
            }
            guard.project_root.clone()
        };

        let Some(root) = project_root else {
            let msg = "ไม่พบโฟลเดอร์โปรเจกต์ SuperK สำหรับรีสตาร์ต OCR service".to_string();
            self.set_error(Some(msg.clone()));
            return Err(msg);
        };

        std::thread::sleep(Duration::from_millis(200));
        let log_dir = root.join(".superk-runtime");
        let _ = fs::create_dir_all(&log_dir);

        if is_port_open(OCR_PORT) {
            terminate_stale_ocr_on_port(OCR_PORT);
            let deadline = Instant::now() + Duration::from_secs(3);
            while Instant::now() < deadline && is_port_open(OCR_PORT) {
                std::thread::sleep(Duration::from_millis(200));
            }
            if is_port_open(OCR_PORT) {
                let msg = format!(
                    "พอร์ต {OCR_PORT} ถูกโปรแกรมอื่นใช้งานอยู่ ไม่สามารถรีสตาร์ต OCR service ได้"
                );
                self.set_error(Some(msg.clone()));
                return Err(msg);
            }
        }

        match spawn_ocr_service(&root, &log_dir) {
            Some(child) => {
                let mut guard = self.inner.lock().expect("ServiceManager mutex poisoned");
                guard.ocr_child = Some(child);
                guard.last_error = None;
                Ok(())
            }
            None => {
                let msg = "ไม่สามารถสตาร์ต Python ocr-service ได้ (ตรวจสอบ ocr-service/.venv)".to_string();
                self.set_error(Some(msg.clone()));
                Err(msg)
            }
        }
    }

    fn set_error(&self, err: Option<String>) {
        let mut guard = self.inner.lock().expect("ServiceManager mutex poisoned");
        guard.last_error = err;
    }

    fn web_has_exited(&self) -> bool {
        let mut guard = self.inner.lock().expect("ServiceManager mutex poisoned");
        if let Some(child) = guard.web_child.as_mut() {
            matches!(child.try_wait(), Ok(Some(_)))
        } else {
            false
        }
    }
}

pub fn is_port_open(port: u16) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok()
}

pub fn is_superk_web_ready(port: u16) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(250)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(500)));

    let req = format!(
        "GET /manifest.webmanifest HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
    );
    if stream.write_all(req.as_bytes()).is_err() {
        return false;
    }

    let mut buf = [0u8; 2048];
    let mut total = 0usize;
    while total < buf.len() {
        match stream.read(&mut buf[total..]) {
            Ok(0) => break,
            Ok(n) => total += n,
            Err(_) => break,
        }
    }
    if total == 0 {
        return false;
    }
    let response = String::from_utf8_lossy(&buf[..total]);
    let status_ok = response.starts_with("HTTP/1.1 200") || response.starts_with("HTTP/1.0 200");
    status_ok && response.contains("SuperK")
}

fn find_available_web_port(preferred: u16) -> Result<u16, String> {
    for port in preferred..=preferred.saturating_add(20) {
        if let Ok(listener) = TcpListener::bind(("127.0.0.1", port)) {
            drop(listener);
            return Ok(port);
        }
    }
    let listener = TcpListener::bind(("127.0.0.1", 0))
        .map_err(|e| format!("ไม่สามารถจองพอร์ตว่างสำหรับ SuperK server ได้: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("ไม่สามารถอ่านพอร์ตว่างสำหรับ SuperK server ได้: {e}"))?
        .port();
    drop(listener);
    Ok(port)
}

fn has_project_markers(dir: &Path) -> bool {
    dir.join(".next").join("standalone").join("server.js").is_file()
        || (dir.join("package.json").is_file() && dir.join("ocr-service").is_dir())
}

fn resolve_project_root() -> Option<PathBuf> {
    if let Ok(env_root) = std::env::var("SUPERK_PROJECT_ROOT") {
        let p = PathBuf::from(env_root);
        if has_project_markers(&p) {
            return Some(p);
        }
    }

    if let Ok(exe) = std::env::current_exe() {
        for ancestor in exe.ancestors().skip(1).take(6) {
            if has_project_markers(ancestor) {
                return Some(ancestor.to_path_buf());
            }
        }
    }

    if let Ok(cwd) = std::env::current_dir() {
        for ancestor in cwd.ancestors().take(4) {
            if has_project_markers(ancestor) {
                return Some(ancestor.to_path_buf());
            }
        }
    }

    None
}

fn open_log_stdio(path: &Path) -> Stdio {
    OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .map(Stdio::from)
        .unwrap_or_else(|_| Stdio::null())
}

fn resolve_runtime_cache_env(cache_root_opt: Option<&str>) -> Vec<(&'static str, PathBuf)> {
    let Some(raw) = cache_root_opt else {
        return Vec::new();
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }
    let cache_root = PathBuf::from(trimmed);
    vec![
        ("SUPERK_CACHE_DIR", cache_root.join("ocr-jobs")),
        ("PADDLE_HOME", cache_root.join("paddle")),
        ("TORCH_HOME", cache_root.join("torch")),
        ("HF_HOME", cache_root.join("huggingface")),
        ("TEMP", cache_root.join("temp")),
    ]
}

fn apply_runtime_cache_env(cmd: &mut Command) {
    // Opt-in external cache root (OPS-F02): never auto-detect host-specific drives
    // like F:\ or force experimental flags (SUPERK_ENABLE_ADAPTIVE_ROI_V2 stays default off).
    let cache_root_env = std::env::var("SUPERK_CACHE_ROOT").ok();
    for (key, dir) in resolve_runtime_cache_env(cache_root_env.as_deref()) {
        let _ = fs::create_dir_all(&dir);
        cmd.env(key, dir);
    }
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
}

fn spawn_web_server(project_root: &Path, log_dir: &Path, port: u16) -> Result<Child, String> {
    let server_js = project_root.join(".next").join("standalone").join("server.js");
    if !server_js.is_file() {
        return Err(format!(
            "ไม่พบไฟล์ {}\nกรุณารัน npm run build ก่อนเปิดแอปเวอร์ชัน Release",
            server_js.display()
        ));
    }

    let mut cmd = Command::new("node");
    cmd.arg(&server_js)
        .current_dir(project_root)
        .env("PORT", port.to_string())
        .env("HOSTNAME", "127.0.0.1")
        .env("SUPERK_PROJECT_ROOT", project_root)
        .stdout(open_log_stdio(&log_dir.join("tauri-web.log")))
        .stderr(open_log_stdio(&log_dir.join("tauri-web-error.log")));

    apply_runtime_cache_env(&mut cmd);

    cmd.spawn()
        .map_err(|e| format!("ไม่สามารถรัน Node.js สำหรับ SuperK server ได้: {e}"))
}

fn spawn_ocr_service(project_root: &Path, log_dir: &Path) -> Option<Child> {
    let ocr_dir = project_root.join("ocr-service");
    let python_exe = if cfg!(target_os = "windows") {
        ocr_dir.join(".venv").join("Scripts").join("python.exe")
    } else {
        ocr_dir.join(".venv").join("bin").join("python")
    };

    if !python_exe.is_file() {
        return None;
    }

    let mut cmd = Command::new(&python_exe);
    cmd.args([
        "-m",
        "uvicorn",
        "app.api:app",
        "--host",
        "127.0.0.1",
        "--port",
        &OCR_PORT.to_string(),
    ])
    .current_dir(&ocr_dir)
    .stdout(open_log_stdio(&log_dir.join("tauri-ocr.log")))
    .stderr(open_log_stdio(&log_dir.join("tauri-ocr-error.log")));

    apply_runtime_cache_env(&mut cmd);

    cmd.spawn().ok()
}

#[cfg(test)]
fn is_superk_ocr_commandline(cmdline: &str) -> bool {
    let lower = cmdline.to_ascii_lowercase();
    lower.contains("app.api:app") && (lower.contains("uvicorn") || lower.contains("ocr-service"))
}

fn terminate_stale_ocr_on_port(port: u16) {
    #[cfg(target_os = "windows")]
    {
        let script = format!(
            "Get-NetTCPConnection -LocalPort {port} -State Listen -ErrorAction SilentlyContinue | \
             ForEach-Object {{ \
               $proc = Get-CimInstance Win32_Process -Filter \"ProcessId = $($_.OwningProcess)\" -ErrorAction SilentlyContinue; \
               if ($proc -and $proc.CommandLine -match 'app\\.api:app' -and ($proc.CommandLine -match 'uvicorn|ocr-service')) {{ \
                 Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue \
               }} \
             }}"
        );
        let mut cmd = Command::new("powershell.exe");
        cmd.args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &script])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW);
        let _ = cmd.status();
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = port;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spawn_http_once(response: &'static str) -> (u16, std::thread::JoinHandle<()>) {
        let listener = TcpListener::bind(("127.0.0.1", 0)).expect("bind test listener");
        let port = listener.local_addr().unwrap().port();
        let handle = std::thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                let mut req_buf = [0u8; 512];
                let _ = stream.read(&mut req_buf);
                let _ = stream.write_all(response.as_bytes());
                let _ = stream.flush();
            }
        });
        (port, handle)
    }

    #[test]
    fn identifies_superk_web_server_and_rejects_foreign_404() {
        let (superk_port, h1) = spawn_http_once(
            "HTTP/1.1 200 OK\r\nContent-Type: application/manifest+json\r\nConnection: close\r\n\r\n{\"name\":\"SuperK Manga Translator\"}",
        );
        let (foreign_port, h2) = spawn_http_once(
            "HTTP/1.1 404 Not Found\r\nX-Powered-By: Express\r\nConnection: close\r\n\r\n{\"status\":\"error\",\"message\":\"ไม่พบ API เส้นทาง GET /\"}",
        );

        assert!(is_superk_web_ready(superk_port));
        assert!(!is_superk_web_ready(foreign_port));

        let _ = h1.join();
        let _ = h2.join();
    }

    #[test]
    fn finds_fallback_port_when_preferred_is_busy() {
        let busy = TcpListener::bind(("127.0.0.1", 0)).expect("bind busy port");
        let busy_port = busy.local_addr().unwrap().port();
        let fallback = find_available_web_port(busy_port).expect("find fallback port");
        assert_ne!(fallback, busy_port);
        drop(busy);
    }

    #[test]
    fn matches_only_superk_ocr_commandlines() {
        assert!(is_superk_ocr_commandline(
            r#""C:\Python\python.exe" "F:\Projects\manga-translator\ocr-service\.venv\Scripts\uvicorn.exe" app.api:app --host 127.0.0.1 --port 8765"#
        ));
        assert!(is_superk_ocr_commandline(
            r#"python -m uvicorn app.api:app --port 8765"#
        ));
        assert!(!is_superk_ocr_commandline(r#"node index.js"#));
        assert!(!is_superk_ocr_commandline(r#"python other_server.py --port 8765"#));
    }

    #[test]
    fn runtime_cache_env_is_opt_in_and_never_forces_experimental_flags() {
        assert!(resolve_runtime_cache_env(None).is_empty());
        assert!(resolve_runtime_cache_env(Some("   ")).is_empty());

        let entries = resolve_runtime_cache_env(Some("D:\\CustomCache"));
        assert_eq!(entries.len(), 5);
        assert!(entries.iter().any(|(k, v)| *k == "SUPERK_CACHE_DIR" && v.ends_with("ocr-jobs")));
        assert!(entries.iter().all(|(k, _)| *k != "SUPERK_ENABLE_ADAPTIVE_ROI_V2"));
    }

    #[test]
    fn ensure_started_reuses_ready_web_server_without_deadlocking() {
        let ocr_listener = TcpListener::bind(("127.0.0.1", 0)).expect("bind mock ocr");
        let ocr_port = ocr_listener.local_addr().unwrap().port();

        let web_listener = TcpListener::bind(("127.0.0.1", 0)).expect("bind mock web");
        let web_port = web_listener.local_addr().unwrap().port();
        let web_thread = std::thread::spawn(move || {
            let body = "HTTP/1.1 200 OK\r\nContent-Type: application/manifest+json\r\nConnection: close\r\n\r\n{\"name\":\"SuperK Manga Translator\"}";
            for _ in 0..2 {
                if let Ok((mut stream, _)) = web_listener.accept() {
                    let mut req_buf = [0u8; 512];
                    let _ = stream.read(&mut req_buf);
                    let _ = stream.write_all(body.as_bytes());
                    let _ = stream.flush();
                }
            }
        });

        let manager = std::sync::Arc::new(ServiceManager::new());
        let worker_manager = std::sync::Arc::clone(&manager);
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let _ = tx.send(worker_manager.ensure_started_on_ports(true, web_port, ocr_port));
        });

        let result = rx
            .recv_timeout(Duration::from_secs(3))
            .expect("ensure_started_on_ports deadlocked");
        assert!(result.is_ok(), "expected Ok(()), got {result:?}");
        assert_eq!(manager.web_url(), format!("http://127.0.0.1:{web_port}"));
        assert!(manager.status().last_error.is_none());

        drop(ocr_listener);
        let _ = web_thread.join();
    }
}
