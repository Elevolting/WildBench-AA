import assert from "node:assert/strict";
import {test} from "node:test";
import {Hono} from "hono";
import {workRoutes} from "../src/backend/work-library/routes";
import type {WorkStore} from "../src/backend/work-library/store";
import {apiPrefix} from "../src/shared/import-api";
import {itemsRoute} from "../src/shared/work-items";
import {workHeadHeader} from "../src/shared/work-library";
import {bindLibrary} from "../src/app/builder/work-session-headers";
import {verifiedLocalChartPng} from "../src/app/builder/studio/local-chart-batch-read";
import {mayRetryLocalChart,runLocalChartBatch, type LocalChartBatchJob} from "../src/shared/local-chart-batch";

test("ordinary detail: three real server 403 chart challenges, only on the pinned head, distinct from transient or unrelated denials",async()=>{
 const lib="scope-joined",id="scope-held",head={id,version:7,title:"合成",kind:"chart" as const,trashed:false};
 const base=apiPrefix+itemsRoute,origin="http://127.0.0.1",initial=globalThis.fetch;
 try{for(const scenario of ["interval","linked","paired","changed","trashed","switch","unknown403","same503","same404","list403","cancel"]){
   const family=["interval","linked","paired"].includes(scenario)?scenario:"paired";
   const envelope=JSON.stringify({type:"wildbench-protected-"+family}),trace:string[]=[],wire:{status:number;code:unknown}[]=[];
   let lists=0,draws=0;
   const ctl=new AbortController(),store={
     visibleWorkHead:(asked:string,library:string)=>{
       assert.equal(asked,id);assert.equal(library,lib);lists++;
       if (scenario==="trashed"&&lists===2) return;
       return {id,kind:"chart",version:scenario==="changed"&&lists===2?8:7};
     },
     get:(asked:string)=>{assert.equal(asked,id);return {id,version:7,body:{id,kind:"chart",document:envelope}};},
   };
   // The actual Hono detail policy runs against only this synthetic, in-memory head.
   // No private transport, private header, file, database mutation or alternate route is available.
   const app=new Hono().route(base,workRoutes(store as unknown as WorkStore, "items"));
   bindLibrary(lib);globalThis.fetch=async(url,init)=>{
     const path=String(url),headers=new Headers(init?.headers);
     assert.ok(path===base||path===base+"/"+id);
     assert.equal(init?.method??"GET","GET");assert.equal(init?.body,undefined);
     assert.equal(headers.get("X-WildBench-Library"),lib);assert.equal(headers.get("X-WildBench-Sample"),"1");
     const list=path===base;trace.push(list?"list":"detail");
     assert.equal(headers.get(workHeadHeader),list?id:null);
     const allowed=["x-wildbench-library","x-wildbench-sample"];
     if(list)allowed.push(workHeadHeader.toLowerCase());
     assert.deepEqual([...headers.keys()].filter(k=>k.startsWith("x-wildbench-")).sort(),allowed.sort());
     let result:Response;
     if(list&&scenario==="list403")result=Response.json({error:"PRIVATE_PAIRED_CHART_REQUIRED"},{status:403});
     else if(!list&&["unknown403","same503","same404"].includes(scenario)){
       result=Response.json({error:scenario==="unknown403"?"OTHER_PRIVATE_DENIAL":"PRIVATE_PAIRED_CHART_REQUIRED"},
         {status:scenario==="same503"?503:scenario==="same404"?404:403});
     }else result=await app.fetch(new Request(origin+path,init));
     if(!list){
       const body=await result.clone().json();wire.push({status:result.status,code:body.error});
       assert.deepEqual(Object.keys(body),["error"]);
       if(scenario==="switch")bindLibrary("other-library");
       if(scenario==="cancel")ctl.abort();
     }
     return result;
   };
   const j:LocalChartBatchJob={ordinal:1,work:head,attempts:0,status:"queued"};
   const opt={signal:ctl.signal,active:()=>true,update:()=>{},
     render:()=>verifiedLocalChartPng(lib,head,()=>true,async()=>{draws++;throw Error("must not draw");},undefined,ctl.signal)};
   const out=await runLocalChartBatch([j],opt),fixed=["interval","linked","paired"].includes(scenario);
   assert.equal(!!out[0].fixedScope,fixed,scenario);assert.equal(mayRetryLocalChart(out[0]),!fixed,scenario);
   assert.equal(out[0].status,scenario==="cancel"?"cancelled":"failed");
   if(fixed){
     assert.deepEqual(wire,[{status:403,code:"PRIVATE_"+family.toUpperCase()+"_CHART_REQUIRED"}]);
     assert.match(out[0].error!,/受保护/);
     await assert.rejects(()=>runLocalChartBatch(out,{...opt,onlyOrdinal:1}),/可重试/);
   }else if(scenario!=="cancel")assert.match(out[0].error!,/若连接中断可单项重试/);
   assert.deepEqual(trace,scenario==="list403"?["list"]:fixed||scenario==="changed"||scenario==="trashed"?["list","detail","list"]:["list","detail"],scenario);
   assert.equal(draws,0);
 }}finally{globalThis.fetch=initial;bindLibrary();}
});
