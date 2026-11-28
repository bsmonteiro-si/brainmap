# Unit Test Improvement Plan

**Date**: 2026-04-05
**Goal**: Turn the test suite from mixed-quality padding into a reliable regression safety net.
**Scope**: Rust + Frontend unit tests. E2E excluded.
**Research**: `.claude/research/unit-test-audit.md`

---

## Guiding Principles

1. **Behavior over output**: Test what the code *does*, not what it *returns*. Assert invariants and state transitions, not exact strings.
2. **Test the seams**: Prioritize untested coordination points (Tauri handlers, cross-store actions) over adding more tests to already-covered pure functions.
3. **Kill fragility first**: Fixing existing brittle tests prevents false failures that erode trust in the suite. A trusted small suite > a large noisy one.
4. **No mocks across store boundaries**: Stores that depend on other stores should use real store instances or thin contract-verified fakes, not ad-hoc mocks that drift.

---

## Phase 1 — Defragile: Fix What We Have

**Goal**: Make existing tests resilient to non-behavioral changes. Zero new tests — only rewrite existing ones.

### 1a. Rust: Replace seed-data coupling with synthetic fixtures

**Problem**: `seed_dataset.rs` uses `LazyLock<Mutex<Workspace>>` shared across tests. Parser tests hardcode exact tag arrays and body strings. MCP tests hardcode seed file paths.

**Actions**:
- Replace `LazyLock<Mutex<Workspace>>` in `seed_dataset.rs` with per-test `tempfile::TempDir` + synthetic markdown files (like `incremental.rs` already does).
- Parser tests: Replace exact-value assertions with structural assertions. Instead of `assert_eq!(tags, vec!["causality", "philosophy"])`, assert `tags.len() == 2 && tags.contains("causality")`.
- MCP tool tests: Create synthetic workspace per test instead of relying on seed data. Assert response structure (has required fields, correct types) not exact values.

**Files touched**: `crates/core/tests/seed_dataset.rs`, `crates/core/src/parser.rs` (test module), `crates/mcp/tests/tool_tests.rs`, `crates/mcp/tests/resource_tests.rs`

### 1b. Frontend: Eliminate CSS class coupling and mock drift

**Problem**: Tests reference hardcoded CSS classes. Cross-store mocks don't validate contracts.

**Actions**:
- `TagInput.test.tsx`: Replace `.tag-pill` queries with `data-testid` attributes or role-based queries (`getByRole`). Add `data-testid` to the component if needed.
- Audit all test files that mock another store's selectors. Create a shared `test-utils/storeMocks.ts` that exports typed mock factories derived from actual store types. If a store's shape changes, the factory breaks at compile time.
- `CanvasEditor.test.tsx`: Either test real canvas behavior (node rendering, selection) or delete the file. A test that mocks the entire rendering engine tests nothing.

**Files touched**: `TagInput.test.tsx`, `CanvasEditor.test.tsx`, `CreateNoteDialog.test.tsx`, new `test-utils/storeMocks.ts`

### 1c. Rust: Make MCP tool tests actually verify behavior

**Problem**: Tests only check `success == true`. A tool could return garbage and pass.

**Actions**:
- For each MCP tool test, assert the response schema: required fields present, correct types, non-empty where expected.
- Add at least one "verify side effect" assertion per write tool: after `node_create`, read it back; after `link_create`, verify it appears in `link_list`.
- Add error-path tests: call `node_get` with nonexistent path, verify error envelope structure.

**Files touched**: `crates/mcp/tests/tool_tests.rs`, `crates/mcp/tests/resource_tests.rs`

**Exit criteria**: All existing tests pass. No test references hardcoded seed data, CSS classes, or unchecked mock shapes. MCP tests verify response structure and side effects.

---

## Phase 2 — Fill the Gaps: Untested Coordination Layer

**Goal**: Cover the highest-risk untested code — the coordination points where multiple systems meet.

### 2a. Frontend: segmentActions + tabActions

**Problem**: `segmentActions.ts` and `tabActions.ts` perform complex multi-store mutations with zero test coverage. These are the most likely sources of state corruption bugs.

**Actions**:
- `segmentActions.test.ts`: Test `openSegmentByPath` — verify it calls workspace API, updates segmentStore, loads graph topology, handles errors (workspace open fails, graph load fails). Test `closeSegment` — verify dirty state saved, stores reset, cache updated.
- `tabActions.test.ts`: Test `closeTabAndNavigateNext` — verify correct tab activated after close, dirty state prompted. Test `closeAllTabsWithSave` — verify all tabs closed, unsaved changes handled. Test `closeTabsToRightWithSave`.
- Use real store instances (not mocks) — create stores, run actions, verify resulting state.

**Files created**: `segmentActions.test.ts`, `tabActions.test.ts`

### 2b. Frontend: graphStore direct event tests

**Problem**: `graphStore.ts` has property-based tests (good) but no direct tests of `applyEvent`, `loadTopology`, `reset`.

**Actions**:
- Test `applyEvent` with each event type: node added, node removed, edge added, edge removed, node updated.
- Test `loadTopology` with empty graph, single node, complex graph.
- Test `reset` clears all state.
- These complement the property-based tests (which verify invariants) with specific scenario tests (which verify exact behavior for known inputs).

**Files created**: `graphStore.test.ts`

### 2c. Rust: Parser error paths

**Problem**: Parser has ~5 happy-path tests, ~1 error test. Invalid YAML, malformed links, missing fields — all untested.

**Actions**:
- Test invalid YAML frontmatter: missing delimiters, invalid YAML syntax, empty frontmatter.
- Test malformed links: unclosed brackets, special characters, links to nonexistent files.
- Test missing required fields: no title (should auto-derive from filename), no type (should default), no tags (should be empty vec).
- Test auto-generated UUID when ID is missing.

**Files touched**: `crates/core/src/parser.rs` (test module)

### 2d. Rust: Export format validation

**Problem**: `crates/core/src/export.rs` has 2 XML escape tests. Full graph export untested.

**Actions**:
- Test GraphML export: create synthetic graph, export, parse resulting XML, verify node/edge counts and attributes.
- Test DOT export: create graph, export, verify output is valid DOT syntax.
- Test JSON export: verify round-trip (export → parse → compare).

**Files touched**: `crates/core/src/export.rs` (test module)

**Exit criteria**: segmentActions, tabActions, graphStore events, parser error paths, and export formats all have dedicated tests. Coverage of coordination layer goes from 0% to meaningful.

---

## Phase 3 — Harden: Property-Based and Error Paths

**Goal**: Extend the property-based testing pattern (already proven in `graphStore.property.test.ts`) to other areas, and systematically cover error paths.

### 3a. Frontend: Property-based tests for editorStore

**Actions**:
- Generate random sequences of: open note, edit body, edit frontmatter, switch note, undo, redo, save.
- Verify invariants: isDirty correlates with actual edits, undo stack length ≤ max, switching notes clears pending edits, save resets dirty state.

**Files created**: `editorStore.property.test.ts`

### 3b. Frontend: Property-based tests for tabStore

**Actions**:
- Generate random sequences of: open tab, close tab, switch tab, reorder tabs.
- Verify invariants: activeTabId always points to an existing tab (or null when empty), no duplicate tab IDs, closing active tab activates adjacent tab.

**Files created**: `tabStore.property.test.ts`

### 3c. Rust: Property-based tests for parser

**Actions**:
- Use `proptest` to generate random valid frontmatter (random titles, tag combinations, note types).
- Verify: parse always succeeds for valid input, round-trip (serialize → parse → compare) preserves data, invalid YAML always returns error (not panic).

**Files touched**: `crates/core/src/parser.rs` (test module), add `proptest` dev-dependency

### 3d. Rust: Workspace concurrent operation tests

**Actions**:
- Test concurrent `reload_file` calls on same file (should not corrupt state).
- Test `add_file` + `remove_file` interleaving.
- Test workspace operations during `rebuild_graph`.

**Files touched**: `crates/core/tests/` (new concurrency test file)

### 3e. Frontend: Error boundary and failure path tests

**Actions**:
- Test API bridge failure handling: workspace open fails → segment state rolls back. File read fails → editor shows error state. Save fails → dirty state preserved.
- Test store reset sequences: close workspace → all stores at initial state.

**Files touched**: Various store test files

**Exit criteria**: Property-based tests cover editor, tab, and parser state machines. Error paths tested at every API boundary. Concurrent Rust operations verified safe.

---

## Phase 4 — The Tauri Bridge

**Goal**: Test the 30+ Tauri command handlers that connect frontend to backend.

### 4a. Rust: Handler unit tests

**Problem**: `commands.rs` are thin wrappers → `handlers.rs` does the real work. Handlers are untested.

**Actions**:
- Create `handlers_test.rs` module.
- For each handler category (workspace, notes, files, graph), test:
  - Happy path: valid input → correct output structure.
  - Error path: invalid input → correct error envelope.
  - State mutation: write handlers → verify state changed.
- Use in-memory workspace (no filesystem) where possible.

**Files touched**: `crates/app/src-tauri/src/handlers.rs` (test module)

### 4b. Frontend: API bridge contract tests

**Actions**:
- Create `apiBridge.contract.test.ts` that verifies the TypeScript call signatures match what the Rust handlers expect.
- For each Tauri command: verify argument types, verify return type shape.
- These are the "cross-store mock" problem but at the Tauri boundary — ensuring both sides agree on the contract.

**Files created**: `apiBridge.contract.test.ts`

**Exit criteria**: Every Tauri handler has at least one happy-path and one error-path test. Frontend and backend agree on all command contracts.

---

## Phase Sequencing

| Phase | Effort | Risk Reduced | Dependencies |
|-------|--------|-------------|--------------|
| 1 — Defragile | Low | High (stops false failures) | None |
| 2 — Coordination gaps | Medium | Highest (covers crash-prone seams) | Phase 1 (clean mocking infra) |
| 3 — Property-based + errors | Medium | Medium (catches edge cases) | Phase 2 (store test patterns established) |
| 4 — Tauri bridge | High | High (covers entire IPC layer) | Phases 1-2 (test patterns, mock infra) |

Each phase is independently shippable. Phase 1 should be done first as it establishes the testing patterns and infrastructure the later phases depend on.
