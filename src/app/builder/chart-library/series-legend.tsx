import { Polygon, type PolygonProps } from "recharts";
import { ModelAttributionMark } from "../model-attribution-mark";
import styles from "./library.module.css";

export interface SeriesItem {
  label: string;
  choiceKey?: string;
  color: string;
  provider?: string;
  edge?: string;
  swatchEdge?: string;
  modelName?: string;
  dash?: string;
  markerOnly?: boolean;
  symbol?: "circle" | "square" | "diamond";
}

// Keep the same broken path and original dashes on both strokes. Drawing
// the boundary underneath preserves the author's ink and real missing values.
export function radarOutline({ edge, color }: Pick<SeriesItem, "edge" | "color">) {
  if (!edge) return;
  return function OutlinedRadar({ points, strokeDasharray, fillOpacity, strokeOpacity }: PolygonProps) {
    return <g strokeDasharray={strokeDasharray} strokeOpacity={strokeOpacity}>
      <Polygon points={points} stroke="currentColor" color={edge} fill="none" strokeWidth={3.6} />
      <Polygon points={points} stroke="currentColor" color={color} fill="currentColor" strokeWidth={2} fillOpacity={fillOpacity} />
    </g>;
  };
}

export function SeriesLegend({ items, selected, onSelect, sample = false, authorProof = false }: {
  authorProof?: boolean;
  sample?: boolean;
  items: SeriesItem[];
  selected: string | null;
  onSelect: (label: string | null) => void;
}) {
  return (
    <div data-frame-role="legend" className={styles.seriesLegend} aria-label={sample && !authorProof ? "系列预览" : "系列高亮"} inert={sample}>
      {(!sample || authorProof) && items.length > 1 && (
        <button data-frame-control="true" type="button" aria-pressed={selected === null} onClick={() => onSelect(null)}>全部</button>
      )}
      {items.map((item, index) => (
        <button
          key={`${item.label}-${index}`}
          type="button"
          data-testid={sample ? undefined : `chart-series-${index}`}
          aria-pressed={selected === (item.choiceKey ?? item.label)}
          onClick={() => onSelect(selected === (item.choiceKey ?? item.label) ? null : item.choiceKey ?? item.label)}
        >
          {item.provider && <ModelAttributionMark model={{ name: item.modelName ?? item.label, provider: item.provider }} size={17} />}
          {item.dash || item.markerOnly || item.edge ? <svg width="24" height="14" aria-hidden="true">
            {!item.markerOnly && item.edge && <line x1="0" y1="7" x2="24" y2="7" stroke="currentColor" color={item.edge} strokeWidth={3.6} strokeDasharray={item.dash === "solid" ? undefined : item.dash} />}
            {!item.markerOnly && <line x1="0" y1="7" x2="24" y2="7" stroke={item.edge ? "currentColor" : item.color} color={item.edge && item.color} strokeWidth="2" strokeDasharray={item.dash === "solid" ? undefined : item.dash} />}
            {item.symbol === "square" ? <rect x="9" y="4" width="6" height="6" fill={item.color} stroke={item.edge ?? "white"} />
              : item.symbol === "diamond" ? <path d="M12 2 L17 7 L12 12 L7 7 Z" fill={item.color} stroke={item.edge ?? "white"} />
              : <circle cx="12" cy="7" r="3.5" fill={item.color} stroke={item.edge ?? "white"} />}
          </svg> : <span style={{ backgroundColor: item.color, boxShadow: item.swatchEdge && `0 0 0 1px ${item.swatchEdge}` }} />}
          {item.label}
        </button>
      ))}
    </div>
  );
}
