# 2026-04-06 — Subagent Transcript: general-purpose

**Date:** 2026-04-06 10:53:06
**Agent:** general-purpose
**Agent ID:** ab3f207fa11c62046
**Parent Session:** 95dc15de-6e90-441f-b67f-ad8d361762e3

---

## User

You are implementing Phase 4b of a test improvement plan for BrainMap. Write contract tests that verify the TypeScript API bridge maps correctly to the Rust Tauri command interface.

The frontend is at `crates/app/src/`. Tests use Vitest.

## Context

The BrainMap app has two layers:
1. **Rust commands** (`crates/app/src-tauri/src/commands.rs`): `#[tauri::command]` functions that accept snake_case params
2. **TypeScript TauriBridge** (`crates/app/src/api/tauri.ts`): Maps `BrainMapAPI` interface methods to `invoke<T>("command_name", { params })` calls

The contract between these two layers can drift silently — TypeScript calls invoke with wrong param names or wrong command names, and nothing catches it until runtime.

## What to test

Create `crates/app/src/api/apiBridge.contract.test.ts`.

The test strategy: mock `@tauri-apps/api/core`'s `invoke` to capture the command name and params, then call each TauriBridge method and verify the exact command name and param structure passed to `invoke`.

### Setup

```typescript
import { describe, it, expect, vi, beforeEach } from "vitest";

const mockInvoke = vi.fn().mockResolvedValue(null);
const mockListen = vi.fn().mockResolvedValue(() => {});

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: (...args: unknown[]) => mockListen(...args),
}));

vi.mock("../utils/logger", () => ({
  log: { info: vi.fn(), error: vi.fn(), debug: vi.fn(), warn: vi.fn() },
}));
```

### Tests

For each TauriBridge method, verify the `invoke` call matches the Rust side. 

**READ THE ACTUAL `crates/app/src/api/tauri.ts` FILE** to get the exact invoke calls for every method. Don't guess — read the file. The point of this test is to lock down the exact contract.

**ALSO READ** the Rust commands in `crates/app/src-tauri/src/commands.rs` to verify the param names match. Tauri v2 handles camelCase→snake_case conversion automatically.

### What to assert

For each method:
```typescript
it("createNote maps to create_node command", async () => {
  mockInvoke.mockResolvedValueOnce("path/to/new.md");
  await bridge.createNote({ path: "test.md", title: "Test", note_type: "concept" });
  expect(mockInvoke).toHaveBeenCalledWith("create_node", {
    params: { path: "test.md", title: "Test", note_type: "concept" },
  });
});
```

## Rules
- Read `tauri.ts` and `commands.rs` before writing each test — verify the exact mapping.
- Test at least 20 methods covering all categories (workspace, notes, graph, links, files, move).
- Use `mockInvoke.mockResolvedValueOnce()` with appropriate return types.
- Run with: `cd crates/app && npx --cache /tmp/npm-cache vitest run --reporter=verbose 2>&1 | tail -60`
- Don't modify production code.

---

## Assistant



I'll start by reading both the TypeScript bridge and Rust commands to understand the exact contract.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/api/tauri.ts"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/commands.rs"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/commands.rs","limit":120}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/commands.rs","offset":120}`

---

## Assistant

Now I have a clear picture of both sides. Let me note the key mappings, particularly the Tauri v2 camelCase-to-snake_case auto-conversion for params. Let me verify a couple things about the move commands — Tauri v2 converts camelCase param names to snake_case automatically, so `oldPath` in TS becomes `old_path` in Rust.

Now let me write the contract test file.

---

## Assistant

### Tool Calls

- **Write**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/api/apiBridge.contract.test.ts","content":"import { describe, it, expect, vi, beforeEach } from \"vitest\";\n\n// --- Mocks (mu`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"npx --cache /tmp/npm-cache vitest run src/api/apiBridge.contract.test.ts --reporter=verbose 2>&1 | tail -80","timeout":30000}`

---

## Assistant

All 50 tests pass. Here is what was done:

**Created** `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/api/apiBridge.contract.test.ts` -- 50 contract tests covering all 30 TauriBridge methods across 9 categories:

- **Workspace** (4 tests): `openWorkspace`, `switchWorkspace`, `closeWorkspace`, `refreshWorkspace`
- **Graph** (5 tests): `getGraphTopology`, `getNodeSummary`, `getStats`, `getNeighbors` (with/without optional params)
- **Notes CRUD** (11 tests): `readNote`, `listNodes`, `createNote`, `updateNote`, `deleteNote`, `duplicateNote`, `writeRawNote`, `convertToNote` -- including edge cases for optional params and defaults
- **Links** (5 tests): `createLink`, `deleteLink`, `listLinks` -- verifying the mixed patterns (some use `params` wrapper, `deleteLink` uses flat params)
- **Search** (2 tests): `search` with and without filters
- **Folders** (3 tests): `createFolder`, `deleteFolder` with force default behavior
- **Plain files** (6 tests): `listWorkspaceFiles`, `createPlainFile`, `readPlainFile`, `deletePlainFile`, `writePlainFile`
- **Move operations** (3 tests): `moveNote`, `movePlainFile`, `moveFolder` -- verifying camelCase param names that Tauri v2 auto-converts to snake_case
- **Resolve/PDF** (5 tests): `resolveImagePath`, `resolveVideoPath`, `resolvePdfPath`, `loadPdfHighlights`, `savePdfHighlights`
- **OS integration** (2 tests): `revealInFileManager`, `openInDefaultApp`
- **Import** (1 test): `importFiles`
- **Events** (2 tests): `onEvent` channel name and unsubscribe function

Key contract details verified against the Rust source:
- Commands using a `params` wrapper struct (`create_node`, `update_node`, `list_nodes`, `search_notes`, `get_neighbors`, `create_link`, `list_links`) vs flat params (`delete_node`, `delete_link`, etc.)
- `deleteNote` and `deleteFolder` default `force` to `false` on the TS side (Rust accepts `Option<bool>`)
- Move/PDF commands use camelCase (`oldPath`, `pdfPath`) which Tauri v2 auto-converts to snake_case

---

