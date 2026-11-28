# 2026-04-05 — Subagent Transcript: general-purpose

**Date:** 2026-04-05 20:50:16
**Agent:** general-purpose
**Agent ID:** a6e9cf97cacc442a4
**Parent Session:** 95dc15de-6e90-441f-b67f-ad8d361762e3

---

## User

You are implementing Phase 3c+3d of a test improvement plan for BrainMap. Write property-based parser tests and concurrent workspace operation tests.

## 3c. Property-based parser tests

Add `proptest` as a dev-dependency to `crates/core/Cargo.toml`, then write property-based tests.

First, read:
- `crates/core/Cargo.toml` to see existing dev-dependencies
- `crates/core/src/parser.rs` fully — the `parse_note` function, `Frontmatter` struct, `serialize_note` function
- `crates/core/src/model.rs` for the `Frontmatter` struct definition

Create a new test file `crates/core/tests/parser_properties.rs` (integration test, not inline).

**Properties to test:**

1. **Valid frontmatter always parses**: Generate random valid frontmatter (random titles with alphanumeric chars, random note types from the valid set, random tag lists, valid dates). Build a markdown string with `---\n{yaml}\n---\nbody`. Verify `parse_note` succeeds.

2. **Round-trip preserves data**: For valid notes, `parse_note → serialize_note → parse_note` produces equivalent frontmatter (same title, type, tags, links). Use `proptest`.

3. **Invalid YAML always returns Err**: Generate strings that look like frontmatter but have invalid YAML (unclosed brackets, invalid chars in keys). Verify `parse_note` returns an error, never panics.

4. **Tag order is preserved in round-trip**: Generate random tag lists. Parse → serialize → re-parse. Tags are in the same order.

5. **Extra fields survive round-trip**: Generate random key-value pairs as extra fields. Verify they survive parse → serialize → re-parse.

Use `proptest` macro, not the function-based API. Example:
```rust
use proptest::prelude::*;

proptest! {
    #[test]
    fn valid_frontmatter_parses(title in "[a-zA-Z ]{1,30}", note_type in prop_oneof!["concept", "question", "person"]) {
        // ...
    }
}
```

To add proptest to Cargo.toml: add `proptest = "1"` under `[dev-dependencies]`.

For generating valid YAML: build it with `format!()` using the random values. Don't try to generate arbitrary YAML — just use the known `Frontmatter` fields with random values.

You'll need a valid UUID for the `id` field — use a fixed UUID or generate one with `uuid::Uuid::new_v4()` (uuid is already a dependency).

## 3d. Concurrent workspace operation tests

Create a new test file `crates/core/tests/concurrent_ops.rs`.

Read `crates/core/src/workspace.rs` to understand the `Workspace` struct and its methods.

**Tests:**

1. **Concurrent `reload_file` on same file**: Create a workspace with a note. Spawn multiple threads that each call `ws.reload_file(path)` simultaneously (use `Arc<Mutex<Workspace>>`). Verify no panic, workspace state is consistent afterward.

2. **`add_file` + `remove_file` interleaving**: Create a workspace. In parallel: one thread adds files, another removes them. Verify no panic, final state is consistent (graph invariants hold via `assert_invariants`).

3. **Multiple sequential `reload_file` calls**: Not truly concurrent, but verify that rapidly calling reload on different files doesn't corrupt the graph. After all reloads, `assert_invariants` passes.

For workspace creation, use the same pattern as `crates/core/tests/incremental.rs` — copy seed to temp dir.

Use `std::thread::scope` (Rust 2021+) for scoped threads, or `Arc<Mutex<Workspace>>` with `std::thread::spawn`.

**IMPORTANT**: Read `workspace.rs` to check if `Workspace` methods take `&self` or `&mut self`. If they take `&mut self`, you'll need a `Mutex<Workspace>` for concurrent access. This is expected — the tests verify that locking prevents corruption.

## Rules
- Run `export PATH="$HOME/.cargo/bin:$PATH" && cargo test -p brainmap-core 2>&1 | tail -30` after changes.
- Read all source files before writing tests.
- Don't modify production code.
- If proptest setup is complex, start simple (2-3 properties) and verify they compile and run.

---

## Assistant



I'll start by reading the necessary source files to understand the codebase before writing tests.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/Cargo.toml"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/parser.rs"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/model.rs"}`

---

## Assistant

Now let me read workspace.rs and the incremental test file for patterns.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/workspace.rs"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/tests/incremental.rs"}`

---

## Assistant

Now let me read the workspace.rs methods signatures to understand `&self` vs `&mut self`.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/workspace.rs","limit":80}`

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"pub fn (reload_file|add_file|remove_file|assert_invariants)","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/workspace.rs","output_mode":"content"}`

---

## Assistant

All three methods take `&mut self`, so I'll need `Mutex<Workspace>` for concurrent tests. Let me also check if there's an `assert_invariants` method on Graph.

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"assert_invariants","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src","output_mode":"content"}`

---

## Assistant

Good, `graph.assert_invariants()` exists. Now let me check what note types are valid.

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"note.type|note_type.*valid|VALID_TYPES|note types","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src","output_mode":"content"}`

---

## Assistant

The `note_type` is just a free-form string. Now I have enough context. Let me check that `id` field -- looking at the Frontmatter struct, `id` is required (no `#[serde(default)]`), but the test on line 283 shows that missing id causes a deser error, while nil UUID gets replaced. So for proptest I need to supply an id.

Let me also check if `Workspace` is `Send` (needed for threads).

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"impl.*Send|unsafe impl","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/workspace.rs","output_mode":"content"}`

---

## Assistant

No explicit Send impl, but `Workspace` contains `PathBuf`, `HashMap`, `Graph`, `Index` (SQLite). SQLite connection might not be Send. Let me check.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/index.rs","limit":20}`

---

## Assistant

`rusqlite::Connection` is not `Send` by default but actually it implements `Send` (rusqlite Connection is Send but not Sync). So `Workspace` should be Send. Let me use `std::thread::scope` with a `Mutex` for the concurrent tests.

Now I'll add proptest to Cargo.toml and create both test files.

---

## Assistant

### Tool Calls

- **Edit**: `{"replace_all":false,"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/Cargo.toml","old_string":"[dev-dependencies]\ntempfile = \"3\"","new_string":"[dev-dependencies]\ntempfile = \`

---

## Assistant

Now let me check what files exist in the seed directory to know what paths to use in concurrent tests.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls /Users/bsmonteiro/Desktop/Personal/brainmap/seed/","description":"List seed directory contents"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap/seed -name \"*.md\" | head -10","description":"List some seed markdown files"}`

---

## Assistant

Now I have all the context I need. Let me create both test files.

---

## Assistant

### Tool Calls

- **Write**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/tests/parser_properties.rs","content":"use proptest::prelude::*;\n\nuse brainmap_core::model::RelativePath;\nuse brainmap_core::pa`

---

## Assistant

Now create the concurrent ops test file.

---

## Assistant

### Tool Calls

- **Write**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/tests/concurrent_ops.rs","content":"use std::path::Path;\nuse std::sync::{Arc, Mutex};\n\nuse brainmap_core::workspace::Workspace;`

---

## Assistant

Now let me compile and run the tests.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"export PATH=\"$HOME/.cargo/bin:$PATH\" && cargo test -p brainmap-core --test parser_properties --test concurrent_ops 2>&1 | tail -40","description":"Build and run the new test files","time`

---

## Assistant

All 10 tests pass. Let me also verify the full test suite still passes.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"export PATH=\"$HOME/.cargo/bin:$PATH\" && cargo test -p brainmap-core 2>&1 | tail -30","description":"Run full brainmap-core test suite","timeout":180000}`

---

## Assistant

Full test suite passes -- all existing tests plus the 10 new ones.

Here is a summary of what was done:

**3c. Property-based parser tests** (`crates/core/tests/parser_properties.rs`)

Added `proptest = "1"` to `crates/core/Cargo.toml` dev-dependencies. Created 5 property-based tests:

1. **`valid_frontmatter_parses`** -- Generates random titles, note types (from valid set), tag lists, and body text. Builds valid YAML frontmatter and verifies `parse_note` succeeds with correct field values.
2. **`round_trip_preserves_data`** -- Parse -> serialize -> re-parse produces equivalent frontmatter (title, type, tags, links, body).
3. **`invalid_yaml_returns_err`** -- Tests various broken YAML inputs (unclosed brackets/braces, tab in keys, missing required fields, random strings). Verifies `parse_note` never panics.
4. **`tag_order_preserved_in_round_trip`** -- Generates random tag lists, verifies order is identical after parse -> serialize -> re-parse.
5. **`extra_fields_survive_round_trip`** -- Generates random key-value extra fields (excluding reserved frontmatter keys), verifies they survive the round-trip with identical values.

**3d. Concurrent workspace operation tests** (`crates/core/tests/concurrent_ops.rs`)

Created 5 concurrency tests using `Arc<Mutex<Workspace>>` (required since `reload_file`, `add_file`, `remove_file` all take `&mut self`):

1. **`concurrent_reload_same_file_no_panic`** -- 10 threads concurrently reload the same file. Verifies no panic and `assert_invariants()` passes.
2. **`interleaved_add_remove_no_panic`** -- Parallel threads add 10 new files while others remove 2 existing files. Verifies consistency via `assert_invariants()`.
3. **`rapid_sequential_reloads_no_corruption`** -- 5 rounds of rapid sequential reloads across 5 different files. Verifies graph invariants and data integrity.
4. **`concurrent_reload_different_files_no_panic`** -- 4 threads each reload a different file 5 times. Verifies consistency.
5. **`add_then_remove_same_file_concurrent`** -- 8 threads alternate between adding and removing the same file. Verifies final state is consistent regardless of ordering.

**Files modified:**
- `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/Cargo.toml` -- added `proptest = "1"` dev-dependency
- `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/tests/parser_properties.rs` -- new, 5 property tests
- `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/tests/concurrent_ops.rs` -- new, 5 concurrency tests

All 10 new tests pass. Full `brainmap-core` suite (all existing + new tests) passes clean.

---

