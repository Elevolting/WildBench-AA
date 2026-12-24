import type { ChartSpec } from "../../../shared/charts/chart-spec";

const captions = new Map<string, { kind: ChartSpec["kind"]; description: string; guide: string }>([
  ["performance-history", {
    kind: "line",
    description: "模拟耗时序列。每条线对应一个模型；耗时以秒表示，越低越好。",
    guide: "拖动日期滑块可查看较短区间。",
  }],
  ["capability", {
    kind: "matrix",
    description: "每列是一项能力；以指标原分计，高分名次靠前，并列同名次。",
    guide: "可在排名轨迹和数值表之间切换。",
  }],
]);

/** Invoke only for recognized, still-built-in templates (never imported or
 * user-edited chart text). Keep the underlying fixture bytes for old receipts. */
export function builtInChartCaption(id: string) {
  return captions.get(id);
}

export function asStaticChartTemplate(id: string, spec: ChartSpec): ChartSpec {
  const item = builtInChartCaption(id);
  return item?.kind === spec.kind ? { ...spec, description: item.description } : spec;
}
