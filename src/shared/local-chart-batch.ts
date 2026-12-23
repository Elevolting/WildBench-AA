import type { ChartSpec } from "./charts/chart-spec";
import type { WorkSummary } from "./work-library";
import { publicationArchive } from "./publication-archive";
import {PngRasterLimitError,pngRasterLimit,verifiedPngRasterFacts,type PngRasterFacts} from "./png-raster-limit";

export type LocalChartBatchStatus = "queued" | "running" | "success" | "failed" | "cancelled";
export type LocalChartBatchWork = Readonly<{id:string; version:number; title:string; kind:"chart"}>;
type LocalPng = {file:string; sha256:string; png:Uint8Array<ArrayBuffer>};
export interface LocalChartBatchJob {
  ordinal:number;
  work:LocalChartBatchWork;
  attempts:number;
  status:LocalChartBatchStatus;
  result?:LocalPng;
  error?:string;
  byteBudget?:"single"|"combined"; // Encoded PNG bytes for this batch; never a bitmap dimension cap.
  fixedScope?: true; // Local only: the accepted kind/protection/axes/frame cannot change at this pinned version.
  rasterLimit?:PngRasterFacts; // Local recovery only; not an extra field in the schema-1 ZIP.
}
// Scope the private bitmap renderer separately from immutable publications,
// portable templates and editor types. Do not guess that every old graph
// can be reproduced in the isolated paper host.
const localPngKinds = {
  histogram:"直方图", bullet:"子弹图", "area-bubble":"面积气泡图",
  "band-line":"区间带折线", "rank-correlation":"指标秩相关（Spearman）", cumulative:"经验累计分布（线性数字、紧凑 1:1 自动画芯）",
} satisfies Partial<Record<ChartSpec["kind"],string>>;
export const localChartBatchKindNames=Object.values(localPngKinds).join("、");
export function supportsLocalChartBatchKind(kind:ChartSpec["kind"]) { return Object.hasOwn(localPngKinds,kind); }
export const localChartBatchLimit=16;
const byteLimit=32*1024*1024;
const byteBudgetMessage={
  single:"本项单张 PNG 编码后就超过 32 MiB 批缓存上限；拆成只有一项的新批也无效。可打开原作品核对版本，单独导出 PNG（不占批缓存），或另存可编辑的作品 JSON。",
  combined:"本项单张 PNG 未超过 32 MiB，但与已成功 PNG 合计超过批缓存上限。请先下载本批已成功的 PNG 与清单 ZIP，再将尚未导出的作品分成较小的新批。重复本项不会释放本批缓存。",
} as const;
export function localChartByteBudget(used:number,next:number):LocalChartBatchJob["byteBudget"] {
  return next>byteLimit?"single":used+next>byteLimit?"combined":undefined;
}
const safeIssues = {
  unsupported:"本批尚不支持此图型。可在原作品单独导出。",
  protected:"本项为受保护图表，批量普通导出未读取私有来源。",
  stale:"未能核实所选作品、工作库或保存版本。若连接中断可单项重试；若版本或工作库确已变化，请重新选择。",
  cumulativeAxis:"本批累计分布仅支持格式“数字”、尺度“线性”。日期、美元、百分比或对数尺度请在原作品单独导出。",
  cumulativeFrame:"本批累计分布仅支持紧凑 1:1 自动画芯，无自定义画芯宽和绘图区高。未加框及其他版式仍可在原作品单独导出。",
  cumulativeLayout:"累计分布未取得稳定纸面，本项没有生成图片。请保持本页可见并单项重试。",
  render:"图片生成失败，可只重试本项。",
} as const;
export class LocalChartBatchFailure extends Error {
  constructor(readonly code:keyof typeof safeIssues) { super(safeIssues[code]); }
}

class LocalRasterFailure extends Error {
  constructor(readonly facts:PngRasterFacts) { super("本项 PNG 超出像素上限。"); }
}
/** Apply only at the bitmap renderer boundary, not to GET/head errors or arbitrary strings. */
export function localBatchPaintError(error:unknown):unknown {
  const facts=error instanceof PngRasterLimitError ? verifiedPngRasterFacts(error.facts) : undefined;
  return facts ? new LocalRasterFailure(facts) : error;
}
export function mayRetryLocalChart(job:LocalChartBatchJob) {
  return !job.fixedScope && !job.rasterLimit && !job.byteBudget && (job.status==="failed"||job.status==="cancelled");
}
/** Per-item choices; an author's frame takes precedence over the global aspect. */
export function localRasterRecovery(f:PngRasterFacts):string {
  const choices=[f.ratio>2?"降至标准 2×":"",f.paper==="custom"?"改用原始比例":""].filter(Boolean);
  const settings=choices.length ? "若要另试，可"+choices.join("或")+"，再只将本项固定为新批（不保证足够）。" :
    f.paper==="framed"?"本项已用标准 2×；修改全局比例不会改变作者外框。":"本项已用标准 2× 和原始比例。";
  const split=f.paper==="framed"?"也可在另存副本的“外框与画布”中调整纸面，或把副本分段展示。":"可另存副本分段展示，保留原作明细。";
  const data=f.nativeData?"单独打开作品可试“打印 / 另存 PDF”的分页数据版（非原画布），或导出作品 JSON。":"编辑用的原值可在原作品单独导出 JSON。";
  return settings+split+data;
}

/** For the pre-freeze UI only. An unseen ID can mean a partial directory, so
 * return the original picks for explicit removal; never prune or match by name. */
export function localChartBatchChoices(directory:readonly WorkSummary[],picked:readonly WorkSummary[]) {
  const eligible=directory.filter(row=>row.kind==="chart"&&!row.trashed);
  const ids=new Set(eligible.map(row=>row.id));
  return {eligible,unlisted:picked.filter(row=>!ids.has(row.id))};
}

export function enqueueLocalCharts(rows:readonly WorkSummary[]):LocalChartBatchJob[] {
  if(!rows.length||rows.length>localChartBatchLimit||new Set(rows.map(r=>r.id)).size!==rows.length||
    rows.some(r=>r.kind!=="chart"||r.trashed||!Number.isSafeInteger(r.version)||r.version<1)) {
    throw new TypeError("请选择 1–16 个不同的已保存普通图表。");
  }
  return rows.map((row,index)=>({ordinal:index+1,work:{id:row.id,version:row.version,title:row.title,kind:"chart"},attempts:0,status:"queued"}));
}
async function hash(bytes:Uint8Array<ArrayBuffer>){
  const value=await crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(value),n=>n.toString(16).padStart(2,"0")).join("");
}
export async function runLocalChartBatch(input:LocalChartBatchJob[], options:{
  active:()=>boolean;
  signal?:AbortSignal;
  render:(work:LocalChartBatchWork,signal?:AbortSignal)=>Promise<Blob>;
  update:(jobs:LocalChartBatchJob[])=>void;
  onlyOrdinal?:number;
}) {
  const {render,update,onlyOrdinal,signal}=options;
  const active=()=>!signal?.aborted && options.active();
  if(onlyOrdinal!==undefined&&(!Number.isSafeInteger(onlyOrdinal)||onlyOrdinal<1||
    input.some(j=>j.status==="queued"||j.status==="running")||input.filter(j=>j.ordinal===onlyOrdinal).length!==1||
    !input.some(j=>j.ordinal===onlyOrdinal&&mayRetryLocalChart(j))))throw new TypeError("请选择已结束且可重试的单项。");
  const selected=(j:LocalChartBatchJob)=>!j.fixedScope&&!j.rasterLimit&&!j.byteBudget&&(onlyOrdinal===undefined||j.ordinal===onlyOrdinal);
  const jobs=input.map((j):LocalChartBatchJob=>!selected(j)||j.status==="success"?j:{...j,status:"queued",error:undefined,result:undefined});
  let used=jobs.reduce((n,j)=>n+(j.result?.png.length??0),0);
  update([...jobs]);
  for(const [i,j] of jobs.entries()){
    if(!active())break;
    if(!selected(j)||j.status==="success")continue;
    jobs[i]={...j,status:"running",attempts:j.attempts+1};update([...jobs]);
    let problem="图表或版本无法核对，或图片生成失败。";
    let byteBudget:LocalChartBatchJob["byteBudget"];
    try{
      if(!active())break; // a synchronous cancellation in update must not start another request.
      const blob=await render(j.work,signal);
      if(!active())break;
      const size=blob.size;
      if(blob.type!=="image/png"||!Number.isSafeInteger(size)||size<1)throw new TypeError();
      byteBudget=localChartByteBudget(used,size);
      if(byteBudget){problem=byteBudgetMessage[byteBudget];throw new RangeError();}
      const png=new Uint8Array(await blob.arrayBuffer());
      if(!active())break;
      if(png.length<24||![137,80,78,71,13,10,26,10].every((n,k)=>n===png[k]))throw new TypeError();
      const sha256=await hash(png);if(!active())break;
      const file=String(j.ordinal).padStart(2,"0")+"-chart-v"+j.work.version+"-"+sha256.slice(0,12)+".png";
      jobs[i]={...jobs[i],status:"success",result:{file,sha256,png}};used+=png.length;
    }catch(error){
      if(!active())break;
      const rasterLimit=error instanceof LocalRasterFailure ? verifiedPngRasterFacts(error.facts) : undefined;
      let fixedScope:true|undefined;
      if(rasterLimit)problem=`${rasterLimit.ratio}× PNG 需要 ${rasterLimit.width} × ${rasterLimit.height} 像素，超出${pngRasterLimit(rasterLimit)}的上限。`;
      else if(error instanceof LocalChartBatchFailure && Object.hasOwn(safeIssues,error.code)){
        problem=safeIssues[error.code];
        if(error.code==="unsupported" || error.code==="protected" || error.code==="cumulativeAxis" || error.code==="cumulativeFrame")fixedScope=true;
      }
      jobs[i]={...jobs[i],status:"failed",error:problem,rasterLimit,byteBudget,...(fixedScope?{fixedScope}:{})};
    }
    update([...jobs]);
  }
  const settled=jobs.map((j):LocalChartBatchJob=>selected(j)&&(j.status==="queued"||j.status==="running")?{...j,status:"cancelled"}:j);
  update(settled);return settled;
}
export async function archiveLocalChartBatch(jobs:readonly LocalChartBatchJob[]){
  if(!jobs.length||jobs.some(j=>j.status==="queued"||j.status==="running"))throw new TypeError("任务尚未完成。");
  const batchId=crypto.randomUUID();
  const manifest=JSON.stringify({schema:1,mode:"local-chart",batchId,jobs:jobs.map(({ordinal,work,status,attempts,result,error})=>({
    ordinal,version:work.version,kind:"chart",status,attempts,file:result?.file??null,sha256:result?.sha256??null,bytes:result?.png.length??null,error:error??null,
  }))},null,2)+"\n";
  const files:[string,string|Uint8Array][]=[["manifest.json",manifest]];
  const sums=[await hash(new TextEncoder().encode(manifest))+"  manifest.json"];
  for(const j of jobs){if(j.status!=="success")continue;if(!j.result||await hash(j.result.png)!==j.result.sha256)throw new TypeError("图片校验失败。");
    files.push([j.result.file,j.result.png]);sums.push(j.result.sha256+"  "+j.result.file);}
  files.push(["SHA256SUMS",sums.join("\n")+"\n"]);
  return {name:"local-chart-"+batchId+".zip",bytes:publicationArchive(files,byteLimit+65536)};
}
