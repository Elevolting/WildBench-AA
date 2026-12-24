import assert from "node:assert/strict";
import {test} from "node:test";
import {verifiedLocalChartPng} from "../src/app/builder/studio/local-chart-batch-read";
import {bindLibrary} from "../src/app/builder/work-session-headers";
import {histogramExample} from "../src/app/builder/chart-library/histogram-example";
const target={id:"held-chart",version:7,title:histogramExample.spec.title,kind:"chart" as const};
const lib="held-library", bytes=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGPkUbJYz8DAwAAABhsBFw0FoysAAAAASUVORK5CYII=","base64");
test("ordinary batch reader performs only same-library GET list/body/list and rejects stale/trashed, switched, cancelled, mismatched IDs and protected projections without yielding PNG",async()=>{
 const original=globalThis.fetch;
 try{for(const scenario of ["ok","stale-before","wrong-body","wrong-detail","changed-title","protected","switch-after-read","cancel-draw","stale-after","trash-after","switch-after-head"]){
  bindLibrary(lib);let heads=0,draws=0,active=true;const calls:string[]=[];
  globalThis.fetch=async(url,init)=>{const path=String(url);assert.equal(init?.method??"GET","GET");assert.equal(new Headers(init?.headers).get("X-WildBench-Library"),lib);assert.ok(init?.cache==="no-store");assert.equal(init?.body,undefined);
   if(path.endsWith("/work-items")){heads++;calls.push("list");if(scenario==="switch-after-head"&&heads===2)bindLibrary("other-library");
    const stale=scenario==="stale-before"||(scenario==="stale-after"&&heads===2);return Response.json({items:[{...target,version:stale?8:7,trashed:scenario==="trash-after"&&heads===2}]});}
   assert.ok(path.endsWith("/work-items/held-chart"));calls.push("body");if(scenario==="switch-after-read")bindLibrary("other-library");return Response.json({id:scenario==="wrong-detail"?"other":target.id,version:7,body:{id:scenario==="wrong-body"?"other":target.id,kind:"chart",document:scenario==="protected"?JSON.stringify({type:"wildbench-protected-paired"}):JSON.stringify({...histogramExample.spec,title:scenario==="changed-title"?"另一标题":target.title})}});
  };
  const result=verifiedLocalChartPng(lib,target,()=>active,async doc=>{draws++;assert.equal(doc.spec.kind,"histogram");if(scenario==="cancel-draw")active=false;return new Blob([new Uint8Array(bytes)],{type:"image/png"});});
  if(scenario==="ok")assert.equal((await result).size,bytes.length);else await assert.rejects(()=>result);
  const late=["ok","stale-after","trash-after","switch-after-head"].includes(scenario);
  assert.deepEqual(calls,scenario==="stale-before"?["list"]:late?["list","body","list"]:["list","body"]);assert.equal(draws,late||scenario==="cancel-draw"?1:0,scenario);
 }}finally{globalThis.fetch=original;bindLibrary();}
});
