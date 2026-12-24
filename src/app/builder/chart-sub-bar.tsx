import type { ReactNode } from "react";
import type { WatermarkPosition } from "./leaderboard-store";
import styles from "./builder.module.css";

export interface ChartWatermarkOptions {
  showWatermark?: boolean;
  watermarkText?: string;
  watermarkPosition?: WatermarkPosition;
}

export function ChartSubBar({ styleOptions, legend, minWidth }: {
  styleOptions: ChartWatermarkOptions | undefined;
  legend?: ReactNode;
  minWidth?: number;
}) {
  const showWatermark = styleOptions?.showWatermark !== false &&
    (styleOptions?.showWatermark === true || styleOptions?.watermarkText !== undefined);
  if (!showWatermark && !legend) return null;

  return (
    <div className={styles.chartSubBar} data-frame-role="subbar" style={minWidth === undefined ? undefined : { minWidth }}>
      {legend && <div className={styles.chartSubBarLegend} data-frame-role="legend">{legend}</div>}
      {showWatermark && (
        <span className={styles.watermark} data-testid="studio-chart-watermark" data-frame-role="watermark"
          data-watermark-position={styleOptions?.watermarkPosition ?? "right"}>
          <span className={styles.watermarkDot} aria-hidden="true" />
          {styleOptions?.watermarkText?.trim() || "WildBench-AA"}
        </span>
      )}
    </div>
  );
}
