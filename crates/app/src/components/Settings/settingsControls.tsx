import { createContext, useContext, useId, type CSSProperties, type ReactNode } from "react";
import { Check, RotateCcw } from "lucide-react";
import { FONT_PRESETS, FONT_GROUP_LABELS, THEME_OPTIONS, type FontGroup, type ThemeName } from "../../stores/uiStore";
import { getSetting } from "./settingsRegistry";

// Building blocks for the Settings sections. Every control sits in a
// <SettingRow id="…">, which takes its label from the registry and hands the
// label's element id to the control through RowLabelContext, so each switch,
// slider, select and button group is named by its row's label.

const RowLabelContext = createContext<string | undefined>(undefined);

/** The setting id the modal is flashing after a search jump, or null. */
export const HighlightContext = createContext<string | null>(null);

export function SettingCard({ title, onReset, resetLabel, children }: {
  title: string;
  onReset?: () => void;
  resetLabel?: string;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section className="settings-card" aria-labelledby={headingId}>
      <header className="settings-card-header">
        <h4 id={headingId} className="settings-card-title">{title}</h4>
        {onReset && (
          <button type="button" className="settings-card-reset" onClick={onReset} aria-label={resetLabel ?? `Reset ${title}`}>
            <RotateCcw size={13} aria-hidden="true" />
            Reset
          </button>
        )}
      </header>
      <div className="settings-card-body">{children}</div>
    </section>
  );
}

/**
 * `stacked` puts the control under the label at full width. `bare` hides the
 * label visually (it still names the control) for a row that is the card's
 * only content and repeats the card title.
 */
export function SettingRow({ id, stacked, bare, children }: { id: string; stacked?: boolean; bare?: boolean; children: ReactNode }) {
  const entry = getSetting(id);
  const labelId = useId();
  const highlighted = useContext(HighlightContext) === id;
  return (
    <div
      className={`settings-row${stacked ? " settings-row--stacked" : ""}${bare ? " settings-row--bare" : ""}`}
      data-setting-id={id}
      data-highlighted={highlighted ? "true" : undefined}
    >
      <div className="settings-row-text">
        <span id={labelId} className="settings-row-label">{entry.label}</span>
        {entry.hint && <span className="settings-row-hint">{entry.hint}</span>}
      </div>
      <div className="settings-row-control">
        <RowLabelContext.Provider value={labelId}>{children}</RowLabelContext.Provider>
      </div>
    </div>
  );
}

function useRowLabel(): string | undefined {
  return useContext(RowLabelContext);
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  const labelledBy = useRowLabel();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={label ? undefined : labelledBy}
      aria-label={label}
      className="settings-switch"
      onClick={() => onChange(!checked)}
    >
      <span className="settings-switch-knob" aria-hidden="true" />
    </button>
  );
}

export interface Choice<T> {
  value: T;
  label: ReactNode;
  /** Accessible name when `label` is not plain text (glyphs, swatches). */
  name?: string;
}

/** A row of toggle buttons for a short enum; the selected one is aria-pressed. */
export function ButtonGroup<T extends string | number>({ value, options, onChange }: {
  value: T;
  options: readonly Choice<T>[];
  onChange: (v: T) => void;
}) {
  const labelledBy = useRowLabel();
  return (
    <div role="group" aria-labelledby={labelledBy} className="settings-buttongroup">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          aria-pressed={o.value === value}
          aria-label={o.name}
          className="settings-buttongroup-item"
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Independent on/off chips for a multi-select. */
export function ChipToggles<T extends string>({ selected, options, onToggle }: {
  selected: readonly T[];
  options: readonly Choice<T>[];
  onToggle: (v: T) => void;
}) {
  const labelledBy = useRowLabel();
  return (
    <div role="group" aria-labelledby={labelledBy} className="settings-chips">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={selected.includes(o.value)}
          aria-label={o.name}
          className="settings-chip"
          onClick={() => onToggle(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Slider({ value, min, max, step = 1, onChange, format }: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
}) {
  const labelledBy = useRowLabel();
  const text = format ? format(value) : String(value);
  const fill = ((value - min) / (max - min)) * 100;
  return (
    <div className="settings-slider">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-labelledby={labelledBy}
        aria-valuetext={text}
        style={{ "--fill": `${fill}%` } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <output className="settings-slider-value" aria-hidden="true">{text}</output>
    </div>
  );
}

export function SelectControl<T extends string | number>({ value, options, onChange }: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  const labelledBy = useRowLabel();
  const isNumber = typeof value === "number";
  return (
    <select
      className="settings-select"
      value={value}
      aria-labelledby={labelledBy}
      onChange={(e) => onChange((isNumber ? Number(e.target.value) : e.target.value) as T)}
    >
      {options.map((o) => (
        <option key={String(o.value)} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}

const FONT_GROUPS = Object.keys(FONT_GROUP_LABELS) as FontGroup[];

export function FontFamilySelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const labelledBy = useRowLabel();
  const preset = FONT_PRESETS.find((p) => p.value === value);
  const isCustom = preset === undefined;
  return (
    <div className="settings-font-select">
      <select
        className="settings-select"
        aria-labelledby={labelledBy}
        value={preset?.value ?? "custom"}
        onChange={(e) => onChange(e.target.value === "custom" ? "" : e.target.value)}
      >
        {FONT_GROUPS.map((group) => (
          <optgroup key={group} label={FONT_GROUP_LABELS[group]}>
            {FONT_PRESETS.filter((p) => p.group === group).map((p) => (
              <option key={p.value} value={p.value}>{p.label}</option>
            ))}
          </optgroup>
        ))}
        <option value="custom">Custom</option>
      </select>
      {isCustom && (
        <input
          type="text"
          className="settings-text-input"
          aria-label="Custom font family"
          placeholder="e.g. 'Operator Mono', monospace"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}

/** A miniature app window drawn with the theme's own CSS variables. */
function ThemeMiniature({ theme }: { theme: ThemeName }) {
  return (
    <span className="theme-mini" data-theme={theme} aria-hidden="true">
      <span className="theme-mini-side">
        <i /><i className="theme-mini-accent" /><i />
      </span>
      <span className="theme-mini-main">
        <i className="theme-mini-title" /><i /><i className="theme-mini-short" />
        <i className="theme-mini-button" />
      </span>
    </span>
  );
}

export function ThemeGallery({ value, onChange }: { value: ThemeName | "system"; onChange: (v: ThemeName | "system") => void }) {
  const labelledBy = useRowLabel();
  const cards: { value: ThemeName | "system"; label: string }[] = [
    { value: "system", label: "System" },
    ...THEME_OPTIONS,
  ];
  return (
    <div role="group" aria-labelledby={labelledBy} className="theme-gallery">
      {cards.map((c) => {
        const selected = c.value === value;
        return (
          <button
            key={c.value}
            type="button"
            className="theme-card"
            aria-pressed={selected}
            onClick={() => onChange(c.value)}
          >
            <span className="theme-card-frame">
              {c.value === "system" ? (
                <span className="theme-mini-split" aria-hidden="true">
                  <ThemeMiniature theme="light" />
                  <ThemeMiniature theme="dark" />
                </span>
              ) : (
                <ThemeMiniature theme={c.value} />
              )}
            </span>
            <span className="theme-card-label">
              {c.label}
              {selected && <Check size={14} strokeWidth={2.6} aria-hidden="true" />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function ColorSwatches({ value, options, onChange }: {
  value: string;
  options: readonly { color: string; label: string }[];
  onChange: (v: string) => void;
}) {
  const labelledBy = useRowLabel();
  return (
    <div role="group" aria-labelledby={labelledBy} className="settings-swatches">
      {options.map((o) => (
        <button
          key={o.color}
          type="button"
          className="settings-swatch"
          style={{ backgroundColor: o.color }}
          aria-pressed={o.color === value}
          aria-label={o.label}
          title={o.label}
          onClick={() => onChange(o.color)}
        />
      ))}
    </div>
  );
}

export function ColorInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const labelledBy = useRowLabel();
  return (
    <input type="color" className="settings-color-input" value={value} aria-labelledby={labelledBy} onChange={(e) => onChange(e.target.value)} />
  );
}

/** A section-level action whose label says exactly what it resets. */
export function SectionResetButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="settings-section-reset" onClick={onClick}>
      <RotateCcw size={13} aria-hidden="true" />
      {label}
    </button>
  );
}
