import { domains, omniscienceModels, omniscienceSource, omniscienceUrl } from "../../../shared/catalog/charts/omniscience-snapshot";
import { brandExamples } from "../../../shared/catalog/brand-examples";
import type { ChartMeasure, MetricRow } from "../../../shared/charts/chart-spec";

const names = ["Natural Sounding", "Lexically Varied", "Eloquent", "Literate", "Metaphorical", "Concise", "Analytical", "Creative", "Formal", "Warm", "Direct", "Detailed", "Optimistic", "Skeptical", "Empathetic", "Playful", "Precise", "Reflective", "Persuasive", "Structured", "Curious", "Cautious", "Confident", "Conversational", "Imaginative", "Patient", "Practical", "Nuanced", "Expressive", "Reserved"];
const measures: ChartMeasure[] = names.map((label) => ({ label, format: "number", better: "higher", scale: "linear", reversed: false }));
const rows: MetricRow[] = brandExamples.map(({ name, provider }, model) => ({
  name, provider, group: "品牌演示", values: names.map((_, trait) => Math.round(1200 + 100 * Math.sin((trait + 1) * (model + 2) * 0.31) + 35 * Math.cos((trait + model) * 0.7))),
}));
const description = "品牌演示·模拟数值：模型身份用于视觉示例，数值为模拟生成，不代表真实评测或 AA 结果。";
const source = "品牌演示·模拟数值";
const referenceUrl = "https://artificialanalysis.ai/evaluations/aa-personalitybench";

const domainMeasures: ChartMeasure[] = domains.map((label) => ({
  label, format: "number", better: "higher", scale: "linear", reversed: false,
}));
const domainRows: MetricRow[] = omniscienceModels.map(model => ({
  name: model.name, provider: model.provider, group: "模型", values: model.domainScores,
}));
const traitEloValues = [
  [1278.98, 1194.16, 1246.16, 1058.42, 1211.7],
  [1478.88, 936.02, 1078.19, 897.64, 944.34],
  [937.07, 1457.09, 1299.99, 1009.64, 1795.29],
  [951.49, 1137.72, 1189.58, 1050.78, 1054.77],
];
const traitEloRows: MetricRow[] = brandExamples.slice(0, 4).map(({ name, provider }, index) => ({
  name, provider, group: "模型", values: traitEloValues[index],
}));

export const personalityExamples = [
  { id: "heatmap", spec: { kind: "heatmap", title: "领域净分归一化热力图", description: "AA-Omniscience v1.1 六个领域的原始净分，按入选模型在各领域的范围归一化。", source: omniscienceSource, referenceUrl: omniscienceUrl + "#aa-omniscience-net-score-across-domains-normalized-chart", measures: domainMeasures, rows: domainRows } },
  { id: "personality-tree", spec: { kind: "personality-tree", title: "人格特质层次聚类", description, source, referenceUrl, measures, rows } },
  { id: "personality-ranking", spec: { kind: "personality-ranking", title: "自定义人格权重排行", description, source, referenceUrl, measures, rows } },
  { id: "fingerprint", spec: { kind: "fingerprint", title: "模型人格指纹", description, source, referenceUrl, measures, rows } },
  { id: "trait-elo", spec: { kind: "trait-elo", title: "双模型特质 Elo 胜率", description: "基于 AA PersonalityBench 公开特质 Elo，按双方评分差计算各特质预测胜率。", source: "Artificial Analysis PersonalityBench · 2026-11-30 访问快照", referenceUrl: "https://artificialanalysis.ai/evaluations/aa-personalitybench#aa-personalitybench-model-personality-comparison-chart", measures: measures.slice(0, 5), rows: traitEloRows } },
] as const;

