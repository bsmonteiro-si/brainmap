import {
  useUIStore,
  SOURCE_STYLE_OPTIONS,
  EXAMPLE_STYLE_OPTIONS,
  MATH_STYLE_OPTIONS,
  ATTENTION_STYLE_OPTIONS,
  BULLET_STYLE_OPTIONS,
  BULLET_PRESETS,
  ARROW_COLOR_OPTIONS,
  ARROW_TYPE_LABELS,
  ALL_ARROW_TYPES,
} from "../../../stores/uiStore";
import { ButtonGroup, ChipToggles, SelectControl, SettingCard, SettingRow, Slider, Switch } from "../settingsControls";
import { SettingsEditorPreview } from "../SettingsEditorPreview";

const BULLET_CHOICES = BULLET_STYLE_OPTIONS.map((o) => ({
  value: o.value,
  label: <span className="settings-glyphs">{BULLET_PRESETS[o.value].join(" ")}</span>,
  name: o.label,
}));

/** The glyph each arrow type becomes, taken from the first character of its label. */
const ARROW_CHOICES = ALL_ARROW_TYPES.map((t) => ({
  value: t,
  label: <span className="settings-glyphs">{ARROW_TYPE_LABELS[t].trim().charAt(0)}</span>,
  name: ARROW_TYPE_LABELS[t].replace(/\s+/g, " ").trim(),
}));

export function FormattingSection() {
  const sourceStyle = useUIStore((s) => s.sourceStyle);
  const setSourceStyle = useUIStore((s) => s.setSourceStyle);
  const exampleStyle = useUIStore((s) => s.exampleStyle);
  const setExampleStyle = useUIStore((s) => s.setExampleStyle);
  const mathStyle = useUIStore((s) => s.mathStyle);
  const setMathStyle = useUIStore((s) => s.setMathStyle);
  const attentionStyle = useUIStore((s) => s.attentionStyle);
  const setAttentionStyle = useUIStore((s) => s.setAttentionStyle);
  const bulletStyle = useUIStore((s) => s.bulletStyle);
  const setBulletStyle = useUIStore((s) => s.setBulletStyle);
  const arrowLigatures = useUIStore((s) => s.arrowLigatures);
  const setArrowLigatures = useUIStore((s) => s.setArrowLigatures);
  const arrowEnabledTypes = useUIStore((s) => s.arrowEnabledTypes);
  const toggleArrowType = useUIStore((s) => s.toggleArrowType);
  const arrowColor = useUIStore((s) => s.arrowColor);
  const setArrowColor = useUIStore((s) => s.setArrowColor);
  const mermaidMaxHeight = useUIStore((s) => s.mermaidMaxHeight);
  const setMermaidMaxHeight = useUIStore((s) => s.setMermaidMaxHeight);

  return (
    <div className="settings-with-preview">
      <div className="settings-cards">
        <SettingCard title="Citations">
          <SettingRow id="formatting.sourceStyle">
            <SelectControl value={sourceStyle} options={SOURCE_STYLE_OPTIONS} onChange={setSourceStyle} />
          </SettingRow>
          <SettingRow id="formatting.exampleStyle">
            <SelectControl value={exampleStyle} options={EXAMPLE_STYLE_OPTIONS} onChange={setExampleStyle} />
          </SettingRow>
          <SettingRow id="formatting.mathStyle">
            <SelectControl value={mathStyle} options={MATH_STYLE_OPTIONS} onChange={setMathStyle} />
          </SettingRow>
          <SettingRow id="formatting.attentionStyle">
            <SelectControl value={attentionStyle} options={ATTENTION_STYLE_OPTIONS} onChange={setAttentionStyle} />
          </SettingRow>
        </SettingCard>

        <SettingCard title="Lists">
          <SettingRow id="formatting.bulletStyle">
            <ButtonGroup value={bulletStyle} options={BULLET_CHOICES} onChange={setBulletStyle} />
          </SettingRow>
        </SettingCard>

        <SettingCard title="Arrows">
          <SettingRow id="formatting.arrowLigatures">
            <Switch checked={arrowLigatures} onChange={setArrowLigatures} />
          </SettingRow>
          {arrowLigatures && (
            <>
              <SettingRow id="formatting.arrowTypes">
                <ChipToggles selected={arrowEnabledTypes} options={ARROW_CHOICES} onToggle={toggleArrowType} />
              </SettingRow>
              <SettingRow id="formatting.arrowColor">
                <SelectControl value={arrowColor} options={ARROW_COLOR_OPTIONS} onChange={setArrowColor} />
              </SettingRow>
            </>
          )}
        </SettingCard>

        <SettingCard title="Mermaid diagrams">
          <SettingRow id="formatting.mermaidMaxHeight">
            <Slider value={mermaidMaxHeight} min={150} max={800} step={50} onChange={setMermaidMaxHeight} format={(v) => `${v}px`} />
          </SettingRow>
        </SettingCard>
      </div>
      <SettingsEditorPreview />
    </div>
  );
}
