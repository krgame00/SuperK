mod filesystem;
mod secrets;
mod services;

use serde::Serialize;
use services::{DesktopServiceStatus, ServiceManager};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, RunEvent, Url,
};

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
async fn desktop_status(
    services: tauri::State<'_, ServiceManager>,
) -> Result<DesktopServiceStatus, String> {
    Ok(services.status())
}

#[tauri::command]
async fn desktop_restart_ocr(
    services: tauri::State<'_, ServiceManager>,
) -> Result<(), String> {
    services.restart_ocr()
}

fn focus_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(ServiceManager::new())
        .setup(|app| {
            let allowlist_path = app
                .path()
                .app_local_data_dir()
                .ok()
                .map(|dir| dir.join("approved_export_dirs.json"));
            app.manage(filesystem::ExportDirAllowlist::new(allowlist_path));

            let show_item = MenuItem::with_id(app, "show", "Show SuperK", true, None::<&str>)?;
            let restart_ocr_item = MenuItem::with_id(
                app,
                "restart_ocr",
                "Restart OCR Service",
                true,
                None::<&str>,
            )?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let tray_menu = Menu::with_items(app, &[&show_item, &restart_ocr_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::with_id("superk-tray")
                .menu(&tray_menu)
                .tooltip("SuperK — Manga & Webtoon Studio")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => focus_main_window(app),
                    "restart_ocr" => {
                        let handle = app.clone();
                        std::thread::spawn(move || {
                            let _ = handle.state::<ServiceManager>().restart_ocr();
                        });
                    }
                    "quit" => {
                        app.state::<ServiceManager>().shutdown();
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        focus_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            tray_builder.build(app)?;

            let handle = app.handle().clone();
            let is_release = !cfg!(debug_assertions);
            std::thread::spawn(move || {
                let manager = handle.state::<ServiceManager>();
                if manager.ensure_started(is_release).is_ok() && is_release {
                    let web_url = manager.web_url();
                    if let (Some(win), Ok(url)) =
                        (handle.get_webview_window("main"), Url::parse(&web_url))
                    {
                        let _ = win.navigate(url);
                    }
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            desktop_ping,
            desktop_status,
            desktop_restart_ocr,
            filesystem::pick_export_directory,
            filesystem::open_folder_in_explorer,
            filesystem::save_export_file,
            secrets::secret_get_api_key,
            secrets::secret_set_api_key,
            secrets::secret_delete_api_key,
        ])
        .build(tauri::generate_context!())
        .expect("error while building SuperK Desktop (Tauri)");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            app_handle.state::<ServiceManager>().shutdown();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_COMMANDS: &[&str] = &[
        "desktop_ping",
        "desktop_status",
        "desktop_restart_ocr",
        "pick_export_directory",
        "open_folder_in_explorer",
        "save_export_file",
        "secret_get_api_key",
        "secret_set_api_key",
        "secret_delete_api_key",
    ];

    #[test]
    fn allows_desktop_commands_for_local_and_loopback_origins_only() {
        let mut ctx: tauri::Context<tauri::Wry> = tauri::generate_context!();
        let authority = ctx.runtime_authority_mut();

        let allowed_origins = [
            tauri::ipc::Origin::Local,
            tauri::ipc::Origin::Remote {
                url: Url::parse("http://127.0.0.1:3000/").unwrap(),
            },
            tauri::ipc::Origin::Remote {
                url: Url::parse("http://127.0.0.1:3005/workspace?page=1").unwrap(),
            },
            tauri::ipc::Origin::Remote {
                url: Url::parse("http://localhost:3000/").unwrap(),
            },
        ];

        for origin in &allowed_origins {
            for cmd in ALL_COMMANDS {
                assert!(
                    authority.resolve_access(cmd, "main", "main", origin).is_some(),
                    "expected command {cmd} to be allowed for origin {origin}"
                );
            }
        }

        let denied_origins = [
            tauri::ipc::Origin::Remote {
                url: Url::parse("https://evil.example.com/").unwrap(),
            },
            tauri::ipc::Origin::Remote {
                url: Url::parse("http://127.0.0.1.evil.com:3000/").unwrap(),
            },
            tauri::ipc::Origin::Remote {
                url: Url::parse("https://127.0.0.1:3000/").unwrap(),
            },
        ];

        for origin in &denied_origins {
            for cmd in ALL_COMMANDS {
                assert!(
                    authority.resolve_access(cmd, "main", "main", origin).is_none(),
                    "expected command {cmd} to be denied for origin {origin}"
                );
            }
        }
    }
}
