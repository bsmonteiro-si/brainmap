# 2026-04-12 — Subagent Transcript: Explore

**Date:** 2026-04-12 10:03:57
**Agent:** Explore
**Agent ID:** a64eab5437b2763cb
**Parent Session:** c76db365-ad66-4308-9eee-05733acfae4f

---

## User

Find all documentation and scripts related to running isolated instances of the BrainMap app for testing via tauri-mcp. Search for:

1. `scripts/e2e-app.sh` - read it fully
2. Any docs about tauri-mcp testing in `docs/`, `tests/e2e/`, `.claude/`
3. Search for "tauri-mcp" or "isolated" or "mcp-isolated" across the project
4. Check `tests/e2e/README.md`
5. Check `.claude/settings.json` or any MCP server config for tauri-mcp
6. Look for any `.mcp.json` or MCP configuration files at the project root or in `.claude/`

I need to understand how to start an isolated app instance and interact with it via MCP tools.

---

## Assistant

I'll help you find all documentation and scripts related to running isolated instances of the BrainMap app for testing via tauri-mcp. Let me search systematically.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap -type f -name \"*.sh\" | grep -E \"(e2e|test)\" | head -20"}`

---

## Assistant

Let me read the e2e-app.sh script and check for other relevant files:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/scripts/e2e-app.sh"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap -type f \\( -name \"*.md\" -o -name \".mcp.json\" -o -name \"settings.json\" \\) | grep -E \"(docs|tests|\\.claude)\" | head -30"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -r \"tauri-mcp\\|mcp-isolated\\|isolated.*test\" /Users/bsmonteiro/Desktop/Personal/brainmap --include=\"*.md\" --include=\"*.json\" --include=\"*.sh\" 2>/dev/null | head -30"}`

---

## Assistant

Excellent! Now let me check the key files referenced:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.mcp.json"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/README.md"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap/.claude -type f -name \"*.md\" | grep -E \"(playbook|tauri|testing|e2e)\" | sort"}`

---

## Assistant

Now let me check the playbooks and key documentation files:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/playbooks/tauri-mcp/README.md"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/playbooks/tauri-mcp/00-principles.md"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/playbooks/tauri-mcp/01-basics.md","limit":100}`

---

## Assistant

Let me check for E2E test setup and skills documentation:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/skills/e2e-test/SKILL.md","limit":150}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e -type f -name \"*.ts\" | head -10"}`

---

## Assistant

Let me check the E2E test infrastructure files more specifically:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e -maxdepth 1 -type f \\( -name \"*.ts\" -o -name \"*.js\" \\) | sort"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/setup.ts","limit":120}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/client.ts","limit":100}`

---

## Assistant

Let me check more of the client and also look for the isolated-test skill:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap/.claude/skills -type d -name \"*isolated*\" -o -name \"*e2e*\""}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -r \"isolated\" /Users/bsmonteiro/Desktop/Personal/brainmap/docs/extension-guides --include=\"*.md\" | head -10"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/docs/extension-guides/add-e2e-test.md","limit":150}`

---

## Assistant

Perfect! Now let me check the isolated-test skill:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/skills/isolated-test/SKILL.md"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/skills/tauri-mcp-navigate/SKILL.md","limit":100}`

---

## Assistant

Perfect! Let me create a comprehensive summary of all the documentation and scripts I found:

## Summary: BrainMap Isolated App Instance Testing Documentation

I've found a complete testing infrastructure for running isolated BrainMap app instances via tauri-mcp. Here's the full breakdown:

### 1. **Main Launch Script**
**File**: `/Users/bsmonteiro/Desktop/Personal/brainmap/scripts/e2e-app.sh`

This is the core script for launching isolated app instances. Usage:
- `./scripts/e2e-app.sh start [optional-workspace-path]` — launches on port 1520 with MCP socket at `/tmp/brainmap-mcp-isolated.sock`
- `./scripts/e2e-app.sh stop` — kills the instance and cleans up
- `./scripts/e2e-app.sh status` — checks if running

Key features:
- Creates temp workspace from `/seed/` directory if no workspace provided
- Separate Vite port (1520) and HMR port (1521) from dev instance (1420/1421)
- Logs to `tests/e2e/logs/isolated-app.log` (Cargo/Vite) and `tests/e2e/logs/app/` (app logs)
- Waits up to 180s for MCP socket to appear before returning
- Graceful shutdown with process group kill

### 2. **MCP Configuration**
**File**: `/Users/bsmonteiro/Desktop/Personal/brainmap/.mcp.json`

Defines two MCP servers:
- `tauri-mcp` — for dev instance on `/tmp/brainmap-mcp.sock`
- `tauri-mcp-isolated` — for isolated instance on `/tmp/brainmap-mcp-isolated.sock`

Both use the tauri-plugin-mcp Node.js server at `/tmp/tauri-plugin-mcp/mcp-server-ts/build/index.js`

### 3. **E2E Test Infrastructure**
**Files in** `/Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/`:

| File | Purpose |
|------|---------|
| `setup.ts` | Vitest globalSetup — spawns app, copies seed workspace, waits for socket, opens workspace, tears down |
| `client.ts` | E2EClient class — Unix socket client with newline-delimited JSON protocol |
| `connect.ts` | Shared client connector for test files |
| `helpers.ts` | Reusable DOM interaction patterns (clickFolder, getVisibleTreeItems, etc.) |
| `vitest.config.ts` | 60s test timeout, 120s hook timeout |
| `README.md` | Architecture and gotchas documentation |

#### Socket Protocol (newline-delimited JSON):
```
Request:  {"command":"execute_js","payload":{"code":"...","window_label":"main"},"id":"unique-id"}\n
Response: {"success":true,"data":{"result":"...","type":"string"},"error":null,"id":"unique-id"}\n
```

Available commands: `execute_js`, `take_screenshot`, `wait_for`, `get_page_state`, `get_app_info`, `get_dom`, `get_page_map`, `click`, `type_text`

#### Isolation Strategy:
- Dev instance: port 1420, HMR 1421, socket `/tmp/brainmap-mcp.sock`, user's workspace
- E2E instance: port 1520, HMR 1521, socket `/tmp/brainmap-mcp-test-<pid>.sock`, fresh copy of `seed/`

### 4. **Skills/Automation Tools**
Located in `.claude/skills/`:

#### **`isolated-test/SKILL.md`** — Quick isolated app testing
- Step 1: `./scripts/e2e-app.sh start`
- Step 2: Open workspace via `executeJs` with `openFolderAsSegment()`
- Step 3: Navigate and test using playbook patterns
- Step 4: Check logs in `tests/e2e/logs/app/`
- Step 5: `./scripts/e2e-app.sh stop`

#### **`e2e-test/SKILL.md`** — Write deterministic E2E tests
- Design test cases with specific assertions
- Write spec files in `tests/e2e/<area>.spec.ts`
- Use helpers from `tests/e2e/helpers.ts`
- Run with `cd tests/e2e && npx vitest run`
- Critical constraint: tests must verify the exact failure mode, not just "it works"

#### **`tauri-mcp-navigate/SKILL.md`** — Visual testing navigation
- Load tools: `ToolSearch(query="select:mcp__tauri-mcp__take_screenshot")`
- Read playbooks in `.claude/playbooks/tauri-mcp/` for interaction patterns

### 5. **Tauri MCP Playbooks**
**Location**: `.claude/playbooks/tauri-mcp/`

| File | Covers |
|------|--------|
| `00-principles.md` | **READ FIRST** — rules, common mistakes, diagnosis workflow |
| `01-basics.md` | Screenshot, sidebar nav, view state dump |
| `02-file-tree.md` | Expand, open, list, toolbar, context menus, rename |
| `03-tabs.md` | Switch, close, new tab, list open tabs |
| `04-editor.md` | Toolbar buttons, view modes, read/write content |
| `05-canvas.md` | Pan, zoom, nodes, toolbar, context menus, add/delete |
| `06-dialogs.md` | Fill React inputs, submit, cancel, confirm delete |
| `07-search.md` | Search, filter by type, click results |
| `08-helpers.md` | setNativeValue, dump all elements, dismiss menus |

**Critical Rules** (from `00-principles.md`):
1. Always use `execute_js` for clicking (not native click — Retina 2x scaling issues)
2. Never use synthetic PointerEvent/WheelEvent for React Flow (use d3-zoom)
3. Never modify `.textContent`/`.innerHTML` on React elements (crashes app)
4. Take screenshots after every action
5. Read source code FIRST, use MCP for verification, not discovery
6. Never test against corrupted state — reset files between tests
7. Minimize MCP roundtrips (batch commands)

### 6. **Test Examples**
**Location**: `/Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/`

Reference implementations:
- `file-tree.spec.ts` — Expand/collapse folders, visibility assertions
- `canvas-fullscreen.spec.ts` — Fullscreen toggle, zoom, content preservation
- `canvas-undo-scope.spec.ts` — Keyboard event scoping, undo/redo isolation

### 7. **Documentation**
**Key docs**:
- `tests/e2e/README.md` — Architecture, socket protocol, gotchas, logs
- `docs/extension-guides/add-e2e-test.md` — Step-by-step checklist for writing E2E tests
- `.claude/research/visual-testing-pipeline.md` — Full pipeline design

### **Quick Start to Launch and Test**

```bash
# 1. Launch isolated instance
./scripts/e2e-app.sh start

# 2. Use tauri-mcp-isolated tools to interact
# (Load via ToolSearch or use the isolated-test skill)

# 3. Check logs
grep "error\|warn" tests/e2e/logs/app/brainmap.log.$(date +%Y-%m-%d) | tail -20

# 4. Tear down
./scripts/e2e-app.sh stop
```

All paths are absolute and documented. The infrastructure is complete with no manual socket setup needed — the script handles everything.

---

