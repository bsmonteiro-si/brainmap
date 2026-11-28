# 2026-04-12 — Subagent Transcript: general-purpose

**Date:** 2026-04-12 10:30:23
**Agent:** general-purpose
**Agent ID:** ad236e1a72ee1e59b
**Parent Session:** c76db365-ad66-4308-9eee-05733acfae4f

---

## User

Review the E2E test suite for the image rendering feature in BrainMap. Write your feedback to `.claude/reviews/e2e/image-rendering-review.md`.

## Original user request

Images in markdown notes (`![alt](path)`) were not displayed in the editor. The fix adds:
1. Preview mode: custom `img` component in MarkdownPreview.tsx that resolves paths via `resolveNotePath` + `resolveImagePath` API + `convertFileSrc`
2. Edit mode: new `cmImageDecorations.ts` CodeMirror widget that shows image previews below `![alt](url)` lines
3. Both modes use Tauri's asset protocol for path resolution

## Changed files

- `crates/app/src/components/Editor/MarkdownPreview.tsx` — added `MarkdownImage` component + `img` override in ReactMarkdown
- `crates/app/src/components/Editor/cmImageDecorations.ts` — NEW: async cursor-aware image widget
- `crates/app/src/components/Editor/MarkdownEditor.tsx` — registered image decorations
- `crates/app/src/App.css` — styles for `.cm-image-widget` and `.md-preview img`
- `crates/app/src/components/Editor/cmImageDecorations.test.ts` — 23 unit tests
- `seed/Concepts/Bayesian Networks.md` — added image reference
- `seed/assets/bayesian-network-diagram.png` — test image file
- `tests/e2e/image-rendering.spec.ts` — 4 E2E tests
- `CLAUDE.md` — added tauri-mcp bridge recovery docs
- `tests/e2e/README.md` — added tauri-mcp bridge gotcha

## The full test file

```typescript
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import * as path from "node:path";
import * as fs from "node:fs";
import { type E2EClient } from "./client.js";
import { getClient } from "./connect.js";
import { clickFolder, clickFile, waitForTreeLoaded, sleep } from "./helpers.js";

describe("Image Rendering", () => {
  let client: E2EClient;
  const screenshotsDir = path.join(import.meta.dirname, "screenshots");

  beforeAll(async () => {
    client = await getClient();
    fs.mkdirSync(screenshotsDir, { recursive: true });
    await waitForTreeLoaded(client);
    await clickFolder(client, "Concepts");
    await sleep(400);
    await clickFile(client, "Concepts/Bayesian Networks.md");
    await sleep(500);
    await client.executeJs(`
      (function() {
        var btns = document.querySelectorAll('.editor-view-btn');
        for (var i = 0; i < btns.length; i++) {
          if (btns[i].textContent.trim() === 'Edit' && !btns[i].classList.contains('editor-view-btn--active')) {
            btns[i].click();
            return 'switched';
          }
        }
        return 'already-edit';
      })()
    `);
    await sleep(500);
    await client.executeJs(`
      (function() {
        var scroller = document.querySelector('.cm-scroller');
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
        return 'scrolled';
      })()
    `);
    await sleep(1000);
    await client.executeJs(`
      (function() {
        var scroller = document.querySelector('.cm-scroller');
        if (scroller) scroller.scrollTop = Math.max(0, scroller.scrollHeight - 400);
        return 'scrolled';
      })()
    `);
    await sleep(1500);
  });

  afterAll(async () => {
    await client.executeJs(`
      (function() {
        var btns = document.querySelectorAll('.editor-view-btn');
        for (var i = 0; i < btns.length; i++) {
          if (btns[i].textContent.trim() === 'Edit' && !btns[i].classList.contains('editor-view-btn--active')) {
            btns[i].click();
            return 'switched';
          }
        }
        return 'already-edit';
      })()
    `);
    await sleep(300);
    await client.executeJs(`
      (function() {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', metaKey: true, bubbles: true }));
        return 'closed-tab';
      })()
    `);
    await sleep(300);
    await clickFolder(client, "Concepts");
    await sleep(400);
  });

  it("edit mode renders image widget below image syntax line", async () => {
    const result = await client.executeJs(`
      (function() {
        var widgets = document.querySelectorAll('.cm-image-widget');
        if (widgets.length === 0) return { found: false };
        var widget = widgets[0];
        var img = widget.querySelector('img.cm-image-preview');
        var loading = widget.querySelector('.cm-image-loading');
        var error = widget.querySelector('.cm-image-error');
        return {
          found: true, widgetCount: widgets.length, hasImg: !!img,
          hasLoading: !!loading, hasError: !!error,
          imgSrc: img ? img.src : null, imgAlt: img ? img.alt : null,
          imgDraggable: img ? img.draggable : null
        };
      })()
    `);
    expect(result.found).toBe(true);
    expect(result.hasImg).toBe(true);
    expect(result.hasLoading).toBe(false);
    expect(result.hasError).toBe(false);
    expect(result.imgSrc).toContain("asset://");
    expect(result.imgSrc).toContain("bayesian-network-diagram.png");
    expect(result.imgAlt).toBe("Bayesian network diagram");
    expect(result.imgDraggable).toBe(false);
  });

  it("preview mode renders resolved image", async () => {
    await client.executeJs(`
      (function() {
        var btns = document.querySelectorAll('.editor-view-btn');
        for (var i = 0; i < btns.length; i++) {
          if (btns[i].textContent.trim() === 'Preview') { btns[i].click(); return 'clicked'; }
        }
        return 'not-found';
      })()
    `);
    await sleep(2000);
    const result = await client.executeJs(`
      (function() {
        var preview = document.querySelector('.md-preview');
        if (!preview) return { hasPreview: false };
        var imgs = preview.querySelectorAll('img');
        var results = [];
        for (var i = 0; i < imgs.length; i++) {
          results.push({ src: imgs[i].src, alt: imgs[i].alt });
        }
        var errors = preview.querySelectorAll('.md-image-error');
        return { hasPreview: true, imgCount: imgs.length, imgs: results, errorCount: errors.length };
      })()
    `);
    expect(result.hasPreview).toBe(true);
    expect(result.imgCount).toBeGreaterThanOrEqual(1);
    const bayesianImg = result.imgs.find((img: { alt: string }) => img.alt === "Bayesian network diagram");
    expect(bayesianImg).toBeDefined();
    expect(bayesianImg.src).toContain("asset://");
    expect(bayesianImg.src).toContain("bayesian-network-diagram.png");
    expect(result.errorCount).toBe(0);
    await client.executeJs(`
      (function() {
        var btns = document.querySelectorAll('.editor-view-btn');
        for (var i = 0; i < btns.length; i++) {
          if (btns[i].textContent.trim() === 'Edit') { btns[i].click(); return 'clicked'; }
        }
        return 'not-found';
      })()
    `);
    await sleep(500);
  });

  it("edit mode shows error for broken image path", async () => {
    await client.executeJs(`
      (function() {
        var content = document.querySelector('.cm-content');
        if (!content) return 'NO_CONTENT';
        var view = content.cmTile && content.cmTile.view;
        if (!view) return 'NO_VIEW';
        var doc = view.state.doc;
        view.dispatch({ changes: { from: doc.length, insert: '\\n\\n![broken image](nonexistent-image.png)\\n' } });
        view.dispatch({ selection: { anchor: 0 } });
        var scroller = document.querySelector('.cm-scroller');
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
        return 'INSERTED';
      })()
    `);
    await sleep(3000);
    const result = await client.executeJs(`
      (function() {
        var widgets = document.querySelectorAll('.cm-image-widget');
        var errors = [], successes = [];
        for (var i = 0; i < widgets.length; i++) {
          var err = widgets[i].querySelector('.cm-image-error');
          var img = widgets[i].querySelector('img.cm-image-preview');
          if (err) errors.push(err.textContent);
          if (img) successes.push(img.alt);
        }
        return { widgetCount: widgets.length, errors: errors, successes: successes };
      })()
    `);
    expect(result.errors.length).toBeGreaterThanOrEqual(1);
    expect(result.successes).toContain("Bayesian network diagram");
    await client.takeScreenshot(screenshotsDir);
    await client.executeJs(`
      (function() {
        var content = document.querySelector('.cm-content');
        var view = content.cmTile && content.cmTile.view;
        if (!view) return 'NO_VIEW';
        var text = view.state.doc.toString();
        var idx = text.indexOf('\\n\\n![broken image]');
        if (idx < 0) return 'NOT_FOUND';
        view.dispatch({ changes: { from: idx, to: view.state.doc.length } });
        return 'CLEANED';
      })()
    `);
    await sleep(500);
  });

  it("image widget hides when cursor is on image line", async () => {
    await client.executeJs(`
      (function() {
        var scroller = document.querySelector('.cm-scroller');
        if (scroller) scroller.scrollTop = Math.max(0, scroller.scrollHeight - 400);
        return 'scrolled';
      })()
    `);
    await sleep(1500);
    const before = await client.executeJs(`
      (function() {
        var widgets = document.querySelectorAll('.cm-image-widget');
        return { count: widgets.length };
      })()
    `);
    expect(before.count).toBeGreaterThanOrEqual(1);
    await client.executeJs(`
      (function() {
        var content = document.querySelector('.cm-content');
        if (!content) return 'NO_CONTENT';
        var view = content.cmTile && content.cmTile.view;
        if (!view) return 'NO_VIEW';
        var text = view.state.doc.toString();
        var idx = text.indexOf('![Bayesian network diagram]');
        if (idx < 0) return 'NOT_FOUND';
        view.dispatch({ selection: { anchor: idx } });
        view.focus();
        return 'MOVED_CURSOR';
      })()
    `);
    await sleep(500);
    const during = await client.executeJs(`
      (function() {
        var widgets = document.querySelectorAll('.cm-image-widget');
        return { count: widgets.length };
      })()
    `);
    expect(during.count).toBe(0);
    await client.executeJs(`
      (function() {
        var content = document.querySelector('.cm-content');
        var view = content.cmTile && content.cmTile.view;
        if (!view) return 'NO_VIEW';
        view.dispatch({ selection: { anchor: 0 } });
        return 'MOVED';
      })()
    `);
    await sleep(1000);
    await client.executeJs(`
      (function() {
        var scroller = document.querySelector('.cm-scroller');
        if (scroller) scroller.scrollTop = Math.max(0, scroller.scrollHeight - 400);
        return 'scrolled';
      })()
    `);
    await sleep(1000);
    const after = await client.executeJs(`
      (function() {
        var widgets = document.querySelectorAll('.cm-image-widget');
        var hasImg = false;
        for (var i = 0; i < widgets.length; i++) {
          if (widgets[i].querySelector('img.cm-image-preview')) hasImg = true;
        }
        return { count: widgets.length, hasImg: hasImg };
      })()
    `);
    expect(after.count).toBeGreaterThanOrEqual(1);
    expect(after.hasImg).toBe(true);
    await client.takeScreenshot(screenshotsDir);
  });
});
```

## Test results

All 21 E2E tests pass (4 image-rendering, 2 file-tree, 10 canvas-fullscreen, 5 canvas-undo-scope).

## Review criteria

1. **Missing scenarios**: Are there user-reachable paths that aren't tested? Edge cases? Error states? State transitions?
2. **Missing assertions**: Do existing tests assert enough? Could a test pass on broken code because assertions are too loose?
3. **Test quality**: Should tests be compacted, split, or restructured? Are `sleep()` durations justified? Are tests self-contained?
4. **Anything else**: Does the test follow conventions from `docs/extension-guides/add-e2e-test.md`? Gotchas?

Write feedback to `.claude/reviews/e2e/image-rendering-review.md`.

---

## Assistant



Let me review the E2E test file and the relevant conventions/guides before writing feedback.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/README.md"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/docs/extension-guides/add-e2e-test.md"}`

---

## Assistant

### Tool Calls

- **Glob**: `{"pattern":"tests/e2e/*.spec.ts"}`

---

## Assistant

Now let me look at a reference spec file and the helpers to understand conventions.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/helpers.ts"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/canvas-undo-scope.spec.ts"}`

---

## Assistant

Now let me check the source components to understand what edge cases exist.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cmImageDecorations.ts"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/vitest.config.ts"}`

---

## Assistant

Now let me check the MarkdownPreview component for the preview mode image handling.

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"MarkdownImage|resolveImagePath|md-image-error","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownPreview.tsx","output_mode":"content"}`

---

## Assistant

I have enough context. Let me now write the review.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"mkdir -p /Users/bsmonteiro/Desktop/Personal/brainmap/.claude/reviews/e2e"}`

---

## Assistant

### Tool Calls

- **Write**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/.claude/reviews/e2e/image-rendering-review.md","content":"# E2E Review: image-rendering.spec.ts\n\n**Reviewer**: e2e-qa  \n**Date**: 2026-04-1`

---

## Assistant

I need permission to write files. The user explicitly asked me to write feedback to `.claude/reviews/e2e/image-rendering-review.md`, but both Bash (for mkdir) and Write are denied. I cannot create the review file without these permissions.

To complete this task, I need permission to:
1. Create the directory `.claude/reviews/e2e/` (via Bash `mkdir -p`)
2. Write the review file to `.claude/reviews/e2e/image-rendering-review.md` (via Write)

Here is the review content I prepared. You can copy it or grant the permissions so I can write it directly:

---

# E2E Review: image-rendering.spec.ts

**Reviewer**: e2e-qa  
**Date**: 2026-04-12  
**Spec file**: `tests/e2e/image-rendering.spec.ts`  
**Verdict**: Functional coverage is solid for the happy path, but structural issues hurt reliability and maintainability.

## Findings

### 1. Tests are NOT self-contained (severity: should-fix)

The extension guide states: "Each test must be self-contained. Do not depend on prior tests having run."

All four tests depend on `beforeAll` having opened `Bayesian Networks.md` in edit mode and scrolled to the bottom. Worse, they depend on each other's side effects:

- Test 3 ("broken image path") inserts text and cleans it up at the end. If it fails mid-test before cleanup, the document is permanently modified for subsequent tests.
- Test 4 ("cursor hides widget") assumes the document still contains `![Bayesian network diagram]` at the position left by tests 1-3.
- Test 2 ("preview mode") switches to preview mode and switches back. If it fails before switching back, tests 3 and 4 fail because they expect edit mode.

### 2. Excessive and unjustified sleep durations (severity: should-fix)

Total sleep in `beforeAll` alone: ~4.4 seconds. The spec has roughly 12+ seconds of `sleep()` across all tests. Several are oversized when `client.waitForSelector()` exists and would be deterministic:

| Location | Duration | Better alternative |
|----------|----------|--------------------|
| `beforeAll` final scroll | 1500ms | `waitForSelector('.cm-image-widget')` |
| Test 2 after switching to preview | 2000ms | `waitForSelector('.md-preview img')` |
| Test 3 after inserting broken image | 3000ms | `waitForSelector('.cm-image-error')` |
| Test 4 after moving cursor away | 1000ms + 1000ms | Near-instant decoration rebuild |

### 3. afterAll cleanup is fragile (severity: should-fix)

The `afterAll` dispatches `Cmd+W` via `document.dispatchEvent(new KeyboardEvent(...))` to close the tab. This is brittle because document-level KeyboardEvent dispatch may not be handled by the tab system. The canvas-undo-scope spec shows the correct pattern: use store imports (`useTabStore.getState().closeTab(...)`) for reliable cleanup.

The trailing `clickFolder(client, "Concepts")` is also fragile. Since `clickFolder` toggles, it collapses or expands depending on current state. Cleanup should check state before toggling.

### 4. No file resource isolation (severity: should-fix)

Test 3 modifies `Bayesian Networks.md` by inserting broken image syntax. The canvas-undo-scope spec also references this file as its `notePath`. Per the extension guide: "Different specs must use different files." If test 3's cleanup fails, the other spec opens a modified file.

The spec should either use a dedicated test note or restore from `seed/` in `afterAll` (the pattern used by `canvas-undo-scope.spec.ts`).

### 5. Missing scenario: external URL images (severity: suggestion)

No test for `![alt](https://example.com/image.png)`. Markdown notes can contain external image links. The expected behavior should be verified.

### 6. Missing scenario: image load verification (severity: suggestion)

Test 1 asserts the `<img>` exists with correct `src` and `alt`, but does not verify the image actually loaded. Checking `img.naturalWidth > 0` or `img.complete === true` would confirm the asset protocol served real image bytes.

### 7. `content.cmTile` is an undocumented internal (severity: suggestion)

Tests 3 and 4 access `content.cmTile.view` to get the CodeMirror EditorView. If renamed, three tests break silently (they return `'NO_VIEW'` but the test never asserts on the setup step's return value). Either assert the setup succeeded or use `EditorView.findFromDOM`.

### 8. Missing scenario: cache clearing on note switch (severity: suggestion)

`clearImageCache()` is a module-level singleton. No test verifies that switching away from a note and back produces correct widgets rather than stale cache entries.

## Summary

| Severity | Count | Key items |
|----------|-------|-----------|
| should-fix | 4 | Non-self-contained tests, excessive sleeps, fragile cleanup, no file restoration |
| suggestion | 4 | External URLs, load verification, cmTile brittleness, cache clearing |
| blocker | 0 | |

The tests verify the right scenarios (edit mode widget, preview rendering, error state, cursor-aware hiding). The main concerns are reliability: inter-test dependencies and sleep-based waits will cause intermittent failures as the suite grows.

---

