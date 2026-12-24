import type { ChartExample } from "../../../shared/catalog/charts/chart-examples";
export const areaBubbleExample: ChartExample = {
  id: "template-area-bubble",
  spec: {
    kind: "area-bubble", title: "耗时、质量与批次规模", description: "合成观测的三变量对照；面积量独立登记，不由点序或样本字段推断。",
    source: "合成观测 · 可编辑示例", referenceUrl: "#",
    x: { label:"耗时", unit:"ms", format:"number", scale:"linear", better:"lower", reversed:false },
    y: { label:"质量", unit:"分", format:"number", scale:"linear", better:"higher", reversed:false },
    measure: { label:"批次规模", unit:"项", format:"number", scale:"linear", better:"higher", reversed:false },
    rows: [
      { id:"point-a", name:"甲", provider:"合成", x:0, y:68, area:1 },
      { id:"point-b", name:"乙", provider:"合成", x:4, y:82, area:4 },
      { id:"point-c", name:"丙", provider:"合成", x:7, y:71, area:0 },
      { id:"point-d", name:"丁", provider:"合成", x:10, y:90, area:null },
    ],
  },
};
