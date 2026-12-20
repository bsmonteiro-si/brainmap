import { useUIStore, BOLD_WEIGHT_OPTIONS, THEME_BASE } from "../../../stores/uiStore";
import { DARK_CODE_THEMES, LIGHT_CODE_THEMES, resolveCodeTheme } from "../../Editor/cmCodeHighlight";
import { ButtonGroup, FontFamilySelect, SelectControl, SettingCard, SettingRow, Slider, Switch } from "../settingsControls";
import { SettingsEditorPreview } from "../SettingsEditorPreview";

const BOLD_WEIGHTS = BOLD_WEIGHT_OPTIONS.map((o) => ({ value: o.value, label: String(o.value), name: o.label }));

export function EditorSection() {
  const editorFontFamily = useUIStore((s) => s.editorFontFamily);
  const setEditorFontFamily = useUIStore((s) => s.setEditorFontFamily);
  const editorFontSize = useUIStore((s) => s.editorFontSize);
  const setEditorFontSize = useUIStore((s) => s.setEditorFontSize);
  const codeTheme = useUIStore((s) => s.codeTheme);
  const setCodeTheme = useUIStore((s) => s.setCodeTheme);
  const effectiveEditorTheme = useUIStore((s) => s.effectiveEditorTheme);
  const showLineNumbers = useUIStore((s) => s.showLineNumbers);
  const setEditorLineNumbersDefault = useUIStore((s) => s.setEditorLineNumbersDefault);
  const lineWrapping = useUIStore((s) => s.lineWrapping);
  const setLineWrapping = useUIStore((s) => s.setLineWrapping);
  const spellCheck = useUIStore((s) => s.spellCheck);
  const setSpellCheck = useUIStore((s) => s.setSpellCheck);
  const editorHeaderCollapsed = useUIStore((s) => s.editorHeaderCollapsed);
  const setEditorHeaderCollapsed = useUIStore((s) => s.setEditorHeaderCollapsed);
  const editorIndentSize = useUIStore((s) => s.editorIndentSize);
  const setEditorIndentSize = useUIStore((s) => s.setEditorIndentSize);
  const boldWeight = useUIStore((s) => s.boldWeight);
  const setBoldWeight = useUIStore((s) => s.setBoldWeight);
  const boldTint = useUIStore((s) => s.boldTint);
  const setBoldTint = useUIStore((s) => s.setBoldTint);
  const italicTint = useUIStore((s) => s.italicTint);
  const setItalicTint = useUIStore((s) => s.setItalicTint);

  const editorIsDark = THEME_BASE[effectiveEditorTheme] === "dark";
  const codeThemeOptions = (editorIsDark ? DARK_CODE_THEMES : LIGHT_CODE_THEMES).map((t) => ({ value: t.label, label: t.label }));

  return (
    <div className="settings-with-preview">
      <div className="settings-cards">
        <SettingCard title="Font">
          <SettingRow id="editor.fontFamily">
            <FontFamilySelect value={editorFontFamily} onChange={setEditorFontFamily} />
          </SettingRow>
          <SettingRow id="editor.fontSize">
            <Slider value={editorFontSize} min={10} max={28} onChange={setEditorFontSize} format={(v) => `${v}px`} />
          </SettingRow>
        </SettingCard>

        <SettingCard title="Code">
          <SettingRow id="editor.codeTheme">
            <SelectControl value={resolveCodeTheme(codeTheme, editorIsDark)} options={codeThemeOptions} onChange={setCodeTheme} />
          </SettingRow>
        </SettingCard>

        <SettingCard title="Behavior">
          <SettingRow id="editor.lineNumbers">
            <Switch checked={showLineNumbers} onChange={setEditorLineNumbersDefault} />
          </SettingRow>
          <SettingRow id="editor.lineWrapping">
            <Switch checked={lineWrapping} onChange={setLineWrapping} />
          </SettingRow>
          <SettingRow id="editor.spellCheck">
            <Switch checked={spellCheck} onChange={setSpellCheck} />
          </SettingRow>
          <SettingRow id="editor.headerCollapsed">
            <Switch checked={editorHeaderCollapsed} onChange={setEditorHeaderCollapsed} />
          </SettingRow>
          <SettingRow id="editor.indentSize">
            <ButtonGroup
              value={editorIndentSize}
              options={[2, 4, 8].map((n) => ({ value: n, label: String(n), name: `${n} spaces` }))}
              onChange={setEditorIndentSize}
            />
          </SettingRow>
        </SettingCard>

        <SettingCard title="Text style">
          <SettingRow id="editor.boldWeight">
            <ButtonGroup value={boldWeight} options={BOLD_WEIGHTS} onChange={setBoldWeight} />
          </SettingRow>
          <SettingRow id="editor.boldTint">
            <Slider value={boldTint} min={0} max={50} step={5} onChange={setBoldTint} format={(v) => `${v}%`} />
          </SettingRow>
          <SettingRow id="editor.italicTint">
            <Slider value={italicTint} min={0} max={50} step={5} onChange={setItalicTint} format={(v) => `${v}%`} />
          </SettingRow>
        </SettingCard>
      </div>
      <SettingsEditorPreview />
    </div>
  );
}
