import type { ChartSpec, MetricChartSpec } from "./chart-spec";

export const personalityKinds = ["heatmap", "personality-tree", "personality-ranking", "fingerprint", "trait-elo"] as const;
export const chartKinds = [
  "column", "category", "group", "stack", "share", "ternary", "matrix", "multiples", "radar",
  "scatter", "frontier", "linked", "line", "step", "calibration", "box", "interval",
  "benchmark-editions", "histogram", "bullet", "area-bubble", "band-line",
  "paired", "baseline", "quarter", "cumulative", "rank-correlation", ...personalityKinds,
] as const satisfies readonly ChartSpec["kind"][];

export type ChartKind = typeof chartKinds[number];

const familyLabels = ["排名与构成", "能力与基准", "个性与特质", "指标关系", "趋势与分布"] as const;

type ChartDefinition<K extends ChartKind> = {
  label: string;
  family: typeof familyLabels[number];
  selection: K extends MetricChartSpec["kind"] ? "none" | "all" | "visible" : "none";
  palette: boolean;
  tracksEditedValues: boolean;
};

// Keep navigation order independent of the serialized kind list.
export const chartDefinitions = {
  column: { label: "指标柱图", family: "排名与构成", selection: "all", palette: true, tracksEditedValues: false },
  category: { label: "分类排名", family: "排名与构成", selection: "all", palette: true, tracksEditedValues: false },
  group: { label: "并列柱图", family: "排名与构成", selection: "all", palette: true, tracksEditedValues: false },
  stack: { label: "堆叠柱图", family: "排名与构成", selection: "all", palette: true, tracksEditedValues: false },
  share: { label: "百分比堆叠", family: "排名与构成", selection: "all", palette: true, tracksEditedValues: false },
  ternary: { label: "三元构成图", family: "排名与构成", selection: "visible", palette: false, tracksEditedValues: true },
  bullet: { label: "子弹图", family: "排名与构成", selection: "none", palette: false, tracksEditedValues: false },
  baseline: { label: "参考线对照榜", family: "排名与构成", selection: "none", palette: false, tracksEditedValues: false },

  matrix: { label: "能力排名连线", family: "能力与基准", selection: "all", palette: true, tracksEditedValues: false },
  multiples: { label: "基准小多图", family: "能力与基准", selection: "all", palette: true, tracksEditedValues: false },
  heatmap: { label: "归一化热力图", family: "能力与基准", selection: "none", palette: false, tracksEditedValues: false },
  radar: { label: "雷达图", family: "能力与基准", selection: "all", palette: true, tracksEditedValues: false },
  "benchmark-editions": { label: "评测版本并排", family: "能力与基准", selection: "none", palette: true, tracksEditedValues: true },

  "personality-tree": { label: "个性聚类树", family: "个性与特质", selection: "none", palette: false, tracksEditedValues: false },
  "personality-ranking": { label: "自定义权重排名", family: "个性与特质", selection: "none", palette: false, tracksEditedValues: false },
  fingerprint: { label: "模型个性指纹", family: "个性与特质", selection: "none", palette: false, tracksEditedValues: false },
  "trait-elo": { label: "双模型特质对比", family: "个性与特质", selection: "none", palette: false, tracksEditedValues: false },

  "area-bubble": { label: "面积气泡图", family: "指标关系", selection: "none", palette: false, tracksEditedValues: false },
  scatter: { label: "关系散点图", family: "指标关系", selection: "none", palette: false, tracksEditedValues: false },
  frontier: { label: "帕累托前沿", family: "指标关系", selection: "none", palette: false, tracksEditedValues: false },
  linked: { label: "档位连线散点", family: "指标关系", selection: "none", palette: false, tracksEditedValues: false },
  paired: { label: "版本配对哑铃图", family: "指标关系", selection: "none", palette: false, tracksEditedValues: false },
  calibration: { label: "概率校准图", family: "指标关系", selection: "none", palette: false, tracksEditedValues: false },
  "rank-correlation": { label: "指标秩相关", family: "指标关系", selection: "visible", palette: false, tracksEditedValues: true },

  "band-line": { label: "区间带折线", family: "趋势与分布", selection: "none", palette: false, tracksEditedValues: false },
  line: { label: "时序折线图", family: "趋势与分布", selection: "none", palette: false, tracksEditedValues: false },
  step: { label: "历史阶梯图", family: "趋势与分布", selection: "none", palette: false, tracksEditedValues: false },
  quarter: { label: "季度聚合图", family: "趋势与分布", selection: "none", palette: false, tracksEditedValues: false },
  box: { label: "箱线图", family: "趋势与分布", selection: "none", palette: false, tracksEditedValues: false },
  interval: { label: "Elo 区间榜", family: "趋势与分布", selection: "none", palette: false, tracksEditedValues: false },
  histogram: { label: "自定义直方图", family: "趋势与分布", selection: "none", palette: false, tracksEditedValues: false },
  cumulative: { label: "经验累计分布", family: "趋势与分布", selection: "visible", palette: false, tracksEditedValues: true },
} as const satisfies { [K in ChartSpec["kind"]]: ChartDefinition<K> };

const navigationKinds = Object.keys(chartDefinitions) as ChartKind[];

export const chartFamilies = familyLabels.map(label => ({
  label,
  kinds: navigationKinds.filter(kind => chartDefinitions[kind].family === label),
}));

export const chartLabels = Object.fromEntries(
  chartKinds.map(kind => [kind, chartDefinitions[kind].label]),
) as Record<ChartKind, string>;

export function tracksEditedValues(kind: ChartKind): boolean {
  return chartDefinitions[kind].tracksEditedValues;
}

type SelectableKind = {
  [K in ChartKind]: typeof chartDefinitions[K]["selection"] extends "none" ? never : K
}[ChartKind];

export function supportsModelSelection(spec: ChartSpec): spec is MetricChartSpec & { kind: SelectableKind } {
  return chartDefinitions[spec.kind].selection !== "none";
}

export function selectableRowIndices(spec: MetricChartSpec): number[] {
  const policy = chartDefinitions[spec.kind].selection;
  if (policy === "none") return [];
  return spec.rows.flatMap((row, index) => policy === "visible" && row.hidden ? [] : [index]);
}
