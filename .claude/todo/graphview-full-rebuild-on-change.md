# GraphView rebuilds everything on any change

When `nodes` or `edges` change while the Graph tab is visible (or once on reveal after a change while hidden), `GraphView` removes every Cytoscape element, adds them all again and reruns the layout (fcose with `numIter: 2500`). On the dissertation workspace (369 nodes, 1,224 edges) that blocks the main thread for about 1.9 to 2.5 s, measured 2026-12-21. A title edit with the Graph tab open therefore freezes typing after each auto-save.

## Proposal

Apply node and edge diffs to the existing Cytoscape elements (update `data` for changed nodes, add or remove only what changed) and rerun the layout only when the topology changed, not for label or type changes.
