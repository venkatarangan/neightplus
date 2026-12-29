use crate::files;
use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

const SAVE_LOG_LIMIT: usize = 100;

#[derive(Debug, PartialEq, Serialize, Deserialize)]
pub enum SaveOutcome {
    #[serde(rename = "Background save completed")]
    Autosaved,
    #[serde(rename = "Background save refused. Retry scheduled")]
    AutosaveDeferred,
    #[serde(rename = "Manual save completed")]
    Saved,
    #[serde(rename = "Manual save refused")]
    SaveRefused,
    #[serde(rename = "Recovery copy saved")]
    Protected,
    #[serde(rename = "Recovery copy could not be saved")]
    CheckpointFailed,
    #[serde(rename = "Recovery copy could not be cleared")]
    ClearFailed,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveEvent {
    time_ms: u64,
    outcome: SaveOutcome,
}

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

    fn document_lock_file(&self, path: &Path, suffix: &str) -> io::Result<fs::File> {
        use std::hash::{Hash, Hasher};
        let key = document_key(path);
        let mut hash = std::collections::hash_map::DefaultHasher::new();
        key.hash(&mut hash);
        let directory = self.root.join("document-locks");
        fs::create_dir_all(&directory)?;
        fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(directory.join(format!("{:016x}{suffix}", hash.finish())))
    }

    pub fn claim_document(&self, path: &Path) -> Option<std::sync::Arc<fs::File>> {
        let file = self.document_lock_file(path, ".lock").ok()?;
        file.try_lock().ok()?;
        Some(std::sync::Arc::new(file))
    }

    pub fn lock_document_write(&self, path: &Path) -> io::Result<fs::File> {
        // The short write lock covers the final comparison and replacement across windows.
        let file = self.document_lock_file(path, ".write.lock")?;
        file.try_lock()?;
        Ok(file)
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

    pub fn save_log_path(&self) -> PathBuf {
        self.root.join("save-activity.json")
    }

    pub fn save_activity(&self) -> io::Result<Vec<SaveEvent>> {
        Ok(self.read_data("save-activity.json")?.unwrap_or_default())
    }

    pub fn record_save_activity(&self, outcome: SaveOutcome) {
        let append = || -> io::Result<()> {
            let lock = fs::OpenOptions::new()
                .create(true)
                .truncate(false)
                .read(true)
                .write(true)
                .open(self.root.join("save-activity.lock"))?;
            lock.lock()?;
            let mut events = self.save_activity().unwrap_or_default();
            let time_ms = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as u64;
            events.push(SaveEvent { time_ms, outcome });
            events.drain(..events.len().saturating_sub(SAVE_LOG_LIMIT));
            self.write_data("save-activity.json", &events)
        };
        // Diagnostics must never change the outcome of a document operation.
        let _ = append();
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

pub fn same_document(first: &Path, second: &Path) -> bool {
    if first == second || document_key(first) == document_key(second) {
        return true;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let (Ok(first), Ok(second)) = (fs::metadata(first), fs::metadata(second)) else {
            return false;
        };
        first.dev() == second.dev() && first.ino() == second.ino()
    }
    #[cfg(not(unix))]
    {
        false
    }
}

pub fn document_key(path: &Path) -> String {
    let absolute = fs::canonicalize(path).unwrap_or_else(|_| {
        path.parent()
            .and_then(|parent| fs::canonicalize(parent).ok())
            .and_then(|parent| path.file_name().map(|name| parent.join(name)))
            .unwrap_or_else(|| std::path::absolute(path).unwrap_or_else(|_| path.to_owned()))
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
    fn save_diagnostics_are_bounded_and_survive_windows_and_restart() {
        let directory = tempfile::tempdir().unwrap();
        let primary = Profile::open(directory.path().into()).unwrap();
        let secondary = Profile::secondary(directory.path().into()).unwrap();
        std::thread::scope(|threads| {
            threads.spawn(|| {
                for _ in 0..60 {
                    primary.record_save_activity(SaveOutcome::Autosaved);
                }
            });
            threads.spawn(|| {
                for _ in 0..60 {
                    secondary.record_save_activity(SaveOutcome::Protected);
                }
            });
        });
        assert_eq!(primary.save_activity().unwrap().len(), SAVE_LOG_LIMIT);
        secondary.record_save_activity(SaveOutcome::AutosaveDeferred);
        drop(primary);
        let reopened = Profile::open(directory.path().into()).unwrap();
        let events = reopened.save_activity().unwrap();
        assert_eq!(events.len(), SAVE_LOG_LIMIT);
        assert_eq!(
            events.last().unwrap().outcome,
            SaveOutcome::AutosaveDeferred
        );
        assert_eq!(reopened.save_log_path(), secondary.save_log_path());
    }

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
    fn write_lock_serializes_saves_across_windows_independently_of_ownership() {
        let directory = tempfile::tempdir().unwrap();
        let file = directory.path().join("shared.txt");
        let alias = directory.path().join(".").join("shared.txt");
        fs::write(&file, "current text").unwrap();
        assert!(same_document(&file, &alias));
        assert!(!same_document(&file, &directory.path().join("other.txt")));
        let primary = Profile::open(directory.path().into()).unwrap();
        let secondary = Profile::secondary(directory.path().into()).unwrap();
        let _owner = primary.claim_document(&file).unwrap();
        let write = secondary.lock_document_write(&alias).unwrap();
        assert!(primary.lock_document_write(&file).is_err());
        drop(write);
        assert!(primary.lock_document_write(&file).is_ok());
    }

    #[cfg(unix)]
    #[test]
    fn destination_comparison_detects_aliases() {
        let directory = tempfile::tempdir().unwrap();
        let parent = directory.path().join("writing");
        let alias = directory.path().join("alias");
        fs::create_dir(&parent).unwrap();
        std::os::unix::fs::symlink(&parent, &alias).unwrap();
        let file = parent.join("shared.txt");
        let hard_link = parent.join("alias.txt");
        fs::write(&file, "current text").unwrap();
        fs::hard_link(&file, &hard_link).unwrap();
        assert!(same_document(&file, &alias.join("shared.txt")));
        assert!(same_document(&file, &hard_link));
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
