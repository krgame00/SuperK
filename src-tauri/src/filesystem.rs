use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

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

#[tauri::command]
pub async fn pick_export_directory(app: AppHandle) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .set_title("เลือกโฟลเดอร์สำหรับบันทึกไฟล์ Export")
            .blocking_pick_folder();

        match picked {
            Some(file_path) => {
                let path = file_path
                    .into_path()
                    .map_err(|err| format!("Failed to resolve folder path: {err}"))?;
                Ok(Some(path.to_string_lossy().into_owned()))
            }
            None => Ok(None),
        }
    })
    .await
    .map_err(|err| format!("Folder picker task failed: {err}"))?
}

#[tauri::command]
pub fn open_folder_in_explorer(path: String) -> Result<String, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Directory path is empty".to_string());
    }

    let dir = PathBuf::from(trimmed);
    if !dir.exists() || !dir.is_dir() {
        return Err(format!("Directory does not exist: {trimmed}"));
    }

    #[cfg(target_os = "windows")]
    {
        Command::new("explorer.exe")
            .arg(&dir)
            .spawn()
            .map_err(|err| format!("Failed to open File Explorer: {err}"))?;
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&dir)
            .spawn()
            .map_err(|err| format!("Failed to open Finder: {err}"))?;
    }

    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|err| format!("Failed to open file manager: {err}"))?;
    }

    Ok(dir.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn save_export_file(
    dir_path: String,
    filename: String,
    bytes: Vec<u8>,
) -> Result<SaveExportFileResult, String> {
    let trimmed_dir = dir_path.trim();
    if trimmed_dir.is_empty() {
        return Err("Export directory path is empty".to_string());
    }

    let dir = PathBuf::from(trimmed_dir);
    if !dir.exists() || !dir.is_dir() {
        return Err(format!("Export directory does not exist: {trimmed_dir}"));
    }

    let safe_name = sanitize_filename(&filename)?;
    let unique_name = resolve_unique_filename(&dir, &safe_name);
    let target_path = dir.join(&unique_name);

    fs::write(&target_path, bytes)
        .map_err(|err| format!("Failed to write export file: {err}"))?;

    Ok(SaveExportFileResult {
        success: true,
        saved_name: unique_name,
        full_path: target_path.to_string_lossy().into_owned(),
    })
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
}
