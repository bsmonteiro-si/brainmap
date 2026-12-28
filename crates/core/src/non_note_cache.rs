//! Remembers which `.md` files are not BrainMap notes, so that opening a
//! workspace does not read them again.
//!
//! On a cloud folder with on-demand files, a `stat` answers from local
//! metadata while a read downloads the file, so skipping the reads is what
//! keeps an open fast. See `docs/06-architecture.md` § Workspace load.

use std::collections::BTreeMap;
use std::io;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};
use tracing::debug;

const CACHE_DIR: &str = ".cache";
const CACHE_FILE: &str = "non-notes.json";

/// Bump when `parser::declares_note` starts to accept a file it used to
/// reject. Entries of another version are discarded.
const CACHE_VERSION: u32 = 1;

/// Identity of a file's content without reading it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct FileStamp {
    mtime_ns: u64,
    size: u64,
}

impl FileStamp {
    /// Follows symlinks. `Ok(None)` when the file exists but its modification
    /// time cannot serve as an identity (unavailable, or before 1970).
    pub fn of(path: &Path) -> io::Result<Option<Self>> {
        let meta = std::fs::metadata(path)?;
        let mtime_ns = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .and_then(|d| u64::try_from(d.as_nanos()).ok());
        Ok(mtime_ns.map(|mtime_ns| Self {
            mtime_ns,
            size: meta.len(),
        }))
    }
}

#[derive(Default, Serialize, Deserialize)]
struct CacheContent {
    version: u32,
    entries: BTreeMap<String, FileStamp>,
}

/// One load's view of the cache. Entries not confirmed with `keep` during the
/// load are dropped by `save`, so deleted files do not accumulate.
pub(crate) struct NonNoteCache {
    path: PathBuf,
    known: BTreeMap<String, FileStamp>,
    kept: BTreeMap<String, FileStamp>,
}

impl NonNoteCache {
    /// A missing, unreadable, corrupt or other-version file is an empty cache.
    pub(crate) fn load(brainmap_dir: &Path) -> Self {
        let path = brainmap_dir.join(CACHE_DIR).join(CACHE_FILE);
        let known = std::fs::read(&path)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<CacheContent>(&bytes).ok())
            .filter(|content| content.version == CACHE_VERSION)
            .map(|content| content.entries)
            .unwrap_or_default();
        Self {
            path,
            known,
            kept: BTreeMap::new(),
        }
    }

    pub(crate) fn contains(&self, rel_path: &str, stamp: FileStamp) -> bool {
        self.known.get(rel_path) == Some(&stamp)
    }

    /// Records that `rel_path` is not a note. `stamp` must have been taken
    /// before the file was read: a file that changes in between is then read
    /// again on the next load.
    pub(crate) fn keep(&mut self, rel_path: &str, stamp: FileStamp) {
        self.kept.insert(rel_path.to_string(), stamp);
    }

    /// Keeps the entries at or below a path that could not be scanned.
    pub(crate) fn keep_under(&mut self, is_under: impl Fn(&str) -> bool) {
        for (path, stamp) in &self.known {
            if is_under(path) {
                self.kept.entry(path.clone()).or_insert(*stamp);
            }
        }
    }

    /// Best effort: the cache only saves time, so a failure is not an error.
    pub(crate) fn save(self) {
        if self.known == self.kept {
            return;
        }
        let path = self.path.clone();
        if let Err(e) = self.write() {
            debug!(path = %path.display(), error = %e, "non-note cache not written");
        }
    }

    /// The app, the CLI and the MCP server can load one workspace at the same
    /// time: each writes its own temporary file and the last rename wins.
    fn write(self) -> io::Result<()> {
        let dir = self.path.parent().unwrap_or(Path::new("."));
        std::fs::create_dir_all(dir)?;
        let temporary = dir.join(format!("{CACHE_FILE}.{}.tmp", uuid::Uuid::new_v4()));
        let content = serde_json::to_vec(&CacheContent {
            version: CACHE_VERSION,
            entries: self.kept,
        })?;
        let written = std::fs::write(&temporary, content)
            .and_then(|()| std::fs::rename(&temporary, &self.path));
        if written.is_err() {
            let _ = std::fs::remove_file(&temporary);
        }
        written
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn stamp(mtime_ns: u64, size: u64) -> FileStamp {
        FileStamp { mtime_ns, size }
    }

    fn saved(dir: &Path, entries: &[(&str, FileStamp)]) {
        let mut cache = NonNoteCache::load(dir);
        for (path, stamp) in entries {
            cache.keep(path, *stamp);
        }
        cache.save();
    }

    fn cache_files(dir: &Path) -> Vec<String> {
        std::fs::read_dir(dir.join(CACHE_DIR))
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().to_string())
            .collect()
    }

    #[test]
    fn an_entry_matches_only_the_same_stamp() {
        let dir = TempDir::new().unwrap();
        saved(dir.path(), &[("a.md", stamp(10, 5))]);

        let cache = NonNoteCache::load(dir.path());

        assert!(cache.contains("a.md", stamp(10, 5)));
        assert!(!cache.contains("a.md", stamp(11, 5)));
        assert!(!cache.contains("a.md", stamp(10, 6)));
        assert!(!cache.contains("b.md", stamp(10, 5)));
        assert_eq!(cache_files(dir.path()), vec![CACHE_FILE]);
    }

    #[test]
    fn entries_not_kept_in_a_load_are_dropped() {
        let dir = TempDir::new().unwrap();
        saved(
            dir.path(),
            &[("a.md", stamp(1, 1)), ("cloud/b.md", stamp(1, 1))],
        );

        let mut cache = NonNoteCache::load(dir.path());
        cache.keep_under(|p| p.starts_with("cloud/"));
        cache.save();

        let cache = NonNoteCache::load(dir.path());
        assert!(!cache.contains("a.md", stamp(1, 1)));
        assert!(cache.contains("cloud/b.md", stamp(1, 1)));
    }

    #[test]
    fn corrupt_and_other_version_files_are_an_empty_cache() {
        let dir = TempDir::new().unwrap();
        saved(dir.path(), &[("a.md", stamp(1, 1))]);
        let file = dir.path().join(CACHE_DIR).join(CACHE_FILE);

        let valid = std::fs::read_to_string(&file).unwrap();
        std::fs::write(&file, valid.replace("\"version\":1", "\"version\":0")).unwrap();
        assert!(!NonNoteCache::load(dir.path()).contains("a.md", stamp(1, 1)));

        std::fs::write(&file, "{not json").unwrap();
        assert!(!NonNoteCache::load(dir.path()).contains("a.md", stamp(1, 1)));

        std::fs::write(&file, valid).unwrap();
        assert!(NonNoteCache::load(dir.path()).contains("a.md", stamp(1, 1)));
    }

    #[test]
    fn a_cache_that_cannot_be_written_is_ignored() {
        let dir = TempDir::new().unwrap();
        std::fs::write(dir.path().join(CACHE_DIR), "a file, not a directory").unwrap();

        saved(dir.path(), &[("a.md", stamp(1, 1))]);

        assert!(!NonNoteCache::load(dir.path()).contains("a.md", stamp(1, 1)));
    }
}
