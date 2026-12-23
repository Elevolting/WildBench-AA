import assert from "node:assert/strict";
import {test} from "node:test";
import {bindLibrary,watchJoinedRead} from "../src/app/builder/work-session-headers";
import {workClient} from "../src/app/builder/studio/work-client";
import {verifiedLocalChartPng} from "../src/app/builder/studio/local-chart-batch-read";
import {enqueueLocalCharts,runLocalChartBatch} from "../src/shared/local-chart-batch";
import {histogramExample} from "../src/app/builder/chart-library/histogram-example";
import type {WorkSummary} from "../src/shared/work-library";

const lib="batch-read-fenced",row=(n:number):WorkSummary=>({id:"batch-proof-"+n,title:"双名合成",kind:"chart",version:2,updatedAt:"",count:1,trashed:false,lastOpened:null});
const bytes=Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGPkUbJYz8DAwAAABhsBFw0FoysAAAAASUVORK5CYII=","base64"));

test("batch cancel or A→B→A aborts a real detail-read signal, no GET retry/third item; one-item retry retains successful bytes",async()=>{
  const saved=globalThis.fetch;
  try{for(const mode of ["cancel","A→B→A"]){
    bindLibrary(lib);
    const rows=[row(1),row(2),row(3)],first=new AbortController(),unpin=watchJoinedRead(lib,first);
    let notified!:()=>void;const arrived=new Promise<void>(ok=>{notified=ok;});
    const detail:number[]=[],drawn:string[]=[];let signal2:AbortSignal|undefined,hold=true,heads=0;
    globalThis.fetch=async(input,init)=>{
      const p=String(input);assert.equal(init?.method??"GET","GET");assert.equal(new Headers(init?.headers).get("X-WildBench-Library"),lib);
      if(p.endsWith("/work-items")){heads++;return Response.json({items:rows});}
      const n=rows.findIndex(w=>p.endsWith("/"+w.id));assert.ok(n>=0);detail.push(n+1);
      if(n===1&&hold){
        signal2=init!.signal!;notified();
        return new Promise<Response>((_,no)=>signal2!.addEventListener("abort",()=>no(signal2!.reason),{once:true}));
      }
      return Response.json({id:rows[n].id,version:2,body:{id:rows[n].id,kind:"chart",document:JSON.stringify({...histogramExample.spec,title:rows[n].title})}});
    };
    const render=(work:Parameters<typeof verifiedLocalChartPng>[1],signal?:AbortSignal)=>verifiedLocalChartPng(lib,work,()=>!signal?.aborted,
      async(_doc,_active,owned)=>{assert.equal(owned,signal);drawn.push(work.id);return new Blob([bytes],{type:"image/png"});},undefined,signal);
    const flow=runLocalChartBatch(enqueueLocalCharts(rows),{active:()=>true,signal:first.signal,render,update:()=>{}});
    await arrived;if(mode==="cancel")first.abort();else{bindLibrary("other-isolated-library");bindLibrary(lib);}
    assert.equal(first.signal.aborted,true);assert.equal(signal2!.aborted,true);unpin();const out=await flow;
    assert.deepEqual(detail,[1,2]);assert.equal(heads,3);assert.deepEqual(drawn,[rows[0].id]);
    assert.deepEqual(out.map(x=>[x.status,x.attempts]),[["success",1],["cancelled",1],["cancelled",0]]);
    const already=out[0].result;assert.ok(already);assert.deepEqual(already.png,bytes);
    hold=false;const next=new AbortController(),unpin2=watchJoinedRead(lib,next);
    const retry=await runLocalChartBatch(out,{active:()=>true,signal:next.signal,render,update:()=>{},onlyOrdinal:2});
    assert.deepEqual(detail,[1,2,2]);assert.equal(heads,5);
    assert.deepEqual(retry.map(x=>[x.status,x.attempts]),[["success",1],["success",2],["cancelled",0]]);
    assert.equal(retry[0].result,already);unpin2();bindLibrary("gone");assert.equal(next.signal.aborted,false);
  }}finally{globalThis.fetch=saved;bindLibrary();}
});

test("explicitly cancelled read cannot start or automatically retry, while ordinary transient GET still gets its existing one retry",async()=>{
  const saved=globalThis.fetch;let calls=0;bindLibrary(lib);
  try{
    globalThis.fetch=async()=>{calls++;if(calls===1)throw Error("temporary local read");return Response.json({id:"ordinary-retry"});};
    const stopped=new AbortController();stopped.abort(Error("already cancelled"));
    await assert.rejects(workClient.read("never-requested",stopped.signal),/already cancelled/);assert.equal(calls,0);
    assert.equal((await workClient.read("ordinary-retry")).id,"ordinary-retry");assert.equal(calls,2);
  }finally{globalThis.fetch=saved;bindLibrary();}
});
