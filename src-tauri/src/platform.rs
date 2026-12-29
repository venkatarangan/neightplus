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
            if scope.url.to_file_path().as_deref() == Some(self.path.as_path()) {
                mac::bookmark(&scope.url)
            } else {
                mac::bookmark_path(&self.path)
            }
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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfFont {
    encoded: String,
    postscript_name: Option<String>,
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
const MAX_PDF_FONT_BYTES: u32 = 16 * 1024 * 1024;

#[cfg(any(test, target_os = "macos", target_os = "windows"))]
fn pdf_embedding_allowed(os2: &[u8]) -> bool {
    // PDFKit subsets fonts. Respect the embedding level and reject fonts whose
    // flags require whole-font embedding or only allow embedded bitmaps.
    matches!(os2.get(8..10), Some([0, 0 | 4 | 8]))
}

#[cfg(test)]
#[test]
fn pdf_embedding_respects_restrictions_and_subsetting_flags() {
    for (flags, permitted) in [
        (0u16, true),
        (4, true),
        (8, true),
        (2, false),
        (0x104, false),
        (0x200, false),
    ] {
        let mut table = [0; 10];
        table[8..].copy_from_slice(&flags.to_be_bytes());
        assert_eq!(pdf_embedding_allowed(&table), permitted);
    }
    assert!(!pdf_embedding_allowed(&[]));
}

pub fn pdf_font(
    window: &WebviewWindow,
    family: String,
    weight: u16,
    italic: bool,
) -> Option<PdfFont> {
    use base64::Engine;

    if family.is_empty()
        || family.len() > 256
        || family.contains('\0')
        || !(100..=900).contains(&weight)
    {
        return None;
    }
    #[cfg(target_os = "macos")]
    let (bytes, name) = mac::pdf_font(window, family, weight, italic)?;
    #[cfg(target_os = "windows")]
    let (bytes, name) = {
        let _ = window;
        windows::pdf_font(&family, weight, italic)?
    };
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let (bytes, name): (Vec<u8>, Option<String>) = {
        let _ = (window, italic);
        None?
    };

    Some(PdfFont {
        encoded: base64::engine::general_purpose::STANDARD.encode(bytes),
        postscript_name: name,
    })
}

#[cfg(target_os = "macos")]
pub fn set_markdown_default(window: &WebviewWindow) -> Result<(), String> {
    mac::set_markdown_default(window)
}

#[cfg(target_os = "macos")]
mod mac {
    use super::{Layout, Picker, Selection, WebviewWindow};
    use objc2::{rc::Retained, runtime::Bool, MainThreadMarker};
    use objc2_app_kit::{
        NSFontManager, NSFontTraitMask, NSModalResponseOK, NSOpenPanel, NSSavePanel, NSWorkspace,
    };
    use objc2_core_foundation::{CFString, CFURL};
    use objc2_core_text::{
        kCTFontTableOS2, kCTFontURLAttribute, CTFont, CTFontSymbolicTraits, CTFontTableOptions,
    };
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

    pub fn bookmark_path(path: &std::path::Path) -> Result<Vec<u8>, String> {
        let url = NSURL::from_file_path(path).ok_or("The document is not a local file.")?;
        bookmark(&url)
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

    fn resolve_pdf_font(
        main: MainThreadMarker,
        family: &str,
        weight: u16,
        italic: bool,
    ) -> Option<(std::path::PathBuf, String)> {
        let traits = if italic {
            NSFontTraitMask::ItalicFontMask
        } else {
            NSFontTraitMask::empty()
        };
        let appkit_weight = match weight {
            100..=350 => 3,
            351..=449 => 5,
            450..=549 => 6,
            550..=649 => 8,
            650..=799 => 9,
            _ => 12,
        };
        let font = NSFontManager::sharedFontManager(main).fontWithFamily_traits_weight_size(
            &NSString::from_str(family),
            traits,
            appkit_weight,
            12.0,
        )?;
        if font.familyName()?.to_string() != family {
            return None;
        }

        let name = font.fontName().to_string();
        let name_cf = CFString::from_str(&name);
        // Resolve the PostScript name selected by AppKit, and verify that Core Text
        // did not substitute another font for it.
        let font = unsafe { CTFont::with_name(&name_cf, 12.0, std::ptr::null()) };
        if unsafe { font.post_script_name() }.to_string() != name
            || unsafe { font.symbolic_traits() }.contains(CTFontSymbolicTraits::ItalicTrait)
                != italic
        {
            return None;
        }
        let os2 = unsafe { font.table(kCTFontTableOS2, CTFontTableOptions::NoOptions) }?;
        if !super::pdf_embedding_allowed(&os2.to_vec()) {
            return None;
        }
        let url = unsafe { font.attribute(kCTFontURLAttribute) }?
            .downcast::<CFURL>()
            .ok()?;
        Some((url.to_file_path()?, name))
    }

    pub fn pdf_font(
        window: &WebviewWindow,
        family: String,
        weight: u16,
        italic: bool,
    ) -> Option<(Vec<u8>, Option<String>)> {
        use std::io::Read;

        let (path, name) = if let Some(main) = MainThreadMarker::new() {
            resolve_pdf_font(main, &family, weight, italic)?
        } else {
            let (reply, receiver) = mpsc::sync_channel(1);
            window
                .run_on_main_thread(move || {
                    let result = MainThreadMarker::new()
                        .and_then(|main| resolve_pdf_font(main, &family, weight, italic));
                    let _ = reply.send(result);
                })
                .ok()?;
            receiver
                .recv_timeout(std::time::Duration::from_secs(5))
                .ok()??
        };
        let file = std::fs::File::open(path).ok()?;
        let bytes_limit = u64::from(super::MAX_PDF_FONT_BYTES);
        let size = file.metadata().ok()?.len();
        if size > bytes_limit {
            return None;
        }
        let mut bytes = Vec::with_capacity(size as usize);
        file.take(bytes_limit + 1).read_to_end(&mut bytes).ok()?;
        if bytes.len() as u64 > bytes_limit {
            return None;
        }
        let face = bytes.starts_with(b"ttcf").then_some(name);
        Some((bytes, face))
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
        Graphics::Gdi::{
            CreateCompatibleDC, CreateFontW, DeleteDC, DeleteObject, EnumFontFamiliesExW, GetDC,
            GetFontData, GetTextFaceW, ReleaseDC, SelectObject, DEFAULT_CHARSET, HDC, LF_FACESIZE,
            LOGFONTW, OUT_TT_ONLY_PRECIS, TEXTMETRICW,
        },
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

    fn get_font_data(dc: HDC, tag: u32, limit: u32) -> Option<Vec<u8>> {
        let size = unsafe { GetFontData(dc, tag, 0, std::ptr::null_mut(), 0) };
        if !(1..=limit).contains(&size) {
            return None;
        }
        let mut bytes = vec![0; size as usize];
        let count = unsafe { GetFontData(dc, tag, 0, bytes.as_mut_ptr().cast(), size) };
        (count == size).then_some(bytes)
    }

    fn postscript_name(table: &[u8]) -> Option<String> {
        let word = |offset| {
            Some(u16::from_be_bytes(table.get(offset..offset + 2)?.try_into().ok()?) as usize)
        };
        let count = word(2)?;
        let strings = word(4)?;
        for index in 0..count {
            let record = 6 + index * 12;
            if !matches!(word(record)?, 0 | 3) || word(record + 6)? != 6 {
                continue;
            }
            let start = strings + word(record + 10)?;
            let length = word(record + 8)?;
            let units = table
                .get(start..start + length)?
                .chunks_exact(2)
                .map(|pair| u16::from_be_bytes([pair[0], pair[1]]));
            let name = String::from_utf16(&units.collect::<Vec<_>>()).ok()?;
            if !name.is_empty() {
                return Some(name);
            }
        }
        None
    }

    fn read_selected_font(
        dc: HDC,
        family: &str,
        italic: bool,
    ) -> Option<(Vec<u8>, Option<String>)> {
        let mut selected = [0u16; LF_FACESIZE as usize];
        if unsafe { GetTextFaceW(dc, selected.len() as i32, selected.as_mut_ptr()) } <= 0 {
            return None;
        }
        let end = selected.iter().position(|&unit| unit == 0)?;
        if String::from_utf16(&selected[..end]).ok()?.to_lowercase() != family.to_lowercase() {
            return None;
        }
        let os2 = get_font_data(dc, u32::from_le_bytes(*b"OS/2"), 256)?;
        if !super::pdf_embedding_allowed(&os2) {
            return None;
        }
        let style = u16::from_be_bytes(os2.get(62..64)?.try_into().ok()?);
        if (style & 0x201 != 0) != italic {
            return None;
        }
        let bytes = get_font_data(dc, u32::from_le_bytes(*b"ttcf"), super::MAX_PDF_FONT_BYTES)
            .or_else(|| get_font_data(dc, 0, super::MAX_PDF_FONT_BYTES))?;
        let name = if bytes.starts_with(b"ttcf") {
            Some(postscript_name(&get_font_data(
                dc,
                u32::from_le_bytes(*b"name"),
                256 * 1024,
            )?)?)
        } else {
            None
        };
        Some((bytes, name))
    }

    pub fn pdf_font(family: &str, weight: u16, italic: bool) -> Option<(Vec<u8>, Option<String>)> {
        let name: Vec<u16> = family.encode_utf16().chain([0]).collect();
        if name.len() > LF_FACESIZE as usize {
            return None;
        }
        unsafe {
            let dc = CreateCompatibleDC(std::ptr::null_mut());
            if dc.is_null() {
                return None;
            }
            let font = CreateFontW(
                -16,
                0,
                0,
                0,
                i32::from(weight),
                u32::from(italic),
                0,
                0,
                u32::from(DEFAULT_CHARSET),
                u32::from(OUT_TT_ONLY_PRECIS),
                0,
                0,
                0,
                name.as_ptr(),
            );
            let result = if font.is_null() {
                None
            } else {
                let previous = SelectObject(dc, font);
                let result = if previous.is_null() {
                    None
                } else {
                    let data = read_selected_font(dc, family, italic);
                    SelectObject(dc, previous);
                    data
                };
                DeleteObject(font);
                result
            };
            DeleteDC(dc);
            result
        }
    }

    #[cfg(test)]
    #[test]
    fn reads_installed_windows_pdf_faces_without_substituting_the_family() {
        let (regular, _) =
            pdf_font("Arial", 400, false).expect("Arial is installed on the Windows runner");
        let (italic, _) =
            pdf_font("Arial", 400, true).expect("Arial Italic is installed on the Windows runner");
        assert_ne!(regular, italic);
        assert!(pdf_font("NeightPlus missing test font", 400, false).is_none());
    }
}
