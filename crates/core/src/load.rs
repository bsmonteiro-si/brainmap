//! Reads the notes of a workspace from disk.
//!
//! A file whose content is already known is not read: files that are not notes
//! come from `non_note_cache`, and on a refresh the notes that did not change
//! on disk come from the workspace being refreshed. See
//! `docs/06-architecture.md` § Workspace load.

use std::collections::HashMap;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};

use serde::Serialize;
use tracing::{info, warn};
use walkdir::WalkDir;

use crate::config::DirIgnore;
use crate::error::BrainMapError;
use crate::model::{Note, RelativePath};
use crate::non_note_cache::{FileStamp, NonNoteCache};
use crate::parser::{self, Source};
use crate::workspace::BRAINMAP_DIR;

/// A path under the workspace whose content could not be read. Usually a file;
/// a directory when it could not be listed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ReadFailure {
    pub path: String,
    pub error: String,
    /// The workspace holds an older version of the note (or of notes under the
    /// directory) than the one on disk.
    pub stale: bool,
}

impl ReadFailure {
    /// True for the path itself and, when a directory failed, everything in it.
    pub fn covers(&self, rel_path: &str) -> bool {
        is_at_or_under(rel_path, &self.path)
    }

    pub fn to_error(&self) -> BrainMapError {
        BrainMapError::ReadFailed {
            path: self.path.clone(),
            reason: self.error.clone(),
        }
    }
}

/// `dir` is `"."` for the workspace root.
pub(crate) fn is_at_or_under(path: &str, dir: &str) -> bool {
    dir == "."
        || path
            .strip_prefix(dir)
            .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
}

/// What a walk of the workspace found.
#[derive(Debug, Default)]
pub(crate) struct Scan {
    pub files: Vec<PathBuf>,
    /// Paths that exist but could not be listed or resolved, with the reason.
    pub failures: Vec<(PathBuf, String)>,
}

/// The notes of a workspace being refreshed.
#[derive(Clone, Copy)]
pub(crate) struct Previous<'a> {
    pub notes: &'a HashMap<RelativePath, Note>,
    pub stamps: &'a HashMap<RelativePath, FileStamp>,
}

#[derive(Default)]
pub(crate) struct LoadedNotes {
    pub notes: HashMap<RelativePath, Note>,
    /// Stamp each note's file had when its content was read.
    pub stamps: HashMap<RelativePath, FileStamp>,
    /// Sorted by path.
    pub failures: Vec<ReadFailure>,
}

impl LoadedNotes {
    fn insert(&mut self, note: Note, stamp: Option<FileStamp>) {
        if let Some(stamp) = stamp {
            self.stamps.insert(note.path.clone(), stamp);
        }
        self.notes.insert(note.path.clone(), note);
    }

    /// Records the failure and falls back to the version loaded before, if any.
    fn fail(&mut self, path: &str, error: String, previous: Option<Previous>) {
        let mut stale = false;
        if let Some(previous) = previous {
            for (note_path, note) in previous.notes {
                if is_at_or_under(note_path.as_str(), path) && !self.notes.contains_key(note_path) {
                    stale = true;
                    self.insert(note.clone(), previous.stamps.get(note_path).copied());
                }
            }
        }
        warn!(path, error, stale, "could not read");
        self.failures.push(ReadFailure {
            path: path.to_string(),
            error,
            stale,
        });
    }
}

/// Files in `unreadable` (path to reason) are reported as failures without
/// trying to read them.
pub(crate) fn load_notes(
    root: &Path,
    brainmap_dir: &Path,
    scan: Scan,
    previous: Option<Previous>,
    unreadable: &HashMap<String, String>,
) -> LoadedNotes {
    let mut loaded = LoadedNotes::default();
    let mut cache = NonNoteCache::load(brainmap_dir);
    let (mut read, mut cached, mut unchanged, mut malformed) = (0, 0, 0, 0);

    for file in &scan.files {
        let rel = relative_to(root, file);
        let rel_path = rel.as_str();

        // Taken before the read, see `NonNoteCache::keep`.
        let stamp = match FileStamp::of(file) {
            Ok(stamp) => stamp,
            Err(e) if e.kind() == ErrorKind::NotFound => continue,
            Err(e) => {
                loaded.fail(rel_path, e.to_string(), previous);
                continue;
            }
        };
        if let Some(stamp) = stamp {
            if cache.contains(rel_path, stamp) {
                cache.keep(rel_path, stamp);
                cached += 1;
                continue;
            }
            let known = previous
                .filter(|p| p.stamps.get(&rel) == Some(&stamp))
                .and_then(|p| p.notes.get(&rel));
            if let Some(note) = known {
                loaded.insert(note.clone(), Some(stamp));
                unchanged += 1;
                continue;
            }
        }

        if let Some(error) = unreadable.get(rel_path) {
            loaded.fail(rel_path, error.clone(), previous);
            continue;
        }
        let content = match parser::read_source(file) {
            Ok(Source::DeclaresNote(content)) => content,
            Ok(Source::NotANote(_)) => {
                read += 1;
                if let Some(stamp) = stamp {
                    cache.keep(rel_path, stamp);
                }
                continue;
            }
            Err(e) if e.kind() == ErrorKind::NotFound => continue,
            Err(e) => {
                loaded.fail(rel_path, e.to_string(), previous);
                continue;
            }
        };
        read += 1;
        match parser::parse_note(&content, &rel) {
            Ok(note) => loaded.insert(note, stamp),
            Err(e) => {
                malformed += 1;
                warn!(error = %e, "note parse failed");
            }
        }
    }

    for (path, error) in &scan.failures {
        let rel = relative_to(root, path);
        let dir = if rel.as_str().is_empty() {
            "."
        } else {
            rel.as_str()
        };
        cache.keep_under(|p| is_at_or_under(p, dir));
        loaded.fail(dir, error.clone(), previous);
    }

    cache.save();
    loaded.failures.sort_by(|a, b| a.path.cmp(&b.path));
    info!(
        root = %root.display(),
        files = scan.files.len(),
        notes = loaded.notes.len(),
        read,
        cached,
        unchanged,
        malformed,
        failed = loaded.failures.len(),
        "notes loaded"
    );
    loaded
}

fn relative_to(root: &Path, path: &Path) -> RelativePath {
    RelativePath::new(&path.strip_prefix(root).unwrap_or(path).to_string_lossy())
}

/// Walk the workspace for `.md` files, following symlinks.
///
/// Symlinks are followed via `WalkDir::follow_links(true)`, which uses dev/inode
/// tracking to break cycles. When the same canonical file is reachable via
/// multiple relative paths (e.g., an in-workspace symlink aliasing existing
/// content), we keep one entry per canonical target. Tiebreak: shortest
/// component count, then lexicographic.
///
/// Broken symlinks (target does not exist) are logged and skipped — they would
/// otherwise produce phantom entries with no readable content. Paths that fail
/// for another reason (permission denied, a cloud folder that does not answer)
/// are returned in `Scan::failures`.
///
/// Directories named in `ignore` are not descended into, whether real or
/// symlinked. The root itself is never ignored.
pub(crate) fn scan_md_files(root: &Path, ignore: &DirIgnore) -> Scan {
    use std::collections::HashMap as StdHashMap;

    let mut failures = Vec::new();
    let mut canonical_to_entry: StdHashMap<PathBuf, PathBuf> = StdHashMap::new();

    let mut walker = WalkDir::new(root)
        .follow_links(true)
        .into_iter()
        .filter_entry(|e| {
            !(e.depth() > 0 && e.file_type().is_dir() && ignore.is_ignored_dir_name(e.file_name()))
        });

    while let Some(entry_result) = walker.next() {
        let entry = match entry_result {
            Ok(e) => e,
            Err(e) => {
                match (e.path(), e.io_error()) {
                    (Some(path), Some(io)) if !is_broken_link(io) && may_hold_notes(path) => {
                        failures.push((path.to_path_buf(), io.to_string()));
                    }
                    _ => warn!(error = %e, "scan_md_files: skipping broken link"),
                }
                continue;
            }
        };

        let path = entry.path();
        if entry.file_type().is_dir() {
            // WalkDir reports a directory it cannot open without its path, and
            // does not yield it when it is a symlink. So look before it does.
            match unopenable_links(path) {
                Ok(links) => failures.extend(
                    links
                        .into_iter()
                        .filter(|(link, _)| {
                            !link
                                .file_name()
                                .is_some_and(|name| ignore.is_ignored_dir_name(name))
                        })
                        .map(|(link, e)| (link, e.to_string())),
                ),
                Err(e) => {
                    failures.push((path.to_path_buf(), e.to_string()));
                    walker.skip_current_dir();
                }
            }
            continue;
        }
        if path.extension().is_none_or(|ext| ext != "md") {
            continue;
        }
        if path.components().any(|c| c.as_os_str() == BRAINMAP_DIR) {
            continue;
        }

        let canonical = match std::fs::canonicalize(path) {
            Ok(c) => c,
            Err(e) if is_broken_link(&e) => {
                warn!(path = %path.display(), "scan_md_files: skipping broken symlink");
                continue;
            }
            Err(e) => {
                failures.push((path.to_path_buf(), e.to_string()));
                continue;
            }
        };

        let entry_path = path.to_path_buf();
        match canonical_to_entry.get(&canonical) {
            None => {
                canonical_to_entry.insert(canonical, entry_path);
            }
            Some(existing) => {
                if entry_is_preferred(&entry_path, existing) {
                    canonical_to_entry.insert(canonical, entry_path);
                }
            }
        }
    }

    Scan {
        files: canonical_to_entry.into_values().collect(),
        failures,
    }
}

/// Returns true if `candidate` is preferred over `current` for the dedup tiebreak:
/// shorter component count first, then lexicographic.
fn entry_is_preferred(candidate: &Path, current: &Path) -> bool {
    let c_len = candidate.components().count();
    let e_len = current.components().count();
    if c_len != e_len {
        return c_len < e_len;
    }
    candidate < current
}

/// The link leads nowhere: its target does not exist, goes through a file, or
/// comes back to the link. Unlike other errors, waiting does not help.
pub(crate) fn is_broken_link(error: &io::Error) -> bool {
    const ELOOP: i32 = if cfg!(target_os = "linux") { 40 } else { 62 };
    matches!(error.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory)
        || error.raw_os_error() == Some(ELOOP)
}

/// Whether a file is at `path`. An error means that it cannot be told, for
/// example because a cloud folder does not answer.
pub fn file_exists(path: &Path) -> io::Result<bool> {
    match std::fs::metadata(path) {
        Ok(_) => Ok(true),
        Err(e) if is_broken_link(&e) => Ok(false),
        Err(e) => Err(e),
    }
}

/// For an entry whose type is unknown because it could not be examined.
fn may_hold_notes(path: &Path) -> bool {
    path.extension().is_none_or(|ext| ext == "md")
}

/// Lists the whole directory, which fails if any part of it does not answer.
/// Returns its symlinks to directories that exist and cannot be opened.
fn unopenable_links(directory: &Path) -> io::Result<Vec<(PathBuf, io::Error)>> {
    let mut unopenable = Vec::new();
    for entry in std::fs::read_dir(directory)? {
        let entry = entry?;
        if !entry.file_type()?.is_symlink() || !entry.path().is_dir() {
            continue;
        }
        if let Err(e) = std::fs::read_dir(entry.path()) {
            unopenable.push((entry.path(), e));
        }
    }
    Ok(unopenable)
}

/// Outcome of reading again the paths of `Workspace::read_failures`.
#[derive(Debug, Default)]
pub struct Reread {
    pub(crate) readable: Vec<String>,
    /// Reason for each path that still fails, including files found inside a
    /// directory that can be listed again.
    pub(crate) unreadable: HashMap<String, String>,
    pub(crate) has_directory: bool,
}

/// What a new attempt to read `Workspace::read_failures` needs. Owns it all
/// because the reads can take seconds: get it from `Workspace::reread_request`,
/// run it without holding the workspace, then call `Workspace::apply_reread`.
pub struct RereadRequest {
    pub(crate) root: PathBuf,
    pub(crate) ignore: DirIgnore,
    pub(crate) paths: Vec<String>,
    pub(crate) stamps: HashMap<RelativePath, FileStamp>,
}

impl RereadRequest {
    /// Reads the files, which on a cloud folder is what downloads them.
    pub fn run(&self) -> Reread {
        let cache = NonNoteCache::load(&self.root.join(BRAINMAP_DIR));
        let mut result = Reread::default();
        for rel in &self.paths {
            let path = self.root.join(rel);
            if path.is_dir() {
                self.read_directory(rel, &path, &cache, &mut result);
                continue;
            }
            match std::fs::read(&path) {
                Err(e) if !is_broken_link(&e) => {
                    result.unreadable.insert(rel.clone(), e.to_string());
                }
                _ => result.readable.push(rel.clone()),
            }
        }
        result
    }

    fn read_directory(&self, rel: &str, path: &Path, cache: &NonNoteCache, result: &mut Reread) {
        if let Err(e) = unopenable_links(path) {
            result.unreadable.insert(rel.to_string(), e.to_string());
            return;
        }
        result.has_directory = true;
        for file in scan_md_files(path, &self.ignore).files {
            let file_rel = relative_to(&self.root, &file);
            let is_known = FileStamp::of(&file).ok().flatten().is_some_and(|stamp| {
                cache.contains(file_rel.as_str(), stamp)
                    || self.stamps.get(&file_rel) == Some(&stamp)
            });
            if is_known {
                continue;
            }
            if let Err(e) = std::fs::read(&file) {
                result
                    .unreadable
                    .insert(file_rel.as_str().to_string(), e.to_string());
            }
        }
    }
}
