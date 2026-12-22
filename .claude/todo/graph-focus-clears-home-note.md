# Graph focus clears the home note

`GraphView.tsx` (sync effect) calls `useUIStore.getState().clearHomeNote()` when the home note is not among the synced nodes. In focus mode the synced nodes are the focused subgraph (`filterGraphByFocus`), so focusing on a folder that does not contain the home note clears the user's home note. Found by a code review on 2026-12-21; not reproduced yet.

Since 2026-12-21 the sync is deferred while the graph is hidden, so a home note deleted while the Files tab shows also stays in `uiStore.homeNotePath` (and in segment snapshots) until the Graph tab is shown.

## Proposal

Move the check out of the view: a `useGraphStore.subscribe` (or a step after `applyEvent` in `App.tsx`) that clears the home note when `nodes` changes identity and no longer has the path. Checking the full `nodes` map fixes both cases.
