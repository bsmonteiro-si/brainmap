# 2026-04-23 — Subagent Transcript: general-purpose

**Date:** 2026-04-23 15:51:05
**Agent:** general-purpose
**Agent ID:** a2a9427f85b46ddd8
**Parent Session:** 0f26162b-62a0-494b-84e4-6f23d9b00627

---

## User

You are acting as the code-reviewer agent for BrainMap (criteria in `.claude/agents/code-reviewer.md` — read it first). Review the backend + edge-case aspects of the new CSV viewer feature.

## Plan

`.claude/reviews/plans/csv-viewer.md`.

## Files to review (backend + UX edges)

- `crates/app/src-tauri/src/handlers.rs` — the new `MAX_CSV_FILE_SIZE_BYTES`, `CSV_FILE_TOO_LARGE_TAG`, `handle_read_csv_file` function, and three new tests (`read_csv_file_accepts_small_file`, `read_csv_file_accepts_tsv`, `read_csv_file_rejects_non_csv_extension`, `read_csv_file_accepts_exactly_max_size`, `read_csv_file_rejects_one_byte_over`).
- `crates/app/src-tauri/src/commands.rs` — the new `read_csv_file` Tauri command wrapper.
- `crates/app/src-tauri/src/lib.rs` — command registration in `invoke_handler`.

And these frontend pieces where backend contract matters:
- `crates/app/src/api/tauri.ts` — `readCsvFile` IPC wrapper.
- `crates/app/src/components/Editor/CsvViewer.tsx` — backend error handling.

## Focus

- Security: the `handle_read_csv_file` server-side extension check. What extensions are allowed (`.csv`, `.tsv`)? Could an attacker rename a sensitive file (e.g. `.brainmap/config.toml`) to `.csv` and read it via `read_csv_file`? Trace `validate_relative_path` to confirm it blocks path traversal and absolute paths.
- Size-limit path: order of checks (extension check before size? after? does it matter?). Are the error messages unambiguous?
- `std::fs::metadata` vs `std::fs::File::open`+metadata: symlink handling — if a user creates `evil.csv` symlinked to `/etc/passwd` inside the workspace, what happens?
- UTF-8 decoding: 50 MB file, if only the last byte is invalid, we allocate 50 MB then return `binary: true` with empty body. Is that acceptable or should we check UTF-8 validity chunk-by-chunk? (Probably acceptable, but note.)
- Tracing: `info!` on entry is fine for debugging but will be noisy with many CSV opens. Is the level appropriate?
- Command registration: confirm `read_csv_file` appears in the `generate_handler![]` list in `lib.rs`.
- Edge cases: empty file, file with only BOM, file with CRLF line endings, file with only one row, file where all rows have different column counts.

## Constraints

- Grep / read to verify. Do not speculate.
- Write findings to `.claude/reviews/code/csv-viewer-review-2.md`. Format per agent definition.
- No praise padding.

Return a 2-3 line summary of the most important findings.

---

## Assistant

I'll review the CSV viewer backend and edge-case handling. Let me start by reading the agent criteria and the relevant files.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/agents/code-reviewer.md"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/reviews/plans/csv-viewer.md"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"wc -l /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/commands.rs /Users/bsmonteiro/De`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"csv\\|CSV\\|validate_relative_path\\|handle_read_plain_file\\|MAX_PLAIN_FILE\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs | head -80","descr`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs","offset":"1, ","limit":50}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs","offset":1,"limit":60}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs","offset":430,"limit":140}`

---

## Assistant

Now let me look at validate_relative_path to check path traversal / symlink handling.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs","offset":720,"limit":60}`

---

## Assistant

Now let me read the remainder needed - the tests, the commands.rs, lib.rs, tauri.ts and CsvViewer.tsx.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs","offset":1575,"limit":100}`

---

## Assistant

Now let me check commands.rs, lib.rs for the registration and the tauri.ts bridge.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"csv\\|read_csv\\|read_plain_file\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/commands.rs /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tau`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/commands.rs","offset":685,"limit":25}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/lib.rs","offset":120,"limit":30}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"csv\\|Csv\\|CSV\\|readPlainFile\\|readCsv\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/api/tauri.ts","description":"Find CSV references in tauri.ts"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/api/tauri.ts","offset":125,"limit":25}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/CsvViewer.tsx"}`

---

## Assistant

Now let me quickly look at the test helper `make_test_workspace` to understand test environment and also confirm what `std::fs::metadata` does on symlinks.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"make_test_workspace\\|fn make_test\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs | head -5","description":"Find test helper definition"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs","offset":1080,"limit":10}`

---

## Assistant

Now I have all information needed. Let me verify symlink handling -- the key question is whether `validate_relative_path` rejects symlinks. Looking at the implementation, it uses `root.join(p)` with manual component traversal and `starts_with(root)`. It does NOT call canonicalize, so symlinks are NOT resolved. This means a symlink inside the workspace pointing to `/etc/passwd` would pass validation.

Also noting `std::fs::metadata` follows symlinks (returns target's metadata), so if a user creates `evil.csv -> /etc/passwd` inside the workspace, the size check would be on `/etc/passwd`, which is tiny, so it passes, then `std::fs::read(&abs)` would read `/etc/passwd`.

Let me also check whether the existing `handle_read_plain_file` has the same issue to confirm this is an established pattern (not new). Yes, it has identical behavior.

Let me also check the order of checks issue — per the plan, extension check comes BEFORE size check in the code, which is good (less work for invalid input). But let me re-verify... Yes, in the code (lines 480-506), ext check happens first, then metadata + size check. Good.

Now let me check where `_clearCsvCache` and `_invalidateCsvCache` are called from:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -rn \"_clearCsvCache\\|_invalidateCsvCache\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/","description":"Find callers of _clearCsvCache"}`

---

## Assistant

Now I have sufficient context. Let me also check what's in the reviews directory.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls -la /Users/bsmonteiro/Desktop/Personal/brainmap/.claude/reviews/code/ 2>/dev/null | grep csv","description":"Check existing csv reviews"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls /Users/bsmonteiro/Desktop/Personal/brainmap/.claude/reviews/code/ 2>/dev/null | head -20","description":"List reviews/code dir"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls /Users/bsmonteiro/Desktop/Personal/brainmap/.claude/reviews/code/ | grep -i csv","description":"Check csv reviews"}`

---

## Assistant

Now let me write the review. One more quick check -- confirm whether symlinks on macOS by default are created by users or if workspace writes create them anywhere. Also note: this is review #2 (a complement to review #1). Let me draft the review.

---

## Assistant

### Tool Calls

- **Write**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/reviews/code/csv-viewer-review-2.md","content":"# CSV viewer — code review 2 (backend + edge cases)\n\nScope: `handle_read_csv_file` a`

---

## Assistant

Review written to `.claude/reviews/code/csv-viewer-review-2.md`.

Most important findings:

1. **Symlink exfiltration (should-fix)**: `validate_relative_path` uses component-folding without `canonicalize`, and `std::fs::metadata` + `std::fs::read` both follow symlinks. A `.csv` symlink inside the workspace pointing at `/etc/passwd` or `~/.ssh/id_rsa` passes the extension and size checks and returns the target's bytes. Pre-existing hole (same in `handle_read_plain_file`), but the CSV handler widens it (50 MB cap, UTF-8 decode). Fix: reject via `symlink_metadata` or canonicalize in `validate_relative_path`.

2. **Missing backend tests (should-fix)**: plan's "Edge cases" list empty CSV, non-UTF-8 in `.csv` (exercises the `binary: true` fallback on this handler), path traversal through `handle_read_csv_file` specifically, and uppercase `.CSV` — none are covered. All four tests are ~30 lines total.

3. Order of checks, info-level logging, 50 MB allocation on UTF-8 failure, and the test-time 50 MB allocation are all consistent with the adjacent `handle_read_plain_file` pattern — noted as suggestions, not defects. Command registration, commands.rs wrapper, bridge method, and frontend error handling all correct.

---

