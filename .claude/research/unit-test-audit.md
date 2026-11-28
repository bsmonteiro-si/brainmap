# Unit Test Audit — BrainMap

**Date**: 2026-04-05
**Scope**: Rust tests (core/cli/mcp/tauri) + Frontend Vitest tests. E2E excluded.

## Summary

| Layer | Files | Cases | Verdict |
|-------|-------|-------|---------|
| Rust (core/cli/mcp/tauri) | ~15 | ~155 | Mixed — good integration tests, shallow unit tests |
| Frontend (Vitest) | 64 | ~2,223 | Mostly strong — best layer by far |

---

## Rust Tests

### What's good

**CLI integration tests** (`crates/cli/tests/cli_integration.rs`, 52 tests): Strong round-trip tests through the CLI boundary. Create node → read back → verify fields. Tests real output format contracts.

**Incremental tests** (`crates/core/tests/incremental.rs`, 22 tests): Excellent functional tests. `test_move_note_rewrites_own_outgoing_links` tests semantic correctness ("links still resolve"), not exact paths. Proper isolation via `tempfile::TempDir`.

**Graph algorithm tests** (`crates/core/src/graph.rs`): `test_shortest_path` checks path length, not hardcoded paths. `test_folder_hierarchy_nested` verifies parent→child relationships exist.

### What's bad

**Parser tests** (`crates/core/src/parser.rs:106-157`): Hardcoded exact tag arrays (`vec!["causality", "philosophy"]`) and body strings. Break on any format change. Test "does this specific file parse" not "does the parser handle valid YAML."

**MCP tool tests** (`crates/mcp/tests/tool_tests.rs:56-72`): Shallow "assert success" pattern. Check `result["success"] == true` and one field. Would pass even if the tool returned garbage in every other field.

**Tauri handler tests** (`crates/app/src-tauri/src/handlers.rs:958-1024`): Only `deduplicate_name_*` tests exist. Exact filename string assertions. No error path testing.

**Seed data coupling**: Multiple test files hardcode exact seed file paths and titles. Adding a seed file could break unrelated tests. `seed_dataset.rs` uses `LazyLock<Mutex<Workspace>>` shared across tests — ordering-dependent.

### Critical gaps

- **Tauri command handlers**: 30+ commands, 0 tests. Entire frontend-backend bridge untested.
- **Error handling everywhere**: Invalid YAML, concurrent modifications, federation namespace conflicts — almost zero coverage.
- **MCP tool implementations** (`crates/mcp/src/tools/`): No unit tests. Only integration tests via `dispatch_tool()`.
- **Parser edge cases**: Malformed links, special characters in inline links, missing ID auto-generation.
- **Export formats** (`crates/core/src/export.rs`): Only 2 XML/DOT escape tests. GraphML generation untested.

---

## Frontend Vitest Tests

### What's good

**Store state machine tests** — the crown jewels:
- `editorStore.test.ts` (598 lines): Race guards on async fetches, frontmatter undo/redo stack clearing on note switch, dirty state management during conflicts.
- `undoStore.test.ts` (409 lines): Undo/redo sequences with state consistency ("undo create-note refuses if note was modified"), cross-store cascades.
- `segmentStore.test.ts` (263 lines): Path normalization, localStorage persistence, activeSegmentId lifecycle.
- `uiStore.test.ts` (488 lines): State coupling ("setActiveLeftTab expands panel if collapsed"), localStorage persistence.

**Property-based tests** (`graphStore.property.test.ts`, 408 lines): Uses fast-check. Verifies invariants (no duplicate edges, count consistency, orphaned edge cleanup) across random inputs. Resistant to implementation changes.

**Utility tests** (10 files): fileTreeRename, fuzzyMatch, slugify, resolveNotePath — well-isolated, testing pure functions.

### What's bad

**CSS class coupling**: `TagInput.test.tsx` references `.tag-pill`, `.tag-pill-remove`, `.tag-input-field`. Styling refactor breaks tests without behavior change.

**Excessive mocking**: `CanvasEditor.test.tsx` mocks ReactFlow entirely — tests tab open/close but zero canvas behavior. `CreateNoteDialog.test.tsx` mocks entire store selectors; if shape changes, tests still pass silently.

**Cross-store mock coupling**: editorStore mocks graphStore's `selectNode`. Signature changes pass tests but fail at runtime. No contract validation.

### Critical gaps

- **segmentActions.ts** (46 LOC): Complex cross-store orchestration (`openSegmentByPath`). 0 tests. Highest-risk coordination point.
- **tabActions.ts** (89 LOC): `closeTabAndNavigateNext`, `closeAllTabsWithSave`, `closeTabsToRightWithSave` — multi-store mutations. 0 tests.
- **graphStore.ts** (108 LOC): No direct tests of `applyEvent`, `reset`, `loadTopology` with actual events.
- **Components with 0 tests**: AppLayout, SegmentPicker, IconSidebar, MoveToDialog, UnsavedChangesDialog, UndoToast, SettingsModal.
- **Error paths**: Almost none tested across any layer.

---

## Pattern Analysis

### Genuinely behavioral (~60% of total)
Tests that verify user-facing invariants, state machine transitions, or semantic correctness. Would catch real regressions. Examples: editorStore race guards, undoStore refusal conditions, incremental link resolution, property-based graph invariants.

### "Tests to pass" (~30% of total)
Tests that assert specific output values without verifying behavior. Pass trivially, break on format changes, miss real bugs. Examples: parser exact-string assertions, MCP `success == true` checks, CSS class assertions.

### Missing entirely (~10% of what should exist)
The untested coordination layer (Tauri handlers, segmentActions, tabActions) is where the most complex state transitions happen. A refactor to any of these has no safety net.

---

## Key Risks

1. **Cross-store mocking** creates invisible contract drift. Store A mocks Store B's selector → B changes signature → A's tests still pass → runtime crash.
2. **Seed data coupling** in Rust tests makes the test suite fragile to dataset changes and non-deterministic when tests share mutable state.
3. **The Tauri bridge is a black hole**. 30+ commands connecting frontend to backend with zero test coverage.
