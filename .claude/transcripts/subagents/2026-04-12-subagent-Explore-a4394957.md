# 2026-04-12 — Subagent Transcript: Explore

**Date:** 2026-04-12 09:49:31
**Agent:** Explore
**Agent ID:** a4394957a559cf509
**Parent Session:** c76db365-ad66-4308-9eee-05733acfae4f

---

## User

I need to understand how MarkdownPreview.tsx handles images and how the editor toggle between edit/preview works.

1. Read `crates/app/src/components/Editor/MarkdownPreview.tsx` fully - I need to see how ReactMarkdown handles image paths, especially relative paths. Does it use custom renderers for images? How does it resolve paths relative to the workspace root?
2. Read `crates/app/src/components/Editor/MarkdownEditor.tsx` fully - how does edit mode work, and is there any image preview widget?
3. Check the existing CM preview widgets (Mermaid, table) to understand the pattern: search for files in `crates/app/src/components/Editor/` related to widgets or previews
4. Read `docs/extension-guides/add-cm-preview-widget.md` for the widget creation pattern
5. Check what seed/ dataset files contain images - look at `.md` files in seed/ for image references `![`

I need to understand exactly what's broken: are images just not showing inline in edit mode, or are they also broken in preview mode?

---

## Assistant

I'll help you understand how MarkdownPreview.tsx handles images and the editor toggle mechanism. Let me start by exploring the codebase systematically.

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownPreview.tsx"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownEditor.tsx"}`

---

## Assistant

### Tool Calls

- **Glob**: `{"pattern":"crates/app/src/components/Editor/**/*widget*"}`

---

## Assistant

### Tool Calls

- **Glob**: `{"pattern":"crates/app/src/components/Editor/**/*preview*"}`

---

## Assistant

Let me continue searching for the preview widgets and documentation:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor -type f -name \"*.ts\" -o -name \"*.tsx\" | head -20"}`

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"preview.*widget|widget.*preview","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor","output_mode":"files_with_matches"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/docs/extension-guides/add-cm-preview-widget.md"}`

---

## Assistant

Now let me check the Mermaid and table widget implementations, and search for image references:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cmMermaidDecorations.ts","limit":150}`

---

## Assistant

### Tool Calls

- **Grep**: `{"pattern":"TableWidget","path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor","output_mode":"files_with_matches"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -r \"!\\[\" /Users/bsmonteiro/Desktop/Personal/brainmap/seed --include=\"*.md\" | head -10"}`

---

## Assistant

Let me search for image files and image handling:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap/seed -name \"*.md\" -exec grep -l \"!\\[\" {} \\;"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"head -50 /Users/bsmonteiro/Desktop/Personal/brainmap/seed/example.md"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/ImageViewer.tsx"}`

---

## Assistant

Let me check the structure and find image examples:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap -type d -name seed"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls -la /Users/bsmonteiro/Desktop/Personal/brainmap/ | grep -E \"^d\" | head -20"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -r \"!\\[\" /Users/bsmonteiro/Desktop/Personal/brainmap/seed --include=\"*.md\" 2>/dev/null | head -20"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/ImageViewer.tsx"}`

---

## Assistant

Now let me check how MarkdownPreview handles images and look at the resolveNotePath utility:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"img\\|image\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownPreview.tsx"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/utils/resolveNotePath.ts"}`

---

## Assistant

Now let me look for where images might be handled in preview or editor, and check if there's an image widget:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -rn \"img\\|image\\|resolveImagePath\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor --include=\"*.ts\" --include=\"*.tsx\" | grep -v test | head -30"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -rn \"resolveImagePath\\|resolve.*image\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src --include=\"*.ts\" --include=\"*.tsx\" | head -20"}`

---

## Assistant

Let me check if there's image decoration/widget handling in the markdown editor decorations:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cmMarkdownDecorations.ts","limit":200}`

---

## Assistant

Let me continue reading the markdown decorations file to see if there's image handling:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"image\\|img\\|!\\[\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cmMarkdownDecorations.ts"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"dim\\|!\\\\[\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cmMarkdownDecorations.ts"}`

---

## Assistant

Good! Now let me see the image URL handling code more closely:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cmMarkdownDecorations.ts","offset":430,"limit":100}`

---

## Assistant

Perfect! Now let me check the MarkdownPreview to see how images are rendered there:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -A 20 \"components = useMemo\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownPreview.tsx | grep -i \"img\\|image\\|href\""}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -n \"ReactMarkdown\\|components:\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownPreview.tsx"}`

---

## Assistant

Let me check the API types to understand what the image path resolution returns:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/api/types.ts"}`

---

## Assistant

Now let me check the Rust side to understand how image paths are resolved:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap/crates -name \"*.rs\" -exec grep -l \"resolve_image_path\\|resolveImagePath\" {} \\;"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -rn \"handle_resolve_image_path\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates --include=\"*.rs\" | head -5"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src-tauri/src/handlers.rs","offset":432,"limit":50}`

---

## Assistant

Perfect! Now let me check what the issue might be by looking at how images are currently rendered in MarkdownPreview:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -B5 -A15 \"components = useMemo\" /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownPreview.tsx | head -40"}`

---

## Assistant

Let me search for the full components object definition:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"awk '/const components = useMemo/,/\\}\\),/' /Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/MarkdownPreview.tsx | head -200"}`

---

## Assistant

Excellent! I can see the components object doesn't have an `img` renderer. Now let me check if there are any tests with image references to understand what files might have images:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap -type f \\( -name \"*.md\" -o -name \"*.txt\" \\) -exec grep -l \"!\\[\" {} \\; 2>/dev/null"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"ls -la /Users/bsmonteiro/Desktop/Personal/brainmap/seed/ | head -20"}`

---

## Assistant

Now let me check what markdown files are in the seed with images:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap/seed -name \"*.md\" -type f 2>/dev/null | head -20"}`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep -r \"!\\[\" /Users/bsmonteiro/Desktop/Personal/brainmap/seed --include=\"*.md\" 2>/dev/null | head -5"}`

---

## Assistant

Let me look at an actual file with images to see the format:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/seed/People/Judea Pearl.md"}`

---

## Assistant

Let me check a file that I know has images:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"grep \"!\\[\" /Users/bsmonteiro/Desktop/Personal/brainmap/seed/Concepts/Causal\\ Diagrams.md"}`

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/seed/Concepts/Causal Diagrams.md","limit":80}`

---

## Assistant

Let me look for actual image files in the seed directory:

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap/seed -type f \\( -name \"*.png\" -o -name \"*.jpg\" -o -name \"*.jpeg\" -o -name \"*.gif\" -o -name \"*.svg\" -o -name \"*.webp\" \\) 2>/de`

---

## Assistant

### Tool Calls

- **Bash**: `{"command":"find /Users/bsmonteiro/Desktop/Personal/brainmap -type d -name \"assets\" -o -name \"images\" -o -name \"img\" 2>/dev/null | head -10"}`

---

## Assistant

Now let me check a complete example of the mermaid widget pattern to understand it fully:

---

## Assistant

### Tool Calls

- **Read**: `{"file_path":"/Users/bsmonteiro/Desktop/Personal/brainmap/crates/app/src/components/Editor/cmMermaidDecorations.ts","offset":145,"limit":250}`

---

## Assistant

Perfect! Now I have a comprehensive understanding. Let me create a summary document with my findings:

## Summary: Image Handling in BrainMap Editor

Based on my thorough exploration of the codebase, here's what I found about how images are handled and how the editor toggle works:

### **MarkdownPreview.tsx - Image Rendering**

**Current Status:**
- MarkdownPreview uses ReactMarkdown with custom component overrides for links (`a`), blockquotes, code blocks, and mermaid diagrams
- **CRITICAL FINDING: There is NO custom `img` renderer defined in the components object** (lines 215-346)
- This means images fall back to ReactMarkdown's default HTML rendering
- ReactMarkdown's default behavior passes `img` elements through without any path resolution

**How it should work:**
- Images in markdown `![alt](path)` get parsed as `Image` nodes
- ReactMarkdown renders them as `<img src={path} />` using the src directly
- However, BrainMap paths are workspace-relative (e.g., `./assets/diagram.png` or `../images/photo.jpg`)
- These relative paths won't resolve correctly in the browser without backend processing

**What's missing:**
An `img` component override that:
1. Takes the relative path from the markdown
2. Calls `resolveNotePath()` to resolve it relative to the current note's directory (like the link handler does)
3. Calls `api.resolveImagePath()` to validate the file exists and get the absolute path
4. Converts the absolute path to a Tauri asset URL via `convertFileSrc()`
5. Renders the image with the resolved URL

### **MarkdownEditor.tsx - Edit/Preview Toggle**

**How it works:**
- The editor doesn't have a built-in toggle mechanism itself
- The EditorView displays raw markdown source in edit mode
- In `cmMarkdownDecorations.ts` (lines 438-451), the Image node gets a cursor-aware decoration:
  - When cursor is **outside** the image syntax, the URL portion is dimmed with `.cm-image-url` class
  - When cursor is **inside** the image line, the decoration is removed (shows raw markdown)
- **NO preview widget exists for images in edit mode** — unlike mermaid diagrams and tables, images don't get replaced with previews

### **Existing Image Features**

**ImageViewer.tsx** - A dedicated image viewer component (separate from markdown):
- Used for viewing images in a full modal/tab
- Handles zooming, panning, dimensions display
- Calls `api.resolveImagePath(path)` to get absolute paths
- Converts paths to Tauri asset URLs
- Used by the canvas node system, not the markdown editor

**API Bridge (resolveImagePath)**:
- Rust handler in `handlers.rs` (line 432): validates file exists, checks extension against approved IMAGE_EXTS, returns metadata
- Returns `ImageMetaDto`: `{ path, absolute_path, size_bytes }`
- Used by ImageViewer but NOT by MarkdownPreview

### **The Widget Pattern Reference**

For comparison, here's how Mermaid and Tables work (the canonical patterns):

1. **scanFencedBlocks()** in `cmMarkdownDecorations.ts` detects fenced code blocks with `lang` field
2. **Cursor-aware display**: When cursor is outside the block, a WidgetType replaces it with rendered output; inside, raw markdown shows
3. **Async rendering**: Large libraries (mermaid ~2MB) use lazy `import()` with singleton caching
4. **StateField + updateListener pattern**: Pending sources are collected during state updates, then async rendered via the listener
5. **Cache by source text**: Automatic invalidation when content changes
6. **WidgetType.eq()** must compare both source AND cached state, or CM6 won't re-render when async result arrives

### **What's Broken: Images in Preview Mode**

**In MarkdownPreview (read-only preview):**
- No image URL resolution happens
- Relative paths like `./assets/image.png` are passed directly to ReactMarkdown
- ReactMarkdown renders them as `<src="./assets/image.png">` which fails because the browser doesn't know the workspace root

**In MarkdownEditor (edit mode):**
- No preview widget for images (unlike mermaid/tables)
- Only URL dimming decoration when cursor is outside
- Images could be inline-previewed following the mermaid pattern, but aren't implemented

### **Files Involved**

1. **MarkdownPreview.tsx** (lines 215-346) — needs `img` component override
2. **MarkdownEditor.tsx** (lines 145-171) — would register image widget, if it existed
3. **resolveNotePath.ts** — utility for resolving relative links (reusable for images)
4. **API bridge** — `resolveImagePath()` already handles path validation & resolution
5. **cmMermaidDecorations.ts** — canonical widget pattern to follow (lines 1-309)
6. **cmMarkdownDecorations.ts** (lines 438-451) — image URL dimming (minimal, no widget)
7. **App.css** — would need styles for `.cm-image-widget` if inline preview is added

---

