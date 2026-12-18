import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { LayoutGrid, Search, X } from "lucide-react";
import { useUIStore } from "../../stores/uiStore";
import { SETTINGS_SECTIONS, getSection, settingsCount, type SettingEntry, type SettingsSectionId } from "./settingsRegistry";
import { HighlightContext } from "./settingsControls";
import { handleSettingsKeyDown } from "./settingsKeyboard";
import { clampSettingsSize, resolveSettingsSize, type Size } from "./settingsSize";
import { SettingsHome } from "./SettingsHome";
import { SettingsSearchResults } from "./SettingsSearchResults";
import { GeneralSection } from "./sections/GeneralSection";
import { LayoutSection } from "./sections/LayoutSection";
import { EditorSection } from "./sections/EditorSection";
import { FormattingSection } from "./sections/FormattingSection";
import { GraphSection } from "./sections/GraphSection";
import { CanvasSection } from "./sections/CanvasSection";

// The Settings dialog: Home (quick toggles and section tiles), one section at
// a time with a sidebar, or search results while the query is non-empty.
// Structure, registry and keyboard rules: docs/06-architecture.md § Settings modal.

type View = { kind: "home" } | { kind: "section"; id: SettingsSectionId };

const SECTION_COMPONENTS: Record<SettingsSectionId, () => JSX.Element> = {
  general: GeneralSection,
  layout: LayoutSection,
  editor: EditorSection,
  formatting: FormattingSection,
  graph: GraphSection,
  canvas: CanvasSection,
};

/** How long a row found through search stays highlighted. */
export const HIGHLIGHT_MS = 1200;

/** The window in CSS px: UI zoom is applied on <html>. */
function useViewport(): Size {
  const uiZoom = useUIStore((s) => s.uiZoom);
  const [, setTick] = useState(0);
  useEffect(() => {
    const onResize = () => setTick((t) => t + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return { width: window.innerWidth / uiZoom, height: window.innerHeight / uiZoom };
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

export function SettingsModal() {
  const closeSettings = useUIStore((s) => s.closeSettings);
  const storedSize = useUIStore((s) => s.settingsSize);
  const setSettingsSize = useUIStore((s) => s.setSettingsSize);
  const settingsPosition = useUIStore((s) => s.settingsPosition);
  const setSettingsPosition = useUIStore((s) => s.setSettingsPosition);

  const [view, setView] = useState<View>({ kind: "home" });
  const [query, setQuery] = useState("");
  const [pendingTarget, setPendingTarget] = useState<SettingEntry | null>(null);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const titleId = useId();
  const modalRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const pressedOnOverlay = useRef(false);

  const viewport = useViewport();
  const size = resolveSettingsSize(storedSize, viewport);

  // Take focus on open so keys reach the dialog and not the editor behind it;
  // give it back on close.
  useEffect(() => {
    const previous = document.activeElement;
    modalRef.current?.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  // Switching views unmounts the focused tile, result or sidebar button, and
  // focus falls to <body>, outside the dialog: put it back on the dialog.
  useEffect(() => {
    const modal = modalRef.current;
    if (modal && !modal.contains(document.activeElement)) modal.focus({ preventScroll: true });
  }, [view, query]);

  // After a search jump: scroll the row (or the row that reveals it) into view and flash it.
  useEffect(() => {
    if (!pendingTarget) return;
    const body = bodyRef.current;
    const find = (id: string) => body?.querySelector<HTMLElement>(`[data-setting-id="${id}"]`) ?? null;
    let id = pendingTarget.id;
    let el = find(id);
    if (!el && pendingTarget.dependsOn) {
      id = pendingTarget.dependsOn;
      el = find(id);
    }
    setPendingTarget(null);
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
    setHighlighted(id);
  }, [pendingTarget, view]);

  useEffect(() => {
    if (!highlighted) return;
    const timer = window.setTimeout(() => setHighlighted(null), HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [highlighted]);

  const openSection = useCallback((id: SettingsSectionId) => {
    setView({ kind: "section", id });
    setQuery("");
    bodyRef.current?.scrollTo?.({ top: 0 });
  }, []);

  const onPickResult = useCallback((entry: SettingEntry) => {
    setView({ kind: "section", id: entry.section });
    setQuery("");
    setPendingTarget(entry);
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) =>
    handleSettingsKeyDown(e, {
      dialog: modalRef.current,
      query,
      clearQuery: () => setQuery(""),
      focusSearch: () => {
        searchRef.current?.focus();
        searchRef.current?.select();
      },
      close: closeSettings,
    });

  const onResizeStart = useCallback((e: React.MouseEvent, mode: "right" | "bottom" | "corner") => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const start = size;
    // A centered modal grows on both sides, so the pointer moves half as far.
    const factor = useUIStore.getState().settingsPosition != null ? 1 : 2;
    const onMouseMove = (ev: MouseEvent) => {
      const next = { ...start };
      if (mode !== "bottom") next.width = start.width + (ev.clientX - startX) * factor;
      if (mode !== "right") next.height = start.height + (ev.clientY - startY) * factor;
      const zoom = useUIStore.getState().uiZoom;
      setSettingsSize(clampSettingsSize(next, { width: window.innerWidth / zoom, height: window.innerHeight / zoom }));
    };
    const onMouseUp = () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }, [size, setSettingsSize]);

  /** Header drag moves the modal; controls in the header keep their own mouse behavior. */
  const isHeaderControl = (target: EventTarget) =>
    target instanceof Element && target.closest("input, button, select, a, label") !== null;

  const onMoveStart = useCallback((e: React.MouseEvent) => {
    if (e.button !== 0 || isHeaderControl(e.target)) return;
    e.preventDefault();
    const rect = modalRef.current?.getBoundingClientRect();
    if (!rect) return;
    const start = { x: e.clientX, y: e.clientY, left: rect.left, top: rect.top };
    setDragging(true);
    const onMouseMove = (ev: MouseEvent) => {
      const x = Math.max(0, Math.min(window.innerWidth - 100, start.left + (ev.clientX - start.x)));
      const y = Math.max(0, Math.min(window.innerHeight - 50, start.top + (ev.clientY - start.y)));
      setSettingsPosition({ x, y });
    };
    const onMouseUp = () => {
      setDragging(false);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }, [setSettingsPosition]);

  const onHeaderDoubleClick = (e: React.MouseEvent) => {
    if (!isHeaderControl(e.target)) setSettingsPosition(null);
  };

  const activeSection = view.kind === "section" ? getSection(view.id) : null;
  const SectionComponent = view.kind === "section" ? SECTION_COMPONENTS[view.id] : null;

  return (
    <div
      className={`settings-overlay${settingsPosition ? " positioned" : ""}`}
      onMouseDown={(e) => { pressedOnOverlay.current = e.target === e.currentTarget; }}
      onClick={(e) => {
        // Close only on a click that starts and ends on the overlay: a slider
        // drag, a text selection or a resize that ends outside the modal must not close it.
        if (pressedOnOverlay.current && e.target === e.currentTarget) closeSettings();
        pressedOnOverlay.current = false;
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="settings-modal"
        style={{
          width: size.width,
          height: size.height,
          ...(settingsPosition ? { position: "fixed", left: settingsPosition.x, top: settingsPosition.y } : {}),
        }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <header
          className={`settings-header${dragging ? " dragging" : ""}`}
          onMouseDown={onMoveStart}
          onDoubleClick={onHeaderDoubleClick}
        >
          <div className="settings-title-block">
            <h2 id={titleId} className="settings-title">Settings</h2>
            {view.kind === "home" && <span className="settings-subtitle">{settingsCount()} settings in {SETTINGS_SECTIONS.length} areas</span>}
          </div>
          <label className="settings-search">
            <Search size={15} aria-hidden="true" />
            <input
              ref={searchRef}
              type="search"
              aria-label="Search settings"
              placeholder="Search settings, e.g. sticky, font, minimap"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <kbd aria-hidden="true">⌘F</kbd>
          </label>
          <button type="button" className="settings-close" onClick={closeSettings} aria-label="Close settings">
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="settings-layout">
          {view.kind === "section" && (
            <nav className="settings-sidebar" aria-label="Settings sections">
              <button type="button" className="settings-sidebar-item" onClick={() => { setView({ kind: "home" }); setQuery(""); }}>
                <span className="settings-icon-tile settings-icon-tile--neutral" aria-hidden="true"><LayoutGrid size={15} strokeWidth={2.2} /></span>
                <span className="settings-sidebar-label">Overview</span>
              </button>
              <div className="settings-sidebar-divider" role="separator" />
              {SETTINGS_SECTIONS.map((s) => {
                const Icon = s.icon;
                const current = view.id === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    className="settings-sidebar-item"
                    aria-current={current ? "page" : undefined}
                    onClick={() => openSection(s.id)}
                  >
                    <span className="settings-icon-tile" style={{ "--section-color": s.color } as CSSProperties} aria-hidden="true">
                      <Icon size={15} strokeWidth={2.2} />
                    </span>
                    <span className="settings-sidebar-label">{s.label}</span>
                    <span className="settings-sidebar-count" aria-hidden="true">{settingsCount(s.id)}</span>
                  </button>
                );
              })}
            </nav>
          )}

          <div className="settings-body" ref={bodyRef}>
            {query.trim() ? (
              <SettingsSearchResults query={query} onPick={onPickResult} />
            ) : view.kind === "home" ? (
              <SettingsHome onOpenSection={openSection} />
            ) : (
              activeSection && SectionComponent && (
                <HighlightContext.Provider value={highlighted}>
                  <div className="settings-section-header">
                    <span className="settings-icon-tile settings-icon-tile--large" style={{ "--section-color": activeSection.color } as CSSProperties} aria-hidden="true">
                      <activeSection.icon size={20} strokeWidth={2.2} />
                    </span>
                    <div>
                      <h3 className="settings-section-title">{activeSection.label}</h3>
                      <p className="settings-section-description">{activeSection.description}</p>
                    </div>
                  </div>
                  <div className="settings-section-content">
                    <SectionComponent />
                  </div>
                </HighlightContext.Provider>
              )
            )}
          </div>
        </div>

        <div className="settings-resize-handle right" onMouseDown={(e) => onResizeStart(e, "right")} />
        <div className="settings-resize-handle bottom" onMouseDown={(e) => onResizeStart(e, "bottom")} />
        <div className="settings-resize-handle corner" onMouseDown={(e) => onResizeStart(e, "corner")} />
      </div>
    </div>
  );
}
