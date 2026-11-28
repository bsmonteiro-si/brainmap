# 2026-04-12 — Subagent Transcript: Explore

**Date:** 2026-04-12 09:47:35
**Agent:** Explore
**Agent ID:** a79df4dcadadcdd7f
**Parent Session:** c76db365-ad66-4308-9eee-05733acfae4f

---

## User

I need to understand how markdown images are rendered in the BrainMap CodeMirror editor. Specifically:

1. Find all CodeMirror extensions/decorations related to image rendering (look in `crates/app/src/` for files related to CodeMirror widgets, decorations, preview, or image handling)
2. Find how images are parsed from markdown (both `![alt](path)` syntax and any Obsidian-style `![[image]]` syntax)
3. Find the preview mode vs edit mode rendering logic
4. Look for any image-related widget decorations or replace decorations
5. Check if there's any asset/image resolution logic (converting relative paths to absolute paths or asset URLs)
6. Look at `crates/core/src/parser.rs` for how images are parsed at the Rust level

Be thorough - search for "image", "img", "ImageWidget", "preview", "decoration" across the frontend source. Also check `docs/extension-guides/add-cm-preview-widget.md` for the widget pattern.

---

## Assistant

I'll help you understand how markdown images are rendered in the BrainMap CodeMirror editor. Let me start by exploring the structure and searching for relevant files.

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap -type f -name \"*.rs\" -o -name \"*.ts\" -o -name \"*.tsx\" | head -30"}`

---

## Assistant

Let me search for the source files in crates/app and crates/core more specifically:

---

## Assistant

### Tool Calls

- **Glob**: `{"pattern":"crates/app/src/**/*.ts"}`

---

## Assistant

### Tool Calls

- **Glob**: `{"pattern":"crates/app/src/**/*.tsx"}`

---

## Assistant

### Tool Calls

- **Glob**: `{"pattern":"crates/core/src/**/*.rs"}`

---

## Assistant

Now let me search for image-related code across these directories:

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"image|Image","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor","type":"ts","output_mode":"files_with_matches"}`

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"image|Image","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor","type":"tsx","output_mode":"files_with_matches"}`

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"decoration|widget|preview","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor","type":"ts","output_mode":"files_with_matches"}`

---

## Assistant

Let me also search for image-related patterns in the parser:

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"image|Image|img|!\\\\[|\\\\!\\\\[\\\\[","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src","type":"rs","output_mode":"files_with_matches"}`

---

## Assistant

### Tool Calls

- **Glob**: `{"pattern":"docs/extension-guides/add-cm-preview-widget.md"}`

---

## Assistant

Good! Now let me read the key files I've identified:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/ImageViewer.tsx"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cmMarkdownDecorations.ts"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/docs/extension-guides/add-cm-preview-widget.md"}`

---

## Assistant

Now let me search for more specific image handling code and the MarkdownPreview component:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownPreview.tsx","limit":100}`

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"img|image|Image|!\\\\[","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor","type":"ts","output_mode":"content","head_limit":50}`

---

## Assistant

Let me continue reading MarkdownPreview and search more specifically:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownPreview.tsx","offset":100,"limit":250}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -r \"resolveImagePath\\|Image\\|img\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/api --include=\"*.ts\" --include=\"*.tsx\" | head -20"}`

---

## Assistant

Good! Let me now look at the API bridge and parser:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/api/types.ts","limit":150}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/api/tauri.ts","limit":100}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/parser.rs","limit":200}`

---

## Assistant

Now let me search for image parsing patterns and check the MarkdownEditor for how it loads extensions:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -r \"\\\\!\\\\[\\\\|Image\\|image\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownEditor.tsx | head -20"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownEditor.tsx","limit":300}`

---

## Assistant

Now let me look at the Rust side for image handling and check if there's any Obsidian syntax support:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -r \"resolve_image_path\\|Image\\|img\\|\\\\!\\\\[\\\\[\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src --include=\"*.rs\" | head -30"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap/crates -name \"*.rs\" -type f | xargs grep -l \"resolve_image_path\" | head -5"}`

---

## Assistant

Let me read the handler code:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -A 30 \"handle_resolve_image_path\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -B 5 -A 20 \"pub fn resolve_image_path\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/commands.rs"}`

---

## Assistant

Now let me search for how images are rendered in the markdown preview and check if there's Obsidian syntax support:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -r \"img\\|Image\\|renderImage\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownPreview.tsx | head -20"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownPreview.tsx","offset":330,"limit":100}`

---

## Assistant

Let me search for Obsidian syntax support and check what remark plugins are used:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -r \"\\\\!\\\\[\\\\[\\\\|obsidian\\|Obsidian\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src --include=\"*.ts\" --include=\"*.tsx\" | head -20"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls -la /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/remark* 2>/dev/null || echo \"No remark files found, searching...\""}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor -name \"remark*\" -type f"}`

---

## Assistant

Let me check the README or any documentation about markdown parsing and look at the Lezer grammar:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -r \"image\\|Image\\|img\\|\\\\!\\\\[\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/*.ts | grep -i \"image\\|img\" | head -30"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -B 5 -A 15 \"if (node.name === \\\"Image\\\")\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cmMarkdownDecorations.ts"}`

---

## Assistant

Perfect! Now let me check if there's any image widget rendering in the editor:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -r \"img\\|Image\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/*.test.ts | grep -i image"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cmMarkdownDecorations.test.ts","limit":150}`

---

## Assistant

Let me check for CSS styling related to images and search for how image nodes are styled:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -r \"cm-image\\|image-\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src --include=\"*.css\" | head -30"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -B 3 -A 3 \"imageUrlMark\\|cm-image-url\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/App.css"}`

---

## Assistant

Perfect! Now let me check the MarkdownPreview for image rendering and look at react-markdown configuration:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownPreview.tsx","offset":345,"limit":30}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -r \"components\\\\.img\\|img:\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownPreview.tsx"}`

---

## Assistant

Let me check the full MarkdownPreview file to see if there's an img component override:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"wc -l /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownPreview.tsx"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownPreview.tsx","offset":340}`

---

## Assistant

Now let me search for any image widget decoration in edit mode:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -r \"Image\\|widget\\|Widget\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cm*.ts | grep -i \"image\\|img\" | head -20"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor -name \"*mage*\" -type f"}`

---

## Assistant

Perfect! Now let me create a comprehensive summary. Let me also check if there's any documentation about the architecture:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap -name \"*.md\" -path \"*docs*\" -o -name \"README.md\" | head -10"}`

---

## Assistant

Let me check for image handling in test files:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/ImageViewer.test.tsx"}`

---

## Assistant

Perfect! Now I have a comprehensive understanding. Let me create a final summary report.

## Summary: Markdown Image Rendering in BrainMap CodeMirror Editor

Based on my thorough exploration of the BrainMap codebase, here's how markdown images are rendered:

### 1. **Image Parsing (Rust/Parser Level)**

**File**: `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/core/src/parser.rs`

- BrainMap's core parser does NOT parse images at the Rust level. It only extracts inline links (markdown links to `.md` files) via the regex: `\[([^\]]*)\]\(([^)]+\.md)\)`
- Images are NOT extracted as separate entities in the frontmatter or model
- **Obsidian-style `![[image]]` syntax is NOT supported** — only standard markdown `![alt](path)` syntax is parsed

### 2. **Markdown Syntax Parsing (CodeMirror - Edit Mode)**

**File**: `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownEditor.tsx`

- Uses `@codemirror/lang-markdown` with `@lezer/markdown` GFM grammar
- The Lezer grammar automatically detects image nodes with `node.name === "Image"`
- Images follow standard markdown syntax: `![alt text](path/to/image.png)`
- **No widget preview in edit mode** — images are not replaced with visual previews while editing

### 3. **Image Decoration (Edit Mode)**

**File**: `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cmMarkdownDecorations.ts` (lines 438-451)

- **Decoration type**: Mark-based decoration (not a widget)
- **CSS class**: `cm-image-url`
- **Behavior**: Dims the URL portion `](path)` with `opacity: 0.4` and `font-size: 0.85em`
- **Cursor-aware**: When cursor is on the same line as the image, dimming is removed (allows easy editing of the URL)
- **CSS location**: `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/App.css`

```typescript
const imageUrlMark = Decoration.mark({ class: "cm-image-url" });

// In tree walk (lines 439-451):
if (node.name === "Image") {
  const imgLine = doc.lineAt(node.from).number;
  if (imgLine !== cursorLine) {
    // Find the URL part: everything from the `(` after `]` to closing `)`
    const text = state.sliceDoc(node.from, node.to);
    const parenStart = text.indexOf("](");
    if (parenStart >= 0) {
      const urlFrom = node.from + parenStart + 1; // the `(`
      decos.push({ from: urlFrom, to: node.to, deco: imageUrlMark });
    }
  }
  return false;
}
```

### 4. **Image Resolution (Backend API)**

**Files**:
- `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/api/types.ts` (line 113)
- `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs`
- `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/commands.rs`

**API Contract**: `resolveImagePath(path: string): Promise<PdfMetaDto>`

**Rust Handler** (`handle_resolve_image_path`):
- Validates relative path against workspace root
- Supports extensions: `["png", "jpg", "jpeg", "gif", "svg", "webp", "ico", "bmp"]`
- Returns metadata:
  - `path`: Input relative path
  - `absolute_path`: Full filesystem path
  - `size_bytes`: File size
- **Max file size**: 100 MB
- Converts to Tauri asset protocol URL via `convertFileSrc()` for Tauri security

### 5. **Image Rendering in Preview Mode**

**File**: `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownPreview.tsx`

- Uses `ReactMarkdown` with `react-markdown` v10+
- **NO custom image component override** — renders images using browser's default `<img>` handling
- Image paths are passed through as-is to the markdown parser
- GFM (GitHub Flavored Markdown) plugin handles standard markdown images: `![alt](url)`

### 6. **Standalone Image Viewer (Tab Mode)**

**Files**:
- `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/ImageViewer.tsx`
- `/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/ImageViewer.test.tsx`

When images are opened as separate tabs:
- Calls `api.resolveImagePath(path)` to get metadata
- Converts relative paths to Tauri asset protocol URLs via `convertFileSrc()`
- Features:
  - Zoom in/out (keyboard: Ctrl+Wheel, buttons: +/-)
  - Pan (drag with mouse)
  - Reset zoom button
  - Displays: filename, dimensions, file size
  - Error handling for missing/invalid files
  - SVG security: renders only via `<img>`, never `<object>/<embed>/<iframe>`

### 7. **Widget Pattern Documentation**

**File**: `/Users/bsmonteiro/Desktop/Personal/brainmap/docs/extension-guides/add-cm-preview-widget.md`

This guide documents how to create cursor-aware preview widgets (like the Mermaid and table widgets). **Images are NOT implemented as widgets** — they use simple mark decorations instead. The guide shows that implementing an image preview widget would require:
- A `WidgetType` class extending CodeMirror's widget system
- Async rendering with caching
- Cursor-aware hiding (show raw markdown when cursor inside, show preview when outside)

### 8. **Asset Path Resolution**

- **Frontend**: Uses Tauri's `convertFileSrc()` API to convert file paths to the `asset://` protocol
- **Backend**: Validates paths are within workspace root using `validate_relative_path()`
- **Relative path handling**: Implicit — paths are resolved relative to workspace root
- **No explicit asset server**: Uses Tauri's built-in asset protocol for security isolation

### Key Implementation Details

| Aspect | Implementation |
|--------|-----------------|
| **Syntax Support** | Standard markdown `![alt](path)` only; NO Obsidian `![[image]]` |
| **Edit Mode Display** | Mark decoration with URL dimming; NO visual preview |
| **Preview Mode Display** | Browser default rendering via `ReactMarkdown` |
| **Path Resolution** | Relative to workspace root; converted to Tauri asset URLs |
| **Caching** | Via Tauri's asset protocol (HTTP-like caching) |
| **Security** | SVG rendered via `<img>` only to prevent XSS; file size limit 100MB |
| **Widget Pattern** | Not used for images (uses simpler mark decoration) |

This design keeps image rendering lightweight in the editor while providing full functionality in preview and dedicated viewer modes.

---

