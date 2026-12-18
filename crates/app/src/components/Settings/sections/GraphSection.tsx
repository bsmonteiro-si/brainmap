import { useUIStore } from "../../../stores/uiStore";
import { SettingCard, SettingRow, Slider } from "../settingsControls";

const px = (v: number) => `${v}px`;

export function GraphSection() {
  const nodeIconSize = useUIStore((s) => s.nodeIconSize);
  const setNodeOverallSize = useUIStore((s) => s.setNodeOverallSize);
  const nodeLabelSize = useUIStore((s) => s.nodeLabelSize);
  const setNodeLabelSize = useUIStore((s) => s.setNodeLabelSize);
  const nodeLabelBgPadding = useUIStore((s) => s.nodeLabelBgPadding);
  const setNodeLabelBgPadding = useUIStore((s) => s.setNodeLabelBgPadding);
  const edgeLabelSize = useUIStore((s) => s.edgeLabelSize);
  const setEdgeLabelSize = useUIStore((s) => s.setEdgeLabelSize);
  const resetNodePrefs = useUIStore((s) => s.resetNodePrefs);
  const tooltipFontSize = useUIStore((s) => s.tooltipFontSize);
  const setTooltipFontSize = useUIStore((s) => s.setTooltipFontSize);
  const tooltipPillSize = useUIStore((s) => s.tooltipPillSize);
  const setTooltipPillSize = useUIStore((s) => s.setTooltipPillSize);
  const tooltipConnectionsSize = useUIStore((s) => s.tooltipConnectionsSize);
  const setTooltipConnectionsSize = useUIStore((s) => s.setTooltipConnectionsSize);
  const tooltipSummarySize = useUIStore((s) => s.tooltipSummarySize);
  const setTooltipSummarySize = useUIStore((s) => s.setTooltipSummarySize);
  const tooltipTagSize = useUIStore((s) => s.tooltipTagSize);
  const setTooltipTagSize = useUIStore((s) => s.setTooltipTagSize);
  const resetTooltipPrefs = useUIStore((s) => s.resetTooltipPrefs);

  return (
    <>
      <SettingCard title="Nodes" onReset={resetNodePrefs} resetLabel="Reset node sizes">
        <SettingRow id="graph.nodeOverall">
          <Slider value={nodeIconSize} min={8} max={40} onChange={setNodeOverallSize} format={px} />
        </SettingRow>
        <SettingRow id="graph.nodeLabelSize">
          <Slider value={nodeLabelSize} min={6} max={24} onChange={setNodeLabelSize} format={px} />
        </SettingRow>
        <SettingRow id="graph.nodeLabelPadding">
          <Slider value={nodeLabelBgPadding} min={0} max={12} onChange={setNodeLabelBgPadding} format={px} />
        </SettingRow>
        <SettingRow id="graph.edgeLabelSize">
          <Slider value={edgeLabelSize} min={4} max={16} onChange={setEdgeLabelSize} format={px} />
        </SettingRow>
      </SettingCard>

      <SettingCard title="Tooltip" onReset={resetTooltipPrefs} resetLabel="Reset tooltip sizes">
        <SettingRow id="graph.tooltipSize">
          <Slider value={tooltipFontSize} min={10} max={28} onChange={setTooltipFontSize} format={px} />
        </SettingRow>
        <SettingRow id="graph.tooltipPill">
          <Slider value={tooltipPillSize} min={8} max={24} onChange={setTooltipPillSize} format={px} />
        </SettingRow>
        <SettingRow id="graph.tooltipLinks">
          <Slider value={tooltipConnectionsSize} min={8} max={24} onChange={setTooltipConnectionsSize} format={px} />
        </SettingRow>
        <SettingRow id="graph.tooltipSummary">
          <Slider value={tooltipSummarySize} min={8} max={24} onChange={setTooltipSummarySize} format={px} />
        </SettingRow>
        <SettingRow id="graph.tooltipTags">
          <Slider value={tooltipTagSize} min={8} max={24} onChange={setTooltipTagSize} format={px} />
        </SettingRow>
      </SettingCard>
    </>
  );
}
