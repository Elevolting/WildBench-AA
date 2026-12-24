import type { ChartExample } from "../../../shared/catalog/charts/chart-examples";

export const histogramExample: ChartExample = {
  id: "template-histogram",
  spec: {
    kind: "histogram", title: "任务耗时分布", description: "按指定耗时边界归箱；原始观测与缺测一同保留，可替换为自己的数据。",
    source: "合成观测 · 可编辑示例", referenceUrl: "#",
    measure: { label: "任务耗时", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: false },
    edges: [0, 1, 5, 12],
    rows: [0, 1, 1, 2, 5, 12, 13, null].map((value, i) => ({
      id: "observation-" + (i + 1), name: "记录 " + (i + 1), provider: "合成", value,
    })),
  },
};
