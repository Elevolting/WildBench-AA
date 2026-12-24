import type { ChartExample } from "../../../shared/catalog/charts/chart-examples";
import type { BenchmarkEditionMetric, BenchmarkEditionsChartSpec, ChartMeasure } from "../../../shared/charts/chart-spec";
import results from "../../../shared/catalog/omnidoc-library-data.json";

const archived = "https://github.com/opendatalab/OmniDocBench/blob/59b103c4b47d3a01fada83491585d6512a40c0bc/README.md#end-to-end-evaluation";
const full = "https://github.com/opendatalab/OmniDocBench/blob/3b9b0bb6c778fff2a28c9123e2616443f1888296/README.md#end-to-end-evaluation";

const sample = [
  { name: "PaddleOCR-VL-1.5", publishedName: "PaddleOCR-VL-1.5", archived: [94.50, 0.035, 94.21, 92.76, 0.042] },
  { name: "GLM-OCR", publishedName: "GLM-OCR", archived: [94.35, 0.045, 93.65, 93.89, 0.047] },
  { name: "DeepSeek-OCR-2", publishedName: "DeepSeek-OCR 2", archived: [89.17, 0.049, 86.85, 85.60, 0.060] },
  { name: "TeleOCR", publishedName: "TeleOCR", archived: [null, null, null, null, null] },
] as const;

const metrics = [
  { key: "overall", label: "Overall · 综合分", unit: "分", maximum: 100, better: "higher",
    definitions: ["文本相似度 (1 − Text Edit) × 100、表格 TEDS 和公式 CDM 的三项等权平均。", "同一综合公式，输入来自 1,651 页和 MGAM 匹配。"] },
  { key: "textEdit", label: "Text · 文本编辑距离", unit: "归一化编辑距离", maximum: 1, better: "lower",
    definitions: ["整页 Markdown 文本经 v1.5 混合匹配后的归一化编辑距离。", "整页 Markdown 文本经 v1.6 MGAM 匹配后的归一化编辑距离。"] },
  { key: "formulaCdm", label: "Formula · 公式 CDM", unit: "分", maximum: 100, better: "higher",
    definitions: ["按 v1.5 匹配的公式使用 CDM（字符检测匹配）。", "按 v1.6 匹配的公式使用 CDM，评测实现改写为 Python。"] },
  { key: "tableTeds", label: "Table · 表格 TEDS", unit: "分", maximum: 100, better: "higher",
    definitions: ["v1.5 的表格树编辑距离相似度 TEDS，含表格内容。", "v1.6 的 TEDS，含表格内容，使用新版页集和匹配流程。"] },
  { key: "readingOrderEdit", label: "Reading Order · 阅读顺序", unit: "归一化编辑距离", maximum: 1, better: "lower",
    definitions: ["按 v1.5 匹配结果计算页面元素阅读顺序的编辑距离。", "按 v1.6 匹配结果计算页面元素阅读顺序的编辑距离。"] },
] as const;

const editions: BenchmarkEditionsChartSpec["editions"] = [
  { label: "v1.5", source: "OpenDataLab · 59b103c", referenceUrl: archived, protocol: "1,355 页 · v1.5 混合匹配" },
  { label: "v1.6_full", source: "OpenDataLab · 3b9b0bb", referenceUrl: full, protocol: "1,651 页 · 增补 296 页并修订标注 · MGAM 多粒度自适应匹配" },
];

const spec: BenchmarkEditionsChartSpec = {
  kind: "benchmark-editions",
  title: "OmniDocBench 文档解析 · 双版本",
  description: "并排查看同一模型在两个评测版本中的成绩。页集及匹配算法随版本变化。",
  source: "OpenDataLab OmniDocBench · 官方端到端整页评测",
  referenceUrl: "#",
  editions,
  editionMetrics: metrics.map(({ label, unit, maximum, definitions }): BenchmarkEditionMetric => ({
    label, unit, maximum, definitions: [definitions[0], definitions[1]],
  })),
  measures: metrics.flatMap(({ label, better }) => editions.map((edition): ChartMeasure => ({
    label: `${label} · ${edition.label}`, better, format: "number", scale: "linear", reversed: false,
  }))),
  rows: sample.map(model => {
    const record = results.find(result => result.name === model.publishedName);
    if (!record) throw new Error(`Missing OmniDocBench v1.6_full row: ${model.publishedName}`);
    return {
      name: model.name,
      provider: record.provider,
      group: record.provider,
      values: metrics.flatMap(({ key }, index) => [model.archived[index], Number(record.scores[key])]),
    };
  }),
};

export const benchmarkEditionExample: ChartExample = { id: "omnidocbench-editions", spec };
