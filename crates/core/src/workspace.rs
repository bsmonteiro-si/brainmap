use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tracing::{debug, info, warn};

use chrono::Local;

use crate::config::{load_config, save_config, WorkspaceConfig};
use crate::error::{BrainMapError, Result};
use crate::graph::{compute_folder_hierarchy, Graph, Subgraph};
use crate::index::Index;
use crate::load::{
    file_exists, is_at_or_under, load_notes, scan_md_files, Previous, ReadFailure, Reread,
    RereadRequest,
};
use crate::model::{
    humanize_folder_name, Direction, Edge, EdgeKind, Frontmatter, GraphDiff, NodeData, Note,
    NoteId, RelativePath, Status, TypedLink,
};
use crate::non_note_cache::FileStamp;
use crate::parser;

pub(crate) const BRAINMAP_DIR: &str = ".brainmap";

pub struct Workspace {
    pub root: PathBuf,
    pub config: WorkspaceConfig,
    pub graph: Graph,
    pub index: Index,
    pub notes: HashMap<RelativePath, Note>,
    /// Files whose current content the workspace does not have, sorted by
    /// path. They are never overwritten, see `ensure_writable`.
    read_failures: Vec<ReadFailure>,
    /// Stamp each note's file had when it was parsed. Absent once the note is
    /// changed in memory: only parsing the file again tells what it holds
    /// (inline links, or the old content if the write failed).
    stamps: HashMap<RelativePath, FileStamp>,
}

#[derive(Debug, Serialize)]
pub struct ValidationIssue {
    pub severity: Severity,
    pub message: String,
    pub path: Option<String>,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
pub enum Severity {
    Error,
    Warning,
}

#[derive(Debug, Serialize)]
pub struct WorkspaceStats {
    pub node_count: usize,
    pub edge_count: usize,
    pub nodes_by_type: HashMap<String, usize>,
    pub edges_by_rel: HashMap<String, usize>,
    pub edges_by_kind: HashMap<String, usize>,
    pub orphan_count: usize,
}

#[derive(Debug, Serialize)]
pub struct MoveFolderResult {
    pub new_folder: String,
    /// Vec of (old_path, new_path) for each moved note.
    pub moved_notes: Vec<(String, String)>,
    /// Paths of notes outside the folder whose backlinks were rewritten.
    pub rewritten_paths: Vec<String>,
}

impl Workspace {
    pub fn init(path: &Path) -> Result<()> {
        let brainmap_dir = path.join(BRAINMAP_DIR);
        if brainmap_dir.exists() {
            return Err(BrainMapError::WorkspaceExists(path.display().to_string()));
        }

        std::fs::create_dir_all(&brainmap_dir)?;

        let name = path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "workspace".to_string());

        let config = WorkspaceConfig::new(&name);
        save_config(&config, &brainmap_dir)?;

        let index_path = brainmap_dir.join("index.db");
        Index::open(&index_path)?;

        info!(path = %path.display(), "workspace initialized");
        Ok(())
    }

    pub fn open(path: &Path) -> Result<Self> {
        let root = find_workspace_root(path)?;
        Self::load_from_root(&root, None, &HashMap::new())
    }

    /// Open a workspace rooted exactly at `path`, initializing if needed.
    /// Unlike `open()`, this does NOT walk up the directory tree.
    pub fn open_or_init(path: &Path) -> Result<Self> {
        if path.is_file() {
            return Err(BrainMapError::InvalidArgument(format!(
                "expected a directory, got a file: {}",
                path.display()
            )));
        }
        let brainmap_dir = path.join(BRAINMAP_DIR);
        if !brainmap_dir.is_dir() {
            Self::init(path)?;
        }
        Self::load_from_root(path, None, &HashMap::new())
    }

    /// Loads the workspace again from disk. Notes whose file did not change are
    /// not read again, and a note that can no longer be read keeps the version
    /// loaded here (listed in `read_failures` as stale).
    pub fn reopen(&self) -> Result<Self> {
        self.reopen_except(&HashMap::new())
    }

    fn reopen_except(&self, unreadable: &HashMap<String, String>) -> Result<Self> {
        if !self.root.join(BRAINMAP_DIR).is_dir() {
            Self::init(&self.root)?;
        }
        Self::load_from_root(&self.root, Some(self), unreadable)
    }

    fn load_from_root(
        root: &Path,
        previous: Option<&Self>,
        unreadable: &HashMap<String, String>,
    ) -> Result<Self> {
        let brainmap_dir = root.join(BRAINMAP_DIR);
        let mut config = load_config(&brainmap_dir)?;

        let scan = scan_md_files(root, &config.dir_ignore());
        let previous = previous.map(|ws| Previous {
            notes: &ws.notes,
            stamps: &ws.stamps,
        });
        let loaded = load_notes(root, &brainmap_dir, scan, previous, unreadable);
        let notes = loaded.notes;

        for note in notes.values() {
            if config.register_note_type(&note.frontmatter.note_type) {
                warn!(
                    note_type = %note.frontmatter.note_type,
                    path = %note.path,
                    "unregistered note type"
                );
            }
        }

        let mut graph = Graph::new();
        for (path, note) in &notes {
            graph.add_node(
                path.clone(),
                NodeData {
                    title: note.frontmatter.title.clone(),
                    note_type: note.frontmatter.note_type.clone(),
                    tags: note.frontmatter.tags.clone(),
                    path: path.clone(),
                    modified: Some(note.frontmatter.modified),
                    summary: note.frontmatter.summary.clone(),
                },
            );
        }

        let mut all_edges = Vec::new();

        for note in notes.values() {
            for link in &note.frontmatter.links {
                let target = note.path.resolve_relative(&link.target);
                let edge = Edge {
                    source: note.path.clone(),
                    target,
                    rel: link.rel.clone(),
                    kind: EdgeKind::Explicit,
                };
                if config.register_edge_type(&link.rel) {
                    warn!(
                        edge_type = %link.rel,
                        path = %note.path,
                        "unregistered edge type"
                    );
                }
                all_edges.push(edge);
            }

            for inline in &note.inline_links {
                all_edges.push(Edge {
                    source: note.path.clone(),
                    target: RelativePath::new(&inline.target),
                    rel: "mentioned-in".to_string(),
                    kind: EdgeKind::Inline,
                });
            }
        }

        let node_data: HashMap<RelativePath, NodeData> = notes
            .iter()
            .map(|(p, n)| {
                (
                    p.clone(),
                    NodeData {
                        title: n.frontmatter.title.clone(),
                        note_type: n.frontmatter.note_type.clone(),
                        tags: n.frontmatter.tags.clone(),
                        path: p.clone(),
                        modified: Some(n.frontmatter.modified),
                        summary: n.frontmatter.summary.clone(),
                    },
                )
            })
            .collect();

        let (folder_nodes, hierarchy_edges) = compute_folder_hierarchy(&node_data);
        for fd in &folder_nodes {
            graph.add_node(fd.path.clone(), fd.clone());
        }
        all_edges.extend(hierarchy_edges);

        for edge in &all_edges {
            graph.add_edge(edge.clone());
        }

        let note_refs: Vec<(&Note, i64)> = notes
            .values()
            .map(|n| {
                let file_path = root.join(n.path.as_str());
                let mtime = std::fs::metadata(&file_path)
                    .map(|m| {
                        m.modified()
                            .unwrap_or(std::time::SystemTime::UNIX_EPOCH)
                            .duration_since(std::time::SystemTime::UNIX_EPOCH)
                            .unwrap_or_default()
                            .as_secs() as i64
                    })
                    .unwrap_or(0);
                (n, mtime)
            })
            .collect();

        let index = Index::open_rebuilt(&brainmap_dir.join("index.db"), &note_refs, &all_edges)?;

        info!(
            root = %root.display(),
            node_count = notes.len(),
            edge_count = all_edges.len(),
            "workspace opened"
        );

        graph.assert_invariants();

        Ok(Self {
            root: root.to_path_buf(),
            config,
            graph,
            index,
            notes,
            read_failures: loaded.failures,
            stamps: loaded.stamps,
        })
    }

    pub fn read_failures(&self) -> &[ReadFailure] {
        &self.read_failures
    }

    fn read_failure_of(&self, rel_path: &str) -> Option<&ReadFailure> {
        self.read_failures.iter().find(|f| f.covers(rel_path))
    }

    /// Fails when the file at `rel_path` holds content the workspace could not
    /// read. Writing the note from memory would destroy that content.
    pub fn ensure_writable(&self, rel_path: &str) -> Result<()> {
        match self.read_failure_of(rel_path) {
            Some(failure) => Err(failure.to_error()),
            None => Ok(()),
        }
    }

    /// Fails when a new note cannot be placed at `rel_path` without touching
    /// something that is already there.
    pub fn ensure_vacant(&self, rel_path: &str) -> Result<()> {
        self.ensure_not_ignored(rel_path, false)?;
        self.ensure_writable(rel_path)?;
        if self.notes.contains_key(&RelativePath::new(rel_path))
            || may_exist(&self.root.join(rel_path))
        {
            return Err(BrainMapError::DuplicatePath(rel_path.to_string()));
        }
        Ok(())
    }

    /// Every check `move_note` makes before it changes anything.
    pub fn ensure_note_movable(&self, old_path: &str, new_path: &str) -> Result<()> {
        let old_rp = RelativePath::new(old_path);
        if !self.notes.contains_key(&old_rp) {
            self.ensure_writable(old_path)?;
            return Err(BrainMapError::FileNotFound(old_path.to_string()));
        }
        // On a case-insensitive filesystem, a rename that only changes the case
        // finds the note itself at the destination.
        let destination_is_itself = old_path.to_lowercase() == new_path.to_lowercase()
            && !self.notes.contains_key(&RelativePath::new(new_path))
            && is_same_file(&self.root.join(old_path), &self.root.join(new_path));
        if destination_is_itself {
            self.ensure_not_ignored(new_path, false)?;
        } else {
            self.ensure_vacant(new_path)?;
        }
        self.ensure_writable(old_path)?;
        for source in self.notes_linking_to(|target| *target == old_rp) {
            self.ensure_writable(source.as_str())?;
        }
        Ok(())
    }

    /// Every check `move_folder` makes before it changes anything.
    pub fn ensure_folder_movable(&self, old_folder: &str, new_folder: &str) -> Result<()> {
        self.ensure_not_ignored(new_folder, true)?;
        let old_folder = old_folder.trim_end_matches('/');
        if !self.root.join(old_folder).is_dir() {
            return Err(BrainMapError::FileNotFound(old_folder.to_string()));
        }
        if may_exist(&self.root.join(new_folder)) {
            return Err(BrainMapError::DuplicatePath(new_folder.to_string()));
        }
        self.ensure_writable(old_folder)?;
        if let Some(failure) = self
            .read_failures
            .iter()
            .find(|f| is_at_or_under(&f.path, old_folder))
        {
            return Err(failure.to_error());
        }
        for source in self.notes_linking_to(|target| is_at_or_under(target.as_str(), old_folder)) {
            self.ensure_writable(source.as_str())?;
        }
        Ok(())
    }

    fn notes_linking_to(&self, matches: impl Fn(&RelativePath) -> bool) -> Vec<&RelativePath> {
        self.notes
            .values()
            .filter(|note| {
                note.frontmatter
                    .links
                    .iter()
                    .any(|l| matches(&note.path.resolve_relative(&l.target)))
            })
            .map(|note| &note.path)
            .collect()
    }

    fn set_stamp(&mut self, path: &RelativePath, stamp: Option<FileStamp>) {
        match stamp {
            Some(stamp) => self.stamps.insert(path.clone(), stamp),
            None => self.stamps.remove(path),
        };
    }

    /// Fails when the file does not exist and, as a read failure, when that
    /// cannot be told.
    fn ensure_present(&mut self, rel_path: &str) -> Result<()> {
        match file_exists(&self.root.join(rel_path)) {
            Ok(true) => Ok(()),
            Ok(false) => Err(BrainMapError::FileNotFound(rel_path.to_string())),
            Err(e) => {
                self.record_read_failure(rel_path, e.to_string());
                Err(BrainMapError::ReadFailed {
                    path: rel_path.to_string(),
                    reason: e.to_string(),
                })
            }
        }
    }

    fn record_read_failure(&mut self, rel_path: &str, error: String) {
        let failure = ReadFailure {
            path: rel_path.to_string(),
            error,
            stale: self.notes.contains_key(&RelativePath::new(rel_path)),
        };
        match self
            .read_failures
            .binary_search_by(|f| f.path.as_str().cmp(rel_path))
        {
            Ok(i) => self.read_failures[i] = failure,
            Err(i) => self.read_failures.insert(i, failure),
        }
    }

    /// Drops the note and what is known about its file.
    fn forget_file(&mut self, path: &RelativePath) {
        self.notes.remove(path);
        self.stamps.remove(path);
        self.clear_read_failure(path.as_str());
    }

    fn clear_read_failure(&mut self, rel_path: &str) {
        self.read_failures.retain(|f| f.path != rel_path);
    }

    pub fn reread_request(&self) -> RereadRequest {
        RereadRequest {
            root: self.root.clone(),
            ignore: self.config.dir_ignore(),
            paths: self.read_failures.iter().map(|f| f.path.clone()).collect(),
            stamps: self.stamps.clone(),
        }
    }

    /// Loads what could be read and keeps the rest listed.
    pub fn apply_reread(&mut self, reread: Reread) -> Result<()> {
        if reread.has_directory {
            // A new directory can bring aliases of files already loaded, which
            // only a full scan resolves. It does not read the files that failed.
            *self = self.reopen_except(&reread.unreadable)?;
            return Ok(());
        }
        for (path, error) in reread.unreadable {
            // Not listed anymore: a file event loaded or removed it meanwhile.
            if self.read_failures.iter().any(|f| f.path == path) {
                self.record_read_failure(&path, error);
            }
        }
        for path in &reread.readable {
            if let Err(e) = self.retry_read(path) {
                warn!(path = %path, error = %e, "retried read failed");
            }
        }
        Ok(())
    }

    fn retry_read(&mut self, rel_path: &str) -> Result<()> {
        match self.add_file(rel_path) {
            Ok(_) => Ok(()),
            // It may have been a directory.
            Err(BrainMapError::FileNotFound(_)) => {
                let gone: Vec<RelativePath> = self
                    .notes
                    .keys()
                    .filter(|p| is_at_or_under(p.as_str(), rel_path))
                    .cloned()
                    .collect();
                for path in gone {
                    self.remove_file(path.as_str())?;
                }
                self.clear_read_failure(rel_path);
                Ok(())
            }
            Err(e @ BrainMapError::ReadFailed { .. }) => Err(e),
            // Readable again. If it is not a valid note there is nothing to
            // load, but an older version still in memory must not replace it.
            Err(e) if self.notes.contains_key(&RelativePath::new(rel_path)) => {
                self.record_read_failure(rel_path, e.to_string());
                Err(e)
            }
            Err(_) => {
                self.clear_read_failure(rel_path);
                Ok(())
            }
        }
    }

    /// True when `rel_path` lies inside a directory the workspace ignores (or,
    /// for a directory path, is itself one). Such paths are never scanned, so
    /// anything created there would vanish on the next open.
    ///
    /// `rel_path` is relative to the workspace root. An absolute path under the
    /// root is reduced to its relative part, so the root's own ancestors never
    /// count.
    pub fn is_ignored_path(&self, rel_path: &str, is_dir: bool) -> bool {
        let ignore = self.config.dir_ignore();
        let rel = Path::new(rel_path);
        let rel = rel.strip_prefix(&self.root).unwrap_or(rel);
        if is_dir {
            ignore.has_ignored_component(rel)
        } else {
            ignore.has_ignored_ancestor(rel)
        }
    }

    fn ensure_not_ignored(&self, rel_path: &str, is_dir: bool) -> Result<()> {
        if self.is_ignored_path(rel_path, is_dir) {
            return Err(BrainMapError::InvalidArgument(format!(
                "path is inside an ignored directory: {rel_path}"
            )));
        }
        Ok(())
    }

    pub fn validate(&self) -> Vec<ValidationIssue> {
        let mut issues = Vec::new();

        for failure in &self.read_failures {
            issues.push(ValidationIssue {
                severity: Severity::Error,
                message: failure.to_error().to_string(),
                path: Some(failure.path.clone()),
            });
        }

        for note in self.notes.values() {
            for link in &note.frontmatter.links {
                let target = note.path.resolve_relative(&link.target);
                if target.as_str().contains("::") {
                    issues.push(ValidationIssue {
                        severity: Severity::Warning,
                        message: format!(
                            "federation link not resolvable: {} -> {}",
                            note.path, link.target
                        ),
                        path: Some(note.path.as_str().to_string()),
                    });
                    continue;
                }
                if !self.notes.contains_key(&target) && self.graph.get_node(&target).is_none() {
                    issues.push(ValidationIssue {
                        severity: Severity::Error,
                        message: format!(
                            "broken link: {} -> {} (type: {})",
                            note.path, link.target, link.rel
                        ),
                        path: Some(note.path.as_str().to_string()),
                    });
                }
            }
        }

        let orphans = self.graph.orphan_nodes();
        for orphan in &orphans {
            issues.push(ValidationIssue {
                severity: Severity::Warning,
                message: format!("orphan node: {}", orphan),
                path: Some(orphan.as_str().to_string()),
            });
        }

        for note in self.notes.values() {
            if note.frontmatter.title.is_empty() {
                issues.push(ValidationIssue {
                    severity: Severity::Error,
                    message: format!("missing required field 'title' in {}", note.path),
                    path: Some(note.path.as_str().to_string()),
                });
            }
        }

        issues
    }

    pub fn stats(&self) -> WorkspaceStats {
        let gs = self.graph.stats();
        WorkspaceStats {
            node_count: gs.node_count,
            edge_count: gs.edge_count,
            nodes_by_type: gs.nodes_by_type,
            edges_by_rel: gs.edges_by_type,
            edges_by_kind: gs.edges_by_kind,
            orphan_count: gs.orphan_count,
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn create_note(
        &mut self,
        rel_path: &str,
        title: &str,
        note_type: &str,
        tags: Vec<String>,
        status: Option<Status>,
        source: Option<String>,
        summary: Option<String>,
        extra: HashMap<String, serde_yaml::Value>,
        body: String,
    ) -> Result<RelativePath> {
        self.ensure_vacant(rel_path)?;
        let path = RelativePath::new(rel_path);

        let today = Local::now().date_naive();
        let frontmatter = Frontmatter {
            id: NoteId::new(),
            title: title.to_string(),
            note_type: note_type.to_string(),
            tags,
            status,
            created: today,
            modified: today,
            source,
            summary,
            links: vec![],
            extra,
        };

        let note = Note {
            path: path.clone(),
            frontmatter,
            body,
            inline_links: vec![],
        };

        let content = parser::serialize_note(&note)?;
        let file_path = self.root.join(rel_path);
        if let Some(parent) = file_path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(&file_path, &content)?;

        let mtime = file_mtime(&file_path);
        self.index.add_note(&note, mtime)?;

        self.graph.add_node(
            path.clone(),
            NodeData {
                title: note.frontmatter.title.clone(),
                note_type: note.frontmatter.note_type.clone(),
                tags: note.frontmatter.tags.clone(),
                path: path.clone(),
                modified: Some(note.frontmatter.modified),
                summary: note.frontmatter.summary.clone(),
            },
        );

        self.ensure_folder_nodes(&path);

        info!(
            path = rel_path,
            title = title,
            note_type = note_type,
            "note created"
        );
        self.notes.insert(path.clone(), note);
        self.graph.assert_invariants();
        Ok(path)
    }

    /// Convert a plain `.md` file into a BrainMap note by prepending YAML frontmatter.
    /// The existing file body is preserved. Returns a `GraphDiff` from indexing.
    pub fn convert_to_note(
        &mut self,
        rel_path: &str,
        note_type: Option<&str>,
    ) -> Result<GraphDiff> {
        // Before touching the file: `add_file` below refuses ignored paths, and
        // by then the frontmatter would already be written.
        self.ensure_not_ignored(rel_path, false)?;
        let path = RelativePath::new(rel_path);
        if self.notes.contains_key(&path) {
            return Err(BrainMapError::DuplicatePath(rel_path.to_string()));
        }

        let file_path = self.root.join(rel_path);
        if !file_path.exists() {
            return Err(BrainMapError::FileNotFound(rel_path.to_string()));
        }
        if file_path.extension().and_then(|e| e.to_str()) != Some("md") {
            return Err(BrainMapError::InvalidYaml(
                "only .md files can be converted to notes".to_string(),
            ));
        }

        let body = std::fs::read_to_string(&file_path)?;

        // Guard against files that already have frontmatter delimiters
        if body.trim_start().starts_with("---") {
            return Err(BrainMapError::InvalidYaml(
                "file already contains frontmatter delimiters; remove them first or use create_note".to_string(),
            ));
        }

        // Derive title from filename stem: replace hyphens/underscores with spaces
        let title = Path::new(rel_path)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Untitled")
            .replace(['-', '_'], " ");

        let today = Local::now().date_naive();
        let nt = note_type.unwrap_or("concept");
        let frontmatter = Frontmatter {
            id: NoteId::new(),
            title: title.clone(),
            note_type: nt.to_string(),
            tags: vec![],
            status: None,
            created: today,
            modified: today,
            source: None,
            summary: None,
            links: vec![],
            extra: HashMap::new(),
        };

        let note = Note {
            path: path.clone(),
            frontmatter,
            body,
            inline_links: vec![],
        };

        let content = parser::serialize_note(&note)?;
        std::fs::write(&file_path, &content)?;

        // Re-parse via add_file to extract inline links, add to graph/index/notes
        let diff = self.add_file(rel_path)?;

        info!(path = rel_path, title = %title, note_type = nt, "plain file converted to note");
        Ok(diff)
    }

    pub fn read_note(&self, rel_path: &str) -> Result<&Note> {
        let path = RelativePath::new(rel_path);
        self.notes
            .get(&path)
            .ok_or_else(|| match self.read_failure_of(rel_path) {
                Some(failure) => failure.to_error(),
                None => BrainMapError::FileNotFound(rel_path.to_string()),
            })
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update_note(
        &mut self,
        rel_path: &str,
        title: Option<String>,
        note_type: Option<String>,
        tags: Option<Vec<String>>,
        status: Option<Option<Status>>,
        source: Option<Option<String>>,
        summary: Option<Option<String>>,
        extra: Option<HashMap<String, serde_yaml::Value>>,
        body: Option<String>,
    ) -> Result<()> {
        self.ensure_writable(rel_path)?;
        let path = RelativePath::new(rel_path);
        self.stamps.remove(&path);
        let note = self
            .notes
            .get_mut(&path)
            .ok_or_else(|| BrainMapError::FileNotFound(rel_path.to_string()))?;

        if let Some(t) = title {
            note.frontmatter.title = t;
        }
        if let Some(t) = note_type {
            note.frontmatter.note_type = t;
        }
        if let Some(t) = tags {
            note.frontmatter.tags = t;
        }
        if let Some(s) = status {
            note.frontmatter.status = s;
        }
        if let Some(s) = source {
            note.frontmatter.source = s;
        }
        if let Some(s) = summary {
            note.frontmatter.summary = s;
        }
        if let Some(e) = extra {
            note.frontmatter.extra.extend(e);
        }
        if let Some(b) = body {
            note.body = b;
        }

        note.frontmatter.modified = Local::now().date_naive();

        let content = parser::serialize_note(note)?;
        let file_path = self.root.join(rel_path);
        std::fs::write(&file_path, &content)?;

        let mtime = file_mtime(&file_path);
        self.index.update_note(note, mtime)?;

        let note_ref = self.notes.get(&path).unwrap();
        self.graph.add_node(
            path.clone(),
            NodeData {
                title: note_ref.frontmatter.title.clone(),
                note_type: note_ref.frontmatter.note_type.clone(),
                tags: note_ref.frontmatter.tags.clone(),
                path: path.clone(),
                modified: Some(note_ref.frontmatter.modified),
                summary: note_ref.frontmatter.summary.clone(),
            },
        );

        info!(path = rel_path, "note updated");
        Ok(())
    }

    pub fn delete_note(&mut self, rel_path: &str, force: bool) -> Result<()> {
        let path = RelativePath::new(rel_path);
        if !self.notes.contains_key(&path) {
            return Err(BrainMapError::FileNotFound(rel_path.to_string()));
        }

        let backlinks = self.index.backlinks(&path)?;
        if !backlinks.is_empty() && !force {
            return Err(BrainMapError::HasBacklinks {
                path: rel_path.to_string(),
                backlinks,
            });
        }

        let file_path = self.root.join(rel_path);
        if file_path.exists() {
            std::fs::remove_file(&file_path)?;
        }

        let parent_dir = path.parent();

        self.forget_file(&path);
        self.graph.remove_node(&path);
        self.index.remove_note(&path)?;

        if let Some(dir) = parent_dir {
            self.prune_empty_folder_nodes(&dir);
        }

        info!(path = rel_path, force = force, "note deleted");
        self.graph.assert_invariants();
        Ok(())
    }

    /// Detach a note from in-memory graph + index without touching disk.
    ///
    /// Used when a symlinked container directory is removed from the workspace:
    /// the underlying file still lives at the symlink target (outside the
    /// workspace), but the workspace alias is gone, so we drop the in-memory
    /// state. Compare with `delete_note`, which physically removes the file
    /// (which would follow the symlink at the OS layer and destroy the
    /// target's content — exactly what we must not do here).
    ///
    /// Skips the backlink check; callers are responsible for the policy.
    pub fn detach_note(&mut self, rel_path: &str) -> Result<()> {
        let path = RelativePath::new(rel_path);
        if !self.notes.contains_key(&path) {
            return Err(BrainMapError::FileNotFound(rel_path.to_string()));
        }

        let parent_dir = path.parent();

        self.forget_file(&path);
        self.graph.remove_node(&path);
        self.index.remove_note(&path)?;

        if let Some(dir) = parent_dir {
            self.prune_empty_folder_nodes(&dir);
        }

        info!(
            path = rel_path,
            reason = "detached",
            "note detached from index (disk untouched)"
        );
        self.graph.assert_invariants();
        Ok(())
    }

    pub fn create_link(
        &mut self,
        source_path: &str,
        target_path: &str,
        rel: &str,
        annotation: Option<String>,
    ) -> Result<()> {
        let source = RelativePath::new(source_path);
        let target = RelativePath::new(target_path);

        self.ensure_writable(source_path)?;
        if !self.notes.contains_key(&source) {
            return Err(BrainMapError::FileNotFound(source_path.to_string()));
        }
        if !self.notes.contains_key(&target) && self.graph.get_node(&target).is_none() {
            return Err(BrainMapError::BrokenLinkTarget {
                from: source_path.to_string(),
                to: target_path.to_string(),
            });
        }

        let note = self.notes.get(&source).unwrap();
        let relative_target = compute_relative_target(&source, &target);
        let already_exists = note
            .frontmatter
            .links
            .iter()
            .any(|l| note.path.resolve_relative(&l.target) == target && l.rel == rel);

        if already_exists {
            return Err(BrainMapError::DuplicateLink {
                from: source_path.to_string(),
                to: target_path.to_string(),
                rel: rel.to_string(),
            });
        }

        self.stamps.remove(&source);
        let note = self.notes.get_mut(&source).unwrap();
        note.frontmatter.links.push(TypedLink {
            target: relative_target,
            rel: rel.to_string(),
            annotation,
        });
        note.frontmatter.modified = Local::now().date_naive();

        let content = parser::serialize_note(note)?;
        let file_path = self.root.join(source_path);
        std::fs::write(&file_path, &content)?;

        let mtime = file_mtime(&file_path);
        self.index.update_note(note, mtime)?;

        let edge = Edge {
            source: source.clone(),
            target: target.clone(),
            rel: rel.to_string(),
            kind: EdgeKind::Explicit,
        };
        self.graph.add_edge(edge.clone());
        self.index.add_edges(&[edge])?;

        info!(
            source = source_path,
            target = target_path,
            rel = rel,
            "link created"
        );
        self.graph.assert_invariants();
        Ok(())
    }

    pub fn list_links(
        &self,
        rel_path: &str,
        direction: &Direction,
        rel_filter: Option<&str>,
    ) -> Result<Vec<&Edge>> {
        let path = RelativePath::new(rel_path);
        if !self.notes.contains_key(&path) {
            return Err(BrainMapError::FileNotFound(rel_path.to_string()));
        }

        let edges = self.graph.edges_for(&path, direction);
        match rel_filter {
            Some(filter) => Ok(edges.into_iter().filter(|e| e.rel == filter).collect()),
            None => Ok(edges),
        }
    }

    pub fn list_nodes(
        &self,
        type_filter: Option<&str>,
        tag_filter: Option<&str>,
        status_filter: Option<&str>,
    ) -> Vec<&Note> {
        self.notes
            .values()
            .filter(|note| {
                if let Some(t) = type_filter {
                    if note.frontmatter.note_type != t {
                        return false;
                    }
                }
                if let Some(tag) = tag_filter {
                    if !note.frontmatter.tags.iter().any(|t| t == tag) {
                        return false;
                    }
                }
                if let Some(s) = status_filter {
                    let status_str = note
                        .frontmatter
                        .status
                        .as_ref()
                        .map(|st| format!("{:?}", st).to_lowercase());
                    if status_str.as_deref() != Some(s) {
                        return false;
                    }
                }
                true
            })
            .collect()
    }

    pub fn delete_link(&mut self, source_path: &str, target_path: &str, rel: &str) -> Result<()> {
        let source = RelativePath::new(source_path);
        let target = RelativePath::new(target_path);

        self.ensure_writable(source_path)?;
        let note = self
            .notes
            .get(&source)
            .ok_or_else(|| BrainMapError::FileNotFound(source_path.to_string()))?;

        let link_idx = note
            .frontmatter
            .links
            .iter()
            .position(|l| note.path.resolve_relative(&l.target) == target && l.rel == rel)
            .ok_or_else(|| BrainMapError::LinkNotFound {
                from: source_path.to_string(),
                to: target_path.to_string(),
                rel: rel.to_string(),
            })?;

        self.stamps.remove(&source);
        let note = self.notes.get_mut(&source).unwrap();
        note.frontmatter.links.remove(link_idx);
        note.frontmatter.modified = Local::now().date_naive();

        let content = parser::serialize_note(note)?;
        let file_path = self.root.join(source_path);
        std::fs::write(&file_path, &content)?;

        let mtime = file_mtime(&file_path);
        self.index.update_note(note, mtime)?;

        self.graph.remove_edge(&source, &target, rel);
        self.index.remove_edge(&source, &target, rel)?;

        info!(
            source = source_path,
            target = target_path,
            rel = rel,
            "link deleted"
        );
        self.graph.assert_invariants();
        Ok(())
    }

    /// Re-parse a file that changed on disk, update graph + index, return diff.
    pub fn reload_file(&mut self, rel_path: &str) -> Result<GraphDiff> {
        let path = RelativePath::new(rel_path);
        let file_path = self.root.join(rel_path);

        self.ensure_present(rel_path)?;

        // Taken before the read: a file that changes in between is read again.
        let stamp = FileStamp::of(&file_path).ok().flatten();
        let new_note = match parser::parse_file(&self.root, &file_path) {
            Err(BrainMapError::ReadFailed { path: p, reason }) => {
                // With the same stamp, the note in memory is what the file holds.
                if stamp.is_none() || self.stamps.get(&path) != stamp.as_ref() {
                    self.record_read_failure(rel_path, reason.clone());
                }
                return Err(BrainMapError::ReadFailed { path: p, reason });
            }
            parsed => parsed?,
        };

        // Collect old edges for this node
        let old_outgoing: Vec<Edge> = self
            .graph
            .edges_for(&path, &Direction::Outgoing)
            .into_iter()
            .filter(|e| e.kind != EdgeKind::Implicit)
            .cloned()
            .collect();

        // Remove old edges from graph
        for edge in &old_outgoing {
            self.graph
                .remove_edge(&edge.source, &edge.target, &edge.rel);
            let _ = self
                .index
                .remove_edge(&edge.source, &edge.target, &edge.rel);
        }

        // Build new edges from the parsed note
        let mut new_edges = Vec::new();
        for link in &new_note.frontmatter.links {
            let target = new_note.path.resolve_relative(&link.target);
            new_edges.push(Edge {
                source: path.clone(),
                target,
                rel: link.rel.clone(),
                kind: EdgeKind::Explicit,
            });
        }
        for inline in &new_note.inline_links {
            new_edges.push(Edge {
                source: path.clone(),
                target: RelativePath::new(&inline.target),
                rel: "mentioned-in".to_string(),
                kind: EdgeKind::Inline,
            });
        }

        // Update node data in graph
        self.graph.add_node(
            path.clone(),
            NodeData {
                title: new_note.frontmatter.title.clone(),
                note_type: new_note.frontmatter.note_type.clone(),
                tags: new_note.frontmatter.tags.clone(),
                path: path.clone(),
                modified: Some(new_note.frontmatter.modified),
                summary: new_note.frontmatter.summary.clone(),
            },
        );

        // Add new edges
        for edge in &new_edges {
            self.graph.add_edge(edge.clone());
        }
        self.index.add_edges(&new_edges)?;

        // Update index
        let mtime = file_mtime(&file_path);
        self.index.update_note(&new_note, mtime)?;

        // Update in-memory note
        self.set_stamp(&path, stamp);
        self.clear_read_failure(rel_path);
        self.notes.insert(path, new_note);

        debug!(path = rel_path, "file reloaded");
        self.graph.assert_invariants();
        Ok(GraphDiff {
            added_nodes: vec![], // node already existed, just updated
            removed_nodes: vec![],
            added_edges: new_edges,
            removed_edges: old_outgoing,
        })
    }

    /// Add a new file that appeared on disk to the graph + index.
    pub fn add_file(&mut self, rel_path: &str) -> Result<GraphDiff> {
        self.ensure_not_ignored(rel_path, false)?;
        let path = RelativePath::new(rel_path);
        let file_path = self.root.join(rel_path);

        if self.notes.contains_key(&path) {
            // Already tracked — delegate to reload
            return self.reload_file(rel_path);
        }

        self.ensure_present(rel_path)?;

        let stamp = FileStamp::of(&file_path).ok().flatten();
        let note = match parser::parse_file(&self.root, &file_path) {
            Err(BrainMapError::ReadFailed { path: p, reason }) => {
                self.record_read_failure(rel_path, reason.clone());
                return Err(BrainMapError::ReadFailed { path: p, reason });
            }
            Err(e) => {
                // Read, and not a note.
                self.clear_read_failure(rel_path);
                return Err(e);
            }
            Ok(note) => note,
        };

        let node_data = NodeData {
            title: note.frontmatter.title.clone(),
            note_type: note.frontmatter.note_type.clone(),
            tags: note.frontmatter.tags.clone(),
            path: path.clone(),
            modified: Some(note.frontmatter.modified),
            summary: note.frontmatter.summary.clone(),
        };
        self.graph.add_node(path.clone(), node_data.clone());

        let mut new_edges = Vec::new();
        for link in &note.frontmatter.links {
            let target = note.path.resolve_relative(&link.target);
            new_edges.push(Edge {
                source: path.clone(),
                target,
                rel: link.rel.clone(),
                kind: EdgeKind::Explicit,
            });
        }
        for inline in &note.inline_links {
            new_edges.push(Edge {
                source: path.clone(),
                target: RelativePath::new(&inline.target),
                rel: "mentioned-in".to_string(),
                kind: EdgeKind::Inline,
            });
        }

        for edge in &new_edges {
            self.graph.add_edge(edge.clone());
        }
        self.index.add_edges(&new_edges)?;

        let mtime = file_mtime(&file_path);
        self.index.add_note(&note, mtime)?;

        // Ensure folder nodes exist for this note's ancestors.
        let (folder_nodes, folder_edges) = self.ensure_folder_nodes(&path);

        self.set_stamp(&path, stamp);
        self.clear_read_failure(rel_path);
        self.notes.insert(path, note);

        let mut added_nodes = vec![node_data];
        added_nodes.extend(folder_nodes);
        new_edges.extend(folder_edges);

        debug!(path = rel_path, "file added");
        self.graph.assert_invariants();
        Ok(GraphDiff {
            added_nodes,
            removed_nodes: vec![],
            added_edges: new_edges,
            removed_edges: vec![],
        })
    }

    /// Remove a file that was deleted from disk from the graph + index.
    pub fn remove_file(&mut self, rel_path: &str) -> Result<GraphDiff> {
        let path = RelativePath::new(rel_path);
        self.clear_read_failure(rel_path);

        if !self.notes.contains_key(&path) {
            return Ok(GraphDiff::default());
        }

        // Collect all edges involving this node
        let removed_edges: Vec<Edge> = self
            .graph
            .edges_for(&path, &Direction::Both)
            .into_iter()
            .cloned()
            .collect();

        let parent_dir = path.parent();

        self.forget_file(&path);
        self.graph.remove_node(&path);
        self.index.remove_note(&path)?;

        // Prune empty folder nodes up the tree.
        let mut removed_nodes = vec![path];
        let mut all_removed_edges = removed_edges;
        if let Some(dir) = parent_dir {
            let (pruned_nodes, pruned_edges) = self.prune_empty_folder_nodes(&dir);
            removed_nodes.extend(pruned_nodes);
            all_removed_edges.extend(pruned_edges);
        }

        debug!(path = rel_path, "file removed");
        self.graph.assert_invariants();
        Ok(GraphDiff {
            added_nodes: vec![],
            removed_nodes,
            added_edges: vec![],
            removed_edges: all_removed_edges,
        })
    }

    pub fn move_note(&mut self, old_path: &str, new_path: &str) -> Result<Vec<String>> {
        self.ensure_note_movable(old_path, new_path)?;
        let old_rp = RelativePath::new(old_path);
        let new_rp = RelativePath::new(new_path);

        let old_file = self.root.join(old_path);
        let new_file = self.root.join(new_path);
        if let Some(parent) = new_file.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::rename(&old_file, &new_file)?;

        let mut rewritten = Vec::new();
        let referencing: Vec<RelativePath> = self
            .notes
            .keys()
            .filter(|p| {
                if **p == old_rp {
                    return false;
                }
                let note = &self.notes[*p];
                note.frontmatter
                    .links
                    .iter()
                    .any(|l| note.path.resolve_relative(&l.target) == old_rp)
            })
            .cloned()
            .collect();

        for ref_path in &referencing {
            self.stamps.remove(ref_path);
            let note = self.notes.get_mut(ref_path).unwrap();
            for link in &mut note.frontmatter.links {
                if note.path.resolve_relative(&link.target) == old_rp {
                    link.target = compute_relative_target(ref_path, &new_rp);
                }
            }
            note.frontmatter.modified = Local::now().date_naive();
            let content = parser::serialize_note(note)?;
            let file_path = self.root.join(note.path.as_str());
            std::fs::write(&file_path, &content)?;
            rewritten.push(ref_path.as_str().to_string());
        }

        // Collect edges BEFORE removing the old node (remove_node deletes them)
        let old_outgoing: Vec<Edge> = self
            .graph
            .edges_for(&old_rp, &Direction::Outgoing)
            .into_iter()
            .cloned()
            .collect();
        let old_incoming: Vec<Edge> = self
            .graph
            .edges_for(&old_rp, &Direction::Incoming)
            .into_iter()
            .cloned()
            .collect();

        self.stamps.remove(&old_rp);
        let mut note = self.notes.remove(&old_rp).unwrap();
        // Rewrite the moved note's own outgoing link targets so they resolve
        // to the same absolute workspace paths from the new location.
        for link in &mut note.frontmatter.links {
            let abs_target = old_rp.resolve_relative(&link.target);
            link.target = compute_relative_target(&new_rp, &abs_target);
        }
        // When renaming (same parent directory) and the title matches the old
        // filename stem, update the title to match the new stem. This preserves
        // custom titles that the user has set independently of the filename.
        if old_rp.parent() == new_rp.parent() {
            let old_stem = Path::new(old_rp.as_str())
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_default();
            if note.frontmatter.title == old_stem {
                if let Some(new_stem) = Path::new(new_rp.as_str()).file_stem() {
                    note.frontmatter.title = new_stem.to_string_lossy().to_string();
                }
            }
        }
        note.path = new_rp.clone();
        note.frontmatter.modified = Local::now().date_naive();
        let content = parser::serialize_note(&note)?;
        std::fs::write(&new_file, &content)?;

        self.graph.remove_node(&old_rp);
        self.index.remove_note(&old_rp)?;

        let mtime = file_mtime(&new_file);
        self.graph.add_node(
            new_rp.clone(),
            NodeData {
                title: note.frontmatter.title.clone(),
                note_type: note.frontmatter.note_type.clone(),
                tags: note.frontmatter.tags.clone(),
                path: new_rp.clone(),
                modified: Some(note.frontmatter.modified),
                summary: note.frontmatter.summary.clone(),
            },
        );
        self.index.add_note(&note, mtime)?;
        self.notes.insert(new_rp.clone(), note);

        // Re-add outgoing edges with updated source (skip implicit contains — handled by folder nodes)
        let mut new_edges = Vec::new();
        for edge in old_outgoing {
            if edge.kind == EdgeKind::Implicit {
                continue;
            }
            let new_edge = Edge {
                source: new_rp.clone(),
                target: edge.target,
                rel: edge.rel,
                kind: edge.kind,
            };
            self.graph.add_edge(new_edge.clone());
            new_edges.push(new_edge);
        }

        // Re-add incoming edges with updated target (skip implicit contains — handled by folder nodes)
        for edge in old_incoming {
            if edge.kind == EdgeKind::Implicit {
                continue;
            }
            if referencing.contains(&edge.source) {
                continue; // handled below
            }
            let new_edge = Edge {
                source: edge.source,
                target: new_rp.clone(),
                rel: edge.rel,
                kind: edge.kind,
            };
            self.graph.add_edge(new_edge.clone());
            new_edges.push(new_edge);
        }

        // Rebuild edges from referencing notes
        for ref_path in &referencing {
            let note = &self.notes[ref_path];
            for link in &note.frontmatter.links {
                let target = note.path.resolve_relative(&link.target);
                if target == new_rp {
                    let new_edge = Edge {
                        source: ref_path.clone(),
                        target: new_rp.clone(),
                        rel: link.rel.clone(),
                        kind: EdgeKind::Explicit,
                    };
                    self.graph.add_edge(new_edge.clone());
                    new_edges.push(new_edge);
                }
            }
        }

        // Ensure folder nodes for the new location, prune old location.
        self.ensure_folder_nodes(&new_rp);
        if let Some(old_dir) = old_rp.parent() {
            self.prune_empty_folder_nodes(&old_dir);
        }

        // Sync rewired edges to index
        self.index.add_edges(&new_edges)?;

        info!(
            old_path = old_path,
            new_path = new_path,
            rewritten_count = rewritten.len(),
            "note moved"
        );
        self.graph.assert_invariants();
        Ok(rewritten)
    }

    /// Move a folder (directory) and all its contents to a new location.
    /// Rewrites backlinks in notes outside the folder, and outgoing links in notes
    /// inside the folder. Returns a `MoveFolderResult` with all affected paths.
    pub fn move_folder(&mut self, old_folder: &str, new_folder: &str) -> Result<MoveFolderResult> {
        self.ensure_folder_movable(old_folder, new_folder)?;
        let old_dir = self.root.join(old_folder);
        let new_dir = self.root.join(new_folder);

        // Ensure parent of target exists
        if let Some(parent) = new_dir.parent() {
            std::fs::create_dir_all(parent)?;
        }

        let old_prefix = if old_folder.ends_with('/') {
            old_folder.to_string()
        } else {
            format!("{}/", old_folder)
        };
        let new_prefix = if new_folder.ends_with('/') {
            new_folder.to_string()
        } else {
            format!("{}/", new_folder)
        };

        // Collect all note paths under old folder
        let note_paths: Vec<RelativePath> = self
            .notes
            .keys()
            .filter(|p| p.as_str().starts_with(&old_prefix))
            .cloned()
            .collect();

        // Compute the mapping from old paths to new paths
        let path_map: HashMap<RelativePath, RelativePath> = note_paths
            .iter()
            .map(|old_rp| {
                let new_path_str =
                    format!("{}{}", new_prefix, &old_rp.as_str()[old_prefix.len()..]);
                (old_rp.clone(), RelativePath::new(&new_path_str))
            })
            .collect();

        // Rename the directory on disk
        std::fs::rename(&old_dir, &new_dir)?;

        // Find all notes OUTSIDE the folder that reference notes INSIDE the folder
        let folder_note_set: std::collections::HashSet<&RelativePath> = note_paths.iter().collect();
        let mut rewritten = Vec::new();

        let referencing: Vec<(RelativePath, Vec<(RelativePath, RelativePath)>)> = self
            .notes
            .keys()
            .filter(|p| !folder_note_set.contains(p))
            .filter_map(|p| {
                let note = &self.notes[p];
                let rewrites: Vec<(RelativePath, RelativePath)> = note
                    .frontmatter
                    .links
                    .iter()
                    .filter_map(|l| {
                        let resolved = note.path.resolve_relative(&l.target);
                        path_map.get(&resolved).map(|new| (resolved, new.clone()))
                    })
                    .collect();
                if rewrites.is_empty() {
                    None
                } else {
                    Some((p.clone(), rewrites))
                }
            })
            .collect();

        // Rewrite backlinks in external notes
        for (ref_path, rewrites) in &referencing {
            self.stamps.remove(ref_path);
            let note = self.notes.get_mut(ref_path).unwrap();
            for link in &mut note.frontmatter.links {
                let resolved = note.path.resolve_relative(&link.target);
                if let Some((_, new_target)) = rewrites.iter().find(|(r, _)| *r == resolved) {
                    link.target = compute_relative_target(ref_path, new_target);
                }
            }
            note.frontmatter.modified = Local::now().date_naive();
            let content = parser::serialize_note(note)?;
            let file_path = self.root.join(note.path.as_str());
            std::fs::write(&file_path, &content)?;
            rewritten.push(ref_path.as_str().to_string());
        }

        // Collect ALL edges for ALL notes in the folder BEFORE any removals.
        // This prevents edge loss from sequential remove_node calls.
        let all_edges: HashMap<RelativePath, (Vec<Edge>, Vec<Edge>)> = path_map
            .keys()
            .map(|old_rp| {
                let outgoing: Vec<Edge> = self
                    .graph
                    .edges_for(old_rp, &Direction::Outgoing)
                    .into_iter()
                    .cloned()
                    .collect();
                let incoming: Vec<Edge> = self
                    .graph
                    .edges_for(old_rp, &Direction::Incoming)
                    .into_iter()
                    .cloned()
                    .collect();
                (old_rp.clone(), (outgoing, incoming))
            })
            .collect();

        // Now update each note inside the folder: path, outgoing links, graph, index
        let mut moved_notes = Vec::new();
        for (old_rp, new_rp) in &path_map {
            let (old_outgoing, old_incoming) = all_edges.get(old_rp).cloned().unwrap_or_default();

            self.stamps.remove(old_rp);
            let mut note = self.notes.remove(old_rp).unwrap();

            // Rewrite the note's own outgoing link targets
            for link in &mut note.frontmatter.links {
                let abs_target = old_rp.resolve_relative(&link.target);
                // If the target is also inside the folder, use the new target path
                let effective_target = path_map.get(&abs_target).cloned().unwrap_or(abs_target);
                link.target = compute_relative_target(new_rp, &effective_target);
            }

            note.path = new_rp.clone();
            note.frontmatter.modified = Local::now().date_naive();
            let content = parser::serialize_note(&note)?;
            let new_file = self.root.join(new_rp.as_str());
            std::fs::write(&new_file, &content)?;

            // Update graph
            self.graph.remove_node(old_rp);
            self.index.remove_note(old_rp)?;

            let mtime = file_mtime(&new_file);
            self.graph.add_node(
                new_rp.clone(),
                NodeData {
                    title: note.frontmatter.title.clone(),
                    note_type: note.frontmatter.note_type.clone(),
                    tags: note.frontmatter.tags.clone(),
                    path: new_rp.clone(),
                    modified: Some(note.frontmatter.modified),
                    summary: note.frontmatter.summary.clone(),
                },
            );
            self.index.add_note(&note, mtime)?;

            // Re-add non-implicit edges with updated paths
            let mut new_edges = Vec::new();
            for edge in old_outgoing {
                if edge.kind == EdgeKind::Implicit {
                    continue;
                }
                let new_target = path_map.get(&edge.target).cloned().unwrap_or(edge.target);
                let new_edge = Edge {
                    source: new_rp.clone(),
                    target: new_target,
                    rel: edge.rel,
                    kind: edge.kind,
                };
                self.graph.add_edge(new_edge.clone());
                new_edges.push(new_edge);
            }

            for edge in old_incoming {
                if edge.kind == EdgeKind::Implicit {
                    continue;
                }
                // Skip edges from other notes in the folder (they'll be re-added when we process that note)
                if folder_note_set.contains(&edge.source) {
                    continue;
                }
                // Skip edges from referencing notes (already handled by backlink rewrite)
                if referencing.iter().any(|(rp, _)| *rp == edge.source) {
                    continue;
                }
                let new_edge = Edge {
                    source: edge.source,
                    target: new_rp.clone(),
                    rel: edge.rel,
                    kind: edge.kind,
                };
                self.graph.add_edge(new_edge.clone());
                new_edges.push(new_edge);
            }

            self.index.add_edges(&new_edges)?;
            self.notes.insert(new_rp.clone(), note);
            moved_notes.push((old_rp.as_str().to_string(), new_rp.as_str().to_string()));
        }

        // Rebuild edges from referencing notes (now point to new targets)
        for (ref_path, _) in &referencing {
            let note = &self.notes[ref_path];
            for link in &note.frontmatter.links {
                let target = note.path.resolve_relative(&link.target);
                if path_map.values().any(|new| *new == target) {
                    let new_edge = Edge {
                        source: ref_path.clone(),
                        target,
                        rel: link.rel.clone(),
                        kind: EdgeKind::Explicit,
                    };
                    self.graph.add_edge(new_edge.clone());
                    self.index.add_edges(&[new_edge])?;
                }
            }
        }

        // Ensure folder nodes for new paths, prune old folder nodes
        for new_rp in path_map.values() {
            self.ensure_folder_nodes(new_rp);
        }
        let old_folder_rp = RelativePath::new(old_folder);
        self.prune_empty_folder_nodes(&old_folder_rp);
        // Also prune parent folders of the old location
        if let Some(parent) = old_folder_rp.parent() {
            self.prune_empty_folder_nodes(&parent);
        }

        info!(
            old_folder = old_folder,
            new_folder = new_folder,
            notes_moved = moved_notes.len(),
            rewritten_count = rewritten.len(),
            "folder moved"
        );
        self.graph.assert_invariants();
        Ok(MoveFolderResult {
            new_folder: new_folder.to_string(),
            moved_notes,
            rewritten_paths: rewritten,
        })
    }

    pub fn reindex(&mut self) -> Result<()> {
        let note_refs: Vec<(&Note, i64)> = self
            .notes
            .values()
            .map(|n| {
                let file_path = self.root.join(n.path.as_str());
                let mtime = file_mtime(&file_path);
                (n, mtime)
            })
            .collect();

        let all_edges: Vec<Edge> = self.graph.edges_for_all().into_iter().cloned().collect();

        self.index.rebuild(&note_refs, &all_edges)?;
        info!("search index rebuilt");
        Ok(())
    }

    pub fn find_path(
        &self,
        source: &str,
        target: &str,
        max_depth: Option<usize>,
    ) -> Result<Option<Vec<Edge>>> {
        let src = RelativePath::new(source);
        let tgt = RelativePath::new(target);

        if !self.notes.contains_key(&src) && self.graph.get_node(&src).is_none() {
            return Err(BrainMapError::FileNotFound(source.to_string()));
        }
        if !self.notes.contains_key(&tgt) && self.graph.get_node(&tgt).is_none() {
            return Err(BrainMapError::FileNotFound(target.to_string()));
        }

        Ok(self.graph.shortest_path(&src, &tgt, max_depth))
    }

    pub fn get_subgraph(
        &self,
        center: &str,
        depth: usize,
        rel_filter: Option<&str>,
    ) -> Result<Subgraph> {
        let center_rp = RelativePath::new(center);
        if !self.notes.contains_key(&center_rp) && self.graph.get_node(&center_rp).is_none() {
            return Err(BrainMapError::FileNotFound(center.to_string()));
        }

        let filter: Option<Vec<String>> = rel_filter.map(|r| vec![r.to_string()]);
        Ok(self.graph.subgraph(&center_rp, depth, filter.as_deref()))
    }

    /// Return all graph nodes (notes + folder nodes).
    pub fn list_all_graph_nodes(&self) -> Vec<&NodeData> {
        self.graph.all_nodes().map(|(_, nd)| nd).collect()
    }

    /// Ensure folder nodes exist for all ancestor directories of a note path.
    /// Returns the newly created folder nodes and `contains` edges.
    fn ensure_folder_nodes(&mut self, note_path: &RelativePath) -> (Vec<NodeData>, Vec<Edge>) {
        let mut added_nodes = Vec::new();
        let mut added_edges = Vec::new();

        // Walk up from note's parent directory, creating missing folder nodes.
        let mut current = note_path.parent();
        let mut child_path = note_path.clone();
        while let Some(dir) = current {
            // Create folder→child contains edge if not already present.
            let already_exists = self
                .graph
                .edges_for(&dir, &Direction::Outgoing)
                .iter()
                .any(|e| e.target == child_path && e.rel == "contains");
            if !already_exists {
                let edge = Edge {
                    source: dir.clone(),
                    target: child_path.clone(),
                    rel: "contains".to_string(),
                    kind: EdgeKind::Implicit,
                };
                self.graph.add_edge(edge.clone());
                added_edges.push(edge);
            }

            if self.graph.get_node(&dir).is_some() {
                // Folder node already exists; ancestors are also present.
                break;
            }

            let basename = std::path::Path::new(dir.as_str())
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| dir.as_str().to_string());
            let folder_node = NodeData {
                title: humanize_folder_name(&basename),
                note_type: "folder".to_string(),
                tags: vec![],
                path: dir.clone(),
                modified: None,
                summary: None,
            };
            self.graph.add_node(dir.clone(), folder_node.clone());
            added_nodes.push(folder_node);

            child_path = dir.clone();
            current = dir.parent();
        }

        (added_nodes, added_edges)
    }

    /// Remove folder nodes that have no children (no outgoing `contains` edges).
    /// Walks up from the given directory, pruning empty folders.
    /// Returns removed folder node paths and edges.
    fn prune_empty_folder_nodes(&mut self, dir: &RelativePath) -> (Vec<RelativePath>, Vec<Edge>) {
        let mut removed_nodes = Vec::new();
        let mut removed_edges = Vec::new();

        let mut current = Some(dir.clone());
        while let Some(dir_path) = current {
            let node = self.graph.get_node(&dir_path);
            if node.is_none() || !node.unwrap().is_folder() {
                break;
            }

            let outgoing: Vec<Edge> = self
                .graph
                .edges_for(&dir_path, &Direction::Outgoing)
                .into_iter()
                .filter(|e| e.rel == "contains")
                .cloned()
                .collect();

            if !outgoing.is_empty() {
                // Folder still has children — stop pruning.
                break;
            }

            // Remove all edges involving this folder node.
            let all_edges: Vec<Edge> = self
                .graph
                .edges_for(&dir_path, &Direction::Both)
                .into_iter()
                .cloned()
                .collect();
            for edge in &all_edges {
                self.graph
                    .remove_edge(&edge.source, &edge.target, &edge.rel);
            }
            removed_edges.extend(all_edges);

            self.graph.remove_node(&dir_path);
            removed_nodes.push(dir_path.clone());

            current = dir_path.parent();
        }

        (removed_nodes, removed_edges)
    }
}

#[cfg(unix)]
fn is_same_file(a: &Path, b: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    match (std::fs::symlink_metadata(a), std::fs::symlink_metadata(b)) {
        (Ok(a), Ok(b)) => (a.dev(), a.ino()) == (b.dev(), b.ino()),
        _ => false,
    }
}

#[cfg(not(unix))]
fn is_same_file(a: &Path, b: &Path) -> bool {
    matches!((a.canonicalize(), b.canonicalize()), (Ok(a), Ok(b)) if a == b)
}

/// False only when nothing exists at `path`, not even a broken symlink. An
/// error while checking counts as existing.
fn may_exist(path: &Path) -> bool {
    !matches!(
        std::fs::symlink_metadata(path),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound
    )
}

fn file_mtime(path: &Path) -> i64 {
    std::fs::metadata(path)
        .and_then(|m| m.modified())
        .map(|t| {
            t.duration_since(std::time::SystemTime::UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs() as i64
        })
        .unwrap_or(0)
}

fn compute_relative_target(source: &RelativePath, target: &RelativePath) -> String {
    let source_dir = source
        .parent()
        .map(|p| p.as_str().to_string())
        .unwrap_or_default();
    let target_str = target.as_str();

    if source_dir.is_empty() {
        return target_str.to_string();
    }

    let source_parts: Vec<&str> = source_dir.split('/').collect();
    let target_parts: Vec<&str> = target_str.split('/').collect();

    let common = source_parts
        .iter()
        .zip(target_parts.iter())
        .take_while(|(a, b)| a == b)
        .count();

    let ups = source_parts.len() - common;
    let mut result = String::new();
    for _ in 0..ups {
        result.push_str("../");
    }
    result.push_str(&target_parts[common..].join("/"));
    result
}

fn find_workspace_root(start: &Path) -> Result<PathBuf> {
    let mut current = start.to_path_buf();
    if current.is_file() {
        current = current.parent().map(|p| p.to_path_buf()).unwrap_or(current);
    }

    loop {
        if current.join(BRAINMAP_DIR).is_dir() {
            return Ok(current);
        }
        if !current.pop() {
            return Err(BrainMapError::InvalidWorkspace(
                "no .brainmap directory found".to_string(),
            ));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::DirIgnore;
    use tempfile::TempDir;

    #[test]
    fn test_init_creates_workspace() {
        let dir = TempDir::new().unwrap();
        Workspace::init(dir.path()).unwrap();

        assert!(dir.path().join(".brainmap").is_dir());
        assert!(dir.path().join(".brainmap/config.yaml").is_file());
        assert!(dir.path().join(".brainmap/index.db").is_file());
    }

    #[test]
    fn test_init_fails_if_exists() {
        let dir = TempDir::new().unwrap();
        Workspace::init(dir.path()).unwrap();
        let result = Workspace::init(dir.path());
        assert!(result.is_err());
    }

    #[test]
    fn test_open_and_validate() {
        let dir = TempDir::new().unwrap();
        Workspace::init(dir.path()).unwrap();

        let note_content = r#"---
id: "550e8400-e29b-41d4-a716-446655440000"
title: "Test Note"
type: concept
created: 2025-01-15
modified: 2025-01-15
links:
  - target: missing.md
    type: related-to
---
Some content here.
"#;
        std::fs::write(dir.path().join("test.md"), note_content).unwrap();

        let ws = Workspace::open(dir.path()).unwrap();
        assert_eq!(ws.notes.len(), 1);

        let issues = ws.validate();
        let errors: Vec<_> = issues
            .iter()
            .filter(|i| i.severity == Severity::Error)
            .collect();
        assert!(!errors.is_empty());
    }

    #[test]
    fn test_open_or_init_creates_and_opens() {
        let dir = TempDir::new().unwrap();
        let ws = Workspace::open_or_init(dir.path()).unwrap();
        assert!(dir.path().join(".brainmap").is_dir());
        assert_eq!(ws.notes.len(), 0);
        assert_eq!(ws.root, dir.path());
    }

    #[test]
    fn test_open_or_init_opens_existing() {
        let dir = TempDir::new().unwrap();
        Workspace::init(dir.path()).unwrap();

        let note_content = r#"---
id: "550e8400-e29b-41d4-a716-446655440001"
title: "Existing Note"
type: concept
created: 2025-01-15
modified: 2025-01-15
---
Body.
"#;
        std::fs::write(dir.path().join("note.md"), note_content).unwrap();

        let ws = Workspace::open_or_init(dir.path()).unwrap();
        assert_eq!(ws.notes.len(), 1);
    }

    #[test]
    fn test_open_or_init_rejects_file_path() {
        let dir = TempDir::new().unwrap();
        let file = dir.path().join("somefile.txt");
        std::fs::write(&file, "hello").unwrap();

        let result = Workspace::open_or_init(&file);
        assert!(result.is_err());
    }

    #[test]
    fn test_open_or_init_does_not_walk_up() {
        let parent = TempDir::new().unwrap();
        Workspace::init(parent.path()).unwrap();

        let child = parent.path().join("subdir");
        std::fs::create_dir_all(&child).unwrap();

        let ws = Workspace::open_or_init(&child).unwrap();
        // Should open from child, not walk up to parent
        assert_eq!(ws.root, child);
        assert!(child.join(".brainmap").is_dir());
    }

    #[test]
    fn test_create_note_creates_folder_nodes() {
        let dir = TempDir::new().unwrap();
        let mut ws = Workspace::open_or_init(dir.path()).unwrap();

        ws.create_note(
            "Sub/note.md",
            "Test Note",
            "concept",
            vec![],
            None,
            None,
            None,
            HashMap::new(),
            "body".to_string(),
        )
        .unwrap();

        let folder = ws.graph.get_node(&RelativePath::new("Sub"));
        assert!(
            folder.is_some(),
            "folder node should exist after create_note"
        );
        assert!(folder.unwrap().is_folder());

        // Verify contains edge
        let edges: Vec<_> = ws
            .graph
            .edges_for(&RelativePath::new("Sub"), &Direction::Outgoing)
            .into_iter()
            .filter(|e| e.rel == "contains")
            .collect();
        assert_eq!(edges.len(), 1);
        assert_eq!(edges[0].target.as_str(), "Sub/note.md");
    }

    #[test]
    fn test_delete_note_prunes_empty_folder_nodes() {
        let dir = TempDir::new().unwrap();
        let mut ws = Workspace::open_or_init(dir.path()).unwrap();

        ws.create_note(
            "Folder/only-note.md",
            "Only Note",
            "concept",
            vec![],
            None,
            None,
            None,
            HashMap::new(),
            "body".to_string(),
        )
        .unwrap();

        assert!(ws.graph.get_node(&RelativePath::new("Folder")).is_some());

        ws.delete_note("Folder/only-note.md", true).unwrap();

        assert!(
            ws.graph.get_node(&RelativePath::new("Folder")).is_none(),
            "empty folder node should be pruned after deleting the last note"
        );
    }

    #[test]
    fn test_convert_plain_md_to_note() {
        let dir = TempDir::new().unwrap();
        let mut ws = Workspace::open_or_init(dir.path()).unwrap();

        // Write a plain .md file (no frontmatter)
        std::fs::write(
            dir.path().join("my-research.md"),
            "Some plain content here.\n",
        )
        .unwrap();

        let diff = ws.convert_to_note("my-research.md", None).unwrap();
        assert!(!diff.added_nodes.is_empty(), "should add node to graph");

        // Verify it's now a note
        let note = ws.read_note("my-research.md").unwrap();
        assert_eq!(note.frontmatter.title, "my research");
        assert_eq!(note.frontmatter.note_type, "concept");
        assert!(note.body.contains("Some plain content here."));

        // Verify it's in the graph
        let rp = RelativePath::new("my-research.md");
        let nd = ws.graph.get_node(&rp).unwrap();
        assert_eq!(nd.title, "my research");
    }

    #[test]
    fn test_convert_with_inline_links() {
        let dir = TempDir::new().unwrap();
        let mut ws = Workspace::open_or_init(dir.path()).unwrap();

        std::fs::write(
            dir.path().join("linked.md"),
            "See [other](other.md) for details.\n",
        )
        .unwrap();

        let diff = ws.convert_to_note("linked.md", None).unwrap();
        // Should have mentioned-in edge from inline link
        let rp = RelativePath::new("linked.md");
        let edges = ws.graph.edges_for(&rp, &Direction::Both);
        let inline_edges: Vec<_> = edges.iter().filter(|e| e.rel == "mentioned-in").collect();
        assert_eq!(inline_edges.len(), 1);
        assert!(!diff.added_edges.is_empty());
    }

    #[test]
    fn test_convert_already_a_note_errors() {
        let dir = TempDir::new().unwrap();
        let mut ws = Workspace::open_or_init(dir.path()).unwrap();

        ws.create_note(
            "existing.md",
            "Existing",
            "concept",
            vec![],
            None,
            None,
            None,
            HashMap::new(),
            String::new(),
        )
        .unwrap();

        let result = ws.convert_to_note("existing.md", None);
        assert!(result.is_err());
        assert!(result.unwrap_err().to_string().contains("existing.md"));
    }

    #[test]
    fn test_convert_non_md_errors() {
        let dir = TempDir::new().unwrap();
        let mut ws = Workspace::open_or_init(dir.path()).unwrap();

        std::fs::write(dir.path().join("file.txt"), "text content").unwrap();

        let result = ws.convert_to_note("file.txt", None);
        assert!(result.is_err());
    }

    #[test]
    fn test_convert_missing_file_errors() {
        let dir = TempDir::new().unwrap();
        let mut ws = Workspace::open_or_init(dir.path()).unwrap();

        let result = ws.convert_to_note("nonexistent.md", None);
        assert!(result.is_err());
    }

    #[test]
    fn test_convert_with_custom_note_type() {
        let dir = TempDir::new().unwrap();
        let mut ws = Workspace::open_or_init(dir.path()).unwrap();

        std::fs::write(dir.path().join("person.md"), "A person bio.\n").unwrap();

        ws.convert_to_note("person.md", Some("person")).unwrap();
        let note = ws.read_note("person.md").unwrap();
        assert_eq!(note.frontmatter.note_type, "person");
    }

    #[test]
    fn test_convert_file_with_frontmatter_delimiters_errors() {
        let dir = TempDir::new().unwrap();
        let mut ws = Workspace::open_or_init(dir.path()).unwrap();

        // File with existing frontmatter-like content that wasn't parsed as a note
        std::fs::write(dir.path().join("bad.md"), "---\ntitle: broken\n---\nbody\n").unwrap();

        let result = ws.convert_to_note("bad.md", None);
        assert!(result.is_err());
        assert!(result.unwrap_err().to_string().contains("frontmatter"));
    }

    // ── Symlink handling ──────────────────────────────────────────────────

    fn default_ignore() -> DirIgnore {
        WorkspaceConfig::new("t").dir_ignore()
    }

    /// Helper: a minimal valid note frontmatter as a string.
    fn sample_note(id: &str, title: &str) -> String {
        format!(
            r#"---
id: "{id}"
title: "{title}"
type: concept
created: 2025-01-15
modified: 2025-01-15
---
Body.
"#
        )
    }

    #[test]
    fn detach_note_removes_from_index_but_not_disk() {
        let dir = TempDir::new().unwrap();
        Workspace::open_or_init(dir.path()).unwrap();

        let note_path = dir.path().join("foo.md");
        std::fs::write(
            &note_path,
            sample_note("550e8400-e29b-41d4-a716-446655440010", "Foo"),
        )
        .unwrap();

        // Re-open so the note is indexed.
        let mut ws = Workspace::open(dir.path()).unwrap();
        assert!(ws.notes.contains_key(&RelativePath::new("foo.md")));

        ws.detach_note("foo.md").unwrap();

        assert!(!ws.notes.contains_key(&RelativePath::new("foo.md")));
        assert!(
            note_path.exists(),
            "detach_note must NOT remove the file from disk"
        );
        // Re-detach is an error (already gone).
        assert!(ws.detach_note("foo.md").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn scan_md_files_dedupes_via_canonical_path() {
        // Layout:
        //   workspace/Concepts/foo.md
        //   workspace/Linked-Concepts -> Concepts/   (in-workspace symlink alias)
        // Expected: scan_md_files yields exactly one canonical entry for foo.md.
        let dir = TempDir::new().unwrap();
        let concepts = dir.path().join("Concepts");
        std::fs::create_dir(&concepts).unwrap();
        std::fs::write(
            concepts.join("foo.md"),
            sample_note("550e8400-e29b-41d4-a716-446655440011", "Foo"),
        )
        .unwrap();

        // Relative symlink so it survives if the temp dir is moved (it isn't, but cheap).
        std::os::unix::fs::symlink("Concepts", dir.path().join("Linked-Concepts")).unwrap();

        let entries = scan_md_files(dir.path(), &default_ignore()).files;
        let md_only: Vec<_> = entries
            .iter()
            .filter(|p| p.extension().is_some_and(|e| e == "md"))
            .collect();
        assert_eq!(
            md_only.len(),
            1,
            "expected exactly one entry, got {:?}",
            md_only
        );
    }

    #[cfg(unix)]
    #[test]
    fn scan_md_files_skips_broken_symlinks() {
        let dir = TempDir::new().unwrap();
        // Symlink to a target that does not exist.
        std::os::unix::fs::symlink("does-not-exist.md", dir.path().join("dangling.md")).unwrap();

        let entries = scan_md_files(dir.path(), &default_ignore()).files;
        let md_only: Vec<_> = entries
            .iter()
            .filter(|p| p.extension().is_some_and(|e| e == "md"))
            .collect();
        assert_eq!(
            md_only.len(),
            0,
            "broken symlinks must be skipped, got {:?}",
            md_only
        );
    }

    #[cfg(unix)]
    #[test]
    fn scan_md_files_breaks_symlink_cycles() {
        // Layout:
        //   workspace/loop -> .   (symlink to the workspace root itself)
        //   workspace/foo.md
        // WalkDir's follow_links=true tracks visited inodes and breaks the cycle.
        let dir = TempDir::new().unwrap();
        std::fs::write(
            dir.path().join("foo.md"),
            sample_note("550e8400-e29b-41d4-a716-446655440012", "Foo"),
        )
        .unwrap();
        std::os::unix::fs::symlink(".", dir.path().join("loop")).unwrap();

        // If cycle detection were broken, this would never terminate.
        let entries = scan_md_files(dir.path(), &default_ignore()).files;
        let md_only: Vec<_> = entries
            .iter()
            .filter(|p| p.extension().is_some_and(|e| e == "md"))
            .collect();
        // Expect exactly one — the canonical foo.md.
        assert_eq!(
            md_only.len(),
            1,
            "expected one md entry after cycle dedup, got {:?}",
            md_only
        );
    }

    #[cfg(unix)]
    #[test]
    fn scan_md_files_indexes_notes_inside_external_symlink() {
        // Mirrors the user's actual case: a symlink in the workspace points to
        // content OUTSIDE the workspace. Notes there should be indexed under
        // the in-workspace symlinked path.
        let outer = TempDir::new().unwrap();
        let workspace = outer.path().join("workspace");
        let external = outer.path().join("external");
        std::fs::create_dir(&workspace).unwrap();
        std::fs::create_dir(&external).unwrap();
        std::fs::write(
            external.join("ext.md"),
            sample_note("550e8400-e29b-41d4-a716-446655440013", "Ext"),
        )
        .unwrap();

        // Absolute target — outside the workspace.
        std::os::unix::fs::symlink(&external, workspace.join("Linked")).unwrap();

        let entries = scan_md_files(&workspace, &default_ignore()).files;
        // The single canonical hit should map to the external file via the workspace path.
        assert_eq!(entries.len(), 1);
        // Whatever path was returned must canonicalize back to the external file.
        let canonical = std::fs::canonicalize(&entries[0]).unwrap();
        assert_eq!(
            canonical,
            std::fs::canonicalize(external.join("ext.md")).unwrap()
        );
    }

    // ── Ignored directories ───────────────────────────────────────────────

    fn write_sample_note(root: &Path, rel: &str, id_suffix: u32) {
        let path = root.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        let id = format!("550e8400-e29b-41d4-a716-4466554{id_suffix:05}");
        std::fs::write(path, sample_note(&id, rel)).unwrap();
    }

    fn scanned_rel_paths(root: &Path, ignore: &DirIgnore) -> Vec<String> {
        let mut rels: Vec<String> = scan_md_files(root, ignore)
            .files
            .iter()
            .map(|p| p.strip_prefix(root).unwrap().to_string_lossy().into_owned())
            .collect();
        rels.sort();
        rels
    }

    fn append_config_list(root: &Path, key: &str, entries: &[&str]) {
        let config_path = root.join(".brainmap/config.yaml");
        let mut yaml = std::fs::read_to_string(&config_path).unwrap();
        yaml.push_str(&format!("{key}:\n"));
        for e in entries {
            yaml.push_str(&format!("- '{e}'\n"));
        }
        std::fs::write(config_path, yaml).unwrap();
    }

    #[test]
    fn scan_md_files_skips_ignored_directories_at_any_depth() {
        let dir = TempDir::new().unwrap();
        write_sample_note(dir.path(), "keep.md", 1);
        write_sample_note(dir.path(), "node_modules/pkg/README.md", 2);
        write_sample_note(dir.path(), "proj/sub/node_modules/x.md", 3);
        write_sample_note(dir.path(), "proj/sub/kept.md", 4);

        let rels = scanned_rel_paths(dir.path(), &default_ignore());

        assert_eq!(rels, vec!["keep.md", "proj/sub/kept.md"]);
    }

    #[test]
    fn scan_md_files_keeps_a_file_named_like_an_ignored_directory() {
        let dir = TempDir::new().unwrap();
        let ignore = DirIgnore::from_config(&["venv.md".to_string()], &[]);
        write_sample_note(dir.path(), "venv.md", 1);

        let rels = scanned_rel_paths(dir.path(), &ignore);

        assert_eq!(rels, vec!["venv.md"]);
    }

    #[cfg(unix)]
    #[test]
    fn scan_md_files_skips_a_symlinked_directory_with_an_ignored_name() {
        let outer = TempDir::new().unwrap();
        let workspace = outer.path().join("ws");
        let external = outer.path().join("ext");
        std::fs::create_dir(&workspace).unwrap();
        write_sample_note(&external, "inside.md", 1);
        std::os::unix::fs::symlink(&external, workspace.join("node_modules")).unwrap();
        std::os::unix::fs::symlink(&external, workspace.join("linked")).unwrap();

        let rels = scanned_rel_paths(&workspace, &default_ignore());

        assert_eq!(rels, vec!["linked/inside.md"]);
    }

    #[test]
    fn scan_md_files_does_not_ignore_a_root_with_an_ignored_name() {
        let outer = TempDir::new().unwrap();
        let root = outer.path().join("node_modules");
        write_sample_note(&root, "a.md", 1);

        let rels = scanned_rel_paths(&root, &default_ignore());

        assert_eq!(rels, vec!["a.md"]);
    }

    #[test]
    fn open_leaves_notes_in_ignored_directories_out_of_the_graph() {
        let dir = TempDir::new().unwrap();
        Workspace::open_or_init(dir.path()).unwrap();
        write_sample_note(dir.path(), "kept/a.md", 1);
        write_sample_note(dir.path(), "node_modules/pkg/b.md", 2);
        write_sample_note(dir.path(), "build-out/c.md", 3);
        append_config_list(dir.path(), "ignore_dirs", &["build-out"]);

        let ws = Workspace::open(dir.path()).unwrap();

        let mut paths: Vec<&str> = ws.notes.keys().map(|p| p.as_str()).collect();
        paths.sort();
        assert_eq!(paths, vec!["kept/a.md"]);
        assert!(ws
            .graph
            .get_node(&RelativePath::new("node_modules"))
            .is_none());
        assert!(ws.graph.get_node(&RelativePath::new("kept")).is_some());
    }

    #[test]
    fn open_honors_unignore_dirs() {
        let dir = TempDir::new().unwrap();
        Workspace::open_or_init(dir.path()).unwrap();
        write_sample_note(dir.path(), "node_modules/pkg/b.md", 2);
        append_config_list(dir.path(), "unignore_dirs", &["node_modules"]);

        let ws = Workspace::open(dir.path()).unwrap();

        assert!(ws
            .notes
            .contains_key(&RelativePath::new("node_modules/pkg/b.md")));
    }

    fn create_plain_note(ws: &mut Workspace, rel: &str) -> Result<RelativePath> {
        ws.create_note(
            rel,
            "T",
            "concept",
            vec![],
            None,
            None,
            None,
            HashMap::new(),
            String::new(),
        )
    }

    #[test]
    fn create_note_inside_an_ignored_directory_is_rejected() {
        let dir = TempDir::new().unwrap();
        let mut ws = Workspace::open_or_init(dir.path()).unwrap();

        let err = create_plain_note(&mut ws, "node_modules/x.md").unwrap_err();

        assert_eq!(err.error_code(), "INVALID_ARGUMENT");
        assert!(!dir.path().join("node_modules").exists());
        assert!(ws.notes.is_empty());
    }

    #[test]
    fn create_note_named_like_an_ignored_directory_is_allowed() {
        let dir = TempDir::new().unwrap();
        let mut ws = Workspace::open_or_init(dir.path()).unwrap();

        create_plain_note(&mut ws, "notes/venv").unwrap();

        assert!(dir.path().join("notes/venv").is_file());
    }

    #[test]
    fn move_note_into_an_ignored_directory_is_rejected() {
        let dir = TempDir::new().unwrap();
        let mut ws = Workspace::open_or_init(dir.path()).unwrap();
        create_plain_note(&mut ws, "a.md").unwrap();

        let err = ws.move_note("a.md", ".venv/a.md").unwrap_err();

        assert_eq!(err.error_code(), "INVALID_ARGUMENT");
        assert!(dir.path().join("a.md").is_file());
        assert!(ws.notes.contains_key(&RelativePath::new("a.md")));
    }

    #[test]
    fn move_folder_to_an_ignored_name_is_rejected() {
        let dir = TempDir::new().unwrap();
        let mut ws = Workspace::open_or_init(dir.path()).unwrap();
        create_plain_note(&mut ws, "topic/a.md").unwrap();

        let err = ws.move_folder("topic", "archive/node_modules").unwrap_err();

        assert_eq!(err.error_code(), "INVALID_ARGUMENT");
        assert!(dir.path().join("topic/a.md").is_file());
        assert!(!dir.path().join("archive").exists());
    }

    #[test]
    fn add_file_inside_an_ignored_directory_is_rejected() {
        let dir = TempDir::new().unwrap();
        let mut ws = Workspace::open_or_init(dir.path()).unwrap();
        write_sample_note(dir.path(), "node_modules/x.md", 1);

        let err = ws.add_file("node_modules/x.md").unwrap_err();

        assert_eq!(err.error_code(), "INVALID_ARGUMENT");
        assert!(ws.notes.is_empty());
    }

    #[test]
    fn convert_to_note_inside_an_ignored_directory_leaves_the_file_untouched() {
        let dir = TempDir::new().unwrap();
        let mut ws = Workspace::open_or_init(dir.path()).unwrap();
        let plain = dir.path().join("venv/plain.md");
        std::fs::create_dir_all(plain.parent().unwrap()).unwrap();
        std::fs::write(&plain, "just text\n").unwrap();

        let err = ws.convert_to_note("venv/plain.md", None).unwrap_err();

        assert_eq!(err.error_code(), "INVALID_ARGUMENT");
        assert_eq!(std::fs::read_to_string(&plain).unwrap(), "just text\n");
        assert!(ws.notes.is_empty());
    }

    #[test]
    fn is_ignored_path_ignores_the_ancestors_of_the_root() {
        let outer = TempDir::new().unwrap();
        let root = outer.path().join("node_modules/ws");
        std::fs::create_dir_all(&root).unwrap();
        let ws = Workspace::open_or_init(&root).unwrap();
        let absolute_note = ws.root.join("notes/a.md");

        assert!(!ws.is_ignored_path(&absolute_note.to_string_lossy(), false));
        assert!(!ws.is_ignored_path("notes/a.md", false));
        assert!(ws.is_ignored_path("notes/node_modules/a.md", false));
    }

    #[test]
    fn open_recovers_from_a_corrupt_index_file() {
        let dir = TempDir::new().unwrap();
        Workspace::open_or_init(dir.path()).unwrap();
        write_sample_note(dir.path(), "a.md", 1);
        std::fs::write(dir.path().join(".brainmap/index.db"), vec![0xAB_u8; 8192]).unwrap();

        let ws = Workspace::open(dir.path()).unwrap();

        let hits = ws
            .index
            .search("Body", &crate::index::SearchFilters::default())
            .unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].path, "a.md");
    }
}
