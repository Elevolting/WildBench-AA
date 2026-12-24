import type { ChartExample } from "../../../shared/catalog/charts/chart-examples";

export const bulletExample: ChartExample = {
  id: "template-bullet",
  spec: {
    kind: "bullet", title: "典型任务耗时与目标", description: "比较每项实测与各自目标；背景区段的名称和界线可修改，原值不截断。",
    source: "合成观测 · 可编辑示例", referenceUrl: "#",
    measure: { label: "耗时", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: false },
    bands: [{ low: 0, high: 5, label: "快速" }, { low: 5, high: 12, label: "常规" }, { low: 12, high: 20, label: "较慢" }],
    rows: [
      { id: "task-a", name: "甲", provider: "合成", actual: 0, target: 5 },
      { id: "task-b", name: "乙", provider: "合成", actual: 12, target: 10 },
      { id: "task-c", name: "丙", provider: "合成", actual: null, target: 22 },
    ],
  },
};
