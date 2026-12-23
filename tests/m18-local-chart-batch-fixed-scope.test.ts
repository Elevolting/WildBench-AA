import assert from "node:assert/strict";
import {test} from "node:test";
import {archiveLocalChartBatch,LocalChartBatchFailure,mayRetryLocalChart,runLocalChartBatch,type LocalChartBatchJob} from "../src/shared/local-chart-batch";
import {verifiedLocalChartPng} from "../src/app/builder/studio/local-chart-batch-read";

const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGPkUbJYz8DAwAAABhsBFw0FoysAAAAASUVORK5CYII=","base64");
const image=()=>new Blob([new Uint8Array(png)],{type:"image/png"});
const title="合成", lib="scope-library";
const axis={label:"延迟",unit:"ms",format:"number",better:"lower",scale:"linear",reversed:false};
const base={title,description:"合成",source:"合成",referenceUrl:"#"};
const row={name:"同名",provider:"合成",group:"甲",values:[0,null]};
const range={kind:"cumulative",measures:[axis],rows:[{...row,values:[0]}]};
const documents=[
  {kind:"paired",measures:[axis,{...axis,label:"预算",unit:"USD/task"}],rows:[row]},
  {type:"wildbench-protected-paired"}, {...range,measures:[{...axis,format:"usd"}]},range,
].map(d=>JSON.stringify({...base,...d}));
const job=(ordinal:number):LocalChartBatchJob=>({ordinal,attempts:0,status:"queued",
  work:{kind:"chart",id:"private-work-"+ordinal,version:7,title}});
test("fixed kind/protection/axis/frame block this saved version once; no further GET or draw for it, successful PNG unchanged",async()=>{
 const jobs=Array.from({length:6},(_,i)=>job(i+1)),events:string[]=[];
 const options={active:()=>true,update:()=>{},render:async(work:LocalChartBatchJob["work"])=>{
   const n=Number(work.id.split("-").at(-1));events.push("attempt:"+n);
   if(n===1)return image();
   return verifiedLocalChartPng(lib,work,()=>true,async()=>{assert.equal(n,6,"fixed denial must be before drawing");return image();},{
     library:()=>lib,verify:async()=>{events.push("head:"+n);},
     read:async(id)=>{
       events.push("detail:"+n);
       if(n===6 && events.filter(s=>s==="attempt:6").length===1)throw new Error("HTTP 503: private detail unavailable");
       const document=n===6?JSON.stringify({...base,kind:"histogram",measure:axis,edges:[0,1],
         rows:[{id:"synth-1",name:"甲",provider:"合成",value:0}]}):documents[n-2];
       return {id,version:7,body:{id,kind:"chart",document}};
     },
   });
 }};
 const first=await runLocalChartBatch(jobs,options);
 assert.deepEqual(first.map(j=>j.status),["success","failed","failed","failed","failed","failed"]);
 assert.match(first[1].error!,/尚不支持/);assert.match(first[2].error!,/受保护/);
 assert.match(first[5].error!,/若连接中断可单项重试/);assert.doesNotMatch(first[5].error!,/private|503/);
 assert.match(first[3].error!,/格式“数字”/);assert.match(first[4].error!,/紧凑 1:1/);
 assert.deepEqual(first.map(j=>!!j.fixedScope),[false,true,true,true,true,false]);
 assert.deepEqual(first.map(mayRetryLocalChart),[false,false,false,false,false,true]);
 const before=[...events],ok=first[0].result;assert.ok(ok);
 for(const fixed of [2,3,4,5])await assert.rejects(()=>runLocalChartBatch(first,{...options,onlyOrdinal:fixed}),/可重试/);
 assert.deepEqual(events,before);
 // Even a caller resuming the full set cannot forward fixed or already-successful items.
 const resumed=await runLocalChartBatch(first,options);
 assert.deepEqual(events.slice(before.length),["attempt:6","head:6","detail:6","head:6"]);assert.deepEqual(resumed.map(j=>j.attempts),[1,1,1,1,1,2]);
 assert.equal(resumed[0].result,ok);assert.equal(resumed[0].result!.sha256,resumed[5].result!.sha256);
 const zip=await archiveLocalChartBatch(resumed);
 const dv=new DataView(zip.bytes.buffer,zip.bytes.byteOffset,zip.bytes.byteLength);
 const start=30+dv.getUint16(26,true)+dv.getUint16(28,true);
 const raw=new TextDecoder().decode(zip.bytes.subarray(start,start+dv.getUint32(18,true)));
 const manifest=JSON.parse(raw);assert.equal(manifest.schema,1);
 assert.deepEqual(manifest.jobs.map((j:{attempts:number})=>j.attempts),[1,1,1,1,1,2]);
 assert.equal(manifest.jobs[1].error,first[1].error);assert.doesNotMatch(raw,/private-work|scope-library|fixedScope/);
});
test("layout or renderer may recover on the same version; unknown strings cannot masquerade as fixed denials",async()=>{
 for(const issue of [new LocalChartBatchFailure("cumulativeLayout"),new LocalChartBatchFailure("render"),new Error("private: unsupported/protected")]){
   const once=await runLocalChartBatch([job(1)],{active:()=>true,update:()=>{},render:async()=>{throw issue;}});
   assert.equal(once[0].fixedScope,undefined);assert.equal(mayRetryLocalChart(once[0]),true);
   assert.doesNotMatch(once[0].error!,/private/);
   const next=await runLocalChartBatch(once,{active:()=>true,update:()=>{},onlyOrdinal:1,render:async()=>image()});
   assert.equal(next[0].status,"success");assert.equal(next[0].attempts,2);
 }
});
