# 2026-04-23 — Subagent Transcript: general-purpose

**Date:** 2026-04-23 15:00:43
**Agent:** general-purpose
**Agent ID:** a1876b16cb9081b42
**Parent Session:** 0f26162b-62a0-494b-84e4-6f23d9b00627

---

## User

You are acting as the code-reviewer agent for BrainMap. Apply the review criteria from `.claude/agents/code-reviewer.md` verbatim. Read that file first before reviewing.

## User Request

"Csv files seem to not be able to render... The app becomes unresponsive, and no logs are displayed." Reproduction: 17 MB CSV file.

## Context

The plan is at `.claude/reviews/plans/plain-file-size-limit.md`. Read it only to understand the intent. Do NOT assume the implementation matches the plan — your job is to review what was actually written.

Prior plan reviews flagged several blocker-severity concerns about `plainFileError` state leaking across tab-switch paths (see `.claude/reviews/plans/plain-file-size-limit-review-2.md` finding #3). Verify independently whether those have actually been fixed.

## Files to review (frontend portion)

Run `git diff` (and `git status`) from the repo root to see what's new / modified. The relevant files are:

- `crates/app/src/api/errors.ts` (new) — tag constant + helpers.
- `crates/app/src/stores/editorStore.ts` (modified) — new `plainFileError` state, shared `handlePlainFileReadError` helper, and updates to all `api.readPlainFile` call sites.
- `crates/app/src/stores/editorStore.test.ts` (modified) — new `describe("plain file size errors", ...)` block.
- `crates/app/src/components/Editor/PlainFileErrorPlaceholder.tsx` (new).
- `crates/app/src/components/Editor/PlainFileErrorPlaceholder.test.tsx` (new).
- `crates/app/src/components/Editor/EditorPanel.tsx` (modified) — placeholder mount path.
- `crates/app/src/App.css` (modified) — small style additions for `.editor-plain-error`.

## What to focus on

- Does `plainFileError` actually get cleared on EVERY tab-switch or workspace-close path? Verify all six paths from plan review 2: `openUntitledTab`, `activateUntitledTab`, `clearForCustomTab`, `clear`, existing-tab branches of `openNote` and `openPlainFile`, and new-tab branches via `CLEAN_EDITOR_STATE`. Actually grep/read the code; don't take the summary at face value.
- Are all `api.readPlainFile` call sites routed through `handlePlainFileReadError` (or an equivalent explicit check)? Enumerate them (there are at least 6 per the plan) and verify each.
- The existing-tab branch of `openPlainFile` has a reject path that nulls `activePlainFile` — make sure this doesn't accidentally clobber a small valid file because of an unrelated error.
- Is the `PLAIN_FILE_TOO_LARGE_TAG` constant truly a single source of truth on the frontend, or is the string literal duplicated anywhere?
- Does the `EditorPanel` guard `if (plainFileError && !activeNote && !activePlainFile && activeTabId)` come in the right order relative to the other `if (activeTab?.kind === "pdf" | "excalidraw" | ...)` branches? Could a custom tab clobber the error display, or could the error display clobber a custom tab?
- Tests: meaningful behavior coverage vs mere interaction checks? Do they cover the error-clear-on-subsequent-open path? The regression guard test for CLEAN_EDITOR_STATE — is it actually effective?
- Does the placeholder expose path info that could leak outside the window (no security issue here since it's local, but worth noting if anything is fishy)?
- CSS: does `.editor-body.editor-plain-error` conflict with existing `.editor-body` rules? Verify by reading the existing styles.

## Constraints

- Check findings via grep/read, do not speculate.
- Write your review to `.claude/reviews/code/plain-file-size-limit-review-2.md` using the output format from the agent definition: File, Severity (bug / should-fix / suggestion), Finding, Fix.
- Do not pad with praise. Skip categories with no findings.

Return a 2-3 line summary of the most important findings so I know whether to block on them.

---

## Assistant

I'll start by reading the agent definition and the relevant files.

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

- **Bash**: `{"command":"git status","description":"Check current git status"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/reviews/plans/plain-file-size-limit-review-2.md"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/api/errors.ts"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/stores/editorStore.ts"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/PlainFileErrorPlaceholder.tsx"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/PlainFileErrorPlaceholder.test.tsx"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/EditorPanel.tsx"}`

---

## Assistant

Now let me read the editorStore tests and the CSS changes.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/stores/editorStore.test.ts"}`

---

## Assistant

Now let me check the CSS additions.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"git diff crates/app/src/App.css","description":"Show CSS diff"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"\\.editor-body\\b\\|\\.editor-body$\\|\\.editor-body\\.\" crates/app/src/App.css | head -40","description":"Find existing .editor-body CSS rules"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/App.css","offset":1285,"limit":45}`

---

## Assistant

Now let me check specific call sites of `api.readPlainFile` to verify the enumeration.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"api\\.readPlainFile\\|readPlainFile\" crates/app/src/stores/editorStore.ts","description":"Enumerate all readPlainFile call sites"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -rn \"readPlainFile\\b\" crates/app/src/ --include=\"*.ts\" --include=\"*.tsx\" | grep -v test | grep -v \".d.ts\"","description":"Find all readPlainFile usages across frontend"}`

---

## Assistant

Let me examine the call sites, especially lines 636, 671 (markExternalChange active note raw mode path and resolveConflict active note raw path) to verify those paths.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/stores/editorStore.ts","offset":625,"limit":70}`

---

## Assistant

Let me check the PLAIN_FILE_TOO_LARGE string literal duplication and the EditorPanel guard ordering more carefully.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -rn \"PLAIN_FILE_TOO_LARGE\" crates/app/src/ --include=\"*.ts\" --include=\"*.tsx\"","description":"Search for PLAIN_FILE_TOO_LARGE string literal duplication"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -rn \"PLAIN_FILE_TOO_LARGE\" crates/app/src-tauri/src/","description":"Verify backend constant"}`

---

## Assistant

The `PLAIN_FILE_TOO_LARGE` literal in test file is acceptable (it's an input mimicking backend). Now let me check how `clear` is invoked (e.g., is there a `closeWorkspace` action that resets editor state differently?) and verify `beforeEach` in tests.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -rn \"editorStore.*clear\\|useEditorStore.*clear\\|editorState.clear\\(\\)\\|state\\.clear\\(\\)\" crates/app/src/ --include=\"*.ts\" --include=\"*.tsx\" | grep -v test | head -20","d`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"tabStore\\.\\|useTabStore\" crates/app/src/stores/editorStore.ts | head -20","description":"Look at tabStore usage"}`

---

## Assistant

Now let me verify that the test beforeEach doesn't reset `activePlainFile` — which could cause state leakage between tests.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/stores/editorStore.test.ts","offset":54,"limit":20}`

---

## Assistant

I notice: `beforeEach` does NOT reset `activePlainFile` or `plainFileError`. This could leak state between tests, but since newer tests explicitly set state, let's check if it matters. It could be a minor issue — mainly for the 616 test which sequences `openPlainFile` calls.

Let me also check the `openPlainFile` new-tab reject branch to understand something carefully — when the 17 MB CSV errors, does the editor panel actually switch to the placeholder? What does `activeTabId` look like in that case?

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/stores/editorStore.ts","offset":290,"limit":25}`

---

## Assistant

Let me check how `tabStore.openTab` sets activeTabId — is activeTabId set to the path automatically when opening?

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"openTab\\|activeTabId\" crates/app/src/stores/tabStore.ts | head -40","description":"Look at tabStore openTab behavior"}`

---

## Assistant

Good — `openTab` sets `activeTabId` to the path. The new-tab oversize path opens a tab, sets `activeTabId = path`, and the error state is set. The placeholder guard check should work.

Now let me check the EditorPanel guard ordering more carefully — specifically, if the error is set and there's also a custom-tab kind, what wins?

The EditorPanel has this ordering:
1. pdf / excalidraw / canvas / image / video checks based on `activeTab.kind`
2. `isLoading` check 
3. `plainFileError` check (only if `!activeNote && !activePlainFile && activeTabId`)
4. Plain file view
5. Untitled
6. etc.

`openPlainFile` opens a tab with kind `"plain-file"`, so the custom-tab branches wouldn't trigger. Good. But what happens if user switches from an error-state plain-file tab to a PDF tab? PDF is a custom tab, so it goes through `clearForCustomTab()` before mounting, and `clearForCustomTab` clears `plainFileError`. Good.

Now let me verify that `activeTabId` in the `EditorPanel` placeholder guard is reliable. If `openPlainFile` succeeds in opening the tab (step in `catch` branch at line 304), `activeTabId` will indeed be the path.

However, I see a subtle concern: the placeholder guard condition is `if (plainFileError && !activeNote && !activePlainFile && activeTabId)`. But the new-tab branch does `set({ ...CLEAN_EDITOR_STATE, isLoading: true, ... })` which sets `activePlainFile: null` from CLEAN_EDITOR_STATE. This is fine. Then on reject, `activePlainFile` stays null and `plainFileError` gets set.

Let me check the existing-tab reject path at line 285-287. The existing-tab branch sets `isLoading: true` at line 260 but doesn't reset `activePlainFile` before the `await`. So during the fetch, the stale `activePlainFile` from before is still in state. If `readPlainFile` rejects with `PLAIN_FILE_TOO_LARGE`, `handlePlainFileReadError` nulls `activePlainFile`. Good. But what happens during the await itself if UI re-renders? It would render the old content briefly. Minor UX issue, not a correctness bug.

Now let me look at a potential bug with `openPlainFile` existing-tab branch at line 258 — the stale rawContent issue. Let me also check whether the existing-tab branch of `openPlainFile` is a correct reject path for `handlePlainFileReadError`:

In existing-tab branch (line 258-288), `isLoading: true`, try to readPlainFile. On reject, `handlePlainFileReadError(set, path, e)` runs. This sets:
- `activePlainFile: null`
- `plainFileError: <message>`
- `isLoading: false`

But: the existing-tab path is `tabStore.activateTab(path)` — so activeTabId becomes path. But `activeNote` could still be something (if user previously had that tab showing a note, no that's in the note branch). Hmm, actually the existing-tab branch of openPlainFile assumes it's a plain-file tab (the tab was opened as plain-file earlier). If the readPlainFile rejected during the existing-tab restore, `activePlainFile` was initially some value from prior state (the previous tab's view). Let me re-read...

Actually `activePlainFile` at time of the catch could still be from some other tab. When user clicks file A (active plain file), then clicks file B (same tab kind) which now exceeds the cap:
- snapshotToActiveTab captures state of A
- tabStore.activateTab(B)
- set({ isLoading: true }) — doesn't clear activePlainFile
- await readPlainFile(B) → rejects  
- handlePlainFileReadError sets activePlainFile: null, plainFileError set

So `activePlainFile` for A gets nulled. Good, that's what we want — we're on tab B now, showing the error. Correct.

What if user had `activeNote` from a Markdown tab and clicks a large plain-file tab (existing-tab branch)? Well, the existing-tab branch is specifically for plain-file tab IDs. This branch might run after snapshot, and then the catch nulls `activePlainFile` — fine. But the `activeNote` state isn't cleared! So we'd have `activeNote != null && plainFileError != null`, and the placeholder guard `!activeNote` would fail, so the regular note view would render.

Wait — let me re-check. The existing-tab branch at line 257-288:
```
const existingTab = tabStore.getTab(path);
if (existingTab) {
  tabStore.activateTab(path);
  set({ isLoading: true });
  try { ... } catch (e) { handlePlainFileReadError(set, path, e); }
  return;
}
```

Success path: `set({ activePlainFile: file, activeNote: null, ... })` — clears activeNote.
Failure path: `handlePlainFileReadError` nulls `activePlainFile` and `plainFileError`, but does NOT null `activeNote`.

This IS a bug: if the previous tab had a Markdown note open, switching to a large plain-file tab via existing-tab path will leave `activeNote` populated. The placeholder guard `!activeNote` will be false, and the UI will show the OLD note content with the error silently set in state. Not going to show the placeholder. This is a correctness bug on the existing-tab branch — `handlePlainFileReadError` does not null `activeNote`.

Let me verify more carefully what path this would be. The existing-tab branch triggers when `tabStore.getTab(path)` returns a tab — meaning the plain-file tab was previously opened. It shouldn't return a tab for a markdown note. But `activeNote` in state is the currently-displayed note from a different tab.

Actually the typical flow: user is on note tab M with activeNote set; clicks an existing plain-file tab P in the tab bar. `openPlainFile(P)` runs. `getTab(P)` returns the tab. Takes existing-tab branch. `tabStore.activateTab(P)`. `set({ isLoading: true })`. `await readPlainFile(P)` rejects → handler nulls `activePlainFile` (which was from some other earlier plain-file open, might already be null) and sets `plainFileError`. But `activeNote` from M is NOT cleared. So the placeholder guard `!activeNote && !activePlainFile && activeTabId` fails because `activeNote` is still M's note.

The guard fails, so we fall through. `activePlainFile` is null. `activeNote` is still M's note, so the render falls through to the markdown note branch at line 348, which renders the OLD note body while the error is silently held in state.

This is a `bug`. Let me confirm by reading the actual `handlePlainFileReadError`:

```ts
set({
  activePlainFile: null,
  plainFileError: extractPlainFileErrorMessage(error),
  isLoading: false,
});
```

It doesn't null `activeNote`. The existing-tab branch of `openPlainFile` expected to clear `activeNote` via the success set (line 266), but the reject path skips that. This is a real bug.

Let me also consider: could `activeNote` still validly contain that note if the user is switching tabs? Looking at the existing-tab success path at line 264-283 — it explicitly does `activeNote: null`. So the invariant is "when plain-file tab is active, activeNote is null". The reject path violates this invariant.

Same could be true in the new-tab branch: `set({ ...CLEAN_EDITOR_STATE, isLoading: true, ... })` at line 292 — `CLEAN_EDITOR_STATE` has `activeNote: null`, so new-tab path is safe.

Now let me check the `openNote` existing-tab branch at line 198 — the raw content re-fetch can reject with PLAIN_FILE_TOO_LARGE. What happens? Line 202-212 handles it properly (switches viewMode to edit, sets `plainFileError`). Note this IS the existing-tab branch of `openNote` that raw-mode re-fetches; the plan item "openNote existing-tab raw-mode re-fetch" maps here. Looks good.

Now let me verify the property that every `api.readPlainFile` call site is covered:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"api\\.readPlainFile\" crates/app/src/stores/editorStore.ts","description":"List all api.readPlainFile sites"}`

---

## Assistant

Enumerate:
- L198: openNote existing-tab raw re-fetch. Has explicit inline handling for PLAIN_FILE_TOO_LARGE (lines 202-211). ✓
- L263: openPlainFile existing-tab. catch → `handlePlainFileReadError`. ✓ (but as noted, does not null activeNote).
- L295: openPlainFile new-tab. catch → `handlePlainFileReadError`. ✓
- L392: refreshActiveNote plain-file. catch handles PLAIN_FILE_TOO_LARGE inline. ✓
- L636: markExternalChange activeNote raw re-fetch. catch at line 641 just logs — does NOT set plainFileError or switch view mode. This is a gap. If user is viewing a note in raw mode and the note (as a plain file read) exceeds the cap, this silently fails.
- L647: markExternalChange activePlainFile branch. Inline handler sets plainFileError. ✓
- L671: resolveConflict activeNote raw re-fetch. catch at line 680 is shared between both activeNote and activePlainFile branches. The shared catch branch does `set({ activePlainFile: null, plainFileError: ... })` — but if we're in the activeNote raw branch, `activePlainFile` is already null and we're losing the raw content. No explicit viewMode reset. The user is viewing activeNote in raw mode; on failure we null `activePlainFile` (which is already null and wrong target) and set `plainFileError`. But `activeNote` is still set, so the placeholder guard `!activeNote` fails. The error message gets stashed in state but never shown. This is a minor bug.
- L677: resolveConflict activePlainFile branch. Shared catch handles correctly. ✓
- L712: setViewMode(raw) plain file path for activeNote. catch at line 716 just logs, doesn't set plainFileError. If user switches to raw view on a note that's now above the cap, silent failure.

So we have several gaps in the raw-mode paths for notes (as opposed to plain files). These are secondary compared to the user's immediate report, but they are real gaps.

Now let me double check the potential issue in the existing-tab openPlainFile reject path, specifically the `activeNote` leak.

Let me also look at `isLoading` guard issues. In openPlainFile existing-tab path (line 243-288):
- `isLoading: true` is set only AFTER the no-op check — but there's a bug where on the catch path, what if another `openPlainFile` is triggered during the await? The guard at line 244 `if (isLoading) return;` would short-circuit it. OK.

Let me check if the `beforeEach` missing `activePlainFile` reset could cause test pollution:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"activePlainFile\\|plainFileError\" crates/app/src/stores/editorStore.test.ts","description":"Check test references"}`

---

## Assistant

Note the `beforeEach` does not reset `activePlainFile` or `plainFileError`. The `plain file size errors` test block manually sets `plainFileError: "stale error"` in several tests. The test at line 604 relies on a clean initial state (activePlainFile null from clean slate). But between tests, state might be dirty. This is minor but real.

Missing tests that plan review 2 specifically called out:
- Plan §7.3: "CLEAN_EDITOR_STATE regression guard: manually set plainFileError, call openUntitledTab, assert null" — the test at 629 uses `openPlainFile(fresh.txt)`, not `openUntitledTab`. This still exercises the CLEAN_EDITOR_STATE path, so the guard is effective.
- Plan §7.5: "existing-tab openPlainFile on now-oversized file nulls stale activePlainFile" — MISSING. No test covers the existing-tab reject path. This is especially important given the `activeNote` leak bug I found above.
- `activateUntitledTab` clears error — missing test (per plan review 2 #3 point 1).
- `openNote` existing-tab and new-tab branches — missing tests that they clear stale plainFileError.

Let me also verify the plain-file placeholder rendering with the guard ordering in `EditorPanel.tsx`:

The key question: could a custom tab (PDF, canvas, etc.) accidentally suppress the error display, or could the error display suppress a custom tab? 

The custom-tab guards run first (lines 76-114), checking `activeTab?.kind === "pdf"` etc. If a plain-file tab has `kind === "plain-file"`, none of those guards match. Then we hit the `isLoading` guard, then the `plainFileError` guard. Good.

But can the same `activeTabId` ever simultaneously have `kind === "plain-file"` AND a stale `plainFileError` from a PREVIOUS tab? If user opened a large CSV (plainFileError set, tab created), switched to a PDF tab — `clearForCustomTab` runs and clears `plainFileError`. Good. If user switched from PDF BACK to the large CSV tab — `openPlainFile` runs again (via the file-tree click or tab click), takes existing-tab branch, re-fetches, rejects, sets `plainFileError`. Good.

Now let me verify the tab-click handler routes to `openPlainFile`:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"onClick\\|openPlainFile\\|onActivate\\|tab-click\" crates/app/src/components/TabBar*.tsx 2>/dev/null | head -20","description":"Find TabBar activation handler"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find crates/app/src -name \"TabBar*\" -o -name \"*Tabs.tsx\"","description":"Find tab bar component"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"openPlainFile\\|openNote\\|clearForCustomTab\\|activate\" crates/app/src/components/Editor/TabBar.tsx | head -30","description":"Check TabBar handlers"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/TabBar.tsx","offset":100,"limit":50}`

---

## Assistant

Now check the concerning flow once more: user has a large CSV tab errored out, clicks on a note tab via TabBar → `handleActivate` calls `openNote(path)`. `openNote` new-tab branch or existing-tab branch. Does `openNote` clear `plainFileError`?

- Existing-tab branch of openNote (line 167-220): explicit `set({...})` at line 175-194 includes `plainFileError: null` (line 193). ✓
- New-tab branch of openNote (line 223): `set({ ...CLEAN_EDITOR_STATE, isLoading: true, ... })` — `CLEAN_EDITOR_STATE` includes `plainFileError: null`. ✓

Now the reverse: user on note, switches to the existing error CSV tab. `openPlainFile(CSV)`. Takes existing-tab branch (line 258). Sets `isLoading: true`. `activePlainFile` not cleared pre-await. On await reject → `handlePlainFileReadError` sets `activePlainFile: null, plainFileError: msg, isLoading: false`. But `activeNote` from the prior note is still there! Placeholder guard `!activeNote` fails.

This is the key bug. In the new-tab branch of openPlainFile (line 291-292), `{ ...CLEAN_EDITOR_STATE }` clears `activeNote`. In the existing-tab reject path, `activeNote` is not cleared.

Now let me check the tab-close auto-activation. `tabStore.closeTab` sets new `activeTabId` but doesn't call editor actions. What happens? Let me re-check closeTab effect:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/stores/tabStore.ts","offset":100,"limit":50}`

---

## Assistant

`closeTab` auto-activates the neighbor's tab but does NOT call editor actions. So if user closes an error CSV tab:
- `activeTabId` becomes neighbor's id
- `plainFileError` in editor state is NOT cleared
- `activeNote` / `activePlainFile` reflect the PREVIOUSLY active state (which was the CSV tab — so activeNote null, activePlainFile null, plainFileError set)
- EditorPanel renders using `activeTabId` (now the neighbor's id). The placeholder guard `plainFileError && !activeNote && !activePlainFile && activeTabId` triggers — placeholder shows for the NEIGHBOR's path!

This is a real bug — plan review 2 called it out specifically ("Additionally, when tabStore.closeTab(id) closes the erroring tab and auto-activates a neighbor, the editor store is not notified to clear — the error banner would remain until the user opens a different file"). The implementation did NOT handle this.

Let me verify by checking if there's any app-level effect that re-triggers open on activeTabId change:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -rn \"subscribe\\|useEffect.*activeTabId\" crates/app/src/ --include=\"*.ts\" --include=\"*.tsx\" | grep -v test | head -20","description":"Check if any subscription drives re-open on`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"activeTabId\" crates/app/src/App.tsx crates/app/src/hooks/useAutoSave.ts 2>/dev/null","description":"Confirm no activeTabId subscriber reopens files"}`

---

## Assistant

Confirmed — there is no mechanism that re-triggers openPlainFile/openNote on tab-close auto-activation. The bug I described is real.

Now let me also verify the resolveConflict raw-mode activeNote gap I noted earlier:

Looking at resolveConflict code at 660-692:
- If activeNote exists and viewMode==raw, calls api.readPlainFile(activeNote.path)
- If that rejects with PLAIN_FILE_TOO_LARGE, the shared catch runs:
  ```
  set({ activePlainFile: null, plainFileError: ... })
  ```
- But we're in the activeNote (markdown) branch — `activePlainFile` is already null. Setting `plainFileError` does nothing useful because the placeholder guard requires `!activeNote`. So the error is stashed but never displayed. Also `viewMode` remains "raw" but `rawContent` is null — so it shows "Loading raw content..." indefinitely.

OK now let me also check the handler/CSS and examine EditorPanel.test.tsx existence:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls crates/app/src/components/Editor/EditorPanel.test.tsx 2>/dev/null; ls crates/app/src/components/Editor/ | head -30","description":"Check for EditorPanel.test.tsx"}`

---

## Assistant

No EditorPanel.test.tsx exists. Per plan §9 it's optional.

Now I have enough to write the review.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls .claude/reviews/code/ 2>/dev/null | head","description":"Check reviews directory"}`

---

## Assistant

### Tool Calls

- **Write**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/reviews/code/plain-file-size-limit-review-2.md","content":"# Code Review — plain-file size limit (frontend portion)\n\nScope: new/modi`

---

## Assistant

Review written to `.claude/reviews/code/plain-file-size-limit-review-2.md`.

## Summary

Two bugs worth blocking on:

1. **`handlePlainFileReadError` does not null `activeNote`** (`editorStore.ts:103-119`). If the user switches from a markdown note tab to an existing plain-file tab whose file now exceeds the cap, the existing-tab reject path leaves `activeNote` populated. The placeholder guard in `EditorPanel.tsx:126` (`!activeNote && !activePlainFile`) fails, and the UI renders the previous note's body with the error held silently in state.

2. **Closing the erroring tab mis-renders the placeholder** (`tabStore.closeTab` + `EditorPanel` guard). `closeTab` auto-activates a neighbor without clearing `plainFileError`. `EditorPanel` then renders `<PlainFileErrorPlaceholder path={activeTabId} message={plainFileError} />` against the neighbor's tab id, showing the oversize message for the wrong file. Plan review 2 finding #3 flagged this explicitly; the implementation did not fix it.

Also 4 should-fix items: three raw-mode paths for markdown notes (`markExternalChange`, `resolveConflict`, `setViewMode("raw")`) silently swallow `PLAIN_FILE_TOO_LARGE` without showing the user anything; test `beforeEach` omits `activePlainFile`/`plainFileError` reset; missing test for the existing-tab reject path that would have caught bug #1.

---

