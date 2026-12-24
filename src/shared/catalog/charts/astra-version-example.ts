import type { ChartExample } from "./chart-examples";
import type { BenchmarkEditionsChartSpec, ChartMeasure } from "../../charts/chart-spec";
import { AA_ASTRA_OBSERVATION as current, astraStandardTable } from "../astra-standard-observations";
import { archivedAstraSelections } from "../astra-archived-selections";

const sources = [astraStandardTable("6.2"), astraStandardTable("6.3")];
const editions: BenchmarkEditionsChartSpec["editions"] = [
  { label: "2026-12-16 精选", source: "AA 原历史精选所引页面", referenceUrl: archivedAstraSelections(sources[0])[0].sourceUrl,
    protocol: "11 种标准配置的冻结精选，原榜未登记精确指标版本。不把 11/29 或同月数据补入此表。" },
  { label: "2026-12-23 核验 v5.1", source: "AA OpenAI 厂商表", referenceUrl: current.source,
    protocol: "同页三指标，UTC 核验日；12/18 v5.1 改变部分评测，6 种配置当前未列。不直接计算跨期差值。" },
];
const definitions: Record<(typeof current.measures)[number]["key"],[string,string]> = {
  index: ["12/16 历史精选的 Intelligence Index，原榜未登记精确口径。","12/23 核验 AA Intelligence Index v5.1；评测集合发生变化。"],
  usdPerTask: ["历史精选记录的每任务美元成本，原任务范围未重新核验。","12/23 AA 厂商页每任务平均美元，随 v5.1 任务范围；不是令牌单价。"],
  minutesPerTask: ["历史精选记录的每任务分钟，不从其它日期回填。","12/23 AA 厂商页每任务平均分钟；新任务范围，不与历史直接算差。"],
};
const rows = sources.flatMap(ref => {
  const old = archivedAstraSelections(ref)[0];
  return ref.observations.map(now => {
    const previous = old.observations.find(r=>r.cardId===now.cardId);
    return {
      name: `GPT-${ref.generation} Astra (${now.configuration})`, provider:"OpenAI",
      group: now.kind === "run-mode" ? "独立运行模式" : "固定推理档",
      values: current.measures.flatMap(m=>[previous?.[m.key]??null,now[m.key]]),
    };
  });
});
const measures = current.measures.flatMap(m=>editions.map((edition,i):ChartMeasure=>({
  label:`${m.label} · ${edition.label}`,unit:m.unit,format:"number",better:m.better,scale:"linear",reversed:false,
  comparisonGroup:i===0?"aa-selection-20261216": "aa-v51-20261223",
})));
const spec: BenchmarkEditionsChartSpec = {
  kind:"benchmark-editions",title:"Astra 两代标准服务 · 有日期评测资料对照",
  description:"仅并列显示原始历史精选与现行公开汇总，不计算跨版本涨跌或填补未报告项；可另存独立编辑副本，不覆盖旧作品。",
  source:"Artificial Analysis · 12/16历史精选与12/23 UTC 核验",
  referenceUrl:"#",editions,measures,rows,
  editionMetrics:current.measures.map((m,i)=>({
    label:m.label,unit:m.unit,definitions:definitions[m.key],
    maximum:m.key==="index"?100:Math.max(1,...rows.flatMap(row=>[row.values[i*2]??0,row.values[i*2+1]??0])),
  })),
};
export const astraVersionExample: ChartExample = {id:"release-astra-standard-editions-20261223",spec};
