import type { MetricChartSpec } from "../../../shared/charts/chart-spec";
import type { ChartAppearance } from "../../../shared/charts/chart-document";
import type { ChartLabel } from "../_leaderboards/ranking-chart-labels";

export interface MetricAppearance {
  library?: {
    settings: ChartAppearance;
    update: (patch: Partial<ChartAppearance>) => void;
  };
  figureStyle?: ChartAppearance["figureStyle"];
  authoredRows?: readonly boolean[];
  onGalleryColumnActivate?: (id: string, trigger: Element, painted: string, metric: string) => void;
  galleryColumnView?: boolean;
  sourcePositions?: readonly number[];
  galleryRosterLabels?: readonly ChartLabel[];
  paletteMode?: "provider" | "distinct";
  labelPosition?: "auto" | "top" | "inside";
  dark?: boolean;
}

export interface MetricProps extends MetricAppearance {
  spec: MetricChartSpec;
  rowColors: readonly string[];
}
