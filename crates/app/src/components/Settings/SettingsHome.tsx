import type { CSSProperties, ReactNode } from "react";
import { useUIStore, BULLET_PRESETS, type ThemeName } from "../../stores/uiStore";
import { SETTINGS_SECTIONS, settingsCount, type SettingsSectionId } from "./settingsRegistry";
import { Switch } from "./settingsControls";

const SWATCH_THEMES: ThemeName[] = ["light", "dracula", "nord", "solarized-light", "tokyo-night"];

function AppearanceArt() {
  return (
    <span className="home-art-themes">
      {SWATCH_THEMES.map((t) => (
        <span key={t} className="home-art-theme" data-theme={t}><i /></span>
      ))}
    </span>
  );
}

function EditorArt() {
  return (
    <span className="home-art-editor">
      <span className="home-art-aa">Aa</span>
      <span className="home-art-lines"><i /><i /><i /></span>
    </span>
  );
}

function FormattingArt() {
  const [b1, b2] = BULLET_PRESETS[useUIStore((s) => s.bulletStyle)];
  return (
    <span className="home-art-formatting">
      <span><b>{b1}</b> Cohort studies <b>→</b> risk</span>
      <span className="home-art-indent"><b>{b2}</b> <span className="home-art-pill">Doll &amp; Hill, 1950</span></span>
    </span>
  );
}

function GraphArt() {
  return (
    <svg className="home-art-graph" width="150" height="66" viewBox="0 0 150 66">
      <path d="M20 40L60 16M60 16L105 30M60 16L70 56M105 30L138 14M105 30L70 56" />
      <circle cx="20" cy="40" r="7" />
      <circle cx="60" cy="16" r="10" />
      <circle cx="105" cy="30" r="8" />
      <circle cx="70" cy="56" r="6" />
      <circle cx="138" cy="14" r="5" />
    </svg>
  );
}

function CanvasArt() {
  const stickyColor = useUIStore((s) => s.canvasStickyColor);
  return (
    <span className="home-art-canvas">
      <span className="home-art-sticky" style={{ backgroundColor: stickyColor }}><i /><i /></span>
      <span className="home-art-card" />
    </span>
  );
}

function LayoutArt() {
  return (
    <span className="home-art-layout"><i /><i /><i /></span>
  );
}

const ART: Record<SettingsSectionId, () => ReactNode> = {
  general: AppearanceArt,
  editor: EditorArt,
  formatting: FormattingArt,
  graph: GraphArt,
  canvas: CanvasArt,
  layout: LayoutArt,
};

function QuickToggle({ label, area, checked, onChange }: { label: string; area: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="home-quick">
      <span className="home-quick-text">
        <span className="home-quick-label">{label}</span>
        <span className="home-quick-area">{area}</span>
      </span>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

export function SettingsHome({ onOpenSection }: { onOpenSection: (id: SettingsSectionId) => void }) {
  const showLineNumbers = useUIStore((s) => s.showLineNumbers);
  const setEditorLineNumbersDefault = useUIStore((s) => s.setEditorLineNumbersDefault);
  const lineWrapping = useUIStore((s) => s.lineWrapping);
  const setLineWrapping = useUIStore((s) => s.setLineWrapping);
  const spellCheck = useUIStore((s) => s.spellCheck);
  const setSpellCheck = useUIStore((s) => s.setSpellCheck);
  const canvasShowMinimap = useUIStore((s) => s.canvasShowMinimap);
  const setCanvasShowMinimap = useUIStore((s) => s.setCanvasShowMinimap);

  return (
    <div className="settings-home">
      <div role="group" aria-label="Quick toggles" className="home-quick-row">
        <QuickToggle label="Line numbers" area="Editor" checked={showLineNumbers} onChange={setEditorLineNumbersDefault} />
        <QuickToggle label="Line wrapping" area="Editor" checked={lineWrapping} onChange={setLineWrapping} />
        <QuickToggle label="Spell check" area="Editor" checked={spellCheck} onChange={setSpellCheck} />
        <QuickToggle label="Minimap" area="Canvas" checked={canvasShowMinimap} onChange={setCanvasShowMinimap} />
      </div>
      <nav aria-label="Setting areas" className="home-tiles">
        {SETTINGS_SECTIONS.map((section) => {
          const Art = ART[section.id];
          const count = settingsCount(section.id);
          return (
            <button
              key={section.id}
              type="button"
              className="home-tile"
              data-section={section.id}
              style={{ "--section-color": section.color } as CSSProperties}
              onClick={() => onOpenSection(section.id)}
              aria-label={`${section.label}, ${count} settings`}
              aria-describedby={`settings-home-desc-${section.id}`}
            >
              <span className="home-tile-art" aria-hidden="true"><Art /></span>
              <span className="home-tile-title">
                {section.label}
                <span className="home-tile-count" aria-hidden="true">{count}</span>
              </span>
              <span className="home-tile-description" id={`settings-home-desc-${section.id}`}>{section.description}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
