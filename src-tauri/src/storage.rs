use crate::files;
use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    path::{Path, PathBuf},
};

pub struct Profile {
    pub folder: PathBuf,
    pub root: PathBuf,
    _lock: fs::File,
}

#[derive(Debug, PartialEq, Serialize, Deserialize)]
pub struct Draft {
    pub text: String,
    pub name: String,
}

impl Profile {
    pub fn open(folder: PathBuf) -> io::Result<Self> {
        Self::open_slot(folder.clone(), folder)
    }

    pub fn secondary(root: PathBuf) -> io::Result<Self> {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        Self::open_slot(
            root.join("windows")
                .join(format!("{}-{stamp}", std::process::id())),
            root,
        )
    }

    fn open_slot(folder: PathBuf, root: PathBuf) -> io::Result<Self> {
        fs::create_dir_all(&folder)?;
        let lock = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(folder.join("editor.lock"))?;
        lock.try_lock()?;
        Ok(Self {
            folder,
            root,
            _lock: lock,
        })
    }

    pub fn claim_document(&self, path: &Path) -> Option<std::sync::Arc<fs::File>> {
        use std::hash::{Hash, Hasher};
        let key = document_key(path);
        let mut hash = std::collections::hash_map::DefaultHasher::new();
        key.hash(&mut hash);
        let directory = self.root.join("document-locks");
        fs::create_dir_all(&directory).ok()?;
        let file = fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(directory.join(format!("{:016x}.lock", hash.finish())))
            .ok()?;
        file.try_lock().ok()?;
        Some(std::sync::Arc::new(file))
    }

    pub fn checkpoint(&self, draft: &Draft) -> io::Result<()> {
        files::replace(
            &self.folder.join("recovery.json"),
            &serde_json::to_vec(draft)?,
        )
    }

    pub fn recovery(&self) -> io::Result<Option<Draft>> {
        if let Some(bytes) = optional_read(&self.folder.join("recovery.json"))? {
            return serde_json::from_slice(&bytes)
                .map(Some)
                .map_err(io::Error::from);
        }
        if self.folder != self.root {
            return Ok(None);
        }
        for path in self.secondary_slots()? {
            let Ok(slot) = Self::open_slot(path, self.root.clone()) else {
                continue;
            };
            if let Some(bytes) = optional_read(&slot.folder.join("recovery.json"))? {
                let draft = serde_json::from_slice(&bytes)?;
                self.checkpoint(&draft)?;
                slot.clear_recovery()?;
                return Ok(Some(draft));
            }
        }
        Ok(None)
    }

    pub fn clear_recovery(&self) -> io::Result<()> {
        remove(&self.folder.join("recovery.json"))
    }

    fn secondary_slots(&self) -> io::Result<Vec<PathBuf>> {
        match fs::read_dir(self.root.join("windows")) {
            Ok(entries) => entries
                .filter_map(|entry| match entry {
                    Ok(e) if e.file_type().is_ok_and(|kind| kind.is_dir()) => Some(Ok(e.path())),
                    Ok(_) => None,
                    Err(error) => Some(Err(error)),
                })
                .collect(),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
            Err(error) => Err(error),
        }
    }

    pub fn empty_recovery(&self) -> io::Result<usize> {
        let mut cleared = usize::from(self.folder.join("recovery.json").is_file());
        self.clear_recovery()?;
        let mut slots = self.secondary_slots()?;
        slots.push(self.root.clone());
        for path in slots {
            if path == self.folder {
                continue;
            }
            let Ok(slot) = Self::open_slot(path, self.root.clone()) else {
                continue;
            };
            cleared += usize::from(slot.folder.join("recovery.json").is_file());
            slot.clear_recovery()?;
        }
        Ok(cleared)
    }

    pub fn read_data<T: serde::de::DeserializeOwned>(&self, name: &str) -> io::Result<Option<T>> {
        optional_read(&self.root.join(name))?
            .map(|bytes| serde_json::from_slice(&bytes).map_err(io::Error::from))
            .transpose()
    }
    pub fn write_data<T: Serialize>(&self, name: &str, value: &T) -> io::Result<()> {
        files::replace(&self.root.join(name), &serde_json::to_vec(value)?)
    }

    pub fn remember(&self, bookmark: Option<&[u8]>) -> io::Result<()> {
        let path = self.folder.join("last-document");
        match bookmark {
            Some(bytes) => files::replace(&path, bytes),
            None => remove(&path),
        }
    }

    pub fn last_document(&self) -> io::Result<Option<Vec<u8>>> {
        optional_read(&self.folder.join("last-document"))
    }
}

pub fn document_key(path: &Path) -> String {
    let absolute = fs::canonicalize(path).unwrap_or_else(|_| {
        path.parent()
            .and_then(|parent| fs::canonicalize(parent).ok())
            .and_then(|parent| path.file_name().map(|name| parent.join(name)))
            .unwrap_or_else(|| path.to_owned())
    });
    let key = absolute.to_string_lossy();
    if cfg!(target_os = "windows") {
        key.to_lowercase()
    } else {
        key.into_owned()
    }
}

fn optional_read(path: &Path) -> io::Result<Option<Vec<u8>>> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

fn remove(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        result => result,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secondary_slots_preserve_live_drafts_and_recover_orphaned_writing() {
        let directory = tempfile::tempdir().unwrap();
        let primary = Profile::open(directory.path().into()).unwrap();
        let secondary = Profile::secondary(directory.path().into()).unwrap();
        let draft = Draft {
            text: "தமிழ்".into(),
            name: "another-window.txt".into(),
        };
        secondary.checkpoint(&draft).unwrap();
        assert_eq!(primary.empty_recovery().unwrap(), 0);
        assert_eq!(
            secondary.recovery().unwrap(),
            Some(Draft {
                text: draft.text.clone(),
                name: draft.name.clone()
            })
        );
        drop(secondary);
        assert_eq!(primary.recovery().unwrap(), Some(draft));
    }

    #[test]
    fn native_document_ownership_releases_when_the_first_window_closes() {
        let directory = tempfile::tempdir().unwrap();
        let file = directory.path().join("குறிப்பு.txt");
        fs::write(&file, "Tamil").unwrap();
        let primary = Profile::open(directory.path().into()).unwrap();
        let secondary = Profile::secondary(directory.path().into()).unwrap();
        let owner = primary.claim_document(&file).unwrap();
        assert!(secondary.claim_document(&file).is_none());
        drop(owner);
        assert!(secondary.claim_document(&file).is_some());
    }

    #[test]
    fn recovery_survives_restart_and_remains_until_explicitly_removed() {
        let directory = tempfile::tempdir().unwrap();
        let draft = Draft {
            text: "Tamil தமிழ்\n🙂".into(),
            name: "குறிப்பு.md".into(),
        };
        let profile = Profile::open(directory.path().into()).unwrap();
        assert_eq!(profile.recovery().unwrap(), None);
        profile.checkpoint(&draft).unwrap();
        assert!(Profile::open(directory.path().into()).is_err());
        drop(profile);

        let profile = Profile::open(directory.path().into()).unwrap();
        assert_eq!(profile.recovery().unwrap(), Some(draft));
        profile.clear_recovery().unwrap();
        assert_eq!(profile.recovery().unwrap(), None);
    }
}
