import assert from "node:assert/strict";
import {test} from "node:test";
import type {WorkSummary} from "../src/shared/work-library";
import {PngRasterLimitError} from "../src/app/builder/chart-library/png-aspect";
import {archiveLocalChartBatch,enqueueLocalCharts,LocalChartBatchFailure,localBatchPaintError,
  localChartByteBudget,localRasterRecovery,mayRetryLocalChart,runLocalChartBatch} from "../src/shared/local-chart-batch";

const row=(n:number):WorkSummary=>({id:"private-work-"+n,kind:"chart",title:"不进清单",version:4,
  updatedAt:"",count:1,trashed:false,lastOpened:null});
const png=Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGPkUbJYz8DAwAAABhsBFw0FoysAAAAASUVORK5CYII=","base64"));
const blob=()=>new Blob([png],{type:"image/png"});
const px={width:2048,height:12818};
function manifest(bytes:Uint8Array){
  const b=Buffer.from(bytes);assert.equal(b.readUInt32LE(0),0x04034b50);assert.equal(b.readUInt16LE(8),0);
  assert.equal(b.subarray(30,30+b.readUInt16LE(26)).toString(),"manifest.json");
  const off=30+b.readUInt16LE(26)+b.readUInt16LE(28);
  return b.subarray(off,off+b.readUInt32LE(18)).toString("utf8");
}
test("mixed batch preserves successes; only a verified measured renderer limit prevents same-settings retry",async()=>{
  const jobs=enqueueLocalCharts(Array.from({length:5},(_,i)=>row(i+1))),calls:number[]=[];
  let retry=false;
  const options={active:()=>true,update:()=>{},render:async(w:{id:string})=>{
    const n=jobs.find(j=>j.work.id===w.id)!.ordinal;calls.push(n);
    if(n===2)throw localBatchPaintError(new PngRasterLimitError(2,px,"PRIVATE_RENDER_BODY",false,null,true));
    if(n===3&&!retry)throw new LocalChartBatchFailure("stale"); // includes an unreadable head or detail GET.
    if(n===4)throw localBatchPaintError(Object.assign(new Error("PRIVATE_RENDER_BODY 2048 × 12818 超限"),{name:"PngRasterLimitError"}));
    if(n===5){class TooLarge extends Blob{get size(){return 32*1024*1024+1;}}return new TooLarge([],{type:"image/png"});}
    return blob();
  }};
  const first=await runLocalChartBatch(jobs,options);
  assert.deepEqual(calls,[1,2,3,4,5]);assert.deepEqual(first.map(j=>j.status),["success","failed","failed","failed","failed"]);
  assert.deepEqual(first.map(j=>!!j.rasterLimit),[false,true,false,false,false]);
  assert.deepEqual(first.map(mayRetryLocalChart),[false,false,true,true,false]);
  assert.equal(first[1].error,"2× PNG 需要 2048 × 12818 像素，超出单边 12,000 像素的上限。");
  const advice=localRasterRecovery(first[1].rasterLimit!);
  assert.match(advice,/已用标准 2× 和原始比例/);assert.match(advice,/分页数据版/);assert.match(advice,/作品 JSON/);
  assert.doesNotMatch(advice,/降至|改用原始比例/);
  assert.match(first[2].error!,/所选作品、工作库或保存版本/);assert.doesNotMatch(first[3].error!,/尺寸|超限|PRIVATE/);
  assert.match(first[4].error!,/32 MiB/);
  const kept=first[0].result;retry=true;calls.length=0;
  await assert.rejects(()=>runLocalChartBatch(first,{...options,onlyOrdinal:2}));assert.deepEqual(calls,[]);
  const next=await runLocalChartBatch(first,{...options,onlyOrdinal:3});
  assert.deepEqual(calls,[3]);assert.equal(next[0].result,kept);assert.equal(next[1],first[1]);
  assert.deepEqual(next.map(j=>j.attempts),[1,1,2,1,1]);assert.deepEqual(next[2].result?.png,png);
  const text=manifest((await archiveLocalChartBatch(next)).bytes),m=JSON.parse(text);
  assert.equal(m.schema,1);assert.equal(m.jobs[1].error,first[1].error);assert.equal(m.jobs[0].sha256,m.jobs[2].sha256);
  assert.doesNotMatch(text,/PRIVATE|private-work|不进清单|rasterLimit|nativeData/);
});
test("offer only applicable choices; arbitrary errors, unproven dimensions, and extra fields never become public text",async()=>{
  const measured=new PngRasterLimitError(4,px,"NEVER_ARCHIVE",false,{width:1,height:1},false);
  const custom=localRasterRecovery(measured.facts!);assert.match(custom,/降至标准 2×/);assert.match(custom,/改用原始比例/);
  assert.doesNotMatch(custom,/分页数据版/);assert.match(custom,/JSON/);
  const framed=localRasterRecovery(new PngRasterLimitError(2,px,"NA",true,{width:1,height:1},true).facts!);
  assert.match(framed,/修改全局比例不会改变作者外框/);assert.doesNotMatch(framed,/降至|改用原始比例/);
  assert.match(framed,/副本.*外框与画布/);
  for(const size of [{width:100,height:100},{width:100.5,height:20000},{width:NaN,height:30000}]){
    const e=new PngRasterLimitError(2,size,"PRIVATE",false,null,true);
    assert.equal(e.facts,undefined);assert.equal(localBatchPaintError(e),e);
  }
  const forged=localBatchPaintError(measured) as Error;
  Object.defineProperty(forged,"facts",{value:{...measured.facts,ratio:"PRIVATE"}});
  const bad=await runLocalChartBatch(enqueueLocalCharts([row(6)]),{active:()=>true,update:()=>{},render:async()=>{throw forged;}});
  assert.equal(bad[0].rasterLimit,undefined);assert.doesNotMatch(bad[0].error!,/PRIVATE|像素/);
});

test("32 MiB caps cached encoded bytes, not pixels: a single too-large file and an already-full batch need different actions",async()=>{
  const m=1024*1024,cap=32*m;assert.equal(localChartByteBudget(24*m,12*m),"combined");
  assert.equal(localChartByteBudget(0,12*m),undefined);assert.equal(localChartByteBudget(24*m,8*m),undefined);
  assert.equal(localChartByteBudget(0,cap+1),"single");assert.equal(localChartByteBudget(24*m,cap+1),"single");
  let reads=0;class ReportedSize extends Blob{
    constructor(private readonly measured:number){super([],{type:"image/png"});}
    get size(){return this.measured;}
    async arrayBuffer():Promise<ArrayBuffer>{reads++;throw Error("large bytes should not be requested");}
  }
  const rows=[row(1),row(2),row(3),row(4)],calls:number[]=[],options={active:()=>true,update:()=>{},render:async(w:{id:string})=>{
    const n=rows.findIndex(r=>r.id===w.id)+1;calls.push(n);
    if(n===2)return new ReportedSize(cap-png.length+1); // This file fits alone; retained success pushes it one byte over.
    if(n===3)return new ReportedSize(cap+1); // This file cannot fit even with zero retained success.
    return blob();
  }};
  const out=await runLocalChartBatch(enqueueLocalCharts(rows),options);
  assert.deepEqual(calls,[1,2,3,4]);assert.equal(reads,0);
  assert.deepEqual(out.map(j=>j.status),["success","failed","failed","success"]);
  assert.deepEqual(out.map(j=>j.byteBudget),[undefined,"combined","single",undefined]);
  assert.ok(out.every(j=>!j.rasterLimit));assert.deepEqual(out.map(j=>j.attempts),[1,1,1,1]);
  assert.match(out[1].error!,/已成功 PNG 合计.*先下载.*较小的新批/);
  assert.match(out[2].error!,/拆成只有一项的新批也无效.*单独导出 PNG.*作品 JSON/);
  assert.doesNotMatch(out[1].error!+out[2].error!,/像素|降至/);
  calls.length=0;for(const n of [2,3])await assert.rejects(()=>runLocalChartBatch(out,{...options,onlyOrdinal:n}));
  const same=await runLocalChartBatch(out,options);assert.deepEqual(calls,[]);assert.equal(same[0].result,out[0].result);
  assert.equal(same[3].result,out[3].result);assert.deepEqual(same[0].result!.png,png);
  const text=manifest((await archiveLocalChartBatch(same)).bytes),data=JSON.parse(text);
  assert.equal(data.schema,1);assert.deepEqual(data.jobs.map((j:{error:string|null})=>j.error),[null,out[1].error,out[2].error,null]);
  assert.doesNotMatch(text,/byteBudget|rasterLimit|private-work|不进清单/);
});
