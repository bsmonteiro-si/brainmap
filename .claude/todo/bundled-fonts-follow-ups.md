# Bundled font presets: follow-ups

Left open by the font bundling change on 2026-12-12.

- Fonts were not verified in the WKWebView because the tauri-mcp bridge failed to connect that session. On an isolated instance, pick JetBrains Mono, Monaco and Inter, set markdown bold weight to 600, and confirm rendering with a screenshot and `document.fonts.check("14px 'JetBrains Mono Variable'")`.
- `npx tsc --noEmit` reports about 250 pre-existing errors (MockBridge missing `convertToNote`, `import.meta.env` typing, unused imports), so `scripts/check.sh` fails at the type check regardless of the change being checked.
- DejaVu Sans Mono and Ubuntu Mono ship only 400 and 700 faces, so the "Medium (500)" bold weight renders as regular with them.
