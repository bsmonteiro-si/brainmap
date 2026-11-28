# 2026-04-23 — Subagent Transcript: general-purpose

**Date:** 2026-04-23 14:57:42
**Agent:** general-purpose
**Agent ID:** ac596dd294a390c86
**Parent Session:** 0f26162b-62a0-494b-84e4-6f23d9b00627

---

## User

You are acting as the code-reviewer agent for BrainMap. Apply the review criteria from `.claude/agents/code-reviewer.md` verbatim. Read that file first before reviewing.

## User Request

"Csv files seem to not be able to render... The app becomes unresponsive, and no logs are displayed." Reproduction: 17 MB CSV file.

## Context

The plan is at `.claude/reviews/plans/plain-file-size-limit.md`. Read it only to understand the intent. Do NOT assume the implementation matches the plan — your job is to review what was actually written.

## Files to review (backend portion)

- `crates/app/src-tauri/src/handlers.rs` — specifically:
  - The new constants `MAX_PLAIN_FILE_SIZE_BYTES` and `PLAIN_FILE_TOO_LARGE_TAG` (top of file)
  - The modified `handle_read_plain_file` function
  - The new tests `read_plain_file_accepts_exactly_max_size` and `read_plain_file_rejects_one_byte_over` in the `#[cfg(test)]` module

Run `git diff crates/app/src-tauri/src/handlers.rs` from the repo root to see exactly what changed.

## What to focus on

- Correctness of the size check: off-by-one, `>` vs `>=`, metadata failure handling, symlink/race edge cases.
- Whether `std::fs::metadata` vs `std::fs::File::open`+`metadata()` handles symlinks correctly (metadata follows symlinks by default — is that intended?).
- Whether the tests meaningfully verify the boundary. The plan specifies exactly 5 MB accept, 5 MB + 1 reject. Did the implementer get the test construction right (`File::set_len` sparse-file semantics)?
- Error message format — does it include enough context for the frontend to display something useful? Does the tag prefix parse correctly?
- Tracing: `debug!` vs `info!`, whether the fields are right, whether any sensitive data is logged (path is fine, body is not logged).
- Anything in the handler that could still leak a 17 MB read into IPC despite the size check.

## Constraints

- Check findings via grep/read, do not speculate.
- Write your review to `.claude/reviews/code/plain-file-size-limit-review-1.md` using the output format from the agent definition: File, Severity (bug / should-fix / suggestion), Finding, Fix.
- Do not pad with praise. Skip categories with no findings.

Return a 2-3 line summary of the most important findings so I know whether to block on them.

---

## Assistant

I'll review the backend implementation against the plan. Let me start by reading the required files.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/agents/code-reviewer.md"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/reviews/plans/plain-file-size-limit.md"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"git diff crates/app/src-tauri/src/handlers.rs","description":"Show diff of handlers.rs"}`

---

## Assistant

Now let me look at the existing context around the modified handler and tests to verify the full picture.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs","offset":"420, ","limit":60}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"make_test_workspace\\|validate_relative_path\\|handle_resolve_image_path\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs | head -40","descripti`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs","offset":420,"limit":80}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs","offset":460,"limit":50}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs","offset":655,"limit":60}`

---

## Assistant

Now let me examine the test helper `make_test_workspace` and look at how the `dir.path()` is used with `validate_relative_path` - checking canonicalization.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs","offset":1020,"limit":40}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"handle_read_plain_file\\|handle_read_write_plain_file\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs","description":"Find existing plain-file `

---

## Assistant

Let me check whether `validate_relative_path` vs `std::fs::metadata` handles symlinks, and check the existing `Workspace::open_or_init` behavior around canonicalization (to confirm whether test `dir.path()` would ever mismatch).

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"canonicalize\\|symlink\\|symlink_metadata\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs /Users/bsmonteiro/Desktop/Personal/brainmap/crates/co`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs","offset":1489,"limit":40}`

---

## Assistant

Now let me verify whether `cargo test` actually passes for these new tests - specifically verifying that `File::set_len` followed by `std::fs::read` of a 5 MB sparse file doesn't choke on anything and that `PlainFileDto.body.len()` actually equals the file size. Let me also verify the `make_test_workspace` returns `ws.root` as an exact path (no canonicalization) — if macOS `TempDir` returns `/var/...` but `canonicalize` on macOS rewrites to `/private/var/...`, there could be a mismatch.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"fn open_or_init\\|canonicalize\\|self.root =\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/workspace.rs | head -20","description":"Check open_or_init canonicaliza`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/workspace.rs","offset":95,"limit":30}`

---

## Assistant

OK, `Workspace::open_or_init` does not canonicalize, so `ws.root` == `dir.path()` verbatim. The tests should work on Linux. On macOS, `TempDir` returns `/var/folders/...` and there's no canonicalize step that would cause a mismatch in this test flow. Good.

Let me verify whether the "body length" assert will pass. `set_len` creates a sparse zero-filled file. `std::fs::read` returns 5 MB of `0x00`. `String::from_utf8(bytes)` succeeds because `\0` is valid UTF-8. So `body.len()` == 5 MB. OK.

Let me verify the `tracing` field is being placed correctly — `path = path` uses the `&str` directly (not as Display), which requires path to implement Display or have a `%path` modifier. Let me check.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"debug\\!\\|info\\!\\|warn\\!\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs | head -20","description":"Check tracing macro usage patterns"}`

---

## Assistant

The pattern `info!(path = path, ...)` is used at line 24 already, so this convention is consistent. `&str` implements `Display`, so `tracing` will accept it as a plain field (though `%path` would be more idiomatic). No bug.

Now, the plan spec said `%path` for the debug! at step 2, but the implementation uses `path = path` (no `%`). Tracing accepts `&str` as `Value` directly (recording as string) — both work. Not a bug.

Let me also check if `std::fs::metadata` vs `symlink_metadata` matters here. `metadata()` follows symlinks. A symlink pointing to a 17 MB file outside the workspace: since `validate_relative_path` ran first and stayed within workspace, `abs` is within the root. If the symlink itself is at an in-workspace path but points outside, `metadata()` will follow it and report the real file size. That's the desired behavior (we want to block loading the 17 MB content regardless of where it lives), so using `metadata` (not `symlink_metadata`) is correct.

If the symlink is dangling: `metadata()` returns an error, which becomes `"Failed to read file metadata: ..."` — handled cleanly.

Now let me check: does the existing `handle_read_write_plain_file` test (line 1478) still pass given the new metadata check? `handle_create_plain_file` creates the file, so metadata is readable. Fine.

Let me also check if the `f.set_len()` call leaves file descriptor open when we read — on Linux and macOS, `read` reads from the same inode, and `set_len` has flushed. But `f` is only dropped at end of test. Actually, `set_len` writes metadata, but `std::fs::read` opens its own descriptor. So the file size is observable. OK.

One concern: writing a 5 MB buffer into a `String` and then into a `PlainFileDto.body` — the test will allocate ~5 MB twice (once in `bytes`, once in `body`). That's fine for a unit test but worth noting.

Let me also check: the plan said to include `path` in tracing events. Current implementation does `path = path`. Good. The plan said use `path = %path` — minor style difference, not a defect.

Now, does the size `>` check correctly accept exactly the limit? `size > MAX` is false when `size == MAX`, so `5 MB` is accepted. `size == MAX + 1` makes `>` true, rejected. Correct.

One subtle concern: the plan says "On error, return `Err(format!("Failed to read file metadata: {}", e))` matching the `handle_resolve_image_path` pattern." Implementation matches. Good.

Checking symlink edge case more carefully: if a user in the workspace has a symlink to `/Users/foo/some-huge-file.csv`, `validate_relative_path` checks only that `normalized` starts with `root`. The symlink file itself is within root, so this passes. Then `metadata()` follows to the 17 MB real file, returns len >5 MB, rejected. Good — no security bypass since `std::fs::read` would have followed the symlink too.

Now let me check if the one-byte-over test on macOS or sandboxed CI can actually write a 5 MB + 1 sparse file. `set_len` on macOS uses `ftruncate`, which works on APFS/HFS for sparse files. OK.

Now let me write my review.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls /Users/bsmonteiro/Desktop/Personal/brainmap/.claude/reviews/code/ 2>/dev/null | head -5","description":"Check code review directory exists"}`

---

## Assistant

### Tool Calls

- **Write**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/reviews/code/plain-file-size-limit-review-1.md","content":"# Code Review: Plain-file size limit (backend)\n\nScope: `crates/app/src-ta`

---

## Assistant

Review written to `.claude/reviews/code/plain-file-size-limit-review-1.md`.

**Summary**: No bugs or should-fix findings. The backend is solid: boundary check is correct (`>` accepts exactly `MAX`, rejects `MAX + 1`), size check runs before `fs::read` so no 17 MB payload ever hits IPC, metadata error handling matches the `handle_resolve_image_path` precedent, and no sensitive content is logged. Four suggestion-level items only: tests could tighten their assertions (verify `binary == false` and `path` at boundary, assert the exact `"TAG: "` prefix the frontend parses rather than just `contains(TAG)`), the `File` handle lingers in scope after `set_len` (stylistic), and the intentional symlink-following behavior of `std::fs::metadata` is undocumented. Nothing to block on.

---

