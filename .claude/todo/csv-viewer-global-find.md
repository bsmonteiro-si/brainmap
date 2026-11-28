# CSV viewer — global find (Cmd+F)

The Text view has no inline find. Per-column substring filters in the Data view cover many use cases but not "find this row anywhere" across all columns.

## Proposal

On Cmd+F inside a CSV tab:
- Text view: overlay a simple find-in-raw-text input (scroll to match, highlight).
- Data view: render a single find input above the table that matches against any column and scrolls the first match into view.

## Why deferred

Neither view crashes without find. The column filters cover the primary "find rows matching X" workflow. Scroll-search is a polish feature.

## Notes

- If the Text view switches to a bare CodeMirror (instead of `<pre>`) for better text navigation, the built-in `search()` extension provides this for free.
