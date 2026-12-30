#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod files;
mod menu;
mod native;
mod platform;
mod share;
mod storage;

use files::Format;
use platform::{Picker, Selection};
use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    path::{Path, PathBuf},
    sync::Mutex,
};
use storage::{Draft, Profile, SaveOutcome};
use tauri::{
    AppHandle, DragDropEvent, Emitter, Manager, RunEvent, State, WebviewWindow, WindowEvent,
};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_opener::OpenerExt;

struct Document {
    id: u64,
    selection: Selection,
    format: Format,
    owner: Option<std::sync::Arc<fs::File>>,
}

#[derive(Serialize)]
struct Snapshot {
    id: u64,
    name: String,
    text: String,
    mixed: bool,
    legacy: Option<&'static str>,
}

impl Document {
    fn snapshot(&self) -> Snapshot {
        Snapshot {
            id: self.id,
            name: self
                .selection
                .path
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned(),
            text: self.format.text.clone(),
            mixed: self.format.is_mixed(),
            legacy: self.format.legacy(),
        }
    }
}

#[derive(Default)]
struct Editor {
    current: Option<Document>,
    staged: Option<Document>,
    exported_pdf: Option<Selection>,
    serial: u64,
    resume: bool,
    #[cfg(target_os = "macos")]
    writing_folders: Vec<native::Folder>,
}

#[derive(Default)]
struct Lifecycle {
    pending: Option<&'static str>,
    ready: bool,
    allowed: bool,
}

pub(crate) fn local(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("Editor window required.".into())
    }
}

fn supports_text(path: &Path) -> bool {
    path.extension()
        .and_then(|value| value.to_str())
        .is_some_and(|value| {
            matches!(
                value.to_ascii_lowercase().as_str(),
                "txt" | "md" | "markdown"
            )
        })
}

fn stage_document(
    state: &Mutex<Editor>,
    profile: &Profile,
    selection: Selection,
) -> Result<Snapshot, String> {
    const LIMIT: u64 = 50 * 1024 * 1024;
    let bytes =
        files::read_regular(&selection.path, LIMIT).map_err(|error| match error.kind() {
            io::ErrorKind::InvalidInput => "Select a regular text file.".into(),
            io::ErrorKind::FileTooLarge => "This file exceeds the 50 MB text editor limit.".into(),
            _ => format!("Could not read the selected file. {error}"),
        })?;
    let format = Format::decode(bytes)?;
    let mut editor = state.lock().unwrap();
    editor.serial += 1;
    let owner = claim(&editor, profile, &selection.path);
    let document = Document {
        id: editor.serial,
        selection,
        format,
        owner,
    };
    let snapshot = document.snapshot();
    editor.staged = Some(document);
    Ok(snapshot)
}

fn claim(editor: &Editor, profile: &Profile, path: &Path) -> Option<std::sync::Arc<fs::File>> {
    editor
        .current
        .as_ref()
        .filter(|current| {
            storage::document_key(path) == storage::document_key(&current.selection.path)
        })
        .and_then(|current| current.owner.clone())
        .or_else(|| profile.claim_document(path))
}

fn remember(profile: &Profile, editor: &Editor) -> Result<(), String> {
    let bookmark = if editor.resume {
        match &editor.current {
            Some(document) => match document.selection.bookmark() {
                Ok(bytes) => Some(bytes),
                Err(error) => {
                    profile.remember(None).map_err(|error| error.to_string())?;
                    return Err(error);
                }
            },
            None => None,
        }
    } else {
        None
    };
    profile
        .remember(bookmark.as_deref())
        .map_err(|error| error.to_string())
}

fn report_resume(window: &WebviewWindow, profile: &Profile, editor: &Editor) {
    if let Err(error) = remember(profile, editor) {
        let _ = window.emit("editor-notice", error);
    }
}

#[derive(Default)]
struct Incoming(Mutex<Option<Selection>>);

fn queue_open(app: &AppHandle, path: PathBuf) {
    if !supports_text(&path) {
        return;
    }
    let path = if path.is_absolute() {
        path
    } else {
        std::path::absolute(&path).unwrap_or(path)
    };
    *app.state::<Incoming>().0.lock().unwrap() = Some(Selection::external(path));
    if app.state::<Mutex<Lifecycle>>().lock().unwrap().ready {
        let _ = app.emit_to("main", "editor-action", "osOpen");
    }
}

#[tauri::command]
async fn pick(
    window: WebviewWindow,
    state: State<'_, Mutex<Editor>>,
    incoming: State<'_, Incoming>,
    profile: State<'_, Profile>,
    external: Option<bool>,
) -> Result<Option<Snapshot>, String> {
    local(&window)?;
    state.lock().unwrap().staged = None;
    let selection = if external.unwrap_or(false) {
        incoming.0.lock().unwrap().take()
    } else {
        platform::choose(&window, Picker::Open)?
    };
    selection
        .map(|selected| stage_document(&state, &profile, selected))
        .transpose()
}

#[tauri::command]
async fn resume_document(
    window: WebviewWindow,
    profile: State<'_, Profile>,
    state: State<'_, Mutex<Editor>>,
) -> Result<Option<Snapshot>, String> {
    local(&window)?;
    state.lock().unwrap().resume = true;
    let Some(bytes) = profile.last_document().map_err(|error| error.to_string())? else {
        return Ok(None);
    };
    Selection::restore(&bytes)
        .and_then(|selected| stage_document(&state, &profile, selected))
        .map(Some)
}

#[tauri::command]
async fn configure_resume(
    window: WebviewWindow,
    enabled: bool,
    profile: State<'_, Profile>,
    state: State<'_, Mutex<Editor>>,
) -> Result<(), String> {
    local(&window)?;
    let mut editor = state.lock().unwrap();
    editor.resume = enabled;
    remember(&profile, &editor)
}

#[tauri::command]
async fn activate(
    window: WebviewWindow,
    profile: State<'_, Profile>,
    state: State<'_, Mutex<Editor>>,
    id: Option<u64>,
) -> Result<(), String> {
    local(&window)?;
    let mut editor = state.lock().unwrap();
    if id.is_some() && editor.staged.as_ref().map(|document| document.id) != id {
        return Err("The selected document is no longer available.".into());
    }
    editor.current = if id.is_some() {
        editor.staged.take()
    } else {
        None
    };
    editor.staged = None;
    report_resume(&window, &profile, &editor);
    Ok(())
}

fn valid_rename(name: &str) -> bool {
    if name.len() > 255
        || name.trim() != name
        || name.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|'])
        || name.chars().any(char::is_control)
    {
        return false;
    }
    let path = Path::new(name);
    let Some(stem) = path.file_stem().and_then(|part| part.to_str()) else {
        return false;
    };
    let first = stem
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_lowercase();
    let reserved = matches!(first.as_str(), "con" | "prn" | "aux" | "nul")
        || first
            .strip_prefix("com")
            .or_else(|| first.strip_prefix("lpt"))
            .is_some_and(|suffix| {
                matches!(
                    suffix,
                    "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
                )
            });
    !reserved && !stem.is_empty() && !stem.ends_with(['.', ' ']) && supports_text(path)
}

#[derive(Serialize)]
struct RenamedDocument {
    id: u64,
    name: String,
}

#[tauri::command]
async fn rename_document(
    window: WebviewWindow,
    profile: State<'_, Profile>,
    state: State<'_, Mutex<Editor>>,
    id: u64,
    name: String,
) -> Result<RenamedDocument, String> {
    local(&window)?;
    if !valid_rename(&name) {
        return Err("Enter a valid file name for a text or Markdown document.".into());
    }
    let mut editor = state.lock().unwrap();
    let document = editor
        .current
        .as_ref()
        .filter(|document| document.id == id)
        .ok_or("The active document changed. Try renaming it again.")?;
    let path = &document.selection.path;
    if path.file_name().is_some_and(|part| part == name.as_str()) {
        return Ok(RenamedDocument { id, name });
    }
    let parent = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    let parent = parent.canonicalize().map_err(|error| error.to_string())?;
    let source = parent.join(path.file_name().ok_or("The current file has no name.")?);
    let destination = parent.join(&name);
    let lock = |path: &Path| {
        profile.lock_document_write(path).map_err(|_| {
            "Another NeightPlus window is updating the file. Try renaming it again.".to_owned()
        })
    };
    let _source_lock = lock(&source)?;
    let _destination_lock = if storage::document_key(&source) == storage::document_key(&destination)
    {
        None
    } else {
        Some(lock(&destination)?)
    };
    let owner = claim(&editor, &profile, &destination);
    files::rename_document(&source, &destination, document.format.original_bytes()).map_err(|error| {
        match error.kind() {
            io::ErrorKind::AlreadyExists => "A file with this name already exists in this folder.".into(),
            io::ErrorKind::PermissionDenied => "This file could not be renamed in its folder. Check your folder access or use Save As to create a copy.".into(),
            _ => format!("Could not rename the file. {error}"),
        }
    })?;
    editor.serial += 1;
    let id = editor.serial;
    let document = editor.current.as_mut().unwrap();
    document.id = id;
    document.selection.path = destination;
    document.owner = owner;
    editor.staged = None;
    report_resume(&window, &profile, &editor);
    Ok(RenamedDocument { id, name })
}

fn suggested_name(text: &str) -> String {
    let words = text
        .split_whitespace()
        .take(4)
        .collect::<Vec<_>>()
        .join(" ");
    let usable: String = words
        .chars()
        .filter(|character| !character.is_control() && !"/\\:*?\"<>|".contains(*character))
        .take(64)
        .collect();
    let name = usable.trim_matches(['.', ' ']);
    format!("{}.txt", if name.is_empty() { "Untitled" } else { name })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveRequest {
    text: String,
    save_as: bool,
    convert: bool,
    #[serde(default)]
    background: bool,
    suggested: Option<String>,
}

#[tauri::command]
async fn save(
    window: WebviewWindow,
    profile: State<'_, Profile>,
    state: State<'_, Mutex<Editor>>,
    request: SaveRequest,
) -> Result<Option<Snapshot>, String> {
    local(&window)?;
    let background = request.background;
    let result = save_document(&window, &profile, &state, request);
    let outcome = match (&result, background) {
        (Ok(Some(_)), true) => Some(SaveOutcome::Autosaved),
        (Err(_), true) => Some(SaveOutcome::AutosaveDeferred),
        (Ok(Some(_)), false) => Some(SaveOutcome::Saved),
        (Err(_), false) => Some(SaveOutcome::SaveRefused),
        (Ok(None), _) => None,
    };
    if let Some(outcome) = outcome {
        profile.record_save_activity(outcome);
    }
    result
}

fn save_document(
    window: &WebviewWindow,
    profile: &Profile,
    state: &Mutex<Editor>,
    request: SaveRequest,
) -> Result<Option<Snapshot>, String> {
    let SaveRequest {
        text,
        save_as,
        convert,
        background,
        suggested,
    } = request;
    let current = state
        .lock()
        .unwrap()
        .current
        .as_ref()
        .map(|document| (document.id, document.selection.clone()));
    let selected = match (&current, save_as) {
        (Some((_, current)), false) => current.clone(),
        _ if background => return Ok(None),
        _ => {
            let name = current
                .as_ref()
                .and_then(|(_, selected)| selected.path.file_name())
                .and_then(|name| name.to_str())
                .map(str::to_owned)
                .or_else(|| {
                    suggested.filter(|name| {
                        !name.contains(['/', '\\']) && supports_text(Path::new(name))
                    })
                })
                .unwrap_or_else(|| suggested_name(&text));
            let Some(selected) = platform::choose(window, Picker::Save(name))? else {
                return Ok(None);
            };
            selected
        }
    };
    let mut editor = state.lock().unwrap();
    if editor.current.as_ref().map(|document| document.id) != current.as_ref().map(|(id, _)| *id) {
        return Err("The active document changed during the save. Try again.".into());
    }
    let owner = claim(&editor, profile, &selected.path);
    if background && owner.is_none() {
        return Err(
            "Another NeightPlus window has this document open. Your edits are backed up locally."
                .into(),
        );
    }
    let empty = Format::decode(Vec::new())?;
    let format = editor
        .current
        .as_ref()
        .map(|document| &document.format)
        .unwrap_or(&empty);
    let bytes = format.encode(&text, convert)?;
    let written = format.saved_format(bytes)?;
    let expected = current
        .as_ref()
        .filter(|(_, previous)| storage::same_document(&previous.path, &selected.path))
        .map(|_| format.original_bytes());
    profile
        .lock_document_write(&selected.path)
        .and_then(|_lock| {
            files::replace_with_expected(&selected.path, written.original_bytes(), expected)
        })
        .map_err(|error| {
            format!(
                "Could not safely save {}. {error} Choose Save As if access is unavailable.",
                selected.path.display()
            )
        })?;
    editor.serial += 1;
    let saved = Document {
        id: editor.serial,
        selection: selected,
        format: written,
        owner,
    };
    let snapshot = saved.snapshot();
    editor.current = Some(saved);
    if !background {
        report_resume(window, profile, &editor);
    }
    Ok(Some(snapshot))
}

#[tauri::command]
async fn recovery(
    window: WebviewWindow,
    profile: State<'_, Profile>,
) -> Result<Option<Draft>, String> {
    local(&window)?;
    profile.recovery().map_err(|error| error.to_string())
}

#[tauri::command]
async fn checkpoint(
    window: WebviewWindow,
    profile: State<'_, Profile>,
    draft: Draft,
) -> Result<(), String> {
    local(&window)?;
    let result = profile.checkpoint(&draft);
    profile.record_save_activity(if result.is_ok() {
        SaveOutcome::Protected
    } else {
        SaveOutcome::CheckpointFailed
    });
    result.map_err(|error| error.to_string())
}

#[tauri::command]
async fn clear_recovery(window: WebviewWindow, profile: State<'_, Profile>) -> Result<(), String> {
    local(&window)?;
    let result = profile.clear_recovery();
    if result.is_err() {
        profile.record_save_activity(SaveOutcome::ClearFailed);
    }
    result.map_err(|error| error.to_string())
}

#[tauri::command]
async fn export_pdf(
    window: WebviewWindow,
    editor: State<'_, Mutex<Editor>>,
    name: String,
    bytes: Vec<u8>,
) -> Result<Option<String>, String> {
    local(&window)?;
    if !bytes.starts_with(b"%PDF-") {
        return Err("The renderer did not produce a valid PDF.".into());
    }
    let Some(selected) = platform::choose(&window, Picker::Pdf(name))? else {
        return Ok(None);
    };
    if !selected
        .path
        .extension()
        .and_then(|value| value.to_str())
        .is_some_and(|value| value.eq_ignore_ascii_case("pdf"))
    {
        return Err("Use a .pdf filename.".into());
    }
    files::replace(&selected.path, &bytes)
        .map_err(|error| format!("Could not save the PDF safely. {error}"))?;
    let path = selected.path.display().to_string();
    editor.lock().unwrap().exported_pdf = Some(selected);
    Ok(Some(path))
}

#[tauri::command]
fn finish_pdf_export(
    window: WebviewWindow,
    editor: State<'_, Mutex<Editor>>,
    open: bool,
) -> Result<(), String> {
    local(&window)?;
    let selected = editor.lock().unwrap().exported_pdf.take();
    if let Some(selected) = selected.filter(|_| open) {
        window
            .opener()
            .open_path(selected.path.to_string_lossy(), None::<&str>)
            .map_err(|error| format!("The PDF was saved, but could not be opened. {error}"))?;
    }
    Ok(())
}

#[tauri::command]
fn clipboard_text(window: WebviewWindow) -> Result<String, String> {
    local(&window)?;
    window
        .clipboard()
        .read_text()
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn input_layout(window: WebviewWindow) -> Result<Option<String>, String> {
    local(&window)?;
    Ok(platform::current_layout().map(|layout| layout.name))
}

#[tauri::command]
fn open_external(window: WebviewWindow, url: String) -> Result<(), String> {
    local(&window)?;
    let url = tauri::Url::parse(&url).map_err(|error| error.to_string())?;
    if !matches!(url.scheme(), "http" | "https" | "mailto")
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("Use an HTTP, HTTPS, or mailto link without credentials.".into());
    }
    window
        .opener()
        .open_url(url.as_str(), None::<&str>)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn title(window: WebviewWindow, caption: String) -> Result<(), String> {
    local(&window)?;
    window
        .set_title(&caption)
        .map_err(|error| error.to_string())
}

fn request_exit(app: &AppHandle, action: &'static str) {
    let lifecycle = app.state::<Mutex<Lifecycle>>();
    let mut state = lifecycle.lock().unwrap();
    if state.pending.is_some() || state.allowed {
        return;
    }
    state.pending = Some(action);
    if state.ready && app.emit_to("main", "editor-action", action).is_err() {
        state.pending = None;
    }
}

#[tauri::command]
fn editor_ready(window: WebviewWindow) -> Result<(), String> {
    local(&window)?;
    let lifecycle = window.state::<Mutex<Lifecycle>>();
    let mut state = lifecycle.lock().unwrap();
    state.ready = true;
    if window.state::<Incoming>().0.lock().unwrap().is_some() {
        let _ = window.emit("editor-action", "osOpen");
    }
    if let Some(action) = state.pending {
        if window.emit("editor-action", action).is_err() {
            state.pending = None;
        }
    }
    Ok(())
}

#[tauri::command]
fn finish(window: WebviewWindow, app: AppHandle, approved: bool) -> Result<(), String> {
    local(&window)?;
    let lifecycle = app.state::<Mutex<Lifecycle>>();
    let mut state = lifecycle.lock().unwrap();
    if state.pending.take().is_none() {
        return Ok(());
    }
    state.allowed = approved;
    drop(state);
    if approved {
        app.exit(0);
    }
    Ok(())
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Mutex::new(Editor::default()))
        .manage(Mutex::new(Lifecycle::default()))
        .manage(Incoming::default())
        .invoke_handler(tauri::generate_handler![
            pick, activate, rename_document, save, title, finish, editor_ready, resume_document, configure_resume,
            recovery, checkpoint, clear_recovery, clipboard_text, input_layout, open_external, export_pdf, finish_pdf_export,
            native::menu_sync, native::open_menu, native::fullscreen, native::keyboard_layouts, native::switch_layout, native::fonts, native::pdf_font,
            native::debug_info, native::show_debug_path, native::new_window, native::recovery_folder, native::empty_recovery,
            native::writing_folders, native::copy_text, native::probe_url, native::default_markdown,
            native::mode_preset, native::markdown_image, share::share_text
        ])
        .setup(|app| {
            let folder = app.path().app_data_dir()?;
            let new_window = std::env::args_os().any(|arg| arg == "--new-window");
            let profile = match if new_window { Profile::secondary(folder) }
                else { Profile::open(folder.clone()).or_else(|_| Profile::secondary(folder)) } {
                Ok(profile) => profile,
                Err(error) => {
                    return Err(std::io::Error::other(format!(
                        "NeightPlus could not open its recovery storage. Close another instance and try again. {error}"
                    )).into());
                }
            };
            #[cfg(target_os = "macos")]
            native::load_writing_folders(&profile, &app.state::<Mutex<Editor>>());
            app.manage(profile);
            menu::install(app)?;
            if let Some(path) = std::env::args_os().skip(1).map(PathBuf::from).find(|path| supports_text(path)) {
                queue_open(app.handle(), path);
            }
            Ok(())
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "close" => request_exit(app, "close"),
            "quit" => request_exit(app, "quit"),
            action => { let _ = app.emit_to("main", "editor-action", action); }
        })
        .on_window_event(|window, event| {
            if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
                if let Some(path) = paths.iter().find(|path| supports_text(path)) {
                    queue_open(window.app_handle(), path.clone());
                }
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                if !window.state::<Mutex<Lifecycle>>().lock().unwrap().allowed {
                    api.prevent_close();
                    request_exit(window.app_handle(), "close");
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("failed to initialize NeightPlus");

    app.run(|app, event| {
        #[cfg(target_os = "macos")]
        if let RunEvent::Opened { urls } = &event {
            if let Some(path) = urls
                .iter()
                .filter_map(|url| url.to_file_path().ok())
                .find(|path| supports_text(path))
            {
                queue_open(app, path);
            }
        }
        if let RunEvent::ExitRequested { api, .. } = event {
            if !app.state::<Mutex<Lifecycle>>().lock().unwrap().allowed {
                api.prevent_exit();
                request_exit(app, "quit");
            }
        }
    });
}
