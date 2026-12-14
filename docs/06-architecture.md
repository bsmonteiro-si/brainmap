# BrainMap — Technical Architecture

## Overview

BrainMap is a desktop application with a shared core library. The core handles all data operations (parsing, indexing, graph, search), and is consumed by three interfaces: the desktop app, the CLI, and the MCP server.

```
┌─────────────────────────────────────────────────┐
│                   Interfaces                     │
│  ┌──────────┐  ┌──────────┐  ┌───────────────┐  │
│  │ Desktop  │  │   CLI    │  │  MCP Server   │  │
│  │   App    │  │          │  │               │  │
│  └────┬─────┘  └────┬─────┘  └──────┬────────┘  │
│       │              │               │           │
│  ┌────▼──────────────▼───────────────▼────────┐  │
│  │              Core Library                   │  │
│  │  ┌──────────┐ ┌────────┐ ┌──────────────┐  │  │
│  │  │  Parser  │ │ Graph  │ │   Indexer    │  │  │
│  │  │ (MD+FM)  │ │ Engine │ │  (Search)    │  │  │
│  │  └──────────┘ └────────┘ └──────────────┘  │  │
│  │  ┌──────────┐ ┌────────┐ ┌──────────────┐  │  │
│  │  │   File   │ │ Config │ │  Workspace   │  │  │
│  │  │ Watcher  │ │Manager │ │  Manager     │  │  │
│  │  └──────────┘ └────────┘ └──────────────┘  │  │
│  └────────────────────────────────────────────┘  │
│                       │                          │
│              ┌────────▼────────┐                 │
│              │   File System   │                 │
│              │  (.md + .brainmap/)               │
│              └─────────────────┘                 │
└─────────────────────────────────────────────────┘
```

## Technology Stack

### Recommended: Tauri (Rust + Web Frontend)

| Layer | Technology | Rationale |
|-------|-----------|-----------|
| **Core library** | Rust | Performance, safety, cross-platform. Shared between CLI, desktop, and MCP server. |
| **Desktop shell** | Tauri v2 | Lightweight (uses system WebView), Rust backend, cross-platform. Much smaller than Electron. |
| **Frontend** | TypeScript + React | Mature ecosystem, abundant graph visualization libraries. |
| **Graph rendering** | Cytoscape.js (Canvas renderer) | Built-in force-directed layouts, gesture handling, stylesheet-based styling, compound nodes. Canvas rendering mandatory for 500+ node performance. |
| **Markdown editor** | CodeMirror 6 | Extensible, performant, good markdown support. |
| **Markdown rendering** | unified/remark ecosystem | Standard markdown processing pipeline. |
| **Panel layout** | FlexLayout (`flexlayout-react`) | Docking layout manager for React. Tabbed panels, drag-to-rearrange, split directions, layout serialization. |
| **State management** | Zustand | Lightweight, async-friendly, middleware for persistence and devtools. |
| **Search index** | SQLite (via rusqlite) | Embedded, zero-config, FTS5 for full-text search. Ready for future extensions. |
| **File watching** | notify (Rust crate) | Cross-platform native file watching. |
| **CLI** | clap (Rust crate) | Standard Rust CLI framework. |
| **MCP server** | Rust MCP SDK | Native MCP implementation for the Rust core. |

### Why Tauri over Electron

- **Binary size**: ~5-10MB vs ~150MB+ for Electron
- **Memory**: Uses system WebView, not bundled Chromium
- **Performance**: Rust backend is significantly faster for graph operations, file parsing, and indexing
- **Cross-platform**: macOS, Windows, Linux
- **Security**: Rust's memory safety; Tauri's permission model for system access

### Alternative: Electron

If the team is more comfortable with TypeScript end-to-end, Electron is viable. The core library would be TypeScript/Node.js instead of Rust. Trade-off: heavier runtime, but faster development if Rust is not familiar.

## Core Library Modules

### 1. Parser (`core::parser`)

Responsible for reading `.md` files and extracting structured data.

**Responsibilities:**
- Parse YAML frontmatter from markdown files
- Extract inline markdown links `[text](path)` from content
- Validate frontmatter against the base schema
- Serialize frontmatter changes back to files (preserving content)

**Key types:**
```
Note {
  path: RelativePath
  frontmatter: Frontmatter
  content: String
  inline_links: Vec<InlineLink>
}

Frontmatter {
  title: String
  type: String
  tags: Vec<String>
  status: Option<Status>
  created: Date
  modified: Date
  source: Option<String>
  summary: Option<String>
  links: Vec<TypedLink>
  extra: HashMap<String, Value>  // type-specific fields
}

TypedLink {
  target: RelativePath
  rel: String
}
```

### 2. Graph Engine (`core::graph`)

In-memory graph representation with traversal and query capabilities.

**Responsibilities:**
- Build graph from parsed notes (explicit links + directory-derived edges)
- Add/remove nodes and edges
- Neighborhood queries (N-hop traversal)
- Shortest path finding (BFS/Dijkstra)
- Subgraph extraction
- Cluster detection (connected components, community detection)
- Graph statistics

**Data structure:**
- Adjacency list representation
- Bidirectional index (outgoing + incoming edges per node)
- Node lookup by path (HashMap)
- Designed for <500 nodes now, but adjacency list scales to thousands

### 3. Indexer (`core::index`)

Search index using SQLite FTS5.

**Responsibilities:**
- Full-text index of note content and frontmatter fields
- Filtered search (by type, tags, status)
- Incremental index updates (only re-index changed files)
- Index persistence in `.brainmap/index.db`

**Schema:**
```sql
CREATE VIRTUAL TABLE notes_fts USING fts5(
  path,
  title,
  type,
  tags,
  content,
  summary
);

CREATE TABLE notes_meta (
  path TEXT PRIMARY KEY,
  type TEXT,
  status TEXT,
  created TEXT,
  modified TEXT,
  file_mtime INTEGER  -- for incremental indexing
);

CREATE TABLE edges (
  source TEXT,
  target TEXT,
  rel TEXT,
  implicit BOOLEAN,  -- true for directory-derived
  PRIMARY KEY (source, target, rel)
);
```

**Future extension point:** Add an `embeddings` table for semantic search without restructuring.

### 4. File Watcher (`core::watcher`)

Watches the workspace directory for changes.

**Responsibilities:**
- Detect file create/modify/delete/rename events
- Debounce rapid changes (configurable interval, default 2s)
- Trigger incremental re-parse and re-index for affected files
- Emit events for the UI to react to (new node, updated node, removed node, edge change)

**Self-Change Detection:**

The `notify` crate does not distinguish between self-triggered and external writes. To avoid re-processing changes the app itself made, `AppState` maintains an `expected_writes: HashSet<PathBuf>`. Before any Tauri command writes a file, the path is inserted into the set. When a watcher event fires, the watcher checks the path against the expected set. If it matches, the event is suppressed and the entry is removed.

**Incremental API:**

The core library provides incremental methods for the file watcher to use:
- `reload_file(rel_path)` — re-parse a changed file, update graph + index, return `GraphDiff`
- `add_file(rel_path)` — parse a new file, add to graph + index, return `GraphDiff`
- `remove_file(rel_path)` — remove from graph + index, return `GraphDiff`

`GraphDiff` contains `added_nodes`, `removed_nodes`, `added_edges`, `removed_edges` for the frontend to apply incrementally.

**Batching:** the debouncer delivers the changed paths of one tick in one callback. Non-markdown paths of a callback are deduplicated and processed as one batch (`process_plain_changes`), which emits at most one `files-changed` event. `added_files` carries new and modified files alike; the frontend's `applyFilesChanged` (`graphDiff.ts`) returns the same array when the file list does not change, so a burst of writes to existing files (a running experiment appending to logs) causes no store update and no file tree rebuild. Markdown paths are still processed one file at a time.

**Platform Notes:**
- **macOS**: Uses FSEvents, which is efficient and does not require per-directory watches.
- **Linux**: Uses inotify, which requires a watch per directory. Deeply nested workspaces can hit the default inotify watch limit (8192 on many distros). The app should log a warning and recommend `sysctl fs.inotify.max_user_watches=65536` adjustment. Polling mode is available as a fallback when inotify limits are reached.

### 5. Config Manager (`core::config`)

Manages workspace configuration.

**Responsibilities:**
- Read/write `.brainmap/config.yaml`
- Manage registered note types and edge types
- Store UI preferences (graph colors, layout settings)
- Federation configuration

### 6. Workspace Manager (`core::workspace`)

High-level orchestration of a workspace.

**Responsibilities:**
- Initialize new workspaces (`brainmap init`)
- Load workspace: parse all files -> build graph -> build index
- Validation (broken links, orphans, schema checks)
- Node/edge CRUD (create, read, update, delete notes and links)
- Incremental file operations: `reload_file`, `add_file`, `remove_file` → `GraphDiff`

The Workspace Manager is the single orchestration layer — all mutations go through it.

### 7. Federation Resolver (`core::federation`)

Handles cross-workspace reference resolution as a standalone module.

**Responsibilities:**
- Resolve federated workspace paths from configuration
- Validate cross-workspace links
- Provide read-only access to external workspace graphs

Federation UI is deferred to Phase 4, but the resolver exists in the core to support the architecture.

### 8. Event Bus (`core::events`)

An explicit event bus using `tokio::sync::broadcast` for watcher event coordination.

**Responsibilities:**
- The file watcher publishes events (file created, modified, deleted, renamed) to the bus.
- Subscribers consume events independently: the graph engine, the indexer, and the UI layer each subscribe and process events in their own way.
- Decouples modules and makes the data flow testable.

## Interface Layers

### CLI (`cli/`)

Thin layer over the core library. Each CLI command maps to a core function.

```
cli/
├── main.rs           # Entry point, argument parsing (clap)
├── commands/
│   ├── init.rs
│   ├── node.rs       # create, read, update, delete, list
│   ├── link.rs       # link, unlink, links
│   ├── search.rs
│   ├── graph.rs      # neighbors, path, subgraph
│   ├── validate.rs
│   ├── stats.rs
│   ├── export.rs
│   └── serve.rs
└── output.rs         # Format output as text/json/yaml
```

### MCP Server (`mcp/`)

Wraps core library functions as MCP tools.

```
mcp/
├── server.rs         # MCP server setup, tool registration
├── tools/
│   ├── node.rs       # brainmap_node_get, _list, _create, _update, _delete
│   ├── edge.rs       # brainmap_link_create, _delete, _list
│   ├── search.rs     # brainmap_search
│   ├── graph.rs      # brainmap_neighbors, _path_find, _subgraph
│   └── workspace.rs  # brainmap_status, _validate, _stats
└── resources.rs      # MCP resource handlers
```

### Desktop App (`app/`)

Tauri v2 app with React frontend. The Tauri crate is excluded from the main workspace and built independently.

```
app/
├── src-tauri/
│   ├── src/
│   │   ├── main.rs       # Tauri entry point
│   │   ├── lib.rs         # Builder setup, plugin + command registration
│   │   ├── commands.rs    # Thin #[tauri::command] wrappers
│   │   ├── handlers.rs    # Plain testable handler functions
│   │   ├── dto.rs         # IPC boundary types (yaml↔json conversion)
│   │   └── state.rs       # AppState: Arc<Mutex<Option<Workspace>>>
│   └── tauri.conf.json
├── src/                   # React frontend
│   ├── App.tsx
│   ├── api/
│   │   ├── types.ts       # TypeScript interfaces matching dto.rs
│   │   ├── bridge.ts      # Runtime detection → TauriBridge or MockBridge
│   │   ├── tauri.ts       # Real invoke() wrappers
│   │   └── mock/          # In-memory mock from seed JSON (for Vite dev)
│   ├── stores/
│   │   ├── workspaceStore.ts  # Workspace info, stats, note/edge types
│   │   ├── graphStore.ts      # Graph topology, selection, expansion, events
│   │   ├── editorStore.ts     # Active note, dirty tracking, conflict handling
│   │   └── uiStore.ts         # Theme, graph mode, command palette
│   └── components/
│       ├── GraphView/     # Cytoscape.js graph (cose layout)
│       ├── Editor/        # CodeMirror 6 markdown editor + frontmatter form
│       ├── Search/        # Debounced search with type filter
│       ├── Inspector/     # Node metadata + links
│       ├── CommandPalette/
│       ├── StatusBar/
│       └── Layout/        # AppLayout, WorkspacePicker
├── package.json
└── vite.config.ts
```

**API Bridge pattern**: All React code imports from `bridge.ts`, never from `@tauri-apps/api` directly. The bridge returns a `TauriBridge` (real Tauri invoke) when `window.__TAURI__` exists, or a `MockBridge` (in-memory state from seed JSON) for Vite dev server testing in Chrome.

**Tauri command testability**: Each `#[tauri::command]` is a thin wrapper delegating to a plain function in `handlers.rs`, which can be unit-tested with a temp workspace without Tauri.

## Data Flow

### Startup

```
1. CLI/App reads .brainmap/config.yaml
2. Workspace Manager scans all .md files, skipping ignored directories (see § Ignored directories)
3. Parser extracts frontmatter + inline links from each file
4. Graph Engine builds in-memory graph (explicit + directory-derived edges)
5. Indexer rebuilds the search index from the parsed notes (a corrupt index file is replaced; see § Search index recovery)
6. File Watcher starts monitoring the directory
7. UI renders graph from in-memory state
```

### File Change (external edit)

```
1. File Watcher detects change, debounces
2. Parser re-parses affected file(s)
3. Graph Engine diffs and updates (add/remove nodes/edges)
4. Indexer updates affected entries
5. UI receives change event, animates graph update
```

### User Creates a Link (via UI)

```
1. User switches graph to Edit mode via toolbar toggle
2. User drags from node A to node B, selects relationship type from dropdown
3. Frontend calls Tauri command: create_link(A, B, "extends")
4. Core: updates A's frontmatter (adds link entry)
5. Core: writes updated frontmatter to A.md file
6. File Watcher suppresses self-triggered change (matched in expected-writes set)
7. Graph Engine adds edge
8. UI animates new edge appearing
```

## Git Integration

- The app detects if the workspace is inside a git repo.
- Status bar shows current branch and clean/dirty status.
- Node Inspector can show git log for the current file.
- No git operations are performed automatically — the user manages commits externally or via CLI.

## Performance Considerations

### Current Scale (<500 nodes)
- Entire graph fits in memory comfortably
- Full re-index takes <1 second
- **Canvas rendering** (via Cytoscape.js Canvas renderer) is mandatory from day one. SVG rendering bogs down past ~300 nodes and is not an option.
- If any JS-side layout adjustments are needed beyond the pre-computed positions from Rust, run the force simulation in a **Web Worker** to avoid blocking the main thread.

### Future Scale (5000+ nodes)
- **Lazy loading**: Only render visible nodes in the graph viewport
- **Virtual scrolling**: For large search result lists
- **Background indexing**: Index updates in a separate thread
- **Graph partitioning**: Load subgraphs on demand instead of full graph
- **SQLite for graph storage**: If in-memory graph becomes too large, back it with SQLite

The architecture supports all of these without structural changes — the core library abstractions (Graph Engine, Indexer) hide the storage backend from consumers.

## Tauri WebView Constraints

These constraints apply to all frontend code running in the Tauri WebView, not just canvas.

| Constraint | Symptom | Workaround |
|------------|---------|------------|
| `window.prompt` / `window.confirm` / `window.alert` blocked | Silent no-op or crash — no dialog appears, no error thrown | Use custom React dialog components for all user input |
| `__TAURI_INTERNALS__` not `__TAURI__` (v2) | `undefined` errors when calling IPC | Tauri v2 exposes `window.__TAURI_INTERNALS__.invoke()`, not the v1 `window.__TAURI__` |
| `TAURI_CONFIG` env var not supported (v2) | Config overrides silently ignored | Use `--config` CLI flag: `npx tauri dev --config '{...}'` |
| Global `document.documentElement.style.zoom` breaks coordinate math | `getBoundingClientRect()` returns zoomed coords but mouse events don't | Drag-drop: `physicalPos / (dpr * zoom)`; Canvas: counter-zoom container; Context menus: multiply by `uiZoom` |
| Stale async results after navigation | Previous tab's fetch resolves and overwrites current tab's state | Guard all async callbacks: check current path/note still matches before applying `set()` |
| localStorage can be cleared by OS cache management | UI preferences (panel sizes, viewports, theme) reset unexpectedly | Acceptable for non-critical prefs; do not store authoritative data in localStorage |

## Tauri IPC Strategy

The Tauri IPC bridge can become a bottleneck if every graph interaction requires a round-trip. To prevent this:

- **Frontend graph topology cache**: The frontend holds a local copy of the graph topology (nodes, edges, and metadata). This cache does NOT include file content.
- **Incremental diffs via `tauri::Event`**: The Rust backend pushes incremental graph diffs to the frontend via Tauri's event system whenever the graph changes (file watcher updates, user mutations). The frontend applies these diffs to its local cache.
- **On-demand content fetching**: File content is fetched from Rust only when a node is selected and opened in the Editor. This keeps the IPC payload small for graph operations.

This model means the graph can render, filter, and respond to interactions entirely from the local cache without IPC round-trips.

## Graph Engine Mutation Model

The graph engine follows a **single-writer model**:

- All mutations (node CRUD, edge CRUD) go through the core library. The frontend never directly modifies the graph topology cache except for position changes.
- File watcher events are queued and processed sequentially to avoid race conditions between external edits and UI-initiated mutations.
- **Optimistic UI for positions**: Drag-to-reposition is applied immediately on the frontend for responsiveness. Position data is non-authoritative and local to the UI.
- **Backend-authoritative for data mutations**: Node/edge creation, deletion, and metadata changes are sent to Rust, applied there, and the resulting diff is pushed back to the frontend. If a write fails, the frontend reverts the optimistic change.

## Startup Optimization

To minimize perceived startup time for large workspaces:

1. **Cache graph topology** in `.brainmap/graph-cache.json` (nodes, edges, positions).
2. On startup: render the graph immediately from the cached topology.
3. Parse all `.md` files in the background.
4. Diff the parsed results against the cache.
5. Push incremental updates to the UI for any changes detected.

This makes startup feel instant even for workspaces with hundreds of files. The cached index is also loaded first so search works immediately while the background diff runs.

## Graph Layout

For v1, layout is computed client-side using Cytoscape.js's built-in `cose` (Compound Spring Embedder) force-directed layout. This avoids the complexity of pre-computing positions in Rust for a small graph (~34 nodes in the seed dataset).

- Layout runs with `randomize: false` for deterministic results.
- User-dragged positions can be persisted to `.brainmap/ui-state.json` (planned for Step 12).
- If performance becomes an issue at scale (500+ nodes), the `fdg` Rust crate can pre-compute positions server-side.

## Tauri Command Contract

The Tauri command surface area is the API contract between frontend and backend. To prevent the bridge from becoming an untyped mess of `serde_json::Value`:

- DTO types in `dto.rs` convert core types (with `serde_yaml::Value`) to IPC-safe types (with `serde_json::Value`).
- Hand-written TypeScript interfaces in `api/types.ts` match the Rust DTOs (simpler and more reliable than code generation for v1).
- All Tauri commands accept and return strongly typed structs, not raw JSON.

**Command surface area categories:**

| Category | Examples |
|----------|----------|
| **Workspace ops** | `open_workspace`, `create_workspace`, `get_workspace_status` |
| **Node CRUD** | `create_node`, `get_node`, `update_node`, `delete_node`, `list_nodes` |
| **Edge CRUD** | `create_edge`, `delete_edge`, `list_edges` |
| **Search** | `search_notes`, `search_by_filter` |
| **Graph traversal** | `get_neighbors`, `find_path`, `extract_subgraph` |
| **Config** | `get_config`, `update_config`, `get_note_types` |
| **Validation** | `validate_workspace`, `validate_node` |

## Dirty State Model

Track unsaved changes per editor tab to prevent data loss:

- Each editor tab maintains a **dirty flag** that is set when the user modifies content and cleared on save.
- A **dot indicator** on the tab header signals unsaved changes.
- **Prompt on close**: If the user closes a dirty tab or quits the app, show a confirmation dialog: "You have unsaved changes. [Save] [Discard] [Cancel]".
- **Block external reload if dirty**: When the file watcher detects an external change to a file with unsaved editor changes, the editor does NOT auto-reload. Instead, it shows the conflict banner: "File changed externally. [Show Diff] [Keep Mine] [Accept Theirs]" (see desktop app spec for details).

### Buffer ownership

There is one editor buffer (`editorStore`) shared by all note, plain-file, and untitled tabs. Each tab keeps a stash of its editor state in `TabState`, and the buffer is swapped in and out on tab switches. These rules keep a buffer from being saved to another tab's file:

- **The buffer's owner is derived, never assumed.** `editorTabId()` in `editorStore.ts` returns `activeNote.path`, `activePlainFile.path`, or `untitledTabId`, which are the same fields `saveNote` writes to. Every write from the editor into a tab (`snapshotToOwnTab`, `patchEditorTab`, and the post-save tab update) targets that id. `tabStore.activeTabId` is not a valid target: `closeTab` activates the neighbor before the editor is swapped, so for a moment the active tab and the buffer belong to different files. If the owner tab is gone, the write is dropped.
- **Async results are applied only to the file they belong to.** `saveNote`, `markExternalChange`, `refreshActiveNote`, `resolveConflict`, the raw-content fetches, and `setViewMode`'s save-then-switch re-check the editor's current path after every `await`. A save that finishes after the editor moved on settles the saved file's own tab and leaves the editor alone. The check compares workspace-relative paths, so it does not tell apart two segments that contain the same relative path; segment switches save and wait before swapping stores.
- **The latest buffer swap wins.** `openNote`, `openPlainFile`, `openUntitledTab`, `activateUntitledTab`, `clearForCustomTab`, and `clear` each take a new buffer generation (`beginBufferSwap()`). After every `await` they check `wasOvertaken(generation)` and stop if a later swap started. Without this, a slow note read that lands after the user opened something else sets `activeNote` next to the other file's `activePlainFile`, and the next save writes the note's text to the plain file. Code that replaces the buffer with `setState`, such as `restoreSnapshot`, calls `invalidatePendingEditorLoads()`. One exception: the open and activate actions still refuse to start while `isLoading` is true, so between two opens the earlier one wins. Only `clearForCustomTab`, `clear`, and a segment restore overtake a pending load.
- **A buffer without an owner accepts no edits.** While a new tab is loading, or a custom viewer is active, `editorTabId()` is null and `updateContent`, `updateRawContent`, and `updateFrontmatter` do nothing. A freshly loaded tab always starts with no edits.
- **Renames must reload the buffer.** `tabStore.renamePath` and `renamePathPrefix` change a tab's id. The code that calls them must then call `openNote` or `openPlainFile` with the new path when the renamed file is the one in the editor, for notes and plain files alike. Until that reload the buffer's owner is the old path and its edits reach no tab.

History: on 2026-12-03 a discarded untitled tab's text was written over the neighboring note 1.5 seconds after the tab was closed. `openNote` had snapshotted the untitled buffer into the now-active note tab, restored it as that note's dirty body, and auto-save wrote it. Regression tests live in `crates/app/src/stores/tabActions.test.ts` and use the real `editorStore` and `tabStore` together. Per-store tests that mock the other store cannot catch this class of bug.

Maintenance: when adding an `editorStore` action that changes `editedBody`, `editedFrontmatter`, `isDirty`, `conflictState`, `viewMode`, or scroll state, mirror it with `patchEditorTab`. When adding a new way to load a buffer, take a generation with `beginBufferSwap()`, check it after each `await`, set every owner field (spread `NO_OWNER` first), make sure `editorTabId()` resolves to its tab, and add a case to `tabActions.test.ts`.

## Ignored directories

A workspace can contain dependency and cache trees that dwarf the notes (one real workspace: 140,169 files, 100,000 of them under `.venv` and `__pycache__`, about 300 notes). Discovery skips directories whose name is in the workspace's ignore list: the built-in `DEFAULT_IGNORED_DIRS`, plus the `ignore_dirs` key of `config.yaml`, minus its `unignore_dirs` key (see `docs/02-data-model.md` § `ignore_dirs` and `unignore_dirs`, and `docs/decisions/008-ignored-directories.md` for why this is name-based and not `.gitignore`-based).

The rule lives in one type, `brainmap_core::config::DirIgnore`, built by `WorkspaceConfig::dir_ignore()`. A directory, or a symlink that resolves to a directory, with an ignored name is not descended into. The workspace root itself is never ignored. Enforcement points:

- **Graph scan**: `scan_md_files` prunes with `WalkDir::filter_entry`.
- **File tree**: `walk_workspace` skips ignored directories and emits no `SymlinkDir` entry for an ignored symlinked directory, so `list_workspace_files`, `list_workspace_symlinks`, `collect_folder_files` and the watcher's symlink map all agree.
- **Watcher**: `process_md_change` and `process_plain_changes` read the root and the `DirIgnore` from the slot on every event and drop paths with an ignored ancestor. They do not capture the list at watcher start, because `refresh_workspace` replaces the slot's workspace and config without restarting the watcher. Symlink-target watches are still fixed at open time.
- **Writes**: `Workspace::create_note`, `convert_to_note`, `add_file`, `move_note` and `move_folder` return `INVALID_ARGUMENT` for a destination inside an ignored directory. In the Tauri crate, `create_folder`, `create_plain_file`, `move_plain_file`, `import_files` (target directory), `duplicate_note` and `write_plain_file` (only when the file does not exist yet) reject it through `handlers::reject_ignored_path`. `import_files` also refuses a source folder whose own name is ignored: that source is reported in `failed` and the other sources are still imported. Commands that register expected writes (`move_note`, `move_folder`, `move_plain_file`, `create_plain_file`, `write_plain_file`) run the check before registering: a registration left behind by a rejected command makes the watcher drop the next external change to that path. Anything created there would vanish on the next open. The check always runs before the first write to disk: `convert_to_note` and `duplicate_note` write a file and then call `add_file`, so relying on `add_file`'s own check would leave a modified file behind an error.

What is deliberately not filtered: deleting a folder removes ignored directories inside it (`delete_remaining_files_recursive`), and importing a folder copies the ignored directories nested in it (`copy_dir_recursive`). The delete dialog counts from the file list, so it states that ignored contents are not counted and are deleted too. Reads by explicit path (`read_plain_file`) work inside ignored directories.

Known consequences: a canvas file node that points into an ignored directory shows as missing, because existence is derived from the file list.

Maintenance: any new code that walks the workspace to discover files must take a `DirIgnore` and apply it the same way; otherwise the tree, the graph and the watcher disagree. Any new command that creates or moves something in the workspace must call `Workspace::is_ignored_path` (or `reject_ignored_path`) before it writes. When adding a default name, check that it cannot be a hand-made notes folder, because a wrong default hides a user's notes. Update `docs/02-data-model.md` § `ignore_dirs` and `unignore_dirs` together with `DEFAULT_IGNORED_DIRS`.

## Search index recovery

`Workspace::load_from_root` rebuilds the whole index on every open through `Index::open_rebuilt` (`crates/core/src/index.rs`), so `index.db` is a pure cache. The index must never be the reason a workspace cannot open:

1. If opening or rebuilding fails with SQLite `DatabaseCorrupt` or `NotADatabase`, the connection is dropped, `index.db-wal` and `index.db-shm` are removed first (a fresh database next to a stale WAL would replay it), then `index.db`, and the open is retried once.
2. If that also fails, or the first failure is of another kind (read-only `.brainmap`, disk full, lock held by another process), the session uses an in-memory index. A first failure of another kind leaves the file untouched; a failed retry may leave it deleted or half-created, and the next open tries again.
3. Only a failing in-memory rebuild is reported, as `INDEX_CORRUPT`.

Each step logs a warning that names the path and the error.

## Symlinks

BrainMap follows symbolic links inside the workspace, modeled on IntelliJ's behavior. Three walkers participate:

All three skip ignored directories, including a symlink with an ignored name that resolves to a directory, and symlinks located inside an ignored directory (see § Ignored directories). A symlink with a non-ignored name that points into an ignored directory is still followed by the scan and the file tree walk. When that target is inside the workspace, its watcher events arrive under the ignored path and are dropped, so those files are listed but do not update live.

- **`scan_md_files`** (`crates/core/src/workspace.rs`): graph indexer. Uses `WalkDir::follow_links(true)` for cycle-safe traversal, then dedupes by canonical path. When the same canonical file is reachable via multiple relative paths, the entry with the shortest component count (lex tiebreak) wins. Broken symlinks (`canonicalize` returns `ErrorKind::NotFound`) are skipped with a warning.
- **`walk_workspace`** (`crates/app/src-tauri/src/handlers.rs`): file tree walker. Follows all symlinks (with cycle detection via canonical-dir tracking) and emits a `WorkspaceEntry::SymlinkDir` marker for each symlinked directory. Powers both `list_workspace_files` (paths only, no dedup) and `list_workspace_symlinks` (the directory paths themselves).
- **Watcher** (`crates/app/src-tauri/src/watcher.rs`): on workspace open, builds a rewrite map of `(canonical_target, in_workspace_link_path)` pairs for each symlinked directory whose canonical target is OUTSIDE the canonical workspace root. In-workspace symlinks are skipped (the root's recursive watch already covers them). Each canonical target gets its own `RecursiveMode::Recursive` watch. On event, paths matching any canonical-target prefix are rewritten to the in-workspace link prefix before being processed by the rest of the pipeline. The map is sorted longest-prefix-first so nested symlinks rewrite to the deepest matching link.

### Delete semantics

- **Per-file delete** (`delete_note`): unchanged — `fs::remove_file` follows the link at the OS layer and physically removes the file. This is correct when the user explicitly deletes one note.
- **Symlinked-folder delete** (`handle_delete_folder`): if the folder being deleted is itself a symlink, the handler bypasses the normal delete path. It detaches each note keyed under the prefix via `Workspace::detach_note` (in-memory only, no disk write) and then `fs::remove_file`s the link entry. The target's contents are preserved.
- **Inner-symlink delete** (`handle_delete_folder`, regular branch): when a regular folder contains a symlinked subdirectory, notes keyed under the inner symlink are routed through `Workspace::detach_note` (not `delete_note`). The check is `path_crosses_symlink(ws_root, rel_path)` — walks the ancestor chain, returns true if any ancestor's `symlink_metadata` reports a symlink. Without this routing, `delete_note` would `fs::remove_file` the absolute path, which the OS resolves through the inner symlink and trashes the target's content.
- **Symlinks inside a regular folder being deleted** (`delete_remaining_files_recursive`): each symlink entry is removed via `fs::remove_file`. The function never recurses into a symlink target.
- **`expected_writes` registration**: `commands::delete_folder` filters note paths through `path_crosses_symlink` before registering. Detached notes have no FS event to suppress, so registering them would leak entries.

### Per-tool exceptions

- `import_files` skips symlinks during recursive copy. Importing a symlink graph as a flat copy would surprise users.

### Watcher escape hatch

`BRAINMAP_DISABLE_SYMLINK_WATCH=1` (or `=true`) skips registering recursive watches on out-of-workspace symlink targets. `notify::watch()` is synchronous and walks the entire subtree to install kqueue/inotify watches; on hydrate-on-demand filesystems (OneDrive placeholders, Dropbox smart-sync) this can stall for seconds. Setting the variable disables only live updates inside the target — the file tree and graph still follow symlinks. When active, the watcher emits `symlink-target watching disabled via BRAINMAP_DISABLE_SYMLINK_WATCH` once at startup so a stale config is observable in logs.

### Threat model

BrainMap treats workspace contents as trusted. When a `.csv`, `.md`, image, or video is opened, the underlying read operation follows symlinks at the OS layer — a symlink that resolves to `/etc/passwd` will be served to the editor. The CSV reader's previous symlink rejection was a hardening for that single endpoint and was removed because it blocked legitimate symlinked-CSV access (the user's "total access" intent). If the user opens a workspace they did not author, any symlink inside is run with the user's filesystem permissions. The workspace-relative path-traversal guard (`validate_relative_path`) remains in place for `..`-escaping inputs supplied through API parameters; symlinks bypass it because the OS resolves them after the path validation step.

### Known limitations

- **Multi-segment double-delivery**: if two open workspaces both have watches whose canonical targets overlap, a single edit may deliver events to both pipelines.
- **Runtime-created symlinks**: a symlink created via Finder while the app is running is not detected until the workspace is reloaded. The arrow overlay icon appears only after a full topology reload.
- **Windows portability**: relative symlinks survive `git clone` on macOS / Linux. On Windows clones without `core.symlinks=true` the symlink materializes as a regular file containing the target text. The walker treats this as a broken symlink (logs a warning) and continues.
