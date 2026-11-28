# 2026-04-05 — Subagent Transcript: general-purpose

**Date:** 2026-04-05 20:32:02
**Agent:** general-purpose
**Agent ID:** a0527af9d18e0cc00
**Parent Session:** 95dc15de-6e90-441f-b67f-ad8d361762e3

---

## User

You are implementing Phase 1a+1c of a test improvement plan for BrainMap. Your job is to make existing Rust tests resilient to non-behavioral changes. NO new test files — only rewrite existing tests.

## Context

BrainMap is a knowledge graph tool. Crates: `crates/core`, `crates/cli`, `crates/mcp`, `crates/app/src-tauri`.

## What to change

### 1. `crates/core/tests/seed_dataset.rs`
**Problem**: Uses `LazyLock<Mutex<Workspace>>` shared across all tests — ordering-dependent, not isolated.
**Fix**: 
- Keep the shared `SEED_WORKSPACE` for READ-ONLY tests that just inspect the seed (these are actually safe since they never mutate).
- BUT: change the assertions from exact values to structural/threshold assertions where they're currently fragile. For example:
  - `test_seed_all_note_types_present`: Keep as-is (checking presence is behavioral).
  - `test_seed_workspace_opens`: Keep `>= 30` threshold (already good).
  - All tests here are actually read-only and use `>=` thresholds or `.contains()` checks. These are OK as-is.
- **The real issue**: The shared `LazyLock` pattern is fine for these read-only tests. Don't change the architecture here — it's actually correct for this use case.

### 2. `crates/core/src/parser.rs` (test module, starts around line 98)
**Problem**: Exact-value assertions on tags and body strings.
**Fix**:
- `test_parse_minimal_concept`: Change `assert_eq!(tags, vec!["causality", "philosophy"])` to check `tags.len() == 2 && tags.contains(&"causality".to_string()) && tags.contains(&"philosophy".to_string())`. This decouples from ordering.
- Keep `assert_eq!(note.frontmatter.title, "Causality")` — title is a single value, exact match is correct here.
- Keep the body assertion — it's testing the parser actually extracts body correctly, that's behavioral.
- Keep `test_parse_with_links` as-is — checking specific link targets is behavioral (the parser must resolve these correctly).
- Keep `test_extract_inline_links` as-is — it tests link resolution logic, not format.
- Keep `test_round_trip_preserves_extra_fields` as-is — it's already using structural assertions (`.contains_key()`).

### 3. `crates/mcp/tests/tool_tests.rs` — THE MAIN WORK
**Problem**: Most tests only check `result["success"] == true` or assert one field. They don't verify response structure.
**Fix for each test**:

For `test_node_get` (line 56): After checking success, also verify:
- `result["data"]["frontmatter"]` is an object
- `result["data"]["frontmatter"]` has keys: "title", "type", "tags", "created", "modified"
- `result["data"]["body"]` is a string

For `test_node_list` (line 76): Also verify:
- `result["data"]["nodes"]` is an array
- Each node in the array has "path" and "title" keys

For `test_search` (line 136): Also verify:
- `result["data"]["results"]` is an array
- Each result has "path" and "score" keys (or whatever the actual field names are — read the MCP tool source to find out)

For `test_find_path` (line 148): Also verify:
- `result["data"]["path"]` is an array (the actual path)

For `test_neighbors` (line 162): Also verify:
- Each node in `result["data"]["nodes"]` has "path" key

For `test_status` (line 190): Also verify:
- `result["data"]` has "edge_count" key
- `result["data"]` has "node_count" as a number

For `test_validate` (line 200): Also verify:
- Each issue in the array has "message" and "severity" keys

For `test_stats` (line 210): Also verify:
- `result["data"]` has "nodes_by_type" as an object

For `test_export_json` (line 220): Parse the content string as JSON and verify it has "nodes" and "edges" arrays.

For `test_export_dot` (line 230): Verify the content starts with "digraph" (already does, but also check it contains at least one `->` edge declaration).

For `test_config_get` (line 240): Also verify:
- `result["data"]` has "edge_types" array

**IMPORTANT**: Before adding assertions about response fields, READ the actual MCP tool implementations to verify the field names. The tool source is in `crates/mcp/src/tools/` — check files like `node.rs`, `graph.rs`, `link.rs`, `workspace.rs`, `search.rs` etc. to find the exact response field names. Also check `crates/core/src/workspace.rs` for the actual data structures returned.

### 4. `crates/mcp/tests/resource_tests.rs`
These tests are actually already decent (they parse JSON, check structure). Only small improvements:
- `test_list_resources_includes_all_notes`: Change the magic number `>= 32` to `>= 30 + 2` with a comment ("30+ notes + graph + config resources"). The intent is clearer.

## Rules
- Run `export PATH="$HOME/.cargo/bin:$PATH" && cargo test -p brainmap-core && cargo test -p brainmap-mcp` after changes to verify everything passes.
- Do NOT add new test functions — only modify existing ones.
- Do NOT change test names.
- Keep tests readable — don't over-assert. Each new assertion should verify something meaningful about the response contract.
- Read MCP tool source files before asserting field names — get them right.

---

## Assistant



I'll start by reading the files I need to modify and the MCP tool sources to understand the exact field names.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/parser.rs","offset":98,"limit":100}`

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

Now let me read the MCP tool source files to verify field names.

---

## Assistant

### Tool Calls

- **Glob**: `{"pattern":"crates/mcp/src/tools/*.rs","path":"/Users/bsmonteiro/Desktop/Personal/brainmap"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/mcp/src/tools/node.rs"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/mcp/src/tools/graph.rs"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/mcp/src/tools/workspace.rs"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/mcp/src/tools/search.rs"}`

---

## Assistant

Now I need to check what fields the search results and stats return. Let me check the relevant core types.

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"pub struct SearchResult|pub struct Stats|struct Subgraph|pub fn neighbors","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src","output_mode":"content","-A":10}`

---

## Assistant

Now I need to check the workspace stats method to see what `ws.stats()` returns (used by the `stats` tool which does `BrainMapMcp::ok_json(&s)`).

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"pub fn stats\\b\"","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/workspace.rs","output_mode":"content","-A":5}`

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"fn stats","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src","output_mode":"content","-A":5}`

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"pub struct WorkspaceStats\"","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/workspace.rs","output_mode":"content","-A":10}`

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"struct WorkspaceStats","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src","output_mode":"content","-A":10}`

---

## Assistant

Now I also need to check what `read_note` returns (for `node_get`) and what `NodeData` looks like.

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"pub struct NodeData","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src","output_mode":"content","-A":8}`

---

## Assistant

Now I need to check what `read_note` returns - it's likely a `Note` struct.

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"fn read_note","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/workspace.rs","output_mode":"content","-A":5}`

---

## Assistant

Good. `node_get` returns a `Note` which gets serialized. Let me check what `Note` looks like.

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"pub struct Note ","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/model.rs","output_mode":"content","-A":10}`

---

## Assistant

Now I have all the information. Let me also check `Frontmatter`:

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"pub struct Frontmatter","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/model.rs","output_mode":"content","-A":20}`

---

## Assistant

Now I have all the field names. Let me make the edits.

**1. Parser test - decouple tag ordering:**

---

## Assistant

### Tool Calls

- **Edit**: `{"replace_all":false,"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/parser.rs","old_string":"        assert_eq!(note.frontmatter.tags, vec![\"causality\", \"philosophy\"]);",`

---

## Assistant

**2. Resource test - clarify magic number:**

---

## Assistant

### Tool Calls

- **Edit**: `{"replace_all":false,"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/mcp/tests/resource_tests.rs","old_string":"    // graph + config + all notes (seed has ~34 notes)\n    assert!(\n  `

---

## Assistant

**3. MCP tool tests - add structural assertions:**

---

## Assistant

### Tool Calls

- **Edit**: `{"replace_all":false,"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/mcp/tests/tool_tests.rs","old_string":"    let result = call(&mcp, \"node_get\", serde_json::json!({\"path\": \"Con`

---

## Assistant

### Tool Calls

- **Edit**: `{"replace_all":false,"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/mcp/tests/tool_tests.rs","old_string":"    let result = call(&mcp, \"node_list\", serde_json::json!({}));\n    asse`

---

## Assistant

### Tool Calls

- **Edit**: `{"replace_all":false,"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/mcp/tests/tool_tests.rs","old_string":"    let result = call(&mcp, \"search\", serde_json::json!({\"query\": \"caus`

---

## Assistant

### Tool Calls

- **Edit**: `{"replace_all":false,"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/mcp/tests/tool_tests.rs","old_string":"    let result = call(&mcp, \"find_path\", serde_json::json!({\n        \"so`

---

## Assistant

### Tool Calls

- **Edit**: `{"replace_all":false,"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/mcp/tests/tool_tests.rs","old_string":"    let result = call(&mcp, \"neighbors\", serde_json::json!({\n        \"pa`

---

## Assistant

### Tool Calls

- **Edit**: `{"replace_all":false,"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/mcp/tests/tool_tests.rs","old_string":"    let result = call(&mcp, \"status\", serde_json::json!({}));\n    assert_`

---

## Assistant

### Tool Calls

- **Edit**: `{"replace_all":false,"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/mcp/tests/tool_tests.rs","old_string":"    let result = call(&mcp, \"validate\", serde_json::json!({}));\n    asser`

---

## Assistant

### Tool Calls

- **Edit**: `{"replace_all":false,"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/mcp/tests/tool_tests.rs","old_string":"    let result = call(&mcp, \"stats\", serde_json::json!({}));\n    assert_e`

---

## Assistant

### Tool Calls

- **Edit**: `{"replace_all":false,"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/mcp/tests/tool_tests.rs","old_string":"    let result = call(&mcp, \"export\", serde_json::json!({\"format\": \"jso`

---

## Assistant

### Tool Calls

- **Edit**: `{"replace_all":false,"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/mcp/tests/tool_tests.rs","old_string":"    let result = call(&mcp, \"export\", serde_json::json!({\"format\": \"dot`

---

## Assistant

### Tool Calls

- **Edit**: `{"replace_all":false,"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/mcp/tests/tool_tests.rs","old_string":"    let result = call(&mcp, \"config_get\", serde_json::json!({}));\n    ass`

---

## Assistant

Now run the tests to verify everything passes.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"export PATH=\"$HOME/.cargo/bin:$PATH\" && cargo test -p brainmap-core 2>&1","description":"Run brainmap-core tests","timeout":120000}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"export PATH=\"$HOME/.cargo/bin:$PATH\" && cargo test -p brainmap-mcp 2>&1","description":"Run brainmap-mcp tests","timeout":120000}`

---

## Assistant

All 108 tests pass (71 core + 37 MCP). Here's what was done:

**Changes made:**

1. **`crates/core/src/parser.rs`** - `test_parse_minimal_concept`: Changed tag assertion from exact `vec!["causality", "philosophy"]` to order-independent checks (`tags.len() == 2` + `contains` for each).

2. **`crates/mcp/tests/tool_tests.rs`** - Added structural assertions to 11 tests:
   - `test_node_get`: Verifies frontmatter is an object with `title`, `type`, `created`, `modified` keys; body is a string.
   - `test_node_list`: Verifies `nodes` is a non-empty array where each element has `path` and `title`.
   - `test_search`: Verifies `results` is an array where each element has `path` and `rank`.
   - `test_find_path`: Verifies `path` is a non-empty array where each hop has `source`, `target`, `rel`.
   - `test_neighbors`: Verifies each node has `path`.
   - `test_status`: Verifies `edge_count` and `node_count` are present as numbers.
   - `test_validate`: Verifies each issue has `severity` and `message`.
   - `test_stats`: Verifies `nodes_by_type` is an object.
   - `test_export_json`: Parses content string as JSON, verifies `nodes` and `edges` arrays exist.
   - `test_export_dot`: Verifies content contains `->` edge declaration (in addition to existing `digraph` check).
   - `test_config_get`: Verifies `edge_types` array is present.

3. **`crates/mcp/tests/resource_tests.rs`** - `test_list_resources_includes_all_notes`: Changed `>= 32` to `>= 30 + 2` with a comment clarifying the intent (30+ notes + graph + config resources).

---

