import type { BenchmarkEdition, BenchmarkEditionMetric, BenchmarkEditionsChartSpec, ChartMeasure } from "./chart-spec";

const authorEdition = (): BenchmarkEdition => ({ label: "", source: "", referenceUrl: "", protocol: "" });
const authorMetric = (): BenchmarkEditionMetric => ({ label: "", unit: "", maximum: Number.NaN, definitions: ["", ""] });
function authorAxes(slot: number): [ChartMeasure, ChartMeasure] {
  const item = (side: number): ChartMeasure => ({
    label: `指标 ${slot+1} · 第 ${side+1} 版`, format: "number", scale: "linear", better: "higher", reversed: false,
  });
  return [item(0), item(1)];
}

/** This state is deliberately unsavable until the author supplies definitions and real sources. */
export function newBenchmarkEditionDraft(): BenchmarkEditionsChartSpec {
  return { kind: "benchmark-editions", title: "未命名版本对照", description: "作者新建版本对照", source: "", referenceUrl: "#",
    editions: [authorEdition(), authorEdition()], editionMetrics: [authorMetric()], measures: authorAxes(0), rows: [] };
}

export function addBenchmarkEditionPair(spec: BenchmarkEditionsChartSpec): BenchmarkEditionsChartSpec {
  if (spec.editionMetrics.length >= 8) return spec;
  const [a,b] = authorAxes(spec.editionMetrics.length);
  return { ...spec, editionMetrics: [...spec.editionMetrics, authorMetric()], measures: [...spec.measures,a,b],
    rows: spec.rows.map(row => ({ ...row, values: [...row.values,null,null] })) };
}
