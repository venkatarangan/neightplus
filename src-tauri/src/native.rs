use crate::{
    local,
    menu::MenuState,
    platform::{self, Layout},
    storage::Profile,
    Editor,
};
use serde::Serialize;
use std::{io, sync::Mutex};
use tauri::{Manager, State, WebviewWindow};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_opener::OpenerExt;

#[tauri::command]
pub fn menu_sync(
    window: WebviewWindow,
    menu: State<'_, MenuState>,
    checked: Vec<String>,
    markdown: bool,
) -> Result<(), String> {
    local(&window)?;
    menu.sync(&checked, markdown)
        .map_err(|error| error.to_string())
}

// WebView2 receives keyboard focus, so forward menu access keys to the
// containing Win32 window. Windows then handles navigation and selection.
#[tauri::command]
pub fn open_menu(
    window: WebviewWindow,
    menu: State<'_, MenuState>,
    key: String,
) -> Result<(), String> {
    local(&window)?;
    if !matches!(
        key.as_str(),
        "" | "cues" | "hide_cues" | "f" | "e" | "m" | "o" | "v" | "s" | "h"
    ) {
        return Err("Unknown menu access key".into());
    }
    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            DrawMenuBar, PostMessageW, SendMessageW, SC_KEYMENU, UISF_HIDEACCEL, UIS_CLEAR,
            WM_CHANGEUISTATE, WM_SYSCOMMAND,
        };
        if key == "hide_cues" {
            menu.set_access_key_cues(false).map_err(|e| e.to_string())?;
        } else if window.is_menu_visible().map_err(|e| e.to_string())? {
            menu.set_access_key_cues(true).map_err(|e| e.to_string())?;
            let hwnd = window.hwnd().map_err(|e| e.to_string())?;
            // The WebView handles Alt, so explicitly reveal the native menu's
            // access-key underlines before activating it.
            let show_cues = (UIS_CLEAR | (UISF_HIDEACCEL << 16)) as usize;
            unsafe { SendMessageW(hwnd.0 as _, WM_CHANGEUISTATE, show_cues, 0) };
            // Menu navigation should still work if the repaint request fails.
            unsafe { DrawMenuBar(hwnd.0 as _) };
            if key != "cues"
                && unsafe {
                    PostMessageW(
                        hwnd.0 as _,
                        WM_SYSCOMMAND,
                        SC_KEYMENU as usize,
                        key.as_bytes().first().copied().unwrap_or(0) as isize,
                    )
                } == 0
            {
                return Err(std::io::Error::last_os_error().to_string());
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    let _ = menu;
    Ok(())
}

#[tauri::command]
pub fn fullscreen(
    window: WebviewWindow,
    enabled: Option<bool>,
    menu: Option<bool>,
) -> Result<bool, String> {
    local(&window)?;
    if let Some(enabled) = enabled {
        #[cfg(not(target_os = "macos"))]
        if enabled {
            window.hide_menu().map_err(|error| error.to_string())?;
        }
        if let Err(error) = window.set_fullscreen(enabled) {
            #[cfg(not(target_os = "macos"))]
            if enabled {
                let _ = window.show_menu();
            }
            return Err(error.to_string());
        }
        #[cfg(not(target_os = "macos"))]
        if !enabled {
            window.show_menu().map_err(|error| error.to_string())?;
        }
        return Ok(enabled);
    }
    let active = window.is_fullscreen().map_err(|error| error.to_string())?;
    #[cfg(not(target_os = "macos"))]
    {
        let show = if active { menu } else { Some(true) };
        if let Some(show) = show {
            let visible = window
                .is_menu_visible()
                .map_err(|error| error.to_string())?;
            if show != visible {
                if show {
                    window.show_menu()
                } else {
                    window.hide_menu()
                }
                .map_err(|error| error.to_string())?;
            }
        }
    }
    #[cfg(target_os = "macos")]
    let _ = menu;
    Ok(active)
}

#[derive(Serialize)]
pub struct Keyboards {
    available: Vec<Layout>,
    current: Option<Layout>,
}

#[tauri::command]
pub fn keyboard_layouts(window: WebviewWindow) -> Result<Keyboards, String> {
    local(&window)?;
    Ok(Keyboards {
        available: platform::layouts(),
        current: platform::current_layout(),
    })
}

#[tauri::command]
pub fn switch_layout(window: WebviewWindow, id: String) -> Result<Option<Layout>, String> {
    local(&window)?;
    if !platform::select_layout(&id) {
        return Err("The selected input source could not be activated.".into());
    }
    Ok(platform::current_layout())
}

#[tauri::command]
pub async fn fonts(window: WebviewWindow) -> Result<Vec<String>, String> {
    local(&window)?;
    platform::font_families(&window)
}

#[tauri::command]
pub async fn pdf_font(
    window: WebviewWindow,
    family: String,
    weight: u16,
    italic: bool,
) -> Result<Option<platform::PdfFont>, String> {
    local(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        platform::pdf_font(&window, family, weight, italic)
    })
    .await
    .map_err(|error| error.to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostics {
    version: &'static str,
    identifier: String,
    platform: &'static str,
    os_version: Option<String>,
    architecture: &'static str,
    profile_path: String,
    recovery_path: String,
    save_log_path: String,
    save_activity: Option<Vec<crate::storage::SaveEvent>>,
    document_path: Option<String>,
    application_path: Option<String>,
    runtime: Option<String>,
}

#[tauri::command]
pub fn debug_info(
    window: WebviewWindow,
    profile: State<'_, Profile>,
    editor: State<'_, Mutex<Editor>>,
) -> Result<Diagnostics, String> {
    local(&window)?;
    Ok(Diagnostics {
        version: env!("CARGO_PKG_VERSION"),
        identifier: window.config().identifier.clone(),
        platform: std::env::consts::OS,
        #[cfg(target_os = "macos")]
        os_version: Some(
            objc2_foundation::NSProcessInfo::processInfo()
                .operatingSystemVersionString()
                .to_string(),
        ),
        #[cfg(not(target_os = "macos"))]
        os_version: None,
        architecture: std::env::consts::ARCH,
        profile_path: profile.root.display().to_string(),
        recovery_path: profile.folder.join("recovery.json").display().to_string(),
        save_log_path: profile.save_log_path().display().to_string(),
        save_activity: profile.save_activity().ok(),
        document_path: editor
            .lock()
            .unwrap()
            .current
            .as_ref()
            .map(|doc| doc.selection.path.display().to_string()),
        application_path: std::env::current_exe()
            .ok()
            .map(|path| path.display().to_string()),
        runtime: tauri::webview_version().ok(),
    })
}

#[tauri::command]
pub fn show_debug_path(
    window: WebviewWindow,
    profile: State<'_, Profile>,
    editor: State<'_, Mutex<Editor>>,
    target: String,
) -> Result<(), String> {
    local(&window)?;
    let path = match target.as_str() {
        "app" => std::env::current_exe().ok(),
        "profile" => Some(profile.root.clone()),
        "recovery" => Some(profile.folder.join("recovery.json")),
        "saveLog" => Some(profile.save_log_path()),
        "document" => editor
            .lock()
            .unwrap()
            .current
            .as_ref()
            .map(|doc| doc.selection.path.clone()),
        _ => None,
    }
    .ok_or("That location is unavailable.")?;
    let opener = window.opener();
    let result = if path.is_file() {
        opener.reveal_item_in_dir(path)
    } else {
        let directory = if path.is_dir() {
            path.as_path()
        } else {
            path.parent().ok_or("That location is unavailable.")?
        };
        opener.open_path(directory.to_string_lossy(), None::<&str>)
    };
    result.map_err(|error| error.to_string())
}

#[tauri::command]
pub fn new_window(window: WebviewWindow) -> Result<(), String> {
    local(&window)?;
    let executable = std::env::current_exe().map_err(|error| error.to_string())?;
    std::process::Command::new(executable)
        .arg("--new-window")
        .spawn()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn recovery_folder(window: WebviewWindow, profile: State<'_, Profile>) -> Result<(), String> {
    local(&window)?;
    window
        .opener()
        .open_path(profile.root.to_string_lossy().into_owned(), None::<&str>)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn empty_recovery(
    window: WebviewWindow,
    profile: State<'_, Profile>,
) -> Result<usize, String> {
    local(&window)?;
    profile.empty_recovery().map_err(|error| error.to_string())
}

#[tauri::command]
pub fn copy_text(window: WebviewWindow, text: String) -> Result<(), String> {
    local(&window)?;
    window
        .clipboard()
        .write_text(text)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn probe_url(window: WebviewWindow, url: String) -> Result<u16, String> {
    local(&window)?;
    let url = reqwest::Url::parse(&url).map_err(|_| "Enter a valid HTTP or HTTPS address.")?;
    if !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("Use an HTTP or HTTPS address without credentials.".into());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "Could not start URL validation.")?;
    let response = client
        .head(url)
        .send()
        .await
        .map_err(|error| error.without_url().to_string())?;
    Ok(response.status().as_u16())
}

#[tauri::command]
pub async fn default_markdown(window: WebviewWindow) -> Result<(), String> {
    local(&window)?;
    #[cfg(target_os = "macos")]
    {
        platform::set_markdown_default(&window)
    }
    #[cfg(target_os = "windows")]
    {
        window
            .opener()
            .open_url("ms-settings:defaultapps", None::<&str>)
            .map_err(|error| error.to_string())
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Err("Set file type defaults in your system settings.".into())
    }
}

#[tauri::command]
pub async fn mode_preset(
    window: WebviewWindow,
    profile: State<'_, Profile>,
    mode: String,
    value: Option<serde_json::Value>,
) -> Result<Option<serde_json::Value>, String> {
    local(&window)?;
    let name = match mode.as_str() {
        "writer" => "writer_mode.json",
        "techie" => "techie_mode.json",
        _ => return Err("Unknown writing mode.".into()),
    };
    if let Some(value) = value {
        profile
            .write_data(name, &value)
            .map_err(|error| error.to_string())?;
        Ok(Some(value))
    } else {
        profile.read_data(name).map_err(|error| error.to_string())
    }
}

#[cfg(target_os = "macos")]
use crate::platform::{Picker, Selection};
#[cfg(target_os = "macos")]
use serde::Deserialize;

#[cfg(target_os = "macos")]
#[derive(Clone, Deserialize, Serialize)]
struct FolderBookmark {
    name: String,
    bookmark: Vec<u8>,
}

#[cfg(target_os = "macos")]
pub struct Folder {
    saved: FolderBookmark,
    active: Option<Selection>,
}

#[derive(Serialize)]
pub struct FolderInfo {
    name: String,
    available: bool,
}

#[cfg(target_os = "macos")]
pub fn load_writing_folders(profile: &Profile, editor: &Mutex<Editor>) {
    let Ok(Some(bookmarks)) = profile.read_data::<Vec<FolderBookmark>>("writing-folders.json")
    else {
        return;
    };
    editor.lock().unwrap().writing_folders = bookmarks
        .into_iter()
        .map(|saved| Folder {
            active: Selection::restore(&saved.bookmark).ok(),
            saved,
        })
        .collect();
}

#[tauri::command]
pub async fn writing_folders(
    window: WebviewWindow,
    profile: State<'_, Profile>,
    editor: State<'_, Mutex<Editor>>,
    change: Option<String>,
    index: Option<usize>,
) -> Result<Vec<FolderInfo>, String> {
    local(&window)?;
    #[cfg(target_os = "macos")]
    {
        let chosen = if change.as_deref() == Some("add") {
            platform::choose(&window, Picker::Folder)?
        } else {
            None
        };
        let mut editor = editor.lock().unwrap();
        if let Some(folder) = chosen {
            let name = folder.path.display().to_string();
            let bookmark = folder.bookmark()?;
            let saved = FolderBookmark { name, bookmark };
            let mut entries: Vec<_> = editor
                .writing_folders
                .iter()
                .map(|entry| entry.saved.clone())
                .filter(|entry| entry.name != saved.name)
                .collect();
            entries.push(saved.clone());
            profile
                .write_data("writing-folders.json", &entries)
                .map_err(|error| error.to_string())?;
            editor
                .writing_folders
                .retain(|entry| entry.saved.name != saved.name);
            editor.writing_folders.push(Folder {
                saved,
                active: Some(folder),
            });
        } else if change.as_deref() == Some("remove") {
            let position = index
                .filter(|index| *index < editor.writing_folders.len())
                .ok_or("The selected folder no longer exists.")?;
            let entries: Vec<_> = editor
                .writing_folders
                .iter()
                .enumerate()
                .filter(|(index, _)| *index != position)
                .map(|(_, entry)| entry.saved.clone())
                .collect();
            profile
                .write_data("writing-folders.json", &entries)
                .map_err(|error| error.to_string())?;
            editor.writing_folders.remove(position);
        }
        Ok(editor
            .writing_folders
            .iter()
            .map(|entry| FolderInfo {
                name: entry.saved.name.clone(),
                available: entry.active.is_some(),
            })
            .collect())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (profile, editor, change, index);
        Ok(Vec::new())
    }
}

#[derive(Serialize)]
pub struct ImageData {
    mime: &'static str,
    encoded: String,
}

#[tauri::command]
pub async fn markdown_image(
    window: WebviewWindow,
    address: String,
) -> Result<Option<ImageData>, String> {
    use base64::{engine::general_purpose::STANDARD, Engine as _};
    local(&window)?;
    const LIMIT: usize = 8 * 1024 * 1024;
    let bytes = if let Ok(url) = reqwest::Url::parse(&address) {
        if !matches!(url.scheme(), "http" | "https")
            || !url.username().is_empty()
            || url.password().is_some()
        {
            return Err("Use HTTP or HTTPS for remote images.".into());
        }
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(15))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|error| error.to_string())?;
        let mut response = client
            .get(url)
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .map_err(|error| error.without_url().to_string())?;
        if response
            .content_length()
            .is_some_and(|length| length > LIMIT as u64)
        {
            return Err("The image exceeds 8 MB.".into());
        }
        let mut result = Vec::new();
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|error| error.without_url().to_string())?
        {
            if result.len() + chunk.len() > LIMIT {
                return Err("The image exceeds 8 MB.".into());
            }
            result.extend_from_slice(&chunk);
        }
        result
    } else {
        let Some(selection) = platform::choose(&window, platform::Picker::Image)? else {
            return Ok(None);
        };
        crate::files::read_regular(&selection.path, LIMIT as u64).map_err(|error| {
            match error.kind() {
                io::ErrorKind::InvalidInput => "Select a regular image file.".into(),
                io::ErrorKind::FileTooLarge => "The image exceeds 8 MB.".into(),
                _ => error.to_string(),
            }
        })?
    };
    let mime = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        "image/png"
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        "image/jpeg"
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        "image/gif"
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        "image/webp"
    } else {
        return Err("Select a PNG, JPEG, GIF, or WebP image.".into());
    };
    Ok(Some(ImageData {
        mime,
        encoded: STANDARD.encode(bytes),
    }))
}
