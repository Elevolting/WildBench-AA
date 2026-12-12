import type { BoxChartSpec } from "./chart-spec";

export function boxColumns(percentiles: BoxChartSpec["whiskerPercentiles"]) {
  return [
    { key: "low", label: percentiles ? `P${percentiles[0]}` : "下须" },
    { key: "q1", label: "P25" },
    { key: "median", label: "P50" },
    { key: "q3", label: "P75" },
    { key: "high", label: percentiles ? `P${percentiles[1]}` : "上须" },
  ] as const;
}
