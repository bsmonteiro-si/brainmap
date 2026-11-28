# How to Add Unit Tests

## Principles

1. **Test behavior, not output.** Assert state transitions and invariants, not exact strings or field orderings.
2. **Test the seams.** Coordination points (cross-store actions, handlers, API bridge) are higher priority than isolated pure functions.
3. **Fragility is a bug.** A test that breaks on a CSS rename or a JSON field reorder without any behavior change is worse than no test.
4. **Real stores, mocked APIs.** Frontend tests should use real Zustand store instances. Only mock the API bridge and logger.

## Frontend (Vitest)

### File placement

Colocate tests next to source: `Component.test.tsx`, `store.test.ts`, `util.test.ts`. Property-based tests use `.property.test.ts` suffix. Contract tests go in `src/api/`.

### DOM queries — never use CSS classes

```typescript
// BAD — breaks on styling refactors
container.querySelectorAll(".tag-pill");
document.querySelector(".tag-input-field");

// GOOD — semantic, resilient
screen.getByRole("textbox");
screen.getByLabelText("Remove tag alpha");
screen.getByText("alpha");
```

Priority order: `getByRole` > `getByLabelText` > `getByText` > `getByPlaceholderText`. If none work, add a `data-testid` to the component. Never query by class name.

### Store tests — real stores, mocked bridge

```typescript
// Mock only the API bridge and logger at module level
const mockApi = { readNote: vi.fn(), createNote: vi.fn() };
vi.mock("../api/bridge", () => ({ getAPI: () => Promise.resolve(mockApi) }));
vi.mock("../utils/logger", () => ({
  log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
}));

// Use real stores — reset in beforeEach
import { useEditorStore } from "./editorStore";

beforeEach(() => {
  vi.clearAllMocks();
  useEditorStore.getState().clear(); // or .reset()
});

// Assert state, not mock calls
it("openNote sets activeNote", async () => {
  mockApi.readNote.mockResolvedValue({ path: "a.md", title: "A", ... });
  await useEditorStore.getState().openNote("a.md");
  expect(useEditorStore.getState().activeNote?.path).toBe("a.md");
});
```

### Cross-store mock factory — `test-utils/storeMocks.ts`

When a component test must mock a store (because importing the real store pulls in the entire dependency tree), use the typed factory:

```typescript
import { createMockStore } from "../../test-utils/storeMocks";
import type { GraphState } from "../../stores/graphStore";

const mockGraphStore = createMockStore<Pick<GraphState, "selectNode">>({
  selectNode: vi.fn(),
});

vi.mock("../../stores/graphStore", () => ({ useGraphStore: mockGraphStore }));
```

This fails at compile time if `GraphState` drops or renames `selectNode`. Never hand-type mock objects with untyped `Record<string, unknown>`.

### Property-based tests — fast-check

Use for state machines (stores) where random operation sequences should preserve invariants:

```typescript
import fc from "fast-check";

it("activeTabId always points to existing tab", () => {
  fc.assert(fc.property(
    fc.array(fc.oneof(
      fc.record({ type: fc.constant("open"), path: arbPath }),
      fc.record({ type: fc.constant("close"), path: arbPath }),
    )),
    (ops) => {
      useTabStore.getState().reset();
      for (const op of ops) { /* apply */ }
      const { activeTabId, tabs } = useTabStore.getState();
      return activeTabId === null || tabs.some(t => t.id === activeTabId);
    },
  ));
});
```

Templates: `graphStore.property.test.ts`, `editorStore.property.test.ts`, `tabStore.property.test.ts`.

### API bridge contract tests

Every `TauriBridge` method must have a contract test in `src/api/apiBridge.contract.test.ts` verifying the exact `invoke` command name and param shape:

```typescript
it("deleteNote maps to delete_node", async () => {
  await bridge.deleteNote("path.md", true);
  expect(mockInvoke).toHaveBeenCalledWith("delete_node", { path: "path.md", force: true });
});
```

When adding a new Tauri command with a frontend API method, add a contract test here.

### Error path tests

Test API failures for every store action that calls the bridge:

```typescript
it("openNote handles API failure", async () => {
  mockApi.readNote.mockRejectedValue(new Error("network"));
  await useEditorStore.getState().openNote("a.md");
  expect(useEditorStore.getState().isLoading).toBe(false);
  expect(useEditorStore.getState().activeNote).toBeNull();
});
```

See `src/stores/errorPaths.test.ts` for patterns.

---

## Rust

### File placement

- **Inline tests**: `#[cfg(test)] mod tests` at the bottom of source files — for unit tests of private functions (parser, export, handlers).
- **Integration tests**: `crates/<crate>/tests/*.rs` — for tests that use the public API (seed dataset, incremental ops, property-based, concurrency).

### Workspace creation — always isolated

```rust
use tempfile::TempDir;

fn make_test_workspace(dir: &std::path::Path) -> Workspace {
    Workspace::open_or_init(dir).unwrap()
}

#[test]
fn my_test() {
    let dir = TempDir::new().unwrap();
    let mut ws = make_test_workspace(dir.path());
    // ... test ...
}
// TempDir dropped automatically — cleanup is free
```

Never use shared `LazyLock<Mutex<Workspace>>` for tests that mutate state. Read-only tests on seed data may share a workspace.

### Structural assertions — not exact values

```rust
// BAD — breaks if tag order changes
assert_eq!(note.frontmatter.tags, vec!["causality", "philosophy"]);

// GOOD — order-independent
assert_eq!(note.frontmatter.tags.len(), 2);
assert!(note.frontmatter.tags.contains(&"causality".to_string()));
```

For MCP/handler responses, verify the response schema (required fields present, correct types) in addition to specific values:

```rust
let fm = &result["data"]["frontmatter"];
assert!(fm.is_object());
assert!(fm.get("title").is_some());
assert!(fm.get("type").is_some());
assert!(result["data"]["body"].is_string());
```

### Handler tests

Every handler in `crates/app/src-tauri/src/handlers.rs` needs at least one happy-path and one error-path test. Use the existing `make_test_workspace` + `make_create_params` helpers:

```rust
#[test]
fn handle_create_note_and_read_back() {
    let dir = TempDir::new().unwrap();
    let mut ws = make_test_workspace(dir.path());
    handle_create_note(&mut ws, make_create_params("Note.md", "Title", "concept")).unwrap();
    let detail = handle_read_note(&ws, "Note.md").unwrap();
    assert_eq!(detail.title, "Title");
}
```

### Property-based tests — proptest

Use for parser and serialization where random valid inputs should always succeed:

```rust
use proptest::prelude::*;

proptest! {
    #[test]
    fn round_trip_preserves_data(title in "[a-zA-Z ]{1,30}", ...) {
        let note = parse_note(&content, &path).unwrap();
        let serialized = serialize_note(&note).unwrap();
        let reparsed = parse_note(&serialized, &path).unwrap();
        prop_assert_eq!(&reparsed.frontmatter.title, &note.frontmatter.title);
    }
}
```

Template: `crates/core/tests/parser_properties.rs`.

---

## Checklist for new features

- [ ] **Store action**: Test in `<store>.test.ts` — state before → action → state after. Use real store.
- [ ] **Store error path**: Test in `errorPaths.test.ts` — API rejects → verify no state corruption.
- [ ] **Component**: Test user-visible behavior with semantic queries. Mock stores via `createMockStore`.
- [ ] **Tauri handler**: Test in `handlers.rs` — `make_test_workspace` + handler call + verify outcome.
- [ ] **API method**: Add contract test in `apiBridge.contract.test.ts` — verify invoke name + params.
- [ ] **Property invariant**: If the feature involves a state machine, add property-based tests.
- [ ] **MCP tool**: Test response schema (field presence + types), not just `success == true`.

## Maintenance

When modifying test patterns (mock factory, helpers, property arbitraries), update this guide. When adding a new store or handler category, add corresponding test templates.
