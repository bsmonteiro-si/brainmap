use brainmap_core::config::DirIgnore;
use brainmap_core::error::BrainMapError;
use brainmap_core::index::SearchFilters;
use brainmap_core::model::Direction;
use brainmap_core::workspace::Workspace;
use tracing::{info, warn};

use crate::dto::*;
use crate::tex_build::{self, TexBuildPlan};

/// Maximum plain-file size (bytes) that `handle_read_plain_file` will load into a
/// `PlainFileDto` for IPC transfer. Files above this threshold freeze the renderer
/// because `MarkdownPreview` still mounts alongside `MarkdownEditor` and tries to
/// parse the full body as markdown. Keep in sync with the tag consumer on the
/// frontend (`crates/app/src/api/errors.ts`).
pub const MAX_PLAIN_FILE_SIZE_BYTES: u64 = 5 * 1024 * 1024;

/// Error-message prefix returned when a plain file exceeds `MAX_PLAIN_FILE_SIZE_BYTES`.
/// The frontend matches on this tag to render a placeholder instead of mounting the editor.
pub const PLAIN_FILE_TOO_LARGE_TAG: &str = "PLAIN_FILE_TOO_LARGE";

/// Maximum CSV/TSV file size (bytes) that `handle_read_csv_file` will load for the
/// dedicated CSV viewer. Higher than the generic plain-file cap because the CSV viewer
/// parses off the main thread and renders via a virtualized table, so larger files
/// are tolerable. Keep in sync with the frontend tag consumer in
/// `crates/app/src/api/errors.ts`.
pub const MAX_CSV_FILE_SIZE_BYTES: u64 = 50 * 1024 * 1024;

/// Error-message prefix returned when a CSV file exceeds `MAX_CSV_FILE_SIZE_BYTES`.
pub const CSV_FILE_TOO_LARGE_TAG: &str = "CSV_FILE_TOO_LARGE";

/// Checks that the folder at `path` exists, creating it when `create` is set.
pub fn ensure_workspace_dir(path: &str, create: bool) -> Result<(), String> {
    let dir = std::path::Path::new(path);
    if dir.try_exists().map_err(|e| e.to_string())? {
        return Ok(());
    }
    if !create {
        return Err(format!("Folder not found: {path}"));
    }
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())
}

/// Open a workspace and return its info.
/// Uses `open_or_init` which loads from the exact path (no ancestor walk-up)
/// and auto-initializes if `.brainmap` doesn't exist.
pub fn handle_open_workspace(path: &str) -> Result<(Workspace, WorkspaceInfoDto), String> {
    info!(path = path, "opening workspace");
    let p = std::path::Path::new(path);
    let ws = Workspace::open_or_init(p).map_err(|e: BrainMapError| e.to_string())?;
    let info = workspace_info(&ws);
    Ok((ws, info))
}

pub fn workspace_info(ws: &Workspace) -> WorkspaceInfoDto {
    let stats = ws.stats();
    WorkspaceInfoDto {
        name: ws.config.name.clone(),
        root: ws.root.to_string_lossy().to_string(),
        node_count: stats.node_count,
        edge_count: stats.edge_count,
        read_failures: read_failures(ws),
    }
}

pub fn read_failures(ws: &Workspace) -> Vec<ReadFailureDto> {
    ws.read_failures()
        .iter()
        .map(|f| ReadFailureDto {
            path: f.path.clone(),
            error: f.error.clone(),
            stale: f.stale,
        })
        .collect()
}

/// Get the full graph topology (all nodes + all edges).
pub fn handle_get_topology(ws: &Workspace) -> GraphTopologyDto {
    let nodes: Vec<NodeDto> = ws
        .graph
        .all_nodes()
        .map(|(_, nd)| NodeDto::from(nd))
        .collect();

    let edges: Vec<EdgeDto> = ws
        .graph
        .edges_for_all()
        .into_iter()
        .map(|e| EdgeDto::from(e))
        .collect();

    GraphTopologyDto { nodes, edges }
}

/// Get full note content for the editor.
pub fn handle_read_note(ws: &Workspace, path: &str) -> Result<NoteDetailDto, String> {
    let note = ws
        .read_note(path)
        .map_err(|e: BrainMapError| e.to_string())?;
    Ok(NoteDetailDto::from(note))
}

/// Create a new note.
pub fn handle_create_note(ws: &mut Workspace, params: CreateNoteParams) -> Result<String, String> {
    let status = params
        .status
        .as_deref()
        .map(|s| s.parse())
        .transpose()
        .map_err(|e: String| e)?;

    let extra = json_map_to_yaml(&params.extra);

    let rp = ws
        .create_note(
            &params.path,
            &params.title,
            &params.note_type,
            params.tags,
            status,
            params.source,
            params.summary,
            extra,
            params.body,
        )
        .map_err(|e: BrainMapError| e.to_string())?;

    Ok(rp.as_str().to_string())
}

/// Convert a plain .md file into a BrainMap note.
pub fn handle_convert_to_note(
    ws: &mut Workspace,
    path: &str,
    note_type: Option<String>,
) -> Result<(String, brainmap_core::model::GraphDiff), String> {
    let diff = ws
        .convert_to_note(path, note_type.as_deref())
        .map_err(|e: BrainMapError| e.to_string())?;
    Ok((path.to_string(), diff))
}

/// Update an existing note.
pub fn handle_update_note(ws: &mut Workspace, params: UpdateNoteParams) -> Result<(), String> {
    let status = params
        .status
        .as_deref()
        .map(|s| s.parse().map(Some))
        .transpose()
        .map_err(|e: String| e)?;

    let extra = params.extra.as_ref().map(json_map_to_yaml);

    ws.update_note(
        &params.path,
        params.title,
        params.note_type,
        params.tags,
        status,
        params.source.map(Some),
        params.summary.map(Some),
        extra,
        params.body,
    )
    .map_err(|e: BrainMapError| e.to_string())
}

/// Delete a note.
pub fn handle_delete_note(ws: &mut Workspace, path: &str, force: bool) -> Result<(), String> {
    // Move file to system trash before core delete (which skips if file is gone)
    let abs = ws.root.join(path);
    if abs.exists() {
        trash::delete(&abs).map_err(|e| format!("Failed to move to trash: {}", e))?;
    }
    ws.delete_note(path, force)
        .map_err(|e: BrainMapError| e.to_string())
}

/// True if `rel_path` (workspace-relative) traverses a symlink anywhere along
/// its ancestor chain starting from `ws_root`. Used by `handle_delete_folder`
/// to route notes whose on-disk file lives at a symlink target through
/// `detach_note` instead of `delete_note` (which would `fs::remove_file` the
/// absolute path and OS-follow the symlink), and by `commands::delete_folder`
/// to skip `expected_writes` registration for paths whose physical file is
/// not actually being modified.
pub(crate) fn path_crosses_symlink(ws_root: &std::path::Path, rel_path: &str) -> bool {
    let mut current = ws_root.to_path_buf();
    for component in std::path::Path::new(rel_path).components() {
        if let std::path::Component::Normal(c) = component {
            current.push(c);
            match std::fs::symlink_metadata(&current) {
                Ok(meta) if meta.file_type().is_symlink() => return true,
                _ => {}
            }
        }
    }
    false
}

/// Delete a folder and all notes inside it.
///
/// When `force=false`, checks for external backlinks (from notes outside the folder)
/// and returns them as a structured error string if any exist.
/// When `force=true`, deletes all notes regardless of backlinks.
///
/// Notes are deleted in reverse-sorted order (deeper paths first) to avoid issues
/// with parent directories being cleaned up before children.
/// Uses non-recursive `remove_dir` to avoid silently deleting non-note files.
pub fn handle_delete_folder(
    ws: &mut Workspace,
    folder_path: &str,
    force: bool,
) -> Result<DeleteFolderResultDto, String> {
    let prefix = if folder_path.ends_with('/') {
        folder_path.to_string()
    } else {
        format!("{}/", folder_path)
    };

    let dir_path = ws.root.join(folder_path);

    // Symlinked folder: deleting must remove only the link, never touch the target.
    // We detach any notes keyed under the symlink prefix from in-memory state,
    // then `remove_file` the link itself (Unix removes the link without
    // dereferencing). Skip backlink check — the underlying files still exist
    // at the target and can be re-aliased via a new symlink.
    if let Ok(lmeta) = std::fs::symlink_metadata(&dir_path) {
        if lmeta.file_type().is_symlink() {
            let mut detached: Vec<String> = ws
                .notes
                .keys()
                .filter(|p| p.as_str().starts_with(&prefix))
                .map(|p| p.as_str().to_string())
                .collect();
            detached.sort();
            detached.reverse();

            let mut done: Vec<String> = Vec::new();
            for note_path in &detached {
                match ws.detach_note(note_path) {
                    Ok(()) => done.push(note_path.clone()),
                    Err(e) => {
                        let partial_json =
                            serde_json::to_string(&done).unwrap_or_else(|_| "[]".to_string());
                        return Err(format!("PARTIAL_DELETE:{}:{}", partial_json, e));
                    }
                }
            }

            std::fs::remove_file(&dir_path)
                .map_err(|e| format!("Failed to remove symlink: {}", e))?;

            return Ok(DeleteFolderResultDto {
                deleted_paths: done,
            });
        }
    }

    // Collect all note paths under this folder
    let mut note_paths: Vec<String> = ws
        .notes
        .keys()
        .filter(|p| p.as_str().starts_with(&prefix))
        .map(|p| p.as_str().to_string())
        .collect();

    // Check for external backlinks when force=false
    if !force {
        let folder_note_set: std::collections::HashSet<&str> =
            note_paths.iter().map(|s| s.as_str()).collect();

        let mut external_backlinks: Vec<ExternalBacklinkDto> = Vec::new();
        for note_path in &note_paths {
            let rp = brainmap_core::model::RelativePath::new(note_path);
            if let Ok(backlinks) = ws.index.backlinks(&rp) {
                for (source, rel) in backlinks {
                    // Only report backlinks from notes OUTSIDE the folder
                    if !folder_note_set.contains(source.as_str()) {
                        external_backlinks.push(ExternalBacklinkDto {
                            source_path: source,
                            target_path: note_path.clone(),
                            rel,
                        });
                    }
                }
            }
        }

        if !external_backlinks.is_empty() {
            let bl_json =
                serde_json::to_string(&external_backlinks).unwrap_or_else(|_| "[]".to_string());
            return Err(format!("EXTERNAL_BACKLINKS:{}", bl_json));
        }
    }

    // Delete notes in reverse-sorted order (deeper paths first)
    note_paths.sort();
    note_paths.reverse();

    let mut deleted_paths: Vec<String> = Vec::new();
    for note_path in &note_paths {
        // If the note's on-disk path crosses a symlink boundary anywhere in
        // its ancestry under the workspace root, the underlying file lives at
        // the canonical target (potentially outside the workspace). In that
        // case `delete_note` would `fs::remove_file` the absolute path, which
        // the OS resolves through the symlink and physically deletes the
        // target's content — violating "everything else mirrors". Route
        // through `detach_note` (in-memory only) instead. The caller's
        // surrounding `delete_remaining_files_recursive` walks the tree and
        // removes the link entry itself; the target's file survives.
        let crosses_symlink = path_crosses_symlink(&ws.root, note_path);
        let outcome = if crosses_symlink {
            ws.detach_note(note_path)
        } else {
            ws.delete_note(note_path, true)
        };
        match outcome {
            Ok(()) => deleted_paths.push(note_path.clone()),
            Err(e) => {
                // Partial failure: return what we managed to delete + the error
                let partial_json =
                    serde_json::to_string(&deleted_paths).unwrap_or_else(|_| "[]".to_string());
                return Err(format!("PARTIAL_DELETE:{}:{}", partial_json, e));
            }
        }
    }

    // Delete remaining non-note files in the folder (images, PDFs, plain text, etc.)
    if dir_path.is_dir() {
        delete_remaining_files_recursive(&dir_path);
        // Walk bottom-up to remove empty subdirectories
        let _ = remove_empty_dirs_recursive(&dir_path);
    }

    Ok(DeleteFolderResultDto { deleted_paths })
}

/// Recursively remove empty directories bottom-up.
/// Ignores errors (non-empty dirs with non-note files will simply remain).
fn remove_empty_dirs_recursive(dir: &std::path::Path) -> std::io::Result<()> {
    if dir.is_dir() {
        for entry in std::fs::read_dir(dir)? {
            let entry = entry?;
            let path = entry.path();
            if path.is_dir() {
                let _ = remove_empty_dirs_recursive(&path);
            }
        }
        // Try to remove this directory — will fail if non-empty, which is fine
        let _ = std::fs::remove_dir(dir);
    }
    Ok(())
}

/// Recursively delete all regular files in a directory.
///
/// Symlinks (file or dir): the link entry itself is removed via `fs::remove_file`,
/// which on Unix removes the symlink without dereferencing the target. We never
/// recurse into symlink targets — that would risk deleting content outside the
/// workspace.
fn delete_remaining_files_recursive(dir: &std::path::Path) {
    let entries = match std::fs::read_dir(dir) {
        Ok(e) => e,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let lmeta = match std::fs::symlink_metadata(&path) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if lmeta.file_type().is_symlink() {
            // Remove the link entry itself (does NOT follow the symlink).
            let _ = std::fs::remove_file(&path);
        } else if lmeta.is_dir() {
            delete_remaining_files_recursive(&path);
        } else {
            let _ = trash::delete(&path);
        }
    }
}

/// Move a note to a new path.
pub fn handle_move_note(
    ws: &mut Workspace,
    old_path: &str,
    new_path: &str,
) -> Result<MoveNoteResultDto, String> {
    let rewritten = ws
        .move_note(old_path, new_path)
        .map_err(|e| e.to_string())?;
    Ok(MoveNoteResultDto {
        new_path: new_path.to_string(),
        rewritten_paths: rewritten,
    })
}

/// Move a folder and all its contents to a new location.
pub fn handle_move_folder(
    ws: &mut Workspace,
    old_folder: &str,
    new_folder: &str,
) -> Result<MoveFolderResultDto, String> {
    let result = ws
        .move_folder(old_folder, new_folder)
        .map_err(|e| e.to_string())?;
    Ok(MoveFolderResultDto {
        new_folder: result.new_folder,
        moved_notes: result.moved_notes,
        rewritten_paths: result.rewritten_paths,
    })
}

/// List nodes with optional filters.
pub fn handle_list_nodes(ws: &Workspace, params: ListNodesParams) -> Vec<NodeSummaryDto> {
    ws.list_nodes(
        params.note_type.as_deref(),
        params.tag.as_deref(),
        params.status.as_deref(),
    )
    .into_iter()
    .map(|note| NodeSummaryDto::from(note))
    .collect()
}

/// Full-text search.
pub fn handle_search(ws: &Workspace, params: SearchParams) -> Result<Vec<SearchResultDto>, String> {
    info!(query = %params.query, "searching workspace");
    let filters = SearchFilters {
        note_type: params.note_type,
        tag: params.tag,
        status: params.status,
    };

    let results = ws
        .index
        .search(&params.query, &filters)
        .map_err(|e: BrainMapError| e.to_string())?;
    Ok(results
        .into_iter()
        .map(|r| SearchResultDto {
            path: r.path,
            title: r.title,
            note_type: r.note_type,
            snippet: r.snippet,
            rank: r.rank,
        })
        .collect())
}

/// Get neighborhood subgraph.
pub fn handle_get_neighbors(
    ws: &Workspace,
    params: NeighborsParams,
) -> Result<SubgraphDto, String> {
    let direction = match params.direction.as_deref() {
        Some("Incoming") => Direction::Incoming,
        Some("Outgoing") => Direction::Outgoing,
        _ => Direction::Both,
    };

    let rel_filter: Option<Vec<String>> = params.rel_filter.map(|r| vec![r]);
    let subgraph = ws.graph.neighbors(
        &brainmap_core::model::RelativePath::new(&params.path),
        params.depth,
        &direction,
        rel_filter.as_ref().map(|v| v.as_slice()),
    );

    Ok(SubgraphDto {
        nodes: subgraph.nodes.iter().map(|n| NodeDto::from(n)).collect(),
        edges: subgraph.edges.iter().map(|e| EdgeDto::from(e)).collect(),
    })
}

/// Create a link between two notes.
pub fn handle_create_link(ws: &mut Workspace, params: LinkParams) -> Result<(), String> {
    ws.create_link(
        &params.source,
        &params.target,
        &params.rel,
        params.annotation,
    )
    .map_err(|e: BrainMapError| e.to_string())
}

/// Delete a link.
pub fn handle_delete_link(
    ws: &mut Workspace,
    source: &str,
    target: &str,
    rel: &str,
) -> Result<(), String> {
    ws.delete_link(source, target, rel)
        .map_err(|e: BrainMapError| e.to_string())
}

/// List links for a node.
pub fn handle_list_links(ws: &Workspace, params: ListLinksParams) -> Result<Vec<EdgeDto>, String> {
    let direction = match params.direction.as_str() {
        "Incoming" => Direction::Incoming,
        "Outgoing" => Direction::Outgoing,
        _ => Direction::Both,
    };

    let edges = ws
        .list_links(&params.path, &direction, params.rel_filter.as_deref())
        .map_err(|e: BrainMapError| e.to_string())?;

    Ok(edges.into_iter().map(|e| EdgeDto::from(e)).collect())
}

/// Get a lightweight summary for a single node (used for tooltips).
/// Falls back to graph-level NodeData for folder nodes (which have no backing Note).
pub fn handle_get_node_summary(ws: &Workspace, path: &str) -> Result<NodeSummaryDto, String> {
    match ws.read_note(path) {
        Ok(note) => Ok(NodeSummaryDto::from(note)),
        Err(_) => {
            // Check if it's a folder node in the graph.
            let rp = brainmap_core::model::RelativePath::new(path);
            if let Some(nd) = ws.graph.get_node(&rp) {
                if nd.is_folder() {
                    return Ok(NodeSummaryDto {
                        path: nd.path.as_str().to_string(),
                        title: nd.title.clone(),
                        note_type: "folder".to_string(),
                        tags: nd.tags.clone(),
                        status: None,
                        summary: None,
                    });
                }
            }
            Err(format!("node not found: {}", path))
        }
    }
}

/// Get workspace stats.
pub fn handle_get_stats(ws: &Workspace) -> StatsDto {
    StatsDto::from(ws.stats())
}

/// Read a plain (non-BrainMap) file's raw content.
///
/// Rejects files over `MAX_PLAIN_FILE_SIZE_BYTES` with a `PLAIN_FILE_TOO_LARGE`-tagged
/// error before any 17 MB-style payload is read or serialized across IPC.
pub fn handle_read_plain_file(ws: &Workspace, path: &str) -> Result<PlainFileDto, String> {
    let abs = validate_relative_path(&ws.root, path)?;
    let meta =
        std::fs::metadata(&abs).map_err(|e| format!("Failed to read file metadata: {}", e))?;
    let size = meta.len();
    info!(target: "brainmap_app_lib::handlers", path = path, size, "read_plain_file");
    if size > MAX_PLAIN_FILE_SIZE_BYTES {
        warn!(
            target: "brainmap_app_lib::handlers",
            path = path,
            size,
            max = MAX_PLAIN_FILE_SIZE_BYTES,
            "plain file too large"
        );
        return Err(format!(
            "{}: File too large to display ({:.1} MB). Maximum supported size is {:.0} MB. Open the file in an external application.",
            PLAIN_FILE_TOO_LARGE_TAG,
            size as f64 / (1024.0 * 1024.0),
            MAX_PLAIN_FILE_SIZE_BYTES as f64 / (1024.0 * 1024.0)
        ));
    }
    let bytes = std::fs::read(&abs).map_err(|e| format!("Failed to read file: {}", e))?;
    match String::from_utf8(bytes) {
        Ok(body) => Ok(PlainFileDto {
            path: path.to_string(),
            body,
            binary: false,
        }),
        Err(_) => Ok(PlainFileDto {
            path: path.to_string(),
            body: String::new(),
            binary: true,
        }),
    }
}

/// Read a CSV/TSV file's raw content for the dedicated CSV viewer.
///
/// Separate from `handle_read_plain_file` so the CSV viewer can load files up to
/// `MAX_CSV_FILE_SIZE_BYTES` (50 MB) without loosening the 5 MB generic plain-file
/// cap. Server-side extension check guards against the command being used to
/// bypass the plain-file cap for arbitrary file types.
pub fn handle_read_csv_file(ws: &Workspace, path: &str) -> Result<PlainFileDto, String> {
    let abs = validate_relative_path(&ws.root, path)?;
    let ext = abs
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .unwrap_or_default();
    if ext != "csv" && ext != "tsv" {
        return Err(format!("Not a CSV/TSV file: {}", path));
    }
    // Symlinked CSVs are allowed: the workspace-wide symlink support
    // explicitly opens up linked content for read/write. The 50 MB cap below
    // still applies to the resolved file. Path-traversal via `..` remains
    // blocked by `validate_relative_path`.
    let meta =
        std::fs::metadata(&abs).map_err(|e| format!("Failed to read file metadata: {}", e))?;
    let size = meta.len();
    info!(target: "brainmap_app_lib::handlers", path = path, size, "read_csv_file");
    if size > MAX_CSV_FILE_SIZE_BYTES {
        warn!(
            target: "brainmap_app_lib::handlers",
            path = path,
            size,
            max = MAX_CSV_FILE_SIZE_BYTES,
            "csv file too large"
        );
        return Err(format!(
            "{}: CSV too large ({:.1} MB). Maximum supported size is {:.0} MB. Open the file in an external application.",
            CSV_FILE_TOO_LARGE_TAG,
            size as f64 / (1024.0 * 1024.0),
            MAX_CSV_FILE_SIZE_BYTES as f64 / (1024.0 * 1024.0)
        ));
    }
    let bytes = std::fs::read(&abs).map_err(|e| format!("Failed to read file: {}", e))?;
    match String::from_utf8(bytes) {
        Ok(body) => Ok(PlainFileDto {
            path: path.to_string(),
            body,
            binary: false,
        }),
        Err(_) => Ok(PlainFileDto {
            path: path.to_string(),
            body: String::new(),
            binary: true,
        }),
    }
}

/// Resolve an image file path and return metadata for asset protocol loading.
/// Does NOT read file content — the frontend loads via Tauri's asset:// URL.
pub fn handle_resolve_image_path(ws: &Workspace, path: &str) -> Result<ImageMetaDto, String> {
    // Keep in sync with IMAGE_EXTS in FileTreePanel.tsx
    const IMAGE_EXTS: &[&str] = &["png", "jpg", "jpeg", "gif", "svg", "webp", "ico", "bmp"];
    let abs = validate_relative_path(&ws.root, path)?;
    if !abs.exists() {
        return Err(format!("File not found: {}", path));
    }
    let ext = abs
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase());
    let ext_str = ext.as_deref().unwrap_or("");
    if !IMAGE_EXTS.contains(&ext_str) {
        return Err(format!("Not an image file: {}", path));
    }
    let meta =
        std::fs::metadata(&abs).map_err(|e| format!("Failed to read file metadata: {}", e))?;
    let size = meta.len();
    const MAX_IMAGE_SIZE: u64 = 100 * 1024 * 1024; // 100 MB
    if size > MAX_IMAGE_SIZE {
        return Err(format!(
            "Image file too large ({:.1} MB). Maximum supported size is 100 MB.",
            size as f64 / (1024.0 * 1024.0)
        ));
    }
    Ok(ImageMetaDto {
        path: path.to_string(),
        absolute_path: abs.to_string_lossy().to_string(),
        size_bytes: size,
    })
}

/// Resolve a video file path and return metadata for asset protocol loading.
/// Does NOT read file content — the frontend loads via Tauri's asset:// URL.
pub fn handle_resolve_video_path(ws: &Workspace, path: &str) -> Result<VideoMetaDto, String> {
    // Keep in sync with VIDEO_EXTS in FileTreePanel.tsx
    const VIDEO_EXTS: &[&str] = &["mp4", "webm", "mov", "avi", "mkv", "ogv"];
    let abs = validate_relative_path(&ws.root, path)?;
    if !abs.exists() {
        return Err(format!("File not found: {}", path));
    }
    let ext = abs
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase());
    let ext_str = ext.as_deref().unwrap_or("");
    if !VIDEO_EXTS.contains(&ext_str) {
        return Err(format!("Not a video file: {}", path));
    }
    let meta =
        std::fs::metadata(&abs).map_err(|e| format!("Failed to read file metadata: {}", e))?;
    let size = meta.len();
    const MAX_VIDEO_SIZE: u64 = 2 * 1024 * 1024 * 1024; // 2 GB
    if size > MAX_VIDEO_SIZE {
        return Err(format!(
            "Video file too large ({:.1} MB). Maximum supported size is 2 GB.",
            size as f64 / (1024.0 * 1024.0)
        ));
    }
    Ok(VideoMetaDto {
        path: path.to_string(),
        absolute_path: abs.to_string_lossy().to_string(),
        size_bytes: size,
    })
}

/// Resolve a PDF file path and return metadata for asset protocol loading.
/// Does NOT read file content — the frontend loads via Tauri's asset:// URL.
pub fn handle_resolve_pdf_path(ws: &Workspace, path: &str) -> Result<PdfMetaDto, String> {
    let abs = validate_relative_path(&ws.root, path)?;
    if !abs.exists() {
        return Err(format!("File not found: {}", path));
    }
    let ext = abs
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase());
    if ext.as_deref() != Some("pdf") {
        return Err(format!("Not a PDF file: {}", path));
    }
    let meta =
        std::fs::metadata(&abs).map_err(|e| format!("Failed to read file metadata: {}", e))?;
    let size = meta.len();
    const MAX_PDF_SIZE: u64 = 50 * 1024 * 1024; // 50 MB
    if size > MAX_PDF_SIZE {
        return Err(format!(
            "PDF file too large ({:.1} MB). Maximum supported size is 50 MB.",
            size as f64 / (1024.0 * 1024.0)
        ));
    }
    Ok(PdfMetaDto {
        path: path.to_string(),
        absolute_path: abs.to_string_lossy().to_string(),
        size_bytes: size,
    })
}

/// Create a new plain (non-BrainMap) file on disk.
/// Creates parent directories if needed. Rejects if the file already exists.
pub fn handle_create_plain_file(
    ws: &Workspace,
    path: &str,
    body: Option<&str>,
) -> Result<String, String> {
    let abs = validate_relative_path(&ws.root, path)?;
    reject_ignored_path(ws, path, false)?;
    if abs.exists() {
        return Err(format!("File already exists: {}", path));
    }
    if let Some(parent) = abs.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create directories: {}", e))?;
    }
    std::fs::write(&abs, body.unwrap_or(""))
        .map_err(|e| format!("Failed to create file: {}", e))?;
    Ok(path.to_string())
}

/// Rejects a path that lies inside an ignored directory (or, for a directory,
/// is one): nothing created there would be listed again after a reload.
pub fn reject_ignored_path(ws: &Workspace, path: &str, is_dir: bool) -> Result<(), String> {
    if ws.is_ignored_path(path, is_dir) {
        return Err(format!(
            "\"{}\" is inside an ignored folder (see ignore_dirs and unignore_dirs in .brainmap/config.yaml)",
            path
        ));
    }
    Ok(())
}

/// Write a plain (non-BrainMap) file's raw content.
/// Rejects writes to files tracked in the BrainMap graph (use `update_note` instead).
pub fn handle_write_plain_file(ws: &Workspace, path: &str, body: &str) -> Result<(), String> {
    let rp = brainmap_core::model::RelativePath::new(path);
    if ws.notes.contains_key(&rp) {
        return Err("Cannot write to a BrainMap-managed note via plain file API".to_string());
    }
    let abs = validate_relative_path(&ws.root, path)?;
    // Saving a file that already exists inside an ignored folder is allowed (it
    // can be open in a tab); creating one there is not.
    if !abs.exists() {
        reject_ignored_path(ws, path, false)?;
    }
    std::fs::write(&abs, body).map_err(|e| format!("Failed to write file: {}", e))
}

/// Delete a plain (non-BrainMap) file from disk.
/// Rejects deletion of files tracked in the BrainMap graph (use `delete_note` instead).
pub fn handle_delete_plain_file(ws: &Workspace, path: &str) -> Result<(), String> {
    let rp = brainmap_core::model::RelativePath::new(path);
    if ws.notes.contains_key(&rp) {
        return Err("Cannot delete a BrainMap-managed note via plain file API".to_string());
    }
    let abs = validate_relative_path(&ws.root, path)?;
    if !abs.exists() {
        return Err(format!("File not found: {}", path));
    }
    trash::delete(&abs).map_err(|e| format!("Failed to move to trash: {}", e))?;
    Ok(())
}

/// Move a plain (non-BrainMap) file on disk.
/// Rejects moves of files tracked in the BrainMap graph (use `move_note` instead).
pub fn handle_move_plain_file(
    ws: &Workspace,
    old_path: &str,
    new_path: &str,
) -> Result<String, String> {
    let rp = brainmap_core::model::RelativePath::new(old_path);
    if ws.notes.contains_key(&rp) {
        return Err("Cannot move a BrainMap-managed note via plain file API".to_string());
    }
    let new_rp = brainmap_core::model::RelativePath::new(new_path);
    if ws.notes.contains_key(&new_rp) {
        return Err(format!(
            "Target path conflicts with a managed note: {}",
            new_path
        ));
    }
    let old_abs = validate_relative_path(&ws.root, old_path)?;
    let new_abs = validate_relative_path(&ws.root, new_path)?;
    reject_ignored_path(ws, new_path, false)?;
    if !old_abs.exists() {
        return Err(format!("File not found: {}", old_path));
    }
    if new_abs.exists() {
        return Err(format!("Target already exists: {}", new_path));
    }
    if let Some(parent) = new_abs.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create directories: {}", e))?;
    }
    std::fs::rename(&old_abs, &new_abs).map_err(|e| format!("Failed to move file: {}", e))?;
    Ok(new_path.to_string())
}

/// Write raw content (frontmatter + body) for a BrainMap-managed note.
/// Writes to disk then re-parses via `reload_file` to update graph/index.
/// Returns the `GraphDiff` from reload_file for event emission.
pub fn handle_write_raw_note(
    ws: &mut Workspace,
    path: &str,
    content: &str,
) -> Result<brainmap_core::model::GraphDiff, String> {
    let rp = brainmap_core::model::RelativePath::new(path);
    if !ws.notes.contains_key(&rp) {
        return Err("Path is not a BrainMap-managed note".to_string());
    }
    let abs = validate_relative_path(&ws.root, path)?;
    ws.ensure_writable(path).map_err(|e| e.to_string())?;
    std::fs::write(&abs, content).map_err(|e| format!("Failed to write file: {}", e))?;
    let diff = ws
        .reload_file(path)
        .map_err(|e| format!("File saved but parse failed: {}", e))?;
    Ok(diff)
}

fn has_tex_extension(path: &std::path::Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("tex"))
}

/// `abs` relative to the workspace root, with `/` separators.
fn workspace_relative(root: &std::path::Path, abs: &std::path::Path) -> Result<String, String> {
    let rel = abs
        .strip_prefix(root)
        .map_err(|_| "Path escapes workspace root".to_string())?;
    Ok(rel
        .components()
        .map(|c| c.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/"))
}

/// Most `.tex` files opened when looking for the root document beside a file
/// that has no `\documentclass`.
const TEX_SIBLING_SCAN_LIMIT: usize = 200;

/// Bounds on what an error message quotes; it is shown in a toast.
const TEX_MESSAGE_CANDIDATES: usize = 5;
const TEX_MESSAGE_VALUE_CHARS: usize = 120;

/// `.tex` files beside `file` that contain `\documentclass`, sorted. `None`
/// when the directory holds more `.tex` files than the scan opens: an answer
/// from part of them could name the wrong root.
fn sibling_tex_roots(file: &std::path::Path) -> Option<Vec<std::path::PathBuf>> {
    let Some(entries) = file.parent().and_then(|dir| std::fs::read_dir(dir).ok()) else {
        return Some(Vec::new());
    };
    let siblings: Vec<std::path::PathBuf> = entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|p| p != file && has_tex_extension(p) && p.is_file())
        .take(TEX_SIBLING_SCAN_LIMIT + 1)
        .collect();
    if siblings.len() > TEX_SIBLING_SCAN_LIMIT {
        return None;
    }
    let mut roots: Vec<std::path::PathBuf> = siblings
        .into_iter()
        .filter(|p| tex_build::read_source(p).is_ok_and(|c| tex_build::has_documentclass(&c)))
        .collect();
    roots.sort();
    Some(roots)
}

/// The target of a `% !TEX root = <target>` comment found in `path`.
fn tex_root_from_comment(
    ws: &Workspace,
    path: &str,
    target: &str,
) -> Result<std::path::PathBuf, String> {
    let invalid = |reason: &str| {
        let shown: String = target.chars().take(TEX_MESSAGE_VALUE_CHARS).collect();
        format!(
            "{}: \"% !TEX root = {}\" in {} {}",
            tex_build::TEX_ROOT_INVALID,
            shown,
            path,
            reason
        )
    };
    let clicked_dir = std::path::Path::new(path)
        .parent()
        .unwrap_or(std::path::Path::new(""));
    let target_rel = clicked_dir.join(target);
    let target_abs = validate_relative_path(&ws.root, &target_rel.to_string_lossy())
        .map_err(|_| invalid("points outside the workspace"))?;
    if !has_tex_extension(&target_abs) {
        return Err(invalid("is not a .tex file"));
    }
    if !target_abs.is_file() {
        return Err(invalid("points to a file that does not exist"));
    }
    Ok(target_abs)
}

/// The only `.tex` file beside `abs` that has `\documentclass`.
fn tex_root_from_siblings(path: &str, abs: &std::path::Path) -> Result<std::path::PathBuf, String> {
    let not_root = |found: String| {
        format!(
            "{}: {} has no \\documentclass and {}. Build the main file, or add \"% !TEX root = main.tex\" at the top of this one.",
            tex_build::TEX_NOT_ROOT,
            path,
            found
        )
    };
    let Some(mut candidates) = sibling_tex_roots(abs) else {
        return Err(not_root(format!(
            "its folder has more than {TEX_SIBLING_SCAN_LIMIT} .tex files, too many to search for the one that has"
        )));
    };
    match candidates.len() {
        1 => Ok(candidates.remove(0)),
        0 => Err(not_root("no file beside it has one".to_string())),
        count => {
            let mut names: Vec<String> = candidates
                .iter()
                .take(TEX_MESSAGE_CANDIDATES)
                .filter_map(|p| p.file_name())
                .map(|n| n.to_string_lossy().into_owned())
                .collect();
            if count > TEX_MESSAGE_CANDIDATES {
                names.push(format!("and {} more", count - TEX_MESSAGE_CANDIDATES));
            }
            Err(not_root(format!(
                "several files beside it have one ({})",
                names.join(", ")
            )))
        }
    }
}

/// Decides what "Build PDF" on `path` compiles: the root document and the
/// engine. The root is, in order, the target of a `% !TEX root` comment, the
/// file itself when it has `\documentclass`, or the only sibling `.tex` file
/// that has one. Runs nothing.
pub fn handle_plan_tex_build(ws: &Workspace, path: &str) -> Result<TexBuildPlan, String> {
    let abs = validate_relative_path(&ws.root, path)?;
    if !has_tex_extension(&abs) {
        return Err(format!("Not a .tex file: {}", path));
    }
    if !abs.is_file() {
        return Err(format!("File not found: {}", path));
    }
    let content =
        tex_build::read_source(&abs).map_err(|e| format!("Failed to read file: {}", e))?;

    let root_abs = if let Some(target) = tex_build::magic_root(&content) {
        tex_root_from_comment(ws, path, &target)?
    } else if tex_build::has_documentclass(&content) {
        abs.clone()
    } else {
        tex_root_from_siblings(path, &abs)?
    };

    let root_rel = workspace_relative(&ws.root, &root_abs)?;
    tex_build::check_root_name(&root_abs)?;
    // The build writes the PDF and its auxiliary files beside the root.
    reject_ignored_path(ws, &root_rel, false)?;
    let engine = if root_abs == abs {
        tex_build::detect_engine(&content)
    } else {
        let root_content = tex_build::read_source(&root_abs)
            .map_err(|e| format!("Failed to read {}: {}", root_rel, e))?;
        tex_build::detect_engine(&root_content)
    };
    Ok(TexBuildPlan {
        root_rel,
        root_abs,
        engine,
    })
}

/// Validate that a relative path stays within the workspace root.
pub(crate) fn validate_relative_path(
    root: &std::path::Path,
    path: &str,
) -> Result<std::path::PathBuf, String> {
    let p = std::path::Path::new(path);
    if p.is_absolute() {
        return Err("Path must be relative".to_string());
    }
    let normalized =
        root.join(p)
            .components()
            .fold(std::path::PathBuf::new(), |mut acc, c| match c {
                std::path::Component::ParentDir => {
                    acc.pop();
                    acc
                }
                _ => {
                    acc.push(c);
                    acc
                }
            });
    if !normalized.starts_with(root) {
        return Err("Path escapes workspace root".to_string());
    }
    Ok(normalized)
}

/// Load PDF highlights from a sidecar JSON file next to the PDF.
/// Returns empty vec if the sidecar file doesn't exist (not an error).
pub fn handle_load_pdf_highlights(
    ws: &Workspace,
    pdf_path: &str,
) -> Result<Vec<PdfHighlightDto>, String> {
    let sidecar = format!("{}.highlights.json", pdf_path);
    let abs = validate_relative_path(&ws.root, &sidecar)?;
    if !abs.exists() {
        return Ok(Vec::new());
    }
    let content = std::fs::read_to_string(&abs)
        .map_err(|e| format!("Failed to read highlights file: {}", e))?;
    let highlights: Vec<PdfHighlightDto> = serde_json::from_str(&content)
        .map_err(|e| format!("Failed to parse highlights JSON: {}", e))?;
    Ok(highlights)
}

/// Save PDF highlights to a sidecar JSON file next to the PDF.
/// If the highlights vec is empty, deletes the sidecar file.
pub fn handle_save_pdf_highlights(
    ws: &Workspace,
    pdf_path: &str,
    highlights: Vec<PdfHighlightDto>,
) -> Result<(), String> {
    let sidecar = format!("{}.highlights.json", pdf_path);
    let abs = validate_relative_path(&ws.root, &sidecar)?;
    if highlights.is_empty() {
        // Clean up empty file
        if abs.exists() {
            std::fs::remove_file(&abs)
                .map_err(|e| format!("Failed to delete highlights file: {}", e))?;
        }
        return Ok(());
    }
    let json = serde_json::to_string_pretty(&highlights)
        .map_err(|e| format!("Failed to serialize highlights: {}", e))?;
    if let Some(parent) = abs.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create directories: {}", e))?;
    }
    std::fs::write(&abs, json).map_err(|e| format!("Failed to write highlights file: {}", e))?;
    Ok(())
}

/// List all files in the workspace directory (recursive).
/// Returns relative paths from the workspace root.
///
/// Follows symlinks: paths inside a symlinked directory are emitted using the
/// in-workspace symlink prefix (e.g., `External-Linked/foo.md`, not the
/// canonical target's path). Symlink-directory entries themselves are NOT
/// included — use `handle_list_workspace_symlinks` for that.
pub fn handle_list_workspace_files(ws: &Workspace) -> Vec<String> {
    let mut entries = Vec::new();
    walk_workspace(&ws.root, &ws.root, &ws.config.dir_ignore(), &mut entries);
    let mut files: Vec<String> = entries
        .into_iter()
        .filter_map(|e| match e {
            WorkspaceEntry::File(p) | WorkspaceEntry::SymlinkFile(p) => Some(p),
            WorkspaceEntry::SymlinkDir(_) => None,
        })
        .collect();
    files.sort();
    files
}

/// List all symlinked directories in the workspace.
/// Returns relative paths from the workspace root.
///
/// Used by the frontend file tree to mark these folders with a symlink overlay
/// icon. Symlink files (rare) are not included.
pub fn handle_list_workspace_symlinks(ws: &Workspace) -> Vec<String> {
    let mut entries = Vec::new();
    walk_workspace(&ws.root, &ws.root, &ws.config.dir_ignore(), &mut entries);
    let mut links: Vec<String> = entries
        .into_iter()
        .filter_map(|e| match e {
            WorkspaceEntry::SymlinkDir(p) => Some(p),
            _ => None,
        })
        .collect();
    links.sort();
    links
}

/// Collect all file paths under a specific directory, returning paths relative to base.
/// Used by `delete_folder` to identify untracked files for the files-changed event.
pub(crate) fn collect_folder_files(
    base: &std::path::Path,
    dir: &std::path::Path,
    ignore: &DirIgnore,
    out: &mut Vec<String>,
) {
    let mut entries = Vec::new();
    walk_workspace(base, dir, ignore, &mut entries);
    for e in entries {
        if let WorkspaceEntry::File(p) | WorkspaceEntry::SymlinkFile(p) = e {
            out.push(p);
        }
    }
}

/// One entry yielded by the workspace walker.
pub(crate) enum WorkspaceEntry {
    /// Regular file (path relative to walk base).
    File(String),
    /// Symlinked directory (path relative to walk base, of the link itself).
    SymlinkDir(String),
    /// File that is itself a symlink.
    SymlinkFile(String),
}

// ── Import helpers ──────────────────────────────────────────────

/// Given a target directory and a desired file/folder name, return a name that
/// does not collide with anything already in that directory.  On collision,
/// appends " (1)", " (2)", … before the extension (or at the end for
/// extensionless names / dotfiles).
pub(crate) fn deduplicate_name(dir: &std::path::Path, name: &str) -> String {
    if !dir.join(name).exists() {
        return name.to_string();
    }
    let path = std::path::Path::new(name);
    let (stem, ext) = match (path.file_stem(), path.extension()) {
        (Some(s), Some(e)) => (
            s.to_string_lossy().into_owned(),
            Some(e.to_string_lossy().into_owned()),
        ),
        _ => (name.to_string(), None),
    };
    for i in 1u32.. {
        let candidate = match &ext {
            Some(e) => format!("{} ({}).{}", stem, i, e),
            None => format!("{} ({})", stem, i),
        };
        if !dir.join(&candidate).exists() {
            return candidate;
        }
    }
    unreachable!()
}

/// Recursively copy a directory tree from `src` into `dst`, recording
/// each copied file's path (relative to `ws_root`) in `out`.
/// Skips symlinks to avoid cycles.
fn copy_dir_recursive(
    src: &std::path::Path,
    dst: &std::path::Path,
    ws_root: &std::path::Path,
    out: &mut Vec<String>,
) -> Result<(), String> {
    std::fs::create_dir_all(dst)
        .map_err(|e| format!("Failed to create directory {}: {}", dst.display(), e))?;

    let entries = std::fs::read_dir(src)
        .map_err(|e| format!("Failed to read directory {}: {}", src.display(), e))?;

    for entry in entries {
        let entry = entry.map_err(|e| format!("Failed to read entry: {}", e))?;
        let src_path = entry.path();

        // Skip symlinks
        if src_path.is_symlink() {
            continue;
        }

        let file_name = entry.file_name();
        let dst_path = dst.join(&file_name);

        // Check destination doesn't land inside .brainmap/
        if let Ok(rel) = dst_path.strip_prefix(ws_root) {
            let first_component = rel
                .components()
                .next()
                .map(|c| c.as_os_str().to_string_lossy().into_owned());
            if first_component.as_deref() == Some(".brainmap") {
                continue;
            }
        }

        if src_path.is_dir() {
            copy_dir_recursive(&src_path, &dst_path, ws_root, out)?;
        } else {
            std::fs::copy(&src_path, &dst_path)
                .map_err(|e| format!("Failed to copy {}: {}", src_path.display(), e))?;
            if let Ok(rel) = dst_path.strip_prefix(ws_root) {
                out.push(rel.to_string_lossy().into_owned());
            }
        }
    }
    Ok(())
}

/// Import external files into the workspace by copying them.
/// Does NOT register expected writes — the file watcher handles graph integration.
pub fn handle_import_files(
    ws: &Workspace,
    source_paths: &[String],
    target_dir: &str,
) -> Result<crate::dto::ImportResultDto, String> {
    use crate::dto::{ImportFailureDto, ImportResultDto};

    if source_paths.is_empty() {
        return Ok(ImportResultDto {
            imported: vec![],
            failed: vec![],
        });
    }

    // Validate and resolve target directory
    let target_abs = if target_dir.is_empty() {
        ws.root.clone()
    } else {
        validate_relative_path(&ws.root, target_dir)?
    };

    // Check target doesn't land inside .brainmap/
    if let Ok(rel) = target_abs.strip_prefix(&ws.root) {
        let first = rel
            .components()
            .next()
            .map(|c| c.as_os_str().to_string_lossy().into_owned());
        if first.as_deref() == Some(".brainmap") {
            return Err("Cannot import into .brainmap directory".to_string());
        }
    }
    reject_ignored_path(ws, target_dir, true)?;

    std::fs::create_dir_all(&target_abs)
        .map_err(|e| format!("Failed to create target directory: {}", e))?;

    let mut imported = Vec::new();
    let mut failed = Vec::new();

    let canonical_root = ws.root.canonicalize().unwrap_or_else(|_| ws.root.clone());

    for source in source_paths {
        let src_path = std::path::PathBuf::from(source);

        if !src_path.exists() {
            failed.push(ImportFailureDto {
                path: source.clone(),
                error: "Source path does not exist".to_string(),
            });
            continue;
        }

        // Canonicalize to resolve symlinks at top level
        let canonical_src = match src_path.canonicalize() {
            Ok(p) => p,
            Err(e) => {
                failed.push(ImportFailureDto {
                    path: source.clone(),
                    error: format!("Cannot resolve path: {}", e),
                });
                continue;
            }
        };

        // Skip if source is already inside workspace root
        if canonical_src.starts_with(&canonical_root) {
            failed.push(ImportFailureDto {
                path: source.clone(),
                error: "File is already inside the workspace".to_string(),
            });
            continue;
        }

        let file_name = match src_path.file_name() {
            Some(n) => n.to_string_lossy().into_owned(),
            None => {
                failed.push(ImportFailureDto {
                    path: source.clone(),
                    error: "Invalid file name".to_string(),
                });
                continue;
            }
        };

        // Check the destination name won't create a .brainmap entry
        if file_name == ".brainmap" {
            failed.push(ImportFailureDto {
                path: source.clone(),
                error: "Cannot import .brainmap directory".to_string(),
            });
            continue;
        }

        // A folder with an ignored name would be copied and then never listed.
        if canonical_src.is_dir()
            && ws
                .config
                .dir_ignore()
                .is_ignored_dir_name(std::ffi::OsStr::new(&file_name))
        {
            failed.push(ImportFailureDto {
                path: source.clone(),
                error: format!(
                    "\"{}\" is an ignored folder name (see ignore_dirs and unignore_dirs in .brainmap/config.yaml)",
                    file_name
                ),
            });
            continue;
        }

        let dest_name = deduplicate_name(&target_abs, &file_name);
        let dest_path = target_abs.join(&dest_name);

        if canonical_src.is_dir() {
            let mut dir_files = Vec::new();
            match copy_dir_recursive(&canonical_src, &dest_path, &ws.root, &mut dir_files) {
                Ok(()) => imported.extend(dir_files),
                Err(e) => {
                    // Report whatever was actually copied before the error
                    imported.extend(dir_files);
                    failed.push(ImportFailureDto {
                        path: source.clone(),
                        error: format!("Partially copied: {}", e),
                    });
                }
            }
        } else {
            match std::fs::copy(&canonical_src, &dest_path) {
                Ok(_) => {
                    if let Ok(rel) = dest_path.strip_prefix(&ws.root) {
                        imported.push(rel.to_string_lossy().into_owned());
                    }
                }
                Err(e) => {
                    failed.push(ImportFailureDto {
                        path: source.clone(),
                        error: format!("Copy failed: {}", e),
                    });
                }
            }
        }
    }

    Ok(ImportResultDto { imported, failed })
}

/// Walk the workspace from `dir`, emitting `WorkspaceEntry` values relative to `base`.
///
/// Follows symlinks for both files and directories. Cycle detection: tracks the
/// canonical paths of directories already entered. Each symlinked directory
/// emits a `SymlinkDir` entry for the link itself (so the file tree can mark
/// it with an overlay icon) AND recurses into it (with cycle protection) so
/// its contents appear under the in-workspace symlinked path.
///
/// Broken symlinks (target does not exist) are logged and skipped.
///
/// Directories named in `ignore` are not descended into, whether real or
/// symlinked, and an ignored symlinked directory emits no `SymlinkDir`. Every
/// walker that feeds discovery (file tree, graph scan, watcher) must apply the
/// same `DirIgnore`, or the tree and the graph disagree.
pub(crate) fn walk_workspace(
    base: &std::path::Path,
    dir: &std::path::Path,
    ignore: &DirIgnore,
    out: &mut Vec<WorkspaceEntry>,
) {
    let mut visited: std::collections::HashSet<std::path::PathBuf> =
        std::collections::HashSet::new();
    if let Ok(canonical_dir) = std::fs::canonicalize(dir) {
        visited.insert(canonical_dir);
    }
    walk_workspace_inner(base, dir, ignore, out, &mut visited);
}

fn walk_workspace_inner(
    base: &std::path::Path,
    dir: &std::path::Path,
    ignore: &DirIgnore,
    out: &mut Vec<WorkspaceEntry>,
    visited: &mut std::collections::HashSet<std::path::PathBuf>,
) {
    let entries = match std::fs::read_dir(dir) {
        Ok(e) => e,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        let path = entry.path();

        // Skip the .brainmap dir explicitly (it's hidden but the walker sees it).
        if path.file_name().is_some_and(|n| n == ".brainmap") {
            continue;
        }

        // `DirEntry::file_type` does not follow symlinks and is answered from
        // the directory record, so regular entries cost no extra syscall.
        let file_type = match entry.file_type() {
            Ok(t) => t,
            Err(e) => {
                tracing::warn!(path = %path.display(), error = %e, "walk_workspace: file_type failed");
                continue;
            }
        };

        let rel = match path.strip_prefix(base) {
            Ok(r) => r.to_string_lossy().into_owned(),
            Err(_) => continue,
        };

        if file_type.is_symlink() {
            // Resolve target to determine kind and apply cycle detection.
            let canonical = match std::fs::canonicalize(&path) {
                Ok(c) => c,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                    tracing::warn!(path = %path.display(), "walk_workspace: skipping broken symlink");
                    continue;
                }
                Err(e) => {
                    tracing::error!(path = %path.display(), error = %e, "walk_workspace: canonicalize failed");
                    continue;
                }
            };

            // What kind of thing does the link resolve to?
            let target_meta = match std::fs::metadata(&path) {
                Ok(m) => m,
                Err(e) => {
                    tracing::warn!(path = %path.display(), error = %e, "walk_workspace: target metadata failed");
                    continue;
                }
            };

            if target_meta.is_dir() {
                if ignore.is_ignored_dir_name(&entry.file_name()) {
                    continue;
                }
                out.push(WorkspaceEntry::SymlinkDir(rel.clone()));
                if visited.insert(canonical) {
                    walk_workspace_inner(base, &path, ignore, out, visited);
                }
            } else if target_meta.is_file() {
                out.push(WorkspaceEntry::SymlinkFile(rel));
            }
            // Other types (block device, fifo, etc.) — skip.
        } else if file_type.is_dir() {
            if !ignore.is_ignored_dir_name(&entry.file_name()) {
                walk_workspace_inner(base, &path, ignore, out, visited);
            }
        } else if file_type.is_file() {
            out.push(WorkspaceEntry::File(rel));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn deduplicate_name_no_conflict() {
        let dir = TempDir::new().unwrap();
        assert_eq!(deduplicate_name(dir.path(), "photo.png"), "photo.png");
    }

    #[test]
    fn deduplicate_name_single_conflict() {
        let dir = TempDir::new().unwrap();
        std::fs::write(dir.path().join("photo.png"), b"").unwrap();
        assert_eq!(deduplicate_name(dir.path(), "photo.png"), "photo (1).png");
    }

    #[test]
    fn deduplicate_name_multiple_conflicts() {
        let dir = TempDir::new().unwrap();
        std::fs::write(dir.path().join("photo.png"), b"").unwrap();
        std::fs::write(dir.path().join("photo (1).png"), b"").unwrap();
        assert_eq!(deduplicate_name(dir.path(), "photo.png"), "photo (2).png");
    }

    #[test]
    fn deduplicate_name_no_extension() {
        let dir = TempDir::new().unwrap();
        std::fs::write(dir.path().join("Makefile"), b"").unwrap();
        assert_eq!(deduplicate_name(dir.path(), "Makefile"), "Makefile (1)");
    }

    #[test]
    fn deduplicate_name_dotfile() {
        let dir = TempDir::new().unwrap();
        std::fs::write(dir.path().join(".gitignore"), b"").unwrap();
        assert_eq!(deduplicate_name(dir.path(), ".gitignore"), ".gitignore (1)");
    }

    fn make_test_workspace(dir: &std::path::Path) -> Workspace {
        Workspace::open_or_init(dir).unwrap()
    }

    #[cfg(unix)]
    fn set_mode(path: &std::path::Path, mode: u32) {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode)).unwrap();
    }

    #[cfg(unix)]
    fn write_note(dir: &std::path::Path, rel: &str, id: u32, title: &str) {
        let content = format!("---\nid: 550e8400-e29b-41d4-a716-{id:012}\ntitle: {title}\ntype: concept\ncreated: 2025-01-15\nmodified: 2025-01-15\n---\n");
        std::fs::create_dir_all(dir.join(rel).parent().unwrap()).unwrap();
        std::fs::write(dir.join(rel), content).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn workspace_info_lists_the_files_that_could_not_be_read() {
        let dir = TempDir::new().unwrap();
        write_note(dir.path(), "a.md", 1, "A");
        set_mode(&dir.path().join("a.md"), 0o000);

        let info = workspace_info(&make_test_workspace(dir.path()));

        assert_eq!(info.read_failures.len(), 1);
        assert_eq!(info.read_failures[0].path, "a.md");
        assert!(!info.read_failures[0].stale);
        assert!(!info.read_failures[0].error.is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn write_raw_note_does_not_replace_a_version_that_was_not_read() {
        let dir = TempDir::new().unwrap();
        write_note(dir.path(), "a.md", 1, "Old");
        let ws = make_test_workspace(dir.path());
        write_note(dir.path(), "a.md", 1, "Newer on disk");
        set_mode(&dir.path().join("a.md"), 0o000);
        let mut ws = ws.reopen().unwrap();
        set_mode(&dir.path().join("a.md"), 0o644);

        let result = handle_write_raw_note(&mut ws, "a.md", "replaced");

        assert!(result.unwrap_err().contains("could not read a.md"));
        let on_disk = std::fs::read_to_string(dir.path().join("a.md")).unwrap();
        assert!(on_disk.contains("Newer on disk"));
    }

    #[test]
    fn import_files_empty_source() {
        let dir = TempDir::new().unwrap();
        let ws = make_test_workspace(dir.path());
        let result = handle_import_files(&ws, &[], "").unwrap();
        assert!(result.imported.is_empty());
        assert!(result.failed.is_empty());
    }

    #[test]
    fn import_files_single_file() {
        let ws_dir = TempDir::new().unwrap();
        let ws = make_test_workspace(ws_dir.path());

        // Create an external source file
        let src_dir = TempDir::new().unwrap();
        let src_file = src_dir.path().join("test.txt");
        std::fs::write(&src_file, "hello world").unwrap();

        let result =
            handle_import_files(&ws, &[src_file.to_string_lossy().into_owned()], "").unwrap();

        assert_eq!(result.imported, vec!["test.txt"]);
        assert!(result.failed.is_empty());
        assert_eq!(
            std::fs::read_to_string(ws_dir.path().join("test.txt")).unwrap(),
            "hello world"
        );
    }

    #[test]
    fn import_files_name_collision() {
        let ws_dir = TempDir::new().unwrap();
        let ws = make_test_workspace(ws_dir.path());

        // Pre-existing file in workspace
        std::fs::write(ws_dir.path().join("test.txt"), "existing").unwrap();

        // External source
        let src_dir = TempDir::new().unwrap();
        let src_file = src_dir.path().join("test.txt");
        std::fs::write(&src_file, "new content").unwrap();

        let result =
            handle_import_files(&ws, &[src_file.to_string_lossy().into_owned()], "").unwrap();

        assert_eq!(result.imported, vec!["test (1).txt"]);
        assert!(result.failed.is_empty());
        assert_eq!(
            std::fs::read_to_string(ws_dir.path().join("test (1).txt")).unwrap(),
            "new content"
        );
    }

    #[test]
    fn import_files_directory() {
        let ws_dir = TempDir::new().unwrap();
        let ws = make_test_workspace(ws_dir.path());

        // Create external directory with files
        let src_dir = TempDir::new().unwrap();
        let folder = src_dir.path().join("myfolder");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join("a.txt"), "aaa").unwrap();
        std::fs::write(folder.join("b.txt"), "bbb").unwrap();

        let result =
            handle_import_files(&ws, &[folder.to_string_lossy().into_owned()], "").unwrap();

        assert_eq!(result.imported.len(), 2);
        assert!(result.failed.is_empty());
        assert!(ws_dir.path().join("myfolder/a.txt").exists());
        assert!(ws_dir.path().join("myfolder/b.txt").exists());
    }

    #[test]
    fn import_files_target_brainmap_rejected() {
        let ws_dir = TempDir::new().unwrap();
        let ws = make_test_workspace(ws_dir.path());

        let src_dir = TempDir::new().unwrap();
        let src_file = src_dir.path().join("test.txt");
        std::fs::write(&src_file, "data").unwrap();

        let result =
            handle_import_files(&ws, &[src_file.to_string_lossy().into_owned()], ".brainmap");
        assert!(result.is_err());
        assert!(result.unwrap_err().contains(".brainmap"));
    }

    #[test]
    fn import_files_source_not_found() {
        let ws_dir = TempDir::new().unwrap();
        let ws = make_test_workspace(ws_dir.path());

        let result = handle_import_files(&ws, &["/nonexistent/file.txt".to_string()], "").unwrap();

        assert!(result.imported.is_empty());
        assert_eq!(result.failed.len(), 1);
        assert!(result.failed[0].error.contains("does not exist"));
    }

    #[test]
    fn import_files_source_inside_workspace() {
        let ws_dir = TempDir::new().unwrap();
        let ws = make_test_workspace(ws_dir.path());

        // Create a file inside the workspace
        let internal = ws_dir.path().join("internal.txt");
        std::fs::write(&internal, "data").unwrap();

        let result =
            handle_import_files(&ws, &[internal.to_string_lossy().into_owned()], "").unwrap();

        assert!(result.imported.is_empty());
        assert_eq!(result.failed.len(), 1);
        assert!(result.failed[0].error.contains("already inside"));
    }

    #[test]
    fn import_files_path_traversal_rejected() {
        let ws_dir = TempDir::new().unwrap();
        let ws = make_test_workspace(ws_dir.path());

        let src_dir = TempDir::new().unwrap();
        let src_file = src_dir.path().join("test.txt");
        std::fs::write(&src_file, "data").unwrap();

        let result =
            handle_import_files(&ws, &[src_file.to_string_lossy().into_owned()], "../escape");
        assert!(result.is_err());
    }

    // ── Helper to create a note with defaults ─────────────────────

    fn make_create_params(path: &str, title: &str, note_type: &str) -> CreateNoteParams {
        CreateNoteParams {
            path: path.to_string(),
            title: title.to_string(),
            note_type: note_type.to_string(),
            tags: vec![],
            status: None,
            source: None,
            summary: None,
            extra: std::collections::HashMap::new(),
            body: String::new(),
        }
    }

    // ── Note CRUD handlers ────────────────────────────────────────

    #[test]
    fn handle_create_note_and_read_back() {
        let dir = TempDir::new().unwrap();
        let mut ws = make_test_workspace(dir.path());

        let params = CreateNoteParams {
            path: "Concepts/Test Note.md".to_string(),
            title: "Test Note".to_string(),
            note_type: "concept".to_string(),
            tags: vec!["alpha".to_string(), "beta".to_string()],
            status: None,
            source: None,
            summary: Some("A test summary".to_string()),
            extra: std::collections::HashMap::new(),
            body: "Hello body".to_string(),
        };

        let created_path = handle_create_note(&mut ws, params).unwrap();
        assert_eq!(created_path, "Concepts/Test Note.md");

        let detail = handle_read_note(&ws, &created_path).unwrap();
        assert_eq!(detail.title, "Test Note");
        assert_eq!(detail.note_type, "concept");
        assert_eq!(detail.tags, vec!["alpha", "beta"]);
        assert_eq!(detail.summary.as_deref(), Some("A test summary"));
        assert_eq!(detail.body, "Hello body");
    }

    #[test]
    fn handle_create_note_duplicate_path_rejected() {
        let dir = TempDir::new().unwrap();
        let mut ws = make_test_workspace(dir.path());

        let params = make_create_params("Note.md", "First", "concept");
        handle_create_note(&mut ws, params).unwrap();

        let params2 = make_create_params("Note.md", "Second", "concept");
        let result = handle_create_note(&mut ws, params2);
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("Note.md"));
    }

    #[test]
    fn handle_update_note_changes_title() {
        let dir = TempDir::new().unwrap();
        let mut ws = make_test_workspace(dir.path());

        handle_create_note(
            &mut ws,
            make_create_params("Note.md", "Old Title", "concept"),
        )
        .unwrap();

        let update = UpdateNoteParams {
            path: "Note.md".to_string(),
            title: Some("New Title".to_string()),
            note_type: None,
            tags: None,
            status: None,
            source: None,
            summary: None,
            extra: None,
            body: None,
        };
        handle_update_note(&mut ws, update).unwrap();

        let detail = handle_read_note(&ws, "Note.md").unwrap();
        assert_eq!(detail.title, "New Title");
    }

    #[test]
    fn handle_delete_note_removes_from_workspace() {
        let dir = TempDir::new().unwrap();
        let mut ws = make_test_workspace(dir.path());

        handle_create_note(&mut ws, make_create_params("Note.md", "Doomed", "concept")).unwrap();

        // handle_delete_note calls trash::delete then ws.delete_note.
        // trash::delete works in test environments (macOS/Linux).
        handle_delete_note(&mut ws, "Note.md", true).unwrap();

        let result = handle_read_note(&ws, "Note.md");
        assert!(result.is_err());
    }

    #[test]
    fn handle_delete_note_nonexistent() {
        let dir = TempDir::new().unwrap();
        let mut ws = make_test_workspace(dir.path());

        // Core delete_note checks notes map first
        let result = ws.delete_note("nonexistent.md", true);
        assert!(result.is_err());
    }

    // ── Search / Graph handlers ───────────────────────────────────

    #[test]
    fn handle_search_returns_matching_results() {
        let dir = TempDir::new().unwrap();
        let mut ws = make_test_workspace(dir.path());

        let mut p1 = make_create_params("Alpha.md", "Alpha Centauri", "concept");
        p1.body = "Stars in the night sky".to_string();
        handle_create_note(&mut ws, p1).unwrap();

        let mut p2 = make_create_params("Beta.md", "Beta Carotene", "concept");
        p2.body = "Orange pigment in carrots".to_string();
        handle_create_note(&mut ws, p2).unwrap();

        let results = handle_search(
            &ws,
            SearchParams {
                query: "carrots".to_string(),
                note_type: None,
                tag: None,
                status: None,
            },
        )
        .unwrap();

        assert_eq!(results.len(), 1);
        assert_eq!(results[0].path, "Beta.md");
    }

    #[test]
    fn handle_get_topology_includes_created_notes() {
        let dir = TempDir::new().unwrap();
        let mut ws = make_test_workspace(dir.path());

        handle_create_note(&mut ws, make_create_params("A.md", "A", "concept")).unwrap();
        handle_create_note(&mut ws, make_create_params("B.md", "B", "concept")).unwrap();

        let topo = handle_get_topology(&ws);
        let note_nodes: Vec<_> = topo
            .nodes
            .iter()
            .filter(|n| n.note_type != "folder")
            .collect();
        assert_eq!(note_nodes.len(), 2);
    }

    #[test]
    fn handle_get_neighbors_returns_linked() {
        let dir = TempDir::new().unwrap();
        let mut ws = make_test_workspace(dir.path());

        handle_create_note(&mut ws, make_create_params("A.md", "A", "concept")).unwrap();
        handle_create_note(&mut ws, make_create_params("B.md", "B", "concept")).unwrap();
        ws.create_link("A.md", "B.md", "related_to", None).unwrap();

        let sub = handle_get_neighbors(
            &ws,
            NeighborsParams {
                path: "A.md".to_string(),
                depth: 1,
                direction: None,
                rel_filter: None,
            },
        )
        .unwrap();

        let paths: Vec<&str> = sub.nodes.iter().map(|n| n.path.as_str()).collect();
        assert!(paths.contains(&"A.md"));
        assert!(paths.contains(&"B.md"));
        assert!(!sub.edges.is_empty());
    }

    // ── Link handlers ─────────────────────────────────────────────

    #[test]
    fn handle_create_link_and_list() {
        let dir = TempDir::new().unwrap();
        let mut ws = make_test_workspace(dir.path());

        handle_create_note(&mut ws, make_create_params("Src.md", "Source", "concept")).unwrap();
        handle_create_note(&mut ws, make_create_params("Tgt.md", "Target", "concept")).unwrap();

        handle_create_link(
            &mut ws,
            LinkParams {
                source: "Src.md".to_string(),
                target: "Tgt.md".to_string(),
                rel: "related_to".to_string(),
                annotation: Some("test link".to_string()),
            },
        )
        .unwrap();

        let links = handle_list_links(
            &ws,
            ListLinksParams {
                path: "Src.md".to_string(),
                direction: "Outgoing".to_string(),
                rel_filter: None,
            },
        )
        .unwrap();

        assert_eq!(links.len(), 1);
        assert_eq!(links[0].target, "Tgt.md");
        assert_eq!(links[0].rel, "related_to");
    }

    #[test]
    fn handle_delete_link_removes_it() {
        let dir = TempDir::new().unwrap();
        let mut ws = make_test_workspace(dir.path());

        handle_create_note(&mut ws, make_create_params("A.md", "A", "concept")).unwrap();
        handle_create_note(&mut ws, make_create_params("B.md", "B", "concept")).unwrap();
        handle_create_link(
            &mut ws,
            LinkParams {
                source: "A.md".to_string(),
                target: "B.md".to_string(),
                rel: "related_to".to_string(),
                annotation: None,
            },
        )
        .unwrap();

        handle_delete_link(&mut ws, "A.md", "B.md", "related_to").unwrap();

        let links = handle_list_links(
            &ws,
            ListLinksParams {
                path: "A.md".to_string(),
                direction: "Outgoing".to_string(),
                rel_filter: None,
            },
        )
        .unwrap();
        assert!(links.is_empty());
    }

    // ── Read-only handlers ────────────────────────────────────────

    #[test]
    fn handle_get_stats_counts() {
        let dir = TempDir::new().unwrap();
        let mut ws = make_test_workspace(dir.path());

        handle_create_note(&mut ws, make_create_params("A.md", "A", "concept")).unwrap();
        handle_create_note(&mut ws, make_create_params("B.md", "B", "person")).unwrap();

        let stats = handle_get_stats(&ws);
        // node_count includes folder nodes from directory hierarchy
        assert!(stats.node_count >= 2);
        assert!(stats.nodes_by_type.contains_key("concept"));
        assert!(stats.nodes_by_type.contains_key("person"));
    }

    #[test]
    fn handle_list_nodes_with_type_filter() {
        let dir = TempDir::new().unwrap();
        let mut ws = make_test_workspace(dir.path());

        handle_create_note(&mut ws, make_create_params("A.md", "A", "concept")).unwrap();
        handle_create_note(&mut ws, make_create_params("B.md", "B", "person")).unwrap();
        handle_create_note(&mut ws, make_create_params("C.md", "C", "concept")).unwrap();

        let all = handle_list_nodes(
            &ws,
            ListNodesParams {
                note_type: None,
                tag: None,
                status: None,
            },
        );
        assert_eq!(all.len(), 3);

        let concepts = handle_list_nodes(
            &ws,
            ListNodesParams {
                note_type: Some("concept".to_string()),
                tag: None,
                status: None,
            },
        );
        assert_eq!(concepts.len(), 2);
    }

    #[test]
    fn handle_get_node_summary_returns_details() {
        let dir = TempDir::new().unwrap();
        let mut ws = make_test_workspace(dir.path());

        let mut params = make_create_params("Info.md", "My Info", "concept");
        params.summary = Some("brief summary".to_string());
        handle_create_note(&mut ws, params).unwrap();

        let summary = handle_get_node_summary(&ws, "Info.md").unwrap();
        assert_eq!(summary.path, "Info.md");
        assert_eq!(summary.title, "My Info");
        assert_eq!(summary.note_type, "concept");
        assert_eq!(summary.summary.as_deref(), Some("brief summary"));
    }

    // ── Plain file handlers ───────────────────────────────────────

    #[test]
    fn handle_read_write_plain_file() {
        let dir = TempDir::new().unwrap();
        let ws = make_test_workspace(dir.path());

        handle_create_plain_file(&ws, "data.txt", Some("initial")).unwrap();
        handle_write_plain_file(&ws, "data.txt", "updated content").unwrap();

        let result = handle_read_plain_file(&ws, "data.txt").unwrap();
        assert_eq!(result.body, "updated content");
        assert!(!result.binary);
    }

    #[test]
    fn read_plain_file_accepts_exactly_max_size() {
        let dir = TempDir::new().unwrap();
        let ws = make_test_workspace(dir.path());

        let rel = "exactly_max.bin";
        let f = std::fs::File::create(dir.path().join(rel)).unwrap();
        f.set_len(MAX_PLAIN_FILE_SIZE_BYTES).unwrap();

        let result = handle_read_plain_file(&ws, rel).unwrap();
        assert_eq!(result.body.len() as u64, MAX_PLAIN_FILE_SIZE_BYTES);
    }

    #[test]
    fn read_plain_file_rejects_one_byte_over() {
        let dir = TempDir::new().unwrap();
        let ws = make_test_workspace(dir.path());

        let rel = "over_max.bin";
        let f = std::fs::File::create(dir.path().join(rel)).unwrap();
        f.set_len(MAX_PLAIN_FILE_SIZE_BYTES + 1).unwrap();

        let err = handle_read_plain_file(&ws, rel).unwrap_err();
        assert!(
            err.contains(PLAIN_FILE_TOO_LARGE_TAG),
            "error missing tag: {}",
            err
        );
    }

    #[test]
    fn read_csv_file_accepts_small_file() {
        let dir = TempDir::new().unwrap();
        let ws = make_test_workspace(dir.path());

        std::fs::write(dir.path().join("data.csv"), "a,b,c\n1,2,3\n").unwrap();

        let result = handle_read_csv_file(&ws, "data.csv").unwrap();
        assert_eq!(result.body, "a,b,c\n1,2,3\n");
        assert!(!result.binary);
    }

    #[test]
    fn read_csv_file_accepts_tsv() {
        let dir = TempDir::new().unwrap();
        let ws = make_test_workspace(dir.path());

        std::fs::write(dir.path().join("data.tsv"), "a\tb\n1\t2\n").unwrap();

        let result = handle_read_csv_file(&ws, "data.tsv").unwrap();
        assert_eq!(result.body, "a\tb\n1\t2\n");
    }

    #[test]
    fn read_csv_file_rejects_non_csv_extension() {
        let dir = TempDir::new().unwrap();
        let ws = make_test_workspace(dir.path());

        std::fs::write(dir.path().join("notes.txt"), "hello").unwrap();

        let err = handle_read_csv_file(&ws, "notes.txt").unwrap_err();
        assert!(
            err.contains("Not a CSV/TSV file"),
            "unexpected error: {}",
            err
        );
    }

    #[test]
    fn read_csv_file_accepts_exactly_max_size() {
        let dir = TempDir::new().unwrap();
        let ws = make_test_workspace(dir.path());

        let rel = "exactly_max.csv";
        let f = std::fs::File::create(dir.path().join(rel)).unwrap();
        f.set_len(MAX_CSV_FILE_SIZE_BYTES).unwrap();

        let result = handle_read_csv_file(&ws, rel).unwrap();
        assert_eq!(result.body.len() as u64, MAX_CSV_FILE_SIZE_BYTES);
    }

    #[test]
    fn read_csv_file_rejects_one_byte_over() {
        let dir = TempDir::new().unwrap();
        let ws = make_test_workspace(dir.path());

        let rel = "over_max.csv";
        let f = std::fs::File::create(dir.path().join(rel)).unwrap();
        f.set_len(MAX_CSV_FILE_SIZE_BYTES + 1).unwrap();

        let err = handle_read_csv_file(&ws, rel).unwrap_err();
        assert!(
            err.contains(CSV_FILE_TOO_LARGE_TAG),
            "error missing tag: {}",
            err
        );
    }

    #[test]
    fn read_csv_file_accepts_empty_file() {
        let dir = TempDir::new().unwrap();
        let ws = make_test_workspace(dir.path());

        std::fs::write(dir.path().join("empty.csv"), "").unwrap();

        let result = handle_read_csv_file(&ws, "empty.csv").unwrap();
        assert_eq!(result.body, "");
        assert!(!result.binary);
    }

    #[test]
    fn read_csv_file_flags_non_utf8_as_binary() {
        let dir = TempDir::new().unwrap();
        let ws = make_test_workspace(dir.path());

        // Invalid UTF-8 byte sequence.
        std::fs::write(dir.path().join("bad.csv"), &[0xFFu8, 0xFE, 0x00]).unwrap();

        let result = handle_read_csv_file(&ws, "bad.csv").unwrap();
        assert!(result.binary);
        assert_eq!(result.body, "");
    }

    #[test]
    fn read_csv_file_accepts_uppercase_extension() {
        let dir = TempDir::new().unwrap();
        let ws = make_test_workspace(dir.path());

        std::fs::write(dir.path().join("DATA.CSV"), "a,b\n").unwrap();

        let result = handle_read_csv_file(&ws, "DATA.CSV").unwrap();
        assert_eq!(result.body, "a,b\n");
    }

    #[test]
    fn read_csv_file_rejects_path_traversal() {
        let dir = TempDir::new().unwrap();
        let ws = make_test_workspace(dir.path());

        let err = handle_read_csv_file(&ws, "../outside.csv").unwrap_err();
        assert!(
            err.contains("escapes workspace")
                || err.contains("traversal")
                || err.contains("outside"),
            "expected traversal rejection, got: {}",
            err
        );
    }

    #[cfg(unix)]
    #[test]
    fn read_csv_file_follows_symlink() {
        // After symlink support landed, CSVs reachable via symlinked paths
        // (e.g., a CSV inside a symlinked directory) are explicitly supported.
        // The 50 MB cap still applies to the resolved file. Path-traversal
        // via `..` is still blocked by `validate_relative_path`.
        let dir = TempDir::new().unwrap();
        let ws = make_test_workspace(dir.path());

        let target = dir.path().join("real.csv");
        std::fs::write(&target, "a,b,c\n1,2,3\n").unwrap();
        let link = dir.path().join("via_link.csv");
        std::os::unix::fs::symlink(&target, &link).unwrap();

        let result = handle_read_csv_file(&ws, "via_link.csv").unwrap();
        assert_eq!(result.body, "a,b,c\n1,2,3\n");
        assert!(!result.binary);
    }

    #[cfg(unix)]
    #[test]
    fn read_csv_file_follows_symlink_outside_workspace() {
        // Mirrors the user's actual case (OneDrive symlink): a `.csv` symlink
        // inside the workspace whose target is outside the workspace root.
        // Per the documented "total access" intent, this is supported.
        // Threat model: workspace contents are trusted — a malicious symlink
        // dropped into the workspace is the same attack vector as a malicious
        // file dropped into it.
        let outer = TempDir::new().unwrap();
        let workspace = outer.path().join("ws");
        let external_dir = outer.path().join("external");
        std::fs::create_dir(&workspace).unwrap();
        std::fs::create_dir(&external_dir).unwrap();

        let target = external_dir.join("data.csv");
        std::fs::write(&target, "x,y\n10,20\n").unwrap();
        let ws = make_test_workspace(&workspace);
        std::os::unix::fs::symlink(&target, workspace.join("via_external.csv")).unwrap();

        let result = handle_read_csv_file(&ws, "via_external.csv").unwrap();
        assert_eq!(result.body, "x,y\n10,20\n");
    }

    #[test]
    fn handle_create_plain_file_exists() {
        let dir = TempDir::new().unwrap();
        let ws = make_test_workspace(dir.path());

        handle_create_plain_file(&ws, "file.txt", None).unwrap();
        assert!(dir.path().join("file.txt").exists());

        // Creating again should fail
        let result = handle_create_plain_file(&ws, "file.txt", None);
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("already exists"));
    }

    #[test]
    fn handle_move_plain_file_relocates() {
        let dir = TempDir::new().unwrap();
        let ws = make_test_workspace(dir.path());

        handle_create_plain_file(&ws, "old.txt", Some("payload")).unwrap();
        handle_move_plain_file(&ws, "old.txt", "subdir/new.txt").unwrap();

        assert!(!dir.path().join("old.txt").exists());
        assert_eq!(
            std::fs::read_to_string(dir.path().join("subdir/new.txt")).unwrap(),
            "payload"
        );
    }

    // ── Move / folder handlers ────────────────────────────────────

    #[test]
    fn handle_move_note_rewrites_backlinks() {
        let dir = TempDir::new().unwrap();
        let mut ws = make_test_workspace(dir.path());

        handle_create_note(&mut ws, make_create_params("A.md", "A", "concept")).unwrap();
        handle_create_note(&mut ws, make_create_params("B.md", "B", "concept")).unwrap();
        // B links to A
        ws.create_link("B.md", "A.md", "related_to", None).unwrap();

        let result = handle_move_note(&mut ws, "A.md", "Moved/A.md").unwrap();
        assert_eq!(result.new_path, "Moved/A.md");

        // B's link should have been rewritten to point to the new path
        let b_detail = handle_read_note(&ws, "B.md").unwrap();
        let targets: Vec<&str> = b_detail.links.iter().map(|l| l.target.as_str()).collect();
        assert!(targets.contains(&"Moved/A.md"));
        assert!(result.rewritten_paths.contains(&"B.md".to_string()));
    }

    #[test]
    fn handle_delete_folder_removes_contents() {
        let dir = TempDir::new().unwrap();
        let mut ws = make_test_workspace(dir.path());

        handle_create_note(&mut ws, make_create_params("Sub/One.md", "One", "concept")).unwrap();
        handle_create_note(&mut ws, make_create_params("Sub/Two.md", "Two", "concept")).unwrap();

        let result = handle_delete_folder(&mut ws, "Sub", true).unwrap();
        assert_eq!(result.deleted_paths.len(), 2);

        // Both notes should be gone
        assert!(handle_read_note(&ws, "Sub/One.md").is_err());
        assert!(handle_read_note(&ws, "Sub/Two.md").is_err());
    }

    // ── Error paths ───────────────────────────────────────────────

    #[test]
    fn handle_read_note_missing() {
        let dir = TempDir::new().unwrap();
        let ws = make_test_workspace(dir.path());

        let result = handle_read_note(&ws, "nonexistent.md");
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("nonexistent.md"));
    }

    #[test]
    fn handle_open_workspace_nonexistent_creates() {
        let dir = TempDir::new().unwrap();
        let fresh = dir.path().join("brand_new");
        // open_or_init should create and initialize the workspace
        let (ws, info) = handle_open_workspace(fresh.to_str().unwrap()).unwrap();
        assert!(info.node_count == 0 || info.node_count >= 0); // just verifying it succeeds
        assert!(ws.root.exists());
        assert!(fresh.join(".brainmap").exists());
    }

    #[test]
    fn ensure_workspace_dir_creates_only_when_allowed() {
        let dir = TempDir::new().unwrap();
        let missing = dir.path().join("gone");
        let path = missing.to_str().unwrap();

        let err = ensure_workspace_dir(path, false).unwrap_err();
        assert!(err.contains("Folder not found"), "{err}");
        assert!(!missing.exists());

        ensure_workspace_dir(path, true).unwrap();
        assert!(missing.is_dir());
        ensure_workspace_dir(path, false).unwrap();
    }

    // ── Path validation ───────────────────────────────────────────

    #[test]
    fn validate_relative_path_rejects_traversal() {
        let dir = TempDir::new().unwrap();
        let result = validate_relative_path(dir.path(), "../etc/passwd");
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("escapes workspace root"));
    }

    #[test]
    fn validate_relative_path_accepts_normal() {
        let dir = TempDir::new().unwrap();
        let result = validate_relative_path(dir.path(), "Concepts/Note.md");
        assert!(result.is_ok());
        let resolved = result.unwrap();
        assert!(resolved.starts_with(dir.path()));
        assert!(resolved.ends_with("Concepts/Note.md"));
    }

    #[test]
    fn validate_relative_path_rejects_absolute() {
        let dir = TempDir::new().unwrap();
        let result = validate_relative_path(dir.path(), "/etc/passwd");
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("must be relative"));
    }

    // ── Symlink handling ──────────────────────────────────────────

    /// Helper that mirrors the structure of `sample_note` in workspace.rs::tests.
    #[cfg(unix)]
    fn write_test_note(path: &std::path::Path, id: &str, title: &str) {
        let body = format!(
            r#"---
id: "{id}"
title: "{title}"
type: concept
created: 2025-01-15
modified: 2025-01-15
---
Body.
"#
        );
        std::fs::write(path, body).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn delete_folder_on_symlink_removes_only_link() {
        // Layout: a workspace with a symlink to an external dir holding a note.
        // After `handle_delete_folder("linked", true)` the symlink entry is gone
        // but the external file MUST still exist.
        let outer = TempDir::new().unwrap();
        let workspace = outer.path().join("workspace");
        let external = outer.path().join("external");
        std::fs::create_dir(&workspace).unwrap();
        std::fs::create_dir(&external).unwrap();
        write_test_note(
            &external.join("ext.md"),
            "550e8400-e29b-41d4-a716-446655440100",
            "External",
        );
        // Init workspace BEFORE creating the symlink so .brainmap exists,
        // then create the link and re-open so the note is indexed.
        Workspace::open_or_init(&workspace).unwrap();
        std::os::unix::fs::symlink(&external, workspace.join("linked")).unwrap();
        let mut ws = Workspace::open(&workspace).unwrap();
        assert!(
            ws.notes
                .contains_key(&brainmap_core::model::RelativePath::new("linked/ext.md")),
            "indexed notes: {:?}",
            ws.notes.keys().collect::<Vec<_>>()
        );

        let result = handle_delete_folder(&mut ws, "linked", true).unwrap();
        assert_eq!(result.deleted_paths, vec!["linked/ext.md".to_string()]);

        // Symlink itself is gone.
        assert!(
            std::fs::symlink_metadata(workspace.join("linked")).is_err(),
            "symlink should be removed"
        );
        // External target's content is untouched.
        assert!(
            external.join("ext.md").exists(),
            "external target file must NOT be deleted"
        );
        // Workspace state forgot the symlinked note.
        assert!(!ws
            .notes
            .contains_key(&brainmap_core::model::RelativePath::new("linked/ext.md")));
    }

    #[cfg(unix)]
    #[test]
    fn delete_folder_with_inner_symlink_unhooks_link_only() {
        // Layout:
        //   workspace/parent/inner_link -> external_target/
        //   workspace/parent/foo.md
        // delete_folder("parent") removes parent/ and the link inside, but leaves external_target intact.
        let outer = TempDir::new().unwrap();
        let workspace = outer.path().join("workspace");
        let external = outer.path().join("external_target");
        std::fs::create_dir(&workspace).unwrap();
        std::fs::create_dir(&external).unwrap();
        std::fs::write(external.join("preserved.txt"), b"do not delete").unwrap();

        Workspace::open_or_init(&workspace).unwrap();
        std::fs::create_dir(workspace.join("parent")).unwrap();
        write_test_note(
            &workspace.join("parent/foo.md"),
            "550e8400-e29b-41d4-a716-446655440101",
            "Foo",
        );
        std::os::unix::fs::symlink(&external, workspace.join("parent/inner_link")).unwrap();
        let mut ws = Workspace::open(&workspace).unwrap();

        let result = handle_delete_folder(&mut ws, "parent", true).unwrap();
        assert!(result.deleted_paths.contains(&"parent/foo.md".to_string()));

        // External target's content untouched.
        assert!(external.join("preserved.txt").exists());
        // The inner link entry is removed (whole parent dir likely cleaned up).
        assert!(std::fs::symlink_metadata(workspace.join("parent/inner_link")).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn list_workspace_files_includes_symlinked_dir_contents() {
        let outer = TempDir::new().unwrap();
        let workspace = outer.path().join("ws");
        let external = outer.path().join("ext");
        std::fs::create_dir(&workspace).unwrap();
        std::fs::create_dir_all(external.join("sub")).unwrap();
        write_test_note(
            &external.join("a.md"),
            "550e8400-e29b-41d4-a716-446655440102",
            "A",
        );
        write_test_note(
            &external.join("sub/b.md"),
            "550e8400-e29b-41d4-a716-446655440103",
            "B",
        );

        Workspace::open_or_init(&workspace).unwrap();
        std::os::unix::fs::symlink(&external, workspace.join("external_link")).unwrap();
        let ws = Workspace::open(&workspace).unwrap();

        let files = handle_list_workspace_files(&ws);
        assert!(
            files.contains(&"external_link/a.md".to_string()),
            "files: {:?}",
            files
        );
        assert!(
            files.contains(&"external_link/sub/b.md".to_string()),
            "files: {:?}",
            files
        );

        let symlinks = handle_list_workspace_symlinks(&ws);
        assert_eq!(symlinks, vec!["external_link".to_string()]);
    }

    #[cfg(unix)]
    #[test]
    fn list_workspace_files_breaks_symlink_cycles() {
        let outer = TempDir::new().unwrap();
        let workspace = outer.path().join("ws");
        std::fs::create_dir(&workspace).unwrap();
        Workspace::open_or_init(&workspace).unwrap();
        // Symlink in the workspace pointing at the workspace itself — perfect cycle.
        std::os::unix::fs::symlink(&workspace, workspace.join("loop")).unwrap();

        let ws = Workspace::open(&workspace).unwrap();
        // If cycle detection is broken this would never terminate.
        let files = handle_list_workspace_files(&ws);
        let symlinks = handle_list_workspace_symlinks(&ws);
        // No regular files in the workspace; the loop directory should appear once.
        assert!(files.is_empty(), "files: {:?}", files);
        assert_eq!(symlinks, vec!["loop".to_string()]);
    }

    #[cfg(unix)]
    #[test]
    fn delete_folder_with_inner_symlink_preserves_tracked_notes_at_target() {
        // Layout:
        //   workspace/parent/inner_link -> external_target/
        //   external_target/note.md  (a tracked BrainMap note)
        // delete_folder("parent") removes parent/, including inner_link, but
        // MUST leave external_target/note.md intact on disk. The note's graph
        // entry (keyed under "parent/inner_link/note.md") is detached.
        //
        // Regression test for code-review finding #5: the regular delete
        // branch was using `ws.delete_note` for notes whose absolute path
        // crossed an inner symlink, which trashed the target file.
        let outer = TempDir::new().unwrap();
        let workspace = outer.path().join("workspace");
        let external = outer.path().join("external_target");
        std::fs::create_dir(&workspace).unwrap();
        std::fs::create_dir(&external).unwrap();
        write_test_note(
            &external.join("note.md"),
            "550e8400-e29b-41d4-a716-446655440200",
            "External Note",
        );

        Workspace::open_or_init(&workspace).unwrap();
        std::fs::create_dir(workspace.join("parent")).unwrap();
        std::os::unix::fs::symlink(&external, workspace.join("parent/inner_link")).unwrap();
        let mut ws = Workspace::open(&workspace).unwrap();
        // Sanity: the note should be indexed under the symlink-prefixed path.
        assert!(ws
            .notes
            .contains_key(&brainmap_core::model::RelativePath::new(
                "parent/inner_link/note.md"
            )));

        let _ = handle_delete_folder(&mut ws, "parent", true).unwrap();

        // The parent dir is gone (link entry inside it removed too).
        assert!(!workspace.join("parent").exists());
        // The external target's file MUST survive — this is the bug surface.
        assert!(
            external.join("note.md").exists(),
            "external target's tracked note must NOT be deleted via the inner symlink"
        );
        // Workspace state forgot the symlinked note.
        assert!(!ws
            .notes
            .contains_key(&brainmap_core::model::RelativePath::new(
                "parent/inner_link/note.md"
            )));
    }

    #[cfg(unix)]
    #[test]
    fn delete_folder_with_internal_symlink_cycle() {
        // Layout:
        //   ws/a/link_to_b -> ../b/
        //   ws/b/file.txt
        // delete_folder("a") removes a/, including the link entry inside it,
        // but does not touch b/file.txt.
        let outer = TempDir::new().unwrap();
        let workspace = outer.path().join("ws");
        std::fs::create_dir(&workspace).unwrap();
        std::fs::create_dir(workspace.join("a")).unwrap();
        std::fs::create_dir(workspace.join("b")).unwrap();
        std::fs::write(workspace.join("b/file.txt"), b"keep me").unwrap();
        Workspace::open_or_init(&workspace).unwrap();
        std::os::unix::fs::symlink("../b", workspace.join("a/link_to_b")).unwrap();

        let mut ws = Workspace::open(&workspace).unwrap();
        let _ = handle_delete_folder(&mut ws, "a", true).unwrap();

        // The 'a' dir, including the symlink entry, is gone.
        assert!(!workspace.join("a").exists());
        // 'b' and its file survive.
        assert!(workspace.join("b/file.txt").exists());
    }

    // ── Ignored directories ───────────────────────────────────────────────

    fn workspace_with_files(files: &[&str]) -> (TempDir, Workspace) {
        let dir = TempDir::new().unwrap();
        Workspace::open_or_init(dir.path()).unwrap();
        for rel in files {
            let path = dir.path().join(rel);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, "x").unwrap();
        }
        let ws = Workspace::open(dir.path()).unwrap();
        (dir, ws)
    }

    fn append_config_list(root: &std::path::Path, key: &str, entries: &[&str]) {
        let config_path = root.join(".brainmap/config.yaml");
        let mut yaml = std::fs::read_to_string(&config_path).unwrap();
        yaml.push_str(&format!("{key}:\n"));
        for e in entries {
            yaml.push_str(&format!("- '{e}'\n"));
        }
        std::fs::write(config_path, yaml).unwrap();
    }

    #[test]
    fn list_workspace_files_omits_ignored_directories() {
        let (_dir, ws) = workspace_with_files(&[
            "notes/a.txt",
            "node_modules/pkg/index.js",
            "proj/sub/node_modules/dep/x.js",
            "proj/sub/kept.csv",
            "proj/node_modules.txt",
        ]);

        let files = handle_list_workspace_files(&ws);

        assert_eq!(
            files,
            vec!["notes/a.txt", "proj/node_modules.txt", "proj/sub/kept.csv"]
        );
    }

    #[test]
    fn list_workspace_files_keeps_a_file_named_like_an_ignored_directory() {
        let (_dir, ws) = workspace_with_files(&["tools/venv"]);

        let files = handle_list_workspace_files(&ws);

        assert_eq!(files, vec!["tools/venv"]);
    }

    #[test]
    fn list_workspace_files_honors_ignore_and_unignore_dirs_from_config() {
        let (dir, _) = workspace_with_files(&[
            "target/release/bin",
            "node_modules/pkg/index.js",
            "kept.txt",
        ]);
        append_config_list(dir.path(), "ignore_dirs", &["target"]);
        append_config_list(dir.path(), "unignore_dirs", &["node_modules"]);
        let ws = Workspace::open(dir.path()).unwrap();

        let files = handle_list_workspace_files(&ws);

        assert_eq!(files, vec!["kept.txt", "node_modules/pkg/index.js"]);
    }

    #[cfg(unix)]
    #[test]
    fn list_workspace_skips_a_symlinked_directory_with_an_ignored_name() {
        let outer = TempDir::new().unwrap();
        let workspace = outer.path().join("ws");
        let external = outer.path().join("ext");
        std::fs::create_dir(&workspace).unwrap();
        std::fs::create_dir(&external).unwrap();
        std::fs::write(external.join("dep.js"), "x").unwrap();
        Workspace::open_or_init(&workspace).unwrap();
        std::os::unix::fs::symlink(&external, workspace.join("node_modules")).unwrap();
        std::os::unix::fs::symlink(&external, workspace.join("linked")).unwrap();
        let ws = Workspace::open(&workspace).unwrap();

        let files = handle_list_workspace_files(&ws);
        let symlinks = handle_list_workspace_symlinks(&ws);

        assert_eq!(files, vec!["linked/dep.js"]);
        assert_eq!(symlinks, vec!["linked"]);
    }

    #[cfg(unix)]
    #[test]
    fn list_workspace_keeps_a_symlink_to_a_file_with_an_ignored_name() {
        let outer = TempDir::new().unwrap();
        let workspace = outer.path().join("ws");
        std::fs::create_dir(&workspace).unwrap();
        std::fs::write(outer.path().join("real.txt"), "x").unwrap();
        Workspace::open_or_init(&workspace).unwrap();
        std::os::unix::fs::symlink(outer.path().join("real.txt"), workspace.join("venv")).unwrap();
        let ws = Workspace::open(&workspace).unwrap();

        let files = handle_list_workspace_files(&ws);

        assert_eq!(files, vec!["venv"]);
    }

    #[cfg(unix)]
    #[test]
    fn list_workspace_walks_a_plain_link_into_an_ignored_directory() {
        // The rule is about the name being descended into, not the target path.
        let outer = TempDir::new().unwrap();
        let workspace = outer.path().join("ws");
        std::fs::create_dir_all(workspace.join("node_modules/pkg")).unwrap();
        std::fs::write(workspace.join("node_modules/pkg/index.js"), "x").unwrap();
        Workspace::open_or_init(&workspace).unwrap();
        std::os::unix::fs::symlink("node_modules/pkg", workspace.join("vendored")).unwrap();
        let ws = Workspace::open(&workspace).unwrap();

        let files = handle_list_workspace_files(&ws);
        let symlinks = handle_list_workspace_symlinks(&ws);

        assert_eq!(files, vec!["vendored/index.js"]);
        assert_eq!(symlinks, vec!["vendored"]);
    }

    #[cfg(unix)]
    #[test]
    fn list_workspace_symlinks_omits_links_inside_ignored_directories() {
        let outer = TempDir::new().unwrap();
        let workspace = outer.path().join("ws");
        let external = outer.path().join("ext");
        std::fs::create_dir_all(workspace.join("proj/node_modules")).unwrap();
        std::fs::create_dir(&external).unwrap();
        Workspace::open_or_init(&workspace).unwrap();
        std::os::unix::fs::symlink(&external, workspace.join("proj/node_modules/dep")).unwrap();
        let ws = Workspace::open(&workspace).unwrap();

        let symlinks = handle_list_workspace_symlinks(&ws);

        assert!(symlinks.is_empty(), "symlinks: {:?}", symlinks);
    }

    #[test]
    fn collect_folder_files_omits_ignored_subdirectories() {
        let (dir, ws) = workspace_with_files(&[
            "proj/src/main.py",
            "proj/node_modules/pkg/index.js",
            "other/x.txt",
        ]);
        let mut files = Vec::new();

        collect_folder_files(
            dir.path(),
            &dir.path().join("proj"),
            &ws.config.dir_ignore(),
            &mut files,
        );

        assert_eq!(files, vec!["proj/src/main.py"]);
    }

    #[test]
    fn create_plain_file_inside_an_ignored_directory_is_rejected() {
        let (dir, ws) = workspace_with_files(&[]);

        let result = handle_create_plain_file(&ws, "proj/node_modules/x.txt", None);

        assert!(result.unwrap_err().contains("ignored folder"));
        assert!(!dir.path().join("proj").exists());
    }

    #[test]
    fn move_plain_file_into_an_ignored_directory_is_rejected() {
        let (dir, ws) = workspace_with_files(&["data.txt"]);

        let result = handle_move_plain_file(&ws, "data.txt", "node_modules/data.txt");

        assert!(result.unwrap_err().contains("ignored folder"));
        assert!(dir.path().join("data.txt").exists());
        assert!(!dir.path().join("node_modules").exists());
    }

    #[test]
    fn write_plain_file_creates_nothing_inside_an_ignored_directory() {
        let (dir, ws) = workspace_with_files(&["node_modules/pkg/existing.txt"]);

        let created = handle_write_plain_file(&ws, "node_modules/pkg/new.txt", "x");
        let saved = handle_write_plain_file(&ws, "node_modules/pkg/existing.txt", "edited");

        assert!(created.unwrap_err().contains("ignored folder"));
        assert!(!dir.path().join("node_modules/pkg/new.txt").exists());
        assert!(saved.is_ok());
        assert_eq!(
            std::fs::read_to_string(dir.path().join("node_modules/pkg/existing.txt")).unwrap(),
            "edited"
        );
    }

    #[test]
    fn import_into_an_ignored_directory_is_rejected() {
        let (dir, ws) = workspace_with_files(&[]);
        let source = TempDir::new().unwrap();
        std::fs::write(source.path().join("a.txt"), "x").unwrap();
        let sources = vec![source.path().join("a.txt").to_string_lossy().into_owned()];

        let result = handle_import_files(&ws, &sources, "proj/node_modules");

        assert!(result.unwrap_err().contains("ignored folder"));
        assert!(!dir.path().join("proj").exists());
    }

    #[test]
    fn import_of_a_folder_with_an_ignored_name_fails_for_that_source_only() {
        let (dir, ws) = workspace_with_files(&[]);
        let source = TempDir::new().unwrap();
        std::fs::create_dir_all(source.path().join("node_modules/pkg")).unwrap();
        std::fs::write(source.path().join("node_modules/pkg/index.js"), "x").unwrap();
        std::fs::write(source.path().join("notes.txt"), "x").unwrap();
        let sources = vec![
            source
                .path()
                .join("node_modules")
                .to_string_lossy()
                .into_owned(),
            source
                .path()
                .join("notes.txt")
                .to_string_lossy()
                .into_owned(),
        ];

        let result = handle_import_files(&ws, &sources, "").unwrap();

        assert_eq!(result.imported, vec!["notes.txt"]);
        assert_eq!(result.failed.len(), 1);
        assert!(result.failed[0].error.contains("ignored folder name"));
        assert!(!dir.path().join("node_modules").exists());
    }

    #[test]
    fn reject_ignored_path_treats_directories_and_files_differently() {
        let (_dir, ws) = workspace_with_files(&[]);

        assert!(reject_ignored_path(&ws, "proj/node_modules", true).is_err());
        assert!(reject_ignored_path(&ws, "proj/node_modules", false).is_ok());
        assert!(reject_ignored_path(&ws, "proj/src", true).is_ok());
    }

    // ── LaTeX build planning ──────────────────────────────────────────────

    const TEX_ROOT_DOC: &str = "\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}\n";
    const TEX_SECTION: &str = "\\section{One}\nText.\n";

    fn workspace_with_tex(files: &[(&str, &str)]) -> (TempDir, Workspace) {
        let dir = TempDir::new().unwrap();
        Workspace::open_or_init(dir.path()).unwrap();
        for (rel, content) in files {
            let path = dir.path().join(rel);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, content).unwrap();
        }
        let ws = Workspace::open(dir.path()).unwrap();
        (dir, ws)
    }

    #[test]
    fn plan_tex_build_uses_a_file_with_documentclass_as_its_own_root() {
        let (_dir, ws) = workspace_with_tex(&[(
            "book/main.tex",
            "\\documentclass{article}\n\\usepackage{fontspec}\n\\begin{document}\n\\end{document}\n",
        )]);

        let plan = handle_plan_tex_build(&ws, "book/main.tex").unwrap();

        assert_eq!(plan.root_rel, "book/main.tex");
        assert_eq!(plan.root_abs, ws.root.join("book/main.tex"));
        assert_eq!(plan.engine, tex_build::TexEngine::LuaLatex);
    }

    #[test]
    fn plan_tex_build_follows_a_root_comment_into_the_parent_folder() {
        let (_dir, ws) = workspace_with_tex(&[
            (
                "book/main.tex",
                "% !TEX program = xelatex\n\\documentclass{article}\n",
            ),
            ("book/other.tex", TEX_ROOT_DOC),
            (
                "book/sections/one.tex",
                "% !TEX root = ../main.tex\n\\section{One}\n",
            ),
        ]);

        let plan = handle_plan_tex_build(&ws, "book/sections/one.tex").unwrap();

        assert_eq!(plan.root_rel, "book/main.tex");
        assert_eq!(plan.engine, tex_build::TexEngine::XeLatex);
    }

    #[test]
    fn plan_tex_build_accepts_a_self_referencing_root_comment_without_documentclass() {
        let (_dir, ws) = workspace_with_tex(&[(
            "main.tex",
            "% !TEX root = main.tex\n\\input{preamble}\n\\begin{document}\n\\end{document}\n",
        )]);

        let plan = handle_plan_tex_build(&ws, "main.tex").unwrap();

        assert_eq!(plan.root_rel, "main.tex");
    }

    #[test]
    fn plan_tex_build_builds_the_only_sibling_root_for_a_section_file() {
        let (_dir, ws) = workspace_with_tex(&[
            ("tex/main.tex", "\\documentclass{article}\n\\directlua{}\n"),
            ("tex/01-intro.tex", TEX_SECTION),
            ("tex/02-method.tex", TEX_SECTION),
            ("tex/notes.txt", "\\documentclass{article}"),
        ]);

        let plan = handle_plan_tex_build(&ws, "tex/01-intro.tex").unwrap();

        assert_eq!(plan.root_rel, "tex/main.tex");
        assert_eq!(plan.engine, tex_build::TexEngine::LuaLatex);
    }

    #[test]
    fn plan_tex_build_rejects_a_section_file_with_several_sibling_roots() {
        let (_dir, ws) = workspace_with_tex(&[
            ("tex/b.tex", TEX_ROOT_DOC),
            ("tex/a.tex", TEX_ROOT_DOC),
            ("tex/section.tex", TEX_SECTION),
        ]);

        let err = handle_plan_tex_build(&ws, "tex/section.tex").unwrap_err();

        assert!(err.starts_with("TEX_NOT_ROOT: "), "{err}");
        assert!(err.contains("(a.tex, b.tex)"), "{err}");
    }

    #[test]
    fn plan_tex_build_names_at_most_five_candidate_roots() {
        let mut files: Vec<(String, &str)> = (1..=8)
            .map(|i| (format!("tex/root{i}.tex"), TEX_ROOT_DOC))
            .collect();
        files.push(("tex/section.tex".to_string(), TEX_SECTION));
        let borrowed: Vec<(&str, &str)> = files.iter().map(|(p, c)| (p.as_str(), *c)).collect();
        let (_dir, ws) = workspace_with_tex(&borrowed);

        let err = handle_plan_tex_build(&ws, "tex/section.tex").unwrap_err();

        assert!(
            err.contains("(root1.tex, root2.tex, root3.tex, root4.tex, root5.tex, and 3 more)"),
            "{err}"
        );
    }

    #[test]
    fn plan_tex_build_quotes_a_bounded_part_of_an_invalid_root_comment() {
        let long_target = format!("{}.tex", "x".repeat(2000));
        let content = format!("% !TEX root = {long_target}\n");
        let (_dir, ws) = workspace_with_tex(&[("a.tex", content.as_str())]);

        let err = handle_plan_tex_build(&ws, "a.tex").unwrap_err();

        assert!(err.starts_with("TEX_ROOT_INVALID: "), "{err}");
        assert!(err.len() < 300, "{}", err.len());
    }

    #[test]
    fn plan_tex_build_finds_the_root_in_a_folder_crowded_with_other_files() {
        // Far more entries than the scan opens, so that a cap on directory
        // entries (instead of on .tex files) would miss the root most of the time.
        let mut files: Vec<(String, &str)> = (0..1200)
            .map(|i| (format!("tex/fig{i:04}.png"), "x"))
            .collect();
        files.push(("tex/main.tex".to_string(), TEX_ROOT_DOC));
        files.push(("tex/section.tex".to_string(), TEX_SECTION));
        let borrowed: Vec<(&str, &str)> = files.iter().map(|(p, c)| (p.as_str(), *c)).collect();
        let (_dir, ws) = workspace_with_tex(&borrowed);

        let plan = handle_plan_tex_build(&ws, "tex/section.tex").unwrap();

        assert_eq!(plan.root_rel, "tex/main.tex");
    }

    #[test]
    fn plan_tex_build_refuses_to_guess_among_too_many_tex_files() {
        let mut files: Vec<(String, &str)> = (0..=200)
            .map(|i| (format!("tex/part{i:03}.tex"), TEX_SECTION))
            .collect();
        files.push(("tex/main.tex".to_string(), TEX_ROOT_DOC));
        let borrowed: Vec<(&str, &str)> = files.iter().map(|(p, c)| (p.as_str(), *c)).collect();
        let (_dir, ws) = workspace_with_tex(&borrowed);

        let err = handle_plan_tex_build(&ws, "tex/part000.tex").unwrap_err();

        assert!(err.starts_with("TEX_NOT_ROOT: "), "{err}");
        assert!(err.contains("more than 200 .tex files"), "{err}");
    }

    #[test]
    fn plan_tex_build_rejects_a_root_name_latexmk_cannot_be_given() {
        let (_dir, ws) = workspace_with_tex(&[
            ("a`touch PWNED`.tex", TEX_ROOT_DOC),
            ("cost $5.tex", TEX_ROOT_DOC),
            ("sub/section.tex", "% !TEX root = ../a`touch PWNED`.tex\n"),
        ]);

        for path in ["a`touch PWNED`.tex", "cost $5.tex", "sub/section.tex"] {
            let err = handle_plan_tex_build(&ws, path).unwrap_err();
            assert!(err.starts_with("TEX_ROOT_INVALID: "), "{path}: {err}");
            assert!(err.contains("latexmk cannot handle"), "{path}: {err}");
        }
    }

    #[test]
    fn plan_tex_build_rejects_a_section_file_with_no_root_beside_it() {
        let (_dir, ws) =
            workspace_with_tex(&[("main.tex", TEX_ROOT_DOC), ("tex/section.tex", TEX_SECTION)]);

        let err = handle_plan_tex_build(&ws, "tex/section.tex").unwrap_err();

        assert!(err.starts_with("TEX_NOT_ROOT: "), "{err}");
        assert!(err.contains("no file beside it has one"), "{err}");
    }

    #[test]
    fn plan_tex_build_rejects_invalid_root_comments() {
        let (dir, ws) = workspace_with_tex(&[
            ("a/outside.tex", "% !TEX root = ../../elsewhere/main.tex\n"),
            ("a/absolute.tex", "% !TEX root = /etc/main.tex\n"),
            ("a/missing.tex", "% !TEX root = nope.tex\n"),
            ("a/not-tex.tex", "% !TEX root = notes.txt\n"),
            ("a/to-dir.tex", "% !TEX root = folder.tex\n"),
            ("a/notes.txt", "x"),
        ]);
        std::fs::create_dir(dir.path().join("a/folder.tex")).unwrap();

        for file in ["outside", "absolute", "missing", "not-tex", "to-dir"] {
            let err = handle_plan_tex_build(&ws, &format!("a/{file}.tex")).unwrap_err();
            assert!(err.starts_with("TEX_ROOT_INVALID: "), "{file}: {err}");
        }
    }

    #[test]
    fn plan_tex_build_accepts_an_upper_case_extension() {
        let (_dir, ws) = workspace_with_tex(&[("MAIN.TEX", TEX_ROOT_DOC)]);

        let plan = handle_plan_tex_build(&ws, "MAIN.TEX").unwrap();

        assert_eq!(plan.root_rel, "MAIN.TEX");
    }

    #[test]
    fn plan_tex_build_rejects_paths_that_are_not_tex_files_in_the_workspace() {
        let (dir, ws) = workspace_with_tex(&[("notes.txt", TEX_ROOT_DOC)]);
        std::fs::create_dir(dir.path().join("x.tex")).unwrap();
        let outside = TempDir::new().unwrap();
        std::fs::write(outside.path().join("main.tex"), TEX_ROOT_DOC).unwrap();
        let absolute = outside
            .path()
            .join("main.tex")
            .to_string_lossy()
            .into_owned();

        assert!(handle_plan_tex_build(&ws, "notes.txt")
            .unwrap_err()
            .contains("Not a .tex file"));
        assert!(handle_plan_tex_build(&ws, "missing.tex")
            .unwrap_err()
            .contains("File not found"));
        assert!(handle_plan_tex_build(&ws, "x.tex")
            .unwrap_err()
            .contains("File not found"));
        assert!(handle_plan_tex_build(&ws, "../main.tex")
            .unwrap_err()
            .contains("escapes workspace root"));
        assert!(handle_plan_tex_build(&ws, &absolute)
            .unwrap_err()
            .contains("must be relative"));
    }

    #[test]
    fn plan_tex_build_rejects_a_root_inside_an_ignored_directory() {
        let (_dir, ws) = workspace_with_tex(&[
            ("node_modules/pkg/main.tex", TEX_ROOT_DOC),
            (
                "doc/section.tex",
                "% !TEX root = ../node_modules/pkg/main.tex\n",
            ),
        ]);

        let direct = handle_plan_tex_build(&ws, "node_modules/pkg/main.tex");
        let through_comment = handle_plan_tex_build(&ws, "doc/section.tex");

        assert!(direct.unwrap_err().contains("ignored folder"));
        assert!(through_comment.unwrap_err().contains("ignored folder"));
    }

    #[cfg(unix)]
    #[test]
    fn plan_tex_build_resolves_a_root_comment_through_a_symlinked_directory() {
        let (dir, ws) = workspace_with_tex(&[("section.tex", "% !TEX root = linked/main.tex\n")]);
        let target = TempDir::new().unwrap();
        std::fs::write(target.path().join("main.tex"), TEX_ROOT_DOC).unwrap();
        std::os::unix::fs::symlink(target.path(), dir.path().join("linked")).unwrap();

        let plan = handle_plan_tex_build(&ws, "section.tex").unwrap();

        assert_eq!(plan.root_rel, "linked/main.tex");
        assert_eq!(plan.root_abs, ws.root.join("linked/main.tex"));
    }
}
