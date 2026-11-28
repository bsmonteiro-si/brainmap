# 2026-04-05 — Subagent Transcript: general-purpose

**Date:** 2026-04-05 20:45:48
**Agent:** general-purpose
**Agent ID:** ab03d05d8f673aa27
**Parent Session:** 95dc15de-6e90-441f-b67f-ad8d361762e3

---

## User

You are a code reviewer for BrainMap. Review the Phase 2 "fill the gaps" test changes.

## Review Criteria (from code-reviewer agent)

### 1. Correctness
- Are there logic bugs? Missed conditions?
- Does error handling cover all failure modes?

### 2. Rust Quality
- Ownership and borrowing: unnecessary clones?
- Are `unwrap()` / `expect()` used only where the invariant is truly guaranteed?

### 3. Test Coverage
- Do tests verify behavior (end state) rather than interaction (mock calls)?
- Are test names descriptive?
- Is there duplication that should be extracted into helpers?

### 4. Test Quality
- Are tests isolated (proper beforeEach resets)?
- Do they test behavioral outcomes, not implementation details?
- Are mocks minimal (only what's necessary)?

## What Changed

### New Rust tests:
1. `crates/core/src/parser.rs` — 12 new error path tests in existing test module (missing delimiters, empty frontmatter, invalid YAML, missing required fields, UUID generation, inline link edge cases)
2. `crates/core/src/export.rs` — 6 new export validation tests with a `test_workspace()` helper (JSON structure/round-trip, DOT syntax, GraphML XML, escape tests)

### New Frontend tests:
1. `crates/app/src/stores/segmentActions.test.ts` — 6 tests for `openSegmentByPath` and `openFolderAsSegment`
2. `crates/app/src/stores/graphStore.test.ts` — 10 tests for `loadTopology`, `selectNode`, `applyEvent` (all event types), `reset`

## Your task:
1. Read ALL new test files.
2. For Rust tests: verify the parser tests actually test what they claim by spot-checking against `parse_note` in `crates/core/src/parser.rs`. Verify export tests create valid test data.
3. For Frontend tests: verify mocking strategy is minimal and stores are properly reset. Check that `segmentActions.test.ts` mocks don't mask bugs (e.g., if workspaceStore.openWorkspace is mocked, does it still test the coordination logic?).
4. Write findings to `.claude/reviews/code/phase2-gaps-review-1.md`.

Use the same severity format: bug, should-fix, suggestion.

---

## Assistant



I'll start by reading all the new test files and the source files they test.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/parser.rs"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/export.rs"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/stores/segmentActions.test.ts"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/stores/graphStore.test.ts"}`

---

## Assistant

Now let me check the Frontmatter struct to verify the `test_missing_id_errors` test claim.

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"struct Frontmatter","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src","output_mode":"files_with_matches"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/stores/segmentActions.ts"}`

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"pub struct Frontmatter","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/model.rs","output_mode":"content","-A":30}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/stores/graphStore.ts","limit":50}`

---

## Assistant

Now let me check whether `id` has a serde default on `Frontmatter`, and look at the `applyEvent` implementation to verify the test coverage.

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"pub struct NoteId","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/model.rs","output_mode":"content","-B":3,"-A":10}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/stores/graphStore.ts","offset":50}`

---

## Assistant

Key finding: `NoteId` implements `Default` which generates a new UUID. This means `test_missing_id_errors` (line 280-292 of parser.rs) is wrong — `id` has a `Default` impl, so serde will use that default when `id` is missing. Let me verify this.

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"#\\[serde\\(default\"","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/model.rs","output_mode":"content","-A":2}`

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"Deserialize","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/model.rs","output_mode":"content","-B":1,"-A":1}`

---

## Assistant

Important: `Frontmatter` derives `Deserialize` but does NOT have `#[serde(default)]` at the struct level. However, `NoteId` implements `Default`. For serde, field-level defaults only kick in if there's a `#[serde(default)]` attribute on either the struct or the individual field. Since neither exists on `Frontmatter` or its `id` field, serde will require `id` to be present.

Wait — let me check more carefully. Serde's behavior: without `#[serde(default)]` on the struct or `#[serde(default)]` on the `id` field, a missing `id` field would cause a deserialization error even if the type implements `Default`. So the test claim IS correct.

Let me verify by checking the `switchSegment` function to understand the segment actions test coverage.

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"switchSegment","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/stores/workspaceStore.ts","output_mode":"content","-A":20}`

---

## Assistant

Now I have enough context. Let me also quickly verify the `WorkspaceEvent` types to ensure the test covers all variants.

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"WorkspaceEvent","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/api/types.ts","output_mode":"content","-A":5,"-B":1}`

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"topology-changed|files-changed|node-updated","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/api/types.ts","output_mode":"content","-A":5}`

---

## Assistant

Now let me check `applyTopologyDiff` to see if `node-updated` is handled there, since the graphStore test doesn't cover it.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/stores/graphDiff.ts"}`

---

## Assistant

Now I have the full picture. Let me write the review.

---

## Assistant

### Tool Calls

- **Write**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/reviews/code/phase2-gaps-review-1.md","content":"# Phase 2 \"Fill the Gaps\" Test Review\n\nReviewer: code-reviewer (subagent)\nDate: `

---

## Assistant

Review complete. Written to `.claude/reviews/code/phase2-gaps-review-1.md`.

**Findings summary:**

Two **should-fix** items:
1. **graphStore.test.ts**: Missing test for `node-updated` event type. All 6 `WorkspaceEvent` variants are handled by `applyTopologyDiff`, but only 5 are tested. `node-updated` (which updates a node in the map) has no coverage.
2. **segmentActions.test.ts**: The tests mock the API, so `workspaceStore.switchSegment`'s internal coordination (dirty editor save, cache/restore, rollback) is not exercised. A comment documenting this boundary should be added.

Five **suggestions** (non-blocking):
- Assert `mockApi.switchWorkspace` called with correct path in the segment switch test.
- Assert `mockApi.openWorkspace` called exactly once in the reuse test.
- Export JSON test could use exact node count instead of `>= 2`.
- "round_trip" test name slightly overpromises (only checks note paths, not folder nodes).
- Graph store error test could more explicitly confirm no partial state leakage.

**No bugs found.** The Rust parser tests all correctly exercise the code paths they claim to test — I verified each against the `parse_note`/`split_frontmatter`/`extract_inline_links` implementations and the `Frontmatter` struct definition. The export `test_workspace()` helper creates valid test data with proper directory structure for link resolution.

---

