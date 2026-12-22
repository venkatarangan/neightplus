use serde::Serialize;
use std::path::PathBuf;
use tauri::WebviewWindow;

#[derive(Clone)]
pub struct Selection {
    pub path: PathBuf,
    #[cfg(target_os = "macos")]
    scope: Option<std::sync::Arc<mac::Scope>>,
}

pub enum Picker {
    Open,
    Save(String),
    Pdf(String),
    Image,
    #[cfg(target_os = "macos")]
    Folder,
}

#[derive(Clone, Serialize)]
pub struct Layout {
    pub id: String,
    pub name: String,
}

impl Selection {
    pub fn external(path: PathBuf) -> Self {
        #[cfg(target_os = "macos")]
        {
            mac::external(path)
        }
        #[cfg(not(target_os = "macos"))]
        {
            Self { path }
        }
    }

    pub fn bookmark(&self) -> Result<Vec<u8>, String> {
        #[cfg(target_os = "macos")]
        {
            let scope = self
                .scope
                .as_ref()
                .ok_or("Select the document again to remember it.")?;
            mac::bookmark(&scope.url)
        }
        #[cfg(not(target_os = "macos"))]
        {
            serde_json::to_vec(&self.path).map_err(|error| error.to_string())
        }
    }

    pub fn restore(bytes: &[u8]) -> Result<Self, String> {
        #[cfg(target_os = "macos")]
        {
            mac::restore(bytes)
        }
        #[cfg(not(target_os = "macos"))]
        {
            let path = serde_json::from_slice(bytes).map_err(|error| error.to_string())?;
            Ok(Self { path })
        }
    }
}

pub fn choose(window: &WebviewWindow, picker: Picker) -> Result<Option<Selection>, String> {
    #[cfg(target_os = "macos")]
    {
        mac::choose(window, picker)
    }
    #[cfg(not(target_os = "macos"))]
    {
        use tauri_plugin_dialog::DialogExt;
        let dialog = window.dialog().file().set_parent(window);
        let path = match picker {
            Picker::Open => dialog
                .add_filter("Text and Markdown", &["txt", "md", "markdown"])
                .add_filter("All files", &["*"])
                .blocking_pick_file(),
            Picker::Image => dialog
                .add_filter("Images", &["png", "jpg", "jpeg", "gif", "webp"])
                .blocking_pick_file(),
            Picker::Save(name) => dialog
                .add_filter("Text and Markdown", &["txt", "md", "markdown"])
                .add_filter("All files", &["*"])
                .set_file_name(name)
                .blocking_save_file(),
            Picker::Pdf(name) => dialog
                .add_filter("PDF", &["pdf"])
                .set_file_name(name)
                .blocking_save_file(),
        };
        path.map(|path| {
            path.into_path()
                .map(|path| Selection { path })
                .map_err(|error| error.to_string())
        })
        .transpose()
    }
}

pub fn layouts() -> Vec<Layout> {
    #[cfg(target_os = "macos")]
    {
        mac::layouts()
    }
    #[cfg(target_os = "windows")]
    {
        windows::layouts()
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Vec::new()
    }
}

pub fn current_layout() -> Option<Layout> {
    #[cfg(target_os = "macos")]
    {
        mac::current_layout()
    }
    #[cfg(target_os = "windows")]
    {
        windows::current_layout()
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        None
    }
}

pub fn select_layout(id: &str) -> bool {
    #[cfg(target_os = "macos")]
    {
        mac::select_layout(id)
    }
    #[cfg(target_os = "windows")]
    {
        windows::select_layout(id)
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = id;
        false
    }
}

pub fn font_families(window: &WebviewWindow) -> Result<Vec<String>, String> {
    #[cfg(target_os = "macos")]
    {
        mac::font_families(window)
    }
    #[cfg(target_os = "windows")]
    {
        let _ = window;
        Ok(windows::font_families())
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = window;
        Ok(Vec::new())
    }
}

#[cfg(target_os = "macos")]
pub fn set_markdown_default(window: &WebviewWindow) -> Result<(), String> {
    mac::set_markdown_default(window)
}

#[cfg(target_os = "macos")]
mod mac {
    use super::{Layout, Picker, Selection, WebviewWindow};
    use objc2::{rc::Retained, runtime::Bool, MainThreadMarker};
    use objc2_app_kit::{NSFontManager, NSModalResponseOK, NSOpenPanel, NSSavePanel, NSWorkspace};
    use objc2_foundation::{
        NSArray, NSBundle, NSData, NSError, NSString, NSURLBookmarkCreationOptions,
        NSURLBookmarkResolutionOptions, NSURL,
    };
    use objc2_uniform_type_identifiers::UTType;
    use std::{
        ffi::c_void,
        sync::{mpsc, Arc},
    };

    pub struct Scope {
        pub url: Retained<NSURL>,
        stop: bool,
    }

    impl Drop for Scope {
        fn drop(&mut self) {
            if self.stop {
                unsafe { self.url.stopAccessingSecurityScopedResource() };
            }
        }
    }

    fn selection(url: Retained<NSURL>) -> Result<Selection, String> {
        let scope = Arc::new(Scope { url, stop: true });
        let path = scope
            .url
            .to_file_path()
            .ok_or("The selection is not a local file.")?;
        Ok(Selection {
            path,
            scope: Some(scope),
        })
    }

    pub fn bookmark(url: &NSURL) -> Result<Vec<u8>, String> {
        url.bookmarkDataWithOptions_includingResourceValuesForKeys_relativeToURL_error(
            NSURLBookmarkCreationOptions::WithSecurityScope,
            None,
            None,
        )
        .map(|bytes| bytes.to_vec())
        .map_err(|_| {
            "macOS couldn't remember access. Use File → Open to select the document again.".into()
        })
    }

    pub fn restore(bytes: &[u8]) -> Result<Selection, String> {
        let mut stale = Bool::NO;
        let url = unsafe {
            NSURL::URLByResolvingBookmarkData_options_relativeToURL_bookmarkDataIsStale_error(
                &NSData::with_bytes(bytes),
                NSURLBookmarkResolutionOptions::WithSecurityScope
                    | NSURLBookmarkResolutionOptions::WithoutUI,
                None,
                &mut stale,
            )
        }
        .map_err(|_| {
            "The remembered document could not be found. Use File → Open to select it again."
        })?;
        if !unsafe { url.startAccessingSecurityScopedResource() } {
            return Err(
                "Access to the remembered document expired. Use File → Open to select it again."
                    .into(),
            );
        }
        // The next successful activation rewrites the bookmark using the resolved URL.
        selection(url)
    }

    fn formats(extensions: &[&str]) -> Retained<NSArray<UTType>> {
        let types: Vec<_> = extensions
            .iter()
            .filter_map(|extension| {
                UTType::typeWithFilenameExtension(&NSString::from_str(extension))
            })
            .collect();
        NSArray::from_retained_slice(&types)
    }

    fn panel(picker: Picker) -> Result<Option<Selection>, String> {
        let main = MainThreadMarker::new().ok_or("A file picker requires the main thread.")?;
        let url = match picker {
            Picker::Open | Picker::Image | Picker::Folder => {
                let folder = matches!(picker, Picker::Folder);
                let panel = NSOpenPanel::openPanel(main);
                panel.setCanChooseDirectories(folder);
                panel.setCanChooseFiles(!folder);
                panel.setAllowsMultipleSelection(false);
                if matches!(picker, Picker::Image) {
                    panel.setAllowedContentTypes(&formats(&["png", "jpg", "jpeg", "gif", "webp"]));
                }
                if panel.runModal() != NSModalResponseOK {
                    return Ok(None);
                }
                panel.URL()
            }
            Picker::Save(name) | Picker::Pdf(name) => {
                let extensions: &[&str] = if name.to_lowercase().ends_with(".pdf") {
                    &["pdf"]
                } else {
                    &["txt", "md", "markdown"]
                };
                let panel = NSSavePanel::savePanel(main);
                panel.setAllowedContentTypes(&formats(extensions));
                panel.setAllowsOtherFileTypes(extensions.len() != 1);
                panel.setNameFieldStringValue(&NSString::from_str(&name));
                if panel.runModal() != NSModalResponseOK {
                    return Ok(None);
                }
                panel.URL()
            }
        };
        url.map(selection).transpose()
    }

    pub fn choose(window: &WebviewWindow, picker: Picker) -> Result<Option<Selection>, String> {
        let (sender, receiver) = mpsc::sync_channel(1);
        window
            .run_on_main_thread(move || {
                let _ = sender.send(panel(picker));
            })
            .map_err(|error| error.to_string())?;
        receiver
            .recv()
            .map_err(|_| "The file picker did not complete.")?
    }

    pub fn external(path: std::path::PathBuf) -> Selection {
        let scope = NSURL::from_file_path(&path).map(|url| {
            let stop = unsafe { url.startAccessingSecurityScopedResource() };
            Arc::new(Scope { url, stop })
        });
        Selection { path, scope }
    }

    type Cf = *const c_void;

    #[link(name = "Carbon", kind = "framework")]
    unsafe extern "C" {
        fn TISCopyCurrentKeyboardInputSource() -> Cf;
        fn TISCreateInputSourceList(properties: Cf, include_all_installed: u8) -> Cf;
        fn TISSelectInputSource(source: Cf) -> i32;
        fn TISGetInputSourceProperty(source: Cf, property: Cf) -> Cf;
        static kTISPropertyLocalizedName: Cf;
        static kTISPropertyInputSourceID: Cf;
        static kTISPropertyInputSourceIsSelectCapable: Cf;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        fn CFRelease(value: Cf);
        fn CFArrayGetCount(value: Cf) -> isize;
        fn CFArrayGetValueAtIndex(value: Cf, index: isize) -> Cf;
        fn CFBooleanGetValue(value: Cf) -> u8;
    }

    struct OwnedCf(Cf);
    impl OwnedCf {
        fn new(value: Cf) -> Option<Self> {
            (!value.is_null()).then_some(Self(value))
        }
    }
    impl Drop for OwnedCf {
        fn drop(&mut self) {
            unsafe { CFRelease(self.0) }
        }
    }

    fn describe(source: Cf) -> Option<Layout> {
        unsafe {
            let id = TISGetInputSourceProperty(source, kTISPropertyInputSourceID)
                .cast::<NSString>()
                .as_ref()?
                .to_string();
            let name = TISGetInputSourceProperty(source, kTISPropertyLocalizedName)
                .cast::<NSString>()
                .as_ref()
                .map(ToString::to_string)
                .unwrap_or_else(|| id.clone());
            Some(Layout { id, name })
        }
    }

    fn enabled_sources<T>(read: impl FnOnce(Vec<(Cf, Layout)>) -> T) -> T {
        let Some(sources) = OwnedCf::new(unsafe { TISCreateInputSourceList(std::ptr::null(), 0) })
        else {
            return read(Vec::new());
        };
        let values = unsafe {
            (0..CFArrayGetCount(sources.0))
                .filter_map(|i| {
                    let source = CFArrayGetValueAtIndex(sources.0, i);
                    let capable =
                        TISGetInputSourceProperty(source, kTISPropertyInputSourceIsSelectCapable);
                    if capable.is_null() || CFBooleanGetValue(capable) == 0 {
                        return None;
                    }
                    describe(source).map(|layout| (source, layout))
                })
                .collect()
        };
        read(values)
    }

    pub fn layouts() -> Vec<Layout> {
        enabled_sources(|sources| sources.into_iter().map(|(_, layout)| layout).collect())
    }
    pub fn current_layout() -> Option<Layout> {
        let source = OwnedCf::new(unsafe { TISCopyCurrentKeyboardInputSource() })?;
        describe(source.0)
    }
    pub fn select_layout(id: &str) -> bool {
        enabled_sources(|sources| {
            sources
                .into_iter()
                .find(|(_, layout)| layout.id == id)
                .is_some_and(|(source, _)| unsafe { TISSelectInputSource(source) == 0 })
        })
    }
    pub fn font_families(window: &WebviewWindow) -> Result<Vec<String>, String> {
        fn enumerate(main: MainThreadMarker) -> Vec<String> {
            NSFontManager::sharedFontManager(main)
                .availableFontFamilies()
                .iter()
                .map(|font| font.to_string())
                .collect()
        }

        if let Some(main) = MainThreadMarker::new() {
            return Ok(enumerate(main));
        }
        let (reply, receiver) = mpsc::sync_channel(1);
        window
            .run_on_main_thread(move || {
                let _ = reply.send(MainThreadMarker::new().map(enumerate));
            })
            .map_err(|error| error.to_string())?;
        receiver
            .recv_timeout(std::time::Duration::from_secs(5))
            .ok()
            .flatten()
            .ok_or_else(|| "The installed font list is unavailable.".into())
    }
    pub fn set_markdown_default(window: &WebviewWindow) -> Result<(), String> {
        let (reply, receiver) = mpsc::channel();
        window
            .run_on_main_thread(move || {
                let application = NSBundle::mainBundle().bundleURL();
                let workspace = NSWorkspace::sharedWorkspace();
                let kind =
                    UTType::typeWithIdentifier(&NSString::from_str("net.daringfireball.markdown"));
                let Some(kind) = kind else {
                    let _ = reply.send(Err("Markdown is not registered on this Mac.".into()));
                    return;
                };
                let callback = block2::RcBlock::new(move |error: *mut NSError| {
                    let result = unsafe { error.as_ref() }.map_or(Ok(()), |error| {
                        Err(error.localizedDescription().to_string())
                    });
                    let _ = reply.send(result);
                });
                workspace.setDefaultApplicationAtURL_toOpenContentType_completionHandler(
                    &application,
                    &kind,
                    Some(&callback),
                );
            })
            .map_err(|error| error.to_string())?;
        receiver
            .recv_timeout(std::time::Duration::from_secs(60))
            .map_err(|_| "The default app change was not confirmed.".to_string())?
    }
}

#[cfg(target_os = "windows")]
mod windows {
    use super::Layout;
    use windows_sys::Win32::{
        Globalization::{GetLocaleInfoW, LOCALE_SLANGUAGE},
        Graphics::Gdi::{EnumFontFamiliesExW, GetDC, ReleaseDC, LOGFONTW, TEXTMETRICW},
        UI::Input::KeyboardAndMouse::{
            ActivateKeyboardLayout, GetKeyboardLayout, GetKeyboardLayoutList, HKL,
            KLF_SETFORPROCESS,
        },
    };

    fn describe(handle: HKL) -> Layout {
        let number = handle as usize;
        let id = format!("{number:X}");
        let mut buffer = [0u16; 128];
        let length = unsafe {
            GetLocaleInfoW(
                (number & 0xffff) as u32,
                LOCALE_SLANGUAGE,
                buffer.as_mut_ptr(),
                buffer.len() as i32,
            )
        };
        let name = if length > 1 {
            String::from_utf16_lossy(&buffer[..length as usize - 1])
        } else {
            "Keyboard layout".into()
        };
        Layout {
            id,
            name: format!("{name} ({:04X})", (number >> 16) & 0xffff),
        }
    }

    fn handles() -> Vec<HKL> {
        let count = unsafe { GetKeyboardLayoutList(0, std::ptr::null_mut()) };
        if count <= 0 {
            return Vec::new();
        }
        let mut handles = vec![std::ptr::null_mut(); count as usize];
        let count = unsafe { GetKeyboardLayoutList(count, handles.as_mut_ptr()) };
        handles.truncate(count.max(0) as usize);
        handles
    }
    pub fn layouts() -> Vec<Layout> {
        handles().into_iter().map(describe).collect()
    }
    pub fn current_layout() -> Option<Layout> {
        let handle = unsafe { GetKeyboardLayout(0) };
        (!handle.is_null()).then(|| describe(handle))
    }
    pub fn select_layout(id: &str) -> bool {
        let Some(handle) = handles()
            .into_iter()
            .find(|handle| describe(*handle).id == id)
        else {
            return false;
        };
        unsafe { !ActivateKeyboardLayout(handle, KLF_SETFORPROCESS).is_null() }
    }

    unsafe extern "system" fn collect(
        font: *const LOGFONTW,
        _: *const TEXTMETRICW,
        _: u32,
        data: isize,
    ) -> i32 {
        let names = unsafe { &mut *(data as *mut Vec<String>) };
        let name = unsafe { &(*font).lfFaceName };
        let end = name
            .iter()
            .position(|unit| *unit == 0)
            .unwrap_or(name.len());
        let name = String::from_utf16_lossy(&name[..end]);
        if !name.is_empty() && !name.starts_with('@') {
            names.push(name);
        }
        1
    }

    pub fn font_families() -> Vec<String> {
        let mut names = Vec::new();
        unsafe {
            let dc = GetDC(std::ptr::null_mut());
            if dc.is_null() {
                return names;
            }
            let mut filter: LOGFONTW = std::mem::zeroed();
            filter.lfCharSet = 1; // DEFAULT_CHARSET
            EnumFontFamiliesExW(
                dc,
                &filter,
                Some(collect),
                (&mut names as *mut Vec<String>) as isize,
                0,
            );
            ReleaseDC(std::ptr::null_mut(), dc);
        }
        names.sort();
        names.dedup();
        names
    }
}
