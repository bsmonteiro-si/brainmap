# CSV viewer — resizable columns

The CSV Data view ships with fixed 180 px column widths. Wide cells truncate with an ellipsis and show the full value in a hover `title` tooltip.

## Proposal

Add a drag handle on the right edge of each header cell. Track widths in component state (or per-path in `parsedCache` entries). On double-click of the handle, auto-fit to the widest visible cell (measured offscreen).

## Why deferred

Not load-bearing for the core workflow (opening a 17 MB CSV without freezing). Ellipsis + hover title covers 95% of the inspect-one-cell use case.

## Notes

- If implemented, share the drag logic with the resizable-panels pattern already in use (`react-resizable-panels`) or keep it inline with pointer-move math. Inline is probably fine; widths are per-column, not per-panel.
- Column resize interacts with `@tanstack/react-virtual` only if column virtualization is added. Currently each row re-renders all columns, so the column width is just a CSS value.
