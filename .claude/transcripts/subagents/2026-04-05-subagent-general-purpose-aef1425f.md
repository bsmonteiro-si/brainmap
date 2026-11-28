# 2026-04-05 — Subagent Transcript: general-purpose

**Date:** 2026-04-05 20:42:55
**Agent:** general-purpose
**Agent ID:** aef1425f00e5d2913
**Parent Session:** 95dc15de-6e90-441f-b67f-ad8d361762e3

---

## User

You are implementing Phase 2c+2d of a test improvement plan for BrainMap. Write new tests for parser error paths and export format validation.

## 2c. Add parser error path tests to `crates/core/src/parser.rs`

The parser module already has a `#[cfg(test)] mod tests` block. Add new test functions INSIDE that existing module.

Current parser behavior (read the `parse_note` function to verify):
- Takes content string and relative path
- Splits on `---` delimiters to extract YAML frontmatter
- Deserializes frontmatter with serde
- Extracts inline links from body

Tests to add:

1. **`test_missing_closing_delimiter`**: Content has opening `---` but no closing `---`. Should return an error.

2. **`test_empty_frontmatter`**: Content is `---\n---\n body`. Should return an error (missing required fields like title).

3. **`test_invalid_yaml_syntax`**: Content has `---\ninvalid: [unclosed\n---\nbody`. Should return an error.

4. **`test_missing_title_uses_filename`**: Content has valid YAML but no `title` field. Check what the parser actually does — it might auto-derive title from filename or return an error. Test the actual behavior.

5. **`test_missing_type_defaults`**: Content has valid YAML but no `type` field. Check what happens — does it default to something or error?

6. **`test_missing_id_generates_uuid`**: Content has valid YAML with title but no `id` field. Verify that `parse_note` succeeds and the resulting note has a non-empty ID (auto-generated UUID).

7. **`test_empty_tags_is_empty_vec`**: Content has `tags: []` or no tags field. Verify `tags` is an empty vec.

8. **`test_inline_link_with_special_chars`**: Body has `[my note](../Concepts/Some%20Note.md)`. Verify link is extracted and decoded correctly.

9. **`test_inline_link_unclosed_bracket`**: Body has `[broken link(path.md)`. Verify no links extracted (parser shouldn't crash).

10. **`test_body_with_no_links`**: Body has plain text, no markdown links. Verify empty links vec.

**IMPORTANT**: Read the full `parse_note` function first to understand what it actually does for missing fields, error cases, etc. Test the REAL behavior, don't assume.

Use the existing `make_note` helper in the test module to construct test content.

## 2d. Add export format validation tests to `crates/core/src/export.rs`

The export module has a `#[cfg(test)] mod tests` block with only 2 escape tests. Add new test functions.

You need to create a `Workspace` with known data to test exports. Read `crates/core/src/workspace.rs` to find how to create a workspace — you'll likely need `Workspace::open` with a temp directory, or construct test data directly.

The simplest approach: create a temp directory with a couple of `.md` files, open it as a workspace, then test exports.

Tests to add:

1. **`test_export_json_structure`**: Create workspace with 2-3 notes and at least one link. Export as JSON. Parse the JSON string. Verify:
   - `nodes` array has correct count
   - Each node has `path`, `title`, `note_type`
   - `edges` array has at least one entry
   - Each edge has `source`, `target`, `rel`, `kind`

2. **`test_export_json_round_trip`**: Export JSON, parse it, verify node paths match workspace note paths.

3. **`test_export_dot_valid_syntax`**: Create workspace. Export as DOT. Verify:
   - Starts with `digraph brainmap {`
   - Ends with `}\n`
   - Contains node declarations with labels
   - Contains edge declarations with `->` and labels

4. **`test_export_graphml_valid_xml`**: Create workspace. Export as GraphML. Verify:
   - Starts with `<?xml`
   - Contains `<graphml` namespace
   - Contains `<node id="...">` elements
   - Contains `<edge` elements with source/target
   - Contains `</graphml>`

5. **`test_export_dot_escapes_quotes`**: Create a note with a quote in the title. Export DOT. Verify the quote is escaped.

6. **`test_export_graphml_escapes_ampersand`**: Create a note with `&` in the title. Export GraphML. Verify it's escaped to `&amp;`.

For creating test workspaces, look at how `crates/core/tests/incremental.rs` does it — it likely uses `tempfile::TempDir` and writes markdown files manually. Use the same pattern. You need to call `Workspace::init` and then `Workspace::open` (or just `Workspace::open` if it handles uninitialized dirs).

Read the following files before writing tests:
- `crates/core/src/workspace.rs` — how to create/open workspaces
- `crates/core/src/parser.rs` — the full `parse_note` function
- `crates/core/tests/incremental.rs` — test workspace creation pattern
- `crates/core/src/export.rs` — the full export functions

## Rules
- Run `export PATH="$HOME/.cargo/bin:$PATH" && cargo test -p brainmap-core 2>&1 | tail -30` after changes.
- Read source code FIRST, then write tests that match actual behavior.
- Use `tempfile::TempDir` for workspace tests (already a dev-dependency).
- Don't modify any production code — only add tests.

---

## Assistant



I'll start by reading the source files to understand the actual behavior before writing any tests.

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

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/workspace.rs","limit":100}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/tests/incremental.rs","limit":80}`

---

## Assistant

Now let me check the `Frontmatter` model to understand required vs optional fields.

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"struct Frontmatter","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src","output_mode":"files_with_matches"}`

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"struct Frontmatter","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/model.rs","output_mode":"content","-A":50}`

---

## Assistant

Now I need to check the `Deserialize` derive and `NoteId` default behavior.

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"struct NoteId|impl.*Default.*NoteId|fn new","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/model.rs","output_mode":"content","-B":2,"-A":15}`

---

## Assistant

Now I understand the full picture. Key findings:
- `Frontmatter` requires `title`, `note_type` (as `type`), `created`, `modified` — no defaults on these
- `id` has a Default impl (generates new UUID), and `parse_note` checks for nil UUID and generates one
- `tags` has `#[serde(default)]` so missing tags = empty vec
- `NoteId::default()` generates a new UUID (not nil), but serde will deserialize missing `id` as `NoteId::default()` which is a new random UUID — wait, let me check. Actually `NoteId(Uuid)` derives `Deserialize` but doesn't have `#[serde(default)]` on the struct field. Let me re-check.

Looking at `Frontmatter`: `pub id: NoteId` — no `#[serde(default)]`. So missing `id` in YAML would be a serde error. But `NoteId` has a `Default` impl... serde_yaml won't use Default for a missing field unless the field has `#[serde(default)]`.

Wait, let me check if `Frontmatter` itself has `#[serde(default)]` on the struct level.

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"Frontmatter","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/model.rs","output_mode":"content","-B":5,"-A":0}`

---

## Assistant

No `#[serde(default)]` on `Frontmatter`. So `id`, `title`, `note_type`, `created`, `modified` are all required by serde. Missing any of them = deserialization error.

Now let me check NoteId deserialization more carefully — actually for serde_yaml, a UUID can deserialize from a string. If `id` field is missing entirely, serde will error because there's no `default` attribute.

But wait — the `parse_note` code checks `if frontmatter.id.0.is_nil()` and generates a new one. That means there must be a way for `id` to be nil after deserialization. This could happen if the YAML has `id: "00000000-0000-0000-0000-000000000000"`. But if `id` is missing entirely, serde would error.

Actually, let me re-read: `NoteId` derives `Deserialize` and has no `#[serde(default)]` on the `id` field in `Frontmatter`. But `NoteId` has `Default` — does serde use Default for struct fields? No, only if the field or struct has `#[serde(default)]`.

Hmm, but `NoteId(pub Uuid)` — `Uuid` derives `Deserialize`. If `id` is omitted from the YAML, serde_yaml would fail. Let me just verify empirically by checking what the nil check is for — probably for the zero UUID string case.

OK, I have enough understanding. Let me now write the tests. The key behaviors:

**Parser tests:**
1. Missing closing `---` → error ("no closing --- found")
2. Empty frontmatter `---\n---` → serde error (missing required fields)
3. Invalid YAML syntax → serde error 
4. Missing title → serde error (required field)
5. Missing type → serde error (required field)
6. Missing id → serde error (required field, no `#[serde(default)]`)... actually wait, I should test this. The nil-UUID check suggests maybe id CAN be missing.

Let me look more carefully at whether serde_yaml might handle this differently.

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"serde\\(default\\)","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/model.rs","output_mode":"content","-B":1,"-A":1}`

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"serde.*default","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/model.rs","output_mode":"content"}`

---

## Assistant

Only `tags` and `links` have `#[serde(default)]`. So `id`, `title`, `note_type`, `created`, `modified` are all required. Missing any = serde error.

The nil UUID check in `parse_note` handles the case where someone writes `id: "00000000-0000-0000-0000-000000000000"` explicitly.

So for test 6 (missing id), the behavior is: serde error. Let me adjust the tests accordingly. Actually, wait — the task says "Content has valid YAML with title but no `id` field. Verify that `parse_note` succeeds and the resulting note has a non-empty ID (auto-generated UUID)." But the actual behavior would be an error. I need to test the REAL behavior.

Let me just quickly verify by running a test to be sure.

Actually, I'll just write the tests based on what the code says and run them. If any fail, I'll adjust.

Now let me also check the `Workspace::open` flow for the export tests — specifically the `open_or_init` which doesn't walk up:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/workspace.rs","offset":95,"limit":40}`

---

## Assistant

Good. Now I have everything I need. Let me write both sets of tests.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/parser.rs","offset":98,"limit":125}`

---

## Assistant

Now let me check how `resolve_relative` works for the URL-encoded path test:

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"fn resolve_relative","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/model.rs","output_mode":"content","-A":20}`

---

## Assistant

So `resolve_relative` does NOT do URL decoding. The `%20` will stay as `%20` in the path. Good to know.

Now let me also check the regex pattern for inline links: `\[([^\]]*)\]\(([^)]+\.md)\)` — the URL-encoded path `../Concepts/Some%20Note.md` ends with `.md`, so it would match. The `%20` stays in the extracted target.

For test 9 (unclosed bracket), `[broken link(path.md)` — let's check: the regex needs `]` after `[...`, so `[broken link(path.md)` won't match because there's no `]`. Correct — no links extracted.

Now let me check how workspace creation works for exports. The incremental test uses `copy_dir_recursive` from seed. For my export tests, I'll create a minimal temp dir with `.brainmap/` and a couple of `.md` files.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/workspace.rs","offset":135,"limit":50}`

---

## Assistant

Good. Now I have all the information I need. Let me write the tests.

---

## Assistant

### Tool Calls

- **Edit**: `{"replace_all":false,"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/parser.rs","old_string":"    #[test]\n    fn test_inline_links_skip_non_md() {\n        let body = \"See [`

---

## Assistant

Now let me add the export tests. First, I need to check what's available in `Cargo.toml` for dev-dependencies:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/Cargo.toml"}`

---

## Assistant

Good, `tempfile` is already a dev-dependency. Now let me write the export tests:

---

## Assistant

### Tool Calls

- **Edit**: `{"replace_all":false,"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/export.rs","old_string":"#[cfg(test)]\nmod tests {\n    use super::*;\n\n    #[test]\n    fn test_xml_esca`

---

## Assistant

Now let me run the tests:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"export PATH=\"$HOME/.cargo/bin:$PATH\" && cargo test -p brainmap-core 2>&1 | tail -50","timeout":120000}`

---

## Assistant

All 65 unit tests pass (up from the previous count), plus all integration tests. Let me verify the new test count to confirm all new tests ran:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"export PATH=\"$HOME/.cargo/bin:$PATH\" && cargo test -p brainmap-core -- --list 2>&1 | grep -c \"test$\""}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"export PATH=\"$HOME/.cargo/bin:$PATH\" && cargo test -p brainmap-core -- --list 2>&1 | grep -E \"parser::tests::test_|export::tests::test_export\""}`

---

## Assistant

All tests pass. Here's what was done:

**Phase 2c — Parser error path tests** (`/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/parser.rs`):

Added 12 new tests to the existing `mod tests` block:

1. `test_missing_closing_delimiter` — verifies error when no closing `---`
2. `test_empty_frontmatter` — verifies error when YAML block is empty (missing required fields)
3. `test_invalid_yaml_syntax` — verifies error on malformed YAML (unclosed sequence)
4. `test_missing_title_errors` — verifies serde error when `title` field is absent
5. `test_missing_type_errors` — verifies serde error when `type` field is absent
6. `test_missing_id_errors` — verifies serde error when `id` field is absent (no `#[serde(default)]` on field)
7. `test_nil_id_generates_uuid` — verifies that an explicit nil UUID (`00000000-...`) is replaced with a fresh UUID by `parse_note`
8. `test_empty_tags_is_empty_vec` — verifies `tags: []` produces empty vec
9. `test_missing_tags_is_empty_vec` — verifies omitted `tags` field produces empty vec (via `#[serde(default)]`)
10. `test_inline_link_with_special_chars` — verifies URL-encoded paths (`%20`) are preserved as-is in extracted links
11. `test_inline_link_unclosed_bracket` — verifies malformed `[broken link(path.md)` produces no links
12. `test_body_with_no_links` — verifies plain text body produces empty links vec

Key finding: `id`, `title`, `type`, `created`, `modified` are all required by serde (no defaults). The nil-UUID check in `parse_note` only handles the case where someone explicitly writes the zero UUID string, not a missing field.

**Phase 2d — Export format validation tests** (`/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/export.rs`):

Added 6 new tests with a `test_workspace()` helper that creates a temp dir with 2 linked notes:

1. `test_export_json_structure` — verifies JSON has `nodes` and `edges` arrays with correct fields
2. `test_export_json_round_trip` — verifies all workspace note paths appear in exported JSON
3. `test_export_dot_valid_syntax` — verifies DOT starts with `digraph brainmap {`, ends with `}`, contains labels and `->` edges
4. `test_export_graphml_valid_xml` — verifies GraphML has XML declaration, namespace, node/edge elements with attributes
5. `test_export_dot_escapes_quotes` — verifies quotes in titles are escaped as `\"` in DOT output
6. `test_export_graphml_escapes_ampersand` — verifies `&` in titles is escaped to `&amp;` in GraphML output

Total: 89 tests in brainmap-core (18 new), all passing.

---

