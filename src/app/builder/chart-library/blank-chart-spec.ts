import { newBenchmarkEditionDraft } from "../../../shared/charts/benchmark-edition-draft";
import type { ChartSpec } from "../../../shared/charts/chart-spec";

// Keep the existing field insertion order: ordinary JSON drafts are user-visible.
const numeric = { format:"number", scale:"linear", reversed:false, better:"higher" } as const;
const axis = (label:string) => ({...numeric,label});
const measure = (label:string) => ({label,...numeric});

/** New unsaved work. A selected shape does not supply native observations or authored provenance. */
export function blankChartFrom(shape: ChartSpec): ChartSpec | undefined {
  if (shape.kind === "benchmark-editions") return newBenchmarkEditionDraft();
  const about={title:"未命名图表",description:"作者新建图表",source:"作者提供（待补来源）",referenceUrl:"#"};
  if (shape.kind === "band-line") return {...about,kind:"band-line",x:axis("X 值"),measure:axis("观测值"),rows:[]};
  if (shape.kind === "area-bubble") return {...about,kind:"area-bubble",x:axis("X 值"),y:axis("Y 值"),measure:axis("面积量"),rows:[]};
  if (shape.kind === "bullet") return {...about,kind:"bullet",measure:measure("指标"),bands:[{low:0,high:1,label:"区段 1"}],rows:[]};
  if (shape.kind === "histogram") return {...about,kind:"histogram",measure:measure("观测值"),edges:[0,1],rows:[]};
  if ("points" in shape){
    const {thresholdHistory,calibrationObservations,...rest}=shape;
    return {...rest,...about,points:[],
      ...(thresholdHistory ? {thresholdHistory:{thresholds:[1],observations:[],indexName:"自定义门槛"}} : {}),
      ...(calibrationObservations ? {calibrationObservations:[]} : {}),
    };
  }
  if ("measures" in shape) return {...shape,...about,rows:[],selection:undefined,
    ...(shape.kind==="baseline"?{reference:{label:"作者参考值",value:0}}:{}),
    ...("valuesEdited" in shape?{valuesEdited:undefined}:{})};
  return {...shape,...about,rows:[]};
}
