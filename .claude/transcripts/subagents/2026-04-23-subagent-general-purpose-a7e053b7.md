# 2026-04-23 — Subagent Transcript: general-purpose

**Date:** 2026-04-23 15:09:53
**Agent:** general-purpose
**Agent ID:** a7e053b78aa0b83e5
**Parent Session:** 0f26162b-62a0-494b-84e4-6f23d9b00627

---

## User

You are acting as the code-reviewer agent for BrainMap (criteria in `.claude/agents/code-reviewer.md` — read it before reviewing). This is a second-pass review of a fix for a freeze-on-large-CSV bug.

## Prior pass

The first-pass review is at `.claude/reviews/code/plain-file-size-limit-review-2.md`. It flagged:
- **Bug #1**: `handlePlainFileReadError` left `activeNote` populated, so `EditorPanel`'s guard `!activeNote` failed when switching from a note tab to an oversize plain-file tab.
- **Bug #2**: Closing the erroring tab flashed the placeholder against the neighbor tab's id because `plainFileError` was cleared only when a subsequent open began.
- Should-fix: raw-mode paths in `markExternalChange`, `resolveConflict`, `setViewMode("raw")` silently swallowed `PLAIN_FILE_TOO_LARGE`.
- Should-fix: `beforeEach` in the test file omitted `activePlainFile` and `plainFileError` reset.
- Should-fix: missing test for the existing-tab oversize reject path.

## Your job

Verify the fixes. Do NOT trust the summary of what was changed — read the current code and judge independently.

Files that should be considered:
- `crates/app/src/stores/editorStore.ts` — new `plainFileErrorPath` field, updated `handlePlainFileReadError` (should now null `activeNote` and `isUntitledTab`), all clear sites (CLEAN_EDITOR_STATE, clearForCustomTab, clear, activateUntitledTab, existing-tab branches of openNote/openPlainFile, refreshActiveNote, markExternalChange, resolveConflict), raw-mode paths for notes.
- `crates/app/src/components/Editor/EditorPanel.tsx` — placeholder guard should now require `plainFileErrorPath === activeTabId`.
- `crates/app/src/stores/editorStore.test.ts` — beforeEach reset, plain-file-error suite.
- `crates/app/src/components/Editor/PlainFileErrorPlaceholder.tsx` + its test.
- `crates/app/src/api/errors.ts`.
- `crates/app/src-tauri/src/handlers.rs` (unchanged in pass 2, but mention if you spot something missed).
- `crates/app/src/App.css` (unchanged in pass 2).

## Questions to answer

1. Is `activeNote` actually nulled on every `handlePlainFileReadError` invocation? Trace each call site.
2. Does the `plainFileErrorPath === activeTabId` guard correctly prevent the close-tab and switch-tab flashes? Consider: what happens DURING the brief window between `tabStore.closeTab()` setting a new active tab and the subsequent `openNote`/`openPlainFile`/`activateUntitledTab`/`clearForCustomTab` clearing `plainFileError`?
3. Is every clear site updated to also clear `plainFileErrorPath`? Enumerate.
4. The raw-mode paths (openNote existing-tab raw re-fetch, markExternalChange raw-branch, resolveConflict activeNote-raw branch, setViewMode("raw") activeNote branch): how do they handle `PLAIN_FILE_TOO_LARGE` now? Is the user informed? Do they keep the note visible (activeNote intact)?
5. Tests: did the "existing-tab reject" test from review finding #7 get added? If not, note it. (The harness uses a flat `vi.mock` for tabStore with `getTab: () => undefined`; exercising the existing-tab branch requires overriding this.)
6. Any new bugs introduced by the fixes?

## Write-up

Write to `.claude/reviews/code/plain-file-size-limit-review-2-pass-2.md` (note: pass-2 suffix). Output format: File + line, Severity (bug / should-fix / suggestion), Finding, Fix. Skip categories with no findings. No praise padding.

Return a 2-3 line summary of the most important findings so I know whether to block on them.

---

## Assistant

I'll read the code-reviewer criteria and the prior review, then independently verify the fixes.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/agents/code-reviewer.md"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/reviews/code/plain-file-size-limit-review-2.md"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/stores/editorStore.ts"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/EditorPanel.tsx"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/stores/editorStore.test.ts"}`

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

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/api/errors.ts"}`

---

## Assistant

Now let me examine the tabStore close flow, which is critical for question #2 — what happens between `closeTab` setting a new `activeTabId` and the subsequent open clearing `plainFileError`?

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/stores/tabStore.ts"}`

---

## Assistant

Ignoring the task reminder. Continuing with the review. Now let me check `TabBar`/ActiveTabId wiring to confirm what happens on close — specifically whether anything in the app automatically re-loads the new active tab.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -rn \"closeTab\\|closeActiveTab\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src --include=\"*.ts\" --include=\"*.tsx\" | grep -v \".test.\"","description":"Find closeTab `

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -rn \"activeTabId\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src --include=\"*.ts\" --include=\"*.tsx\" | grep -v \".test.\" | head -60","description":"Find activeTabId `

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/stores/tabActions.ts"}`

---

## Assistant

Good. So when the user closes the erroring tab, `closeTabAndNavigateNext` runs `closeTab` (which sets new `activeTabId`) and then calls `navigateToActiveTab`, which calls one of `openNote`/`openPlainFile`/`activateUntitledTab`/`clearForCustomTab` — all of which clear `plainFileError` and `plainFileErrorPath` (verified in editorStore above).

The critical question remains: between the synchronous `closeTab(id)` set-state and the async openNote/openPlainFile clear, does React render the placeholder against the wrong tab? Let me check. In `openNote` line 181: `set({ isLoading: true })` — this is done BEFORE the `readNote` await. That's a synchronous partial update. Does that clear `plainFileError`? No — it only sets `isLoading`. Since `isLoading: true` triggers the "Loading note..." placeholder in EditorPanel at line 117, the guard at line 130 is never reached. So when a note tab becomes the new active, `isLoading` is true synchronously from `set({ isLoading: true })` on the next microtask via the Promise from `getAPI()`.

Wait — `openNote` is async, but the synchronous set happens only after the async snapshot/save logic. Let me re-read.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/stores/editorStore.ts","offset":152,"limit":60}`

---

## Assistant

OK so there IS an async gap: `snapshotToActiveTab()` is synchronous but `openNote` is `async` and it returns after `await`s. The only synchronous set before the first `await` is at line 181 `set({ isLoading: true })` (note: this does NOT clear `plainFileError`).

Between `tabStore.closeTab(id)` (sets new activeTabId synchronously) and the subsequent `openNote`/`openPlainFile` call which then does an `await get().saveNote()` or `await getAPI()`:
- React can render in between.
- State at that point: `activeTabId = <new>`, `plainFileError = <msg>`, `plainFileErrorPath = <old erroring path>`, `activeNote = null`, `activePlainFile = null`.
- The guard `plainFileErrorPath === activeTabId` is `<old> === <new>` = **false**. 

Now another edge case: what if the user closes a NON-active tab that is the one with the error? Let me think:
- State: `activeTabId = <some other tab>`, `plainFileError = <msg>` (set when we tried to open and failed), `plainFileErrorPath = <erroring tab path>`.
- Wait — but if the user is on another tab viewing it successfully, `openNote` or `openPlainFile` of THAT tab already cleared `plainFileError` when it activated. So we'd only have `plainFileError` set while we're actually on the erroring tab. Let me verify by checking the flow: user clicks an oversize plain file → error placeholder shown → user clicks a different tab → `openNote`/`openPlainFile` runs on the other tab → clears `plainFileError`. Good.

So `plainFileError` should only exist while the erroring tab is currently active. Seems correct.

But there's a subtle case: if another tab is NON-note, it uses `clearForCustomTab` which clears `plainFileError`. Also fine.

Now consider question 2 more carefully: what about the BRIEF WINDOW during `closeTab` when the tab is closing but the user was on the erroring tab?

- Step A: `tabStore.closeTab(id)` executes synchronously. `activeTabId` becomes the neighbor's id. BUT — React has not re-rendered yet because we're inside a sync JS task.
- Step B: `navigateToActiveTab()` runs, dispatches `openNote`/`openPlainFile`/etc. on the new active tab.
- Step C: `openNote` is async. The first thing it does synchronously (before any `await`) is: `snapshotToActiveTab()` → calls `tabStore.updateTabState(activeTabId, {...})`. That's a write to tabStore. Then `if (isDirty && ...)` check. Then if no dirty, goes to step 3 which is `const existingTab = tabStore.getTab(path)`. If it exists, `tabStore.activateTab(path)` (no-op if already active). Then `set({ isLoading: true })`. This is still synchronous.
- Step D: Then `await getAPI()` yields. Now React can render. State at yield point: `activeTabId = <new>`, `plainFileError = <still stale>`, `plainFileErrorPath = <old>`, `isLoading = true`.

In EditorPanel: the check at line 117 `if (isLoading)` returns "Loading note...". Good — placeholder not rendered. So for note tabs, the `isLoading: true` set synchronously masks the error.

What about `openPlainFile` for a plain-file neighbor?

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/stores/editorStore.ts","offset":249,"limit":80}`

---

## Assistant

Same — `set({ isLoading: true })` synchronously before any await for both existing and new tab branches. Good, prevents the placeholder flash.

What about `activateUntitledTab`? Line 376: `set({ ...CLEAN_EDITOR_STATE, ...})` — CLEAN_EDITOR_STATE includes `plainFileError: null, plainFileErrorPath: null`. But wait — `activateUntitledTab` is async and there's `await get().saveNote()` at line 371 if current is dirty. If the erroring tab is not dirty (it can't be, it failed to load), we skip the save, and the set happens synchronously. Actually, even if there's an await, the previous state had `plainFileError` set but also `activeNote: null, activePlainFile: null`. The guard needs `plainFileErrorPath === activeTabId`. After `tabStore.activateTab(id)` which sets activeTabId to the new untitled id, `plainFileErrorPath === activeTabId` is false (since `plainFileErrorPath` still points to the old erroring path). 

What about `clearForCustomTab`? Similar — activating a PDF/image/video neighbor from the closed erroring tab. That function synchronously does `set({...plainFileError: null...})` after an optional `await saveNote`. If we reach the set, it clears. Before the set, state has `plainFileErrorPath === <old>`, `activeTabId === <new PDF>` → guard false. 

Now question #4: raw-mode paths for notes.

`openNote` existing-tab raw re-fetch (line 211-224): On `PLAIN_FILE_TOO_LARGE`, sets `viewMode: "edit", rawContent: null` and updates tab state. Does NOT set `plainFileError`. User is bumped out of raw mode silently. Prior review finding #3 called for setting `plainFileError` here so the user is informed. But wait — the comment at line 207-210 explicitly says "no user-visible placeholder because activeNote is populated and the note content remains displayable" — that's correct: if we set `plainFileError` here, the guard `!activeNote` would fail and the placeholder wouldn't render anyway. But the user still gets NO indication. The prior finding #3 called for replicating the fix to also set `plainFileError`, which currently doesn't happen. Let me re-check prior review finding #3 more carefully.

Prior review #3 was about `markExternalChange` raw-branch, saying:
> "On `isPlainFileTooLargeError(e)`, set `viewMode: "edit", rawContent: null, plainFileError`, and call `tabStore.updateTabState(activeNote.path, { viewMode: "edit" })`."

And the openNote existing-tab raw re-fetch path (line 198-212 in old code) was cited as handling this "correctly" — meaning the old code apparently already handled it (falls back to edit mode + sets `plainFileError`). Let me reconfirm by looking at the current state. Looking at lines 216-224:

```ts
.catch(e => {
  if (isPlainFileTooLargeError(e)) {
    log.warn("stores::editor", "raw content too large on tab restore", ...);
  } else {
    log.error(...);
  }
  set({ viewMode: "edit", rawContent: null });
  useTabStore.getState().updateTabState(path, { viewMode: "edit" });
});
```

This does NOT set `plainFileError`. So the openNote raw re-fetch path does not inform the user either. Prior review #3 described the openNote path as "handles this correctly" but looking at the actual code, it does NOT set plainFileError. Reviewer #2's description was incorrect, OR the code has since been edited. Regardless, the current state silently swallows PLAIN_FILE_TOO_LARGE in all three raw paths: openNote existing-tab, markExternalChange, resolveConflict, setViewMode. Only `markExternalChange` (line 668-675) and `resolveConflict` (line 710-716) and `refreshActiveNote` (line 408-415) now set `plainFileError` for the `activePlainFile` branch.

Now let me enumerate the fix status for the prior review findings:

1. **Finding #1 (bug)** — `handlePlainFileReadError` should null `activeNote`. **Fixed**: lines 116-123 null `activeNote`, `activePlainFile`, `isUntitledTab`.

2. **Finding #2 (bug)** — placeholder flashes against neighbor tab. **Fixed**: `plainFileErrorPath` added, guard at EditorPanel:130-138.

3. **Finding #3 (should-fix)** — `markExternalChange` raw-mode for markdown notes. Let me re-read lines 641-681. The function at line 641 branches on `activeNote` vs `activePlainFile`. For `activeNote` (line 647-661): it does `readNote(activeNote.path)` then IF `viewMode === "raw"`, `readPlainFile(activeNote.path)`. The shared catch at line 659 is `log.error`. **NOT FIXED** for the activeNote-raw branch. The `activePlainFile` branch (line 662-680) now handles oversize correctly.

4. **Finding #4 (should-fix)** — `resolveConflict` raw-mode branch for notes. Lines 683-726. Looking at the catch at line 703-722: if `activePlainFile` is the one in question, it updates state. But if the read failure is in the `activeNote` raw re-fetch at line 694, then `activePlainFile` is null, we hit the `else` branch at line 717 which re-marks as dirty. But wait — the fix at line 708: `const failedPath = activePlainFile?.path ?? activeNote?.path ?? ""` — handles note path too. And line 710 only sets `plainFileError` if `activePlainFile` is truthy. For the activeNote raw-fetch case, the catch does nothing user-visible — it just `log.warn`s and... wait, if `activePlainFile` is null and `isPlainFileTooLargeError(e)` is true, the if at line 704 matches but the inner if at line 710 doesn't. So it just warns. **Partially fixed**: the user isn't shown an error, but at least the outer branch prevents the `else` block from re-marking dirty. Still, for the activeNote+raw case, the user sees an infinite "Loading raw content..." placeholder as described in finding #4. NOT FIXED for the activeNote-raw sub-case.

5. **Finding #5 (should-fix)** — `setViewMode("raw")` for notes. Lines 744-758. Catch at line 749: `if (isPlainFileTooLargeError(e)) { log.warn(...) } else { log.error(...) } set({ viewMode: "edit", rawContent: null }); updateTabState(...)`. Does NOT set `plainFileError`. **NOT FIXED**.

6. **Finding #6** — beforeEach adds `plainFileError` and `plainFileErrorPath`. Lines 74-75. **Fixed**. But `activePlainFile` is already there. (Prior review said beforeEach "does not reset activePlainFile" — but looking at line 58, it IS reset.) Actually the review said "omits activePlainFile and plainFileError". Actually line 58 (test file) has `activePlainFile: null`, so `activePlainFile` was actually already there before. The missed ones were only `plainFileError` and `plainFileErrorPath` — both now added. **Fixed**.

7. **Finding #7** — existing-tab reject test. Looking at test file lines 602-681. No test overrides `getTab` to return a fake tab for the existing-tab branch. All tests use the default `getTab: () => undefined` (line 30), which means they all exercise the **new-tab** branch, not the existing-tab branch. **NOT FIXED**.

8. **Finding #8 (suggestion)** — CLEAN_EDITOR_STATE regression guard uses `openPlainFile("fresh.txt")` not `openUntitledTab`. Test at line 638-649 still uses `openPlainFile`. Not fixed, but was a suggestion.

Now question #6: any new bugs introduced?

Let me check `refreshActiveNote`:

The new code at lines 403-419: handles `activePlainFile` oversize by nulling `activePlainFile` and setting error. That's correct. But for the `activeNote` branch (line 395-402), it only calls `readNote` — no raw refresh, so no oversize concern. Fine.

Let me check the `setViewMode("raw")` new-tab case for plain file oversize (line 759-761). If `plainFile` is active and we try to set raw mode, we just copy `editedBody ?? plainFile.body` — no fetch. Fine.

What about the `resolveConflict` path where `activePlainFile` branch executes and read fails — lines 700-701 `api.readPlainFile(activePlainFile.path)`. The catch now sets `plainFileError` and `plainFileErrorPath` with `activePlainFile.path` (line 714). But wait — the catch re-reads `get()` at that point but uses the OLD `activePlainFile` captured at line 685 in the outer scope. That's fine since `activePlainFile` is not nulled until the set at line 711. Good.

But there's a subtle bug: in `resolveConflict` at line 711, `set({ activePlainFile: null, plainFileError: ..., plainFileErrorPath: activePlainFile.path })` — this leaves `activeNote` as-is. But if the user was in a state where `activePlainFile` was active and not `activeNote` (which IS required for the `else if (activePlainFile)` branch at line 699), `activeNote` is already null. OK.

Another potential issue in `resolveConflict`: if `activeNote` was in raw mode and the raw fetch fails (line 694), the `set` at line 686 before the try already cleared `rawContent` to null. After the catch runs (which doesn't reset anything), `rawContent === null` and `viewMode === "raw"`, so the EditorPanel at line 458 will show "Loading raw content..." indefinitely. This is the exact finding #4 scenario. NOT FIXED.

Now let me check the `markExternalChange` activeNote-raw path more carefully:

Lines 647-661:
```ts
} else if (activeNote) {
  try {
    const api = await getAPI();
    const note = await api.readNote(activeNote.path);
    set({ activeNote: note, conflictState: "none" });
    if (get().viewMode === "raw") {
      const file = await api.readPlainFile(activeNote.path);
      if (get().viewMode === "raw" && get().activeNote?.path === activeNote.path) {
        set({ rawContent: file.body });
      }
    }
  } catch (e) {
    log.error("stores::editor", "failed to reload note", { error: String(e) });
  }
}
```

If `readPlainFile` throws `PLAIN_FILE_TOO_LARGE`, catch just logs. `rawContent` is whatever it was before (not updated). `viewMode` stays "raw". User sees stale raw content. Not great, but not catastrophic. Prior review finding #3 NOT FIXED.

Question #5 answer: existing-tab reject test was NOT added. The test harness at line 30 uses `getTab: () => undefined` hardcoded, and no test overrides this.

Now let me quickly check the test file for the `handlePlainFileReadError` null-activeNote invariant. The test at line 607 does:
```ts
useEditorStore.setState({ activeNote: sampleNote });
mockApi.readPlainFile.mockRejectedValue(TOO_LARGE_ERROR);
await useEditorStore.getState().openPlainFile("data/big.csv");
// ...
expect(state.activeNote).toBeNull();
```

But — this goes through the NEW-TAB branch (since `getTab: () => undefined`). The new-tab branch at line 305 sets `{ ...CLEAN_EDITOR_STATE, isLoading: true, savingInProgress: false }` BEFORE the fetch. So `activeNote` becomes null even BEFORE `handlePlainFileReadError` runs. That means this test does NOT specifically verify that `handlePlainFileReadError` itself nulls `activeNote`. It only verifies end-state. The EXISTING-tab branch (which does NOT clear CLEAN_EDITOR_STATE before fetch) is the one where the bug lived and where `handlePlainFileReadError`'s null is load-bearing. Not tested.

Also, the new-tab branch only sets `CLEAN_EDITOR_STATE` if new-tab succeeds in opening the tab; look at line 313-321:
```ts
} catch (e) {
  // Still open the tab so the placeholder has a home, even on oversize.
  if (isPlainFileTooLargeError(e)) {
    const fileName = path.split("/").pop() ?? path;
    tabStore.openTab(path, "plain-file", fileName, null);
    useNavigationStore.getState().push(path);
  }
  handlePlainFileReadError(set, path, e);
}
```

This is correct — synchronously sets `CLEAN_EDITOR_STATE` with `isLoading: true` at line 305 BEFORE the async fetch. So by the time `handlePlainFileReadError` runs (after catch), `activeNote` is already null. Good.

One new concern: there's a very small window where `isLoading: true` flashes. For ext large files like 17MB, the reject should be nearly instant (backend checks size first). Should be fine.

Let me also verify the handlers.rs (mentioned unchanged but should spot-check):

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"MAX_PLAIN_FILE_SIZE_BYTES\\|PLAIN_FILE_TOO_LARGE\\|handle_read_plain_file\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs | head -30","descript`

---

## Assistant

Ignoring the reminder. Backend unchanged and correct.

Let me also check the concern about `plainFileErrorPath` NOT being included in the set at line 114 of editorStore (handlePlainFileReadError) for the non-too-large branch. Actually wait — let me re-read that function:

```ts
if (isPlainFileTooLargeError(error)) {
  // ... sets plainFileError, plainFileErrorPath
} else {
  log.error(...);
  set({ isLoading: false });
}
```

For non-too-large errors, we only reset `isLoading`. But what if a prior `plainFileError` is still set and now a NEW read fails with a different (non-too-large) error? The `plainFileError`/`plainFileErrorPath` from the previous failure would remain. Then EditorPanel guard checks `plainFileErrorPath === activeTabId`. If we failed on the same path with a non-too-large error, `activeTabId` still equals `plainFileErrorPath` (both the same file), so the placeholder renders showing the OLD too-large message even though the current failure is different. That's a minor bug but probably not critical — the two cases aren't likely to interleave. Still worth noting.

Actually more importantly: for the new-tab non-too-large error path, `set({ ...CLEAN_EDITOR_STATE, isLoading: true, ... })` clears plainFileError at line 305 BEFORE the fetch. So the stale error would already be cleared. Fine for new-tab.

For existing-tab non-too-large error: `set({ isLoading: true })` at line 272 does NOT clear plainFileError. So if we're on an existing tab and the read fails with a non-too-large error AND there was a stale plainFileError/Path pointing to a DIFFERENT tab... but that can't happen because plainFileError only gets set when we're actively on the erroring tab, and switching to another tab clears it. Unless the user has the erroring tab open (placeholder showing) and then clicks it again? Line 253 early-returns `if (activePlainFile?.path === path && tabStore.activeTabId === path)`. But in the error state, `activePlainFile` is null, so this early-return doesn't trigger. We'd proceed to the existing-tab branch, snapshot, save-if-dirty, then `set({ isLoading: true })`, then `readPlainFile`. If it succeeds, the set at line 276-296 clears plainFileError and plainFileErrorPath. Good. If it fails again with too-large, `handlePlainFileReadError` sets new plainFileError. Good. If it fails with non-too-large, only `set({ isLoading: false })` — plainFileError stays stale pointing to the same path (activeTabId === plainFileErrorPath), so placeholder still renders. But there's no error about the new failure. The user sees the stale placeholder. Minor edge case, low severity.

Now let me write the review.

---

## Assistant

### Tool Calls

- **Write**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/reviews/code/plain-file-size-limit-review-2-pass-2.md","content":"# Code Review Pass 2 — plain-file size limit (post-fix verification)`

---

## Assistant

Review written to `.claude/reviews/code/plain-file-size-limit-review-2-pass-2.md`.

Summary:
- **Pass 1 bugs #1 and #2 are fixed.** `handlePlainFileReadError` now nulls `activeNote`; `plainFileErrorPath === activeTabId` guard correctly prevents the close-tab flash (every `navigateToActiveTab` branch synchronously sets `isLoading: true` or `CLEAN_EDITOR_STATE` before awaiting, masking any residual gap).
- **Pass 1 should-fixes #3, #4, #5 are NOT fixed for the `activeNote`-raw sub-case.** The fix only added `activePlainFile`-branch handling; the four raw-mode fallback paths for markdown notes (`openNote` existing-tab raw restore, `markExternalChange`, `resolveConflict`, `setViewMode("raw")`) still silently swallow `PLAIN_FILE_TOO_LARGE`. Worse, the placeholder guard requires `!activeNote`, so merely setting `plainFileError` won't surface — needs a banner pattern.
- **Pass 1 should-fix #7 (existing-tab reject test) is NOT added.** The harness hardcodes `getTab: () => undefined`, so every current test exercises only the new-tab branch — the existing-tab branch where bug #1 lived is still untested and could regress undetected.

---

