import type { LucideIcon } from "lucide-react";
import { Network, Palette, PanelsTopLeft, Pilcrow, StickyNote, Type } from "lucide-react";

// The single source of truth for what the Settings modal shows: every row's
// label, hint and search keywords, the counts on the Home tiles and in the
// sidebar, and the search index. A section component renders a row with
// <SettingRow id="…">, which reads its label from here, so a row with no entry
// here, or an entry with no row, fails the parity test in
// SettingsModal.test.tsx. See docs/06-architecture.md § Settings modal.

export type SettingsSectionId = "general" | "layout" | "editor" | "formatting" | "graph" | "canvas";

export interface SettingsSection {
  id: SettingsSectionId;
  label: string;
  description: string;
  /** Background of the section's icon tile. Fixed per section, not themed. */
  color: string;
  icon: LucideIcon;
}

export interface SettingEntry {
  id: string;
  section: SettingsSectionId;
  /** Title of the card the row sits in. */
  card: string;
  label: string;
  hint?: string;
  /** Extra search terms that are not in the label, card or section. */
  keywords?: string[];
  /** The row that reveals this one. Search falls back to it while this row is hidden. */
  dependsOn?: string;
}

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  { id: "general", label: "Appearance", description: "Themes, panel overrides and the interface font.", color: "#3b82f6", icon: Palette },
  { id: "editor", label: "Editor", description: "Typeface, code colors, behavior and emphasis.", color: "#8b5cf6", icon: Type },
  { id: "formatting", label: "Formatting", description: "Citations, bullets, arrows and diagrams.", color: "#d97706", icon: Pilcrow },
  { id: "graph", label: "Graph", description: "Node, label and tooltip sizes.", color: "#16a34a", icon: Network },
  { id: "canvas", label: "Canvas", description: "Grid, edges, cards, sticky notes and groups.", color: "#db2777", icon: StickyNote },
  { id: "layout", label: "Layout", description: "Header style, panel splits and the file tree.", color: "#0d9488", icon: PanelsTopLeft },
];

export const SETTINGS: readonly SettingEntry[] = [
  // ── Appearance ──
  { id: "general.theme", section: "general", card: "Theme", label: "Theme", keywords: ["dark", "light", "color", "dracula", "nord", "solarized", "tokyo", "one dark", "system"] },
  { id: "general.filesTheme", section: "general", card: "Panel themes", label: "Files panel", hint: "Theme for the file tree", keywords: ["override"] },
  { id: "general.editorTheme", section: "general", card: "Panel themes", label: "Editor panel", hint: "Theme for the editor", keywords: ["override"] },
  { id: "general.excalidrawTheme", section: "general", card: "Panel themes", label: "Excalidraw", hint: "Theme for drawings", keywords: ["drawing"] },
  { id: "general.uiFontFamily", section: "general", card: "Interface font", label: "Family", hint: "Menus, panels and tabs", keywords: ["font", "typeface", "ui"] },
  { id: "general.uiFontSize", section: "general", card: "Interface font", label: "Size", keywords: ["font", "ui", "text size"] },

  // ── Layout ──
  { id: "layout.headerLayout", section: "layout", card: "Header", label: "Header layout", keywords: ["tabs", "bar"] },
  { id: "layout.headerFontFamily", section: "layout", card: "Header", label: "Header font", keywords: ["font", "typeface"] },
  { id: "layout.headerFontSize", section: "layout", card: "Header", label: "Header font size", keywords: ["font"] },
  { id: "layout.splitFiles", section: "layout", card: "Panel split", label: "Files", hint: "Panel and editor widths", keywords: ["width", "panel size"] },
  { id: "layout.splitGraph", section: "layout", card: "Panel split", label: "Graph", hint: "Panel and editor widths", keywords: ["width", "panel size"] },
  { id: "layout.splitSearch", section: "layout", card: "Panel split", label: "Search", hint: "Panel and editor widths", keywords: ["width", "panel size"] },
  { id: "layout.splitCanvas", section: "layout", card: "Panel split", label: "Canvas", hint: "Panel and editor widths", keywords: ["width", "panel size"] },
  { id: "layout.autoReveal", section: "layout", card: "Files panel", label: "Reveal active file", hint: "Select the open file in the tree", keywords: ["file tree", "auto-reveal"] },

  // ── Editor ──
  { id: "editor.fontFamily", section: "editor", card: "Font", label: "Family", keywords: ["font", "typeface", "editor font"] },
  { id: "editor.fontSize", section: "editor", card: "Font", label: "Size", keywords: ["font", "editor font", "text size"] },
  { id: "editor.codeTheme", section: "editor", card: "Code", label: "Code theme", hint: "Colors in code blocks", keywords: ["syntax", "highlight"] },
  { id: "editor.lineNumbers", section: "editor", card: "Behavior", label: "Line numbers", hint: "Show by default", keywords: ["gutter"] },
  { id: "editor.lineWrapping", section: "editor", card: "Behavior", label: "Line wrapping", hint: "Wrap long lines", keywords: ["wrap", "soft wrap"] },
  { id: "editor.spellCheck", section: "editor", card: "Behavior", label: "Spell check", hint: "Underline misspelled words", keywords: ["spelling"] },
  { id: "editor.indentSize", section: "editor", card: "Behavior", label: "Indent size", keywords: ["tab", "spaces"] },
  { id: "editor.headerCollapsed", section: "editor", card: "Behavior", label: "Hide title area", hint: "Show only the controls above a note or file", keywords: ["header", "title", "metadata", "compact"] },
  { id: "editor.boldWeight", section: "editor", card: "Text style", label: "Bold weight", keywords: ["strong"] },
  { id: "editor.boldTint", section: "editor", card: "Text style", label: "Bold accent tint", keywords: ["strong", "color"] },
  { id: "editor.italicTint", section: "editor", card: "Text style", label: "Italic accent tint", keywords: ["emphasis", "color"] },

  // ── Formatting ──
  { id: "formatting.sourceStyle", section: "formatting", card: "Citations", label: "Source", keywords: ["citation", "reference"] },
  { id: "formatting.exampleStyle", section: "formatting", card: "Citations", label: "Example", keywords: ["citation"] },
  { id: "formatting.mathStyle", section: "formatting", card: "Citations", label: "Math", keywords: ["citation"] },
  { id: "formatting.attentionStyle", section: "formatting", card: "Citations", label: "Attention", keywords: ["citation", "warning"] },
  { id: "formatting.bulletStyle", section: "formatting", card: "Lists", label: "Bullet style", keywords: ["list", "bullets"] },
  { id: "formatting.arrowLigatures", section: "formatting", card: "Arrows", label: "Arrow ligatures", hint: "Replace ASCII arrows with Unicode", keywords: ["arrow", "->"] },
  { id: "formatting.arrowTypes", section: "formatting", card: "Arrows", label: "Arrow types", keywords: ["arrow"], dependsOn: "formatting.arrowLigatures" },
  { id: "formatting.arrowColor", section: "formatting", card: "Arrows", label: "Arrow color", keywords: ["arrow"], dependsOn: "formatting.arrowLigatures" },
  { id: "formatting.mermaidMaxHeight", section: "formatting", card: "Mermaid diagrams", label: "Max height", keywords: ["mermaid", "diagram"] },

  // ── Graph ──
  { id: "graph.nodeOverall", section: "graph", card: "Nodes", label: "Overall size", keywords: ["node", "icon"] },
  { id: "graph.nodeLabelSize", section: "graph", card: "Nodes", label: "Label size", keywords: ["node", "font"] },
  { id: "graph.nodeLabelPadding", section: "graph", card: "Nodes", label: "Label padding", keywords: ["node"] },
  { id: "graph.edgeLabelSize", section: "graph", card: "Nodes", label: "Edge labels", keywords: ["edge", "font"] },
  { id: "graph.tooltipSize", section: "graph", card: "Tooltip", label: "Overall", hint: "Hover card on graph nodes", keywords: ["tooltip", "hover"] },
  { id: "graph.tooltipPill", section: "graph", card: "Tooltip", label: "Type pill", keywords: ["tooltip"] },
  { id: "graph.tooltipLinks", section: "graph", card: "Tooltip", label: "Links", keywords: ["tooltip", "connections"] },
  { id: "graph.tooltipSummary", section: "graph", card: "Tooltip", label: "Summary", keywords: ["tooltip"] },
  { id: "graph.tooltipTags", section: "graph", card: "Tooltip", label: "Tags", keywords: ["tooltip"] },

  // ── Canvas ──
  { id: "canvas.theme", section: "canvas", card: "Theme", label: "Canvas theme", keywords: ["dark", "light"] },
  { id: "canvas.background", section: "canvas", card: "Grid & background", label: "Background", keywords: ["dots", "lines", "pattern"] },
  { id: "canvas.patternIntensity", section: "canvas", card: "Grid & background", label: "Pattern intensity", keywords: ["dots", "opacity"], dependsOn: "canvas.background" },
  { id: "canvas.snapToGrid", section: "canvas", card: "Grid & background", label: "Snap to grid", hint: "Snap nodes while dragging", keywords: ["align"] },
  { id: "canvas.gridSize", section: "canvas", card: "Grid & background", label: "Grid size", keywords: ["snap"], dependsOn: "canvas.snapToGrid" },
  { id: "canvas.minimap", section: "canvas", card: "Display", label: "Minimap", hint: "Show the overview map", keywords: ["map"] },
  { id: "canvas.nodeShadow", section: "canvas", card: "Display", label: "Node shadow", keywords: ["shadow"] },
  { id: "canvas.edgeStyle", section: "canvas", card: "Edges", label: "Default style", keywords: ["bezier", "straight", "step", "edge", "line"] },
  { id: "canvas.arrowSize", section: "canvas", card: "Edges", label: "Arrow size", keywords: ["edge", "arrowhead"] },
  { id: "canvas.edgeWidth", section: "canvas", card: "Edges", label: "Edge width", keywords: ["edge", "line", "stroke"] },
  { id: "canvas.cardBorderStyle", section: "canvas", card: "Cards", label: "Border style", keywords: ["card", "dashed"] },
  { id: "canvas.cardFillOpacity", section: "canvas", card: "Cards", label: "Fill opacity", keywords: ["card", "background"] },
  { id: "canvas.cardWidth", section: "canvas", card: "Cards", label: "Default width", keywords: ["card", "size"] },
  { id: "canvas.cardHeight", section: "canvas", card: "Cards", label: "Default height", keywords: ["card", "size"] },
  { id: "canvas.stickyColor", section: "canvas", card: "Sticky notes", label: "Color", keywords: ["sticky", "post-it"] },
  { id: "canvas.stickyRotation", section: "canvas", card: "Sticky notes", label: "Rotation", keywords: ["sticky", "tilt"] },
  { id: "canvas.stickyShadow", section: "canvas", card: "Sticky notes", label: "Shadow", keywords: ["sticky"] },
  { id: "canvas.stickyFold", section: "canvas", card: "Sticky notes", label: "Corner fold", keywords: ["sticky"] },
  { id: "canvas.stickyPin", section: "canvas", card: "Sticky notes", label: "Pushpin", hint: "Show a pin at the top", keywords: ["sticky"] },
  { id: "canvas.stickyTape", section: "canvas", card: "Sticky notes", label: "Tape strip", hint: "Show tape at the top", keywords: ["sticky"] },
  { id: "canvas.stickyLines", section: "canvas", card: "Sticky notes", label: "Paper lines", keywords: ["sticky", "ruled"] },
  { id: "canvas.stickyCurl", section: "canvas", card: "Sticky notes", label: "Bottom curl", keywords: ["sticky"] },
  { id: "canvas.stickyStripe", section: "canvas", card: "Sticky notes", label: "Top stripe", keywords: ["sticky"] },
  { id: "canvas.calloutTail", section: "canvas", card: "Shapes", label: "Callout tail", keywords: ["speech bubble"] },
  { id: "canvas.roundedRadius", section: "canvas", card: "Shapes", label: "Rounded radius", keywords: ["corner"] },
  { id: "canvas.groupBorderOpacity", section: "canvas", card: "Groups", label: "Border intensity", keywords: ["group"] },
  { id: "canvas.groupBorderStyle", section: "canvas", card: "Groups", label: "Border style", keywords: ["group", "dashed"] },
  { id: "canvas.groupFillOpacity", section: "canvas", card: "Groups", label: "Fill intensity", keywords: ["group"] },
  { id: "canvas.groupFontFamily", section: "canvas", card: "Groups", label: "Label font", keywords: ["group", "font"] },
  { id: "canvas.groupFontSize", section: "canvas", card: "Groups", label: "Label size", keywords: ["group", "font"] },
  { id: "canvas.selectionColor", section: "canvas", card: "Selection", label: "Color", keywords: ["selection", "highlight"] },
  { id: "canvas.selectionWidth", section: "canvas", card: "Selection", label: "Border width", keywords: ["selection"] },
  { id: "canvas.panelFontFamily", section: "canvas", card: "Panel font", label: "Family", hint: "Canvas side panel", keywords: ["font"] },
  { id: "canvas.panelFontSize", section: "canvas", card: "Panel font", label: "Size", keywords: ["font"] },
];

const BY_ID = new Map(SETTINGS.map((s) => [s.id, s]));

export function getSetting(id: string): SettingEntry {
  const entry = BY_ID.get(id);
  if (!entry) throw new Error(`Unknown setting id: ${id}`);
  return entry;
}

export function getSection(id: SettingsSectionId): SettingsSection {
  return SETTINGS_SECTIONS.find((s) => s.id === id)!;
}

export function settingsCount(section?: SettingsSectionId): number {
  return section ? SETTINGS.filter((s) => s.section === section).length : SETTINGS.length;
}
