use serde::Serialize;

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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![desktop_ping])
        .run(tauri::generate_context!())
        .expect("error while running SuperK Desktop (Tauri)");
}
