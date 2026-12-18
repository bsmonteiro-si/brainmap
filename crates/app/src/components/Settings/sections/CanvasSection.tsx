import { useUIStore } from "../../../stores/uiStore";
import { ButtonGroup, ColorInput, ColorSwatches, FontFamilySelect, SettingCard, SettingRow, Slider, Switch } from "../settingsControls";

const px = (v: number) => `${v}px`;
const pct = (v: number) => `${v}%`;
const pxOrOff = (v: number) => (v === 0 ? "Off" : `${v}px`);

const LIGHT_DARK = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const;

const BACKGROUNDS = [
  { value: "dots", label: "Dots" },
  { value: "lines", label: "Lines" },
  { value: "cross", label: "Cross" },
  { value: "none", label: "None" },
];

const EDGE_STYLES = [
  { value: "bezier", label: "Curved", name: "Bezier (curved)" },
  { value: "straight", label: "Straight" },
  { value: "step", label: "Elbow", name: "Step (elbow)" },
];

const BORDER_STYLES = [
  { value: "dashed", label: "Dashed" },
  { value: "solid", label: "Solid" },
  { value: "dotted", label: "Dotted" },
  { value: "none", label: "None" },
];

const STICKY_COLORS = [
  { color: "#fef3c7", label: "Yellow" },
  { color: "#fce4ec", label: "Pink" },
  { color: "#e3f2fd", label: "Blue" },
  { color: "#e8f5e9", label: "Green" },
  { color: "#fff3e0", label: "Orange" },
];

export function CanvasSection() {
  const canvasTheme = useUIStore((s) => s.canvasTheme);
  const setCanvasTheme = useUIStore((s) => s.setCanvasTheme);
  const background = useUIStore((s) => s.canvasBackgroundVariant);
  const setBackground = useUIStore((s) => s.setCanvasBackgroundVariant);
  const dotOpacity = useUIStore((s) => s.canvasDotOpacity);
  const setDotOpacity = useUIStore((s) => s.setCanvasDotOpacity);
  const snapToGrid = useUIStore((s) => s.canvasSnapToGrid);
  const setSnapToGrid = useUIStore((s) => s.setCanvasSnapToGrid);
  const snapGridSize = useUIStore((s) => s.canvasSnapGridSize);
  const setSnapGridSize = useUIStore((s) => s.setCanvasSnapGridSize);
  const showMinimap = useUIStore((s) => s.canvasShowMinimap);
  const setShowMinimap = useUIStore((s) => s.setCanvasShowMinimap);
  const nodeShadow = useUIStore((s) => s.canvasNodeShadow);
  const setNodeShadow = useUIStore((s) => s.setCanvasNodeShadow);
  const edgeType = useUIStore((s) => s.canvasDefaultEdgeType);
  const setEdgeType = useUIStore((s) => s.setCanvasDefaultEdgeType);
  const arrowSize = useUIStore((s) => s.canvasArrowSize);
  const setArrowSize = useUIStore((s) => s.setCanvasArrowSize);
  const edgeWidth = useUIStore((s) => s.canvasEdgeWidth);
  const setEdgeWidth = useUIStore((s) => s.setCanvasEdgeWidth);
  const cardBorderStyle = useUIStore((s) => s.canvasCardBorderStyle);
  const setCardBorderStyle = useUIStore((s) => s.setCanvasCardBorderStyle);
  const cardBgOpacity = useUIStore((s) => s.canvasCardBgOpacity);
  const setCardBgOpacity = useUIStore((s) => s.setCanvasCardBgOpacity);
  const cardWidth = useUIStore((s) => s.canvasDefaultCardWidth);
  const setCardWidth = useUIStore((s) => s.setCanvasDefaultCardWidth);
  const cardHeight = useUIStore((s) => s.canvasDefaultCardHeight);
  const setCardHeight = useUIStore((s) => s.setCanvasDefaultCardHeight);
  const stickyColor = useUIStore((s) => s.canvasStickyColor);
  const setStickyColor = useUIStore((s) => s.setCanvasStickyColor);
  const stickyRotation = useUIStore((s) => s.canvasStickyRotation);
  const setStickyRotation = useUIStore((s) => s.setCanvasStickyRotation);
  const stickyShadow = useUIStore((s) => s.canvasStickyShadow);
  const setStickyShadow = useUIStore((s) => s.setCanvasStickyShadow);
  const stickyFold = useUIStore((s) => s.canvasStickyFoldSize);
  const setStickyFold = useUIStore((s) => s.setCanvasStickyFoldSize);
  const stickyPin = useUIStore((s) => s.canvasStickyPin);
  const setStickyPin = useUIStore((s) => s.setCanvasStickyPin);
  const stickyTape = useUIStore((s) => s.canvasStickyTape);
  const setStickyTape = useUIStore((s) => s.setCanvasStickyTape);
  const stickyLines = useUIStore((s) => s.canvasStickyLines);
  const setStickyLines = useUIStore((s) => s.setCanvasStickyLines);
  const stickyCurl = useUIStore((s) => s.canvasStickyCurl);
  const setStickyCurl = useUIStore((s) => s.setCanvasStickyCurl);
  const stickyStripe = useUIStore((s) => s.canvasStickyStripe);
  const setStickyStripe = useUIStore((s) => s.setCanvasStickyStripe);
  const calloutTail = useUIStore((s) => s.canvasCalloutTailSize);
  const setCalloutTail = useUIStore((s) => s.setCanvasCalloutTailSize);
  const roundedRadius = useUIStore((s) => s.canvasRoundedRadius);
  const setRoundedRadius = useUIStore((s) => s.setCanvasRoundedRadius);
  const groupBorderOpacity = useUIStore((s) => s.canvasGroupBorderOpacity);
  const setGroupBorderOpacity = useUIStore((s) => s.setCanvasGroupBorderOpacity);
  const groupBorderStyle = useUIStore((s) => s.canvasGroupBorderStyle);
  const setGroupBorderStyle = useUIStore((s) => s.setCanvasGroupBorderStyle);
  const groupFillOpacity = useUIStore((s) => s.canvasGroupFillOpacity);
  const setGroupFillOpacity = useUIStore((s) => s.setCanvasGroupFillOpacity);
  const groupFontFamily = useUIStore((s) => s.canvasGroupFontFamily);
  const setGroupFontFamily = useUIStore((s) => s.setCanvasGroupFontFamily);
  const groupFontSize = useUIStore((s) => s.canvasGroupFontSize);
  const setGroupFontSize = useUIStore((s) => s.setCanvasGroupFontSize);
  const selectionColor = useUIStore((s) => s.canvasSelectionColor);
  const setSelectionColor = useUIStore((s) => s.setCanvasSelectionColor);
  const selectionWidth = useUIStore((s) => s.canvasSelectionWidth);
  const setSelectionWidth = useUIStore((s) => s.setCanvasSelectionWidth);
  const panelFontFamily = useUIStore((s) => s.canvasPanelFontFamily);
  const setPanelFontFamily = useUIStore((s) => s.setCanvasPanelFontFamily);
  const panelFontSize = useUIStore((s) => s.canvasPanelFontSize);
  const setPanelFontSize = useUIStore((s) => s.setCanvasPanelFontSize);

  return (
    <>
      <SettingCard title="Theme">
        <SettingRow id="canvas.theme">
          <ButtonGroup value={canvasTheme} options={LIGHT_DARK} onChange={setCanvasTheme} />
        </SettingRow>
      </SettingCard>

      <SettingCard title="Grid & background">
        <SettingRow id="canvas.background">
          <ButtonGroup value={background} options={BACKGROUNDS} onChange={setBackground} />
        </SettingRow>
        {background !== "none" && (
          <SettingRow id="canvas.patternIntensity">
            <Slider value={dotOpacity} min={10} max={100} step={10} onChange={setDotOpacity} format={pct} />
          </SettingRow>
        )}
        <SettingRow id="canvas.snapToGrid">
          <Switch checked={snapToGrid} onChange={setSnapToGrid} />
        </SettingRow>
        {snapToGrid && (
          <SettingRow id="canvas.gridSize">
            <Slider value={snapGridSize} min={10} max={50} step={5} onChange={setSnapGridSize} format={px} />
          </SettingRow>
        )}
      </SettingCard>

      <SettingCard title="Display">
        <SettingRow id="canvas.minimap">
          <Switch checked={showMinimap} onChange={setShowMinimap} />
        </SettingRow>
        <SettingRow id="canvas.nodeShadow">
          <Slider value={nodeShadow} min={0} max={20} onChange={setNodeShadow} format={pxOrOff} />
        </SettingRow>
      </SettingCard>

      <SettingCard title="Edges">
        <SettingRow id="canvas.edgeStyle">
          <ButtonGroup value={edgeType} options={EDGE_STYLES} onChange={setEdgeType} />
        </SettingRow>
        <SettingRow id="canvas.arrowSize">
          <Slider value={arrowSize} min={10} max={50} step={5} onChange={setArrowSize} format={px} />
        </SettingRow>
        <SettingRow id="canvas.edgeWidth">
          <Slider value={edgeWidth} min={1} max={5} step={0.5} onChange={setEdgeWidth} format={px} />
        </SettingRow>
      </SettingCard>

      <SettingCard title="Cards">
        <SettingRow id="canvas.cardBorderStyle">
          <ButtonGroup value={cardBorderStyle} options={BORDER_STYLES} onChange={setCardBorderStyle} />
        </SettingRow>
        <SettingRow id="canvas.cardFillOpacity">
          <Slider value={cardBgOpacity} min={5} max={100} step={5} onChange={setCardBgOpacity} format={pct} />
        </SettingRow>
        <SettingRow id="canvas.cardWidth">
          <Slider value={cardWidth} min={100} max={500} step={10} onChange={setCardWidth} format={px} />
        </SettingRow>
        <SettingRow id="canvas.cardHeight">
          <Slider value={cardHeight} min={50} max={400} step={10} onChange={setCardHeight} format={px} />
        </SettingRow>
      </SettingCard>

      <SettingCard title="Sticky notes">
        <SettingRow id="canvas.stickyColor">
          <ColorSwatches value={stickyColor} options={STICKY_COLORS} onChange={setStickyColor} />
        </SettingRow>
        <SettingRow id="canvas.stickyRotation">
          <Slider value={stickyRotation} min={0} max={5} step={0.5} onChange={setStickyRotation} format={(v) => `${v}°`} />
        </SettingRow>
        <SettingRow id="canvas.stickyShadow">
          <Slider value={stickyShadow} min={0} max={20} onChange={setStickyShadow} format={px} />
        </SettingRow>
        <SettingRow id="canvas.stickyFold">
          <Slider value={stickyFold} min={0} max={40} step={2} onChange={setStickyFold} format={px} />
        </SettingRow>
        <SettingRow id="canvas.stickyPin">
          <Switch checked={stickyPin} onChange={setStickyPin} />
        </SettingRow>
        <SettingRow id="canvas.stickyTape">
          <Switch checked={stickyTape} onChange={setStickyTape} />
        </SettingRow>
        <SettingRow id="canvas.stickyLines">
          <Slider value={stickyLines} min={0} max={20} onChange={setStickyLines} format={(v) => (v === 0 ? "Off" : String(v))} />
        </SettingRow>
        <SettingRow id="canvas.stickyCurl">
          <Slider value={stickyCurl} min={0} max={15} onChange={setStickyCurl} format={pxOrOff} />
        </SettingRow>
        <SettingRow id="canvas.stickyStripe">
          <Slider value={stickyStripe} min={0} max={16} onChange={setStickyStripe} format={pxOrOff} />
        </SettingRow>
      </SettingCard>

      <SettingCard title="Shapes">
        <SettingRow id="canvas.calloutTail">
          <Slider value={calloutTail} min={8} max={30} step={2} onChange={setCalloutTail} format={px} />
        </SettingRow>
        <SettingRow id="canvas.roundedRadius">
          <Slider value={roundedRadius} min={6} max={50} step={2} onChange={setRoundedRadius} format={px} />
        </SettingRow>
      </SettingCard>

      <SettingCard title="Groups">
        <SettingRow id="canvas.groupBorderOpacity">
          <Slider value={groupBorderOpacity} min={5} max={100} step={5} onChange={setGroupBorderOpacity} format={pct} />
        </SettingRow>
        <SettingRow id="canvas.groupBorderStyle">
          <ButtonGroup value={groupBorderStyle} options={BORDER_STYLES} onChange={setGroupBorderStyle} />
        </SettingRow>
        <SettingRow id="canvas.groupFillOpacity">
          <Slider value={groupFillOpacity} min={0} max={100} step={5} onChange={setGroupFillOpacity} format={pct} />
        </SettingRow>
        <SettingRow id="canvas.groupFontFamily">
          <FontFamilySelect value={groupFontFamily} onChange={setGroupFontFamily} />
        </SettingRow>
        <SettingRow id="canvas.groupFontSize">
          <Slider value={groupFontSize} min={10} max={24} onChange={setGroupFontSize} format={px} />
        </SettingRow>
      </SettingCard>

      <SettingCard title="Selection">
        <SettingRow id="canvas.selectionColor">
          <ColorInput value={selectionColor} onChange={setSelectionColor} />
        </SettingRow>
        <SettingRow id="canvas.selectionWidth">
          <Slider value={selectionWidth} min={1} max={8} onChange={setSelectionWidth} format={px} />
        </SettingRow>
      </SettingCard>

      <SettingCard title="Panel font">
        <SettingRow id="canvas.panelFontFamily">
          <FontFamilySelect value={panelFontFamily} onChange={setPanelFontFamily} />
        </SettingRow>
        <SettingRow id="canvas.panelFontSize">
          <Slider value={panelFontSize} min={10} max={20} onChange={setPanelFontSize} format={px} />
        </SettingRow>
      </SettingCard>
    </>
  );
}
