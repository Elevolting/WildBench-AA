import type { ChartMeasure, MetricChartSpec } from "../src/shared/charts/chart-spec";

export const nativeTableCopyKinds=["category","group","share","radar","heatmap","matrix"] as const;
export type NativeTableCopyKind=typeof nativeTableCopyKinds[number];

const axis=(label:string,unit:string,better:ChartMeasure["better"],componentOf?:string):ChartMeasure=>({
  label,unit,better,format:"number",scale:"linear",reversed:false,
  ...(componentOf===undefined?{}:{componentOf}),
});
const all={
  category:{measures:[axis("原始耗时","ms","lower")],raw:[[0],[14],[null]]},
  group:{measures:[axis("原始等待","ms","lower"),axis("有效时窗","ms","higher")],raw:[[0,null],[14,2],[7,6]]},
  share:{measures:[axis("参与阶段甲","ms","lower","总耗时"),axis("参与阶段乙","ms","lower","总耗时")],
    raw:[[0,0],[null,8],[2,6]]},
  radar:{measures:[axis("代价评分","分","lower"),axis("完成评分","分","higher"),axis("解释评分","分","higher")],
    raw:[[0,8,12],[2,null,9],[1,3,16]]},
  matrix:{measures:[axis("原时延","ms","lower"),axis("原能力","分","higher"),axis("上下文","tokens","higher")],raw:[[0,80,null],[5,null,0],[2,22,980]]},
  heatmap:{measures:[axis("原始耗时","ms","lower"),axis("原始质量","分","higher")],raw:[[0,80],[14,null],[5,55]]},
} satisfies Record<NativeTableCopyKind,{measures:ChartMeasure[];raw:(number|null)[][]}>;

export function nativeTableCopyFixture(kind:NativeTableCopyKind):MetricChartSpec {
  const {measures,raw}=structuredClone(all[kind]);
  return {kind,title:"M17 原值合成："+kind,description:"作者原文：原值与派生结果分开，0 不等于缺测。",
    source:"纯合成输入",referenceUrl:"#",measures,rows:raw.map((values,index)=>({
      name:index<2?"合成同名":"合成对照",provider:"合成厂",group:["原始甲组","原始乙组","原始丙组"][index],
      sourceObservation:11+index,values,
      ...(kind==="group"&&index===2?{hidden:true}:{}),
    }))};
}
