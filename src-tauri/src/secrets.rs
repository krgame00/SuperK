use keyring::{Entry, Error as KeyringError};

const SERVICE_NAME: &str = "SuperK";
const API_KEY_USER: &str = "gemini_api_key";

fn api_key_entry() -> Result<Entry, String> {
    Entry::new(SERVICE_NAME, API_KEY_USER)
        .map_err(|err| format!("Failed to open OS credential entry: {err}"))
}

#[tauri::command]
pub fn secret_get_api_key() -> Result<String, String> {
    let entry = api_key_entry()?;
    match entry.get_password() {
        Ok(secret) => Ok(secret),
        Err(KeyringError::NoEntry) => Ok(String::new()),
        Err(err) => Err(format!("Failed to read API key from OS credential store: {err}")),
    }
}

#[tauri::command]
pub fn secret_set_api_key(value: String) -> Result<(), String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return secret_delete_api_key();
    }
    let entry = api_key_entry()?;
    entry
        .set_password(trimmed)
        .map_err(|err| format!("Failed to store API key in OS credential store: {err}"))
}

#[tauri::command]
pub fn secret_delete_api_key() -> Result<(), String> {
    let entry = api_key_entry()?;
    match entry.delete_credential() {
        Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
        Err(err) => Err(format!("Failed to delete API key from OS credential store: {err}")),
    }
}
