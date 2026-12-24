import { domains, omniscienceModels, omniscienceSource, omniscienceUrl } from "../../../shared/catalog/charts/omniscience-snapshot";
import { brandExamples } from "../../../shared/catalog/brand-examples";
import type { ChartExample } from "../../../shared/catalog/charts/chart-examples";
import type { ChartMeasure } from "../../../shared/charts/chart-spec";

const numberAxis: ChartMeasure = { label: "净分", format: "number", better: "higher", scale: "linear", reversed: false };
const dateAxis: ChartMeasure = { label: "日期（UTC）", format: "date", better: "higher", scale: "linear", reversed: false };

export const comparisonExamples: ChartExample[] = [
  {
    id: "knowledge-cumulative",
    spec: {
      kind: "cumulative", title: "知识评测净分的累计分布",
      description: "每个台阶对应一个观测分数。横轴是净分，纵轴是分数小于或等于该值的配置占比。",
      source: omniscienceSource, referenceUrl: omniscienceUrl,
      measures: [{ ...numberAxis, label: "v1.1 净分" }],
      rows: omniscienceModels.map(model => ({ name: model.name, provider: model.provider, group: "模型", values: [model.current] })),
    },
  },
  {
    id: "knowledge-rank-agreement",
    spec: {
      kind: "rank-correlation", title: "知识评测各领域的排序一致性",
      description: "每对领域仅比较两列都有测量的模型配置。正值越大，两列对这些配置的排序越接近。",
      source: omniscienceSource, referenceUrl: omniscienceUrl,
      measures: domains.map(label => ({ ...numberAxis, label })),
      rows: omniscienceModels.map(model => ({ name: model.name, provider: model.provider, group: "模型", values: [...model.domainScores] })),
    },
  },
  {
    id: "paired-versions",
    spec: {
      kind: "paired", title: "知识评测改版前后的模型净分", description: "同一模型用同一厂商色。空心和实心端点分别表示 v1 和 v1.1，单端表示仅有一个版本的评分。",
      source: omniscienceSource, referenceUrl: omniscienceUrl + "#aa-omniscience-net-score-v1-v11-chart",
      measures: [{ ...numberAxis, label: "v1 净分" }, { ...numberAxis, label: "v1.1 净分" }],
      rows: omniscienceModels.map(model => ({
        name: model.name, provider: model.provider, group: "模型", values: [model.previous, model.current],
      })),
    },
  },
  {
    id: "baseline-tool",
    spec: {
      kind: "baseline", title: "使用工具后的净分对照", description: "演示数据：柱表示各配置的净分，虚线表示无工具参考值；负数落在零线另一侧。",
      source: "演示数据 · 用于试用图表模板", referenceUrl: "https://artificialanalysis.ai/agents/search-api#artificial-analysis-search-index-chart",
      measures: [numberAxis], reference: { label: "无工具参考", value: 12 },
      rows: [
        { ...brandExamples[0], group: "配置", values: [38] },
        { ...brandExamples[1], group: "配置", values: [-8] },
        { ...brandExamples[2], group: "配置", values: [22] },
      ],
    },
  },
  {
    id: "quarter-trends",
    spec: {
      kind: "quarter", title: "按发布季度比较厂商的知识评测净分",
      description: "按模型发布日期归入季度，取各厂商在所选样本中的净分中位数。十二项前沿配置，空白表示该季度没有入选配置。",
      source: omniscienceSource, referenceUrl: omniscienceUrl,
      x: dateAxis, y: numberAxis, quarterAggregation: "median", seriesRole: "model",
      points: omniscienceModels.map(model => ({
        name: model.name, provider: model.provider, series: model.provider, x: Date.parse(model.releaseDate), y: model.current,
      })),
    },
  },
];
