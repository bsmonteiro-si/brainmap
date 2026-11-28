# 2026-04-09 — Claude Code Session

**Date:** 2026-04-09 12:46:01
**Session:** 95dc15de-6e90-441f-b67f-ad8d361762e3

---

## User

Make a thorough research on our unit tests.
- Are they reliable and actually useful, or feel more like a necessary yet dead weight for the agent to implement?
- Do they cover meagningful parts of the code, are are missing core features to test?
- Are they actually behavior tests or simply "tests to pass" just for the sake of having tests, and are broken by small integration changes?

---

## Assistant

I'll launch parallel research agents to examine the test suites across all layers of the codebase.

---

## Assistant

### Tool Calls

- **Agent**: `{"description":"Analyze Rust unit tests","subagent_type":"Explore","prompt":"Thoroughly analyze the Rust unit tests in this BrainMap project. The codebase has `crates/core`, `crates/cli`, `crates/mcp``

---

## Assistant

### Tool Calls

- **Agent**: `{"description":"Analyze frontend Vitest tests","subagent_type":"Explore","prompt":"Thoroughly analyze the frontend Vitest unit tests in this BrainMap project. Tests are in `crates/app/src/` (likely co`

---

## Assistant

### Tool Calls

- **Agent**: `{"description":"Analyze E2E test suite","subagent_type":"Explore","prompt":"Analyze the E2E test suite in `tests/e2e/` for this BrainMap project. These tests run against a real Tauri app instance via `

---

## Assistant

## Unit Test Audit — BrainMap

### The Numbers

| Layer | Files | Cases | Verdict |
|-------|-------|-------|---------|
| Rust (core/cli/mcp/tauri) | ~15 | ~155 | Mixed — good integration tests, shallow unit tests |
| Frontend (Vitest) | 64 | ~2,223 | Mostly strong — best layer by far |
| E2E | 3 | ~14 | Proof-of-concept, not a suite |

---

### Are they reliable and useful?

**Frontend store tests: yes, genuinely useful.** The editorStore, undoStore, and segmentStore tests verify real state machine transitions — undo refusing if a note was modified, dirty state clearing on note switch, race guards on async fetches. The property-based tests on graphStore (`graphStore.property.test.ts`) are exemplary: they generate random event sequences and verify invariants (no duplicate edges, count consistency). These tests would actually catch regressions.

**Rust integration tests: useful but coarse.** CLI and MCP tests exercise real workflows through the public API (create node → read it back, create link → list it). They catch contract-breaking changes. But the *unit* tests inside core modules are shallow — `parser.rs` tests assert exact tag arrays (`vec!["causality", "philosophy"]`) and body strings, breaking on any format change without catching real parsing bugs.

**E2E tests: useful architecture, negligible coverage.** Only canvas fullscreen, canvas undo scoping, and file tree expand/collapse are tested. The infrastructure (MCP socket client, seed workspace copy, Tauri process management) is solid, but 14 test cases across 3 files don't constitute a safety net.

---

### Do they cover meaningful parts?

**What's well-covered:**
- Zustand store state transitions (editorStore, undoStore, segmentStore, uiStore)
- CLI command round-trips (52 tests covering CRUD, search, links, export)
- Graph invariants via property-based testing
- Incremental workspace operations (reload, add, remove file)

**Critical gaps:**
- **Tauri command handlers**: 30+ commands, 0 tests. The entire bridge between frontend and backend is untested.
- **segmentActions.ts / tabActions.ts**: Complex cross-store orchestration (open segment, close tab with save) — 0 tests. These are the highest-risk coordination points.
- **Graph View, Search, Command Palette, Settings**: No component tests, no E2E tests.
- **Error paths everywhere**: Parser error recovery, invalid YAML, concurrent file modifications, MCP tool failures — almost entirely untested.
- **Canvas editing workflows**: Node creation, edge linking, persistence — only undo scoping is tested E2E.

---

### Are they behavior tests or "tests to pass"?

**Genuinely behavioral (the good ~60%):**
- `editorStore.test.ts:528-546` — "race guard: discards stale raw fetch when note changed" tests a real async hazard
- `undoStore.test.ts:161-172` — "undo create-note refuses if note was modified" tests a user-facing invariant
- `graphStore.property.test.ts` — Property-based: tests *invariants*, not specific outputs
- `crates/core/tests/incremental.rs:130-167` — "outgoing links should resolve to same targets after move" tests semantic correctness

**"Tests to pass" (the bad ~30%):**
- `crates/mcp/tests/tool_tests.rs:56-72` — Checks `result["success"] == true` and one field value. Would pass even if the tool returned garbage in every other field.
- `crates/core/src/parser.rs:106-157` — Hardcoded exact tag arrays and body strings. Tests "does it parse this specific file" not "does the parser handle valid YAML correctly."
- `TagInput.test.tsx` — Coupled to CSS classes (`.tag-pill`, `.tag-pill-remove`). A styling refactor breaks these without any behavior change.
- `CanvasEditor.test.tsx` — Mocks ReactFlow entirely, tests that tabs open/close but nothing about actual canvas behavior.

**Fragile patterns that amplify breakage:**
- Cross-store mocking (editorStore mocks graphStore's `selectNode`) — signature changes silently pass tests but fail at runtime
- Seed data coupling in Rust tests — exact file paths and titles hardcoded; adding a seed file could break unrelated tests
- `seed_dataset.rs` uses `LazyLock<Mutex<Workspace>>` shared across tests — ordering-dependent

---

### Bottom Line

The frontend store tests are the strongest asset — they test real state machines and catch real bugs. The Rust integration tests provide coarse-grained safety. Everything else is either a skeleton (E2E), shallow (MCP tool tests, parser tests), or absent (Tauri handlers, cross-store actions, error paths).

The biggest risk isn't test *count* — it's the untested coordination layer. The Tauri commands, segment actions, and tab actions are where the most complex state transitions happen, and they have zero coverage. A refactor to any of those would have no safety net.

**If you want to invest in tests, priority order:**
1. `segmentActions.ts` / `tabActions.ts` — highest complexity, zero tests
2. Tauri command handlers — 30+ untested bridges
3. Error/edge-case paths in parser and MCP tools
4. E2E coverage for search, graph view, and editor save workflows
5. Replace seed-data-coupled Rust tests with synthetic fixtures

---

## User

Add this as a research and plan a multiphased approach on making our unit tests gold. Forget e2e tests for now.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/.claude/projects/-Users-bsmonteiro-Desktop-Personal-brainmap/memory/MEMORY.md"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls /Users/bsmonteiro/.claude/projects/-Users-bsmonteiro-Desktop-Personal-brainmap/memory/","description":"List memory files"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls /Users/bsmonteiro/Desktop/Personal/brainmap/.claude/research/ 2>/dev/null","description":"List existing research files"}`

---

## Assistant

### Tool Calls

- **Write**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/research/unit-test-audit.md","content":"# Unit Test Audit — BrainMap\n\n**Date**: 2026-04-05\n**Scope**: Rust tests (core/cli/mcp/taur`

---

## Assistant

Now I'll write the phased improvement plan.

---

## Assistant

### Tool Calls

- **Write**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/research/unit-test-improvement-plan.md","content":"# Unit Test Improvement Plan\n\n**Date**: 2026-04-05\n**Goal**: Turn the test suite`

---

## Assistant

Now update the memory index.

---

## Assistant

### Tool Calls

- **Edit**: `{"replace_all":false,"file_path":"/Users/bsmonteiro/.claude/projects/-Users-bsmonteiro-Desktop-Personal-brainmap/memory/MEMORY.md","old_string":"## Project\n- [Visual testing pipeline](project_visual_`

---

## Assistant

### Tool Calls

- **Write**: `{"file_path":"/Users/bsmonteiro/.claude/projects/-Users-bsmonteiro-Desktop-Personal-brainmap/memory/project_unit_test_audit.md","content":"---\nname: Unit test audit and improvement plan\ndescription:`

---

## Assistant

Also update the stale test coverage numbers in memory.

---

## Assistant

### Tool Calls

- **Edit**: `{"replace_all":false,"file_path":"/Users/bsmonteiro/.claude/projects/-Users-bsmonteiro-Desktop-Personal-brainmap/memory/MEMORY.md","old_string":"## Test Coverage\n- 124 Rust tests + 969 Vitest unit te`

---

## Assistant

Done. Two files saved:

- **`.claude/research/unit-test-audit.md`** — full findings with specific files, line numbers, and pattern analysis
- **`.claude/research/unit-test-improvement-plan.md`** — 4-phase roadmap

The phases in order:

| # | Phase | What | Why first |
|---|-------|------|-----------|
| 1 | **Defragile** | Rewrite brittle tests (seed coupling, CSS classes, unchecked mocks). Zero new tests. | Stops false failures, establishes patterns |
| 2 | **Coordination gaps** | Test segmentActions, tabActions, graphStore events, parser errors, export formats | Covers the highest-risk untested seams |
| 3 | **Property-based + errors** | Extend fast-check pattern to editorStore, tabStore, parser. Systematic error paths. | Catches edge cases the scenario tests miss |
| 4 | **Tauri bridge** | Test all 30+ command handlers + API bridge contract tests | Closes the frontend↔backend black hole |

Each phase ships independently. Phase 1 is prerequisite for the rest since it sets up the mock infrastructure and test patterns.

---

## User

How would you coordinate them?

---

## Assistant

Within each phase, the Rust and Frontend work is independent — different files, different test runners, no shared state. That's the main parallelization axis.

**Phase 1 — three parallel agents:**
- **rust-core agent**: 1a (seed fixtures) + 1c (MCP test assertions). Same test runner, related patterns.
- **frontend agent**: 1b (CSS classes → data-testid, `storeMocks.ts` factory, CanvasEditor cleanup).
- After both finish, one **code-review team** (rust reviewer + frontend reviewer cross-checking the mock factory types match actual store exports).

**Phase 2 — two parallel tracks, one dependency:**
- **frontend agent**: 2a (segmentActions) + 2b (graphStore events). These use the `storeMocks.ts` from Phase 1b, so Phase 1 must be done. But 2a and 2b are independent of each other.
- **rust-core agent**: 2c (parser errors) + 2d (export validation). Independent of frontend work entirely.
- No cross-track dependency — both tracks start simultaneously.

**Phase 3 — two parallel tracks, staggered:**
- **frontend agent**: 3a (editorStore property tests) + 3b (tabStore property tests) + 3e (error boundary tests). All frontend, all use the same fast-check patterns from `graphStore.property.test.ts` as a template.
- **rust-core agent**: 3c (proptest for parser) + 3d (concurrent workspace tests). Independent Rust work.
- 3a/3b depend on Phase 2a/2b being done (need the real store test patterns established there). 3c/3d can start as soon as Phase 2c is done.

**Phase 4 — sequential, cross-cutting:**
- 4a (Rust handler tests) first, because 4b (frontend contract tests) needs to verify against the handler signatures established in 4a. Can't parallelize these — the whole point is both sides agreeing on contracts.
- Single agent or tight two-agent team with message passing.

**Visually:**

```
Phase 1:  [rust-core: 1a+1c] ──┐
          [frontend:  1b     ] ──┼── review ──┐
                                              │
Phase 2:  [rust-core: 2c+2d] ────────────────┤
          [frontend:  2a+2b] ────────────────┤
                                              │
Phase 3:  [rust-core: 3c+3d] ────────────────┤
          [frontend:  3a+3b+3e] ──────────────┤
                                              │
Phase 4:  [4a rust handlers] → [4b contracts] ┘
```

Each horizontal bar is a parallel agent. Vertical lines are sync points (wait for both to finish, review, then proceed). The only hard sequential dependency is Phase 1 → Phase 2 frontend (mock infra), and 4a → 4b (contract agreement).

Total: ~8 agent runs across 4 phases, with 4 review checkpoints. Want me to start Phase 1?

---

## User

Yes, go ahead

---

## Assistant

Let me read the key test files first to give precise instructions to the agents.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/tests/seed_dataset.rs"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/mcp/tests/tool_tests.rs"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/mcp/tests/resource_tests.rs"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/parser.rs","offset":90,"limit":120}`

---

## Assistant

Now let me read the frontend files that need work.

---

## Assistant

### Tool Calls

- **Agent**: `{"description":"Find frontend test files to fix","subagent_type":"Explore","prompt":"I need to find and read the following files in the BrainMap project (under `crates/app/src/`):\n\n1. `TagInput.test`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/parser.rs","offset":205,"limit":60}`

---

## Assistant

Good. Now let me read the specific frontend test files I need to instruct the agents on.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/TagInput.test.tsx"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/CanvasEditor.test.tsx"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/TagInput.tsx"}`

---

## Assistant

Now let me read the CreateNoteDialog test to understand the mock pattern scope.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/CreateNoteDialog.test.tsx","limit":80}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/test-setup.ts"}`

---

## Assistant

Good. I have all the context I need. Let me also read the code reviewer agent definition as required by the mandatory feedback loop.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/agents/code-reviewer.md"}`

---

## Assistant

Now I have everything. Launching the two parallel implementation agents.

---

## Assistant

### Tool Calls

- **ToolSearch**: `{"query":"select:TaskCreate,TaskUpdate","max_results":2}`

---

## Assistant

### Tool Calls

- **TaskCreate**: `{"subject":"Phase 1a+1c: Defragile Rust tests","description":"Replace seed-data coupling in seed_dataset.rs with per-test synthetic fixtures. Make MCP tool tests verify response structure and side eff`

---

## Assistant

### Tool Calls

- **TaskCreate**: `{"subject":"Phase 1b: Defragile frontend tests","description":"Replace CSS class selectors with aria-label/role queries in TagInput.test.tsx. Create shared storeMocks.ts with typed mock factories. Fix`

---

## Assistant

### Tool Calls

- **TaskCreate**: `{"subject":"Phase 1 code review","description":"Review all Phase 1 changes across Rust and frontend. Rust reviewer checks test correctness, assertion quality, no new seed coupling. Frontend reviewer c`

---

## Assistant

### Tool Calls

- **TaskUpdate**: `{"taskId":"3","addBlockedBy":["1","2"]}`

---

## Assistant

### Tool Calls

- **TaskUpdate**: `{"taskId":"1","status":"in_progress"}`

---

## Assistant

### Tool Calls

- **TaskUpdate**: `{"taskId":"2","status":"in_progress"}`

---

## Assistant

Launching both agents in parallel.

---

## Assistant

### Tool Calls

- **Agent**: `{"description":"Defragile Rust unit tests","prompt":"You are implementing Phase 1a+1c of a test improvement plan for BrainMap. Your job is to make existing Rust tests resilient to non-behavioral chang`

---

## Assistant

### Tool Calls

- **Agent**: `{"description":"Defragile frontend unit tests","prompt":"You are implementing Phase 1b of a test improvement plan for BrainMap. Your job is to make existing frontend Vitest tests resilient to non-beha`

---

## Assistant

Both agents completed. Let me verify the changes and run the full test suites.

---

