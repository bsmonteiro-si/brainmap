# CSV viewer — horizontal (column) virtualization

Current implementation uses `@tanstack/react-virtual` for row virtualization only. For a typical 6–20 column CSV this is fine. For wide CSVs (100+ columns) every visible row still renders all cells, which adds up.

## Proposal

Add column virtualization using a second `useVirtualizer` with `horizontal: true`. Only render cells within the horizontal viewport.

## Why deferred

No evidence of 100+ column CSVs in the user's current dataset. Premature without measurements. If a user hits performance issues on a wide CSV, re-open this.
