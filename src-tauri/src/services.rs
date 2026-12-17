use serde::Serialize;
use std::fs::{self, OpenOptions};
use std::net::{SocketAddr, TcpStream};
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
pub const WEB_URL: &str = "http://127.0.0.1:3000";

#[derive(Clone, Serialize)]
pub struct DesktopServiceStatus {
    pub project_root: Option<String>,
    pub web_ready: bool,
    pub ocr_ready: bool,
    pub web_managed: bool,
    pub ocr_managed: bool,
    pub last_error: Option<String>,
}

struct ManagedChildren {
    project_root: Option<PathBuf>,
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
                web_child: None,
                ocr_child: None,
                last_error: None,
            }),
        }
    }

    pub fn status(&self) -> DesktopServiceStatus {
        let guard = self.inner.lock().expect("ServiceManager mutex poisoned");
        DesktopServiceStatus {
            project_root: guard.project_root.as_ref().map(|p| p.display().to_string()),
            web_ready: is_port_open(WEB_PORT),
            ocr_ready: is_port_open(OCR_PORT),
            web_managed: guard.web_child.is_some(),
            ocr_managed: guard.ocr_child.is_some(),
            last_error: guard.last_error.clone(),
        }
    }

    pub fn ensure_started(&self, start_web: bool) -> Result<(), String> {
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

        // Start OCR sidecar if available and port 8765 is not already listening.
        if !is_port_open(OCR_PORT) {
            if let Some(child) = spawn_ocr_service(&project_root, &log_dir) {
                let mut guard = self.inner.lock().expect("ServiceManager mutex poisoned");
                guard.ocr_child = Some(child);
            }
        }

        // Start Next.js standalone server in release mode if port 3000 is not already listening.
        if start_web && !is_port_open(WEB_PORT) {
            match spawn_web_server(&project_root, &log_dir) {
                Ok(child) => {
                    let mut guard = self.inner.lock().expect("ServiceManager mutex poisoned");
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
                if is_port_open(WEB_PORT) {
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
            let msg = "SuperK ไม่ตอบสนองบน http://127.0.0.1:3000 ภายใน 30 วินาที".to_string();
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
            self.set_error(None);
            return Ok(());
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

fn apply_runtime_cache_env(cmd: &mut Command) {
    cmd.env("SUPERK_ENABLE_ADAPTIVE_ROI_V2", "1");
    #[cfg(target_os = "windows")]
    {
        let drive_f = Path::new("F:\\");
        if drive_f.exists() {
            let cache_root = PathBuf::from("F:\\manga-cache");
            for sub in ["ocr-jobs", "paddle", "torch", "huggingface", "temp"] {
                let _ = fs::create_dir_all(cache_root.join(sub));
            }
            cmd.env("SUPERK_CACHE_DIR", cache_root.join("ocr-jobs"));
            cmd.env("PADDLE_HOME", cache_root.join("paddle"));
            cmd.env("TORCH_HOME", cache_root.join("torch"));
            cmd.env("HF_HOME", cache_root.join("huggingface"));
            cmd.env("TEMP", cache_root.join("temp"));
        }
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
}

fn spawn_web_server(project_root: &Path, log_dir: &Path) -> Result<Child, String> {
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
        .env("PORT", WEB_PORT.to_string())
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
