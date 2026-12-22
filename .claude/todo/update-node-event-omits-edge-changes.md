# `update_node` does not report edge changes

`commands.rs` `update_node` emits a `topology-changed` with only the updated node and no added or removed edges. Per a plan review on 2026-12-21, `Workspace::update_note` re-adds the node, and the watcher skips the app's own write (`consume_expected_write`), so links added or removed in a note's body or frontmatter by an in-app save reach the frontend's `edges` only after a reload. Not verified by a test yet.

## Proposal

Return a `GraphDiff` from the update path (as `reload_file` does) and emit its edges, or emit the node's outgoing edges before and after the update.
