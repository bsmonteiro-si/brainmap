import { useUIStore, BUILTIN_TAB_SIZES, HEADER_LAYOUT_OPTIONS } from "../../../stores/uiStore";
import type { LeftTab } from "../../../stores/uiStore";
import { FontFamilySelect, SelectControl, SettingCard, SettingRow, Slider, Switch } from "../settingsControls";

const SPLIT_ROWS: { tab: LeftTab; id: string }[] = [
  { tab: "files", id: "layout.splitFiles" },
  { tab: "graph", id: "layout.splitGraph" },
  { tab: "search", id: "layout.splitSearch" },
  { tab: "canvas", id: "layout.splitCanvas" },
];

export function LayoutSection() {
  const headerLayout = useUIStore((s) => s.headerLayout);
  const setHeaderLayout = useUIStore((s) => s.setHeaderLayout);
  const headerFontFamily = useUIStore((s) => s.headerFontFamily);
  const setHeaderFontFamily = useUIStore((s) => s.setHeaderFontFamily);
  const headerFontSize = useUIStore((s) => s.headerFontSize);
  const setHeaderFontSize = useUIStore((s) => s.setHeaderFontSize);
  const panelSizes = useUIStore((s) => s.panelSizes);
  const setDefaultTabSize = useUIStore((s) => s.setDefaultTabSize);
  const resetLayoutPrefs = useUIStore((s) => s.resetLayoutPrefs);
  const autoRevealFile = useUIStore((s) => s.autoRevealFile);
  const setAutoRevealFile = useUIStore((s) => s.setAutoRevealFile);

  const contentSize = (tab: LeftTab) => panelSizes[tab]?.content ?? BUILTIN_TAB_SIZES[tab].content;

  return (
    <>
      <SettingCard title="Header">
        <SettingRow id="layout.headerLayout">
          <SelectControl value={headerLayout} options={HEADER_LAYOUT_OPTIONS} onChange={setHeaderLayout} />
        </SettingRow>
        <SettingRow id="layout.headerFontFamily">
          <FontFamilySelect value={headerFontFamily} onChange={setHeaderFontFamily} />
        </SettingRow>
        <SettingRow id="layout.headerFontSize">
          <Slider value={headerFontSize} min={10} max={20} onChange={setHeaderFontSize} format={(v) => `${v}px`} />
        </SettingRow>
      </SettingCard>

      <SettingCard title="Panel split" onReset={resetLayoutPrefs} resetLabel="Reset panel split">
        {SPLIT_ROWS.map(({ tab, id }) => (
          <SettingRow key={tab} id={id}>
            <Slider
              value={contentSize(tab)}
              min={10}
              max={90}
              step={5}
              onChange={(v) => setDefaultTabSize(tab, v)}
              format={(v) => `${v}% / ${100 - v}%`}
            />
          </SettingRow>
        ))}
      </SettingCard>

      <SettingCard title="Files panel">
        <SettingRow id="layout.autoReveal">
          <Switch checked={autoRevealFile} onChange={setAutoRevealFile} />
        </SettingRow>
      </SettingCard>
    </>
  );
}
