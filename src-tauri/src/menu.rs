use std::collections::HashMap;
use tauri::{
    menu::{
        CheckMenuItem, CheckMenuItemBuilder, MenuBuilder, MenuItem, MenuItemBuilder, MenuItemKind,
        PredefinedMenuItem, Submenu, SubmenuBuilder,
    },
    App, Manager, Result, Wry,
};

enum Entry {
    Action(&'static str, &'static str, &'static str),
    Check(&'static str, &'static str, &'static str),
    Group(&'static str, &'static [Entry]),
    EditRole(&'static str),
    Divider,
}

use Entry::{Action as A, Check as C, Divider as D, EditRole as R, Group as G};

const FILE: &[Entry] = &[
    A("new", "New", "CmdOrCtrl+N"),
    A("newWindow", "New Window", "CmdOrCtrl+Shift+N"),
    A("open", "Open…", "CmdOrCtrl+O"),
    D,
    A("save", "Save", "CmdOrCtrl+S"),
    A("saveAs", "Save As…", "CmdOrCtrl+Shift+S"),
    D,
    A("exportPdf", "Export Text to PDF…", ""),
    D,
    A("recoveryFolder", "View Recovery Folder", ""),
    A("emptyRecovery", "Empty Recovery Folder", ""),
    D,
    A("close", "Exit", ""),
];
const EDIT: &[Entry] = &[
    R("undo"),
    R("redo"),
    D,
    R("cut"),
    R("copy"),
    R("paste"),
    D,
    A("find", "Find…", "CmdOrCtrl+F"),
    A("findNext", "Find Next", "F3"),
    A("replace", "Replace…", "CmdOrCtrl+H"),
    A("replaceAll", "Replace All…", ""),
    A("goTo", "Go To…", "CmdOrCtrl+G"),
    D,
    A("searchWeb", "Search with Google", "CmdOrCtrl+E"),
    D,
    R("selectAll"),
    A("dateTime", "Time/Date", "F5"),
    D,
    A("collapseLines", "Collapse Blank Lines", "CmdOrCtrl+Shift+C"),
    A("insertLines", "Insert Blank Lines", "CmdOrCtrl+Shift+Enter"),
    D,
    A("normalize", "Normalize Unicode (NFC)", ""),
];
const HEADINGS: &[Entry] = &[
    A("h1", "Heading 1", "CmdOrCtrl+1"),
    A("h2", "Heading 2", "CmdOrCtrl+2"),
    A("h3", "Heading 3", "CmdOrCtrl+3"),
    A("h4", "Heading 4", "CmdOrCtrl+4"),
    A("h5", "Heading 5", "CmdOrCtrl+5"),
    A("h6", "Heading 6", "CmdOrCtrl+6"),
];
const MARKDOWN: &[Entry] = &[
    C("preview", "Preview", "CmdOrCtrl+Shift+M"),
    A("refreshPreview", "Refresh Preview", "CmdOrCtrl+Shift+R"),
    D,
    G("Heading", HEADINGS),
    D,
    A("unordered", "Unordered List", ""),
    A("ordered", "Ordered List", ""),
    A("checkbox", "Checkbox", ""),
    D,
    A("emphasis", "Emphasis (Italic)", "CmdOrCtrl+I"),
    A("strong", "Strong (Bold)", "CmdOrCtrl+B"),
    A(
        "strongEmphasis",
        "Strong Emphasis (Bold Italic)",
        "CmdOrCtrl+Shift+B",
    ),
    A("highlight", "Highlight", ""),
    A("strike", "Strikethrough", ""),
    D,
    A("quote", "Quote", ""),
    A("codeBlock", "Code Block", "CmdOrCtrl+Shift+K"),
    D,
    A("insertImage", "Image…", ""),
    A("insertLink", "Hyperlink…", "CmdOrCtrl+K"),
    D,
    A("rule", "Horizontal Rule", ""),
    A("table", "Table Template", ""),
];
const SPACING: &[Entry] = &[
    C("spacing12", "Condensed", ""),
    C("spacing15", "Single Line", ""),
    C("spacing175", "1.5 Lines", ""),
    C("spacing20", "Double", ""),
    C("spacing30", "Triple", ""),
];
const MARGINS: &[Entry] = &[
    A("margin5", "5%", ""),
    A("margin10", "10%", ""),
    A("margin15", "15%", ""),
    A("margin20", "20%", ""),
    A("margin25", "25%", ""),
    D,
    A("margin0", "Reset Margin", ""),
];
const STATUS: &[Entry] = &[
    C("statusWords", "Word Count", ""),
    C("statusSentences", "Sentence Count", ""),
    C("statusCharacters", "Character Count", ""),
    A("readingTime", "Reading Time…", ""),
    D,
    C("statusLine", "Cursor Line", ""),
    C("statusColumn", "Cursor Column", ""),
];
const VIEW: &[Entry] = &[
    A("writer", "Writer (சொல்வெளி) Mode", ""),
    A("techie", "Techie (நுட்பர்) Mode", ""),
    G("Save Current Settings to", MODES),
    D,
    #[cfg(target_os = "macos")]
    A("fullscreen", "Full Screen", "Control+Super+F"),
    #[cfg(not(target_os = "macos"))]
    A("fullscreen", "Full Screen", "F11"),
    D,
    G("Line Spacing", SPACING),
    G("Margins", MARGINS),
    D,
    C("lineNumbers", "Gutter Line Numbers", "CmdOrCtrl+Shift+L"),
    C("wordIndex", "Word Index Overlay", "CmdOrCtrl+Shift+W"),
    C("autoHideScrollbar", "Auto-Hide Scrollbar", ""),
    D,
    C("partialWords", "Partial Word Highlighting", ""),
    D,
    G("Status Bar", STATUS),
];
const MODES: &[Entry] = &[
    A("saveWriter", "Writer Mode Preset", ""),
    A("saveTechie", "Techie Mode Preset", ""),
];
const AUTOSAVE: &[Entry] = &[
    C("auto0", "Disabled", ""),
    C("auto2", "Every 2 minutes", ""),
    C("auto5", "Every 5 minutes", ""),
    C("auto15", "Every 15 minutes", ""),
    C("auto30", "Every 30 minutes", ""),
];
const SETTINGS: &[Entry] = &[
    C("resume", "Continue where you left off", ""),
    D,
    A("appearance", "Appearance…", ""),
    A("language", "Language Switch…", ""),
    #[cfg(target_os = "macos")]
    A("writingFolder", "Writing Folders…", ""),
    D,
    G("Auto-Save Interval", AUTOSAVE),
];
const HELP: &[Entry] = &[
    A("shortcuts", "Keyboard Shortcuts…", ""),
    A("debug", "Debug Info", ""),
    D,
    A("github", "NeightPlus on GitHub", ""),
    A("about", "About", ""),
];
const FORMAT: &[Entry] = &[A("font", "Font…", ""), C("wrap", "Word Wrap", "")];

#[derive(Default)]
pub struct MenuState {
    checks: HashMap<&'static str, CheckMenuItem<Wry>>,
    export: Option<MenuItem<Wry>>,
    markdown: Option<Submenu<Wry>>,
    export_mnemonic: Option<char>,
    top_level: Vec<(Submenu<Wry>, &'static str)>,
}

impl MenuState {
    pub fn set_access_key_cues(&self, visible: bool) -> Result<()> {
        #[cfg(windows)]
        let visible = visible && !always_show_access_keys();
        for (menu, title) in &self.top_level {
            let desired = if visible {
                underline_access_key(title)
            } else {
                (*title).to_owned()
            };
            if menu.text()? != desired {
                menu.set_text(desired)?;
            }
        }
        Ok(())
    }

    pub fn sync(&self, checked: &[String], markdown: bool) -> Result<()> {
        for (id, entry) in &self.checks {
            let desired = checked.iter().any(|name| name == id);
            if entry.is_checked()? != desired {
                entry.set_checked(desired)?;
            }
        }
        if let Some(export) = &self.export {
            let label = if markdown {
                "Export Markdown to PDF…"
            } else {
                "Export Text to PDF…"
            };
            let label = with_mnemonic(label, self.export_mnemonic);
            if export.text()? != label {
                export.set_text(label)?;
            }
        }
        if let Some(menu) = &self.markdown {
            if menu.is_enabled()? != markdown {
                set_submenu_enabled(menu, markdown)?;
            }
        }
        Ok(())
    }
}

fn set_submenu_enabled(menu: &Submenu<Wry>, enabled: bool) -> Result<()> {
    // Update child items so their native accelerators follow the same setting.
    for item in menu.items()? {
        match item {
            MenuItemKind::MenuItem(action) => action.set_enabled(enabled)?,
            MenuItemKind::Check(action) => action.set_enabled(enabled)?,
            MenuItemKind::Submenu(submenu) => set_submenu_enabled(&submenu, enabled)?,
            _ => {}
        }
    }
    menu.set_enabled(enabled)
}

#[cfg(windows)]
fn always_show_access_keys() -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::{SystemParametersInfoW, SPI_GETKEYBOARDCUES};
    let mut enabled = 0i32;
    unsafe {
        SystemParametersInfoW(SPI_GETKEYBOARDCUES, 0, &mut enabled as *mut _ as _, 0) != 0
            && enabled != 0
    }
}

// Menu loops consume Escape and mouse clicks before the WebView sees them.
// Restore the labels once Windows exits a native menu loop.
#[cfg(windows)]
fn install_cue_cleanup(app: &App) -> Result<()> {
    use windows_sys::Win32::{
        Foundation::HWND,
        UI::{
            Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
            WindowsAndMessaging::{PostMessageW, WM_APP, WM_EXITMENULOOP, WM_NCDESTROY},
        },
    };
    const HIDE_CUES: u32 = WM_APP + 0x439;
    unsafe extern "system" fn callback(
        hwnd: HWND,
        msg: u32,
        wparam: usize,
        lparam: isize,
        id: usize,
        data: usize,
    ) -> isize {
        if msg == HIDE_CUES {
            let handle = unsafe { &*(data as *const tauri::AppHandle) };
            if let Some(menu) = handle.try_state::<MenuState>() {
                let _ = menu.set_access_key_cues(false);
            }
            return 0;
        }
        if msg == WM_EXITMENULOOP {
            let result = unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) };
            // Post a private message so USER32 has completely unwound the menu loop.
            unsafe { PostMessageW(hwnd, HIDE_CUES, 0, 0) };
            return result;
        }
        if msg == WM_NCDESTROY {
            unsafe {
                RemoveWindowSubclass(hwnd, Some(callback), id);
                drop(Box::from_raw(data as *mut tauri::AppHandle));
            }
        }
        unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) }
    }
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    let hwnd = window.hwnd()?;
    let data = Box::into_raw(Box::new(app.handle().clone()));
    if unsafe { SetWindowSubclass(hwnd.0 as _, Some(callback), 0x4e504b43, data as usize) } == 0 {
        unsafe {
            drop(Box::from_raw(data));
        }
        return Err(std::io::Error::last_os_error().into());
    }
    Ok(())
}

// Keep the native ampersand mnemonic and add a visible underline to its letter.
fn underline_access_key(title: &str) -> String {
    let mut output = String::with_capacity(title.len() + 2);
    let mut after_marker = false;
    for c in title.chars() {
        output.push(c);
        if after_marker {
            output.push('\u{0332}');
            after_marker = false;
        } else if c == '&' {
            after_marker = true;
        }
    }
    output
}

// Assign each Windows menu entry a distinct access key within its submenu.
fn with_mnemonic(title: &str, mnemonic: Option<char>) -> String {
    if let Some(key) = mnemonic {
        if let Some((index, _)) = title
            .char_indices()
            .find(|(_, c)| c.eq_ignore_ascii_case(&key))
        {
            let mut result = title.to_owned();
            result.insert(index, '&');
            return result;
        }
        return format!("{title} (&{})", key.to_ascii_uppercase());
    }
    title.to_owned()
}

fn next_mnemonic(title: &str, used: &mut Vec<char>) -> Option<char> {
    let key = title
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .map(|c| c.to_ascii_lowercase())
        .find(|c| !used.contains(c))
        .or_else(|| ('a'..='z').find(|c| !used.contains(c)))?;
    used.push(key);
    Some(key)
}

// Windows routes application shortcuts through the focused WebView. Keep
// native menu hints without registering a second Win32 accelerator handler.
fn menu_label(title: &str, shortcut: &str) -> String {
    if cfg!(windows) && !shortcut.is_empty() {
        format!("{title}\t{}", shortcut.replace("CmdOrCtrl", "Ctrl"))
    } else {
        title.to_owned()
    }
}

fn item(app: &App, id: &str, title: &str, shortcut: &str) -> Result<MenuItem<Wry>> {
    let mut item = MenuItemBuilder::with_id(id, menu_label(title, shortcut));
    if !cfg!(windows) && !shortcut.is_empty() {
        item = item.accelerator(shortcut);
    }
    item.build(app)
}

fn submenu(
    app: &App,
    title: &str,
    entries: &[Entry],
    state: &mut MenuState,
) -> Result<tauri::menu::Submenu<Wry>> {
    let mut menu = SubmenuBuilder::new(app, title);
    let mut used = Vec::new();
    for entry in entries {
        menu = match entry {
            D => menu.separator(),
            G(label, children) => {
                let key = if cfg!(windows) {
                    next_mnemonic(label, &mut used)
                } else {
                    None
                };
                menu.item(&submenu(app, &with_mnemonic(label, key), children, state)?)
            }
            A(id, label, shortcut) => {
                let key = if cfg!(windows) {
                    next_mnemonic(label, &mut used)
                } else {
                    None
                };
                let action = item(app, id, &with_mnemonic(label, key), shortcut)?;
                if *id == "exportPdf" {
                    state.export = Some(action.clone());
                    state.export_mnemonic = key;
                }
                menu.item(&action)
            }
            C(id, label, shortcut) => {
                let key = if cfg!(windows) {
                    next_mnemonic(label, &mut used)
                } else {
                    None
                };
                let mut builder = CheckMenuItemBuilder::with_id(
                    *id,
                    menu_label(&with_mnemonic(label, key), shortcut),
                );
                if !cfg!(windows) && !shortcut.is_empty() {
                    builder = builder.accelerator(shortcut);
                }
                let action = builder.build(app)?;
                state.checks.insert(id, action.clone());
                menu.item(&action)
            }
            R(role) => {
                let title = match *role {
                    "undo" => "Undo",
                    "redo" => "Redo",
                    "cut" => "Cut",
                    "copy" => "Copy",
                    "paste" => "Paste",
                    "selectAll" => "Select All",
                    _ => unreachable!(),
                };
                let key = if cfg!(windows) {
                    next_mnemonic(title, &mut used)
                } else {
                    None
                };
                let label = if cfg!(windows) {
                    Some(with_mnemonic(title, key))
                } else {
                    None
                };
                let action = match *role {
                    "undo" => PredefinedMenuItem::undo(app, label.as_deref())?,
                    "redo" => PredefinedMenuItem::redo(app, label.as_deref())?,
                    "cut" => PredefinedMenuItem::cut(app, label.as_deref())?,
                    "copy" => PredefinedMenuItem::copy(app, label.as_deref())?,
                    "paste" => PredefinedMenuItem::paste(app, label.as_deref())?,
                    "selectAll" => PredefinedMenuItem::select_all(app, label.as_deref())?,
                    _ => unreachable!("unknown native edit role"),
                };
                menu.item(&action)
            }
        };
    }
    menu.build()
}

pub fn install(app: &App) -> Result<()> {
    let mut menu = MenuBuilder::new(app);
    #[cfg(target_os = "macos")]
    {
        let application = SubmenuBuilder::new(app, "NeightPlus")
            .item(&item(app, "quit", "Quit NeightPlus", "CmdOrCtrl+Q")?)
            .build()?;
        menu = menu.item(&application);
    }
    let mut state = MenuState::default();
    let (file, edit, markdown, format, view, settings, help) = if cfg!(target_os = "windows") {
        (
            "&File",
            "&Edit",
            "&Markdown",
            "F&ormat",
            "&View",
            "&Settings",
            "&Help",
        )
    } else {
        (
            "File", "Edit", "Markdown", "Format", "View", "Settings", "Help",
        )
    };
    for (label, entries) in [
        (file, FILE),
        (edit, EDIT),
        (markdown, MARKDOWN),
        (format, FORMAT),
        (view, VIEW),
        (settings, SETTINGS),
        (help, HELP),
    ] {
        let entry = submenu(app, label, entries, &mut state)?;
        if label == markdown {
            state.markdown = Some(entry.clone());
        }
        if cfg!(windows) {
            state.top_level.push((entry.clone(), label));
        }
        menu = menu.item(&entry);
    }
    app.set_menu(menu.build()?)?;
    app.manage(state);
    #[cfg(windows)]
    install_cue_cleanup(app)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn verify_keys(entries: &[Entry]) {
        let mut used = Vec::new();
        for entry in entries {
            let title = match entry {
                A(_, title, _) | C(_, title, _) | G(title, _) => *title,
                R(role) => match *role {
                    "undo" => "Undo",
                    "redo" => "Redo",
                    "cut" => "Cut",
                    "copy" => "Copy",
                    "paste" => "Paste",
                    "selectAll" => "Select All",
                    _ => unreachable!(),
                },
                D => continue,
            };
            let key = next_mnemonic(title, &mut used)
                .unwrap_or_else(|| panic!("No access key for {title}"));
            assert!(with_mnemonic(title, Some(key)).contains('&'));
            if let G(_, children) = entry {
                verify_keys(children);
            }
        }
    }

    #[test]
    fn windows_menus_have_unique_access_keys() {
        assert_eq!(underline_access_key("&File"), "&F\u{0332}ile");
        assert_eq!(underline_access_key("F&ormat"), "F&o\u{0332}rmat");
        for menu in [FILE, EDIT, MARKDOWN, FORMAT, VIEW, SETTINGS, HELP] {
            verify_keys(menu);
        }
        let mut used = Vec::new();
        for title in ["New", "New Window", "Open…"] {
            next_mnemonic(title, &mut used);
        }
        assert_eq!(next_mnemonic("Save", &mut used), Some('s'));
        assert_eq!(
            with_mnemonic("Export Markdown to PDF…", Some('x')),
            "E&xport Markdown to PDF…"
        );
    }
}
