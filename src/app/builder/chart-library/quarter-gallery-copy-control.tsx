"use client";
import {readNativeQuarterSource,quarterScopeLabel,quarterSourcePointLimit,type QuarterChoice} from "../../../shared/charts/quarter-snapshot-source";
import {createQuarterSnapshot,projectQuarterSnapshot} from "../../../shared/charts/quarter-snapshot";
import {createGalleryQuarterCopy,verifyGalleryQuarterCopy,GalleryQuarterUnconfirmed} from "./create-quarter-editable-copy";
import {GroupedGalleryCopyControl,type GroupedGalleryConfig,type GroupedGalleryProps} from "./grouped-gallery-copy-control";

type Read=ReturnType<typeof readNativeQuarterSource>;
type Group=Read["roster"]["series"][number];
const config:GroupedGalleryConfig<QuarterChoice["mode"],Read,Group>={
  marker:"quarter",title:"复制真实季度原始观测",initialMode:"series",
  modes:[["series","完整系列（包括各季度）"],["quarters","完整 UTC 自然季度（全系列）"],["series-quarters","完整系列内的独立 UTC 自然季度"]],
  read:readNativeQuarterSource,
  describe:(read,version)=><><p>原图「{read.chart.title}」 · v{version}，共 {read.points.length} 条原观测。</p>
    <p>原规则：按 UTC 自然季度{read.chart.quarterAggregation==="sum"?"求和":"中位数"}；保留真实日期、原顺序、原值与样本 0/缺测，不把样本当权重，不复制图上的派生点。</p></>,
  groups:(read,mode)=>read.roster[mode],
  groupLabel:group=><>{quarterScopeLabel(group)} · 原首条 {group.firstObservation} · {group.total} 条</>,
  summary:(groups,count)=>{
    const total=groups.reduce((sum,group)=>sum+group.total,0);
    return <><p role="status">已选 {count} 组 · {total} 条原观测。</p>{total>quarterSourcePointLimit&&<p role="alert">超出原图完整上限，整组拒绝。</p>}</>;
  },
  preview:({item,library,choice})=>{
    const projection=projectQuarterSnapshot(createQuarterSnapshot(item.body.document,{library,id:item.id,version:item.version},choice));
    return <p>派生图只按原 UTC 季度重算。原值完整保存，空季度留空；本次覆盖 {projection.quarters.length} 个自然季度、{projection.series.length} 个系列，不将聚合结果当原观测。</p>;
  },
  create:createGalleryQuarterCopy,verify:verifyGalleryQuarterCopy,unconfirmed:error=>error instanceof GalleryQuarterUnconfirmed,
};
export function QuarterGalleryCopyControl(props:GroupedGalleryProps){return <GroupedGalleryCopyControl {...props} config={config}/>;}
