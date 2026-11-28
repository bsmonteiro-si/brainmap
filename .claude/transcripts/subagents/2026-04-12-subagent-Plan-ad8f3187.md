# 2026-04-12 — Subagent Transcript: Plan

**Date:** 2026-04-12 09:54:13
**Agent:** Plan
**Agent ID:** ad8f3187d1609cba5
**Parent Session:** c76db365-ad66-4308-9eee-05733acfae4f

---

## User

I need to plan implementing inline image rendering in the BrainMap markdown editor. Here's the full context:

## Problem
Images in markdown notes (`![alt](path)`) are not displayed in either edit mode or preview mode. The user sees a broken image placeholder.

### Root Cause Analysis

**Preview mode (MarkdownPreview.tsx):**
- Uses ReactMarkdown but has NO custom `img` component override
- Image paths like `figures/fig-1-use-cases.jpg` are relative to the note's directory
- ReactMarkdown renders `<img src="figures/fig-1-use-cases.jpg">` which resolves relative to the web server root, not the workspace/note directory
- Fix: Add an `img` component that resolves the path relative to the note directory, calls `resolveImagePath` API, then uses `convertFileSrc` for Tauri asset protocol

**Edit mode (cmMarkdownDecorations.ts):**
- Only dims the URL portion of `![alt](url)` when cursor is on a different line
- No inline image preview widget exists
- User wants images displayed after their paragraph (below the `![alt](url)` line) in edit mode
- Fix: Create a new `cmImageDecorations.ts` with an async image widget following the mermaid pattern

## Existing Code to Reuse

1. **`resolveNotePath(currentNotePath, linkTarget)`** in `utils/resolveNotePath.ts`: Resolves relative paths against a note's directory to get workspace-relative paths. Works for images too.

2. **`api.resolveImagePath(path)`** in `api/types.ts` line 113: Takes workspace-relative path, returns `{ path, absolute_path, size_bytes }`. Already validates extension, file existence, size.

3. **`convertFileSrc(absolutePath)`** from `@tauri-apps/api/core`: Converts absolute path to Tauri's `asset://` protocol URL.

4. **ImageViewer.tsx**: Full image viewer component that already does path resolution + convertFileSrc. Can reference its pattern.

5. **cmMermaidDecorations.ts**: Canonical pattern for async cursor-aware CodeMirror widgets with caching.

6. **`scanFencedBlocks`** and the mermaid StateField/updateListener pattern.

## Architecture

### Preview Mode Fix (MarkdownPreview.tsx)
- Add `img` component to the `components` useMemo
- Takes `src` and `alt` props from ReactMarkdown
- Uses `resolveNotePath(notePath, src)` to get workspace-relative path
- Calls `api.resolveImagePath(resolvedPath)` to validate and get absolute path
- Converts to asset URL via `convertFileSrc`
- Renders `<img>` with resolved URL
- Shows loading/error states
- This is a React component, so it can use useState/useEffect

### Edit Mode Fix (cmImageDecorations.ts)
- New file following the mermaid widget pattern
- Parse `Image` nodes from the Lezer markdown syntax tree (already detected in cmMarkdownDecorations.ts)
- Extract the URL from the image syntax
- When cursor is NOT on the image line: show a block widget BELOW the image line (not replacing it) that renders the image
- Async resolution: resolve path via API, cache the result
- Widget shows loading state, then the image, or an error
- Cache keyed by (notePath + imageUrl) since the same relative URL resolves differently per note

Key difference from mermaid: mermaid uses `Decoration.replace()` to replace the entire fenced block. For images, we should use `Decoration.widget({ block: true })` placed AFTER the image line, so the markdown syntax stays visible and the preview appears below it.

### Seed Dataset Changes
- Add a test image file (e.g., `seed/assets/test-image.png`)
- Add image references to an existing seed note (e.g., `seed/Concepts/Artificial Intelligence.md`)
- This enables manual testing and E2E testing

### E2E Tests
- Test that images render in both edit and preview mode
- Test broken image paths show error state
- Test relative path resolution from different note directories

## Key Constraints
- SVG security: render via `<img>` only, never `<object>`/`<embed>`
- Stale async guard: check current note path before applying state
- Never add margin/padding to `.cm-line` elements
- Use block widget decorations with `estimatedHeight` getter
- Max 100MB image file size (already enforced by backend)
- The image widget in edit mode should NOT replace the markdown syntax, only add a preview below it

## Files to Modify/Create
1. `crates/app/src/components/Editor/MarkdownPreview.tsx` - Add `img` component
2. `crates/app/src/components/Editor/cmImageDecorations.ts` - NEW: Edit mode image widget
3. `crates/app/src/components/Editor/MarkdownEditor.tsx` - Register image decorations
4. `crates/app/src/App.css` - Styles for image widget
5. `seed/assets/test-image.png` - Test image file
6. Modify a seed note to include image reference
7. E2E test file(s)
8. Unit tests for the new code

Please provide a detailed implementation plan with clear steps.

---

## Assistant



I'll explore the codebase to understand the existing patterns and validate the proposed architecture before creating a detailed plan.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls /Users/bsmonteiro/Desktop/Personal/brainmap/"}`

---

## Assistant

### Tool Calls

- **Glob**: `{"pattern":"**/cmMermaid*","path":"/Users/bsmonteiro/Desktop/Personal/brainmap"}`

---

## Assistant

### Tool Calls

- **Glob**: `{"pattern":"**/MarkdownPreview.tsx","path":"/Users/bsmonteiro/Desktop/Personal/brainmap"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cmMermaidDecorations.ts"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownPreview.tsx"}`

---

## Assistant

### Tool Calls

- **Glob**: `{"pattern":"**/ImageViewer*","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/ImageViewer.tsx"}`

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"resolveImagePath","output_mode":"content","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src"}`

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"resolveNotePath","output_mode":"content","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/utils/resolveNotePath.ts"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/utils/resolveNotePath.ts"}`

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"cmMarkdownDecorations|cmImageDecoration|Image","output_mode":"content","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownEditor.tsx"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cmMarkdownDecorations.ts","limit":50}`

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"Image|image|!\\[","output_mode":"content","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cmMarkdownDecorations.ts","head_limit":40}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownEditor.tsx","limit":80}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cmMarkdownDecorations.ts","offset":430,"limit":30}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownEditor.tsx","offset":80,"limit":120}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownEditor.tsx","offset":195,"limit":80}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/api/types.ts","offset":105,"limit":20}`

---

## Assistant

Now let me check the seed directory and existing test patterns.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls /Users/bsmonteiro/Desktop/Personal/brainmap/seed/"}`

---

## Assistant

### Tool Calls

- **Glob**: `{"pattern":"**/cmMermaidDecorations.test.ts","path":"/Users/bsmonteiro/Desktop/Personal/brainmap"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls /Users/bsmonteiro/Desktop/Personal/brainmap/tests/"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cmMermaidDecorations.test.ts","limit":60}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls /Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/"}`

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"cm-image|cm-mermaid|image-widget|image-preview","output_mode":"content","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/App.css","head_limit":20}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/App.css","offset":1370,"limit":30}`

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"getAPI|apiBridge|bridge","output_mode":"content","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/api/bridge.ts"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/api/mock/index.ts","offset":310,"limit":20}`

---

## Assistant

Now let me check how `notePath` is passed to the edit mode extensions to understand how to thread it into the image decorations.

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"notePath","output_mode":"content","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cmLinkNavigation.ts","head_limit":20}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cmLinkNavigation.ts","limit":30}`

---

## Assistant

Now I have a thorough understanding of the codebase. Let me check one more thing -- how the E2E tests work.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/file-tree.spec.ts","limit":40}`

---

## Assistant

I now have a complete picture. Here is the detailed implementation plan.

---

## Implementation Plan: Inline Image Rendering in BrainMap Markdown Editor

### Overview

This plan addresses two distinct rendering paths -- preview mode (React/ReactMarkdown) and edit mode (CodeMirror 6 decorations) -- plus seed data and tests. The plan follows existing patterns closely: `ImageViewer.tsx` for path resolution, `cmMermaidDecorations.ts` for the async cursor-aware widget architecture.

---

### Phase 1: Preview Mode Fix (MarkdownPreview.tsx)

**File:** `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownPreview.tsx`

**What to do:** Add an `img` component override to the `components` useMemo (line 215), alongside the existing `a`, `blockquote`, `pre`, and `code` overrides.

**Implementation details:**

1. Create a small inner component `MarkdownImage` (defined above the `MarkdownPreview` function, or inline within the useMemo). It receives `src` and `alt` from ReactMarkdown.

2. The component uses `useState` for three states: `loading`, `resolvedSrc`, `error`.

3. In a `useEffect` keyed on `[src, notePath]`:
   - Call `resolveNotePath(notePath, src)` to get the workspace-relative path.
   - Call `api.resolveImagePath(resolvedPath)` to validate the file and get `absolute_path`.
   - Call `convertFileSrc(absolute_path)` (guarded by `__TAURI_INTERNALS__` check, same pattern as `ImageViewer.tsx` lines 50-55).
   - Set `resolvedSrc` on success, `error` on failure.
   - Use a `cancelled` flag for stale-async guard.

4. Render:
   - Loading: a placeholder `<span>` with muted text.
   - Error: a styled error block showing the filename and error message.
   - Success: `<img src={resolvedSrc} alt={alt} style={{ maxWidth: '100%' }} />` -- always via `<img>` for SVG security.

5. Add the component to the `components` object: `img: MarkdownImage`. Since `notePath` is captured by the useMemo closure (it's already a dependency at line 345), the component will have access to it.

**Imports to add:** `getAPI` from `../../api/bridge`, and a dynamic import for `convertFileSrc` from `@tauri-apps/api/core` (same lazy pattern as ImageViewer).

---

### Phase 2: Edit Mode Image Widget (cmImageDecorations.ts) -- NEW FILE

**File:** `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cmImageDecorations.ts`

This is the most complex part. Follow the `cmMermaidDecorations.ts` pattern precisely.

#### 2a. Cache and async resolution

- Define a cache: `Map<string, CacheEntry>` where the key is `notePath + "\0" + relativeUrl` and `CacheEntry` is `{ assetUrl: string } | { error: string }`.
- Define a `pendingResolves` set to prevent duplicate in-flight requests.
- `resolveImage(notePath, relUrl, view)` async function:
  1. Compute cache key.
  2. If cached or pending, return early.
  3. Add to pending set.
  4. Call `resolveNotePath(notePath, relUrl)` to get workspace-relative path.
  5. Call `api.resolveImagePath(wsRelPath)` to get `absolute_path`.
  6. Call `convertFileSrc(absolute_path)` for the asset URL.
  7. Store result in cache (success or error).
  8. Remove from pending.
  9. Dispatch `imageRenderEffect` to trigger decoration rebuild.
  10. Wrap the dispatch in try/catch for destroyed views.
- Cache eviction: same as mermaid -- cap at 50, evict oldest.

#### 2b. ImageWidget (extends WidgetType)

- Constructor takes: `relUrl: string`, `altText: string`, `cached: CacheEntry | undefined`.
- `eq()`: compare `relUrl` and cache state (same pattern as `MermaidWidget.eq()`).
- `toDOM()`: create a `<div class="cm-image-widget">`:
  - If not cached: render `<div class="cm-image-loading">Loading image...</div>`.
  - If error: render `<div class="cm-image-error">` with filename and error message.
  - If success: render `<img src={cached.assetUrl} alt={altText} class="cm-image-preview" draggable="false">` -- max-width 100%, rendered via `<img>` only.
- `estimatedHeight`: return 200.
- `ignoreEvent()`: return false.

#### 2c. Building decorations (StateField)

- Define `StateEffect<null>` named `imageRenderEffect`.
- `buildImageDecos(state, cursorLine, notePath)`:
  1. Walk the Lezer syntax tree looking for `Image` nodes (same approach as `cmMarkdownDecorations.ts` line 439).
  2. For each `Image` node:
     - Get the line number. If cursor is on this line, skip (show raw markdown).
     - Parse the image syntax to extract `alt` and `url` from `![alt](url)`.
     - Look up cache entry using `notePath + "\0" + url`.
     - If not cached, add to `pendingSources` array.
     - Create `Decoration.widget({ widget: new ImageWidget(...), block: true, side: 1 })` and place it at the **end** of the image line (`doc.lineAt(node.to).to`). The `side: 1` ensures it appears after the line content. This is the key difference from mermaid which uses `Decoration.replace()`.
  3. Sort decorations by position and build via `RangeSetBuilder`.

- **Important:** Use `Decoration.widget` with `block: true` placed at `line.to`, NOT `Decoration.replace`. This keeps the `![alt](url)` syntax visible and puts the preview below it.

#### 2d. StateField and updateListener

- StateField stores `{ cursorLine, decos, notePath }`.
- Update triggers on: doc change, cursor line change, or `imageRenderEffect`.
- Provide decorations via `EditorView.decorations.from()`.
- `createImageListener(notePath)`: processes `pendingSources`, calls `resolveImage()` for each.

#### 2e. Export and cache clearing

- Export `imageDecorations(notePath: string, isDark: boolean): Extension` -- returns `[field, listener]`.
- Export `clearImageCache()` for use on note/theme changes.

#### 2f. Parsing image syntax from Lezer tree

The Lezer markdown parser already recognizes `Image` nodes. Inside the node, child nodes include:
- `![` marker
- `alt text` 
- `](url)`

Extract URL by slicing the document text for the node and using regex: `!\[([^\]]*)\]\(([^)]*)\)`.

---

### Phase 3: Register Image Decorations in MarkdownEditor.tsx

**File:** `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownEditor.tsx`

1. Import `imageDecorations` and `clearImageCache` from `./cmImageDecorations`.
2. In the extensions array (around line 167, after `mermaidDecorations(isDark)`), add:
   ```
   imageDecorations(notePath),
   ```
3. Call `clearImageCache()` alongside `clearMermaidCache()` at line 146 when recreating the editor.

---

### Phase 4: CSS Styles

**File:** `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/App.css`

Add styles after the mermaid widget styles (around line 1396), following the same naming pattern:

```css
/* -- Inline image widget (CodeMirror) -- */
.editor-body .cm-editor .cm-image-widget {
  padding: 8px 4px;
  text-align: center;
}
.editor-body .cm-editor .cm-image-widget .cm-image-preview {
  max-width: 100%;
  height: auto;
  border-radius: 4px;
}
.editor-body .cm-editor .cm-image-loading {
  color: var(--text-muted);
  font-style: italic;
  padding: 20px;
}
.editor-body .cm-editor .cm-image-error {
  color: var(--danger);
  font-size: 0.85em;
  padding: 8px;
  background: color-mix(in srgb, var(--danger) 8%, transparent);
  border-radius: 4px;
  text-align: left;
}
```

For preview mode, add similar styles scoped to `.md-preview img`.

---

### Phase 5: Seed Data

1. **Create** `/Users/bsmonteiro/Desktop/Personal/brainmap/seed/assets/test-image.png` -- a small test PNG (can be a 1x1 pixel or a simple diagram).

2. **Modify** an existing seed note, e.g., `/Users/bsmonteiro/Desktop/Personal/brainmap/seed/Concepts/Artificial Intelligence.md` -- add an image reference line like:
   ```markdown
   ![Test diagram](../assets/test-image.png)
   ```
   This tests relative path resolution from a subdirectory.

---

### Phase 6: Unit Tests

**File:** `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cmImageDecorations.test.ts` (NEW)

Follow the pattern from `cmMermaidDecorations.test.ts`:

1. Test image syntax parsing: verify `Image` nodes are found in the Lezer tree and URL/alt extraction works for various formats:
   - `![alt](path.png)` 
   - `![](path.png)` (empty alt)
   - `![alt with spaces](path/to/image.jpg)`

2. Test `ImageWidget.eq()`: verify equality checks on `relUrl` and cache state.

3. Test cache keying: verify that the same relative URL with different `notePath` values produces different cache keys.

4. Test decoration placement: verify decorations are placed at `line.to` (not replacing the line) and only when cursor is on a different line.

---

### Phase 7: E2E Tests

**File:** `/Users/bsmonteiro/Desktop/Personal/brainmap/tests/e2e/image-rendering.spec.ts` (NEW)

Follow the pattern from `file-tree.spec.ts`:

1. Open a note containing an image reference.
2. Verify the image element renders in preview mode (query for `img` inside `.md-preview`).
3. Verify the image widget renders in edit mode (query for `.cm-image-widget`).
4. Test a broken image path shows the error state.
5. Test that switching between notes clears/rebuilds image widgets correctly.

---

### Key Architectural Decisions

1. **Widget placement (block widget vs. replace):** Unlike mermaid which replaces the entire fenced block, image decorations use `Decoration.widget({ block: true, side: 1 })` placed at the end of the image line. This keeps the markdown syntax visible while showing the preview below. This is intentional -- users need to see and edit the `![alt](url)` syntax.

2. **Cache key includes notePath:** The same relative URL `figures/diagram.png` resolves to different absolute paths depending on which note references it. The cache key must be `notePath + "\0" + relativeUrl`.

3. **SVG security:** Both preview mode and edit mode render images exclusively via `<img>` tags. Never `<object>`, `<embed>`, or `dangerouslySetInnerHTML` with SVG content.

4. **Stale async guard:** Both the React `useEffect` (preview mode) and the CodeMirror dispatch (edit mode) guard against stale results -- the React component uses a `cancelled` flag, the CM extension wraps dispatch in try/catch.

5. **No `.cm-line` modification:** The widget is a block decoration, not a line decoration. It does not add margin/padding to any `.cm-line` element.

---

### Implementation Order

1. Phase 1 (Preview mode) -- fastest win, purely React, low risk.
2. Phase 4 (CSS) -- needed for both modes.
3. Phase 2 (Edit mode widget) -- most complex, core of the feature.
4. Phase 3 (Register in editor) -- trivial once Phase 2 is done.
5. Phase 5 (Seed data) -- needed for manual testing.
6. Phase 6 (Unit tests) -- can be written alongside Phase 2.
7. Phase 7 (E2E tests) -- final validation.

---

### Critical Files for Implementation
- `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownPreview.tsx`
- `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cmImageDecorations.ts` (NEW)
- `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownEditor.tsx`
- `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cmMermaidDecorations.ts` (reference pattern)
- `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/App.css`

---

