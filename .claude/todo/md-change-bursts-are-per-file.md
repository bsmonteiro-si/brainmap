# Bursts of `.md` changes are processed and emitted one file at a time

Non-markdown changes are batched into one `files-changed` event. Markdown changes still go one by one through `process_md_change`: each takes the slot lock, reloads the note, and emits a `topology-changed` (and `node-updated`) event, and `graphStore.applyEvent` copies `nodes`, `edges` and `workspaceFiles` for each. A `git pull` or a tool that rewrites hundreds of notes produces that many store updates, each rebuilding the file tree and the graph view. Events for `.md` files without frontmatter also log one WARN each (`watcher: error processing md file change`).

## Proposal

Batch markdown paths per debouncer callback, apply them under one lock, emit one merged diff.
