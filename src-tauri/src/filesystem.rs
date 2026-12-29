use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use tauri::{ipc::InvokeBody, AppHandle, State};
use tauri_plugin_dialog::DialogExt;

pub const MAX_EXPORT_FILE_BYTES: usize = 512 * 1024 * 1024;
const ALLOWED_EXPORT_EXTENSIONS: &[&str] = &[
    "png", "jpg", "jpeg", "webp", "zip", "cbz", "pdf", "superk", "json",
];

pub struct ExportDirAllowlist {
    dirs: Mutex<HashSet<PathBuf>>,
    store_path: Option<PathBuf>,
}

impl ExportDirAllowlist {
    pub fn new(store_path: Option<PathBuf>) -> Self {
        let mut dirs = HashSet::new();
        if let Some(ref path) = store_path {
            if let Ok(raw) = fs::read_to_string(path) {
                if let Ok(saved) = serde_json::from_str::<Vec<String>>(&raw) {
                    for entry in saved {
                        if let Ok(canonical) = fs::canonicalize(PathBuf::from(entry)) {
                            if canonical.is_dir() {
                                dirs.insert(canonical);
                            }
                        }
                    }
                }
            }
        }
        Self {
            dirs: Mutex::new(dirs),
            store_path,
        }
    }

    pub fn approve(&self, dir: &Path) -> Result<PathBuf, String> {
        let canonical = fs::canonicalize(dir)
            .map_err(|err| format!("Failed to resolve approved export directory: {err}"))?;
        if !canonical.is_dir() {
            return Err("Approved path is not a directory".to_string());
        }
        let snapshot: Vec<String> = {
            let mut guard = self
                .dirs
                .lock()
                .map_err(|_| "Export allowlist lock poisoned".to_string())?;
            guard.insert(canonical.clone());
            guard
                .iter()
                .map(|p| p.to_string_lossy().into_owned())
                .collect()
        };
        if let Some(ref path) = self.store_path {
            if let Some(parent) = path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            if let Ok(serialized) = serde_json::to_string_pretty(&snapshot) {
                let _ = fs::write(path, serialized);
            }
        }
        Ok(canonical)
    }

    pub fn verify_approved(&self, dir: &Path) -> Result<PathBuf, String> {
        if !dir.exists() || !dir.is_dir() {
            return Err(format!("Directory does not exist: {}", dir.display()));
        }
        let canonical = fs::canonicalize(dir)
            .map_err(|err| format!("Failed to resolve directory path: {err}"))?;
        let guard = self
            .dirs
            .lock()
            .map_err(|_| "Export allowlist lock poisoned".to_string())?;
        if !guard.contains(&canonical) {
            return Err(
                "Export directory is not approved. Please select it with the folder picker first."
                    .to_string(),
            );
        }
        Ok(canonical)
    }
}

fn validate_export_extension(filename: &str) -> Result<(), String> {
    let ext = Path::new(filename)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    if ext.is_empty() || !ALLOWED_EXPORT_EXTENSIONS.contains(&ext.as_str()) {
        return Err(format!("Unsupported export file extension: .{ext}"));
    }
    Ok(())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveExportFileResult {
    pub success: bool,
    pub saved_name: String,
    pub full_path: String,
}

fn sanitize_filename(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    let basename = trimmed
        .rsplit(|ch| ch == '/' || ch == '\\')
        .next()
        .unwrap_or("")
        .trim();

    if basename.is_empty() || basename == "." || basename == ".." {
        return Err("Invalid export filename".to_string());
    }

    let cleaned: String = basename
        .chars()
        .map(|ch| match ch {
            '<' | '>' | ':' | '"' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .collect();

    let cleaned = cleaned.trim().trim_end_matches('.').to_string();
    if cleaned.is_empty() {
        return Err("Invalid export filename".to_string());
    }
    Ok(cleaned)
}

fn split_stem_and_ext(filename: &str) -> (&str, &str) {
    match filename.rfind('.') {
        Some(idx) if idx > 0 => (&filename[..idx], &filename[idx..]),
        _ => (filename, ""),
    }
}

fn parse_trailing_counter(stem: &str) -> (&str, u32) {
    if let Some(open_idx) = stem.rfind('(') {
        if stem.ends_with(')') && open_idx > 0 {
            let num_str = &stem[open_idx + 1..stem.len() - 1];
            if !num_str.is_empty() && num_str.chars().all(|c| c.is_ascii_digit()) {
                if let Ok(parsed) = num_str.parse::<u32>() {
                    let base = stem[..open_idx].trim_end();
                    if !base.is_empty() {
                        return (base, parsed.saturating_add(1));
                    }
                }
            }
        }
    }
    (stem, 1)
}

fn resolve_unique_filename(dir: &Path, desired: &str) -> String {
    let candidate_path = dir.join(desired);
    if !candidate_path.exists() {
        return desired.to_string();
    }

    let (raw_stem, ext) = split_stem_and_ext(desired);
    let (base, mut counter) = parse_trailing_counter(raw_stem);

    loop {
        let candidate = format!("{base} ({counter}){ext}");
        if !dir.join(&candidate).exists() {
            return candidate;
        }
        counter = counter.saturating_add(1);
    }
}

fn normalize_display_path_str(raw: &str) -> String {
    if let Some(rest) = raw.strip_prefix(r"\\?\UNC\") {
        return format!(r"\\{rest}");
    }
    if let Some(rest) = raw.strip_prefix(r"\\?\") {
        let bytes = rest.as_bytes();
        if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
            return rest.to_string();
        }
    }
    raw.to_string()
}

fn strip_windows_verbatim_prefix(path: &Path) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        PathBuf::from(normalize_display_path_str(&path.to_string_lossy()))
    }
    #[cfg(not(target_os = "windows"))]
    {
        path.to_path_buf()
    }
}

#[tauri::command]
pub async fn pick_export_directory(
    app: AppHandle,
    window: tauri::Window,
    allowlist: State<'_, ExportDirAllowlist>,
) -> Result<Option<String>, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    let mut builder = app
        .dialog()
        .file()
        .set_title("เลือกโฟลเดอร์สำหรับบันทึกไฟล์ Export");
    #[cfg(any(windows, target_os = "macos"))]
    {
        builder = builder.set_parent(&window);
    }
    builder.pick_folder(move |picked| {
        let _ = tx.send(picked);
    });

    let picked = tauri::async_runtime::spawn_blocking(move || rx.recv())
        .await
        .map_err(|err| format!("Folder picker task failed: {err}"))?
        .map_err(|_| "Folder picker closed unexpectedly".to_string())?;

    let picked_path = match picked {
        Some(file_path) => Some(
            file_path
                .into_path()
                .map_err(|err| format!("Failed to resolve folder path: {err}"))?,
        ),
        None => None,
    };

    match picked_path {
        Some(path) => {
            let approved = allowlist.approve(&path)?;
            let display = strip_windows_verbatim_prefix(&approved);
            Ok(Some(display.to_string_lossy().into_owned()))
        }
        None => Ok(None),
    }
}

#[tauri::command]
pub fn open_folder_in_explorer(
    path: String,
    allowlist: State<'_, ExportDirAllowlist>,
) -> Result<String, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Directory path is empty".to_string());
    }

    let dir = allowlist.verify_approved(&PathBuf::from(trimmed))?;
    let open_dir = strip_windows_verbatim_prefix(&dir);

    #[cfg(target_os = "windows")]
    {
        Command::new("explorer.exe")
            .arg(&open_dir)
            .spawn()
            .map_err(|err| format!("Failed to open File Explorer: {err}"))?;
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&open_dir)
            .spawn()
            .map_err(|err| format!("Failed to open Finder: {err}"))?;
    }

    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(&open_dir)
            .spawn()
            .map_err(|err| format!("Failed to open file manager: {err}"))?;
    }

    Ok(open_dir.to_string_lossy().into_owned())
}

fn save_export_file_checked(
    allowlist: &ExportDirAllowlist,
    dir_path: &str,
    filename: &str,
    bytes: &[u8],
) -> Result<SaveExportFileResult, String> {
    let trimmed_dir = dir_path.trim();
    if trimmed_dir.is_empty() {
        return Err("Export directory path is empty".to_string());
    }
    if bytes.len() > MAX_EXPORT_FILE_BYTES {
        return Err("Export file exceeds maximum allowed size".to_string());
    }

    let dir = allowlist.verify_approved(&PathBuf::from(trimmed_dir))?;
    let safe_name = sanitize_filename(filename)?;
    validate_export_extension(&safe_name)?;
    let unique_name = resolve_unique_filename(&dir, &safe_name);
    let target_path = dir.join(&unique_name);
    if target_path.parent() != Some(dir.as_path()) {
        return Err("Invalid export target path".to_string());
    }

    fs::write(&target_path, bytes)
        .map_err(|err| format!("Failed to write export file: {err}"))?;

    Ok(SaveExportFileResult {
        success: true,
        saved_name: unique_name,
        full_path: strip_windows_verbatim_prefix(&target_path)
            .to_string_lossy()
            .into_owned(),
    })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LegacySaveExportPayload {
    dir_path: String,
    filename: String,
    bytes: Vec<u8>,
}

fn percent_decode_utf8(input: &str) -> Result<String, String> {
    let raw = input.as_bytes();
    let mut out = Vec::with_capacity(raw.len());
    let mut i = 0;
    while i < raw.len() {
        if raw[i] == b'%' {
            if i + 2 >= raw.len() {
                return Err("Invalid percent-encoded export header".to_string());
            }
            let hi = (raw[i + 1] as char).to_digit(16);
            let lo = (raw[i + 2] as char).to_digit(16);
            match (hi, lo) {
                (Some(h), Some(l)) => {
                    out.push(((h << 4) | l) as u8);
                    i += 3;
                }
                _ => return Err("Invalid percent-encoded export header".to_string()),
            }
        } else {
            out.push(raw[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|_| "Invalid UTF-8 in export header".to_string())
}

fn extract_export_headers(headers: &tauri::http::HeaderMap) -> Result<(String, String), String> {
    let dir_raw = headers
        .get("x-superk-dir-path")
        .and_then(|value| value.to_str().ok())
        .ok_or_else(|| "Missing x-superk-dir-path header".to_string())?;
    let filename_raw = headers
        .get("x-superk-filename")
        .and_then(|value| value.to_str().ok())
        .ok_or_else(|| "Missing x-superk-filename header".to_string())?;
    let dir_path = percent_decode_utf8(dir_raw)?;
    let filename = percent_decode_utf8(filename_raw)?;
    Ok((dir_path, filename))
}

fn save_export_file_from_body(
    body: &InvokeBody,
    headers: &tauri::http::HeaderMap,
    allowlist: &ExportDirAllowlist,
) -> Result<SaveExportFileResult, String> {
    match body {
        InvokeBody::Raw(bytes) => {
            let (dir_path, filename) = extract_export_headers(headers)?;
            save_export_file_checked(allowlist, &dir_path, &filename, bytes)
        }
        InvokeBody::Json(serde_json::Value::Array(items)) => {
            if items.len() > MAX_EXPORT_FILE_BYTES {
                return Err("Export file exceeds maximum allowed size".to_string());
            }
            let mut bytes = Vec::with_capacity(items.len());
            for item in items {
                let value = item
                    .as_u64()
                    .and_then(|n| u8::try_from(n).ok())
                    .ok_or_else(|| "Invalid byte value in export payload array".to_string())?;
                bytes.push(value);
            }
            let (dir_path, filename) = extract_export_headers(headers)?;
            save_export_file_checked(allowlist, &dir_path, &filename, &bytes)
        }
        InvokeBody::Json(value) => {
            let legacy: LegacySaveExportPayload = serde_json::from_value(value.clone())
                .map_err(|err| format!("Invalid save_export_file JSON payload: {err}"))?;
            save_export_file_checked(allowlist, &legacy.dir_path, &legacy.filename, &legacy.bytes)
        }
    }
}

#[tauri::command]
pub fn save_export_file(
    request: tauri::ipc::Request<'_>,
    allowlist: State<'_, ExportDirAllowlist>,
) -> Result<SaveExportFileResult, String> {
    save_export_file_from_body(request.body(), request.headers(), &allowlist)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_traversal_and_invalid_chars() {
        assert_eq!(sanitize_filename("../evil/ch01.zip").unwrap(), "ch01.zip");
        assert_eq!(sanitize_filename("C:\\bad:name?.png").unwrap(), "bad_name_.png");
        assert!(sanitize_filename("..").is_err());
        assert!(sanitize_filename("   ").is_err());
    }

    #[test]
    fn resolves_unique_filenames_without_overwriting() {
        let base_dir = std::env::temp_dir().join(format!(
            "superk_fs_test_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&base_dir);
        fs::create_dir_all(&base_dir).unwrap();

        assert_eq!(
            resolve_unique_filename(&base_dir, "SuperK_Translations.zip"),
            "SuperK_Translations.zip"
        );
        fs::write(base_dir.join("SuperK_Translations.zip"), b"a").unwrap();
        assert_eq!(
            resolve_unique_filename(&base_dir, "SuperK_Translations.zip"),
            "SuperK_Translations (1).zip"
        );
        fs::write(base_dir.join("SuperK_Translations (1).zip"), b"b").unwrap();
        assert_eq!(
            resolve_unique_filename(&base_dir, "SuperK_Translations (1).zip"),
            "SuperK_Translations (2).zip"
        );

        let _ = fs::remove_dir_all(&base_dir);
    }

    #[test]
    fn rejects_unapproved_dirs_and_dangerous_extensions_and_persists_approvals() {
        let root = std::env::temp_dir().join(format!(
            "superk_fs_allowlist_test_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&root);
        let approved_dir = root.join("approved");
        let unapproved_dir = root.join("unapproved");
        let store_path = root.join("approved_export_dirs.json");
        fs::create_dir_all(&approved_dir).unwrap();
        fs::create_dir_all(&unapproved_dir).unwrap();

        let allowlist = ExportDirAllowlist::new(Some(store_path.clone()));
        assert!(save_export_file_checked(
            &allowlist,
            &unapproved_dir.to_string_lossy(),
            "ch01.zip",
            b"data",
        )
        .is_err());

        allowlist.approve(&approved_dir).unwrap();
        for bad_name in ["run.bat", "script.ps1", "evil.exe", "drop.vbs", "noext"] {
            assert!(
                save_export_file_checked(
                    &allowlist,
                    &approved_dir.to_string_lossy(),
                    bad_name,
                    b"payload",
                )
                .is_err(),
                "expected {bad_name} to be rejected"
            );
        }

        // Reload allowlist from disk to verify persistence across app restarts.
        let reloaded = ExportDirAllowlist::new(Some(store_path));
        assert!(reloaded.verify_approved(&unapproved_dir).is_err());
        let saved = save_export_file_checked(
            &reloaded,
            &approved_dir.to_string_lossy(),
            "chapter_01.cbz",
            b"cbz-bytes",
        )
        .unwrap();
        assert!(saved.success);
        assert_eq!(saved.saved_name, "chapter_01.cbz");
        assert_eq!(fs::read(approved_dir.join("chapter_01.cbz")).unwrap(), b"cbz-bytes");

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn percent_decodes_utf8_headers_including_thai_paths() {
        let encoded = "D%3A%5C%E0%B8%A1%E0%B8%B1%E0%B8%87%E0%B8%87%E0%B8%B0%5Cch%2001.cbz";
        assert_eq!(
            percent_decode_utf8(encoded).unwrap(),
            "D:\\มังงะ\\ch 01.cbz"
        );
        assert!(percent_decode_utf8("%ZZ").is_err());
        assert!(percent_decode_utf8("abc%2").is_err());
    }

    #[test]
    fn normalizes_windows_verbatim_paths() {
        assert_eq!(
            normalize_display_path_str(r"\\?\F:\MangaExports"),
            r"F:\MangaExports"
        );
        assert_eq!(
            normalize_display_path_str(r"\\?\UNC\nas\manga"),
            r"\\nas\manga"
        );
        assert_eq!(normalize_display_path_str(r"F:\Plain"), r"F:\Plain");
    }

    #[test]
    fn saves_export_file_from_raw_body_json_byte_array_and_legacy_object() {
        let root = std::env::temp_dir().join(format!(
            "superk_fs_payloads_test_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();

        let allowlist = ExportDirAllowlist::new(None);
        let approved = allowlist.approve(&root).unwrap();
        let display_dir = strip_windows_verbatim_prefix(&approved)
            .to_string_lossy()
            .into_owned();

        let mut headers = tauri::http::HeaderMap::new();
        headers.insert(
            "x-superk-dir-path",
            tauri::http::HeaderValue::from_str(&display_dir).unwrap(),
        );
        headers.insert(
            "x-superk-filename",
            tauri::http::HeaderValue::from_static("chapter.cbz"),
        );

        let raw_res = save_export_file_from_body(
            &InvokeBody::Raw(b"raw".to_vec()),
            &headers,
            &allowlist,
        )
        .unwrap();
        assert_eq!(raw_res.saved_name, "chapter.cbz");
        assert!(!raw_res.full_path.starts_with(r"\\?\"));
        assert_eq!(fs::read(root.join("chapter.cbz")).unwrap(), b"raw");

        let array_res = save_export_file_from_body(
            &InvokeBody::Json(serde_json::json!([65, 66, 67])),
            &headers,
            &allowlist,
        )
        .unwrap();
        assert_eq!(array_res.saved_name, "chapter (1).cbz");
        assert_eq!(fs::read(root.join("chapter (1).cbz")).unwrap(), b"ABC");

        let bad_array_res = save_export_file_from_body(
            &InvokeBody::Json(serde_json::json!([256])),
            &headers,
            &allowlist,
        );
        assert!(bad_array_res.is_err());

        let legacy_res = save_export_file_from_body(
            &InvokeBody::Json(serde_json::json!({
                "dirPath": display_dir,
                "filename": "chapter.cbz",
                "bytes": [120, 121, 122]
            })),
            &tauri::http::HeaderMap::new(),
            &allowlist,
        )
        .unwrap();
        assert_eq!(legacy_res.saved_name, "chapter (2).cbz");
        assert_eq!(fs::read(root.join("chapter (2).cbz")).unwrap(), b"xyz");

        let _ = fs::remove_dir_all(&root);
    }
}
