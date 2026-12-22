# Generated `NodeDto` type does not match what the backend sends

The generated TS type declares `tags: Array<string> | null`, `modified: string | null` and `summary: string | null`. `get_graph_topology` (`dto.rs`) skips those keys when empty, so loaded nodes have them `undefined`; event payloads (`watcher.rs` `NodeDtoPayload`) send `tags: []` and `null`. `nodeDtoEqual` (`graphDiff.ts`) normalizes the difference; other code that reads these fields can still see three shapes for "empty".

## Proposal

Make both serializers send the same shape (always present, `null` or `[]`), or mark the fields optional in the generated type.
