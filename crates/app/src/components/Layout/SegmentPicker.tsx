import { useState } from "react";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { useSegmentStore, type Segment } from "../../stores/segmentStore";
import { openFolderAsSegment, openSegmentByPath } from "../../stores/segmentActions";
import { pickFolder } from "../../api/pickFolder";

type View = "home" | "create";

function formatRelativeTime(isoString: string): string {
  const date = new Date(isoString);
  if (isNaN(date.getTime())) return "Unknown";
  const diff = Date.now() - date.getTime();
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const seconds = Math.round(diff / 1000);
  if (seconds < 60) return rtf.format(-seconds, "second");
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return rtf.format(-minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (hours < 24) return rtf.format(-hours, "hour");
  const days = Math.round(hours / 24);
  if (days < 30) return rtf.format(-days, "day");
  const months = Math.round(days / 30);
  if (months < 12) return rtf.format(-months, "month");
  return rtf.format(-Math.round(months / 12), "year");
}

interface SegmentCardProps {
  segment: Segment;
  isOpening: boolean;
  onOpen: () => void;
  onRemove: () => void;
  error: string | null;
}

function SegmentCard({ segment, isOpening, onOpen, onRemove, error }: SegmentCardProps) {
  return (
    <div className={`sp-card-wrap${isOpening ? " sp-card-wrap--loading" : ""}`}>
      <button
        className="sp-card"
        onClick={!isOpening ? onOpen : undefined}
        disabled={isOpening}
        type="button"
      >
        <div className="sp-card-icon">■</div>
        <div className="sp-card-name">{isOpening ? "Opening..." : segment.name}</div>
        <div className="sp-card-path">{segment.path}</div>
        <div className="sp-card-meta">
          <time dateTime={segment.lastOpenedAt}>
            {formatRelativeTime(segment.lastOpenedAt)}
          </time>
        </div>
      </button>
      {error && <div className="sp-card-error" role="alert">{error}</div>}
      <button
        className="sp-card-remove"
        onClick={() => onRemove()}
        title="Remove"
        aria-label={`Remove segment "${segment.name}"`}
        type="button"
        disabled={isOpening}
      >✕</button>
    </div>
  );
}

export function SegmentPicker() {
  const [view, setView] = useState<View>("home");
  const [formPath, setFormPath] = useState("");
  const [formName, setFormName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // In the store because a load outlives this screen, which unmounts whenever
  // a segment is shown.
  const openingPaths = useWorkspaceStore((s) => s.openingPaths);
  const openErrors = useWorkspaceStore((s) => s.openErrors);
  const segments = useSegmentStore((s) => s.segments);
  const addSegment = useSegmentStore((s) => s.addSegment);
  const removeSegment = useSegmentStore((s) => s.removeSegment);

  const sortedSegments = [...segments].sort(
    (a, b) => new Date(b.lastOpenedAt).getTime() - new Date(a.lastOpenedAt).getTime()
  );

  const handlePathChange = (value: string) => {
    setFormPath(value);
    if (!nameTouched) {
      const parts = value.trim().split("/").filter(Boolean);
      const basename = parts[parts.length - 1] ?? "";
      setFormName(basename);
    }
  };

  const handleBrowse = async () => {
    try {
      const path = await pickFolder();
      if (path) handlePathChange(path);
    } catch {
      // Dialog plugin unavailable or failed — ignore silently
    }
  };

  const handleOpenFolder = async () => {
    let path: string | null;
    try {
      path = await pickFolder();
    } catch {
      return;
    }
    if (!path) return;
    setView("home");
    await openFolderAsSegment(path);
  };

  const handleCreateSubmit = async () => {
    const trimmedPath = formPath.trim();
    const trimmedName = formName.trim();
    if (!trimmedPath || !trimmedName || creating) return;

    setCreateError(null);
    setCreating(true);
    const { segment } = addSegment(trimmedName, trimmedPath);
    const outcome = await openSegmentByPath(segment.path, { create: true });
    setCreating(false);
    if (outcome.status === "failed") {
      setCreateError(`Could not open: ${outcome.error}`);
    }
  };

  const handleRemove = async (id: string) => {
    // Loaded in the background and never shown: nothing else could close it.
    if (useSegmentStore.getState().openSegmentIds.includes(id)) {
      await useWorkspaceStore.getState().closeSegment(id);
    }
    removeSegment(id);
  };

  const handleBackToHome = () => {
    setView("home");
    setFormPath("");
    setFormName("");
    setNameTouched(false);
    setCreateError(null);
  };

  if (view === "create") {
    return (
      <div className="sp-root sp-root--create">
        <div className="window-drag-strip" data-tauri-drag-region />
        <button className="sp-back" onClick={handleBackToHome}>← Back</button>
        <div className="sp-form-panel">
          <h2 className="sp-form-title">Create Folder as Segment</h2>
          <div className="sp-field">
            <label className="sp-field-label" htmlFor="seg-name">Name</label>
            <input
              id="seg-name"
              className="sp-field-input"
              type="text"
              value={formName}
              onChange={(e) => { setFormName(e.target.value); setNameTouched(true); }}
              placeholder="My Knowledge Base"
              autoFocus
            />
          </div>
          <div className="sp-field">
            <label className="sp-field-label" htmlFor="seg-path">Folder path</label>
            <div className="sp-field-row">
              <input
                id="seg-path"
                className="sp-field-input"
                type="text"
                value={formPath}
                onChange={(e) => handlePathChange(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleCreateSubmit()}
                placeholder="/Users/me/my-knowledge-base"
              />
              <button
                className="sp-browse-btn"
                type="button"
                onClick={handleBrowse}
                disabled={creating}
              >
                Browse…
              </button>
            </div>
          </div>
          <button
            className="sp-submit"
            onClick={handleCreateSubmit}
            disabled={!formPath.trim() || !formName.trim() || creating}
          >
            {creating ? "Creating..." : "Create Segment"}
          </button>
          {createError && <div className="sp-error" role="alert">{createError}</div>}
        </div>
      </div>
    );
  }

  return (
    <div className="sp-root">
      <div className="window-drag-strip" data-tauri-drag-region />
      <div className="sp-brand">
        <p className="sp-brand-dedication">Minha neném Raissa é linda ❤️</p>
        <div className="sp-brand-icon">⬡</div>
        <h1 className="sp-brand-name">BrainMap</h1>
        <p className="sp-brand-tagline">Your personal knowledge graph</p>
      </div>
      {sortedSegments.length === 0 ? (
        <div className="sp-empty-actions">
          <button className="sp-empty-cta" onClick={handleOpenFolder}>
            <span className="sp-empty-cta-icon">📂</span>
            <span>Open Folder as Segment</span>
          </button>
          <button
            className="sp-empty-link"
            onClick={() => setView("create")}
          >
            or create a new folder as segment
          </button>
        </div>
      ) : (
        <div className="sp-section">
          <div className="sp-section-label">Recently opened</div>
          <div className="sp-grid">
            {sortedSegments.map((seg) => (
              <SegmentCard
                key={seg.id}
                segment={seg}
                isOpening={openingPaths.includes(seg.path)}
                onOpen={() => openSegmentByPath(seg.path)}
                onRemove={() => handleRemove(seg.id)}
                error={openErrors[seg.path] ? `Could not open: ${openErrors[seg.path]}` : null}
              />
            ))}
            <button
              className="sp-new-card"
              onClick={handleOpenFolder}
            >
              <span className="sp-new-card-icon">📂</span>
              <span>Open Folder as Segment</span>
            </button>
            <button
              className="sp-new-card"
              onClick={() => setView("create")}
            >
              <span className="sp-new-card-icon">📁</span>
              <span>Create Folder as Segment</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
