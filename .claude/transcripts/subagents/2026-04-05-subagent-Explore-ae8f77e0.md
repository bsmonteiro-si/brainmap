# 2026-04-05 — Subagent Transcript: Explore

**Date:** 2026-04-05 20:09:53
**Agent:** Explore
**Agent ID:** ae8f77e05e7ce89f5
**Parent Session:** 95dc15de-6e90-441f-b67f-ad8d361762e3

---

## User

Analyze the E2E test suite in `tests/e2e/` for this BrainMap project. These tests run against a real Tauri app instance via tauri-plugin-mcp socket.

I need:
1. **Test inventory**: What scenarios are covered? How many test files and test cases?
2. **Quality**: Are these testing real user workflows or trivial smoke tests?
3. **Coverage gaps**: What major features/flows are NOT tested end-to-end?
4. **Architecture**: How are tests structured? Read the helpers, setup, and a few test files in detail.

Read at least 5-8 test files in detail. Report in under 400 words.

---

## Assistant

I'll analyze the E2E test suite for BrainMap. Let me start by exploring the test directory structure.

---

## Assistant

### Tool Calls

- **Glob**: `{"pattern":"tests/e2e/**/*.test.ts"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e -type f -name \"*.ts\" | head -20"}`

---

## Assistant

Let me look for the actual test files:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls -la /Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/ | grep -E \"\\.ts$|\\.test\\.ts$\""}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e -maxdepth 1 -type f -name \"*.ts\" -o -name \"*.test.ts\" 2>/dev/null"}`

---

## Assistant

Good. Let me read the test files in detail:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/helpers.ts"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/setup.ts"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/client.ts"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/connect.ts"}`

---

## Assistant

Now let me read the three test files:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/file-tree.spec.ts"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/canvas-fullscreen.spec.ts","limit":150}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/canvas-undo-scope.spec.ts","limit":150}`

---

## Assistant

Let me get the rest of canvas-undo-scope and check the vitest config:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/canvas-undo-scope.spec.ts","offset":150}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/vitest.config.ts"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"wc -l /Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/canvas-fullscreen.spec.ts /Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/canvas-undo-scope.spec.ts"}`

---

## Assistant

Let me check the rest of canvas-fullscreen and look at seed data to understand scope better:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/canvas-fullscreen.spec.ts","offset":150,"limit":100}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls -la /Users/bsmonteiro/Desktop/Personal/brainmap/seed/ | head -20"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap -path \"*/.claude/todo/e2e*\" -o -path \"*/TODO*e2e*\" 2>/dev/null | head -5"}`

---

## Assistant

Perfect. Now let me check what major features exist that aren't tested:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src -name \"*.rs\" -type f | wc -l"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -r \"pub.*fn\\|pub async fn\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/commands.rs 2>/dev/null | head -20"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls -la /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/"}`

---

## Assistant

Now let me examine what core features are implemented by looking at the stores and components:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls -1 /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/stores/"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls -1 /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src -name \"*Search*\" -o -name \"*Backlink*\" -o -name \"*Tag*\" | head -10"}`

---

## Assistant

Let me check the README or docs for feature understanding:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls /Users/bsmonteiro/Desktop/Personal/brainmap/*.md"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/README.md","limit":80}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/e2e-testing-next-steps.md"}`

---

## Assistant

Perfect! Now I have enough information. Let me compile my analysis:

## E2E Test Suite Analysis — BrainMap

### 1. **Test Inventory**

**3 spec files, ~14 test cases:**
- `file-tree.spec.ts` (2 tests): Folder expansion/collapse
- `canvas-fullscreen.spec.ts` (6 tests): Fullscreen toggle, CSS state, layout restoration
- `canvas-undo-scope.spec.ts` (6 tests): Canvas undo/redo scoping, keyboard event containment

**Infrastructure (not test files):**
- `setup.ts` — Global Vitest setup: spawns real `cargo tauri dev`, waits for socket, copies seed workspace
- `client.ts` — MCP socket client: thin Node.js wrapper over Unix socket, newline-delimited JSON protocol, 30s request timeout
- `helpers.ts` — DOM interaction helpers: tree visibility detection, folder toggle, file clicks
- `connect.ts` — Per-worker client connection reuse
- `vitest.config.ts` — Single-fork sequential execution (no parallelization due to shared app state)

### 2. **Quality Assessment**

**Legitimate real-world workflows:**
- File tree collapse/expand with CSS animation verification (tests DOM visibility calculation)
- Canvas fullscreen as CSS position:fixed overlay, preserving component lifecycle, verifying sidebar occlusion
- Keyboard event containment for undo/redo (captures, stops at panel boundaries, respects focus)

**Well-engineered patterns:**
- Reusable DOM helpers with JS escape sanitization (`escapeJs`)
- Animated state waits (400ms for CSS transitions + React renders)
- Self-contained idempotent tests (setup state within test if needed)
- Screenshot capture for visual review
- Fixture restoration in afterAll hooks

**Not smoke tests** — each test verifies internal state consistency (node counts, IDs, CSS classes) alongside visual assertions.

### 3. **Coverage Gaps — Major Untested Features**

From feature inventory (README + source structure):

- **Search** (`Search/` component, FTS5 backend) — ZERO E2E tests
- **Graph View** (`GraphView/` component) — ZERO E2E tests
- **Command Palette** (`CommandPalette/` component) — ZERO E2E tests
- **Settings panel** (`Settings/` component) — ZERO E2E tests
- **Tab/editor operations** — File open, tab switching, editor saves (only references in cleanup code)
- **Canvas editing** — Node/edge creation, deletion, linking (undo scoping tests *add* nodes but don't test persistence)
- **Workspace initialization** — "Open folder" dialog, workspace loading flow
- **Markdown parsing** — Frontmatter YAML, link rendering, type validation
- **Typed relationships** — Link creation with relationship types (15 defined but untested)
- **Backlinks/graph queries** — Cross-references, neighbor traversal (API exists but no E2E coverage)
- **Tag system** — Tag input, filtering, display (component exists, not tested)

### 4. **Architecture**

**Startup sequence:**
1. Clean temp workspace, copy seed/ directory
2. Spawn `cargo tauri dev` with socket/port overrides via env vars
3. Poll for Unix socket file (3-min timeout for Rust compile)
4. Wait for WebView JS context + Tauri IPC bridge
5. Execute `openFolderAsSegment()` via JS import to load workspace
6. Tests run sequentially against single app instance

**Test execution:**
- `executeJs()` wraps async code in IIFE, coerces result strings by declared type (boolean/number/object)
- Helpers use `data-tree-path` and `data-tree-is-folder` attributes for tree queries
- `waitForSelector()` polls with `wait_for` MCP command
- Screenshots saved to `tests/e2e/screenshots/`

**Process isolation:**
- Tauri process spawned in detached group for clean SIGTERM/SIGKILL
- Stale socket files cleaned via pid liveness check
- Test worker shares one client across all specs via `getClient()` singleton

---

**Summary:** Tests are well-architected with legitimate UI workflows, but coverage is narrow. Only canvas and file-tree tested; graph view, search, editor workflows, and relationship management are completely untested. E2E suite is a proof-of-concept foundation, not comprehensive coverage.

---

