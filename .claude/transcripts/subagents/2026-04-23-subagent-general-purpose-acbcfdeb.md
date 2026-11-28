# 2026-04-23 — Subagent Transcript: general-purpose

**Date:** 2026-04-23 15:30:39
**Agent:** general-purpose
**Agent ID:** acbcfdeb72081f957
**Parent Session:** 0f26162b-62a0-494b-84e4-6f23d9b00627

---

## User

You are acting as the plan-reviewer agent for BrainMap. Apply the review criteria from `.claude/agents/plan-reviewer.md` verbatim — read it before reviewing.

## Context

User has 2.7 MB CSV files that freeze the app when opened. Prior fix routed non-markdown plain files through `MarkdownEditor raw={true}` and skipped MarkdownPreview, which prevents the freeze but gives only a text dump. User now wants an IntelliJ-style dedicated CSV viewer: default Text view (instant), opt-in Data view with PapaParse + virtualized table (sort, filter, sticky header).

## Plan to review

`.claude/reviews/plans/csv-viewer.md`. Read it in full before reviewing.

## Your focus

Architecture, scope, and data-model. The parallel reviewer is handling edge cases + testing + performance — do NOT duplicate.

Specifically check:
- Does adding a `"csv"` tab kind match the existing custom-file-type pattern documented in `docs/extension-guides/add-file-type-editor.md`? Read that guide and compare step-by-step.
- Are all the wiring sites enumerated (tabStore kind unions, FileTreePanel routing, tabActions, TabBar, EditorPanel, fileTreeIcons)? Check via grep that no site is missed.
- Is `CsvViewer` doing too much inside one component (fetch + parse + virtualize + sort + filter + resize)? Would splitting (e.g. a `CsvDataTable` sub-component) be cleaner or is that premature?
- Is the size-limit interaction sensible? The plan keeps the 5 MB `PLAIN_FILE_TOO_LARGE` cap. For CSV viewer, is a stricter or looser cap warranted? Would streaming-parse make more sense?
- Choice of deps: is `@tanstack/react-virtual` the right pick over `react-window`? Is PapaParse the right pick over lighter alternatives (e.g. `d3-dsv`)?
- Scope creep check: are sort/filter/resize all needed in the first pass, or should any be deferred?

## Write-up

Findings to `.claude/reviews/plans/csv-viewer-review-1.md` using the agent-definition's output format (Category, Severity, Finding, Recommendation). Skip categories with no findings. No praise padding.

Return a 2-3 line summary of the most important findings.

---

## Assistant

I'll read the plan-reviewer agent definition, the plan itself, and the relevant extension guide to perform this review.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/agents/plan-reviewer.md"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/reviews/plans/csv-viewer.md"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/docs/extension-guides/add-file-type-editor.md"}`

---

## Assistant

Now let me verify the wiring sites claimed in the plan by checking the current state of the codebase.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"cd /Users/bsmonteiro/Desktop/Personal/brainmap && grep -rn \"\\\"pdf\\\"\\|\\\"excalidraw\\\"\\|\\\"canvas\\\"\\|\\\"image\\\"\\|\\\"video\\\"\" crates/app/src/ --include=\"*.ts\" --includ`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"cd /Users/bsmonteiro/Desktop/Personal/brainmap && ls crates/app/src/components/Editor/ crates/app/src/components/Layout/ 2>&1 | head -50","description":"List editor and layout components"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"cd /Users/bsmonteiro/Desktop/Personal/brainmap && grep -rn \"\\\"pdf\\\"\\|\\\"excalidraw\\\"\\|\\\"canvas\\\"\\|\\\"image\\\"\\|\\\"video\\\"\" crates/app/src/ --include=\"*.ts\" --includ`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/TabBar.tsx","offset":220,"limit":60}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"cd /Users/bsmonteiro/Desktop/Personal/brainmap && grep -rn \"fileTreeIcons\\|FILE_EXT_ICONS\\|\\.csv\\|\\.tsv\" crates/app/src/ --include=\"*.ts\" --include=\"*.tsx\" | grep -v \"\\.test\\`

---

## Assistant

Task tracking is fine, I'll proceed with review. Let me verify a few more specific wiring points.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Layout/fileTreeIcons.tsx","offset":1,"limit":140}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/EditorPanel.tsx","offset":60,"limit":120}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/App.tsx","offset":120,"limit":115}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Layout/FileTreePanel.tsx","offset":795,"limit":60}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"cd /Users/bsmonteiro/Desktop/Personal/brainmap && grep -rn \"MAX_PLAIN_FILE_SIZE\\|PLAIN_FILE_TOO_LARGE\\|isPlainFileTooLargeError\" crates/app/src/ --include=\"*.ts\" --include=\"*.tsx\" `

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"cd /Users/bsmonteiro/Desktop/Personal/brainmap && grep -n \"MAX_PLAIN_FILE_SIZE_BYTES\\|5 \\* 1024 \\* 1024\\|5_000_000\" crates/app/src-tauri/src/handlers.rs | head -10","description":"Fi`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"cd /Users/bsmonteiro/Desktop/Personal/brainmap && grep -rn \"csv\\|tsv\" crates/app/src-tauri/src/ --include=\"*.rs\" | head -20","description":"Check backend for any csv/tsv handling"}`

---

## Assistant

I have what I need. Now let me check one more thing — whether the plan's "`.csv` already present" claim for fileTreeIcons is accurate (it is — line 84) and verify the workspaceStore file-watcher.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/stores/workspaceStore.ts","offset":280,"limit":30}`

---

## Assistant

I have enough context. Writing the review now.

---

## Assistant

### Tool Calls

- **Write**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/reviews/plans/csv-viewer-review-1.md","content":"# CSV Viewer Plan Review (Architecture / Scope / Data-Model Focus)\n\nReviewer focus:`

---

## Assistant

Review written to `.claude/reviews/plans/csv-viewer-review-1.md`.

Top findings (should-fix):

1. **5 MB cap defeats the purpose.** CSV is exactly the file type where 5–50 MB is normal; keeping the generic plain-file cap means shipping a data-view that only works on files a markdown editor could already open. Raise the cap per-extension (simplest) or commit to streaming from day one.

2. **Multiple wiring sites missed.** Plan omits `App.tsx` Cmd+W close branch (line 191) and Cmd+S dispatch (line 225); `TabBar.tsx` className builder / title-strip / extension-badge sites (235/248/249–252); `canvasNodes.tsx` file-node open switch (511–527); and `workspaceStore.ts` file-watcher reload-key bump (292).

3. **Text view architecture is incoherent.** Plan routes Text view through `MarkdownEditor raw={true}`, but CsvViewer is a custom tab kind with no `activePlainFile` — MarkdownEditor has no source to render. Needs a plain `<pre>` or a bare CodeMirror, not MarkdownEditor.

4. **Scope creep.** Column resize contradicts itself ("overkill for first pass" but also "let the user drag"); defer it. CsvViewer does too much — split into shell + `CsvDataTable` + pure `csvTableState.ts` (matches canvasTranslation pattern).

5. **Worker-mode Tauri risk discovered too late.** Pre-step smoke test needed before wiring; fallback plan for main-thread parse should be decided up front, not mid-implementation.

---

