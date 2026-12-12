import { ModelAttributionMark } from "../model-attribution-mark";
import styles from "./library.module.css";

export interface SeriesItem {
  label: string;
  color: string;
  provider?: string;
  modelName?: string;
  dash?: string;
  symbol?: "circle" | "square" | "diamond";
}

export function SeriesLegend({ items, selected, onSelect }: {
  items: SeriesItem[];
  selected: string | null;
  onSelect: (label: string | null) => void;
}) {
  return (
    <div className={styles.seriesLegend} aria-label="系列高亮">
      {items.length > 1 && (
        <button type="button" aria-pressed={selected === null} onClick={() => onSelect(null)}>全部</button>
      )}
      {items.map((item, index) => (
        <button
          key={`${item.label}-${index}`}
          type="button"
          data-testid={`chart-series-${index}`}
          aria-pressed={selected === item.label}
          onClick={() => onSelect(selected === item.label ? null : item.label)}
        >
          {item.provider && <ModelAttributionMark model={{ name: item.modelName ?? item.label, provider: item.provider }} size={17} />}
          {item.dash ? <svg width="24" height="14" aria-hidden="true">
            <line x1="0" y1="7" x2="24" y2="7" stroke={item.color} strokeWidth="2" strokeDasharray={item.dash === "solid" ? undefined : item.dash} />
            {item.symbol === "square" ? <rect x="9" y="4" width="6" height="6" fill={item.color} stroke="white" />
              : item.symbol === "diamond" ? <path d="M12 2 L17 7 L12 12 L7 7 Z" fill={item.color} stroke="white" />
              : <circle cx="12" cy="7" r="3.5" fill={item.color} stroke="white" />}
          </svg> : <span style={{ backgroundColor: item.color }} />}
          {item.label}
        </button>
      ))}
    </div>
  );
}
