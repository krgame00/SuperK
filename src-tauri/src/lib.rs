mod services;

use serde::Serialize;
use services::{DesktopServiceStatus, ServiceManager, WEB_URL};
use tauri::{Manager, RunEvent, Url};

#[derive(Serialize)]
struct DesktopRuntimeInfo {
    app: &'static str,
    version: &'static str,
    os: &'static str,
    arch: &'static str,
}

#[tauri::command]
fn desktop_ping() -> DesktopRuntimeInfo {
    DesktopRuntimeInfo {
        app: "SuperK Desktop",
        version: env!("CARGO_PKG_VERSION"),
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
    }
}

#[tauri::command]
fn desktop_status(services: tauri::State<'_, ServiceManager>) -> DesktopServiceStatus {
    services.status()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(ServiceManager::new())
        .setup(|app| {
            let handle = app.handle().clone();
            let is_release = !cfg!(debug_assertions);
            std::thread::spawn(move || {
                let manager = handle.state::<ServiceManager>();
                if manager.ensure_started(is_release).is_ok() && is_release {
                    if let (Some(win), Ok(url)) =
                        (handle.get_webview_window("main"), Url::parse(WEB_URL))
                    {
                        let _ = win.navigate(url);
                    }
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![desktop_ping, desktop_status])
        .build(tauri::generate_context!())
        .expect("error while building SuperK Desktop (Tauri)");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            app_handle.state::<ServiceManager>().shutdown();
        }
    });
}
