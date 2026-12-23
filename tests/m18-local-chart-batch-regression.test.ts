import assert from "node:assert/strict";
import {test} from "node:test";
import {createHash} from "node:crypto";
import type {WorkSummary} from "../src/shared/work-library";
import {enqueueLocalCharts,runLocalChartBatch,archiveLocalChartBatch} from "../src/shared/local-chart-batch";
const work=(n:number):WorkSummary=>({id:"private-observation-"+n,kind:"chart",title:"合成同名/不进清单",version:7,updatedAt:"",count:2,trashed:false,lastOpened:null});
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGPkUbJYz8DAwAAABhsBFw0FoysAAAAASUVORK5CYII=","base64");
const blob=()=>new Blob([new Uint8Array(png)],{type:"image/png"});
const sha=(b:Uint8Array)=>createHash("sha256").update(b).digest("hex");
function zipEntries(bytes:Uint8Array){const b=Buffer.from(bytes),files=new Map<string,Buffer>();let p=0;
 while(b.readUInt32LE(p)===0x04034b50){assert.equal(b.readUInt16LE(p+8),0);const n=b.readUInt32LE(p+18),w=b.readUInt16LE(p+26),x=b.readUInt16LE(p+28),k=b.toString("utf8",p+30,p+30+w),a=p+30+w+x;assert.ok(!files.has(k));files.set(k,b.subarray(a,a+n));p=a+n;}
 assert.equal(b.readUInt32LE(p),0x02014b50);return files;
}
test("local batch rejects duplicate or wrong work identity, trashed items and an oversized selection",()=>{
 for(const list of [[work(1),work(1)],[{...work(1),kind:"matrix" as const}],[{...work(1),trashed:true}],[{...work(1),version:0}],Array.from({length:17},(_,i)=>work(i))])assert.throws(()=>enqueueLocalCharts(list));
});
test("two private same-name works may produce identical files but unique archive names; only chosen failure retries, success bytes persist, no private IDs or failures enter manifest",async()=>{
 const jobs=enqueueLocalCharts([work(1),work(2),work(3)]),calls:string[]=[];let retried=false;
 const render=async(w:{id:string})=>{calls.push(w.id);if(w.id===work(3).id||(!retried&&w.id===work(2).id))throw Error("SECRET_RENDER_"+w.id);return blob();};
 const options={active:()=>true,update:()=>{},render};const first=await runLocalChartBatch(jobs,options);assert.deepEqual(first.map(j=>j.status),["success","failed","failed"]);
 await assert.rejects(()=>runLocalChartBatch(first,{...options,onlyOrdinal:1}));
 const held=first[0].result!.png;retried=true;calls.length=0;const second=await runLocalChartBatch(first,{...options,onlyOrdinal:2});
 assert.deepEqual(calls,[work(2).id]);assert.deepEqual(second.map(j=>[j.status,j.attempts]),[["success",1],["success",2],["failed",1]]);
 assert.deepEqual(second[0].result!.png,held);const a=second[0].result!,b=second[1].result!;assert.notEqual(a.file,b.file);assert.equal(a.sha256,b.sha256);assert.equal(a.sha256,sha(png));
 const {bytes}=await archiveLocalChartBatch(second),files=zipEntries(bytes);assert.deepEqual([...files.keys()].sort(),["manifest.json","SHA256SUMS",a.file,b.file].sort());
 for(const f of [a.file,b.file]){assert.match(f,/^[a-zA-Z0-9._-]+$/);assert.deepEqual(files.get(f),png);}
 const manifest=files.get("manifest.json")!,text=manifest.toString("utf8"),m=JSON.parse(text);assert.equal(m.schema,1);assert.equal(m.mode,"local-chart");assert.doesNotMatch(text,/private-observation|合成同名|SECRET_RENDER/);
 for(const [file,buffer] of files){if(file==="SHA256SUMS")continue;assert.ok(files.get("SHA256SUMS")!.toString("utf8").includes(sha(buffer)+"  "+file));}
});
test("cancellation while a second render is pending keeps prior success only and never starts the third item",async()=>{
 const jobs=enqueueLocalCharts([work(1),work(2),work(3)]);let active=true,notify!:()=>void,release!:()=>void;const started=new Promise<void>(r=>notify=r),pause=new Promise<void>(r=>release=r);const calls:string[]=[];
 const run=runLocalChartBatch(jobs,{active:()=>active,update:()=>{},render:async(w)=>{calls.push(w.id);if(w.id===work(2).id){notify();await pause;}return blob();}});
 await started;active=false;release();const done=await run;assert.deepEqual(calls,[work(1).id,work(2).id]);assert.deepEqual(done.map(j=>j.status),["success","cancelled","cancelled"]);
 assert.ok(done[0].result);assert.ok(!done[1].result);assert.ok(!done[2].result);
});
test("pin metadata at selection; reject byte limit before reading oversized image data",async()=>{
 const chosen=work(8),jobs=enqueueLocalCharts([chosen]);chosen.version=9;chosen.title="后改标题";assert.equal(jobs[0].work.version,7);assert.notEqual(jobs[0].work.title,chosen.title);
 let read=0;class Oversized extends Blob{get size(){return 32*1024*1024+1;}async arrayBuffer(){read++;return new ArrayBuffer(0);}}
 const out=await runLocalChartBatch(jobs,{active:()=>true,update:()=>{},render:async()=>new Oversized([],{type:"image/png"})});assert.equal(out[0].status,"failed");assert.equal(read,0);assert.ok(!out[0].result);
});
