import { texBuildLabel, useTexBuildStore } from "../../stores/texBuildStore";

/** Shows that a LaTeX build is running, for as long as it runs. Sits in the
 * bottom-right corner so it covers neither the toast nor a centered toolbar. */
export function TexBuildIndicator() {
  const label = useTexBuildStore((s) => texBuildLabel(s.building));
  if (label === null) return null;

  const style: React.CSSProperties = {
    position: "fixed",
    bottom: 36, // above the status bar
    right: 16,
    background: "var(--bg-secondary)",
    color: "var(--text-secondary)",
    border: "1px solid var(--border-color)",
    borderRadius: 6,
    padding: "6px 12px",
    fontSize: 12,
    zIndex: 9998,
    boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
    pointerEvents: "none",
  };

  return (
    <div role="status" style={style}>
      {label}
    </div>
  );
}
