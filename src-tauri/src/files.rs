use std::{
    fs,
    io::{self, Write},
    path::Path,
};

#[derive(Clone, Copy, PartialEq)]
enum Ending {
    Lf,
    CrLf,
    Cr,
    Mixed,
}

#[derive(Clone, Copy, PartialEq)]
enum Encoding {
    Utf8,
    Utf16Le,
    Utf16Be,
    Utf32Le,
    Utf32Be,
}

impl Encoding {
    fn bom(self) -> &'static [u8] {
        match self {
            Self::Utf8 => &[0xef, 0xbb, 0xbf],
            Self::Utf16Le => &[0xff, 0xfe],
            Self::Utf16Be => &[0xfe, 0xff],
            Self::Utf32Le => &[0xff, 0xfe, 0, 0],
            Self::Utf32Be => &[0, 0, 0xfe, 0xff],
        }
    }
    fn label(self) -> Option<&'static str> {
        match self {
            Self::Utf8 => None,
            Self::Utf16Le => Some("UTF-16 LE"),
            Self::Utf16Be => Some("UTF-16 BE"),
            Self::Utf32Le => Some("UTF-32 LE"),
            Self::Utf32Be => Some("UTF-32 BE"),
        }
    }
    fn text(self, bytes: &[u8]) -> Option<String> {
        match self {
            Self::Utf8 => String::from_utf8(bytes.to_vec()).ok(),
            Self::Utf16Le | Self::Utf16Be => {
                if !bytes.len().is_multiple_of(2) {
                    return None;
                }
                let units = bytes
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .map(|&n| {
                        if self == Self::Utf16Le {
                            u16::from_le_bytes(n)
                        } else {
                            u16::from_be_bytes(n)
                        }
                    })
                    .collect::<Vec<_>>();
                String::from_utf16(&units).ok()
            }
            Self::Utf32Le | Self::Utf32Be => {
                if !bytes.len().is_multiple_of(4) {
                    return None;
                }
                bytes
                    .as_chunks::<4>()
                    .0
                    .iter()
                    .map(|&n| {
                        char::from_u32(if self == Self::Utf32Le {
                            u32::from_le_bytes(n)
                        } else {
                            u32::from_be_bytes(n)
                        })
                    })
                    .collect()
            }
        }
    }
}

fn detect_wide(bytes: &[u8], utf8: Option<&str>) -> Option<(Encoding, String)> {
    if utf8.is_some_and(|text| !text.contains('\0')) {
        return None;
    }
    for (kind, width, ascii_lane) in [
        (Encoding::Utf32Le, 4, 0),
        (Encoding::Utf32Be, 4, 3),
        (Encoding::Utf16Le, 2, 0),
        (Encoding::Utf16Be, 2, 1),
    ] {
        if bytes.len() < width * 2 || !bytes.len().is_multiple_of(width) {
            continue;
        }
        let Some(text) = kind.text(bytes) else {
            continue;
        };
        if text.contains('\0')
            || text
                .chars()
                .any(|ch| ch.is_control() && !matches!(ch, '\r' | '\n' | '\t'))
        {
            continue;
        }
        let zero_lanes = bytes
            .iter()
            .enumerate()
            .all(|(i, byte)| i % width == ascii_lane || *byte == 0);
        let tamil_units = text
            .chars()
            .filter(|ch| ('\u{0b80}'..='\u{0bff}').contains(ch))
            .count();
        if zero_lanes
            || (tamil_units >= 2
                && tamil_units * 2 >= text.chars().filter(|ch| !ch.is_whitespace()).count())
        {
            return Some((kind, text));
        }
    }
    None
}

pub struct Format {
    pub text: String,
    bytes: Vec<u8>,
    bom: bool,
    encoding: Encoding,
    ending: Ending,
}

impl Format {
    pub fn decode(bytes: Vec<u8>) -> Result<Self, String> {
        let signatures = [
            Encoding::Utf32Le,
            Encoding::Utf32Be,
            Encoding::Utf8,
            Encoding::Utf16Le,
            Encoding::Utf16Be,
        ];
        if let Some(encoding) = signatures
            .into_iter()
            .find(|kind| bytes.starts_with(kind.bom()))
        {
            return Self::decode_as(bytes, encoding, true);
        }
        let utf8 = std::str::from_utf8(&bytes).ok();
        if let Some((encoding, text)) = detect_wide(&bytes, utf8) {
            return Ok(Self::from_text(bytes, encoding, false, text));
        }
        Self::decode_as(bytes, Encoding::Utf8, false)
    }

    fn decode_as(bytes: Vec<u8>, encoding: Encoding, bom: bool) -> Result<Self, String> {
        let skip = if bom { encoding.bom().len() } else { 0 };
        let raw = bytes
            .get(skip..)
            .and_then(|data| encoding.text(data))
            .ok_or("The selected file is not supported Unicode text (UTF-8, UTF-16, or UTF-32).")?;
        Ok(Self::from_text(bytes, encoding, bom, raw))
    }

    fn from_text(bytes: Vec<u8>, encoding: Encoding, bom: bool, raw: String) -> Self {
        let mut remaining = raw.bytes().peekable();
        let mut found = None;
        while let Some(b) = remaining.next() {
            let next = match b {
                b'\r' if remaining.next_if_eq(&b'\n').is_some() => Ending::CrLf,
                b'\r' => Ending::Cr,
                b'\n' => Ending::Lf,
                _ => continue,
            };
            found = Some(match found {
                Some(previous) if previous != next => Ending::Mixed,
                _ => next,
            });
        }
        let text = raw.replace("\r\n", "\n").replace('\r', "\n");
        Self {
            text,
            bytes,
            bom,
            encoding,
            ending: found.unwrap_or(Ending::Lf),
        }
    }

    pub fn original_bytes(&self) -> &[u8] {
        &self.bytes
    }

    pub fn is_mixed(&self) -> bool {
        self.ending == Ending::Mixed
    }

    pub fn legacy(&self) -> Option<&'static str> {
        self.encoding.label()
    }

    pub fn needs_conversion(&self, text: &str) -> bool {
        (self.is_mixed() || self.legacy().is_some()) && self.text != text
    }

    pub fn saved_format(&self, bytes: Vec<u8>) -> Result<Self, String> {
        if self.legacy().is_some() && bytes != self.bytes {
            return Self::decode_as(bytes, Encoding::Utf8, false);
        }
        Self::decode_as(bytes, self.encoding, self.bom)
    }

    pub fn encode(&self, text: &str, convert: bool) -> Result<Vec<u8>, String> {
        if self.text == text {
            return Ok(self.bytes.clone());
        }
        if self.needs_conversion(text) && !convert {
            return Err(
                "This file requires confirmation before its encoding or mixed line endings can change.".into(),
            );
        }
        let ending = match self.ending {
            Ending::CrLf => "\r\n",
            Ending::Cr => "\r",
            _ => "\n",
        };
        let mut bytes = if self.bom && self.legacy().is_none() {
            vec![0xef, 0xbb, 0xbf]
        } else {
            Vec::new()
        };
        for (index, line) in text.split('\n').enumerate() {
            if index != 0 {
                bytes.extend_from_slice(ending.as_bytes());
            }
            bytes.extend_from_slice(line.as_bytes());
        }
        Ok(bytes)
    }
}

fn target(path: &Path) -> io::Result<Option<fs::Metadata>> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if !metadata.is_file() || metadata.permissions().readonly() => {
            Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "The destination is read-only or is not a regular file.",
            ))
        }
        Ok(metadata) => Ok(Some(metadata)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

fn same_target(previous: Option<&fs::Metadata>, current: Option<&fs::Metadata>) -> bool {
    match (previous, current) {
        (None, None) => true,
        (Some(previous), Some(current)) => {
            #[cfg(unix)]
            {
                use std::os::unix::fs::MetadataExt;
                if previous.dev() != current.dev() || previous.ino() != current.ino() {
                    return false;
                }
            }
            previous.len() == current.len() && previous.modified().ok() == current.modified().ok()
        }
        _ => false,
    }
}

pub fn replace(path: &Path, bytes: &[u8]) -> io::Result<()> {
    replace_with_expected(path, bytes, None)
}

pub fn replace_with_expected(path: &Path, bytes: &[u8], expected: Option<&[u8]>) -> io::Result<()> {
    stage_and_replace(path, bytes, |stage, destination, existed| {
        if let Some(expected) = expected {
            if !existed || fs::read(destination)? != expected {
                return Err(io::Error::other("The file has changed since it was opened or last saved. Save As can preserve your writing in a different file."));
            }
        }
        if existed {
            stage.persist(destination).map_err(|error| error.error)
        } else {
            stage
                .persist_noclobber(destination)
                .map_err(|error| error.error)
        }
    })
}

fn stage_and_replace(
    path: &Path,
    bytes: &[u8],
    commit: impl FnOnce(tempfile::TempPath, &Path, bool) -> io::Result<()>,
) -> io::Result<()> {
    let directory = path
        .parent()
        .ok_or_else(|| io::Error::other("Missing destination directory"))?;
    let directory = directory.canonicalize()?;
    let path = directory.join(
        path.file_name()
            .ok_or_else(|| io::Error::other("Missing filename"))?,
    );
    let path = path.as_path();
    let original = target(path)?;
    if original.is_some() {
        // Check actual write permission, including ACLs, without truncating the file.
        fs::OpenOptions::new().write(true).open(path)?;
    }
    let mut stage = tempfile::Builder::new()
        .prefix(".neightplus-")
        .tempfile_in(directory)?;
    stage.write_all(bytes)?;
    if let Some(metadata) = &original {
        stage.as_file().set_permissions(metadata.permissions())?;
    }
    stage.as_file().sync_all()?;
    let stage = stage.into_temp_path(); // closes the file before replacement
    if !same_target(original.as_ref(), target(path)?.as_ref()) {
        return Err(io::Error::other("The destination changed during the save."));
    }
    commit(stage, path, original.is_some())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_unicode_fixtures_round_trip_and_convert_only_on_edit_with_permission() {
        let sample = "தமிழ் English\r\nlast";
        let utf16: Vec<_> = sample.encode_utf16().flat_map(u16::to_le_bytes).collect();
        let utf32: Vec<_> = sample
            .chars()
            .flat_map(|ch| (ch as u32).to_be_bytes())
            .collect();
        for (signature, utf, label) in [
            (Encoding::Utf16Le.bom(), utf16, "UTF-16 LE"),
            (Encoding::Utf32Be.bom(), utf32, "UTF-32 BE"),
        ] {
            let bytes = [signature, &utf].concat();
            let format = Format::decode(bytes.clone()).unwrap();
            assert_eq!(format.legacy(), Some(label));
            assert_eq!(format.text, "தமிழ் English\nlast");
            assert_eq!(format.encode(&format.text, false).unwrap(), bytes);
            assert!(format.encode("changed", false).is_err());
            let edited = format.encode("மாற்றம்\nEnglish", true).unwrap();
            assert_eq!(edited, "மாற்றம்\r\nEnglish".as_bytes());
            assert_eq!(format.saved_format(edited).unwrap().legacy(), None);
        }
    }
    #[test]
    fn detects_unambiguous_bomless_wide_text_with_preserved_original_bytes() {
        for bytes in [
            "Hello text"
                .encode_utf16()
                .flat_map(u16::to_le_bytes)
                .collect::<Vec<_>>(),
            "Hello text"
                .chars()
                .flat_map(|ch| (ch as u32).to_be_bytes())
                .collect(),
        ] {
            let format = Format::decode(bytes.clone()).unwrap();
            assert_eq!(format.text, "Hello text");
            assert!(format.legacy().is_some());
            assert_eq!(format.encode("Hello text", false).unwrap(), bytes);
        }
    }

    #[test]
    fn external_edits_and_deleted_destination_are_never_overwritten() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("shared.txt");
        fs::write(&path, b"external edit").unwrap();
        assert!(replace_with_expected(&path, b"in editor", Some(b"original")).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"external edit");
        fs::remove_file(&path).unwrap();
        assert!(replace_with_expected(&path, b"in editor", Some(b"external edit")).is_err());
        assert!(!path.exists());
    }

    #[test]
    fn unchanged_save_and_save_as_preserve_exact_bytes() {
        let folder = tempfile::tempdir().unwrap();
        let tamil = folder.path().join("தமிழ்");
        fs::create_dir(&tamil).unwrap();
        let original = tamil.join("குறிப்பு.md");
        let copy = tamil.join("நகல்.markdown");
        for fixture in [
            "",
            "\u{feff}",
            "\u{feff}\u{feff}",
            "a\nb",
            "a\nb\n",
            "a\r\nb",
            "a\r\nb\r\n",
            "a\rb",
            "a\rb\r",
            "a\r\nb\rc\nd",
            "a\r\nb\rc\n",
            "\u{feff}தமிழ் 😀\u{a0}e\u{301}\0",
        ] {
            fs::write(&original, fixture).unwrap();
            let format = Format::decode(fs::read(&original).unwrap()).unwrap();
            let bytes = format.encode(&format.text, false).unwrap();
            replace(&original, &bytes).unwrap();
            replace(&copy, &bytes).unwrap();
            for path in [&original, &copy] {
                assert_eq!(fs::read(path).unwrap(), fixture.as_bytes());
            }
        }
    }

    #[test]
    fn edited_endings_and_strict_decode() {
        for (input, expected) in [
            ("", "X\nY"),
            ("\u{feff}\r\n", "\u{feff}X\r\nY"),
            ("\r", "X\rY"),
            ("\n", "X\nY"),
        ] {
            let format = Format::decode(input.as_bytes().to_vec()).unwrap();
            assert_eq!(format.encode("X\nY", false).unwrap(), expected.as_bytes());
        }
        let mixed = Format::decode(b"X\r\nY\rZ".to_vec()).unwrap();
        assert!(mixed.encode("X\nY\nZ!", false).is_err());
        assert_eq!(mixed.encode("X\nY\nZ!", true).unwrap(), b"X\nY\nZ!");
        assert_eq!(mixed.encode("X\nY\nZ", true).unwrap(), b"X\r\nY\rZ");
        assert!(Format::decode(vec![0xff]).is_err());
    }

    #[test]
    fn literal_initial_bom_stays_in_current_snapshot() {
        let new = Format::decode(Vec::new()).unwrap();
        let literal = "\u{feff}Tamil";
        let bytes = new.encode(literal, false).unwrap();
        let saved = new.saved_format(bytes.clone()).unwrap();
        assert_eq!(saved.text, literal);
        assert_eq!(saved.encode(literal, false).unwrap(), bytes);
        assert_eq!(Format::decode(bytes).unwrap().text, "Tamil");
    }

    #[test]
    fn read_only_target_is_preserved() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("readonly.txt");
        fs::write(&path, b"previous").unwrap();
        let mut permissions = fs::metadata(&path).unwrap().permissions();
        permissions.set_readonly(true);
        fs::set_permissions(&path, permissions).unwrap();
        assert!(replace(&path, b"new").is_err());
        assert_eq!(fs::read(path).unwrap(), b"previous");
    }

    #[cfg(unix)]
    #[test]
    fn symlink_target_is_preserved() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("original.txt");
        let link = folder.path().join("link.txt");
        fs::write(&file, b"previous").unwrap();
        std::os::unix::fs::symlink(&file, &link).unwrap();
        assert!(replace(&link, b"new").is_err());
        assert!(fs::symlink_metadata(link).unwrap().is_symlink());
        assert_eq!(fs::read(file).unwrap(), b"previous");
    }

    #[test]
    fn refused_commit_preserves_previous_file_and_removes_stage() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("original.txt");
        fs::write(&path, b"previous").unwrap();
        let error = stage_and_replace(&path, b"new", |stage, _, existed| {
            assert!(existed);
            assert_eq!(fs::read(&stage).unwrap(), b"new");
            Err(io::Error::other("injected refusal"))
        })
        .unwrap_err();
        assert_eq!(error.to_string(), "injected refusal");
        assert_eq!(fs::read(path).unwrap(), b"previous");
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 1);
    }
}
