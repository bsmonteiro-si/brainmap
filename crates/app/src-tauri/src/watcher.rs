use std::path::{Path, PathBuf};
use std::time::Duration;

use notify_debouncer_mini::{new_debouncer, notify::RecursiveMode, DebouncedEventKind};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::mpsc;
use tracing::{debug, error, warn};

use brainmap_core::config::DirIgnore;
use brainmap_core::load::file_exists;
use brainmap_core::model::{Edge, EdgeKind, NodeData, RelativePath};

use crate::dto::ReadFailureDto;
use crate::handlers;
use crate::state::AppState;

/// Payload emitted to the frontend when the graph topology changes.
#[derive(Serialize, Clone)]
pub(crate) struct TopologyChangedPayload {
    #[serde(rename = "type")]
    event_type: &'static str,
    /// Canonicalized root path identifying which workspace this event belongs to.
    workspace_root: String,
    added_nodes: Vec<NodeDtoPayload>,
    removed_nodes: Vec<String>,
    added_edges: Vec<EdgeDtoPayload>,
    removed_edges: Vec<EdgeDtoPayload>,
}

#[derive(Serialize, Clone)]
pub(crate) struct NodeDtoPayload {
    pub path: String,
    pub title: String,
    pub note_type: String,
    pub tags: Vec<String>,
    pub summary: Option<String>,
    pub modified: Option<String>,
}

#[derive(Serialize, Clone)]
pub(crate) struct EdgeDtoPayload {
    pub source: String,
    pub target: String,
    pub rel: String,
    pub kind: String,
}

/// Emit a topology-changed event to the frontend.
/// Used by both the file watcher and Tauri command handlers.
pub(crate) fn emit_topology_event(
    app: &AppHandle,
    workspace_root: &str,
    added_nodes: Vec<NodeDtoPayload>,
    removed_nodes: Vec<String>,
    added_edges: Vec<EdgeDtoPayload>,
    removed_edges: Vec<EdgeDtoPayload>,
) {
    let payload = TopologyChangedPayload {
        event_type: "topology-changed",
        workspace_root: workspace_root.to_string(),
        added_nodes,
        removed_nodes,
        added_edges,
        removed_edges,
    };
    if let Err(e) = app.emit("brainmap://workspace-event", payload) {
        error!(error = %e, root = %workspace_root, "failed to emit topology event");
    }
}

/// Emit a node-updated event to the frontend when a single node is modified.
/// Used by the file watcher when an existing .md file changes on disk.
pub(crate) fn emit_node_updated_event(
    app: &AppHandle,
    workspace_root: &str,
    path: &str,
    node: NodeDtoPayload,
) {
    #[derive(Serialize, Clone)]
    struct NodeUpdatedPayload {
        #[serde(rename = "type")]
        event_type: &'static str,
        workspace_root: String,
        path: String,
        node: NodeDtoPayload,
    }
    let payload = NodeUpdatedPayload {
        event_type: "node-updated",
        workspace_root: workspace_root.to_string(),
        path: path.to_string(),
        node,
    };
    if let Err(e) = app.emit("brainmap://workspace-event", payload) {
        error!(error = %e, root = %workspace_root, "failed to emit node-updated event");
    }
}

/// Emit a files-changed event for non-BrainMap file additions/removals.
pub(crate) fn emit_files_changed_event(
    app: &AppHandle,
    workspace_root: &str,
    added_files: Vec<String>,
    removed_files: Vec<String>,
) {
    #[derive(Serialize, Clone)]
    struct FilesChangedPayload {
        #[serde(rename = "type")]
        event_type: &'static str,
        workspace_root: String,
        added_files: Vec<String>,
        removed_files: Vec<String>,
    }
    let payload = FilesChangedPayload {
        event_type: "files-changed",
        workspace_root: workspace_root.to_string(),
        added_files,
        removed_files,
    };
    if let Err(e) = app.emit("brainmap://workspace-event", payload) {
        error!(error = %e, root = %workspace_root, "failed to emit files-changed event");
    }
}

/// Emit the full list of files that could not be read, after it changed.
fn emit_read_failures_event(
    app: &AppHandle,
    workspace_root: &str,
    read_failures: Vec<ReadFailureDto>,
) {
    #[derive(Serialize, Clone)]
    struct ReadFailuresChangedPayload {
        #[serde(rename = "type")]
        event_type: &'static str,
        workspace_root: String,
        read_failures: Vec<ReadFailureDto>,
    }
    let payload = ReadFailuresChangedPayload {
        event_type: "read-failures-changed",
        workspace_root: workspace_root.to_string(),
        read_failures,
    };
    if let Err(e) = app.emit("brainmap://workspace-event", payload) {
        error!(error = %e, root = %workspace_root, "failed to emit read-failures-changed event");
    }
}

/// Convert a `NodeData` to a `NodeDtoPayload`.
pub(crate) fn node_to_payload(n: &NodeData) -> NodeDtoPayload {
    NodeDtoPayload {
        path: n.path.as_str().to_string(),
        title: n.title.clone(),
        note_type: n.note_type.clone(),
        tags: n.tags.clone(),
        summary: n.summary.clone(),
        modified: n.modified.map(|d| d.to_string()),
    }
}

/// Convert an `Edge` to an `EdgeDtoPayload`.
pub(crate) fn edge_to_payload(e: &Edge) -> EdgeDtoPayload {
    EdgeDtoPayload {
        source: e.source.as_str().to_string(),
        target: e.target.as_str().to_string(),
        rel: e.rel.clone(),
        kind: match e.kind {
            EdgeKind::Explicit => "Explicit".to_string(),
            EdgeKind::Implicit => "Implicit".to_string(),
            EdgeKind::Inline => "Inline".to_string(),
        },
    }
}

/// Represents whether a watched file is a BrainMap note (.md) or a plain file.
enum WatchedFile {
    Markdown(PathBuf),
    /// The non-markdown paths of one debouncer callback (the debouncer reports
    /// each path once). Sent as one unit so the frontend gets one
    /// `files-changed` event per burst.
    PlainBatch(Vec<PathBuf>),
}

/// Start watching `workspace_root` recursively. Debounces events by 1 second.
/// `.md` file events trigger topology updates; other file events trigger files-changed updates.
///
/// `canonical_root` is the HashMap key used to access the correct slot.
/// `workspace_root` is the actual filesystem path to watch.
///
/// Returns the `Debouncer` handle — the caller must keep it alive.
/// Dropping the handle stops all watching.
pub fn start_watcher(
    app_handle: AppHandle,
    canonical_root: String,
    workspace_root: &Path,
    ignore: &DirIgnore,
) -> notify_debouncer_mini::Debouncer<notify::RecommendedWatcher> {
    let (tx, mut rx) = mpsc::unbounded_channel::<WatchedFile>();

    // FSEvents (macOS) and inotify (Linux) do not fire events for changes
    // inside symlinked targets when only the link's parent is watched. To
    // mirror IntelliJ-style symlink behavior we register an additional
    // recursive watch on each out-of-workspace symlink target and rewrite
    // event paths back to the in-workspace link prefix before processing.
    //
    // The map is sorted longest-prefix-first so nested symlinks rewrite to
    // the deepest matching link.
    let canonical_workspace_root =
        std::fs::canonicalize(workspace_root).unwrap_or_else(|_| workspace_root.to_path_buf());
    // Opt-out: when watching symlinked targets is undesirable (e.g., the user
    // has a OneDrive symlink whose target is a hydrate-on-demand placeholder
    // that stalls FSEvents registration), set BRAINMAP_DISABLE_SYMLINK_WATCH=1.
    // The file tree and graph still follow symlinks; only live updates inside
    // the target are disabled.
    let disable_symlink_watch = std::env::var("BRAINMAP_DISABLE_SYMLINK_WATCH")
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false);
    let link_map = std::sync::Arc::new(if disable_symlink_watch {
        tracing::info!(
            root = %workspace_root.display(),
            "watcher: symlink-target watching disabled via BRAINMAP_DISABLE_SYMLINK_WATCH"
        );
        Vec::new()
    } else {
        build_symlink_rewrite_map(workspace_root, &canonical_workspace_root, ignore)
    });
    let link_map_for_closure = link_map.clone();

    let mut debouncer = new_debouncer(Duration::from_secs(1), move |result: Result<Vec<notify_debouncer_mini::DebouncedEvent>, _>| {
        if let Ok(events) = result {
            let mut plain_batch: Vec<PathBuf> = Vec::new();
            for event in events {
                if event.kind != DebouncedEventKind::Any {
                    continue;
                }
                // Rewrite paths under a symlinked target back to the in-workspace link prefix.
                let rewritten_path = rewrite_event_path(&event.path, &link_map_for_closure)
                    .unwrap_or_else(|| event.path.clone());
                // Skip hidden files/directories (e.g., .brainmap/, .git/)
                let path_str = rewritten_path.to_string_lossy();
                if path_str.contains("/.") || path_str.contains("\\.") {
                    continue;
                }
                if rewritten_path.extension().and_then(|e| e.to_str()) == Some("md") {
                    debug!(path = %rewritten_path.display(), "watcher: md file event");
                    let _ = tx.send(WatchedFile::Markdown(rewritten_path));
                } else if rewritten_path.is_file() || !rewritten_path.exists() {
                    // File exists → added/modified; doesn't exist → may be removed
                    debug!(path = %rewritten_path.display(), "watcher: plain file event");
                    plain_batch.push(rewritten_path);
                } else {
                    debug!(path = %rewritten_path.display(), is_file = rewritten_path.is_file(), exists = rewritten_path.exists(), "watcher: skipped non-file event");
                }
            }
            if !plain_batch.is_empty() {
                let _ = tx.send(WatchedFile::PlainBatch(plain_batch));
            }
        }
    })
    .expect("failed to create file watcher");

    debouncer
        .watcher()
        .watch(workspace_root, RecursiveMode::Recursive)
        .expect("failed to watch workspace root");

    // Add a recursive watch on each canonical target outside the workspace.
    for (canonical_target, link_path) in link_map.iter() {
        // notify::watch() is synchronous and on macOS/Linux walks the entire
        // subtree to install kqueue/inotify watches. On a hydrate-on-demand
        // filesystem (OneDrive, Dropbox placeholders) this can stall for
        // seconds. Log before each call so a hung startup is observable;
        // BRAINMAP_DISABLE_SYMLINK_WATCH=1 skips this loop entirely.
        tracing::info!(
            target = %canonical_target.display(),
            via = %link_path.display(),
            "watcher: registering symlink-target watch (may block on slow filesystems)"
        );
        match debouncer
            .watcher()
            .watch(canonical_target, RecursiveMode::Recursive)
        {
            Ok(()) => debug!(
                target = %canonical_target.display(),
                via = %link_path.display(),
                "watcher: registered symlink-target watch"
            ),
            Err(e) => warn!(
                target = %canonical_target.display(),
                via = %link_path.display(),
                error = %e,
                "watcher: failed to watch symlink target"
            ),
        }
    }

    // Capture owned canonical_root for the async task.
    let root_key = canonical_root;
    tokio::spawn(async move {
        while let Some(watched) = rx.recv().await {
            match watched {
                WatchedFile::Markdown(path) => {
                    process_md_change(&app_handle, &root_key, path).await;
                }
                WatchedFile::PlainBatch(paths) => {
                    process_plain_changes(&app_handle, &root_key, paths);
                }
            }
        }
    });

    debouncer
}

/// Process a markdown (.md) file change event for a specific workspace slot.
async fn process_md_change(app: &AppHandle, root_key: &str, path: PathBuf) {
    let state = app.state::<AppState>();

    // Root (for path stripping) and ignore list come from the slot on every
    // event: `refresh_workspace` replaces the slot's workspace and config
    // without restarting this watcher.
    let (workspace_root, ignore) = match slot_root_and_ignore(&state, root_key) {
        Some(pair) => pair,
        None => return, // Slot was removed (workspace closed)
    };

    let rel = match path.strip_prefix(&workspace_root) {
        Ok(rel) => rel,
        Err(_) => return,
    };

    // Expected writes are scoped per slot. Consumed before the ignore check, so
    // a registration for a path inside an ignored directory does not stay behind.
    if state.consume_expected_write(root_key, &path) {
        return;
    }
    if ignore.has_ignored_ancestor(rel) {
        return;
    }
    let rel_path = RelativePath::new(&rel.to_string_lossy().replace('\\', "/"));
    let rel_path_str = rel_path.as_str().to_string();

    // A check that fails is not a removal: the cloud provider may not answer.
    let path_exists = file_exists(&path).unwrap_or(true);
    let (path_is_known, failures_before) = state
        .with_slot(root_key, |slot| {
            let ws = &slot.workspace;
            Ok((
                ws.notes.contains_key(&rel_path),
                handlers::read_failures(ws),
            ))
        })
        .unwrap_or_default();

    let diff_result = if path_exists && path_is_known {
        state.with_slot_mut(root_key, |slot| {
            slot.workspace
                .reload_file(&rel_path_str)
                .map_err(|e| e.to_string())
        })
    } else if path_exists {
        state.with_slot_mut(root_key, |slot| {
            slot.workspace
                .add_file(&rel_path_str)
                .map_err(|e| e.to_string())
        })
    } else {
        state.with_slot_mut(root_key, |slot| {
            slot.workspace
                .remove_file(&rel_path_str)
                .map_err(|e| e.to_string())
        })
    };

    let failures = state
        .with_slot(root_key, |slot| {
            Ok(handlers::read_failures(&slot.workspace))
        })
        .unwrap_or_default();
    if failures != failures_before {
        emit_read_failures_event(app, root_key, failures);
    }

    let diff = match diff_result {
        Ok(d) => d,
        Err(e) => {
            warn!(path = %rel_path_str, root = %root_key, error = %e, "watcher: error processing md file change");
            return;
        }
    };

    emit_topology_event(
        app,
        root_key,
        diff.added_nodes.iter().map(node_to_payload).collect(),
        diff.removed_nodes
            .iter()
            .map(|p| p.as_str().to_string())
            .collect(),
        diff.added_edges.iter().map(edge_to_payload).collect(),
        diff.removed_edges.iter().map(edge_to_payload).collect(),
    );

    // For modifications (not adds/removes), reload_file returns empty added_nodes.
    // Emit a separate node-updated event so the frontend graph updates node metadata
    // (title, type, tags) and the editor gets notified via markExternalChange().
    if path_exists && path_is_known {
        let updated_node = state
            .with_slot(root_key, |slot| {
                let rp = RelativePath::new(&rel_path_str);
                Ok(slot.workspace.graph.get_node(&rp).map(node_to_payload))
            })
            .ok()
            .flatten();
        if let Some(node) = updated_node {
            emit_node_updated_event(app, root_key, &rel_path_str, node);
        }
    }
}

fn slot_root_and_ignore(state: &AppState, root_key: &str) -> Option<(PathBuf, DirIgnore)> {
    state
        .with_slot(root_key, |slot| {
            Ok((
                slot.workspace.root.clone(),
                slot.workspace.config.dir_ignore(),
            ))
        })
        .ok()
}

/// Process the non-markdown changes of one debouncer callback and emit at most
/// one `files-changed` event for all of them.
fn process_plain_changes(app: &AppHandle, root_key: &str, paths: Vec<PathBuf>) {
    let state = app.state::<AppState>();
    let (workspace_root, ignore) = match slot_root_and_ignore(&state, root_key) {
        Some(pair) => pair,
        None => return,
    };

    // No slot lock is held here: `exists()` can be slow on cloud-backed paths.
    // Expected writes are scoped per slot and consumed under a short lock each.
    let (added, removed) = partition_plain_changes(&workspace_root, &ignore, paths, |path| {
        state.consume_expected_write(root_key, path)
    });

    if added.is_empty() && removed.is_empty() {
        return;
    }
    debug!(root = %root_key, added = added.len(), removed = removed.len(), "watcher: emitting files-changed");
    emit_files_changed_event(app, root_key, added, removed);
}

/// Split changed paths into workspace-relative `(added_or_modified, removed)`.
/// Paths outside `workspace_root`, inside an ignored directory, or matching an
/// expected write are dropped.
fn partition_plain_changes(
    workspace_root: &Path,
    ignore: &DirIgnore,
    paths: Vec<PathBuf>,
    mut is_expected_write: impl FnMut(&Path) -> bool,
) -> (Vec<String>, Vec<String>) {
    let mut added = Vec::new();
    let mut removed = Vec::new();
    for path in paths {
        let rel = match path.strip_prefix(workspace_root) {
            Ok(rel) => rel,
            Err(_) => continue,
        };
        let rel_path = rel.to_string_lossy().replace('\\', "/");
        // Consumed before the ignore check, so a registration for a path inside
        // an ignored directory does not stay behind.
        if is_expected_write(&path) {
            debug!(path = %rel_path, "watcher: consumed expected write, skipping");
            continue;
        }
        if ignore.has_ignored_ancestor(rel) {
            continue;
        }
        if path.exists() {
            added.push(rel_path);
        } else {
            removed.push(rel_path);
        }
    }
    (added, removed)
}

/// Walk the workspace and return `(canonical_target, in_workspace_link_path)` pairs
/// for each symlinked directory whose canonical target is outside the canonical
/// workspace root. Sorted longest-prefix-first so nested symlinks rewrite to the
/// deepest matching link.
///
/// In-workspace symlinks (target is a path under the workspace root) are skipped:
/// the workspace's own recursive watch already covers them.
fn build_symlink_rewrite_map(
    workspace_root: &Path,
    canonical_workspace_root: &Path,
    ignore: &DirIgnore,
) -> Vec<(PathBuf, PathBuf)> {
    use crate::handlers::{walk_workspace, WorkspaceEntry};

    let mut entries = Vec::new();
    walk_workspace(workspace_root, workspace_root, ignore, &mut entries);

    let mut map: Vec<(PathBuf, PathBuf)> = Vec::new();
    for entry in entries {
        if let WorkspaceEntry::SymlinkDir(rel) = entry {
            let link_path = workspace_root.join(&rel);
            let canonical_target = match std::fs::canonicalize(&link_path) {
                Ok(c) => c,
                Err(e) => {
                    warn!(
                        link = %link_path.display(),
                        error = %e,
                        "watcher: skipping symlink (canonicalize failed)"
                    );
                    continue;
                }
            };
            // In-workspace alias: the existing recursive watch already covers it.
            if canonical_target.starts_with(canonical_workspace_root) {
                continue;
            }
            map.push((canonical_target, link_path));
        }
    }

    // Longest prefix first.
    map.sort_by(|a, b| b.0.components().count().cmp(&a.0.components().count()));
    map
}

/// If `event_path` is under any canonical target prefix, return the rewritten
/// path under the corresponding in-workspace link prefix. Returns `None` if
/// no rewrite applies.
fn rewrite_event_path(event_path: &Path, map: &[(PathBuf, PathBuf)]) -> Option<PathBuf> {
    for (canonical, link) in map {
        if let Ok(suffix) = event_path.strip_prefix(canonical) {
            return Some(link.join(suffix));
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rewrite_event_path_replaces_canonical_with_link() {
        let map = vec![(PathBuf::from("/external/target"), PathBuf::from("/ws/link"))];
        let event = Path::new("/external/target/sub/file.md");
        let rewritten = rewrite_event_path(event, &map).unwrap();
        assert_eq!(rewritten, PathBuf::from("/ws/link/sub/file.md"));
    }

    #[test]
    fn rewrite_event_path_returns_none_for_unmatched() {
        let map = vec![(PathBuf::from("/external/target"), PathBuf::from("/ws/link"))];
        let event = Path::new("/ws/note.md");
        assert!(rewrite_event_path(event, &map).is_none());
    }

    #[test]
    fn rewrite_event_path_picks_longest_prefix() {
        // Map should already be sorted longest-prefix-first by the build step.
        let map = vec![
            (
                PathBuf::from("/external/target/inner"),
                PathBuf::from("/ws/link/inner_link"),
            ),
            (PathBuf::from("/external/target"), PathBuf::from("/ws/link")),
        ];
        let event = Path::new("/external/target/inner/file.md");
        let rewritten = rewrite_event_path(event, &map).unwrap();
        // The deeper prefix wins.
        assert_eq!(rewritten, PathBuf::from("/ws/link/inner_link/file.md"));
    }

    #[cfg(unix)]
    #[test]
    fn build_symlink_rewrite_map_skips_in_workspace_symlinks() {
        let outer = tempfile::TempDir::new().unwrap();
        let workspace = outer.path().join("ws");
        let external = outer.path().join("ext");
        std::fs::create_dir(&workspace).unwrap();
        std::fs::create_dir(&external).unwrap();
        std::fs::create_dir(workspace.join("inner")).unwrap();
        // External symlink — should be in the map.
        std::os::unix::fs::symlink(&external, workspace.join("ext_link")).unwrap();
        // In-workspace symlink — should NOT be in the map.
        std::os::unix::fs::symlink("inner", workspace.join("inner_alias")).unwrap();

        let canonical_ws = std::fs::canonicalize(&workspace).unwrap();
        let map = build_symlink_rewrite_map(&workspace, &canonical_ws, &default_ignore());

        assert_eq!(map.len(), 1, "map: {:?}", map);
        assert_eq!(map[0].1, workspace.join("ext_link"));
    }

    fn default_ignore() -> DirIgnore {
        DirIgnore::from_config(&[], &[])
    }

    #[cfg(unix)]
    #[test]
    fn build_symlink_rewrite_map_skips_ignored_symlinks() {
        let outer = tempfile::TempDir::new().unwrap();
        let workspace = outer.path().join("ws");
        let external = outer.path().join("ext");
        let other_external = outer.path().join("ext2");
        std::fs::create_dir_all(workspace.join("proj/node_modules")).unwrap();
        std::fs::create_dir(&external).unwrap();
        std::fs::create_dir(&other_external).unwrap();
        // Symlink inside an ignored directory, and a symlink that is itself
        // named like one: neither gets a watch.
        std::os::unix::fs::symlink(&external, workspace.join("proj/node_modules/dep")).unwrap();
        std::os::unix::fs::symlink(&external, workspace.join("node_modules")).unwrap();
        std::os::unix::fs::symlink(&other_external, workspace.join("kept_link")).unwrap();

        let canonical_ws = std::fs::canonicalize(&workspace).unwrap();
        let map = build_symlink_rewrite_map(&workspace, &canonical_ws, &default_ignore());

        assert_eq!(map.len(), 1, "map: {:?}", map);
        assert_eq!(map[0].1, workspace.join("kept_link"));
    }

    #[test]
    fn partition_plain_changes_splits_existing_and_missing_paths() {
        let dir = tempfile::TempDir::new().unwrap();
        let root = dir.path();
        std::fs::create_dir(root.join("data")).unwrap();
        std::fs::write(root.join("data/run.log"), "x").unwrap();
        let paths = vec![root.join("data/run.log"), root.join("data/gone.csv")];

        let (added, removed) = partition_plain_changes(root, &default_ignore(), paths, |_| false);

        assert_eq!(added, vec!["data/run.log"]);
        assert_eq!(removed, vec!["data/gone.csv"]);
    }

    #[test]
    fn partition_plain_changes_drops_paths_inside_ignored_directories() {
        let dir = tempfile::TempDir::new().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(root.join("proj/node_modules/pkg")).unwrap();
        std::fs::write(root.join("proj/node_modules/pkg/index.js"), "x").unwrap();
        std::fs::write(root.join("proj/node_modules.txt"), "x").unwrap();
        let paths = vec![
            root.join("proj/node_modules/pkg/index.js"),
            root.join("proj/node_modules/pkg/removed.js"),
            root.join("proj/node_modules.txt"),
        ];

        let (added, removed) = partition_plain_changes(root, &default_ignore(), paths, |_| false);

        assert_eq!(added, vec!["proj/node_modules.txt"]);
        assert!(removed.is_empty(), "removed: {:?}", removed);
    }

    #[test]
    fn partition_plain_changes_honors_configured_ignore_names() {
        let dir = tempfile::TempDir::new().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(root.join("target/release")).unwrap();
        std::fs::write(root.join("target/release/bin"), "x").unwrap();
        let ignore = DirIgnore::from_config(&["target".to_string()], &[]);

        let (added, removed) =
            partition_plain_changes(root, &ignore, vec![root.join("target/release/bin")], |_| {
                false
            });

        assert!(added.is_empty() && removed.is_empty());
    }

    #[test]
    fn partition_plain_changes_drops_expected_writes_and_foreign_paths() {
        let dir = tempfile::TempDir::new().unwrap();
        let other = tempfile::TempDir::new().unwrap();
        let root = dir.path();
        std::fs::write(root.join("own.txt"), "x").unwrap();
        std::fs::write(root.join("external.txt"), "x").unwrap();
        std::fs::write(other.path().join("foreign.txt"), "x").unwrap();
        let own = root.join("own.txt");
        let paths = vec![
            own.clone(),
            root.join("external.txt"),
            other.path().join("foreign.txt"),
        ];

        let (added, removed) =
            partition_plain_changes(root, &default_ignore(), paths, |p| p == own.as_path());

        assert_eq!(added, vec!["external.txt"]);
        assert!(removed.is_empty());
    }

    #[test]
    fn partition_plain_changes_consumes_expected_writes_inside_ignored_directories() {
        let dir = tempfile::TempDir::new().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(root.join("node_modules/pkg")).unwrap();
        std::fs::write(root.join("node_modules/pkg/saved.txt"), "x").unwrap();
        let mut asked: Vec<PathBuf> = Vec::new();

        let (added, removed) = partition_plain_changes(
            root,
            &default_ignore(),
            vec![root.join("node_modules/pkg/saved.txt")],
            |p| {
                asked.push(p.to_path_buf());
                true
            },
        );

        assert!(added.is_empty() && removed.is_empty());
        assert_eq!(asked, vec![root.join("node_modules/pkg/saved.txt")]);
    }

    #[test]
    fn partition_plain_changes_keeps_a_removed_directory_with_an_ignored_name() {
        // A deleted directory arrives as a path that no longer exists. Only
        // ancestors are checked, so it is reported and the frontend drops it.
        let dir = tempfile::TempDir::new().unwrap();
        let root = dir.path();

        let (added, removed) = partition_plain_changes(
            root,
            &default_ignore(),
            vec![root.join("proj/node_modules")],
            |_| false,
        );

        assert!(added.is_empty());
        assert_eq!(removed, vec!["proj/node_modules"]);
    }
}
