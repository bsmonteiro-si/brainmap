---
id: "b0000001-0000-0000-0000-00000000001b"
title: "Symlinked Concept"
type: concept
tags: [symlink, fixture, integration]
status: review
created: 2026-04-30
modified: 2026-04-30
summary: >-
  Demonstration note living outside seed/ but reachable via the
  seed/External-Linked symlink. Verifies that BrainMap follows symlinks
  for both the file tree and the graph index.
domain: testing
---

# Symlinked Concept

This note lives at `seed-external/Linked-Notes/Symlinked Concept.md` on disk.
It is reachable from inside the seed workspace via the relative symlink
`seed/External-Linked` which points to `../seed-external/Linked-Notes`.

When the workspace is opened, BrainMap should:

- Show `External-Linked` in the file tree with a symlink overlay arrow.
- Index this note under the path `External-Linked/Symlinked Concept.md`.
- Allow editing through the in-app editor (writes go to the canonical
  target via OS-level symlink resolution).
- On `delete folder` of `External-Linked`, remove only the symlink — the
  file at `seed-external/Linked-Notes/Symlinked Concept.md` must survive.
