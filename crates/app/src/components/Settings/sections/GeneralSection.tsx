import { useUIStore, THEME_OPTIONS } from "../../../stores/uiStore";
import type { ComponentTheme } from "../../../stores/uiStore";
import { ButtonGroup, FontFamilySelect, SectionResetButton, SelectControl, SettingCard, SettingRow, Slider, ThemeGallery } from "../settingsControls";

const PANEL_THEME_OPTIONS: { value: ComponentTheme; label: string }[] = [
  { value: "inherit", label: "Inherit" },
  ...THEME_OPTIONS,
];

export function GeneralSection() {
  const theme = useUIStore((s) => s.theme);
  const setTheme = useUIStore((s) => s.setTheme);
  const filesTheme = useUIStore((s) => s.filesTheme);
  const setFilesTheme = useUIStore((s) => s.setFilesTheme);
  const editorTheme = useUIStore((s) => s.editorTheme);
  const setEditorTheme = useUIStore((s) => s.setEditorTheme);
  const excalidrawTheme = useUIStore((s) => s.excalidrawTheme);
  const setExcalidrawTheme = useUIStore((s) => s.setExcalidrawTheme);
  const uiFontFamily = useUIStore((s) => s.uiFontFamily);
  const setUIFontFamily = useUIStore((s) => s.setUIFontFamily);
  const uiFontSize = useUIStore((s) => s.uiFontSize);
  const setUIFontSize = useUIStore((s) => s.setUIFontSize);
  const resetFontPrefs = useUIStore((s) => s.resetFontPrefs);

  return (
    <>
      <SettingCard title="Theme">
        <SettingRow id="general.theme" stacked bare>
          <ThemeGallery value={theme} onChange={setTheme} />
        </SettingRow>
      </SettingCard>

      <SettingCard title="Panel themes">
        <SettingRow id="general.filesTheme">
          <SelectControl value={filesTheme} options={PANEL_THEME_OPTIONS} onChange={setFilesTheme} />
        </SettingRow>
        <SettingRow id="general.editorTheme">
          <SelectControl value={editorTheme} options={PANEL_THEME_OPTIONS} onChange={setEditorTheme} />
        </SettingRow>
        <SettingRow id="general.excalidrawTheme">
          <ButtonGroup
            value={excalidrawTheme}
            options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }]}
            onChange={setExcalidrawTheme}
          />
        </SettingRow>
      </SettingCard>

      <SettingCard title="Interface font">
        <SettingRow id="general.uiFontFamily">
          <FontFamilySelect value={uiFontFamily} onChange={setUIFontFamily} />
        </SettingRow>
        <SettingRow id="general.uiFontSize">
          <Slider value={uiFontSize} min={10} max={20} onChange={setUIFontSize} format={(v) => `${v}px`} />
        </SettingRow>
      </SettingCard>

      {/* resetFontPrefs also resets the editor font, line numbers, the panel
          themes and the graph node and tooltip sizes: the label says so. */}
      <SectionResetButton label="Reset fonts, sizes, line numbers and panel themes" onClick={resetFontPrefs} />
    </>
  );
}
