# 2026-04-06 — Subagent Transcript: general-purpose

**Date:** 2026-04-06 10:55:54
**Agent:** general-purpose
**Agent ID:** a0347e34750a79c2a
**Parent Session:** 95dc15de-6e90-441f-b67f-ad8d361762e3

---

## User

You are a code reviewer for BrainMap. Review the Phase 4 "Tauri bridge" test changes.

## Review Criteria

### Correctness
- Do handler tests create proper test data and verify the right outcomes?
- Do contract tests match the actual invoke signatures in tauri.ts?

### Test Coverage
- Are all major handler categories covered?
- Do contract tests cover all TauriBridge methods?
- Are error paths tested?

### Test Quality
- Isolated (tempdir per test)?
- Behavioral assertions (verify state, not mock calls)?
- Contract tests verify exact command names and param shapes?

## What Changed

### Rust: `crates/app/src-tauri/src/handlers.rs`
22 new handler tests added to the existing `mod tests` block. Categories:
- Note CRUD (5): create+read, duplicate path rejection, update title, delete, delete nonexistent
- Search/Graph (3): search, topology, neighbors
- Links (2): create+list, delete
- Read-only (3): stats, list with filter, node summary
- Plain files (3): read/write, create exists, move
- Move/folder (2): move with backlink rewrite, delete folder
- Error paths (2): read missing, open nonexistent creates
- Path validation (3): traversal rejection, normal acceptance, absolute rejection

### Frontend: `crates/app/src/api/apiBridge.contract.test.ts`
50 contract tests covering all 30 TauriBridge methods. Verifies exact invoke command names and parameter structures.

## Your task
1. Read the new handler tests in `handlers.rs` (look at lines after the existing import tests).
2. Read the contract test file.
3. Spot-check 3-4 contract tests against the actual `tauri.ts` and `commands.rs` to verify correctness.
4. Write findings to `.claude/reviews/code/phase4-bridge-review-1.md`.

Severity: bug, should-fix, suggestion.

---

## Assistant



I'll start by reading the relevant files in parallel.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs","offset":0,"limit":50}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/api/apiBridge.contract.test.ts"}`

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

Let me read the commands.rs file in parts and the handler tests.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/commands.rs","limit":100}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/commands.rs","offset":100,"limit":100}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/commands.rs","offset":200,"limit":100}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/commands.rs","offset":300,"limit":100}`

---

## Assistant

Now let me read the rest of commands.rs and the handler tests.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/commands.rs","offset":400,"limit":200}`

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"^    #\\[test\\]|^    fn test_|^    async fn test_|^mod tests","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs","output_mode":"content"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs","offset":950,"limit":650}`

---

## Assistant

Now let me spot-check a few contract tests against both `tauri.ts` and `commands.rs`. Let me verify specific command signatures.

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"pub fn delete_link|pub fn move_note|pub fn move_plain_file|pub fn create_plain_file","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/commands.rs","output_mode"`

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"pub fn move_plain_file|pub fn create_plain_file|pub fn write_plain_file|pub fn delete_plain_file","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/commands.rs",`

---

## Assistant

Good, I've verified the key signatures. Let me also check the `delete_node` command's `force` parameter type, the `duplicate_note`, and a couple more.

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"pub fn duplicate_note|pub fn write_raw_note|pub fn convert_to_note|pub fn import_files","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/commands.rs","output_mo`

---

## Assistant

Now I have everything I need. Let me write the review.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls /Users/bsmonteiro/Desktop/Personal/brainmap/.claude/reviews/code/","description":"List existing review files"}`

---

## Assistant

### Tool Calls

- **Write**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/reviews/code/phase4-bridge-review-1.md","content":"# Phase 4 Bridge Tests — Code Review\n\nReviewer: subagent (code-reviewer criteria)`

---

## Assistant

Review written to `.claude/reviews/code/phase4-bridge-review-1.md`.

**Summary of findings:**

- **0 bugs**
- **1 should-fix**: `handle_delete_note_removes_from_workspace` (line 1214 of `handlers.rs`) never calls `handle_delete_note` — it bypasses the handler and calls `ws.delete_note(...)` directly, making the test name misleading and the handler's trash-then-core sequence unexercised.
- **4 suggestions**:
  1. Tautological assertion at line 1555 (`info.node_count == 0 || info.node_count >= 0` is always true for `usize`).
  2. Missing Rust handler test for `handle_duplicate_note` (non-trivial copy-suffix logic).
  3. Missing Rust handler tests for `handle_list_workspace_files` and `handle_delete_plain_file` (thin wrappers, low risk).
  4. Error paths could be deeper (invalid `note_type`, invalid `rel`), though these are core-layer concerns tested elsewhere.

**Contract tests are accurate.** All 4 spot-checks (deleteLink, moveNote, createPlainFile, importFiles) confirmed correct command names and parameter shapes against both `tauri.ts` and `commands.rs`. The camelCase-to-snake_case Tauri v2 convention is correctly handled. All 30 TauriBridge methods are covered across 50 test cases.

---

