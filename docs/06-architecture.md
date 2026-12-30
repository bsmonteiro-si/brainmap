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

**Applying events in the frontend:** `graphStore.applyEvent` applies every workspace event through `applyTopologyDiff` (`graphDiff.ts`), which never mutates its input and returns the input `nodes` Map, `edges` array and `workspaceFiles` array whenever that part's content does not change; the store then sets only the fields whose identity changed. Identity matters because every subscriber recomputes on a new reference: on a workspace with 62,000 listed files, an equal copy of `nodes` blocked the main thread for over 2 s (file tree, Move dialog, graph rebuild). Saving a note calls `update_node`, which emits a `topology-changed` carrying the updated node; when only the body changed, that node equals the stored one and the event changes nothing. Equality is decided by `nodeDtoEqual`, which compares the union of both objects' keys and treats a missing key, `null` and `[]` as equal, because nodes from `get_graph_topology` omit empty `tags`, `summary` and `modified` while event payloads send `tags: []` and `null`. Edges compare by `source|target|rel` and `kind` in any order, so a reload that reports every edge of a file as removed and added keeps the array. `nodeRevision` increases on every event that names a node, even an unchanged one; caches of node data that `NodeDto` does not carry (the `status` shown in `RelatedNotesFooter`'s tooltips) clear on it.

**Hidden views:** `GraphView` stays mounted while another left-panel tab shows. Its sync effect (remove every Cytoscape element, add them again, run the layout) and the minimap, hull and particle effects run only while the graph is on screen (Graph tab selected and left panel expanded); on reveal the sync runs once if its inputs changed since the last sync into the current Cytoscape instance, and it reapplies the selection highlight that the rebuild drops. A reveal fits the view only after a rebuild, so showing the tab again keeps the zoom and pan. The editor's Markdown preview also stays mounted in a hidden layer; `PreviewLayer` keeps the content it had when last shown and refreshes when it is shown or the path changes, so typing in Edit mode does not re-parse the document (about 100 ms per keystroke on a 15 KB note). Clicking Preview pays that parse once.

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
- Load workspace: parse the note files -> build graph -> build index (see § Workspace load)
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
3. Parser extracts frontmatter + inline links from each file not already known to be something else (see § Workspace load)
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
| HTML5 drag and drop does not work inside the app (`dragDropEnabled: true`) | Tauri takes every native drag for a file drop: the import overlay shows and `dragover`/`drop` never reach the DOM | Drag with `mousedown`/`mousemove`/`mouseup` on `window`, never `draggable`. See `useTabDrag` in `TabBar.tsx` and the DnD handlers in `FileTreePanel.tsx` |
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
- **Scroll position is read from the view, under the same owner rule.** The edit view scrolls without telling the store. `EditorPanel` registers each new edit view with `registerEditorViewport(ownerId, read)`, where `ownerId` is `editorTabId()` when the view mounts, and `snapshotToOwnTab` (also `captureSnapshot` for segments) calls `syncEditorViewport()` first, which copies the view's position and cursor into the store only when `ownerId` still equals `editorTabId()`. The snapshot runs before the buffer swap, while the view still shows the leaving tab. Reading the view in a React effect cleanup does not work: it runs after the swap, when the old view is destroyed and the buffer belongs to the next tab. The position is a `ScrollAnchor` (`tabStore.ts`): the line block at the top of the view and that block's top relative to `scrollTop`, as CodeMirror's `scrollSnapshot()` records it. A pixel offset would land on another line, because a new view estimates the heights of the lines it has not drawn (tables, images, diagrams, wrapped paragraphs). `editorScroll.ts` holds the logic: `restoreScrollAnchor` writes the position in the new view's first measure, and `scrollAnchorOf` reports the position being restored until the view first scrolls, and the last position seen after the view is destroyed, because a custom viewer tab can unmount the view before `clearForCustomTab` snapshots. `MarkdownEditor` recreates its view when a setting changes (theme, font, zoom, line numbers, ...); it then carries the destroyed view's position and cursor to the new view of the same file, keyed by workspace root and path, instead of going back to the tab state's position. The raw-mode editor is not registered for tab switches and opens at the top. The preview layer keeps its own offset per workspace file in `PreviewLayer.tsx`, outside `TabState`, and reapplies it while images and diagrams load; clamped offsets in between are not recorded, and a scroll that moves away from the applied offset ends the restore.
- **Store content reaches the view as small changes.** When the `content` prop differs from the document (a save that formatted tables, an external change), `MarkdownEditor` calls `syncContent` (`contentSync.ts`), which dispatches only what differs: per run of padding when the number of lines is unchanged, as after table formatting, otherwise one change from the first to the last difference, and a cursor inside that range still moves to its start. Never replace the whole document: CodeMirror maps a cursor and a scroll position inside replaced text to its start, which sends the user to the top of the file. The transaction carries the `contentSync` annotation, and the update listener does not report it through `onChange`, since the store already holds that text. Line endings are normalized to LF before comparing, as CodeMirror does.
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

## Workspace load

`crates/core/src/load.rs` reads the notes. On a cloud folder with on-demand files (OneDrive, iCloud), a `stat` answers at once while a read downloads the file and can take from tens of milliseconds to a timeout. So a load avoids reads, and a read that fails must not look like a missing note.

**Files that are not notes.** `non_note_cache.rs` keeps `.brainmap/.cache/non-notes.json`: path, modification time (ns) and size of every `.md` that `parser::declares_note` rejected. A file with the same three values is skipped without a read. On the dissertation workspace the second open reads 352 of 4,054 files. Read errors and broken frontmatter are never cached. The file is safe to delete, a corrupt one or one of another version is ignored, and concurrent writers (app, CLI, MCP) each rename their own temporary file over it.

**Refresh.** `Workspace::reopen` also skips notes whose file still has the stamp it had when it was parsed (`Workspace::stamps`). A method that changes a note removes its stamp first, so the next refresh parses the file: it holds inline links that were not extracted again, or the old content if the write failed.

**Read failures.** A path that exists but cannot be read is listed in `Workspace::read_failures`, with `stale: true` when an older version of the note is still in memory. A directory that cannot be listed is one entry that covers everything in it. The list is part of `WorkspaceInfoDto`; the watcher emits `read-failures-changed` when a file event changes it; `validate` reports each entry. The app shows `ReadFailureBanner`, whose "Try again" calls `retry_read_failures`: it reads only the listed files (`RereadRequest::run`), without the slot lock, and then applies the result (`Workspace::apply_reread`).

**Unread content is never overwritten.** `ensure_writable` returns `READ_FAILED` for a listed path, and `ensure_vacant` refuses to create or move a note onto any existing file. `ensure_note_movable` and `ensure_folder_movable` hold every check of a move, including the notes whose links it would rewrite. They run before the first change on disk, and Tauri commands call them before `register_expected_write`. In the frontend, `saveNote` resolves to `false` when a save fails. Closing a tab or a segment goes through `unsavedWork.ts`, which asks before it discards edits that could not be saved, in the open tab, in other tabs and in the snapshot of a background segment.

**One load per workspace.** `AppState::open_once` runs one load per root; concurrent callers wait and get the same result. `open_workspace` does not change the active root: `workspaceStore.switchSegment` calls `switch_workspace` when it is going to show the result. A load leaves the screen alone when the user asked for another segment meanwhile; the segment is then listed as open and switching to it is immediate. While the stores are swapped, the backend already resolves paths against the new root and the editor still holds a file of the old one, so the swap waits for saves and loads that are running, and `saveNote` and the open actions refuse to start (`setSegmentSwapInProgress` in `editorStore.ts`).

Maintenance: bump `CACHE_VERSION` when `declares_note`, `split_frontmatter` or the required `Frontmatter` fields change so that a rejected file becomes acceptable. A new method that writes a note needs `ensure_writable` and the removal of the stamp before the change, and a case in `crates/core/tests/workspace_load.rs`.

## Header and window buttons

`tauri.conf.json` sets `titleBarStyle: Overlay` and `hiddenTitle`, so on macOS the page starts at the top of the window and the window buttons float over its top left corner, at `trafficLightPosition`. Other systems ignore these settings and keep their title bar.

- `useWindowControls` sets the class `has-window-controls` on the root element on macOS, and removes it in full screen, where macOS hides the buttons (`onResized` plus `isFullscreen()`). The class gives `--window-controls-width` and `--window-controls-height` a value. They are divided by `--ui-zoom`, because the buttons do not scale with the page.
- Anything that covers the top left corner of the window has to leave that room: `HeaderBar`, the home screen, the fullscreen canvas and video, and the maximized video panel do.
- `data-tauri-drag-region` moves the window. It works only for a press on the element that has the attribute, not on its children, and needs the permission `core:window:allow-start-dragging`. Tauri stops that `mousedown` at the document, where menus listen for presses outside them, so `useWindowControls` repeats the press on the body.
- `.app` has the height `100vh / --ui-zoom`. With `100vh` the status bar leaves the window when the user zooms in.

After changing any of this, check by hand what the tests do not reach: move the window by the header, double click on it, enter and leave full screen, and drop a file from Finder on a folder.

## Segment tabs

`segmentStore.openSegmentIds` is the list of tabs, in order, stored in `localStorage` under `brainmap:open-segments`. A listed segment may not be loaded: its tab came from the last session, or its load is running. A segment with an entry in `segmentStateCache` can be shown without a load.

- `main.tsx` calls `restoreLastSegment()` once, which opens the listed segment with the latest `lastOpenedAt`.
- `switchSegment` adds the tab before the load. If the load fails it removes the tab, unless the tab was there before. If the tab was closed during the load, it closes the workspace in the backend when the load ends; `closeSegment` does not call `close_workspace` while the path is in `openingPaths`, because the watcher starts at the end of the load.
- The last segment asked for wins, also while another swap runs. Asking for the segment on screen counts, so a running load does not replace it. Closing a tab does not count (`isClosing`).
- A load that ends while a dialog is open waits for it to close (`isDialogOpen`), because the dialog acts on the segment it was opened in. Every dialog needs `aria-modal="true"`.
- `closeSegment` shows the nearest tab that has a cached state. If there is none, it goes to the home screen and opens the nearest tab from there, so closing never waits for a load.
- `open_workspace` fails for a missing folder unless `create` is set, which only the "Create Folder as Segment" forms do. Otherwise a restored tab would create a deleted folder, or one on a drive that is not mounted.

**Edits outside `editorStore`.** An editor that saves by itself, with a delay, registers in `drawingSaves.ts` with `registerDrawing({ path, save })`. `switchSegment` calls `saveOpenDrawings()` before the backend changes the active root, and does not leave the segment when a save fails. `saveOpenDrawings()` takes the focus from the drawing first, because typed text is committed on blur. The editor also checks `isWritable(root)`, with the root it was mounted in, before each write, and is keyed by root and path, because two segments can have a file at the same path. Without these three, an edit is written into the other segment.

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

"Build PDF" goes one step further than reading: it runs TeX on workspace content, and building a document means trusting it. A document can run a shell command during its own build: latexmk passes names it reads from the document to helper programs through `sh`, so ``\bibliography{a`id>OUT`}`` executes `id` (reproduced with latexmk 4.86a). Nothing in BrainMap can close that route short of not using latexmk. What the build does do is avoid adding routes of its own. It passes no `-shell-escape`, so TeX stays in its restricted shell-escape mode. It passes `-norc`, so a `latexmkrc` in the workspace (Perl code that latexmk would execute) is never read. And it refuses a root file whose name contains a backtick, `$`, `%`, `~`, `"`, a backslash or a control character (`tex_build::check_root_name`): latexmk hands the name to `sh` between double quotes, refuses the other five itself, and accepts a backtick, which the shell would execute. A build runs only when the user chooses "Build PDF". See § LaTeX builds.

### Known limitations

- **Multi-segment double-delivery**: if two open workspaces both have watches whose canonical targets overlap, a single edit may deliver events to both pipelines.
- **Runtime-created symlinks**: a symlink created via Finder while the app is running is not detected until the workspace is reloaded. The arrow overlay icon appears only after a full topology reload.
- **Windows portability**: relative symlinks survive `git clone` on macOS / Linux. On Windows clones without `core.symlinks=true` the symlink materializes as a regular file containing the target text. The walker treats this as a broken symlink (logs a warning) and continues.

## LaTeX builds

"Build PDF" on a `.tex` file in the Files panel compiles it with the locally installed `latexmk` and opens the PDF with `open_in_default_app`. The code is `crates/app/src-tauri/src/tex_build.rs` (engine and root detection, process control, error extraction), `handlers::handle_plan_tex_build` (what to build), the `build_tex_pdf` command, `crates/app/src/utils/texBuild.ts` (save, toasts, opening the PDF), and `stores/texBuildStore.ts` with `components/Layout/TexBuildIndicator.tsx` (the "Building…" indicator).

### Build model

latexmk runs in the directory of the root document with no output or auxiliary directory, so the PDF and the auxiliary files land beside the root file and builds are incremental. The command line is:

```
latexmk -norc <-pdf | -xelatex | -lualatex> -interaction=nonstopmode -halt-on-error -file-line-error ./<root file name>
```

- `-norc` means no `latexmkrc` is read, neither the user's nor the project's. An rc file is Perl that latexmk executes, and its settings (`$out_dir`, `$jobname`, `$pdf_mode`, preview modes) would move the PDF, override the engine, or keep the output pipe open after latexmk exits.
- The `./` prefix keeps a file name that starts with a dash from being read as an option.
- The environment sets `max_print_line=10000`, `error_line=254` and `half_error_line=238`. TeX otherwise wraps log lines at 79 columns and splits the `file:line: message` lines the error extraction looks for.
- Standard input is closed and no `-shell-escape` is passed.

latexmk is searched in the entries of `PATH` and then in `/Library/TeX/texbin`, `/opt/homebrew/bin`, `/usr/local/bin`, `/usr/texbin` and `/usr/bin`. A macOS app started from Finder gets `PATH=/usr/bin:/bin:/usr/sbin:/sbin`, which does not include the TeX directory. The child's `PATH` starts with latexmk's own directory, because latexmk calls the engine, `perl` and `biber` by name.

### Root document and engine

`handle_plan_tex_build` resolves the root in this order:

1. A `% !TEX root = <relative path>` comment in the first 4 KB of the clicked file. The target must be an existing `.tex` file inside the workspace. A comment that names the file itself declares it to be the root even without `\documentclass`.
2. The clicked file, when it has `\documentclass` on a line that is not a comment.
3. The only `.tex` file in the same directory that has `\documentclass`. This is what makes a section file that is pulled in with `\input` buildable. Several candidates are an error that lists them. A directory with more than 200 other `.tex` files is not searched at all (`TEX_NOT_ROOT`), because an answer from part of them could name the wrong root.

"New LaTeX" in the Files panel (`createFileKind: "latex"` in `CreateNoteDialog.tsx`) creates a root. Its dialog refuses a file name that could not be built: the characters `check_root_name` refuses, a control character, and a leading dot (the last one is stricter than the backend, which lets such a name through to a TeX error). The file is written with `LATEX_SKELETON` (`utils/latexSkeleton.ts`), a complete `article` document whose fixed title gives the first build a page. The file name is not put in the document, because pdfLaTeX fails on names outside Latin script. A second root created in a folder that already has one stops rule 3 for the section files there; they then need a `% !TEX root` comment.

A root inside an ignored directory is rejected with `reject_ignored_path`, since the build writes beside it. A root whose file name latexmk cannot be given safely is rejected with `TEX_ROOT_INVALID` (see § Threat model); `latexmk_command` repeats that check at the point where the name reaches latexmk.

`detect_engine` reads the root file only: a `% !TEX program = <pdflatex | xelatex | lualatex>` comment (`TS-program` is accepted too), then the preamble (`\directlua`, `luaotfload`, `luacode`, `luatexja` select LuaLaTeX; `xeCJK`, `xltxtra`, `xunicode` select XeLaTeX; `fontspec`, `unicode-math`, `polyglossia` alone select LuaLaTeX), then pdfLaTeX. A preamble split over `\input` files needs the comment. Sources are decoded lossily, so a Latin-1 file does not fail the inspection.

### Process control

- `build_tex_pdf` is an `async` command. It plans under the workspace slot lock, releases it, and runs `tex_build::build_pdf` inside `tauri::async_runtime::spawn_blocking`. It takes the workspace root as an optional `root` parameter, which the frontend reads before it saves the editor buffer: the active workspace can change while that save is awaited, and the relative path belongs to the workspace the menu was opened in.
- A build belongs to the app, not to a workspace. Closing the workspace or switching segments does not stop it, and its result toast appears in whichever segment is active when it ends. The home screen renders neither the toast nor the indicator, so a build that ends with no workspace open shows its result when the next one opens.
- `TexBuildRegistry` (held by `AppState`) allows one build per root at a time, keyed by canonical path so that two symlink aliases of one file collide. The guard frees the root on drop.
- The child runs in its own process group. After 10 minutes (`BUILD_TIMEOUT`) the group is killed with `/bin/kill -KILL -- -<pgid>`.
- `lib.rs` calls `TexBuildRegistry::kill_all` on `RunEvent::Exit`. A build would otherwise keep running after the app has quit, with nothing left to enforce the timeout.
- After either kill, `clean_after_kill` deletes `<root>.pdf` and `<root>.xdv` if the build wrote to them, runs `latexmk -norc -c`, and deletes the `.aux` files under the root's directory (three levels deep) that were modified since the build started. A build killed mid-run leaves a truncated `.aux`, and every later build then fails with `File ended while scanning use of \@writefile`. It also leaves a PDF fragment where the last good PDF was. The sweep goes by modification time, so it also removes the `.aux` of another document in those directories if that document was being built at the same moment; that build then runs an extra pass.
- Output is drained by two threads that keep the tail of each stream (between 64 and 128 KB). After the child exits they are waited for at most 2 seconds, so a grandchild that inherited the pipe cannot hang the build.

### Errors

Errors that come from the build itself are `CODE: message` strings, which the frontend splits with `splitTaggedError` (`api/errors.ts`). Errors raised before a build is planned have no code, as in the other handlers: `Not a .tex file`, `File not found`, `Failed to read file`, the path validation messages, the ignored-folder message, and `No workspace open`. The frontend shows both kinds the same way.

| Code | Meaning |
|---|---|
| `TEX_ENGINE_NOT_FOUND` | latexmk is in none of the searched directories. |
| `TEX_NOT_ROOT` | The file has no `\documentclass` and no single root could be found beside it. |
| `TEX_ROOT_INVALID` | A `% !TEX root` comment points outside the workspace, or to something that is not an existing `.tex` file; or the root's file name has a character latexmk cannot be given. |
| `TEX_BUILD_IN_PROGRESS` | The same root is already being built. The frontend shows this as information. |
| `TEX_BUILD_FAILED` | latexmk exited with an error or could not be started. |
| `TEX_PDF_NOT_FOUND` | latexmk exited with 0 but the PDF is not beside the root. |
| `TEX_BUILD_TIMEOUT` | The build passed the deadline and was stopped. |

The `TEX_BUILD_FAILED` message is chosen in this order, and truncated to 300 characters:

1. The first error in `<root>.log`: a `file:line: message` line or a line starting with `!`, with the `(package) ...` continuation lines of a package error joined to it. The message then ends with `(see <root>.log)`. The log is read only when it was modified since the build started, so that a log from an earlier run is not reported. The exception is a second build of an unchanged failing document: latexmk does not run TeX again and prints `gave an error in previous invocation of latexmk`, and then the old log is the right one.
2. The first such line in latexmk's captured output.
3. latexmk's own diagnosis: the lines under `Collected error summary`, or a `Latexmk:` line containing `Maximum runs` or `Filename`. This covers BibTeX and biber errors and auxiliary files that never stabilize.
4. A `command not found` or `No such file or directory` line (a missing engine).
5. The exit code.

### Platform status

Implemented and tested on macOS. The code has `cfg` branches for Windows (`latexmk.exe`, no process group, the timeout kills only the direct child), which have never been compiled or run.

### Alternatives rejected

- A separate auxiliary directory outside the workspace would keep the Files panel clean, but `latexmk -auxdir=<dir>` fails on `\include{sections/one}` because the subdirectory does not exist there (`I can't write on file 'sections/one.aux'`).
- Honoring `latexmkrc` was rejected for the reasons listed under `-norc`. It could return as an opt-in setting (`.claude/todo/tex-build-follow-ups.md`).

### Maintenance

Update this section when the latexmk flags, the search directories, the root or engine rules, the file-name rule, the error codes, the order in which a failure message is chosen, the timeout, or the cleanup rule change. Error codes are duplicated in `crates/app/src/api/errors.ts` (`TEX_BUILD_IN_PROGRESS_TAG`), the `.tex` extension check in `utils/fileExtensions.ts` (`isTexFile`), and the refused file-name characters in the same file (`TEX_UNSUPPORTED_NAME_CHARS`, used by the create dialog); keep them in sync with `tex_build.rs` and `handlers::has_tex_extension`. The tests in `tex_build.rs` under `mod real` run the installed latexmk and skip themselves when TeX is absent, so a change to flags or environment must be run on a machine that has TeX.

## LaTeX editor support

A `.tex`, `.sty` or `.cls` file opens in the raw editor (`MarkdownEditor` with `raw`), which adds `latexSupport(...)` from `components/Editor/cmLatex.ts` for these files and nothing else. The feature set follows what the TeXiFy plugin shows in IntelliJ. It was delivered in three stages (reading, typing, checking and navigating); see `.claude/reviews/archive/latex-editor-support-plan.md` and `.claude/todo/latex-editor-follow-ups.md`.

### Modules

| File | Role |
|---|---|
| `latexScan.ts` | `scanLatex(text): LatexDoc`, the structure of the document: environments, structural problems, sections, labels, references, citations, inputs, macros, styled ranges, math ranges, opaque ranges. Pure, no CodeMirror. |
| `cmLatexLanguage.ts` | The tokenizer (`StreamParser`) behind the syntax colors. |
| `cmLatexState.ts` | `latexDocField`, the `StateField<LatexDoc>`, and `latexDocOf(state)`. |
| `cmLatex.ts` | `latexSupport(opts)`, the single entry point. |
| `cmLatexFold.ts`, `cmLatexStyledText.ts`, `cmLatexTyping.ts`, `cmLatexCompletion.ts`, `cmLatexLint.ts`, `cmLatexNavigation.ts`, `cmLatexPairHighlight.ts`, `cmLatexMathPreview.ts`, `cmLatexGutter.ts` | One feature each: a pure function with the logic and a thin extension around it. |
| `latexCommands.ts` | The commands and environments completion offers. Data only. |
| `TexEditorActions.tsx` | "Build PDF" and the outline in the header of a `.tex` file. |
| `latexFixtures.ts` | Documents shared by the tests. Not imported by the app. |

### One scan, many readers

`latexDocField` holds the result of `scanLatex` and is recomputed only when the document changes. Every feature reads it through `latexDocOf(state)`. No feature scans the text itself, and nothing recomputes while the user is not editing: the outline reads the field when its dropdown opens.

The scan is one linear pass. It keeps a brace stack and an environment stack that are independent of each other, and it captures command arguments without looking ahead (a command arms a capture, the next `{` takes it), so unbalanced input costs the same as balanced input. A document longer than `LATEX_SCAN_MAX_CHARS` (1,000,000 characters) is not scanned: it gets `EMPTY_LATEX_DOC`, and the colors and bracket matching still work. The log records it when such a file is opened; a document that grows past the limit while open loses the structural features without a log line. Measured in the app's WebView on 2026-12-15: 618,121 characters of a real book chapter in under 1 ms; 975,000 characters of dense markup (a command, math, a label, a reference and a comment on every line) in 15 ms; 400,000 characters of the same in 6 ms.

### Rules the scanner and the tokenizer share

Change `latexScan.ts` and `cmLatexLanguage.ts` together; `cmLatexLanguage.test.ts` checks that they agree on the fixtures.

- A comment runs from an unescaped `%` to the end of the line.
- The verbatim environments (`VERBATIM_ENVIRONMENTS`: `verbatim`, `Verbatim`, `lstlisting`, `minted`, `comment`, `filecontents`, `luacode`, `tcblisting` and relatives) are opaque up to their literal `\end{name}`; one that is never closed is opaque to the end and is an unclosed `\begin`. So are the environments the document defines, from the definition on, with `\lstnewenvironment`, `\DefineVerbatimEnvironment`, `\RecustomVerbatimEnvironment`, `\newtcblisting`, `\renewtcblisting` and `\newminted` (`VERBATIM_ENVIRONMENT_DEFINERS`; `\newminted{lang}` defines `langcode` and `langcode*`, or only the name in its optional argument, which must be a plain word on the line of the command). At most `MAX_DEFINED_VERBATIM` (50) names are kept, a name is a plain word, `document` is never one, and a definer inside a definition defines nothing. The two groups of code after the name of `\lstnewenvironment` are a definition.
- `\verb` is opaque up to its delimiter on the same line; blanks may come before the delimiter. The first brace argument of `\url`, `\path`, `\nolinkurl` and `\href` is opaque: a `%` or `$` in it is text. So is the code of `\lstinline` and `\mintinline`, in braces or between two copies of another character (`\lstinline|x|`; a closing brace, a percent sign or a backslash is never that character). An opaque argument ends at a blank line or after 2,000 characters if its brace never closes.
- Nothing after `\end{document}` is read.
- A `*` belongs to a command only for the starred forms the features know (sectioning, reference, citation and definition commands, `\verb`).
- A paragraph ends at a blank line, and a line that holds only spaces or tabs is a blank line. (CodeMirror calls a tokenizer's `blankLine` for a zero-length line only, so the tokenizer checks for a line of blanks itself.)
- Math opened by `$`, `$$`, `\(` or `\[` ends at the end of the paragraph if it was not closed, and each delimiter closes only what it opened. Inside math, the argument of `\text` and its relatives is text, and a `$` in it does not end the math. A math environment ends at its `\end`, or when the `\end` of an environment around it closes it.
- No command waits for its argument across a paragraph, across other text, or past a closing brace.
- `\begin` and `\end` inside a definition (the groups of `\newcommand`, `\newenvironment`, the xparse definers and their relatives, the body of a `\def`) are a macro's text: they are not matched against the document's environments and do not switch the tokenizer to math or verbatim.
- Scanner only: a sectioning command is a section when a title group follows it, the title holds no macro parameter, it is not inside a definition, and it is not inside an argument group opened in the same paragraph. A group is an argument when it follows a command or another group on the same line; a group that starts a line or follows text is a plain group. That keeps `\titleformat{\section}{...}` out, keeps `{\let\clearpage\relax \chapter{Intro}}` in, and keeps the sections below a brace that is still open from an earlier paragraph while the user types. A definition body that is never closed still hides the sections after it.
- Scanner only: `optionLabels` holds the names, with their ranges, given by a `label=` key in a bracket argument (listings, tcolorbox, thmtools) or in the argument of `\lstset`. A `]` reads the text since the `[` it closes; the last four open brackets of the paragraph are remembered, so a bracket inside the options or a stray one before them does no harm and no character is read more than four times. The options of a verbatim `\begin` are read up to their closing bracket, also over several lines. TikZ uses the same key for node labels, so these names count as defined for the reference check and as targets of Cmd+click, and nothing else. `labelsFromElsewhere` is set when labels can exist that the scan does not record: `\import` and its relatives, `\externaldocument`, an `\input` whose name is not in braces, the `subfiles` class (read ahead on the line of `\documentclass`, without a capture, so class options stay ordinary text), a `\label` inside a definition, and a `\label` after the `\end{document}` the scan stopped at (one that sat in an example).
- Scanner only: a name argument longer than 500 characters is ignored and a title is cut at 300, which keeps the scan linear when such arguments are nested.

### Why the tokenizer is written here

CodeMirror's legacy `stex` mode emits error tokens for valid LaTeX (a period or an accented letter in math, `\\` in display math), and 16 of the app's 24 code themes color them. It also colors nothing inside math environments and reads `%` in `\url{}` as a comment. The `codemirror-lang-latex` package needs newer `@codemirror/view` and `@codemirror/state` than the app has. The tokenizer here never emits an error token: what it does not know is plain text.

### Features, stage 1

- Colors come from `buildCodeHighlight(resolveCodeTheme(codeTheme, isDark))`, the same style as markdown code blocks.
- `bracketMatching()` for braces and brackets. A bracket without a partner gets no alarm color, since a half-open interval such as `[0, 1)` is ordinary LaTeX.
- The language declares `%` as its line comment, so CodeMirror's comment toggle (Cmd+/) works on LaTeX.
- Folding (`latexFoldRange`), computed from the start of the line only, because CodeMirror passes a line block that spans the hidden lines once a line is folded: a line with the `\begin` of a matched environment hides its body; else a section line hides up to the next section of the same or a higher level, the `\end` of the environment the section sits in, or `\end{document}`; else the `\documentclass` line hides the preamble. Trailing blank lines stay out of a fold.
- Styled text (`styledTextRanges`): mark decorations on the visible ranges only. The classes change weight, slant, decoration or family and never size or spacing (the `.cm-line` rule).
- The language's own data sets the brackets that auto-close to `( [ {`, without the backtick the raw editor adds for other files, because a backtick opens a LaTeX quote. The language is installed at high precedence so that this holds wherever `latexSupport` sits in the editor's extension list.
- `latexSupport` puts the class `cm-latex` on the editor element. Every LaTeX rule in `App.css` is scoped to it, so folds in markdown notes keep their look.

### Features, stage 2

For `.tex` files that are not read-only (`document && !readOnly` in `latexSupport`).

- Pairing (`latexInput`, an input handler at high precedence, ahead of CodeMirror's `closeBrackets`):
  - An opening bracket typed after an unescaped backslash is inserted alone.
  - `}` in front of a `}` steps over it when the scan reports no brace problem: a new brace could only be a stray. This is how the user types through braces a completion inserted, which `closeBrackets` does not track. Not in opaque text, whose braces the scan does not count.
  - `$` wraps a selection. Inside math opened by `$` earlier in the paragraph (`isInsideDollarMath`: an odd number of unescaped, non-opaque `$` between the start of the paragraph and the cursor, reading back at most 200 lines) it steps over a following `$` or is inserted alone. Outside, it opens a pair when what follows is the end of the line, a blank or closing punctuation. After a backslash and in opaque text it is left to the editor. One unbalanced `$` earlier in a paragraph inverts the rule for the rest of that paragraph, and a list written without blank lines is one paragraph.
- Backspace (`latexBackspace`) between the two signs of an empty pair, where the first is an opener, removes both.
- Enter, two key bindings at high precedence that fall through when their conditions do not hold. Shift+Enter is not bound and stays a plain newline.
  - `latexEnterAfterBegin`: the cursor is at the end of a line that ends in `\begin{name}` and its arguments (one level of nested braces), the `\begin` is not opaque, and the scan reports an unclosed `\begin` of that name. It inserts a line and `\end{name}`. The line is indented by the indent unit, except for the verbatim environments, where the indent would print. `document` is closed only when nothing but blanks follows, since text after `\end{document}` is ignored. A document over the scan limit has no problems recorded, so no `\end` is added there.
  - `latexEnterInList`: the innermost environment around the cursor, closed or still open, is `itemize`, `enumerate` or `description` (the environment comes from the scan, so there is no continuation in a document over the scan limit). At the end of an `\item` line with text (a label alone is not text) it starts the next item. On a line that is exactly an indent and `\item ` right below another item, which is what a continuation leaves, it removes the `\item` as its own undo step. Any other `\item` line gets a plain newline, and so does one that ends in a comment (the cursor is then in opaque text).
- Completion (`latexCompletionSource`): by the last 300 characters before the cursor on the line. Inside the braces of `\begin`/`\end`, of a reference command, a citation command or an input command it offers environments, labels, `\bibitem` keys or workspace `.tex` paths relative to the open file; after a backslash and at least one letter (or on request) it offers `latexCommands.ts` and the document's macros. The result covers the word before the cursor, and the letters after it only when the two together are an existing option (the cursor is inside a command or name that is then replaced whole); the popup filters on the whole range, so a command typed in front of other letters must be matched by what was typed. A command gets braces and tab stops unless a brace already follows it; a document macro gets them for its mandatory arguments. Nothing is offered in opaque text (`isCursorInOpaque`, which counts the end of a comment). Nothing is offered either at the end of a word that is a complete option, inserts nothing more than itself and begins no other; the same test is the result's `validFor`, so an open popup closes when the word becomes complete. The workspace file list is read through a getter when completion runs.
- Snippets end in a last tab stop after the braces, so Tab leaves them. No snippet uses the same numbered stop twice: linked stops need multiple selections, which the editor does not enable. `\begin` therefore completes to `\begin{}` only, and the `\end` comes from Enter.
- The popup is configured with `selectOnOpen: false`: with `activateOnTyping`, a selected first option would turn Enter into "accept". Tab is bound, at the precedence of the completion and snippet key maps, to "accept the first option when none is selected", so it also works inside an unfinished snippet.
- Opaque positions and brace problems come from the scan, so in a document over the limit `$` pairs inside comments too and `}` always steps over a `}`.

### Features, stage 3

The pair highlight is on for every LaTeX file. The rest is for `.tex` files (`document` in `latexSupport`), read-only or not.

- Pair highlight (`environmentPairAt`): with one empty selection inside the `\begin{...}` or the `\end{...}` of a matched environment, both get the class `cm-latex-environment-match`. A view plugin rebuilds the two marks when the document or the selection changes.
- Lint (`latexDiagnostics`, run by `@codemirror/lint`'s `linter` 400 ms after the last edit): the scan's structural problems are errors; a label defined again and a reference to a label that does not exist are warnings. References are checked only in a self-contained document: one that has `\documentclass`, no input command, and no `labelsFromElsewhere`. A name in `optionLabels` counts as defined, so do `LastPage` and `TotPages` (made by the `lastpage` and `totpages` packages), and a reference whose name holds a backslash is not checked. At most `MAX_LATEX_DIAGNOSTICS` (100) are shown, in document order. Citations are not checked: the keys usually live in a `.bib` file the editor does not read. A document over the scan limit has no diagnostics.
- Navigation (`latexNavigationTargetAt`, `resolveTexInput`): Cmd+click (Ctrl+click) inside the argument of an input command opens the file as a tab; inside a reference it moves the cursor to the label in the same file (a `\label`, else a `label=` option). The file is looked up in the workspace file list, relative to the directory of the open file and then to each directory above it (TeX resolves against the root document's directory, which the editor does not know), with `.tex` appended first; when no path matches exactly, letter case is ignored. A target that is not found shows a toast. The pointer cursor uses the `cm-cmd-link-hover` class the markdown link navigation already has.
- Math preview (`mathAt`, `mathPreviewSource`, `renderMathPreview`): a hover tooltip, after 600 ms on a formula, with the formula typeset by KaTeX. Delimiters are removed and `\label{...}` is removed. An environment is rebuilt around its content under a name KaTeX knows: `multline` as `gather`, `flalign` as `align`, `eqnarray` as an `array`, and `math` and `displaymath` leave only their content. Every name in `MATH_ENVIRONMENTS` must typeset, which a test checks. The document's macros are passed as KaTeX macros (`katexMacros`) when their body is recorded, is at most `MAX_PREVIEW_MACRO_BODY` (100) characters, uses its last argument (KaTeX reads the arity from the body), uses no argument twice, and defines nothing. A macro that copies its argument lets a short formula grow without bound, and KaTeX's `maxExpand` counts expansions, not their size; lowering it also breaks ordinary formulas, because KaTeX's built-in macros count against it, so it stays at the default. With no copying, `expandedLength` is an upper bound on what a formula expands into, and `previewMacros` passes no document macro when that bound is over `MAX_PREVIEW_EXPANDED` (20,000 characters) or a macro reaches itself. A formula that holds a definition (`\def`, `\newcommand`, `\let` and relatives, which KaTeX would run) has no preview. KaTeX runs with `throwOnError: false`, `trust: false` and `maxSize: 50`; its output is the only HTML set through `innerHTML`. `renderMathPreview` also catches what KaTeX throws from its own assertions and returns null, and the formula is typeset before the tooltip is returned: an exception inside a tooltip's `create` deactivates CodeMirror's tooltip plugin, and with it the lint messages and the completion popup. The preview closes on any edit (`hideOnChange`), is anchored at the hovered line, and scrolls past 320 px. A formula longer than `MAX_PREVIEW_SOURCE` (2,000 characters) has no preview.
- Build marker (`latexBuildGutter`): a gutter with one marker, on the line of `\begin{document}`, that calls `buildTexPdf(path)`. The marker listens for the press itself, so only the icon is clickable, and only the main button without Ctrl starts a build. A file without that line has an empty gutter.
- Hover tooltips of both kinds are hosted by CodeMirror in `.cm-tooltip-hover`, styled in `App.css` under `cm-latex`.

### Maintenance

- The click and hover handlers are tested in jsdom, which has no layout: the test overrides `posAtCoords` (and `coordsAtPos` for a hover) on the view, dispatches the DOM event, and for a hover waits past the hover time. See `cmLatexNavigation.test.ts` and `cmLatexMathPreview.test.ts`.
- Never let a tooltip's `create` throw (see the math preview above).
- A new feature reads `latexDocOf(state)`. If it needs something the scan does not record, add it to `LatexDoc` and to the scan; do not scan again.
- Keep `latexSupport`'s options free of values that change while a file is open, and add no dependency to the effect in `MarkdownEditor.tsx` that creates the editor: each change recreates the editor and drops fold state.
- Never add an error or invalid token to the tokenizer.
- After changing the scanner, run it over a body of real documents and look at the problems it reports; a false error on a valid document is the costly failure. Update the measured times above when the scan changes shape. `latexScan.property.test.ts` holds timing tests for inputs that once took quadratic time (nested references, `\end` with no `\begin`, `\verb` delimiters that never close); add one for any new construct that looks ahead or walks a stack.
- Tests of the tokenizer must drive it as CodeMirror does. The helper in `cmLatexLanguage.test.ts` calls `blankLine` for a zero-length line only, and two tests go through the real `latexLanguage` and its parse tree.
- A snippet in `latexCommands.ts` must not have a backslash right before a brace (`\{` is an escaped brace in CodeMirror's snippet syntax) and must not repeat a numbered stop. `cmLatexTyping.test.ts` expands every snippet.
- Tests that drive typing send one character at a time through the editor's input handlers and keys through `runScopeHandlers`, with the editor's own key map, history and `closeBrackets` installed after `latexSupport`, as `MarkdownEditor` does (`cmLatexTyping.test.ts`). The completion popup can be opened in jsdom once `Range.prototype.getClientRects` and `getBoundingClientRect` are stubbed, which that file does. A check in the running app must also type one character per task: several characters inserted in one task reach the editor as a paste and skip the handlers.
- Update this section when a stage lands, when a shared rule changes, or when the size limit moves.

## Markdown list lines

In the markdown editor the wrapped rows of a list item start under the item's text (a hanging indent), at every nesting depth. `cmListSpacing.ts` and the `.cm-list-line` rules in `App.css` do this together.

- A list line starts, after optional leading whitespace, with `- `, `* `, `+ `, `N. `, `N) ` or a lettered or roman marker that gets the ordered widget (`a. `, `iv. `). Lines in fenced code blocks are skipped.
- `listLineIndent` describes what stands between the start of the line and its text: the leading whitespace in columns, the widget that replaces the marker (`bullet`, `ordered`, `task` or `none`), and the characters that are shown as typed, which include up to four spaces before the text. With more, one space counts, as CommonMark reads such a line after a marker; the same limit is applied after a task box. It mirrors what `cmBulletDecorations.ts`, `cmOrderedListDecorations.ts` and `cmCheckboxDecorations.ts` replace. Change them together.
- A task line is always indented by its checkbox. While the cursor is on the line the checkbox gives way to the typed `- [ ]`, which is usually wider (20 to 34px in a monospace font, between 2px narrower and 17px wider in proportional ones), so the first row's text then stands apart from the wrapped rows. Following it with the indent was tried and dropped: every row of the item rewrapped when the cursor entered it, and a click on a task item could move everything below it.
- The line decoration carries a class per widget (`cm-list-bullet`, `cm-list-ordered`, `cm-list-task`, `cm-list-none`), `--list-text` (the width of the leading whitespace plus the typed characters) and, for an ordered item, `--list-marker-text` (the width of its marker's text). `App.css` adds the widget's width (`--list-marker`) and applies the sum as `padding-left` and as a negative `text-indent`.
- Both widths are measured on a canvas in the editor font, which `MarkdownEditor.tsx` and the Settings preview pass to `listSpacing` through `markdownDecorationExtensions` (`cmMarkdownDisplay.ts`). The size it passes is the editor font size times the UI zoom, because that is the size the text is laid out at and system fonts space their glyphs differently per size. Where there is no canvas (jsdom) the widths fall back to one `ch` per character, which is exact for monospace fonts only.
- The bullet and the checkbox have fixed widths, written once on the widget and once as `--list-marker`. An ordered marker is as wide as its text: the line and the widget apply the same expression to `--list-marker-text`, each in its own em, so the widget is as wide as the room the line reserves. These properties are not registered with `@property`. A registered length would let the widget inherit the resolved width, but WebKit applies the UI zoom twice to a registered length used in `padding-left` (22px became 33px at 150%).
- Leading whitespace beyond `MAX_HANG_COLS` (32 columns) does not add to the indent, and neither does a run of more than four spaces after the marker, so a marker with a long run of spaces on either side keeps a usable text column in a pane of ordinary width. In a narrow pane the 32 columns alone can still take most of the width (see Not covered below).
- Inside a callout the line's own left padding is 14px and not CodeMirror's 6px; `.cm-callout-line` sets `--list-base` for that.

### Why the widths travel in the decoration

Every width that moves a list line is part of its line decoration. A first version published the width of a space as a CSS variable on the editor element after layout. CodeMirror did not see that change: lines rewrapped, its height map kept the old heights, and in a proportional font a click landed on the line above. A changed decoration makes CodeMirror redraw and measure the line again.

Bundled fonts load lazily (`fonts.ts`), so the first editor that uses one measures with the fallback font. The plugin waits for `document.fonts.load()` of the editor font, measures again, and dispatches an effect that rebuilds the decorations when the widths changed. The `loadingdone` event is not used: in a hidden WKWebView window it did not fire within four seconds although the face had loaded, while the `load()` promise resolved in 14ms.

### Maintenance

- A new marker widget, or a change to the width of one, needs its `--list-marker` rule in `App.css` and its case in `listLineIndent`.
- A new line style with its own left padding that can contain list lines sets `--list-base`, as `.cm-callout-line` does.
- jsdom has no layout and no canvas. `cmListSpacing.test.ts` covers the decorations and the font reload with a stubbed canvas. Alignment, the height map and clicks need a real engine: check that the first text character of an item and the left edge of its wrapped rows have the same x, that `view.lineBlockAt(line.from).height` equals the height of the line's element, and that a real click on a wrapped row lands on that line, in a monospace and in a proportional font, in a note shorter than the pane, and at a UI zoom other than 100%. In WebKit the text of the first row reports whole pixels and the wrapped rows report fractions, so a difference below 1px is expected.
- A window in the background does not run `requestAnimationFrame`, so CodeMirror does not measure there until `view.measure()` is called. Do not read a stalled measure in the isolated test instance as a bug.
- Not covered: continuation paragraphs indented under an item, list items inside a blockquote (`> - item`), list-looking lines that the markdown parser reads as indented code, and a cap on the indent relative to a narrow pane (`.claude/todo/list-hanging-indent-gaps.md`).
- Update this section when the set of list markers, a marker widget or the source of the measured widths changes.

## Settings modal

The Settings dialog lives in `crates/app/src/components/Settings/`. It opens on Home and has three views, held in its own state and not persisted:

- Home (`SettingsHome.tsx`) shows four quick toggles (line numbers, line wrapping, spell check, canvas minimap) and one tile per section with its setting count.
- A section shows a sidebar and the section component from `sections/` (`GeneralSection.tsx`, which the UI calls Appearance, `EditorSection.tsx`, `FormattingSection.tsx`, `GraphSection.tsx`, `CanvasSection.tsx`, `LayoutSection.tsx`). Each component subscribes only to the `uiStore` fields it uses.
- Search results (`SettingsSearchResults.tsx`) replace either view while the query is not empty. Picking a result opens its section, scrolls the row into view and sets `data-highlighted="true"` on it for `HIGHLIGHT_MS`. A row hidden behind another row (`dependsOn`) highlights the row that reveals it.

### Registry

`settingsRegistry.ts` is the single source of truth for the rows: id, section, card, label, hint, search keywords and `dependsOn`. A section renders a row as `<SettingRow id="…">`, which takes its label and hint from the registry and passes the label's element id to the control through a React context, so every switch, slider, select and button group is named by its row. The Home and sidebar counts and `searchSettings` (`settingsSearch.ts`) read the registry. Search ranks a label that starts with the query first, then a label that contains it, then rows where every word of the query appears in the label, card, section, hint or keywords. The parity test in `SettingsModal.test.tsx` fails when a section renders a row the registry does not list or the registry lists a row no section renders.

Controls come from `settingsControls.tsx`: `SettingCard`, `SettingRow`, `Switch` (`role="switch"`), `ButtonGroup` and `ChipToggles` (buttons with `aria-pressed`, single and multiple choice), `Slider`, `SelectControl`, `FontFamilySelect`, `ThemeGallery`, `ColorSwatches`, `ColorInput`, `SectionResetButton`. A card's Reset button resets only that card; `resetFontPrefs` resets more, so it is a section-level button whose label lists what it resets.

The theme gallery draws each miniature inside an element with `data-theme`, so the theme blocks in `App.css` supply its colors. For that reason the typography and tooltip variables live in a `:root`-only block: inside a `[data-theme="light"]` subtree they would otherwise fall back to their defaults.

### Live preview

The Editor and Formatting sections show `SettingsEditorPreview.tsx`, a read-only CodeMirror view of a fixed sample note. It builds from the same functions as the editor, `markdownLanguageExtensions` and `markdownDecorationExtensions` in `Editor/cmMarkdownDisplay.ts`, and carries `data-theme` from the editor panel's theme override the way `AppLayout` does. Its content ignores pointer events, because a click would move the cursor and show raw markdown through the cursor-aware decorations. A synchronous, display-only extension added to the editor goes into `cmMarkdownDisplay.ts` so the preview shows it too; an extension that edits, navigates, loads files, loads a library asynchronously or keeps a cache stays in `MarkdownEditor.tsx`.

### Focus and keys

The modal is a `role="dialog"` that takes focus when it opens and gives focus back when it closes. When a view change removes the focused element (a tile, a search result, a sidebar button), focus returns to the dialog, and Tab and Shift+Tab wrap inside it, so focus never reaches the app behind the overlay. A click closes the modal only when it starts and ends on the overlay. `handleSettingsKeyDown` (`settingsKeyboard.ts`) is its `onKeyDown`: Escape clears a non-empty search and otherwise closes the modal, except while it ends an accent or IME composition; ⌘F focuses the search field; ⌘Z and ⌘Y in a text field stay in the field, so `App.tsx` does not undo a file operation. Every other key without ⌘ or Ctrl stops at the modal, so the window and document listeners behind it (canvas tools, file tree, graph, tab bar) do not react. Keys with ⌘ or Ctrl still reach the global shortcuts. The header drag ignores mousedowns on inputs, buttons, selects, links and labels.

### Size

`settingsSize.ts` computes the size from the size the user last resized to (`uiStore.settingsSize`, `null` until then) and the window in CSS px (`innerWidth / uiZoom`). The preferred size is 1080 × 720, the minimum 760 × 480, and both are capped at 94% of the window, so the minimum never exceeds the maximum. A stored size below the minimum, such as the 640 px default of the old modal, gives the preferred size. CSS sets no size limits on `.settings-modal`. The side-by-side preview needs about 980 px; below a 720 px content width a container query stacks it above the cards.

### Maintenance

- A new setting needs a registry entry and a `<SettingRow>` in its section, and if it changes how notes look, a line in `PREVIEW_SAMPLE` that shows it.
- A new section needs its id in the `SettingsSectionId` union and an entry in `SETTINGS_SECTIONS` (`settingsRegistry.ts`), a component in `SECTION_COMPONENTS` (`SettingsModal.tsx`) and an illustration in `ART` (`SettingsHome.tsx`).
- Update this section when the views, the key rules, the size rule or the preview's source of extensions change.
